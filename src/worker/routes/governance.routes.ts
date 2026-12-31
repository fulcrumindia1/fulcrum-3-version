// =============================================================================
// FULCRUM-INDIA 3.0 — Governance, Legal, Notifications, Inactivity & Lifecycle
// Covers Admin Tabs 8–13 plus self-service legal acceptance, complaints,
// notifications, and account closure/cancellation.
// =============================================================================

import { Hono } from "hono";
import {
  declareConflictSchema,
  legalAcceptanceSchema,
  lifecycleReasonSchema,
  recordExternalContactSchema,
  requestDeletionSchema,
  resolveComplaintSchema,
  resolveConflictSchema,
  setLegalHoldSchema,
  submitComplaintSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { getSoleAdminEmail, requireAuth, requireSoleAdmin, requireWorkspaceRole } from "../middleware/auth";
import {
  archiveAccount,
  cancelAccountDeletion,
  getArchiveImpactPreview,
  listLifecycleLogs,
  requestAccountDeletion,
  restoreAccount,
  resumeAccount,
  setLegalHold,
  suspendAccount,
} from "../services/account-lifecycle.service";
import { getAdminDashboardMetrics } from "../services/admin-metrics.service";
import {
  declareSmeConflict,
  listExternalContacts,
  listGuideComplaints,
  listSmeConflicts,
  recordExternalContact,
  resolveGuideComplaint,
  resolveSmeConflict,
  submitGuideComplaint,
} from "../services/governance.service";
import {
  evaluateAspirantEngagementRoster,
  listInactivityRecordsWithLiveStatus,
  runCaseloadInactivityScan,
} from "../services/inactivity.service";
import {
  getActiveLegalDocument,
  listLegalAcceptances,
  recordLegalAcceptance,
} from "../services/legal.service";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notifications.service";

export const governanceRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

// ── 1. NOTIFICATIONS (/api/v1/notifications) ──
governanceRoutes.get("/notifications", requireAuth(), async (c) => {
  const actor = c.get("actor")!;
  const workspace = c.req.query("workspace") || null;
  const unreadOnly = c.req.query("unreadOnly") === "true";
  const rows = await listNotifications(c.get("userClient")!, actor.id, { unreadOnly, workspace });
  return ok(c, rows, { total: rows.length });
});

governanceRoutes.post("/notifications/:id/read", requireAuth(), async (c) => {
  const id = c.req.param("id")!;
  const updated = await markNotificationRead(c.get("userClient")!, c.get("actor")!.id, id);
  return ok(c, { updated });
});

governanceRoutes.post("/notifications/read-all", requireAuth(), async (c) => {
  const updated = await markAllNotificationsRead(c.get("userClient")!, c.get("actor")!.id);
  return ok(c, { updated });
});

// ── 2. LEGAL DOCUMENTS & ACCEPTANCES (/api/v1/legal) ──
governanceRoutes.get("/legal/documents/:docType", requireAuth({ allowRestrictedLifecycle: true }), async (c) => {
  const docType = c.req.param("docType") as "terms_and_conditions" | "nda_guide" | "nda_sme" | "nda_dual";
  if (!["terms_and_conditions", "nda_guide", "nda_sme", "nda_dual"].includes(docType)) {
    throw new AppError(400, "INVALID_DOC_TYPE", "Invalid legal document type.");
  }
  const doc = await getActiveLegalDocument(c.get("adminClient"), docType);
  return ok(c, doc);
});

governanceRoutes.post("/legal/accept", requireAuth(), async (c) => {
  const body = await parseJsonBody(c, legalAcceptanceSchema);
  const actor = c.get("actor")!;
  const res = await recordLegalAcceptance(c.get("adminClient"), {
    userId: actor.id,
    userEmail: actor.email,
    docType: body.doc_type,
    typedLegalName: body.typed_legal_name,
    typedAcceptancePhrase: body.typed_acceptance_phrase,
    checkboxConfirmed: body.checkbox_confirmed,
    ipAddress: c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For") || "0.0.0.0",
    userAgent: c.req.header("User-Agent") || "FulcrumWeb/3.0",
  });
  return ok(c, res, undefined, 201);
});

governanceRoutes.get("/legal/acceptances", requireAuth(), requireSoleAdmin, async (c) => {
  const rows = await listLegalAcceptances(c.get("adminClient"), {
    userId: c.req.query("userId") || undefined,
    docType: c.req.query("docType") || undefined,
  });
  return ok(c, rows);
});

// ── 3. CONFIDENTIAL GUIDE COMPLAINTS (/api/v1/complaints) ──
// Strictly confidential: Guides NEVER see complaints filed against them!
governanceRoutes.post("/complaints", requireAuth(), async (c) => {
  const body = await parseJsonBody(c, submitComplaintSchema);
  const actor = c.get("actor")!;
  if (actor.isSoleAdmin || (!actor.activeRoles.includes("aspirant") && actor.baseRole !== "aspirant")) {
    throw new AppError(403, "ASPIRANT_ONLY", "Only registered entrepreneurs may submit confidential Guide complaints.");
  }
  const created = await submitGuideComplaint(c.get("adminClient"), {
    aspirantId: actor.id,
    guideId: body.guide_id,
    reason: body.reason,
    details: body.details,
  });
  return ok(c, created, undefined, 201);
});

governanceRoutes.get("/complaints/mine", requireAuth(), async (c) => {
  const rows = await listGuideComplaints(c.get("adminClient"), { aspirantId: c.get("actor")!.id });
  return ok(c, rows);
});

governanceRoutes.get("/complaints", requireAuth(), requireSoleAdmin, async (c) => {
  const rows = await listGuideComplaints(c.get("adminClient"), {
    status: c.req.query("status") || undefined,
  });
  return ok(c, rows);
});

governanceRoutes.post("/complaints/:id/resolve", requireAuth(), requireSoleAdmin, async (c) => {
  const id = c.req.param("id")!;
  const body = await parseJsonBody(c, resolveComplaintSchema);
  const updated = await resolveGuideComplaint(
    c.get("adminClient"),
    c.get("actor")!.id,
    id,
    body.status,
    body.resolution_notes
  );
  return ok(c, updated);
});

// ── 4. SME CONFLICT OF INTEREST (/api/v1/conflicts) ──
governanceRoutes.post("/conflicts", requireAuth(), requireWorkspaceRole("sme"), async (c) => {
  const body = await parseJsonBody(c, declareConflictSchema);
  const created = await declareSmeConflict(c.get("adminClient"), c.get("actor")!.id, {
    aspirantId: body.aspirant_id,
    hasConflict: body.has_conflict,
    conflictDetails: body.conflict_details,
  });
  return ok(c, created, undefined, 201);
});

governanceRoutes.get("/conflicts", requireAuth(), async (c) => {
  const actor = c.get("actor")!;
  const onlyConflicts = c.req.query("onlyConflicts") === "true";
  const rows = await listSmeConflicts(c.get("adminClient"), {
    smeId: actor.isSoleAdmin ? c.req.query("smeId") || undefined : actor.id,
    aspirantId: c.req.query("aspirantId") || undefined,
    onlyConflicts,
  });
  return ok(c, rows);
});

governanceRoutes.post("/conflicts/:id/resolve", requireAuth(), requireSoleAdmin, async (c) => {
  const id = c.req.param("id")!;
  const body = await parseJsonBody(c, resolveConflictSchema);
  const updated = await resolveSmeConflict(c.get("adminClient"), c.get("actor")!.id, id, body.decision);
  return ok(c, updated);
});

// ── 5. INACTIVITY MONITOR & ASPIRANT ENGAGEMENT (/api/v1/inactivity) ──
governanceRoutes.get("/inactivity", requireAuth(), async (c) => {
  const actor = c.get("actor")!;
  const rows = await listInactivityRecordsWithLiveStatus(c.get("adminClient"), {
    mentorRole: c.req.query("mentorRole") || undefined,
    mentorId: actor.isSoleAdmin ? c.req.query("mentorId") || undefined : actor.id,
    aspirantId: c.req.query("aspirantId") || undefined,
  });
  return ok(c, rows);
});

governanceRoutes.post("/inactivity/scan", requireAuth(), requireSoleAdmin, async (c) => {
  const alerts = await runCaseloadInactivityScan(c.get("adminClient"));
  return ok(c, { scanned: true, new_alerts: alerts.length, alerts });
});

governanceRoutes.get("/inactivity/engagement-roster", requireAuth(), requireSoleAdmin, async (c) => {
  const roster = await evaluateAspirantEngagementRoster(c.get("adminClient"));
  return ok(c, roster, { total: roster.length });
});

// ── 6. EXTERNAL CONTACTS AUDIT (/api/v1/contacts) ──
governanceRoutes.post("/contacts", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, recordExternalContactSchema);
  const rec = await recordExternalContact(c.get("adminClient"), c.get("actor")!.id, {
    recipientId: body.recipient_id,
    recipientRole: body.recipient_role,
    aspirantId: body.aspirant_id,
    channel: body.channel,
    purpose: body.purpose,
    status: body.status,
    inactivityRecordId: body.inactivity_record_id,
    notes: body.notes,
  });
  return ok(c, rec, undefined, 201);
});

governanceRoutes.get("/contacts", requireAuth(), requireSoleAdmin, async (c) => {
  const rows = await listExternalContacts(c.get("adminClient"), {
    recipientId: c.req.query("recipientId") || undefined,
    aspirantId: c.req.query("aspirantId") || undefined,
    inactivityRecordId: c.req.query("inactivityRecordId") || undefined,
  });
  return ok(c, rows);
});

// ── 7. ACCOUNT LIFECYCLE & ARCHIVE (/api/v1/accounts) ──
governanceRoutes.get("/accounts", requireAuth(), requireSoleAdmin, async (c) => {
  const statusFilter = c.req.query("status") || "ALL";
  const admin = c.get("adminClient");
  const [profRes, rolesRes] = await Promise.all([
    admin.from("profiles").select("*").order("created_at", { ascending: false }),
    admin.from("user_roles").select("user_id, role, status"),
  ]);
  const roleMap = new Map<string, Array<{ role: string; status: string }>>();
  for (const r of rolesRes.data || []) {
    const arr = roleMap.get(r.user_id) || [];
    arr.push(r);
    roleMap.set(r.user_id, arr);
  }
  let rows = (profRes.data || []).map((p) => {
    const rawSt = String(p.account_status || "").toUpperCase();
    const accountStatus = ["ACTIVE", "TEMPORARILY_SUSPENDED", "ARCHIVED", "PENDING_DELETION"].includes(rawSt)
      ? rawSt
      : p.is_active === false
        ? "TEMPORARILY_SUSPENDED"
        : "ACTIVE";
    return {
      ...p,
      account_status: accountStatus,
      legal_hold: Boolean(p.legal_hold),
      role_grants: roleMap.get(p.id) || [],
    };
  });
  if (statusFilter !== "ALL") {
    rows = rows.filter((r) => r.account_status === statusFilter);
  }
  return ok(c, rows, { total: rows.length });
});

governanceRoutes.get("/accounts/logs", requireAuth(), requireSoleAdmin, async (c) => {
  const rows = await listLifecycleLogs(c.get("adminClient"), c.req.query("userId") || undefined);
  return ok(c, rows);
});

governanceRoutes.get("/accounts/:userId/archive-preview", requireAuth(), requireSoleAdmin, async (c) => {
  const preview = await getArchiveImpactPreview(
    c.get("adminClient"),
    c.req.param("userId")!,
    getSoleAdminEmail(c.env)
  );
  return ok(c, preview);
});

governanceRoutes.post("/accounts/:userId/suspend", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, lifecycleReasonSchema);
  const res = await suspendAccount(
    c.get("adminClient"),
    c.get("actor")!.id,
    c.req.param("userId")!,
    body.reason,
    getSoleAdminEmail(c.env)
  );
  return ok(c, res);
});

governanceRoutes.post("/accounts/:userId/resume", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, lifecycleReasonSchema);
  const res = await resumeAccount(c.get("adminClient"), c.get("actor")!.id, c.req.param("userId")!, body.reason);
  return ok(c, res);
});

governanceRoutes.post("/accounts/:userId/archive", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, lifecycleReasonSchema);
  const res = await archiveAccount(
    c.get("adminClient"),
    c.get("actor")!.id,
    c.req.param("userId")!,
    body.reason,
    getSoleAdminEmail(c.env)
  );
  return ok(c, res);
});

governanceRoutes.post("/accounts/:userId/restore", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, lifecycleReasonSchema);
  const res = await restoreAccount(c.get("adminClient"), c.get("actor")!.id, c.req.param("userId")!, body.reason);
  return ok(c, res);
});

governanceRoutes.post("/accounts/:userId/request-deletion", requireAuth(), async (c) => {
  const body = await parseJsonBody(c, requestDeletionSchema);
  const res = await requestAccountDeletion(
    c.get("adminClient"),
    c.get("actor")!,
    c.req.param("userId")!,
    { reason: body.reason, graceDays: body.grace_days },
    getSoleAdminEmail(c.env)
  );
  return ok(c, res);
});

governanceRoutes.post(
  "/accounts/:userId/cancel-deletion",
  requireAuth({ allowRestrictedLifecycle: true }),
  async (c) => {
    const body = await parseJsonBody(c, lifecycleReasonSchema.partial());
    const res = await cancelAccountDeletion(
      c.get("adminClient"),
      c.get("actor")!,
      c.req.param("userId")!,
      body.reason || "Deletion request cancelled during grace period."
    );
    return ok(c, res);
  }
);

governanceRoutes.post("/accounts/:userId/legal-hold", requireAuth(), requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, setLegalHoldSchema);
  const res = await setLegalHold(
    c.get("adminClient"),
    c.get("actor")!.id,
    c.req.param("userId")!,
    body.enabled,
    body.reason
  );
  return ok(c, res);
});

// ── 8. ADMIN KPI METRICS (/api/v1/admin/metrics) ──
governanceRoutes.get("/admin/metrics", requireAuth(), requireSoleAdmin, async (c) => {
  const metrics = await getAdminDashboardMetrics(c.get("adminClient"));
  return ok(c, metrics);
});
