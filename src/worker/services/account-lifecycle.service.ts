// =============================================================================
// FULCRUM-INDIA 3.0 — Account Lifecycle, Archival, Legal Hold & Handover Service
// Behavioral parity with services/account_lifecycle.py
// NON-NEGOTIABLE INVARIANTS:
// - Sole Platform Administrator is IMMUNE to suspension, archival, and deletion.
// - Legal Hold blocks deletion/closure requests.
// - Archival executes atomic-style mentor handover with snapshot rollback on failure.
// - Restoration preserves original UUID & audit history; NEVER restores revoked roles
//   or past caseloads.
// - Ordinary lifecycle operations NEVER physically destroy historical records.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVE_TICKET_STATUSES, SOLE_ADMIN_EMAIL } from "@shared/constants/taxonomy";
import type {
  AccountLifecycleLogRow,
  AccountStatus,
  ArchiveImpactPreview,
  LifecycleAction,
  ProfileRow,
  RelationshipRow,
} from "@shared/types/database";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { createNotification } from "./notifications.service";
import { extractGuideIds, extractSmeIds, unassignGuide, unassignSme } from "./relationships.service";

function isSoleAdminProfile(profile: Partial<ProfileRow>, soleAdminEmail = SOLE_ADMIN_EMAIL): boolean {
  return (
    String(profile.email || "").trim().toLowerCase() === soleAdminEmail.trim().toLowerCase() &&
    String(profile.role || "").trim().toLowerCase() === "admin"
  );
}

async function appendImmutableLifecycleLog(
  adminClient: SupabaseClient,
  entry: {
    userId: string;
    actorId: string;
    action: LifecycleAction;
    previousStatus: string;
    newStatus: string;
    reason: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  const { error } = await adminClient.from("account_lifecycle_log").insert({
    id: crypto.randomUUID(),
    user_id: entry.userId,
    actor_id: entry.actorId,
    action: entry.action,
    previous_status: entry.previousStatus,
    old_status: entry.previousStatus,
    new_status: entry.newStatus,
    reason: entry.reason,
    metadata: entry.metadata ?? {},
    details: entry.metadata ?? {},
    created_at: new Date().toISOString(),
  });
  if (error) {
    throw new AppError(500, "AUDIT_LOG_FAILED", `Immutable account_lifecycle_log insert failed: ${error.message}`);
  }
}

export async function getArchiveImpactPreview(
  adminClient: SupabaseClient,
  userId: string,
  soleAdminEmail = SOLE_ADMIN_EMAIL
): Promise<ArchiveImpactPreview> {
  const [{ data: profile }, { data: roles }, { data: rels }, { data: tickets }] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", userId).maybeSingle(),
    adminClient.from("user_roles").select("role, status").eq("user_id", userId),
    adminClient.from("relationships").select("*").eq("status", "active"),
    adminClient.from("help_requests").select("id, assigned_guide_id, assigned_sme_id, status").in("status", [...ACTIVE_TICKET_STATUSES]),
  ]);

  if (!profile) throw new AppError(404, "USER_NOT_FOUND", "Account profile not found.");
  const p = profile as ProfileRow;
  const activeRoleNames = (roles || []).filter((r) => r.status === "active").map((r) => String(r.role));

  let guideCases = 0;
  let smeCases = 0;
  let orphanedGuide = 0;
  let orphanedSme = 0;

  for (const rel of (rels || []) as RelationshipRow[]) {
    const gIds = extractGuideIds(rel);
    if (gIds.includes(userId)) {
      guideCases++;
      if (gIds.filter((x) => x !== userId).length === 0) orphanedGuide++;
    }
    const sIds = extractSmeIds(rel);
    if (sIds.includes(userId)) {
      smeCases++;
      if (sIds.filter((x) => x !== userId).length === 0) orphanedSme++;
    }
  }

  const openConsultations = (tickets || []).filter(
    (t) => t.assigned_guide_id === userId || t.assigned_sme_id === userId
  ).length;

  const isAdmin = isSoleAdminProfile(p, soleAdminEmail);
  const currentStatus = (p.account_status || (p.is_active === false ? "TEMPORARILY_SUSPENDED" : "ACTIVE")) as AccountStatus;
  const legalHold = Boolean(p.legal_hold);

  return {
    user_id: userId,
    full_name: p.full_name || "User",
    email: p.email || "",
    current_status: currentStatus,
    legal_hold: legalHold,
    active_roles: activeRoleNames,
    assigned_guide_cases_count: guideCases,
    assigned_sme_cases_count: smeCases,
    orphaned_guide_cases_count: orphanedGuide,
    orphaned_sme_cases_count: orphanedSme,
    open_consultations_count: openConsultations,
    is_admin_user: isAdmin,
    is_archive_eligible: !isAdmin,
    is_deletion_eligible: !isAdmin && !legalHold,
  };
}

export async function suspendAccount(
  adminClient: SupabaseClient,
  adminId: string,
  userId: string,
  reason: string,
  soleAdminEmail = SOLE_ADMIN_EMAIL
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "Account profile not found.");
  if (isSoleAdminProfile(prof as ProfileRow, soleAdminEmail)) {
    throw new AppError(403, "SOLE_ADMIN_IMMUNE", "Security violation: The Sole Platform Administrator account cannot be suspended.");
  }

  const prevStatus = (prof.account_status || "ACTIVE") as AccountStatus;
  const nowIso = new Date().toISOString();

  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "TEMPORARILY_SUSPENDED",
      is_active: false,
      lifecycle_reason: reason.trim(),
      status_reason: reason.trim(),
      status_updated_at: nowIso,
      status_updated_by: adminId,
      updated_at: nowIso,
    })
    .eq("id", userId);
  if (error) throw new AppError(500, "SUSPEND_FAILED", error.message);

  try {
    await appendImmutableLifecycleLog(adminClient, {
      userId,
      actorId: adminId,
      action: "SUSPEND",
      previousStatus: prevStatus,
      newStatus: "TEMPORARILY_SUSPENDED",
      reason: reason.trim(),
    });
  } catch (err) {
    // Rollback profile update if audit log failed
    await adminClient
      .from("profiles")
      .update({ account_status: prevStatus, is_active: prevStatus === "ACTIVE" })
      .eq("id", userId);
    throw err;
  }

  await createNotification(adminClient, {
    userId,
    title: "Account Temporarily Suspended",
    message: `Your account access has been temporarily paused by Administration. Reason: ${reason.trim()}.`,
    notificationType: "account_suspended",
    actorId: adminId,
    skipAuthCheck: true,
  });

  return { ok: true };
}

export async function resumeAccount(
  adminClient: SupabaseClient,
  adminId: string,
  userId: string,
  reason = "Account reactivated by Administration."
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "Account profile not found.");
  const prevStatus = (prof.account_status || "TEMPORARILY_SUSPENDED") as AccountStatus;
  if (prevStatus !== "TEMPORARILY_SUSPENDED") {
    throw new AppError(400, "INVALID_TRANSITION", `Cannot resume account in status '${prevStatus}'.`);
  }

  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "ACTIVE",
      is_active: true,
      lifecycle_reason: reason.trim(),
      status_reason: reason.trim(),
      reactivated_at: nowIso,
      status_updated_at: nowIso,
      status_updated_by: adminId,
      updated_at: nowIso,
    })
    .eq("id", userId);
  if (error) throw new AppError(500, "RESUME_FAILED", error.message);

  try {
    await appendImmutableLifecycleLog(adminClient, {
      userId,
      actorId: adminId,
      action: "RESUME",
      previousStatus: prevStatus,
      newStatus: "ACTIVE",
      reason: reason.trim(),
    });
  } catch (err) {
    await adminClient
      .from("profiles")
      .update({ account_status: prevStatus, is_active: false })
      .eq("id", userId);
    throw err;
  }

  await createNotification(adminClient, {
    userId,
    title: "Account Access Restored",
    message: "Your Fulcrum account has been reactivated. You may now access your dashboard normally.",
    notificationType: "account_resumed",
    actorId: adminId,
    skipAuthCheck: true,
  });

  return { ok: true };
}

export async function archiveAccount(
  adminClient: SupabaseClient,
  adminId: string,
  userId: string,
  reason: string,
  soleAdminEmail = SOLE_ADMIN_EMAIL
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "User profile not found.");
  if (isSoleAdminProfile(prof as ProfileRow, soleAdminEmail)) {
    throw new AppError(403, "SOLE_ADMIN_IMMUNE", "Security violation: The Sole Platform Administrator account cannot be archived.");
  }

  const prevStatus = (prof.account_status || "ACTIVE") as AccountStatus;

  // Snapshot affected relationships for failure-safe rollback
  const { data: rels } = await adminClient.from("relationships").select("*").eq("status", "active");
  const snapshots: Array<{
    aspirant_id: string;
    guide_id: string | null;
    guide_ids: string[];
    sme_id: string | null;
    sme_ids: string[];
  }> = [];

  const rollbackSnapshots = async () => {
    for (const snap of snapshots) {
      await adminClient
        .from("relationships")
        .update({
          guide_id: snap.guide_id,
          guide_ids: snap.guide_ids,
          sme_id: snap.sme_id,
          sme_ids: snap.sme_ids,
        })
        .eq("aspirant_id", snap.aspirant_id);
    }
  };

  // Safe mentor handover across all active cases
  try {
    for (const rel of (rels || []) as RelationshipRow[]) {
      const gIds = extractGuideIds(rel);
      const sIds = extractSmeIds(rel);
      const affectsGuide = gIds.includes(userId);
      const affectsSme = sIds.includes(userId);

      if (affectsGuide || affectsSme) {
        snapshots.push({
          aspirant_id: rel.aspirant_id,
          guide_id: rel.guide_id,
          guide_ids: gIds,
          sme_id: rel.sme_id,
          sme_ids: sIds,
        });
      }
      if (affectsGuide) {
        await unassignGuide(adminClient, {
          aspirantId: rel.aspirant_id,
          guideId: userId,
          adminId,
          reason: `Account archived by Administration: ${reason.trim()}`,
        });
      }
      if (affectsSme) {
        await unassignSme(adminClient, {
          aspirantId: rel.aspirant_id,
          smeId: userId,
          adminId,
          reason: `Account archived by Administration: ${reason.trim()}`,
        });
      }
    }
  } catch (handoverErr) {
    await rollbackSnapshots();
    throw new AppError(
      500,
      "ARCHIVAL_HANDOVER_ABORTED",
      `Archival aborted and rolled back: ${handoverErr instanceof Error ? handoverErr.message : String(handoverErr)}`
    );
  }

  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "ARCHIVED",
      is_active: false,
      archived_at: nowIso,
      lifecycle_reason: reason.trim(),
      status_reason: reason.trim(),
      status_updated_at: nowIso,
      status_updated_by: adminId,
      updated_at: nowIso,
    })
    .eq("id", userId);

  if (error) {
    await rollbackSnapshots();
    throw new AppError(500, "ARCHIVE_FAILED", error.message);
  }

  try {
    await appendImmutableLifecycleLog(adminClient, {
      userId,
      actorId: adminId,
      action: "ARCHIVE",
      previousStatus: prevStatus,
      newStatus: "ARCHIVED",
      reason: reason.trim(),
      metadata: { handed_over_relationships: snapshots.length },
    });
  } catch (logErr) {
    await adminClient
      .from("profiles")
      .update({ account_status: prevStatus, is_active: prevStatus === "ACTIVE" })
      .eq("id", userId);
    await rollbackSnapshots();
    throw logErr;
  }

  return { ok: true };
}

export async function restoreAccount(
  adminClient: SupabaseClient,
  adminId: string,
  userId: string,
  reason = "Restored to active status by Administration."
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "User profile not found.");

  const prevStatus = (prof.account_status || "ACTIVE") as AccountStatus;
  if (prevStatus !== "ARCHIVED" && prevStatus !== "PENDING_DELETION") {
    throw new AppError(400, "INVALID_RESTORE", `Account status is '${prevStatus}', expected 'ARCHIVED' or 'PENDING_DELETION'.`);
  }

  // NOTE: Preserves original UUID, historical data, and does NOT auto-restore revoked roles or old caseloads!
  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "ACTIVE",
      is_active: true,
      restored_at: nowIso,
      deletion_requested_at: null,
      deletion_requested_by: null,
      deletion_scheduled_for: null,
      lifecycle_reason: reason.trim(),
      status_reason: reason.trim(),
      status_updated_at: nowIso,
      status_updated_by: adminId,
      updated_at: nowIso,
    })
    .eq("id", userId);
  if (error) throw new AppError(500, "RESTORE_FAILED", error.message);

  await appendImmutableLifecycleLog(adminClient, {
    userId,
    actorId: adminId,
    action: "RESTORE",
    previousStatus: prevStatus,
    newStatus: "ACTIVE",
    reason: reason.trim(),
  });

  await createNotification(adminClient, {
    userId,
    title: "Account Restored",
    message: "Your account has been reactivated by Administration. Welcome back to FULCRUM-INDIA.",
    notificationType: "account_restored",
    actorId: adminId,
    skipAuthCheck: true,
  });

  return { ok: true };
}

export async function requestAccountDeletion(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  targetUserId: string,
  params: { reason?: string; graceDays?: number },
  soleAdminEmail = SOLE_ADMIN_EMAIL
): Promise<{ scheduled_for: string }> {
  if (!actor.isSoleAdmin && actor.id !== targetUserId) {
    throw new AppError(403, "FORBIDDEN", "Only the account owner or Sole Administrator can schedule account closure.");
  }

  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", targetUserId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "User profile not found.");
  if (isSoleAdminProfile(prof as ProfileRow, soleAdminEmail)) {
    throw new AppError(403, "SOLE_ADMIN_IMMUNE", "Security violation: The Sole Platform Administrator account cannot be scheduled for deletion.");
  }
  if (prof.legal_hold) {
    throw new AppError(409, "LEGAL_HOLD_ACTIVE", "Action prohibited: Account is currently under legal hold. Release the legal hold before scheduling closure.");
  }

  const graceDays = Math.max(1, params.graceDays ?? 30);
  const now = new Date();
  const nowIso = now.toISOString();
  const scheduledFor = new Date(now.getTime() + graceDays * 86400000).toISOString();
  const note = params.reason?.trim() || `Account closure scheduled with ${graceDays}-day review window.`;
  const prevStatus = (prof.account_status || "ACTIVE") as AccountStatus;

  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "PENDING_DELETION",
      deletion_requested_at: nowIso,
      deletion_requested_by: actor.id,
      deletion_scheduled_for: scheduledFor,
      lifecycle_reason: note,
      status_reason: note,
      status_updated_at: nowIso,
      status_updated_by: actor.id,
      updated_at: nowIso,
    })
    .eq("id", targetUserId);
  if (error) throw new AppError(500, "DELETION_REQUEST_FAILED", error.message);

  await appendImmutableLifecycleLog(adminClient, {
    userId: targetUserId,
    actorId: actor.id,
    action: "REQUEST_DELETION",
    previousStatus: prevStatus,
    newStatus: "PENDING_DELETION",
    reason: note,
    metadata: { scheduled_for: scheduledFor, grace_days: graceDays, requested_by: actor.id },
  });

  return { scheduled_for: scheduledFor };
}

export async function cancelAccountDeletion(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  targetUserId: string,
  reason = "Deletion request cancelled during review period."
): Promise<{ ok: true }> {
  if (!actor.isSoleAdmin && actor.id !== targetUserId) {
    throw new AppError(403, "FORBIDDEN", "Only the account owner or Sole Administrator can cancel account closure.");
  }

  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", targetUserId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "User profile not found.");
  if (prof.account_status !== "PENDING_DELETION") {
    throw new AppError(400, "NOT_PENDING_DELETION", "Account is not currently pending deletion.");
  }

  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from("profiles")
    .update({
      account_status: "ACTIVE",
      is_active: true,
      deletion_requested_at: null,
      deletion_requested_by: null,
      deletion_scheduled_for: null,
      lifecycle_reason: reason.trim(),
      status_reason: reason.trim(),
      status_updated_at: nowIso,
      status_updated_by: actor.id,
      updated_at: nowIso,
    })
    .eq("id", targetUserId);
  if (error) throw new AppError(500, "CANCEL_DELETION_FAILED", error.message);

  await appendImmutableLifecycleLog(adminClient, {
    userId: targetUserId,
    actorId: actor.id,
    action: "CANCEL_DELETION",
    previousStatus: "PENDING_DELETION",
    newStatus: "ACTIVE",
    reason: reason.trim(),
  });

  return { ok: true };
}

export async function setLegalHold(
  adminClient: SupabaseClient,
  adminId: string,
  userId: string,
  enabled: boolean,
  reason: string
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!prof) throw new AppError(404, "USER_NOT_FOUND", "User profile not found.");
  const currStatus = (prof.account_status || "ACTIVE") as AccountStatus;
  const nowIso = new Date().toISOString();

  const { error } = await adminClient
    .from("profiles")
    .update({
      legal_hold: enabled,
      retention_notes: reason.trim(),
      status_updated_at: nowIso,
      status_updated_by: adminId,
      updated_at: nowIso,
    })
    .eq("id", userId);
  if (error) throw new AppError(500, "LEGAL_HOLD_FAILED", error.message);

  await appendImmutableLifecycleLog(adminClient, {
    userId,
    actorId: adminId,
    action: enabled ? "APPLY_LEGAL_HOLD" : "RELEASE_LEGAL_HOLD",
    previousStatus: currStatus,
    newStatus: currStatus,
    reason: reason.trim(),
    metadata: { legal_hold: enabled },
  });

  return { ok: true };
}

export async function listLifecycleLogs(
  adminClient: SupabaseClient,
  userId?: string,
  limit = 150
): Promise<AccountLifecycleLogRow[]> {
  let q = adminClient
    .from("account_lifecycle_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => ({
    ...(r as unknown as AccountLifecycleLogRow),
    previous_status: String(r.previous_status || r.old_status || "ACTIVE"),
    metadata: (r.metadata || r.details || {}) as Record<string, unknown>,
  }));
}
