// =============================================================================
// FULCRUM-INDIA 3.0 — Relationships, Assignments & Multi-Role Grants Routes
// =============================================================================

import { Hono } from "hono";
import {
  assignMentorSchema,
  grantRoleSchema,
  roleMutationSchema,
  unassignMentorSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth, requireSoleAdmin, requireWorkspaceRole } from "../middleware/auth";
import { assertCanAccessAspirantCase } from "../services/journey.service";
import {
  assignGuide,
  assignSme,
  getAspirantMentors,
  getAssignedAspirantsForMentor,
  getAssignmentHistory,
  grantUserRole,
  reinstateUserRole,
  revokeUserRole,
  suspendUserRole,
  unassignGuide,
  unassignSme,
} from "../services/relationships.service";

export const relationshipRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

relationshipRoutes.use("*", requireAuth());

// GET /api/v1/relationships/mentors/:aspirantId
relationshipRoutes.get("/mentors/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");
  await assertCanAccessAspirantCase(admin, actor, aspirantId);
  const mentors = await getAspirantMentors(admin, aspirantId);
  return ok(c, mentors);
});

// GET /api/v1/relationships/guide/caseload
relationshipRoutes.get("/guide/caseload", requireWorkspaceRole("guide"), async (c) => {
  const actor = c.get("actor")!;
  const aspirants = await getAssignedAspirantsForMentor(c.get("adminClient"), actor.id, "guide");
  return ok(c, aspirants);
});

// GET /api/v1/relationships/sme/caseload
relationshipRoutes.get("/sme/caseload", requireWorkspaceRole("sme"), async (c) => {
  const actor = c.get("actor")!;
  const aspirants = await getAssignedAspirantsForMentor(c.get("adminClient"), actor.id, "sme");
  return ok(c, aspirants);
});

// GET /api/v1/relationships/all (Admin overview)
relationshipRoutes.get("/all", requireSoleAdmin, async (c) => {
  const admin = c.get("adminClient");
  const { data } = await admin.from("relationships").select("*").eq("status", "active");
  return ok(c, data || []);
});

// POST /api/v1/relationships/assign-guide (Admin ONLY)
relationshipRoutes.post("/assign-guide", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, assignMentorSchema);
  const res = await assignGuide(c.get("adminClient"), {
    aspirantId: body.aspirant_id,
    guideId: body.mentor_id,
    adminId: c.get("actor")!.id,
    mode: body.mode,
    replaceTargetId: body.replace_target_id,
    notes: body.notes,
    allowPendingNda: body.allow_pending_nda,
    expectedExistingIds: body.expected_existing_ids,
  });
  return ok(c, res);
});

// POST /api/v1/relationships/assign-sme (Admin ONLY)
relationshipRoutes.post("/assign-sme", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, assignMentorSchema);
  const res = await assignSme(c.get("adminClient"), {
    aspirantId: body.aspirant_id,
    smeId: body.mentor_id,
    adminId: c.get("actor")!.id,
    mode: body.mode,
    replaceTargetId: body.replace_target_id,
    notes: body.notes,
    allowPendingNda: body.allow_pending_nda,
    expectedExistingIds: body.expected_existing_ids,
  });
  return ok(c, res);
});

// POST /api/v1/relationships/unassign-guide (Admin ONLY)
relationshipRoutes.post("/unassign-guide", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, unassignMentorSchema);
  const res = await unassignGuide(c.get("adminClient"), {
    aspirantId: body.aspirant_id,
    guideId: body.mentor_id,
    adminId: c.get("actor")!.id,
    reason: body.reason,
  });
  return ok(c, res);
});

// POST /api/v1/relationships/unassign-sme (Admin ONLY)
relationshipRoutes.post("/unassign-sme", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, unassignMentorSchema);
  const res = await unassignSme(c.get("adminClient"), {
    aspirantId: body.aspirant_id,
    smeId: body.mentor_id,
    adminId: c.get("actor")!.id,
    reason: body.reason,
  });
  return ok(c, res);
});

// GET /api/v1/relationships/history
relationshipRoutes.get("/history", async (c) => {
  const actor = c.get("actor")!;
  const aspirantId = c.req.query("aspirantId");
  const mentorId = c.req.query("mentorId");

  if (!actor.isSoleAdmin) {
    if (aspirantId && aspirantId !== actor.id) {
      await assertCanAccessAspirantCase(c.get("adminClient"), actor, aspirantId);
    } else if (mentorId && mentorId !== actor.id) {
      throw new AppError(403, "FORBIDDEN", "Cannot inspect another mentor's assignment history.");
    } else if (!aspirantId && !mentorId) {
      const history = await getAssignmentHistory(c.get("adminClient"), { mentorId: actor.id });
      return ok(c, history);
    }
  }

  const history = await getAssignmentHistory(c.get("adminClient"), {
    aspirantId: aspirantId || undefined,
    mentorId: mentorId || undefined,
  });
  return ok(c, history);
});

// ── Multi-Role Grants Routes (/api/v1/roles) ──

export const roleRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();
roleRoutes.use("*", requireAuth());

roleRoutes.get("/multi-role-users", requireSoleAdmin, async (c) => {
  const admin = c.get("adminClient");
  const [profRes, roleRes] = await Promise.all([
    admin.from("profiles").select("id, email, full_name, role, district, phone, is_active, account_status, legal_hold, created_at").order("created_at", { ascending: false }),
    admin.from("user_roles").select("*"),
  ]);

  const byUser = new Map<string, Array<Record<string, unknown>>>();
  for (const r of roleRes.data || []) {
    const arr = byUser.get(r.user_id) || [];
    arr.push(r);
    byUser.set(r.user_id, arr);
  }

  const rows = (profRes.data || []).map((p) => {
    const grants = byUser.get(p.id) || [];
    return {
      ...p,
      role_grants: grants,
      active_roles: grants.filter((g) => g.status === "active").map((g) => g.role),
      pending_roles: grants.filter((g) => g.status === "pending_nda").map((g) => g.role),
    };
  });
  return ok(c, rows);
});

roleRoutes.post("/grant", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, grantRoleSchema);
  const res = await grantUserRole(c.get("adminClient"), {
    userId: body.user_id,
    role: body.role,
    grantedBy: c.get("actor")!.id,
    requireNda: body.require_nda,
  });
  return ok(c, res, undefined, 201);
});

roleRoutes.post("/revoke", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, roleMutationSchema);
  const res = await revokeUserRole(c.get("adminClient"), {
    userId: body.user_id,
    role: body.role,
    reason: body.reason,
    revokedBy: c.get("actor")!.id,
  });
  return ok(c, res);
});

roleRoutes.post("/suspend", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, roleMutationSchema);
  if (body.role === "aspirant") {
    throw new AppError(400, "BASE_ROLE_PROTECTED", "The base Aspirant role cannot be suspended.");
  }
  const res = await suspendUserRole(c.get("adminClient"), {
    userId: body.user_id,
    role: body.role,
    reason: body.reason,
    suspendedBy: c.get("actor")!.id,
  });
  return ok(c, res);
});

roleRoutes.post("/reinstate", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, roleMutationSchema);
  if (body.role === "aspirant") {
    throw new AppError(400, "INVALID_ROLE", "Only Guide and SME role grants can be reinstated.");
  }
  const res = await reinstateUserRole(c.get("adminClient"), {
    userId: body.user_id,
    role: body.role,
    reinstatedBy: c.get("actor")!.id,
  });
  return ok(c, res);
});
