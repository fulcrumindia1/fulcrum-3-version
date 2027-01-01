// =============================================================================
// FULCRUM-INDIA 3.0 — Authentication, Authorization & Security Middleware
// Non-negotiable security invariants:
// 1. Identity derived strictly from verified Supabase JWT (never client UUID/role).
// 2. Sole Administrator invariant strictly locked to fulcrumindia1@gmail.com.
// 3. Fail-closed account lifecycle gate (SUSPENDED / ARCHIVED blocked).
// 4. NDA enforcement for Guide and SME workspaces.
// =============================================================================

import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import { SOLE_ADMIN_EMAIL } from "@shared/constants/taxonomy";
import type { AccountStatus, AuthSessionContext, ProfileRow, UserRole, UserRoleRow } from "@shared/types/database";
import { calculateProfileCompletion } from "@shared/domain/profile-completion";
import type { AppVariables, VerifiedActor, WorkerEnv } from "../lib/env";
import { AppError, logAudit } from "../lib/errors";
import { createAdminClient, createCallerClient } from "../lib/supabase";

export type WorkerContext = Context<{ Bindings: WorkerEnv; Variables: AppVariables }>;

export function getSoleAdminEmail(env: WorkerEnv): string {
  return (env.SOLE_ADMIN_EMAIL || SOLE_ADMIN_EMAIL).trim().toLowerCase();
}

export function extractBearerToken(c: WorkerContext): string | null {
  const authHeader = c.req.header("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = getCookie(c, "fulcrum_access_token");
  return cookieToken?.trim() || null;
}

export async function buildVerifiedActor(
  env: WorkerEnv,
  jwt: string
): Promise<{ actor: VerifiedActor; userClient: ReturnType<typeof createCallerClient>; adminClient: ReturnType<typeof createAdminClient> }> {
  const userClient = createCallerClient(env, jwt);
  const adminClient = createAdminClient(env);

  // Cryptographically verify JWT via Supabase Auth
  const { data: authData, error: authErr } = await userClient.auth.getUser(jwt);
  if (authErr || !authData?.user) {
    throw new AppError(401, "UNAUTHORIZED", "Invalid or expired authentication session.");
  }

  const authUser = authData.user;
  const uid = authUser.id;
  const email = (authUser.email || "").trim().toLowerCase();
  const soleAdminEmail = getSoleAdminEmail(env);

  // Fetch profile, role grants, and legal acceptances concurrently
  const [profRes, rolesRes, legalRes] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", uid).maybeSingle(),
    adminClient.from("user_roles").select("*").eq("user_id", uid),
    adminClient.from("legal_acceptances").select("doc_type, roles_covered, status").eq("user_id", uid),
  ]);

  if (profRes.error || !profRes.data) {
    throw new AppError(403, "PROFILE_NOT_FOUND", "Account profile not found or inaccessible.");
  }

  const profile = profRes.data as ProfileRow;
  profile.completion_pct = calculateProfileCompletion(profile);

  const isSoleAdmin =
    email === soleAdminEmail &&
    String(profile.role || "").trim().toLowerCase() === "admin";

  // Sanitize role grants — NEVER allow non-sole-admin accounts to hold admin roles
  let grants = (rolesRes.data || []) as UserRoleRow[];
  if (!isSoleAdmin) {
    grants = grants.filter(
      (g) => !["admin", "district_admin", "operational_admin"].includes(String(g.role).toLowerCase())
    );
  }

  let baseRole = String(profile.role || "aspirant").trim().toLowerCase() as UserRole;
  if (!isSoleAdmin && !["aspirant", "guide", "sme"].includes(baseRole)) {
    baseRole = "aspirant";
  }

  if (isSoleAdmin) {
    grants = grants.filter((g) => g.role !== "aspirant");
    if (!grants.some((g) => g.role === "admin")) {
      grants.push({
        id: `role_${uid}_admin`,
        user_id: uid,
        role: "admin",
        status: "active",
        granted_by: null,
        granted_at: profile.created_at,
        activated_at: profile.created_at,
        suspended_at: null,
        revoked_at: null,
        revocation_reason: null,
        created_at: profile.created_at,
        updated_at: profile.updated_at,
      });
    }
  } else {
    // Only synthesize base 'aspirant' role if missing; NEVER synthesize guide/sme!
    if (baseRole === "aspirant" && !grants.some((g) => g.role === "aspirant")) {
      grants.push({
        id: `role_${uid}_aspirant`,
        user_id: uid,
        role: "aspirant",
        status: "active",
        granted_by: null,
        granted_at: profile.created_at,
        activated_at: profile.created_at,
        suspended_at: null,
        revoked_at: null,
        revocation_reason: null,
        created_at: profile.created_at,
        updated_at: profile.updated_at,
      });
    }
  }

  const activeRoles = grants
    .filter((g) => g.status === "active")
    .map((g) => g.role as UserRole);
  const pendingNdaRoles = grants
    .filter((g) => g.status === "pending_nda")
    .map((g) => g.role as UserRole);

  // Legal acceptances
  const acceptances = (legalRes.data || []) as Array<{
    doc_type: string;
    roles_covered: unknown;
    status?: string;
  }>;
  const termsAccepted =
    isSoleAdmin ||
    acceptances.some((a) => a.doc_type === "terms_and_conditions");

  const checkNda = (role: "guide" | "sme") =>
    acceptances.some((a) => {
      if (!["nda_dual", "nda_guide", "nda_sme"].includes(a.doc_type)) return false;
      if (a.doc_type === "nda_dual" || a.doc_type === `nda_${role}`) return true;
      const covered = Array.isArray(a.roles_covered) ? a.roles_covered : [];
      return covered.includes(role);
    });

  const ndaAcceptedGuide = checkNda("guide");
  const ndaAcceptedSme = checkNda("sme");

  // Account lifecycle status (fail-closed)
  const rawStatus = String(profile.account_status || "").trim().toUpperCase();
  let accountStatus: AccountStatus;
  if (["ACTIVE", "TEMPORARILY_SUSPENDED", "ARCHIVED", "PENDING_DELETION"].includes(rawStatus)) {
    accountStatus = rawStatus as AccountStatus;
  } else {
    accountStatus = profile.is_active === false ? "TEMPORARILY_SUSPENDED" : "ACTIVE";
  }

  const requiresPasswordChange = Boolean(profile.profile_data?.temp_password_issued);

  const sessionContext: AuthSessionContext = {
    user: { ...profile, active_roles: activeRoles, role_grants: grants },
    active_roles: activeRoles,
    pending_nda_roles: pendingNdaRoles,
    role_grants: grants,
    terms_accepted: termsAccepted,
    nda_accepted_guide: ndaAcceptedGuide,
    nda_accepted_sme: ndaAcceptedSme,
    account_status: accountStatus,
    legal_hold: Boolean(profile.legal_hold),
    deletion_scheduled_for: profile.deletion_scheduled_for ?? null,
    requires_password_change: requiresPasswordChange,
    is_sole_admin: isSoleAdmin,
  };

  const actor: VerifiedActor = {
    id: uid,
    email,
    jwt,
    isSoleAdmin,
    baseRole,
    activeRoles,
    pendingNdaRoles,
    termsAccepted,
    ndaAcceptedGuide,
    ndaAcceptedSme,
    accountStatus,
    legalHold: Boolean(profile.legal_hold),
    sessionContext,
  };

  return { actor, userClient, adminClient };
}

/**
 * Requires a valid Supabase JWT and active account (unless allowRestrictedLifecycle=true).
 */
export function requireAuth(options: { allowRestrictedLifecycle?: boolean } = {}) {
  return async (c: WorkerContext, next: Next) => {
    const jwt = extractBearerToken(c);
    if (!jwt) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication token is required.");
    }

    const { actor, userClient, adminClient } = await buildVerifiedActor(c.env, jwt);

    if (!options.allowRestrictedLifecycle) {
      if (actor.accountStatus === "TEMPORARILY_SUSPENDED") {
        const reason = actor.sessionContext.user.lifecycle_reason || actor.sessionContext.user.status_reason || "Administrative review";
        throw new AppError(403, "ACCOUNT_SUSPENDED", `Account is temporarily suspended: ${reason}. Contact ${getSoleAdminEmail(c.env)}.`);
      }
      if (actor.accountStatus === "ARCHIVED") {
        const reason = actor.sessionContext.user.lifecycle_reason || actor.sessionContext.user.status_reason || "Institutional archival";
        throw new AppError(403, "ACCOUNT_ARCHIVED", `Account is archived: ${reason}. Historical records are preserved.`);
      }
      if (actor.accountStatus === "PENDING_DELETION") {
        throw new AppError(403, "ACCOUNT_PENDING_DELETION", "Account is pending deletion review. Ordinary operations are restricted until closure is cancelled.");
      }
      if (actor.sessionContext.user.is_active === false) {
        throw new AppError(403, "ACCOUNT_INACTIVE", "Account access is marked inactive by administration.");
      }
    }

    c.set("actor", actor);
    c.set("userClient", userClient);
    c.set("adminClient", adminClient);
    await next();
  };
}

/**
 * Enforces Sole Platform Administrator invariant (fulcrumindia1@gmail.com).
 */
export async function requireSoleAdmin(c: WorkerContext, next: Next) {
  const actor = c.get("actor");
  if (!actor || !actor.isSoleAdmin) {
    logAudit("warn", "security", "sole_admin_denied", {
      actorId: actor?.id ?? null,
      path: c.req.path,
    });
    throw new AppError(
      403,
      "SOLE_ADMIN_REQUIRED",
      `Unauthorized: Only the Sole Platform Administrator (${getSoleAdminEmail(c.env)}) has authority to perform this action.`
    );
  }
  await next();
}

/**
 * Enforces that the authenticated actor holds an active role grant AND
 * has completed mandatory NDA acceptance for mentor workspaces (guide / sme).
 */
export function requireWorkspaceRole(role: "aspirant" | "guide" | "sme" | "admin") {
  return async (c: WorkerContext, next: Next) => {
    const actor = c.get("actor");
    if (!actor) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
    }
    if (role === "admin") {
      if (!actor.isSoleAdmin) {
        throw new AppError(403, "FORBIDDEN", "Administrator workspace access denied.");
      }
      await next();
      return;
    }

    if (actor.isSoleAdmin) {
      await next();
      return;
    }

    if (!actor.activeRoles.includes(role)) {
      if (actor.pendingNdaRoles.includes(role)) {
        throw new AppError(403, "NDA_REQUIRED", `Your ${role.toUpperCase()} role is pending mandatory NDA execution.`);
      }
      throw new AppError(403, "ROLE_REQUIRED", `Active ${role.toUpperCase()} role grant is required for this workspace.`);
    }

    if (role === "guide" && !actor.ndaAcceptedGuide) {
      throw new AppError(403, "NDA_REQUIRED", "Verified Guide Confidentiality & Non-Disclosure Agreement (NDA) is required.");
    }
    if (role === "sme" && !actor.ndaAcceptedSme) {
      throw new AppError(403, "NDA_REQUIRED", "Verified SME Confidentiality & Non-Disclosure Agreement (NDA) is required.");
    }

    await next();
  };
}

/**
 * Optional Cloudflare Turnstile verification for public auth routes.
 */
export async function verifyTurnstileIfEnabled(env: WorkerEnv, token?: string, ip?: string): Promise<void> {
  if (!env.TURNSTILE_SECRET_KEY) return;
  if (!token) {
    throw new AppError(400, "TURNSTILE_REQUIRED", "Security verification challenge is required.");
  }
  const form = new URLSearchParams();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", token);
  if (ip) form.set("remoteip", ip);

  const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  const result = (await resp.json()) as { success?: boolean };
  if (!result.success) {
    throw new AppError(403, "TURNSTILE_FAILED", "Security verification failed. Please retry.");
  }
}

/**
 * Lightweight in-isolate sliding-window burst fallback when Cloudflare's
 * distributed Rate Limiting binding is unavailable (e.g. local dev).
 * Disabled automatically under automated test runners when no binding is set.
 */
const localRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkInIsolateRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = localRateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    // Periodic eviction to keep isolate memory bounded
    if (localRateBuckets.size > 500) {
      for (const [k, v] of localRateBuckets.entries()) {
        if (now >= v.resetAt) localRateBuckets.delete(k);
      }
    }
    localRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

/**
 * Cloudflare Rate Limiting middleware for public authentication routes.
 * Uses native AUTH_RATE_LIMITER binding (20 req/min/IP) with in-isolate fallback.
 */
export async function applyAuthRateLimit(c: WorkerContext, next: Next) {
  const clientIp = c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
  if (c.env.AUTH_RATE_LIMITER) {
    const { success } = await c.env.AUTH_RATE_LIMITER.limit({ key: `auth:${clientIp}` });
    if (!success) {
      logAudit("warn", "security", "auth_rate_limited", { path: c.req.path });
      throw new AppError(429, "RATE_LIMITED", "Too many authentication requests. Please wait a minute and retry.");
    }
  } else if (c.env.APP_ENV === "production" || c.env.APP_ENV === "staging") {
    if (!checkInIsolateRateLimit(`auth:${clientIp}`, 20, 60_000)) {
      logAudit("warn", "security", "auth_rate_limited_fallback", { path: c.req.path });
      throw new AppError(429, "RATE_LIMITED", "Too many authentication requests. Please wait a minute and retry.");
    }
  }
  await next();
}

/**
 * Cloudflare Rate Limiting middleware for Hermes MCP gateway (60 req/min/IP).
 */
export async function applyMcpRateLimit(c: WorkerContext, next: Next) {
  const clientIp = c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
  const limiter = c.env.MCP_RATE_LIMITER || c.env.AUTH_RATE_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `mcp:${clientIp}` });
    if (!success) {
      logAudit("warn", "hermes_mcp", "mcp_rate_limited", { path: c.req.path });
      throw new AppError(429, "RATE_LIMITED", "Too many MCP requests. Please slow down and retry shortly.");
    }
  } else if (c.env.APP_ENV === "production" || c.env.APP_ENV === "staging") {
    if (!checkInIsolateRateLimit(`mcp:${clientIp}`, 60, 60_000)) {
      logAudit("warn", "hermes_mcp", "mcp_rate_limited_fallback", { path: c.req.path });
      throw new AppError(429, "RATE_LIMITED", "Too many MCP requests. Please slow down and retry shortly.");
    }
  }
  await next();
}
