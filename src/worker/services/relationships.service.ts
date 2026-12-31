// =============================================================================
// FULCRUM-INDIA 3.0 — Relationships, Assignments & Handover Service
// Behavioral parity with services/relationships.py & services/roles.py
// Preserves:
// - Admin sole authority for mentor assignment
// - Multi-Guide (Primary + Co-Guide) & Multi-SME advisory panels
// - Selective replacement preserving unrelated co-mentors
// - Open ticket handover upon replace/unassign
// - Assignment history audit log + notifications + journey events
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVE_TICKET_STATUSES, SOLE_ADMIN_EMAIL } from "@shared/constants/taxonomy";
import { calculateProfileCompletion } from "@shared/domain/profile-completion";
import type {
  AssignmentHistoryRow,
  EnrichedMentors,
  ProfileRow,
  RelationshipRow,
  UserRoleRow,
} from "@shared/types/database";
import { AppError } from "../lib/errors";
import { checkUserNdaAccepted } from "./legal.service";
import { createNotification } from "./notifications.service";

export function parseUuidArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function extractGuideIds(rel: Partial<RelationshipRow> | null | undefined): string[] {
  if (!rel) return [];
  const ids = parseUuidArray(rel.guide_ids);
  if (rel.guide_id && !ids.includes(rel.guide_id)) ids.unshift(rel.guide_id);
  return Array.from(new Set(ids));
}

export function extractSmeIds(rel: Partial<RelationshipRow> | null | undefined): string[] {
  if (!rel) return [];
  const ids = parseUuidArray(rel.sme_ids);
  if (rel.sme_id && !ids.includes(rel.sme_id)) ids.unshift(rel.sme_id);
  return Array.from(new Set(ids));
}

export async function getPrimaryAdminId(adminClient: SupabaseClient, soleAdminEmail = SOLE_ADMIN_EMAIL): Promise<string> {
  const { data } = await adminClient
    .from("profiles")
    .select("id")
    .ilike("email", soleAdminEmail)
    .eq("role", "admin")
    .maybeSingle();
  return data?.id || "616304b5-aef5-4cd0-88be-2fda7ddf7f88";
}

export async function logMeaningfulJourneyEvent(
  adminClient: SupabaseClient,
  params: {
    aspirantId: string;
    actorId: string;
    actorRole: "aspirant" | "guide" | "sme" | "admin" | "system";
    eventType: string;
    title: string;
    description: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  // Ensure journey header exists
  let { data: journey } = await adminClient
    .from("journeys")
    .select("id")
    .eq("aspirant_id", params.aspirantId)
    .maybeSingle();

  if (!journey) {
    const { data: prof } = await adminClient
      .from("profiles")
      .select("full_name")
      .eq("id", params.aspirantId)
      .maybeSingle();
    const { data: inserted } = await adminClient
      .from("journeys")
      .upsert(
        {
          aspirant_id: params.aspirantId,
          title: `${prof?.full_name || "Entrepreneur"}'s Enterprise Journey`,
          business_type: "Entrepreneurship",
          stage: "idea",
          status: "active",
        },
        { onConflict: "aspirant_id" }
      )
      .select("id")
      .single();
    journey = inserted;
  }
  if (!journey?.id) return;

  const nowIso = new Date().toISOString();
  await adminClient.from("journey_events").insert({
    id: crypto.randomUUID(),
    journey_id: journey.id,
    aspirant_id: params.aspirantId,
    actor_id: params.actorId,
    actor_role: params.actorRole,
    event_type: params.eventType,
    event_data: {
      title: params.title,
      description: params.description,
      metadata: params.metadata ?? {},
      included_in_roadmap: true,
    },
    included_in_roadmap: true,
    event_date: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  });
}

export async function isAssignableMentor(
  adminClient: SupabaseClient,
  userId: string,
  role: "guide" | "sme",
  options: { allowPendingNda?: boolean; aspirantId?: string } = {}
): Promise<{ assignable: boolean; reason?: string }> {
  const { data: profile } = await adminClient.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!profile) return { assignable: false, reason: "Mentor profile not found." };
  if (profile.is_active === false) return { assignable: false, reason: "Mentor account is marked inactive." };

  const accStatus = String(profile.account_status || "ACTIVE").toUpperCase();
  if (accStatus !== "ACTIVE") {
    return { assignable: false, reason: `Mentor account is ${accStatus} and cannot receive new assignments.` };
  }

  const { data: grant } = await adminClient
    .from("user_roles")
    .select("*")
    .eq("user_id", userId)
    .eq("role", role)
    .maybeSingle();

  if (!grant) {
    return {
      assignable: false,
      reason: `Selected mentor does not hold an explicit ${role.toUpperCase()} role grant in user_roles.`,
    };
  }

  if (grant.status === "pending_nda" && !options.allowPendingNda) {
    return {
      assignable: false,
      reason: `Selected mentor's ${role.toUpperCase()} role grant is pending NDA acceptance.`,
    };
  }
  if (grant.status === "suspended") {
    return { assignable: false, reason: `Selected mentor's ${role.toUpperCase()} role grant is currently suspended.` };
  }
  if (grant.status === "revoked") {
    return { assignable: false, reason: `Selected mentor's ${role.toUpperCase()} role grant has been revoked.` };
  }
  if (grant.status !== "active" && !(grant.status === "pending_nda" && options.allowPendingNda)) {
    return { assignable: false, reason: `Invalid ${role.toUpperCase()} role status (${grant.status}).` };
  }

  if (!options.allowPendingNda) {
    const ndaOk = await checkUserNdaAccepted(adminClient, userId, role);
    if (!ndaOk) {
      return {
        assignable: false,
        reason: `Selected mentor has not accepted the required ${role.toUpperCase()} NDA.`,
      };
    }
  }

  // Conflict of interest check for SME
  if (role === "sme" && options.aspirantId) {
    const { data: conflicts } = await adminClient
      .from("sme_conflict_declarations")
      .select("has_conflict, status")
      .eq("sme_id", userId)
      .eq("aspirant_id", options.aspirantId);
    const hasActiveConflict = (conflicts || []).some(
      (c) =>
        c.has_conflict === true &&
        !["RESOLVED", "DISMISSED", "CLEARED", "REJECTED"].includes(String(c.status || "DECLARED").toUpperCase())
    );
    if (hasActiveConflict) {
      return {
        assignable: false,
        reason: "Conflict of Interest: Selected SME has declared an active recusal on this case.",
      };
    }
  }

  return { assignable: true };
}

export async function getAspirantMentors(
  adminClient: SupabaseClient,
  aspirantId: string
): Promise<EnrichedMentors> {
  const { data: rel } = await adminClient
    .from("relationships")
    .select("*")
    .eq("aspirant_id", aspirantId)
    .maybeSingle();

  if (!rel) {
    return { guide: null, guide_b: null, guides: [], sme: null, smes: [], relationship: null };
  }

  const guideIds = extractGuideIds(rel as RelationshipRow);
  const smeIds = extractSmeIds(rel as RelationshipRow);
  const allIds = Array.from(new Set([...guideIds, ...smeIds]));

  if (allIds.length === 0) {
    return { guide: null, guide_b: null, guides: [], sme: null, smes: [], relationship: rel as RelationshipRow };
  }

  const [profRes, roleRes] = await Promise.all([
    adminClient.from("profiles").select("*").in("id", allIds),
    adminClient.from("user_roles").select("user_id, role, status").in("user_id", allIds),
  ]);

  const profMap = new Map<string, ProfileRow>();
  for (const p of (profRes.data || []) as ProfileRow[]) {
    profMap.set(p.id, { ...p, completion_pct: calculateProfileCompletion(p) });
  }

  const roleStatus = (uid: string, role: string) => {
    const found = (roleRes.data || []).find((r) => r.user_id === uid && r.role === role);
    return (found?.status ?? "active") as ProfileRow["role_status"];
  };

  const guides: ProfileRow[] = [];
  for (const gid of guideIds) {
    const p = profMap.get(gid);
    if (p) guides.push({ ...p, role_status: roleStatus(gid, "guide") });
  }

  const smes: ProfileRow[] = [];
  for (const sid of smeIds) {
    const p = profMap.get(sid);
    if (p) smes.push({ ...p, role_status: roleStatus(sid, "sme") });
  }

  return {
    guide: guides[0] ?? null,
    guide_b: guides[1] ?? null,
    guides,
    sme: smes[0] ?? null,
    smes,
    relationship: rel as RelationshipRow,
  };
}

export async function assignGuide(
  adminClient: SupabaseClient,
  params: {
    aspirantId: string;
    guideId: string;
    adminId: string;
    notes?: string;
    mode?: "replace" | "add";
    replaceTargetId?: string | null;
    allowPendingNda?: boolean;
    expectedExistingIds?: string[];
  }
): Promise<{ ok: true }> {
  if (params.aspirantId === params.guideId) {
    throw new AppError(400, "SELF_ASSIGN_FORBIDDEN", "An entrepreneur cannot be assigned as their own Guide.");
  }

  const elig = await isAssignableMentor(adminClient, params.guideId, "guide", {
    allowPendingNda: params.allowPendingNda,
    aspirantId: params.aspirantId,
  });
  if (!elig.assignable) {
    throw new AppError(400, "MENTOR_NOT_ASSIGNABLE", elig.reason || "Mentor is not eligible for Guide assignment.");
  }

  const [{ data: guide }, { data: aspirant }, curr] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", params.guideId).single(),
    adminClient.from("profiles").select("*").eq("id", params.aspirantId).single(),
    getAspirantMentors(adminClient, params.aspirantId),
  ]);
  if (!aspirant) throw new AppError(404, "ASPIRANT_NOT_FOUND", "Aspirant not found.");

  const oldGuide = curr.guide;
  const oldGuideId = oldGuide?.id ?? null;
  const existingGuideIds = curr.guides.map((g) => g.id);

  // Optimistic concurrency guard: prevents two simultaneous Admins from clobbering each other
  if (Array.isArray(params.expectedExistingIds)) {
    const expectedSorted = Array.from(new Set(params.expectedExistingIds)).sort();
    const currentSorted = Array.from(new Set(existingGuideIds)).sort();
    if (
      expectedSorted.length !== currentSorted.length ||
      expectedSorted.some((id, idx) => id !== currentSorted[idx])
    ) {
      throw new AppError(
        409,
        "CONCURRENT_ADMIN_ASSIGNMENT",
        "Another administrator updated this entrepreneur's Guide assignment moments ago. Refreshing to the latest roster so nothing is overwritten."
      );
    }
  }
  const targetToReplace = params.replaceTargetId || oldGuideId;
  const mode = params.mode || "replace";

  let newGuideIds: string[];
  let primaryGuideId: string;
  let isReplacement = false;
  let isCoGuide = false;

  if (mode === "add") {
    if (existingGuideIds.includes(params.guideId)) {
      throw new AppError(409, "ALREADY_ASSIGNED", "This mentor is already assigned as a Guide to this entrepreneur.");
    }
    newGuideIds = Array.from(new Set([...existingGuideIds, params.guideId]));
    primaryGuideId = oldGuideId || params.guideId;
    isCoGuide = true;
  } else {
    if (targetToReplace && existingGuideIds.includes(targetToReplace)) {
      // Selective replacement — preserves unrelated co-guides!
      newGuideIds = Array.from(
        new Set(existingGuideIds.map((gid) => (gid === targetToReplace ? params.guideId : gid)))
      );
      primaryGuideId = targetToReplace === oldGuideId ? params.guideId : (oldGuideId || params.guideId);
    } else {
      primaryGuideId = params.guideId;
      newGuideIds = [params.guideId];
    }
    isReplacement = Boolean(targetToReplace && targetToReplace !== params.guideId);
  }

  const nowIso = new Date().toISOString();
  const notes = params.notes?.trim() || "";

  const { error: relErr } = await adminClient.from("relationships").upsert(
    {
      aspirant_id: params.aspirantId,
      guide_id: primaryGuideId,
      guide_ids: newGuideIds,
      assigned_by: params.adminId,
      notes,
      status: "active",
      updated_at: nowIso,
    },
    { onConflict: "aspirant_id" }
  );
  if (relErr) throw new AppError(500, "ASSIGNMENT_FAILED", `Failed to save Guide assignment: ${relErr.message}`);

  const actionLabel = isReplacement ? "REPLACED" : "ASSIGNED";
  await adminClient.from("assignment_history").insert({
    id: crypto.randomUUID(),
    aspirant_id: params.aspirantId,
    mentor_id: params.guideId,
    mentor_role: "guide",
    assigned_by: params.adminId,
    action: actionLabel,
    previous_mentor_id: isReplacement ? targetToReplace : null,
    notes: isCoGuide ? `Co-Guide (Guide B) added. ${notes}`.trim() : notes,
    created_at: nowIso,
  });

  if (isReplacement && targetToReplace) {
    await adminClient
      .from("help_requests")
      .update({ assigned_guide_id: params.guideId, updated_at: nowIso })
      .eq("aspirant_id", params.aspirantId)
      .eq("assigned_guide_id", targetToReplace)
      .in("status", [...ACTIVE_TICKET_STATUSES]);
  }

  const guideName = guide?.full_name || "Mentor";
  const guideExp = (guide?.profile_data as Record<string, string>)?.expertise || "Business Guidance";
  const aspName = aspirant.full_name || "Entrepreneur";

  if (isReplacement && targetToReplace) {
    const replacedGuide = curr.guides.find((g) => g.id === targetToReplace) || oldGuide;
    const oldGuideName = replacedGuide?.full_name || "Previous Guide";
    await Promise.all([
      createNotification(adminClient, {
        userId: targetToReplace,
        title: "Mentee Reassigned",
        message: `You are no longer assigned as Guide to ${aspName}. Handed over to ${guideName}. ${notes}`,
        notificationType: "guide_reassigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.guideId,
        title: "New Mentee Assigned (Reassignment)",
        message: `You have been assigned as dedicated Guide for ${aspName}, succeeding ${oldGuideName}.`,
        notificationType: "guide_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.aspirantId,
        title: "Dedicated Guide Updated",
        message: `Your dedicated Guide has been updated from ${oldGuideName} to ${guideName} (${guideExp}).`,
        notificationType: "guide_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      logMeaningfulJourneyEvent(adminClient, {
        aspirantId: params.aspirantId,
        actorId: params.guideId,
        actorRole: "guide",
        eventType: "guide_reassigned",
        title: "Guide Transitioned",
        description: `Mentorship transition: Dedicated guide transitioned to ${guideName} (${guideExp}).`,
        metadata: { old_guide_id: targetToReplace, new_guide_id: params.guideId, notes },
      }),
    ]);
  } else {
    await Promise.all([
      createNotification(adminClient, {
        userId: params.guideId,
        title: isCoGuide ? "Co-Guide Assignment" : "New Mentee Assigned",
        message: `You have been assigned as ${isCoGuide ? "Co-Guide" : "dedicated Guide"} for ${aspName} (${aspirant.district || "Tamil Nadu"}).`,
        notificationType: "guide_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.aspirantId,
        title: isCoGuide ? "Co-Guide Added" : "Dedicated Guide Assigned",
        message: `${guideName} (${guideExp}) has been assigned as your institutional mentor.`,
        notificationType: "guide_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      logMeaningfulJourneyEvent(adminClient, {
        aspirantId: params.aspirantId,
        actorId: params.guideId,
        actorRole: "guide",
        eventType: "guide_assigned",
        title: isCoGuide ? "Co-Guide Assigned" : "Guide Assigned",
        description: `${guideName} (${guideExp}) assigned as dedicated mentor.`,
        metadata: { guide_id: params.guideId, guide_name: guideName, notes },
      }),
    ]);
  }

  return { ok: true };
}

export async function assignSme(
  adminClient: SupabaseClient,
  params: {
    aspirantId: string;
    smeId: string;
    adminId: string;
    notes?: string;
    mode?: "replace" | "add";
    replaceTargetId?: string | null;
    allowPendingNda?: boolean;
    expectedExistingIds?: string[];
  }
): Promise<{ ok: true }> {
  if (params.aspirantId === params.smeId) {
    throw new AppError(400, "SELF_ASSIGN_FORBIDDEN", "An entrepreneur cannot be assigned as their own SME.");
  }

  const elig = await isAssignableMentor(adminClient, params.smeId, "sme", {
    allowPendingNda: params.allowPendingNda,
    aspirantId: params.aspirantId,
  });
  if (!elig.assignable) {
    throw new AppError(400, "MENTOR_NOT_ASSIGNABLE", elig.reason || "Mentor is not eligible for SME assignment.");
  }

  const [{ data: sme }, { data: aspirant }, curr] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", params.smeId).single(),
    adminClient.from("profiles").select("*").eq("id", params.aspirantId).single(),
    getAspirantMentors(adminClient, params.aspirantId),
  ]);
  if (!aspirant) throw new AppError(404, "ASPIRANT_NOT_FOUND", "Aspirant not found.");

  const oldSme = curr.sme;
  const oldSmeId = oldSme?.id ?? null;
  const existingSmeIds = curr.smes.map((s) => s.id);

  // Optimistic concurrency guard: prevents two simultaneous Admins from clobbering each other
  if (Array.isArray(params.expectedExistingIds)) {
    const expectedSorted = Array.from(new Set(params.expectedExistingIds)).sort();
    const currentSorted = Array.from(new Set(existingSmeIds)).sort();
    if (
      expectedSorted.length !== currentSorted.length ||
      expectedSorted.some((id, idx) => id !== currentSorted[idx])
    ) {
      throw new AppError(
        409,
        "CONCURRENT_ADMIN_ASSIGNMENT",
        "Another administrator updated this entrepreneur's Domain SME assignment moments ago. Refreshing to the latest roster so nothing is overwritten."
      );
    }
  }
  const targetToReplace = params.replaceTargetId || oldSmeId;
  const mode = params.mode || "add";

  let newSmeIds: string[];
  let primarySmeId: string;
  let isReplacement = false;

  if (mode === "add") {
    if (existingSmeIds.includes(params.smeId)) {
      throw new AppError(409, "ALREADY_ASSIGNED", "This specialist is already assigned to this entrepreneur.");
    }
    newSmeIds = Array.from(new Set([...existingSmeIds, params.smeId]));
    primarySmeId = oldSmeId || params.smeId;
  } else {
    if (targetToReplace && existingSmeIds.includes(targetToReplace)) {
      newSmeIds = Array.from(
        new Set(existingSmeIds.map((sid) => (sid === targetToReplace ? params.smeId : sid)))
      );
      primarySmeId = targetToReplace === oldSmeId ? params.smeId : (oldSmeId || params.smeId);
    } else {
      newSmeIds = [params.smeId];
      primarySmeId = params.smeId;
    }
    isReplacement = Boolean(targetToReplace && targetToReplace !== params.smeId);
  }

  const nowIso = new Date().toISOString();
  const notes = params.notes?.trim() || "";

  const { error: relErr } = await adminClient.from("relationships").upsert(
    {
      aspirant_id: params.aspirantId,
      sme_id: primarySmeId,
      sme_ids: newSmeIds,
      assigned_by: params.adminId,
      notes,
      status: "active",
      updated_at: nowIso,
    },
    { onConflict: "aspirant_id" }
  );
  if (relErr) throw new AppError(500, "ASSIGNMENT_FAILED", `Failed to save SME assignment: ${relErr.message}`);

  const actionLabel = isReplacement ? "REPLACED" : "ASSIGNED";
  await adminClient.from("assignment_history").insert({
    id: crypto.randomUUID(),
    aspirant_id: params.aspirantId,
    mentor_id: params.smeId,
    mentor_role: "sme",
    assigned_by: params.adminId,
    action: actionLabel,
    previous_mentor_id: isReplacement ? targetToReplace : null,
    notes: mode === "add" ? `[Advisory Panel Addition] ${notes}`.trim() : notes,
    created_at: nowIso,
  });

  if (isReplacement && targetToReplace) {
    await adminClient
      .from("help_requests")
      .update({ assigned_sme_id: params.smeId, updated_at: nowIso })
      .eq("aspirant_id", params.aspirantId)
      .eq("assigned_sme_id", targetToReplace)
      .in("status", [...ACTIVE_TICKET_STATUSES]);
  }

  const smeName = sme?.full_name || "Specialist";
  const smeDomain =
    (sme?.profile_data as Record<string, string>)?.expertise ||
    (sme?.profile_data as Record<string, string>)?.industry ||
    "Subject Matter Expertise";
  const aspName = aspirant.full_name || "Entrepreneur";

  if (isReplacement && targetToReplace) {
    const oldSmeName = curr.smes.find((s) => s.id === targetToReplace)?.full_name || "Previous SME";
    await Promise.all([
      createNotification(adminClient, {
        userId: targetToReplace,
        title: "Advisory Case Reassigned",
        message: `You are no longer assigned as Domain SME for ${aspName}. Reassigned to ${smeName}.`,
        notificationType: "sme_reassigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.smeId,
        title: "New Advisory Case Assigned",
        message: `You have been assigned as Domain SME for ${aspName} (${smeDomain}).`,
        notificationType: "sme_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.aspirantId,
        title: "Domain Specialist Updated",
        message: `Your assigned SME for ${smeDomain} has been updated to ${smeName}.`,
        notificationType: "sme_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      logMeaningfulJourneyEvent(adminClient, {
        aspirantId: params.aspirantId,
        actorId: params.smeId,
        actorRole: "sme",
        eventType: "sme_reassigned",
        title: "SME Transitioned",
        description: `Domain specialist transitioned from ${oldSmeName} to ${smeName} for ${smeDomain}.`,
        metadata: { old_sme_id: targetToReplace, new_sme_id: params.smeId, notes },
      }),
    ]);
  } else {
    await Promise.all([
      createNotification(adminClient, {
        userId: params.smeId,
        title: "New Advisory Case Assigned",
        message: `You have been added to the Advisory Panel for ${aspName} (${smeDomain}).`,
        notificationType: "sme_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      createNotification(adminClient, {
        userId: params.aspirantId,
        title: "Domain SME Added",
        message: `${smeName} (${smeDomain}) has been assigned to your advisory team.`,
        notificationType: "sme_assigned",
        actorId: params.adminId,
        skipAuthCheck: true,
      }),
      logMeaningfulJourneyEvent(adminClient, {
        aspirantId: params.aspirantId,
        actorId: params.smeId,
        actorRole: "sme",
        eventType: "sme_assigned",
        title: "Specialist Assigned to Panel",
        description: `${smeName} assigned to your advisory panel for ${smeDomain}.`,
        metadata: { sme_id: params.smeId, sme_name: smeName, domain: smeDomain, notes },
      }),
    ]);
  }

  return { ok: true };
}

export async function unassignGuide(
  adminClient: SupabaseClient,
  params: { aspirantId: string; guideId: string; adminId: string; reason?: string }
): Promise<{ ok: true }> {
  const curr = await getAspirantMentors(adminClient, params.aspirantId);
  const currentIds = curr.guides.map((g) => g.id);
  const primaryId = curr.guide?.id ?? null;

  if (!currentIds.includes(params.guideId) && primaryId !== params.guideId) {
    throw new AppError(404, "NOT_ASSIGNED", "This Guide is not currently assigned to this entrepreneur.");
  }

  const newGuideIds = currentIds.filter((gid) => gid !== params.guideId);
  const newPrimaryId = primaryId === params.guideId ? (newGuideIds[0] ?? null) : primaryId;
  const nowIso = new Date().toISOString();
  const reason = params.reason?.trim() || "Administrative rebalance";

  const { error: relErr } = await adminClient
    .from("relationships")
    .update({ guide_id: newPrimaryId, guide_ids: newGuideIds, updated_at: nowIso })
    .eq("aspirant_id", params.aspirantId);
  if (relErr) throw new AppError(500, "UNASSIGN_FAILED", relErr.message);

  // Handover open consultations to co-guide or triage queue
  const { error: hrErr } = await adminClient
    .from("help_requests")
    .update({ assigned_guide_id: newPrimaryId, updated_at: nowIso })
    .eq("aspirant_id", params.aspirantId)
    .eq("assigned_guide_id", params.guideId)
    .in("status", [...ACTIVE_TICKET_STATUSES]);
  if (hrErr) throw new AppError(500, "TICKET_HANDOVER_FAILED", `Failed to transfer consultations: ${hrErr.message}`);

  await adminClient.from("assignment_history").insert({
    id: crypto.randomUUID(),
    aspirant_id: params.aspirantId,
    mentor_id: params.guideId,
    mentor_role: "guide",
    assigned_by: params.adminId,
    action: "UNASSIGNED",
    previous_mentor_id: null,
    notes: `Unassigned by Admin. Reason: ${reason}`,
    created_at: nowIso,
  });

  const [{ data: guide }, { data: aspirant }] = await Promise.all([
    adminClient.from("profiles").select("full_name").eq("id", params.guideId).maybeSingle(),
    adminClient.from("profiles").select("full_name").eq("id", params.aspirantId).maybeSingle(),
  ]);

  await Promise.all([
    createNotification(adminClient, {
      userId: params.guideId,
      title: "Caseload Unassigned",
      message: `You have been unassigned as Guide for ${aspirant?.full_name || "Entrepreneur"}. Reason: ${reason}.`,
      notificationType: "guide_unassigned",
      actorId: params.adminId,
      skipAuthCheck: true,
    }),
    createNotification(adminClient, {
      userId: params.aspirantId,
      title: "Mentorship Update",
      message: `${guide?.full_name || "Guide"} has concluded their dedicated mentorship role. Reason: ${reason}.`,
      notificationType: "guide_unassigned",
      actorId: params.adminId,
      skipAuthCheck: true,
    }),
    logMeaningfulJourneyEvent(adminClient, {
      aspirantId: params.aspirantId,
      actorId: params.adminId,
      actorRole: "admin",
      eventType: "guide_unassigned",
      title: "Guide Assignment Concluded",
      description: `${guide?.full_name || "Guide"} concluded their mentorship assignment. Reason: ${reason}.`,
      metadata: { guide_id: params.guideId, reason },
    }),
  ]);

  return { ok: true };
}

export async function unassignSme(
  adminClient: SupabaseClient,
  params: { aspirantId: string; smeId: string; adminId: string; reason?: string }
): Promise<{ ok: true }> {
  const curr = await getAspirantMentors(adminClient, params.aspirantId);
  const currentIds = curr.smes.map((s) => s.id);
  const primaryId = curr.sme?.id ?? null;

  if (!currentIds.includes(params.smeId) && primaryId !== params.smeId) {
    throw new AppError(404, "NOT_ASSIGNED", "This SME is not currently assigned to this entrepreneur.");
  }

  const newSmeIds = currentIds.filter((sid) => sid !== params.smeId);
  const newPrimaryId = primaryId === params.smeId ? (newSmeIds[0] ?? null) : primaryId;
  const nowIso = new Date().toISOString();
  const reason = params.reason?.trim() || "Advisory concluded";

  const { error: relErr } = await adminClient
    .from("relationships")
    .update({ sme_id: newPrimaryId, sme_ids: newSmeIds, updated_at: nowIso })
    .eq("aspirant_id", params.aspirantId);
  if (relErr) throw new AppError(500, "UNASSIGN_FAILED", relErr.message);

  const { error: hrErr } = await adminClient
    .from("help_requests")
    .update({ assigned_sme_id: newPrimaryId, updated_at: nowIso })
    .eq("aspirant_id", params.aspirantId)
    .eq("assigned_sme_id", params.smeId)
    .in("status", [...ACTIVE_TICKET_STATUSES]);
  if (hrErr) throw new AppError(500, "TICKET_HANDOVER_FAILED", `Failed to transfer consultations: ${hrErr.message}`);

  await adminClient.from("assignment_history").insert({
    id: crypto.randomUUID(),
    aspirant_id: params.aspirantId,
    mentor_id: params.smeId,
    mentor_role: "sme",
    assigned_by: params.adminId,
    action: "UNASSIGNED",
    previous_mentor_id: null,
    notes: `Specialist unassigned by Admin. Reason: ${reason}`,
    created_at: nowIso,
  });

  const [{ data: sme }, { data: aspirant }] = await Promise.all([
    adminClient.from("profiles").select("full_name").eq("id", params.smeId).maybeSingle(),
    adminClient.from("profiles").select("full_name").eq("id", params.aspirantId).maybeSingle(),
  ]);

  await Promise.all([
    createNotification(adminClient, {
      userId: params.smeId,
      title: "Advisory Case Unassigned",
      message: `You have been unassigned as SME for ${aspirant?.full_name || "Entrepreneur"}. Reason: ${reason}.`,
      notificationType: "sme_unassigned",
      actorId: params.adminId,
      skipAuthCheck: true,
    }),
    createNotification(adminClient, {
      userId: params.aspirantId,
      title: "Advisory Team Update",
      message: `${sme?.full_name || "Specialist"} has concluded their advisory term. Reason: ${reason}.`,
      notificationType: "sme_unassigned",
      actorId: params.adminId,
      skipAuthCheck: true,
    }),
    logMeaningfulJourneyEvent(adminClient, {
      aspirantId: params.aspirantId,
      actorId: params.adminId,
      actorRole: "admin",
      eventType: "sme_unassigned",
      title: "Specialist Term Concluded",
      description: `${sme?.full_name || "Specialist"} concluded their advisory assignment. Reason: ${reason}.`,
      metadata: { sme_id: params.smeId, reason },
    }),
  ]);

  return { ok: true };
}

export async function getAssignedAspirantsForMentor(
  adminClient: SupabaseClient,
  mentorId: string,
  mentorRole: "guide" | "sme"
): Promise<ProfileRow[]> {
  // Server-side Role & NDA Gate
  const { data: grant } = await adminClient
    .from("user_roles")
    .select("status")
    .eq("user_id", mentorId)
    .eq("role", mentorRole)
    .maybeSingle();

  if (!grant || grant.status !== "active") return [];
  const ndaOk = await checkUserNdaAccepted(adminClient, mentorId, mentorRole);
  if (!ndaOk) return [];

  const { data: rels } = await adminClient
    .from("relationships")
    .select("aspirant_id, notes, status, created_at, guide_id, guide_ids, sme_id, sme_ids")
    .eq("status", "active");

  const matched = new Map<string, { created_at: string; notes: string | null }>();
  for (const r of (rels || []) as RelationshipRow[]) {
    const ids = mentorRole === "guide" ? extractGuideIds(r) : extractSmeIds(r);
    if (ids.includes(mentorId) && r.aspirant_id) {
      matched.set(r.aspirant_id, { created_at: r.created_at, notes: r.notes });
    }
  }

  if (matched.size === 0) return [];

  const { data: profiles } = await adminClient
    .from("profiles")
    .select("*")
    .in("id", Array.from(matched.keys()));

  return ((profiles || []) as ProfileRow[]).map((p) => {
    const meta = matched.get(p.id);
    // Strip internal admin fields from mentor view
    const sanitized: ProfileRow = {
      ...p,
      completion_pct: calculateProfileCompletion(p),
      assigned_at: meta?.created_at,
      assignment_notes: meta?.notes ?? null,
    };
    delete sanitized.retention_notes;
    delete sanitized.deletion_requested_by;
    return sanitized;
  });
}

export async function getAssignmentHistory(
  adminClient: SupabaseClient,
  filters: { aspirantId?: string; mentorId?: string } = {}
): Promise<AssignmentHistoryRow[]> {
  let q = adminClient
    .from("assignment_history")
    .select("*, aspirant:profiles!aspirant_id(full_name), mentor:profiles!mentor_id(full_name), previous_mentor:profiles!previous_mentor_id(full_name)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);
  if (filters.mentorId) q = q.or(`mentor_id.eq.${filters.mentorId},previous_mentor_id.eq.${filters.mentorId}`);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => ({
    ...(r as unknown as AssignmentHistoryRow),
    aspirant_name: (r.aspirant as { full_name?: string } | null)?.full_name ?? "Entrepreneur",
    mentor_name: (r.mentor as { full_name?: string } | null)?.full_name ?? "Mentor",
    previous_mentor_name: (r.previous_mentor as { full_name?: string } | null)?.full_name ?? null,
  }));
}

// ── Multi-Role Grants Management (Admin) ──

export async function grantUserRole(
  adminClient: SupabaseClient,
  params: { userId: string; role: "aspirant" | "guide" | "sme"; grantedBy: string; requireNda?: boolean }
): Promise<UserRoleRow> {
  const initialStatus =
    params.requireNda !== undefined
      ? params.requireNda
        ? "pending_nda"
        : "active"
      : params.role === "guide" || params.role === "sme"
        ? "pending_nda"
        : "active";

  const nowIso = new Date().toISOString();
  const record = {
    user_id: params.userId,
    role: params.role,
    status: initialStatus,
    granted_by: params.grantedBy,
    granted_at: nowIso,
    activated_at: initialStatus === "active" ? nowIso : null,
    suspended_at: null,
    revoked_at: null,
    revocation_reason: null,
    updated_at: nowIso,
  };

  const { data, error } = await adminClient
    .from("user_roles")
    .upsert(record, { onConflict: "user_id,role" })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "ROLE_GRANT_FAILED", error?.message || "Failed to grant role.");

  const roleLabel = params.role === "guide" ? "Guide" : params.role === "sme" ? "Domain SME" : "Aspirant";
  await createNotification(adminClient, {
    userId: params.userId,
    title: `New Role Granted: ${roleLabel}`,
    message:
      initialStatus === "pending_nda"
        ? `You have been granted the ${roleLabel} role on Fulcrum. Please switch to your new workspace and accept the Confidentiality & Non-Disclosure Agreement (NDA) to activate access.`
        : `You have been granted the ${roleLabel} role on Fulcrum.`,
    notificationType: "role_granted",
    actorId: params.grantedBy,
    skipAuthCheck: true,
  });

  return data as UserRoleRow;
}

export async function revokeUserRole(
  adminClient: SupabaseClient,
  params: { userId: string; role: "aspirant" | "guide" | "sme"; reason: string; revokedBy: string }
): Promise<{ ok: true }> {
  const { data: prof } = await adminClient.from("profiles").select("role").eq("id", params.userId).maybeSingle();
  if (params.role === "aspirant" && prof?.role === "aspirant") {
    throw new AppError(400, "BASE_ROLE_PROTECTED", "The base registered Aspirant role cannot be revoked.");
  }

  const nowIso = new Date().toISOString();
  const reason = params.reason.trim() || "Revoked by Administration";

  const { error } = await adminClient.from("user_roles").upsert(
    {
      user_id: params.userId,
      role: params.role,
      status: "revoked",
      revoked_at: nowIso,
      revocation_reason: reason,
      updated_at: nowIso,
    },
    { onConflict: "user_id,role" }
  );
  if (error) throw new AppError(500, "ROLE_REVOKE_FAILED", error.message);

  // Immediately unassign active caseload for revoked mentor
  if (params.role === "guide" || params.role === "sme") {
    const { data: rels } = await adminClient.from("relationships").select("*").eq("status", "active");
    for (const rel of (rels || []) as RelationshipRow[]) {
      const assignedIds = params.role === "guide" ? extractGuideIds(rel) : extractSmeIds(rel);
      if (assignedIds.includes(params.userId)) {
        if (params.role === "guide") {
          await unassignGuide(adminClient, {
            aspirantId: rel.aspirant_id,
            guideId: params.userId,
            adminId: params.revokedBy,
            reason: `Mentor role revoked: ${reason}`,
          });
        } else {
          await unassignSme(adminClient, {
            aspirantId: rel.aspirant_id,
            smeId: params.userId,
            adminId: params.revokedBy,
            reason: `SME role revoked: ${reason}`,
          });
        }
      }
    }
  }

  const roleLabel = params.role === "guide" ? "Guide" : params.role === "sme" ? "Domain SME" : "Aspirant";
  await createNotification(adminClient, {
    userId: params.userId,
    title: `Role Grant Concluded: ${roleLabel}`,
    message: `Your ${roleLabel} role grant has been revoked. Reason: ${reason}.`,
    notificationType: "role_revoked",
    actorId: params.revokedBy,
    skipAuthCheck: true,
  });

  return { ok: true };
}

export async function suspendUserRole(
  adminClient: SupabaseClient,
  params: { userId: string; role: "guide" | "sme"; reason: string; suspendedBy: string }
): Promise<{ ok: true }> {
  const nowIso = new Date().toISOString();
  const reason = params.reason.trim() || "Suspended by Administration";
  const { data, error } = await adminClient
    .from("user_roles")
    .update({
      status: "suspended",
      suspended_at: nowIso,
      revocation_reason: reason,
      updated_at: nowIso,
    })
    .eq("user_id", params.userId)
    .eq("role", params.role)
    .neq("status", "revoked")
    .select("id");

  if (error || !data || data.length === 0) {
    throw new AppError(400, "ROLE_SUSPEND_FAILED", `No active grant found for role '${params.role}' or role is already revoked.`);
  }

  const roleLabel = params.role === "guide" ? "Guide" : "Domain SME";
  await createNotification(adminClient, {
    userId: params.userId,
    title: `Role Temporarily Suspended: ${roleLabel}`,
    message: `Your ${roleLabel} workspace access has been temporarily suspended. Note: ${reason}.`,
    notificationType: "role_suspended",
    actorId: params.suspendedBy,
    skipAuthCheck: true,
  });
  return { ok: true };
}

export async function reinstateUserRole(
  adminClient: SupabaseClient,
  params: { userId: string; role: "guide" | "sme"; reinstatedBy: string }
): Promise<{ ok: true }> {
  const { data: grant } = await adminClient
    .from("user_roles")
    .select("status")
    .eq("user_id", params.userId)
    .eq("role", params.role)
    .maybeSingle();

  if (!grant) throw new AppError(404, "ROLE_NOT_FOUND", "Role grant not found.");
  if (grant.status === "revoked") {
    throw new AppError(400, "REVOKED_CANNOT_REINSTATE", "Revoked roles cannot be reinstated; a new grant is required.");
  }

  const ndaOk = await checkUserNdaAccepted(adminClient, params.userId, params.role);
  const targetStatus = ndaOk ? "active" : "pending_nda";
  const nowIso = new Date().toISOString();

  const { error } = await adminClient
    .from("user_roles")
    .update({
      status: targetStatus,
      suspended_at: null,
      activated_at: targetStatus === "active" ? nowIso : null,
      updated_at: nowIso,
    })
    .eq("user_id", params.userId)
    .eq("role", params.role);
  if (error) throw new AppError(500, "ROLE_REINSTATE_FAILED", error.message);

  const roleLabel = params.role === "guide" ? "Guide" : "Domain SME";
  await createNotification(adminClient, {
    userId: params.userId,
    title: `Role Reinstated: ${roleLabel}`,
    message: `Your ${roleLabel} workspace access has been reinstated (${targetStatus}).`,
    notificationType: "role_reinstated",
    actorId: params.reinstatedBy,
    skipAuthCheck: true,
  });

  return { ok: true };
}
