// =============================================================================
// FULCRUM-INDIA 3.0 — Profiles & Private Photo Storage Routes (/api/v1/profiles)
// =============================================================================

import { Hono } from "hono";
import { aspirantProfileUpdateSchema, mentorProfileUpdateSchema } from "@shared/schemas/validation";
import { calculateProfileCompletion } from "@shared/domain/profile-completion";
import type { ProfileRow } from "@shared/types/database";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth, requireSoleAdmin } from "../middleware/auth";
import { assertCanAccessAspirantCase } from "../services/journey.service";
import {
  deleteAspirantPhoto,
  deleteProfessionalPhoto,
  getAspirantPhotoSignedUrl,
  getProfessionalPhotoSignedUrl,
  uploadAspirantPhoto,
  uploadProfessionalPhoto,
} from "../services/photos.service";

export const profileRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

profileRoutes.use("*", requireAuth());

// GET /api/v1/profiles/me
profileRoutes.get("/me", async (c) => {
  const actor = c.get("actor")!;
  return ok(c, actor.sessionContext.user);
});

// PATCH /api/v1/profiles/me/aspirant
profileRoutes.patch("/me/aspirant", async (c) => {
  const body = await parseJsonBody(c, aspirantProfileUpdateSchema);
  const actor = c.get("actor")!;
  const userClient = c.get("userClient")!;
  const existing = actor.sessionContext.user;
  const pData = { ...(existing.profile_data || {}) };

  if (body.personal) pData.personal = { ...(pData.personal || {}), ...body.personal };
  if (body.professional) pData.professional = { ...(pData.professional || {}), ...body.professional };
  if (body.business) pData.business = { ...(pData.business || {}), ...body.business };
  if (body.demographics) pData.demographics = { ...(pData.demographics || {}), ...body.demographics };
  if (body.assistance_need) pData.assistance_need = { ...(pData.assistance_need || {}), ...body.assistance_need };

  const updates = {
    full_name: body.full_name ?? existing.full_name,
    phone: body.phone ?? existing.phone,
    district: body.district ?? existing.district,
    state: body.state ?? existing.state,
    profile_data: pData,
    updated_at: new Date().toISOString(),
  };

  // Caller-scoped RLS update!
  const { data, error } = await userClient
    .from("profiles")
    .update(updates)
    .eq("id", actor.id)
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "PROFILE_UPDATE_FAILED", error?.message || "Failed to update profile.");

  const updated = data as ProfileRow;
  updated.completion_pct = calculateProfileCompletion(updated);
  return ok(c, updated);
});

// PATCH /api/v1/profiles/me/mentor
profileRoutes.patch("/me/mentor", async (c) => {
  const body = await parseJsonBody(c, mentorProfileUpdateSchema);
  const actor = c.get("actor")!;
  const userClient = c.get("userClient")!;
  const existing = actor.sessionContext.user;
  const pData = { ...(existing.profile_data || {}) };

  if (body.expertise !== undefined) pData.expertise = body.expertise;
  if (body.bio !== undefined) pData.bio = body.bio;
  if (body.industry !== undefined) pData.industry = body.industry;
  pData.professional = {
    ...(pData.professional || {}),
    ...(body.expertise !== undefined ? { expertise: body.expertise } : {}),
    ...(body.bio !== undefined ? { bio: body.bio } : {}),
    ...(body.industry !== undefined ? { industry: body.industry } : {}),
    ...(body.credentials !== undefined ? { credentials: body.credentials } : {}),
    ...(body.linkedin !== undefined ? { linkedin: body.linkedin } : {}),
  };

  const { data, error } = await userClient
    .from("profiles")
    .update({
      full_name: body.full_name ?? existing.full_name,
      phone: body.phone ?? existing.phone,
      district: body.district ?? existing.district,
      state: body.state ?? existing.state,
      profile_data: pData,
      updated_at: new Date().toISOString(),
    })
    .eq("id", actor.id)
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "MENTOR_UPDATE_FAILED", error?.message || "Failed to update mentor profile.");
  return ok(c, data);
});

// PATCH /api/v1/profiles/:userId/mentor (Admin editing mentor record)
profileRoutes.patch("/:userId/mentor", requireSoleAdmin, async (c) => {
  const userId = c.req.param("userId");
  const body = await parseJsonBody(c, mentorProfileUpdateSchema);
  const admin = c.get("adminClient");

  const { data: existing } = await admin.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!existing) throw new AppError(404, "PROFILE_NOT_FOUND", "Mentor profile not found.");
  const pData = { ...((existing.profile_data as Record<string, unknown>) || {}) };
  if (body.expertise !== undefined) pData.expertise = body.expertise;
  if (body.bio !== undefined) pData.bio = body.bio;
  if (body.industry !== undefined) pData.industry = body.industry;

  const { data, error } = await admin
    .from("profiles")
    .update({
      full_name: body.full_name ?? existing.full_name,
      phone: body.phone ?? existing.phone,
      district: body.district ?? existing.district,
      state: body.state ?? existing.state,
      profile_data: pData,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "UPDATE_FAILED", error?.message || "Failed to update mentor.");
  return ok(c, data);
});

// GET /api/v1/profiles (Admin paginated directory by role, district, search)
profileRoutes.get("/", requireSoleAdmin, async (c) => {
  const admin = c.get("adminClient");
  const role = c.req.query("role") || "aspirant";
  const search = (c.req.query("search") || "").trim().toLowerCase();
  const district = c.req.query("district") || "ALL";
  const page = Math.max(1, Number(c.req.query("page") || 1));
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query("pageSize") || 25)));

  const [profRes, rolesRes] = await Promise.all([
    admin.from("profiles").select("*").order("created_at", { ascending: false }),
    admin.from("user_roles").select("*"),
  ]);

  const grantsByUser = new Map<string, Array<{ role: string; status: string }>>();
  for (const r of rolesRes.data || []) {
    const arr = grantsByUser.get(r.user_id) || [];
    arr.push(r);
    grantsByUser.set(r.user_id, arr);
  }

  let rows = ((profRes.data || []) as ProfileRow[]).map((p) => {
    const grants = grantsByUser.get(p.id) || [];
    const activeRoles = grants.filter((g) => g.status === "active").map((g) => g.role);
    if (p.role === "aspirant" && !activeRoles.includes("aspirant")) activeRoles.push("aspirant");
    return {
      ...p,
      completion_pct: calculateProfileCompletion(p),
      active_roles: activeRoles,
      role_grants: grants,
    };
  });

  if (role !== "ALL") {
    rows = rows.filter((p) => {
      if (role === "aspirant") {
        return p.role !== "admin" && (p.role === "aspirant" || p.active_roles.includes("aspirant"));
      }
      return p.role === role || p.role_grants.some((g) => g.role === role && g.status !== "revoked");
    });
  }
  if (district && district !== "ALL") {
    rows = rows.filter((p) => (p.district || "").toLowerCase() === district.toLowerCase());
  }
  if (search) {
    rows = rows.filter((p) =>
      `${p.full_name} ${p.email} ${p.phone || ""} ${p.district || ""} ${p.profile_data?.business?.business_name || ""}`
        .toLowerCase()
        .includes(search)
    );
  }

  const total = rows.length;
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);
  return ok(c, paged, { total, page, pageSize });
});

// GET /api/v1/profiles/:userId (Strictly actor-authorized!)
profileRoutes.get("/:userId", async (c) => {
  const userId = c.req.param("userId");
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");

  await assertCanAccessAspirantCase(admin, actor, userId);

  const { data: profile } = await admin.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!profile) throw new AppError(404, "PROFILE_NOT_FOUND", "Profile not found.");

  const out = { ...(profile as ProfileRow), completion_pct: calculateProfileCompletion(profile as ProfileRow) };
  if (!actor.isSoleAdmin && actor.id !== userId) {
    delete out.retention_notes;
    delete out.deletion_requested_by;
  }
  return ok(c, out);
});

// ── Private Photo Endpoints ──

profileRoutes.get("/:userId/photo/aspirant", async (c) => {
  const userId = c.req.param("userId");
  const result = await getAspirantPhotoSignedUrl(c.get("adminClient"), c.get("actor")!, userId);
  return ok(c, result);
});

profileRoutes.post("/:userId/photo/aspirant", async (c) => {
  const userId = c.req.param("userId");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw new AppError(400, "FILE_REQUIRED", "Image file is required.");
  const uploaded = file as File;
  const buf = await uploaded.arrayBuffer();
  const result = await uploadAspirantPhoto(c.get("adminClient"), c.get("actor")!, userId, buf, uploaded.type);
  return ok(c, result, undefined, 201);
});

profileRoutes.delete("/:userId/photo/aspirant", async (c) => {
  const userId = c.req.param("userId");
  const result = await deleteAspirantPhoto(c.get("adminClient"), c.get("actor")!, userId);
  return ok(c, result);
});

profileRoutes.get("/:userId/photo/professional", async (c) => {
  const userId = c.req.param("userId");
  const result = await getProfessionalPhotoSignedUrl(c.get("adminClient"), c.get("actor")!, userId);
  return ok(c, result);
});

profileRoutes.post("/:userId/photo/professional", async (c) => {
  const userId = c.req.param("userId");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw new AppError(400, "FILE_REQUIRED", "Image file is required.");
  const uploaded = file as File;
  const buf = await uploaded.arrayBuffer();
  const result = await uploadProfessionalPhoto(c.get("adminClient"), c.get("actor")!, userId, buf, uploaded.type);
  return ok(c, result, undefined, 201);
});

profileRoutes.delete("/:userId/photo/professional", async (c) => {
  const userId = c.req.param("userId");
  const result = await deleteProfessionalPhoto(c.get("adminClient"), c.get("actor")!, userId);
  return ok(c, result);
});
