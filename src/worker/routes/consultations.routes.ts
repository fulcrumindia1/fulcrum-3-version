// =============================================================================
// FULCRUM-INDIA 3.0 — Consultations, Directives & Case Discussions Routes
// =============================================================================

import { Hono } from "hono";
import {
  adminDirectiveResponseSchema,
  aspirantReplyConsultationSchema,
  consultationStatusTransitionSchema,
  createCaseMessageSchema,
  createConsultationSchema,
  createMentorAdminQuerySchema,
  createMentorConsultationSchema,
  mentorReplyConsultationSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth, requireSoleAdmin } from "../middleware/auth";
import {
  adminRespondToMentorQuery,
  aspirantRespondConsultation,
  createAspirantConsultation,
  createCaseMessage,
  createMentorAdminQuery,
  createMentorInitiatedConsultation,
  listCaseMessages,
  listConsultations,
  listMentorAdminQueries,
  mentorRespondConsultation,
  updateConsultationLifecycle,
} from "../services/consultations.service";

export const consultationRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

consultationRoutes.use("*", requireAuth());

// GET /api/v1/consultations?workspace=aspirant|guide|sme|admin&aspirantId=...
consultationRoutes.get("/", async (c) => {
  const actor = c.get("actor")!;
  const wsParam = (c.req.query("workspace") || (actor.isSoleAdmin ? "admin" : actor.baseRole)) as
    | "aspirant"
    | "guide"
    | "sme"
    | "admin";
  const effectiveWs = wsParam === "admin" && !actor.isSoleAdmin ? "aspirant" : wsParam;
  const rows = await listConsultations(c.get("adminClient"), actor, {
    workspace: effectiveWs,
    aspirantId: c.req.query("aspirantId") || undefined,
  });
  return ok(c, rows);
});

// POST /api/v1/consultations (Aspirant creates consultation to Guide or SME)
consultationRoutes.post("/", async (c) => {
  const body = await parseJsonBody(c, createConsultationSchema);
  const created = await createAspirantConsultation(c.get("adminClient"), c.get("actor")!, {
    subject: body.subject,
    message: body.message,
    priority: body.priority,
    category: body.category,
    categoryDetail: body.category_detail,
    targetRole: body.target_role,
    assignedGuideId: body.assigned_guide_id,
    assignedSmeId: body.assigned_sme_id,
  });
  return ok(c, created, undefined, 201);
});

// POST /api/v1/consultations/mentor-initiated (Guide or SME proactive check-in)
consultationRoutes.post("/mentor-initiated", async (c) => {
  const body = await parseJsonBody(c, createMentorConsultationSchema);
  const created = await createMentorInitiatedConsultation(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    mentorRole: body.mentor_role,
    subject: body.subject,
    message: body.message,
    priority: body.priority,
    category: body.category,
    categoryDetail: body.category_detail,
  });
  return ok(c, created, undefined, 201);
});

// POST /api/v1/consultations/:id/mentor-reply
consultationRoutes.post("/:id/mentor-reply", async (c) => {
  const id = c.req.param("id");
  const body = await parseJsonBody(c, mentorReplyConsultationSchema);
  const updated = await mentorRespondConsultation(c.get("adminClient"), c.get("actor")!, id, {
    mentorRole: body.mentor_role,
    newStatus: body.new_status,
    response: body.response,
  });
  return ok(c, updated);
});

// POST /api/v1/consultations/:id/aspirant-reply
consultationRoutes.post("/:id/aspirant-reply", async (c) => {
  const id = c.req.param("id");
  const body = await parseJsonBody(c, aspirantReplyConsultationSchema);
  const updated = await aspirantRespondConsultation(c.get("adminClient"), c.get("actor")!, id, body.response);
  return ok(c, updated);
});

// POST /api/v1/consultations/:id/status (Resolve / End OR Reopen consultation — Aspirant, Assigned Guide/SME, Admin)
consultationRoutes.post("/:id/status", async (c) => {
  const id = c.req.param("id");
  const body = await parseJsonBody(c, consultationStatusTransitionSchema);
  const updated = await updateConsultationLifecycle(c.get("adminClient"), c.get("actor")!, id, {
    action: body.action,
    actorRole: body.actor_role,
    closingNote: body.closing_note,
  });
  return ok(c, updated);
});

// ── Mentor Inquiries & Administrative Directives (Two-Tier Governance) ──

consultationRoutes.get("/directives", async (c) => {
  const actor = c.get("actor")!;
  const isMentorOrAdmin =
    actor.isSoleAdmin ||
    (actor.activeRoles.includes("guide") && actor.ndaAcceptedGuide) ||
    (actor.activeRoles.includes("sme") && actor.ndaAcceptedSme);
  if (!isMentorOrAdmin) {
    throw new AppError(403, "DIRECTIVES_FORBIDDEN", "Mentor-to-Admin governance directives are restricted to NDA-certified Mentors and Administration.");
  }
  const aspirantId = c.req.query("aspirantId") || undefined;
  const rows = await listMentorAdminQueries(c.get("adminClient"), {
    mentorId: actor.isSoleAdmin ? undefined : actor.id,
    aspirantId,
  });
  return ok(c, rows);
});

consultationRoutes.post("/directives", async (c) => {
  const body = await parseJsonBody(c, createMentorAdminQuerySchema);
  const created = await createMentorAdminQuery(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    mentorRole: body.mentor_role,
    subject: body.subject,
    message: body.message,
    priority: body.priority,
  });
  return ok(c, created, undefined, 201);
});

consultationRoutes.post("/directives/:id/respond", requireSoleAdmin, async (c) => {
  const id = c.req.param("id")!;
  const body = await parseJsonBody(c, adminDirectiveResponseSchema);
  const updated = await adminRespondToMentorQuery(c.get("adminClient"), c.get("actor")!.id, id, {
    directive: body.directive,
    newStatus: body.new_status,
    assignCoGuideId: body.assign_co_guide_id,
    assignSmeId: body.assign_sme_id,
  });
  return ok(c, updated);
});

// ── Case Discussions & Private Advisory Notes ──

consultationRoutes.get("/discussions/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const ws = (c.req.query("workspace") || (actor.isSoleAdmin ? "admin" : "aspirant")) as
    | "aspirant"
    | "guide"
    | "sme"
    | "admin";
  const rows = await listCaseMessages(c.get("adminClient"), actor, aspirantId, ws);
  return ok(c, rows);
});

consultationRoutes.post("/discussions", async (c) => {
  const body = await parseJsonBody(c, createCaseMessageSchema);
  const created = await createCaseMessage(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    authorRole: body.author_role,
    title: body.title,
    message: body.message,
    isPrivateMentorNote: body.is_private_mentor_note,
    attachments: body.attachments,
  });
  return ok(c, created, undefined, 201);
});
