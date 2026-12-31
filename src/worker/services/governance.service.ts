// =============================================================================
// FULCRUM-INDIA 3.0 — Institutional Governance Service
// Confidential Guide Complaints, SME Conflict of Interest, External Contact Audit
// Behavioral parity with services/governance.py & services/external_contact.py
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ComplaintReason, ComplaintStatus } from "@shared/constants/taxonomy";
import type { ExternalContactLogRow, GuideComplaintRow, SmeConflictRow } from "@shared/types/database";
import { AppError } from "../lib/errors";
import { createNotification } from "./notifications.service";
import { getPrimaryAdminId } from "./relationships.service";

// ── 1. CONFIDENTIAL GUIDE COMPLAINTS ──

export async function submitGuideComplaint(
  adminClient: SupabaseClient,
  params: { aspirantId: string; guideId?: string | null; reason: ComplaintReason; details: string }
): Promise<GuideComplaintRow> {
  const adminId = await getPrimaryAdminId(adminClient);
  const effectiveGuideId = params.guideId && params.guideId !== params.aspirantId ? params.guideId : adminId;

  const { data, error } = await adminClient
    .from("guide_complaints")
    .insert({
      id: crypto.randomUUID(),
      aspirant_id: params.aspirantId,
      guide_id: effectiveGuideId,
      reason: params.reason,
      details: params.details.trim(),
      status: "PENDING",
      created_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "COMPLAINT_SUBMIT_FAILED", error?.message || "Failed to record complaint.");

  // Notify ONLY the Sole Admin — NEVER the Guide!
  await createNotification(adminClient, {
    userId: adminId,
    title: "Confidential Support Report Filed",
    message: `An entrepreneur submitted a confidential ${params.reason.replace(/_/g, " ")} report to Fulcrum Support.`,
    notificationType: "CONFIDENTIAL_COMPLAINT",
    actorId: params.aspirantId,
    skipAuthCheck: true,
  });

  return data as GuideComplaintRow;
}

export async function listGuideComplaints(
  adminClient: SupabaseClient,
  filters: { status?: string; aspirantId?: string } = {}
): Promise<GuideComplaintRow[]> {
  let q = adminClient
    .from("guide_complaints")
    .select("*, aspirant:profiles!aspirant_id(full_name), guide:profiles!guide_id(full_name)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters.status && filters.status !== "ALL") q = q.eq("status", filters.status);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => ({
    ...(r as unknown as GuideComplaintRow),
    aspirant_name: (r.aspirant as { full_name?: string } | null)?.full_name ?? "Entrepreneur",
    guide_name: (r.guide as { full_name?: string } | null)?.full_name ?? "Fulcrum Support",
  }));
}

export async function resolveGuideComplaint(
  adminClient: SupabaseClient,
  adminId: string,
  complaintId: string,
  status: Extract<ComplaintStatus, "UNDER_REVIEW" | "RESOLVED" | "DISMISSED">,
  resolutionNotes: string
): Promise<GuideComplaintRow> {
  const { data, error } = await adminClient
    .from("guide_complaints")
    .update({
      status,
      resolution_notes: resolutionNotes.trim(),
      resolved_by: adminId,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", complaintId)
    .select("*")
    .single();
  if (error || !data) throw new AppError(404, "COMPLAINT_NOT_FOUND", error?.message || "Complaint not found.");

  const label = status.replace(/_/g, " ");
  await createNotification(adminClient, {
    userId: data.aspirant_id,
    title: `Confidential Support Report: ${label}`,
    message: `Fulcrum Support updated your confidential report status to '${label}'.${resolutionNotes.trim() ? ` Note: ${resolutionNotes.trim()}` : ""}`,
    notificationType: "CONFIDENTIAL_COMPLAINT_UPDATE",
    actorId: adminId,
    skipAuthCheck: true,
  });

  return data as GuideComplaintRow;
}

// ── 2. SME CONFLICT OF INTEREST GOVERNANCE ──

export async function declareSmeConflict(
  adminClient: SupabaseClient,
  smeId: string,
  params: { aspirantId: string; hasConflict: boolean; conflictDetails: string }
): Promise<SmeConflictRow> {
  const { data, error } = await adminClient
    .from("sme_conflict_declarations")
    .insert({
      id: crypto.randomUUID(),
      sme_id: smeId,
      aspirant_id: params.aspirantId,
      has_conflict: params.hasConflict,
      conflict_details: params.hasConflict ? params.conflictDetails.trim() : "No conflict declared.",
      status: "DECLARED",
      created_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "COI_SUBMIT_FAILED", error?.message || "Failed to record conflict declaration.");

  if (params.hasConflict) {
    const adminId = await getPrimaryAdminId(adminClient);
    await createNotification(adminClient, {
      userId: adminId,
      title: "SME Conflict of Interest Declared",
      message: "A Domain SME declared a conflict of interest requiring administrative recusal review.",
      notificationType: "system_alert",
      actorId: smeId,
      skipAuthCheck: true,
    });
  }
  return data as SmeConflictRow;
}

export async function resolveSmeConflict(
  adminClient: SupabaseClient,
  adminId: string,
  conflictId: string,
  decision: "APPROVED" | "REJECTED"
): Promise<SmeConflictRow> {
  const { data, error } = await adminClient
    .from("sme_conflict_declarations")
    .update({
      status: decision,
      reviewed_by: adminId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", conflictId)
    .select("*")
    .single();
  if (error || !data) throw new AppError(404, "COI_NOT_FOUND", error?.message || "Conflict declaration not found.");
  return data as SmeConflictRow;
}

export async function listSmeConflicts(
  adminClient: SupabaseClient,
  filters: { smeId?: string; aspirantId?: string; onlyConflicts?: boolean } = {}
): Promise<SmeConflictRow[]> {
  let q = adminClient
    .from("sme_conflict_declarations")
    .select("*, sme:profiles!sme_id(full_name), aspirant:profiles!aspirant_id(full_name)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters.smeId) q = q.eq("sme_id", filters.smeId);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);
  if (filters.onlyConflicts) q = q.eq("has_conflict", true);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => ({
    ...(r as unknown as SmeConflictRow),
    sme_name: (r.sme as { full_name?: string } | null)?.full_name ?? "Domain SME",
    aspirant_name: (r.aspirant as { full_name?: string } | null)?.full_name ?? "Entrepreneur",
  }));
}

// ── 3. EXTERNAL CONTACT AUDIT LOGS ──
// Strictly distinguishes DRAFT_OPENED from SENT_CONFIRMED — never claims delivery on link open!

export async function recordExternalContact(
  adminClient: SupabaseClient,
  adminId: string,
  params: {
    recipientId: string;
    recipientRole: "guide" | "sme" | "aspirant";
    aspirantId: string;
    channel: "whatsapp" | "email";
    purpose: string;
    status: "DRAFT_OPENED" | "SENT_CONFIRMED" | "ACKNOWLEDGED";
    inactivityRecordId?: string | null;
    notes?: string;
  }
): Promise<ExternalContactLogRow> {
  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("external_contact_logs")
    .insert({
      id: crypto.randomUUID(),
      admin_id: adminId,
      recipient_id: params.recipientId,
      recipient_role: params.recipientRole,
      aspirant_id: params.aspirantId,
      inactivity_record_id: params.inactivityRecordId ?? null,
      channel: params.channel,
      purpose: params.purpose.trim(),
      status: params.status,
      notes: params.notes?.trim() || null,
      created_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "CONTACT_LOG_FAILED", error?.message || "Failed to record external contact.");

  // Only update inactivity follow-up state when admin explicitly confirmed sending
  if (params.inactivityRecordId && params.status === "SENT_CONFIRMED") {
    await adminClient
      .from("inactivity_logs")
      .update({
        status: "FOLLOW_UP_INITIATED",
        follow_up_channel: params.channel,
        follow_up_sent_at: nowIso,
        follow_up_notes: params.notes?.trim() || null,
      })
      .eq("id", params.inactivityRecordId);
  }

  return data as ExternalContactLogRow;
}

export async function listExternalContacts(
  adminClient: SupabaseClient,
  filters: { recipientId?: string; aspirantId?: string; inactivityRecordId?: string; limit?: number } = {}
): Promise<ExternalContactLogRow[]> {
  let q = adminClient
    .from("external_contact_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(filters.limit ?? 100);

  if (filters.recipientId) q = q.eq("recipient_id", filters.recipientId);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);
  if (filters.inactivityRecordId) q = q.eq("inactivity_record_id", filters.inactivityRecordId);

  const { data } = await q;
  return (data || []) as ExternalContactLogRow[];
}
