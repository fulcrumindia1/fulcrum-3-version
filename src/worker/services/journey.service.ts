// =============================================================================
// FULCRUM-INDIA 3.0 — Chronological Business Journey Spine Service
// Behavioral parity with services/journey.py
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { getMaskedActorName, getStandardRoleLabel } from "@shared/domain/profile-completion";
import type { JourneyEventRevisionRow, JourneyEventRow, JourneyRow } from "@shared/types/database";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { extractGuideIds, extractSmeIds } from "./relationships.service";
import { createNotification } from "./notifications.service";

export async function assertCanAccessAspirantCase(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string
): Promise<{ isOwner: boolean; isAssignedGuide: boolean; isAssignedSme: boolean; isAdmin: boolean }> {
  if (actor.isSoleAdmin) {
    return { isOwner: false, isAssignedGuide: false, isAssignedSme: false, isAdmin: true };
  }
  if (actor.id === aspirantId) {
    return { isOwner: true, isAssignedGuide: false, isAssignedSme: false, isAdmin: false };
  }

  const { data: rel } = await adminClient
    .from("relationships")
    .select("*")
    .eq("aspirant_id", aspirantId)
    .eq("status", "active")
    .maybeSingle();

  const isAssignedGuide =
    Boolean(rel) &&
    extractGuideIds(rel).includes(actor.id) &&
    actor.activeRoles.includes("guide") &&
    actor.ndaAcceptedGuide;

  const isAssignedSme =
    Boolean(rel) &&
    extractSmeIds(rel).includes(actor.id) &&
    actor.activeRoles.includes("sme") &&
    actor.ndaAcceptedSme;

  if (!isAssignedGuide && !isAssignedSme) {
    throw new AppError(403, "CASE_ACCESS_DENIED", "You are not authorized to access this entrepreneur's records.");
  }

  return { isOwner: false, isAssignedGuide, isAssignedSme, isAdmin: false };
}

export async function getOrCreateJourney(
  adminClient: SupabaseClient,
  aspirantId: string
): Promise<JourneyRow> {
  const { data: existing } = await adminClient
    .from("journeys")
    .select("*")
    .eq("aspirant_id", aspirantId)
    .maybeSingle();
  if (existing) return existing as JourneyRow;

  const { data: prof } = await adminClient
    .from("profiles")
    .select("full_name, profile_data")
    .eq("id", aspirantId)
    .maybeSingle();

  const biz = (prof?.profile_data as Record<string, Record<string, string>> | null)?.business ?? {};
  const { data: created, error } = await adminClient
    .from("journeys")
    .upsert(
      {
        aspirant_id: aspirantId,
        title: biz.business_name
          ? `${biz.business_name} Journey`
          : `${prof?.full_name || "Entrepreneur"}'s Enterprise Journey`,
        business_type: biz.business_type || "Entrepreneurship",
        stage: biz.stage || "idea",
        status: "active",
      },
      { onConflict: "aspirant_id" }
    )
    .select("*")
    .single();
  if (error || !created) throw new AppError(500, "JOURNEY_INIT_FAILED", error?.message || "Failed to initialize journey.");
  return created as JourneyRow;
}

export async function getJourneyTimeline(
  adminClient: SupabaseClient,
  aspirantId: string,
  viewerIsAspirant = false
): Promise<JourneyEventRow[]> {
  const { data } = await adminClient
    .from("journey_events")
    .select("*, actor:profiles!actor_id(full_name)")
    .eq("aspirant_id", aspirantId)
    .is("deleted_at", null)
    .order("event_date", { ascending: false })
    .order("created_at", { ascending: false });

  return (data || []).map((row: Record<string, unknown>) => {
    const rawData =
      typeof row.event_data === "string"
        ? (JSON.parse(row.event_data) as Record<string, unknown>)
        : ((row.event_data as Record<string, unknown>) ?? {});
    const actorRole = String(row.actor_role || "system");
    const rawActorName = (row.actor as { full_name?: string } | null)?.full_name || "Team Member";
    const actorName = viewerIsAspirant ? getMaskedActorName(rawActorName, actorRole) : rawActorName;

    const topInc = row.included_in_roadmap;
    const included = (topInc !== undefined && topInc !== null ? topInc : rawData.included_in_roadmap ?? true) !== false;

    return {
      ...(row as unknown as JourneyEventRow),
      event_data: rawData,
      title: String(rawData.title || row.event_type || "Milestone"),
      description: String(rawData.description || ""),
      link: (rawData.link as string | null) ?? null,
      included_in_roadmap: included,
      actor_name: actorName,
      actor_role_label: getStandardRoleLabel(actorRole, viewerIsAspirant),
    };
  });
}

export async function addJourneyEvent(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    aspirantId: string;
    actorRole: "aspirant" | "guide" | "sme" | "admin";
    eventType: string;
    title: string;
    description: string;
    link?: string | null;
    eventDate?: string;
    includedInRoadmap?: boolean;
  }
): Promise<JourneyEventRow> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, params.aspirantId);

  // Enforce actor role authenticity
  if (params.actorRole === "admin" && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only Platform Administration can add admin directives.");
  }
  if (params.actorRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only an assigned Guide can add Guide contributions.");
  }
  if (params.actorRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only an assigned SME can add SME contributions.");
  }
  if (params.actorRole === "aspirant" && !access.isOwner) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only the owning Aspirant can add personal milestones.");
  }

  const journey = await getOrCreateJourney(adminClient, params.aspirantId);
  const nowIso = new Date().toISOString();
  const included = params.includedInRoadmap ?? true;

  const eventData = {
    title: params.title.trim(),
    description: params.description.trim(),
    link: params.link?.trim() || null,
    included_in_roadmap: included,
  };

  const { data, error } = await adminClient
    .from("journey_events")
    .insert({
      id: crypto.randomUUID(),
      journey_id: journey.id,
      aspirant_id: params.aspirantId,
      actor_id: actor.id,
      actor_role: params.actorRole,
      event_type: params.eventType,
      event_data: eventData,
      event_date: params.eventDate || nowIso,
      included_in_roadmap: included,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (error || !data) throw new AppError(500, "JOURNEY_INSERT_FAILED", error?.message || "Failed to add journey event.");

  // Notify aspirant if a mentor/admin added a contribution
  if (params.actorRole !== "aspirant" && params.aspirantId !== actor.id) {
    const label = getStandardRoleLabel(params.actorRole, true);
    await createNotification(adminClient, {
      userId: params.aspirantId,
      title: `New Journey Update (${label})`,
      message: `${label} recorded: "${params.title.trim()}"`,
      notificationType: "journey_updated",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return data as JourneyEventRow;
}

export async function toggleEventRoadmapInclusion(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  eventId: string,
  included: boolean
): Promise<{ ok: true }> {
  // Strict rule: ONLY the owning Aspirant may toggle roadmap inclusion!
  if (actor.isSoleAdmin) {
    throw new AppError(403, "ROADMAP_OWNER_ONLY", "Administrators cannot alter the entrepreneur's personal roadmap inclusion.");
  }

  const { data: ev } = await adminClient
    .from("journey_events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!ev) throw new AppError(404, "EVENT_NOT_FOUND", "Journey event not found.");
  if (ev.aspirant_id !== actor.id) {
    throw new AppError(403, "ROADMAP_OWNER_ONLY", "Permission denied: Only the owning entrepreneur may alter roadmap inclusion.");
  }

  const evData =
    typeof ev.event_data === "string"
      ? (JSON.parse(ev.event_data) as Record<string, unknown>)
      : ({ ...(ev.event_data as Record<string, unknown>) });
  evData.included_in_roadmap = included;

  const { error } = await adminClient
    .from("journey_events")
    .update({
      event_data: evData,
      included_in_roadmap: included,
      updated_at: new Date().toISOString(),
    })
    .eq("id", eventId)
    .eq("aspirant_id", actor.id);

  if (error) throw new AppError(500, "ROADMAP_UPDATE_FAILED", error.message);
  return { ok: true };
}

export async function updateJourneyEvent(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  eventId: string,
  params: {
    title: string;
    description: string;
    link?: string | null;
    eventDate?: string;
    includedInRoadmap?: boolean;
    expectedUpdatedAt?: string;
    changeReason?: string;
    activeRole?: string;
  }
): Promise<JourneyEventRow> {
  const { data: ev } = await adminClient
    .from("journey_events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!ev) throw new AppError(404, "EVENT_NOT_FOUND", "Journey event not found.");

  // Optimistic concurrency guard
  if (params.expectedUpdatedAt && ev.updated_at && ev.updated_at !== params.expectedUpdatedAt) {
    throw new AppError(409, "CONCURRENT_MODIFICATION", "This entry was modified by another session. Refresh and retry.");
  }

  // Authorization: Sole Admin can edit with audit; others only their own entries
  if (!actor.isSoleAdmin && ev.actor_id !== actor.id) {
    throw new AppError(403, "EDIT_DENIED", "You can only edit your own journey contributions.");
  }

  const prevData =
    typeof ev.event_data === "string"
      ? (JSON.parse(ev.event_data) as Record<string, unknown>)
      : ({ ...(ev.event_data as Record<string, unknown>) });

  const newData = {
    ...prevData,
    title: params.title.trim(),
    description: params.description.trim(),
    link: params.link !== undefined ? (params.link?.trim() || null) : (prevData.link ?? null),
    included_in_roadmap:
      params.includedInRoadmap !== undefined
        ? params.includedInRoadmap
        : (ev.included_in_roadmap ?? true),
  };

  const nowIso = new Date().toISOString();
  const { count: revCount } = await adminClient
    .from("journey_event_revisions")
    .select("id", { count: "exact", head: true })
    .eq("journey_event_id", eventId);

  // Record immutable revision audit before mutating event
  await adminClient.from("journey_event_revisions").insert({
    id: crypto.randomUUID(),
    journey_event_id: eventId,
    editor_id: actor.id,
    editor_role: actor.isSoleAdmin ? "admin" : (params.activeRole || ev.actor_role),
    previous_data: prevData,
    new_data: newData,
    revision_number: (revCount ?? 0) + 1,
    change_reason: params.changeReason?.trim() || null,
    created_at: nowIso,
  });

  const { data: updated, error } = await adminClient
    .from("journey_events")
    .update({
      event_data: newData,
      event_date: params.eventDate || ev.event_date,
      included_in_roadmap: Boolean(newData.included_in_roadmap),
      updated_at: nowIso,
    })
    .eq("id", eventId)
    .select("*")
    .single();

  if (error || !updated) throw new AppError(500, "EVENT_UPDATE_FAILED", error?.message || "Failed to update event.");
  return updated as JourneyEventRow;
}

export async function softDeleteJourneyEvent(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  eventId: string
): Promise<{ ok: true }> {
  const { data: ev } = await adminClient.from("journey_events").select("*").eq("id", eventId).maybeSingle();
  if (!ev) throw new AppError(404, "EVENT_NOT_FOUND", "Journey event not found.");

  if (!actor.isSoleAdmin && ev.actor_id !== actor.id) {
    throw new AppError(403, "DELETE_DENIED", "Permission denied: You can only delete your own journey contributions.");
  }

  const nowIso = new Date().toISOString();
  const { error } = await adminClient
    .from("journey_events")
    .update({ deleted_at: nowIso, deleted_by: actor.id, updated_at: nowIso })
    .eq("id", eventId);
  if (error) throw new AppError(500, "DELETE_FAILED", error.message);
  return { ok: true };
}

export async function listEventRevisions(
  adminClient: SupabaseClient,
  eventId: string
): Promise<JourneyEventRevisionRow[]> {
  const { data } = await adminClient
    .from("journey_event_revisions")
    .select("*")
    .eq("journey_event_id", eventId)
    .order("revision_number", { ascending: false });
  return (data || []) as JourneyEventRevisionRow[];
}

export async function markJourneyCompleted(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  summary: string
): Promise<{ ok: true }> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide) {
    throw new AppError(403, "FORBIDDEN", "Only the assigned Guide or Platform Administrator can mark a journey completed.");
  }
  const nowIso = new Date().toISOString();
  await adminClient
    .from("journeys")
    .update({ status: "completed", updated_at: nowIso })
    .eq("aspirant_id", aspirantId);

  await addJourneyEvent(adminClient, actor, {
    aspirantId,
    actorRole: access.isAdmin ? "admin" : "guide",
    eventType: "programme_completed",
    title: "Entrepreneurial Journey Milestone Completed",
    description: summary.trim() || "Venture completed its active institutional guidance milestone.",
  });

  await createNotification(adminClient, {
    userId: aspirantId,
    title: "Journey Milestone Completed",
    message: summary.trim() || "Congratulations! Your venture journey status has been marked completed.",
    notificationType: "programme_completed",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return { ok: true };
}
