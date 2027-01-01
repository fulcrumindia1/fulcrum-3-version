// =============================================================================
// FULCRUM-INDIA 3.0 — Auth & Provisioning Routes (/api/v1/auth)
// =============================================================================

import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  adminCreateMentorSchema,
  loginSchema,
  passwordRecoverySchema,
  passwordResetCompleteSchema,
  signupAspirantSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, logAudit, ok, parseJsonBody } from "../lib/errors";
import { createAdminClient, createPublicAuthClient } from "../lib/supabase";
import {
  applyAuthRateLimit,
  buildVerifiedActor,
  extractBearerToken,
  getSoleAdminEmail,
  requireAuth,
  requireSoleAdmin,
  verifyTurnstileIfEnabled,
} from "../middleware/auth";

export const authRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

function setSessionCookies(
  c: Parameters<typeof setCookie>[0],
  env: WorkerEnv,
  accessToken: string,
  refreshToken?: string,
  isSoleAdmin = false
) {
  let isLocalHttp = false;
  try {
    const reqUrl = new URL(c.req.url);
    isLocalHttp =
      reqUrl.protocol === "http:" &&
      (reqUrl.hostname === "localhost" || reqUrl.hostname === "127.0.0.1");
  } catch {
    isLocalHttp = false;
  }
  const isSecure =
    !isLocalHttp &&
    ((env.APP_BASE_URL || "").startsWith("https://") ||
      env.APP_ENV === "production" ||
      env.APP_ENV === "staging");

  // Hardened Sole-Admin session policy:
  // Admin cookies are strictly EPHEMERAL (no persistent maxAge -> wiped automatically when browser closes)
  // and use SameSite=Strict on HTTPS. Regular users receive short-lived access + 7d refresh cookies.
  const sameSitePolicy = isSoleAdmin && isSecure ? "Strict" : "Lax";

  setCookie(c, "fulcrum_access_token", accessToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: sameSitePolicy,
    path: "/",
    ...(isSoleAdmin ? {} : { maxAge: 60 * 60 }), // Ephemeral for Admin; 1h for standard users
  });
  if (refreshToken) {
    setCookie(c, "fulcrum_refresh_token", refreshToken, {
      httpOnly: true,
      secure: isSecure,
      sameSite: sameSitePolicy,
      path: "/",
      ...(isSoleAdmin ? {} : { maxAge: 60 * 60 * 24 * 7 }), // Ephemeral for Admin; 7d for standard users
    });
  }
}

// GET /api/v1/auth/config (Public non-secret client capability flags, e.g. Turnstile anti-bot)
authRoutes.get("/config", (c) => {
  const siteKey = (c.env.TURNSTILE_SITE_KEY || "").trim();
  const secretSet = Boolean((c.env.TURNSTILE_SECRET_KEY || "").trim());
  return ok(c, {
    turnstile_enabled: Boolean(siteKey && secretSet),
    turnstile_site_key: siteKey && secretSet ? siteKey : null,
  });
});

// POST /api/v1/auth/login
authRoutes.post("/login", applyAuthRateLimit, async (c) => {
  const body = await parseJsonBody(c, loginSchema);
  await verifyTurnstileIfEnabled(c.env, body.turnstileToken, c.req.header("CF-Connecting-IP"));

  const pub = createPublicAuthClient(c.env);
  const { data, error } = await pub.auth.signInWithPassword({
    email: body.email.toLowerCase(),
    password: body.password,
  });

  if (error || !data.session || !data.user) {
    // Anti-enumeration: never expose raw Supabase account-state hints ("Email not confirmed" vs "Invalid credentials")
    logAudit("warn", "auth", "login_failed", { reason: (error?.message || "unknown").slice(0, 100) });
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  const { actor } = await buildVerifiedActor(c.env, data.session.access_token);

  if (actor.accountStatus === "TEMPORARILY_SUSPENDED" || actor.accountStatus === "ARCHIVED") {
    throw new AppError(
      403,
      `ACCOUNT_${actor.accountStatus}`,
      `Account is ${actor.accountStatus.replace(/_/g, " ").toLowerCase()}: ${actor.sessionContext.user.lifecycle_reason || "Contact Fulcrum Administration."}`
    );
  }

  setSessionCookies(c, c.env, data.session.access_token, data.session.refresh_token, actor.isSoleAdmin);
  logAudit("info", "auth", "login_success", { userId: actor.id, roles: actor.activeRoles });

  // Strict HttpOnly-cookie session model: never leak refresh_token/access_token into browser JS/localStorage
  return ok(c, {
    expires_at: data.session.expires_at,
    session: actor.sessionContext,
  });
});

// POST /api/v1/auth/signup (Public Aspirant Registration ONLY)
authRoutes.post("/signup", applyAuthRateLimit, async (c) => {
  const body = await parseJsonBody(c, signupAspirantSchema);
  await verifyTurnstileIfEnabled(c.env, body.turnstileToken, c.req.header("CF-Connecting-IP"));

  const pub = createPublicAuthClient(c.env);
  const admin = createAdminClient(c.env);
  const email = body.email.toLowerCase();

  // Security invariant: public aspirant signup can NEVER target or mutate the Sole Admin email
  if (email === getSoleAdminEmail(c.env)) {
    logAudit("warn", "auth", "signup_blocked_sole_admin_email", { email });
    throw new AppError(403, "SOLE_ADMIN_EMAIL_RESERVED", "This institutional address cannot be registered via public signup.");
  }

  const emailRedirectTo = `${(c.env.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "")}/login`;
  const { data, error } = await pub.auth.signUp({
    email,
    password: body.password,
    options: {
      emailRedirectTo,
      data: {
        full_name: body.full_name,
        role: "aspirant", // Hardcoded: public registration can NEVER elevate role!
        phone: body.phone,
        district: body.district,
        state: body.state,
      },
    },
  });

  if (error || !data.user) {
    throw new AppError(400, "SIGNUP_FAILED", error?.message || "Could not create account.");
  }

  // Anti-overwrite & anti-enumeration guard:
  // When Supabase email confirmation is enabled, signing up with an already-registered email
  // returns a synthetic user with `identities: []` and no session. NEVER overwrite existing
  // profiles/roles (especially Guides, SMEs, or Admins) with service-role upsert!
  const isDuplicateAuthStub = Array.isArray(data.user.identities) && data.user.identities.length === 0;
  if (isDuplicateAuthStub) {
    logAudit("warn", "auth", "signup_duplicate_email_ignored", { email });
    return ok(
      c,
      {
        email,
        email_confirmation_required: true,
        message: "Registration received. Please check your email for verification instructions.",
      },
      undefined,
      201
    );
  }

  const { data: existingProf } = await admin
    .from("profiles")
    .select("id")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!existingProf) {
    // Initialize profile, journey, relationship, and base aspirant role ONLY for genuinely new users
    const nowIso = new Date().toISOString();
    await admin.from("profiles").insert({
      id: data.user.id,
      email,
      full_name: body.full_name,
      role: "aspirant",
      phone: body.phone,
      district: body.district,
      state: body.state || "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: {
        personal: { full_name: body.full_name, email, phone: body.phone, district: body.district },
        business: { business_name: `${body.full_name}'s Enterprise`, stage: "Ideation / R&D" },
        demographics: { district: body.district, state: body.state || "Tamil Nadu" },
      },
      updated_at: nowIso,
    });

    await Promise.all([
      admin.from("user_roles").upsert(
        { user_id: data.user.id, role: "aspirant", status: "active", granted_at: nowIso, activated_at: nowIso, updated_at: nowIso },
        { onConflict: "user_id,role" }
      ),
      admin.from("journeys").upsert(
        { aspirant_id: data.user.id, title: `${body.full_name}'s Enterprise Journey`, business_type: "Entrepreneurship", stage: "idea", status: "active" },
        { onConflict: "aspirant_id" }
      ),
      admin.from("relationships").upsert({ aspirant_id: data.user.id, status: "active" }, { onConflict: "aspirant_id" }),
    ]);
  }

  if (data.session) {
    setSessionCookies(c, c.env, data.session.access_token, data.session.refresh_token);
    const { actor } = await buildVerifiedActor(c.env, data.session.access_token);
    return ok(
      c,
      {
        expires_at: data.session.expires_at,
        session: actor.sessionContext,
        email_confirmation_required: false,
      },
      undefined,
      201
    );
  }

  return ok(
    c,
    {
      user_id: data.user.id,
      email,
      email_confirmation_required: true,
      message: "Registration successful. Please verify your email address before signing in.",
    },
    undefined,
    201
  );
});

// POST /api/v1/auth/refresh (reads HttpOnly refresh cookie; never echoes raw tokens to JS)
authRoutes.post("/refresh", async (c) => {
  const refreshToken = getCookie(c, "fulcrum_refresh_token");
  if (!refreshToken) {
    throw new AppError(401, "NO_REFRESH_TOKEN", "Refresh session cookie missing.");
  }

  const pub = createPublicAuthClient(c.env);
  const { data, error } = await pub.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) {
    deleteCookie(c, "fulcrum_access_token", { path: "/" });
    deleteCookie(c, "fulcrum_refresh_token", { path: "/" });
    throw new AppError(401, "REFRESH_FAILED", error?.message || "Session refresh failed.");
  }

  const { actor } = await buildVerifiedActor(c.env, data.session.access_token);
  setSessionCookies(c, c.env, data.session.access_token, data.session.refresh_token, actor.isSoleAdmin);

  return ok(c, {
    expires_at: data.session.expires_at,
    session: actor.sessionContext,
  });
});

// POST /api/v1/auth/logout (Revokes active Supabase Auth session server-side AND clears HttpOnly cookies)
authRoutes.post("/logout", async (c) => {
  const jwt = extractBearerToken(c);
  if (jwt) {
    try {
      const admin = createAdminClient(c.env);
      await admin.auth.admin.signOut(jwt, "local");
    } catch {
      // Non-blocking: still clear browser cookies even if token already expired
    }
  }
  deleteCookie(c, "fulcrum_access_token", { path: "/" });
  deleteCookie(c, "fulcrum_refresh_token", { path: "/" });
  return ok(c, { logged_out: true });
});

// GET /api/v1/auth/me (allows PENDING_DELETION so user can view banner and cancel closure)
authRoutes.get("/me", requireAuth({ allowRestrictedLifecycle: true }), async (c) => {
  const actor = c.get("actor")!;
  return ok(c, actor.sessionContext);
});

// POST /api/v1/auth/password-recovery
authRoutes.post("/password-recovery", applyAuthRateLimit, async (c) => {
  const body = await parseJsonBody(c, passwordRecoverySchema);
  await verifyTurnstileIfEnabled(c.env, body.turnstileToken, c.req.header("CF-Connecting-IP"));
  const pub = createPublicAuthClient(c.env);
  const redirectTo = `${(c.env.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "")}/reset-password`;
  const { error } = await pub.auth.resetPasswordForEmail(body.email.toLowerCase(), { redirectTo });
  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate limit") || msg.includes("429")) {
      throw new AppError(429, "EMAIL_RATE_LIMITED", "Too many password reset requests. Please wait before trying again.");
    }
    // Anti-enumeration: never reveal whether an email exists in Supabase Auth
    logAudit("warn", "auth", "password_recovery_suppressed_error", { reason: error.message.slice(0, 120) });
  }
  return ok(c, { sent: true, message: "If an account exists for that email, a password reset link has been dispatched." });
});

// POST /api/v1/auth/change-password (for password reset or mandatory first-login temp password replacement)
authRoutes.post("/change-password", requireAuth({ allowRestrictedLifecycle: true }), async (c) => {
  const body = await parseJsonBody(c, passwordResetCompleteSchema);
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");

  const { error } = await admin.auth.admin.updateUserById(actor.id, {
    password: body.new_password,
  });
  if (error) throw new AppError(400, "PASSWORD_UPDATE_FAILED", error.message);

  // Clear temp_password_issued flag in profile_data
  const profData = { ...(actor.sessionContext.user.profile_data || {}) };
  if (profData.temp_password_issued) {
    profData.temp_password_issued = false;
    await admin
      .from("profiles")
      .update({ profile_data: profData, updated_at: new Date().toISOString() })
      .eq("id", actor.id);
  }

  logAudit("info", "auth", "password_changed", { userId: actor.id });
  return ok(c, { updated: true });
});

// POST /api/v1/auth/provision-mentor (Sole Admin ONLY — Guide/SME creation)
authRoutes.post("/provision-mentor", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, adminCreateMentorSchema);
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");

  const email = body.email.toLowerCase();
  // Cryptographically strong random temp password if omitted
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const generatedPwd =
    "Flc!" +
    Array.from(bytes)
      .map((b) => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"[b % 56])
      .join("");
  const effectivePwd = body.temp_password || generatedPwd;

  const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
    email,
    password: effectivePwd,
    email_confirm: true,
    user_metadata: {
      full_name: body.full_name,
      role: body.role,
      district: body.location,
      phone: body.phone,
    },
  });

  if (authErr || !createdAuth?.user) {
    const msg = authErr?.message || "Failed to provision mentor account.";
    if (msg.toLowerCase().includes("already")) {
      throw new AppError(409, "USER_EXISTS", "A user with this email already exists in Supabase Auth.");
    }
    throw new AppError(500, "PROVISION_FAILED", msg);
  }

  const mentorId = createdAuth.user.id;
  const nowIso = new Date().toISOString();

  const { data: profile, error: pErr } = await admin
    .from("profiles")
    .upsert(
      {
        id: mentorId,
        email,
        full_name: body.full_name,
        phone: body.phone || null,
        role: body.role,
        district: body.location,
        state: "Tamil Nadu",
        profile_data: {
          expertise: body.expertise,
          bio: body.bio,
          industry: body.industry,
          temp_password_issued: true,
        },
        is_active: true,
        account_status: "ACTIVE",
        updated_at: nowIso,
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();
  if (pErr) throw new AppError(500, "PROFILE_PROVISION_FAILED", pErr.message);

  const { error: rErr } = await admin.from("user_roles").upsert(
    {
      user_id: mentorId,
      role: body.role,
      status: "pending_nda",
      granted_by: actor.id,
      granted_at: nowIso,
      activated_at: null,
      updated_at: nowIso,
    },
    { onConflict: "user_id,role" }
  );
  if (rErr) throw new AppError(500, "ROLE_PROVISION_FAILED", rErr.message);

  await admin.from("activity_log").insert({
    user_id: actor.id,
    action: `create_${body.role}`,
    entity: "profiles",
    entity_id: mentorId,
    details: { full_name: body.full_name, email },
  });

  return ok(
    c,
    {
      profile,
      temporary_password: effectivePwd,
      role_status: "pending_nda",
    },
    undefined,
    201
  );
});
