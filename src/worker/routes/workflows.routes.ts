// =============================================================================
// FULCRUM-INDIA 3.0 — Bespoke 1-on-1 Mentorship Workflows Routes (/api/v1/workflows)
// =============================================================================

import { Hono } from "hono";
import { z } from "zod";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import {
  completeSessionWrapUp,
  confirmOrCancelSession,
  createCaseActionItem,
  deleteCaseActionItem,
  deleteCaseDocument,
  getCaseDocumentSignedUrl,
  getCaseWorkflowHub,
  reviewCaseDocument,
  scheduleMentorshipSession,
  submitSessionPulse,
  updateCaseActionItem,
  updateCaseMentorBrief,
  uploadCaseDocument,
} from "../services/mentorship-workflows.service";

const createActionSchema = z.object({
  title: z.string().trim().min(2, "Action title is required").max(200),
  description: z.string().trim().max(1500).optional(),
  owner_role: z.enum(["aspirant", "guide", "sme"]).default("aspirant"),
  due_date: z.string().trim().max(20).optional().nullable(),
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]).default("MEDIUM"),
});

const updateActionSchema = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "SUBMITTED", "VERIFIED"]).optional(),
  graduate_to_journey: z.boolean().optional(),
});

const reviewDocSchema = z.object({
  review_status: z.enum(["UNDER_REVIEW", "VERIFIED", "NEEDS_REVISION"]),
  review_note: z.string().trim().max(1000).optional(),
});

const scheduleSessionSchema = z.object({
  title: z.string().trim().min(2, "Session topic is required").max(180),
  scheduled_for: z.string().trim().min(8, "Date & time is required"),
  duration_minutes: z.coerce.number().int().min(10).max(240).default(30),
  mode: z.enum(["PHONE", "GOOGLE_MEET", "ZOOM", "IN_PERSON"]).default("GOOGLE_MEET"),
  meeting_link: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const parsed = new URL(v);
          return parsed.protocol === "https:" || parsed.protocol === "http:";
        } catch {
          return false;
        }
      },
      { message: "Meeting link must be a valid https:// or http:// URL." }
    )
    .optional()
    .nullable(),
  agenda: z.string().trim().max(1500).optional(),
});

const sessionWrapUpSchema = z.object({
  discussed: z.string().trim().min(3, "Key discussion points required").max(2000),
  decisions: z.string().trim().min(2, "Key decisions required").max(2000),
  next_steps: z.string().trim().min(2, "Next steps required").max(2000),
});

const sessionPulseSchema = z.object({
  pulse: z.enum(["CLEAR_HELPFUL", "NEED_CLARITY", "FEELING_STUCK"]),
  note: z.string().trim().max(600).optional(),
});

const mentorBriefSchema = z.object({
  core_goal: z.string().trim().max(1000).optional(),
  key_roadblock: z.string().trim().max(1000).optional(),
  preferred_contact_style: z.string().trim().max(400).optional(),
  handover_notes: z.string().trim().max(2500).optional(),
  sme_referral_domain: z.string().trim().max(200).optional(),
  sme_referral_question: z.string().trim().max(1500).optional(),
  sme_referral_status: z.enum(["NONE", "REQUESTED", "ACTIVE", "COMPLETED"]).optional(),
  sme_mandate_summary: z.string().trim().max(2000).optional(),
});

export const workflowRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

workflowRoutes.use("*", requireAuth());

// GET /api/v1/workflows/:aspirantId — Full case workflow hub (sanitized for Aspirants)
workflowRoutes.get("/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const data = await getCaseWorkflowHub(c.get("adminClient"), c.get("actor")!, aspirantId);
  return ok(c, data);
});

// ── Bespoke Action Items ──
workflowRoutes.post("/:aspirantId/actions", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const body = await parseJsonBody(c, createActionSchema);
  const item = await createCaseActionItem(c.get("adminClient"), c.get("actor")!, aspirantId, body);
  return ok(c, item, undefined, 201);
});

workflowRoutes.patch("/:aspirantId/actions/:actionId", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const actionId = c.req.param("actionId")!;
  const body = await parseJsonBody(c, updateActionSchema);
  const item = await updateCaseActionItem(c.get("adminClient"), c.get("actor")!, aspirantId, actionId, body);
  return ok(c, item);
});

workflowRoutes.delete("/:aspirantId/actions/:actionId", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const actionId = c.req.param("actionId")!;
  const res = await deleteCaseActionItem(c.get("adminClient"), c.get("actor")!, aspirantId, actionId);
  return ok(c, res);
});

// ── Private Case Document Vault ──
workflowRoutes.post("/:aspirantId/documents", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const fd = await c.req.formData();
  const rawFile = fd.get("file") as unknown;
  const file = rawFile && typeof rawFile === "object" && "arrayBuffer" in rawFile ? (rawFile as File) : null;
  if (!file) {
    throw new AppError(400, "FILE_REQUIRED", "Please attach a document file (PDF, DOCX, XLSX, or image).");
  }
  const category = String(fd.get("category") || "DPR");
  const notes = String(fd.get("notes") || "");
  const bytes = await file.arrayBuffer();
  const doc = await uploadCaseDocument(c.get("adminClient"), c.get("actor")!, aspirantId, {
    fileBytes: bytes,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    category,
    notes,
  });
  return ok(c, doc, undefined, 201);
});

workflowRoutes.get("/:aspirantId/documents/:docId/url", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const docId = c.req.param("docId")!;
  const res = await getCaseDocumentSignedUrl(c.get("adminClient"), c.get("actor")!, aspirantId, docId);
  return ok(c, res);
});

workflowRoutes.patch("/:aspirantId/documents/:docId/review", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const docId = c.req.param("docId")!;
  const body = await parseJsonBody(c, reviewDocSchema);
  const updated = await reviewCaseDocument(c.get("adminClient"), c.get("actor")!, aspirantId, docId, body);
  return ok(c, updated);
});

workflowRoutes.delete("/:aspirantId/documents/:docId", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const docId = c.req.param("docId")!;
  const res = await deleteCaseDocument(c.get("adminClient"), c.get("actor")!, aspirantId, docId);
  return ok(c, res);
});

// ── 1-on-1 Mentorship Sessions, Wrap-Up & Quiet Pulse ──
workflowRoutes.post("/:aspirantId/sessions", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const body = await parseJsonBody(c, scheduleSessionSchema);
  const session = await scheduleMentorshipSession(c.get("adminClient"), c.get("actor")!, aspirantId, body);
  return ok(c, session, undefined, 201);
});

workflowRoutes.patch("/:aspirantId/sessions/:sessionId/status", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const sessionId = c.req.param("sessionId")!;
  const body = await parseJsonBody(c, z.object({ status: z.enum(["CONFIRMED", "CANCELLED"]) }));
  const updated = await confirmOrCancelSession(c.get("adminClient"), c.get("actor")!, aspirantId, sessionId, body.status);
  return ok(c, updated);
});

workflowRoutes.post("/:aspirantId/sessions/:sessionId/wrap-up", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const sessionId = c.req.param("sessionId")!;
  const body = await parseJsonBody(c, sessionWrapUpSchema);
  const updated = await completeSessionWrapUp(c.get("adminClient"), c.get("actor")!, aspirantId, sessionId, body);
  return ok(c, updated);
});

workflowRoutes.post("/:aspirantId/sessions/:sessionId/pulse", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const sessionId = c.req.param("sessionId")!;
  const body = await parseJsonBody(c, sessionPulseSchema);
  const updated = await submitSessionPulse(c.get("adminClient"), c.get("actor")!, aspirantId, sessionId, body);
  return ok(c, updated);
});

// ── Pinned Mentor-Only Case Brief & Guide->SME Referral Brief ──
workflowRoutes.put("/:aspirantId/mentor-brief", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const body = await parseJsonBody(c, mentorBriefSchema);
  const updated = await updateCaseMentorBrief(c.get("adminClient"), c.get("actor")!, aspirantId, body);
  return ok(c, updated);
});
