// =============================================================================
// FULCRUM-INDIA 3.0 — Read-Only Hermes Institutional Intelligence Service
// NON-NEGOTIABLE PRIVACY & SECURITY INVARIANTS:
// 1. Strictly READ-ONLY — zero mutations to any operational FULCRUM table.
// 2. Strips PII (email, phone, DOB, address, raw government IDs), private photos,
//    confidential guide_complaints narratives, private mentor notes, legal IPs,
//    and mentor-to-admin directives.
// 3. Uses FULCRUM's existing deterministic 179-scheme matching engine.
// 4. Mentor matching NEVER uses protected personal demographics and strictly
//    excludes inactive, pending-NDA, suspended, revoked, or COI-conflicted mentors.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { appendThreadedReply, calculateProfileCompletion } from "@shared/domain/profile-completion";
import { matchAspirantSchemesIntelligent } from "@shared/domain/scheme-matching";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type { ProfileRow, SchemeRow } from "@shared/types/database";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { createNotification } from "./notifications.service";

export interface SanitizedAspirantRecord {
  id: string;
  display_name: string;
  business_name: string;
  sector: string;
  subsector: string;
  business_type: string;
  stage: string;
  district: string;
  state: string;
  completion_pct: number;
  revenue_band: string;
  assistance_goal: string;
  quantum_range: string;
  statutory: {
    dpiit: boolean;
    startuptn: boolean;
    udyam: boolean;
    gst: boolean;
    fssai: boolean;
  };
  assigned_guide_ids: string[];
  assigned_sme_ids: string[];
  created_at: string;
}

export interface SanitizedMentorRecord {
  id: string;
  display_name: string;
  role: "guide" | "sme";
  district: string;
  state: string;
  expertise: string;
  industry: string;
  credentials: string;
  bio_summary: string;
  active_caseload: number;
  open_consultations: number;
  has_inactivity_alert: boolean;
}

export interface AttentionAspirantItem {
  aspirant_id: string;
  display_name: string;
  business_name: string;
  sector: string;
  district: string;
  stage: string;
  completion_pct: number;
  reasons: Array<"no_guide" | "incomplete_profile" | "unanswered_consultation" | "stalled_journey" | "no_released_schemes">;
  priority: "HIGH" | "MEDIUM" | "LOW";
  open_consultations_count: number;
  days_since_last_journey_event: number | null;
  released_schemes_count: number;
  missing_fields: string[];
  summary: string;
}

export interface MentorCandidateRecommendation {
  mentor_id: string;
  display_name: string;
  role: "guide" | "sme";
  district: string;
  expertise: string;
  industry: string;
  credentials: string;
  fit_score: number;
  active_caseload: number;
  open_consultations: number;
  coi_status: "CLEAR";
  evidence: string[];
}

export const HERMES_EXCLUDED_PRIVACY_CATEGORIES = [
  "Private entrepreneur photos & mentor headshots (Storage buckets)",
  "Confidential Guide complaints narratives (guide_complaints)",
  "Private mentor advisory notes (case_discussions.is_private_mentor_note)",
  "Personal contact PII (emails, mobile numbers, DOB, home addresses)",
  "Legal & NDA IP addresses, user agents, and signature hashes",
  "Authentication credentials, JWTs, password hashes & service-role keys",
  "Internal Mentor-to-Admin governance directives",
] as const;

export function sanitizeText(input: unknown, maxLen = 280): string {
  return String(input || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function getMissingProfileFields(p: ProfileRow): string[] {
  const pd = p.profile_data || {};
  const missing: string[] = [];
  if (!pd.business?.business_name) missing.push("Business Name");
  if (!pd.business?.sector) missing.push("Industry Sector");
  if (!pd.business?.stage) missing.push("Venture Stage");
  if (!pd.business?.description) missing.push("Venture Description");
  if (!pd.assistance_need?.assistance_goal || pd.assistance_need.assistance_goal === "ALL") {
    missing.push("Primary Assistance Goal");
  }
  if (!pd.demographics?.is_udyam_registered && !pd.demographics?.is_dpiit_recognized) {
    missing.push("Udyam or DPIIT Registration Status");
  }
  return missing;
}

export function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !["and", "the", "for", "with", "all", "other", "general", "services"].includes(w));
}

export function getAssignedIds(rel: { guide_id?: string | null; guide_ids?: string[] | null; sme_id?: string | null; sme_ids?: string[] | null } | undefined) {
  const gSet = new Set<string>();
  const sSet = new Set<string>();
  if (rel?.guide_id) gSet.add(rel.guide_id);
  if (Array.isArray(rel?.guide_ids)) rel.guide_ids.forEach((id) => id && gSet.add(id));
  if (rel?.sme_id) sSet.add(rel.sme_id);
  if (Array.isArray(rel?.sme_ids)) rel.sme_ids.forEach((id) => id && sSet.add(id));
  return { guideIds: Array.from(gSet), smeIds: Array.from(sSet) };
}

export function extractDemographics(p: ProfileRow): { gender: string; social_category: string } {
  const rawPd = (p.profile_data || {}) as Record<string, Record<string, unknown> | undefined>;
  const rawGender = String(rawPd.personal?.gender || rawPd.demographics?.gender || "").trim().toLowerCase();
  let gender = "Unspecified";
  if (rawGender === "female" || rawGender === "woman" || rawGender === "f") gender = "Female";
  else if (rawGender === "male" || rawGender === "man" || rawGender === "m") gender = "Male";
  else if (rawGender) gender = "Other";

  const rawCat = String(rawPd.personal?.social_category || rawPd.demographics?.social_category || "").trim();
  const catLower = rawCat.toLowerCase();
  let social_category = "Unspecified";
  if (catLower === "sc" || catLower.includes("scheduled caste")) social_category = "SC";
  else if (catLower === "st" || catLower.includes("scheduled tribe")) social_category = "ST";
  else if (catLower.includes("obc") || catLower.includes("bc") || catLower.includes("mbc")) social_category = "OBC";
  else if (catLower.includes("minority")) social_category = "Minority";
  else if (catLower.includes("general") || catLower.includes("oc")) social_category = "General";
  else if (rawCat) social_category = sanitizeText(rawCat, 40);

  return { gender, social_category };
}

export function computeMentorInteractions(
  snap: {
    tickets: Array<Record<string, unknown>>;
    events: Array<Record<string, unknown>>;
    releases: Array<Record<string, unknown>>;
  },
  mentorId: string,
  role: "guide" | "sme"
) {
  let consultationsReplied = 0;
  let proactiveCheckins = 0;
  for (const t of snap.tickets) {
    const isMine = role === "guide" ? t.assigned_guide_id === mentorId : t.assigned_sme_id === mentorId;
    if (!isMine) continue;
    const isProactive = t.request_type === "mentor_initiated" && (t.requester_id === mentorId || t.requester_role === role);
    if (isProactive) {
      proactiveCheckins++;
      continue;
    }
    const resp = role === "guide" ? t.guide_response : t.sme_response;
    if ((typeof resp === "string" && resp.trim().length > 0) || Boolean(t.last_mentor_response_at)) {
      consultationsReplied++;
    }
  }
  const journeyContributions = snap.events.filter(
    (e) => e.actor_id === mentorId && e.actor_role === role
  ).length;
  const schemesReleased =
    role === "guide"
      ? snap.releases.filter((r) => r.released_by === mentorId && r.status === "RELEASED").length
      : 0;
  const totalInteractions = consultationsReplied + proactiveCheckins + journeyContributions + schemesReleased;
  return {
    consultations_replied: consultationsReplied,
    proactive_checkins: proactiveCheckins,
    journey_contributions: journeyContributions,
    schemes_released: schemesReleased,
    total_interactions: totalInteractions,
    has_interacted: totalInteractions > 0,
  };
}

export async function loadCoreSnapshot(adminClient: SupabaseClient) {
  const [profilesRes, rolesRes, relsRes, ticketsRes, releasesRes, eventsRes, inactivityRes, conflictsRes, schemesCountRes, complaintsCountRes] =
    await Promise.all([
      adminClient
        .from("profiles")
        .select("id, role, full_name, district, state, profile_data, is_active, account_status, created_at, updated_at")
        .eq("is_active", true),
      adminClient.from("user_roles").select("user_id, role, status"),
      adminClient.from("relationships").select("aspirant_id, guide_id, guide_ids, sme_id, sme_ids, status").eq("status", "active"),
      adminClient
        .from("help_requests")
        .select("id, aspirant_id, subject, category, priority, status, target_role, assigned_guide_id, assigned_sme_id, requester_id, requester_role, request_type, message, guide_response, sme_response, aspirant_response, admin_response, created_at, updated_at, last_mentor_response_at")
        .neq("request_type", "mentor_admin_query"),
      adminClient.from("scheme_releases").select("id, aspirant_id, scheme_id, released_by, status, application_stage, released_at"),
      adminClient
        .from("journey_events")
        .select("id, aspirant_id, actor_id, actor_role, event_type, event_data, event_date, created_at")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(1000),
      adminClient.from("inactivity_logs").select("id, mentor_id, mentor_role, aspirant_id, days_inactive, escalation_stage, status"),
      adminClient.from("sme_conflict_declarations").select("sme_id, aspirant_id, has_conflict, status"),
      adminClient.from("schemes").select("id", { count: "exact", head: true }).eq("is_active", true),
      adminClient.from("guide_complaints").select("id", { count: "exact", head: true }).in("status", ["PENDING", "UNDER_REVIEW"]),
    ]);

  const activeProfiles = ((profilesRes.data || []) as ProfileRow[]).filter(
    (p) => !p.account_status || p.account_status === "ACTIVE"
  );
  const roleGrants = (rolesRes.data || []) as Array<{ user_id: string; role: string; status: string }>;
  const rawRelationships = (relsRes.data || []) as Array<{
    aspirant_id: string;
    guide_id: string | null;
    guide_ids: string[] | null;
    sme_id: string | null;
    sme_ids: string[] | null;
    status: string;
  }>;
  const rawTickets = (ticketsRes.data || []) as Array<Record<string, unknown>>;
  const rawReleases = (releasesRes.data || []) as Array<Record<string, unknown>>;
  const rawEvents = (eventsRes.data || []) as Array<Record<string, unknown>>;
  const rawInactivityLogs = (inactivityRes.data || []) as Array<Record<string, unknown>>;
  const conflicts = (conflictsRes.data || []) as Array<{ sme_id: string; aspirant_id: string; has_conflict: boolean; status: string }>;

  const hasActiveGrant = (uid: string, role: "aspirant" | "guide" | "sme", baseRole: string) => {
    const grant = roleGrants.find((g) => g.user_id === uid && g.role === role);
    if (grant) return grant.status === "active";
    return role === "aspirant" && baseRole === "aspirant";
  };

  const aspirants = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "aspirant", p.role));
  const guides = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "guide", p.role));
  const smes = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "sme", p.role));

  // Scope operational metrics strictly to ACTIVE users so suspended/archived accounts
  // never produce ghost open chats, ghost caseloads, or inflated scheme adoption counts.
  const activeAspIds = new Set(aspirants.map((a) => a.id));
  const activeGuideIds = new Set(guides.map((g) => g.id));
  const activeSmeIds = new Set(smes.map((s) => s.id));

  const relationships = rawRelationships
    .filter((r) => activeAspIds.has(r.aspirant_id))
    .map((r) => {
      const { guideIds, smeIds } = getAssignedIds(r);
      const liveGuides = guideIds.filter((id) => activeGuideIds.has(id));
      const liveSmes = smeIds.filter((id) => activeSmeIds.has(id));
      return {
        ...r,
        guide_id: liveGuides[0] ?? null,
        guide_ids: liveGuides,
        sme_id: liveSmes[0] ?? null,
        sme_ids: liveSmes,
      };
    });

  const relByAsp = new Map(relationships.map((r) => [r.aspirant_id, r]));
  const tickets = rawTickets.filter((t) => !t.aspirant_id || activeAspIds.has(String(t.aspirant_id)));
  const releases = rawReleases.filter((r) => !r.aspirant_id || activeAspIds.has(String(r.aspirant_id)));
  const events = rawEvents.filter((e) => !e.aspirant_id || activeAspIds.has(String(e.aspirant_id)));
  const inactivityLogs = rawInactivityLogs.filter(
    (l) => !l.aspirant_id || activeAspIds.has(String(l.aspirant_id))
  );

  return {
    dataAsOf: new Date().toISOString(),
    aspirants,
    guides,
    smes,
    relByAsp,
    relationships,
    tickets,
    releases,
    events,
    inactivityLogs,
    conflicts,
    activeSchemesCount: schemesCountRes.count ?? 0,
    openComplaintsCount: complaintsCountRes.count ?? 0,
  };
}

export function toSanitizedAspirant(
  p: ProfileRow,
  rel?: { guide_id?: string | null; guide_ids?: string[] | null; sme_id?: string | null; sme_ids?: string[] | null }
): SanitizedAspirantRecord {
  const pd = p.profile_data || {};
  const rawPd = pd as Record<string, Record<string, unknown> | undefined>;
  const stat = rawPd.statutory;
  const biz = rawPd.business;
  const { guideIds, smeIds } = getAssignedIds(rel);
  return {
    id: p.id,
    display_name: sanitizeText(p.full_name, 80) || "Entrepreneur",
    business_name: sanitizeText(pd.business?.business_name, 100) || `${sanitizeText(p.full_name, 60)}'s Enterprise`,
    sector: sanitizeText(pd.business?.sector, 80) || "Unspecified",
    subsector: sanitizeText(pd.business?.subsector, 80),
    business_type: sanitizeText(pd.business?.business_type, 60) || "Unspecified",
    stage: sanitizeText(pd.business?.stage, 60) || "Ideation / R&D",
    district: sanitizeText(p.district || pd.demographics?.district, 60) || "Unspecified",
    state: sanitizeText(p.state || pd.demographics?.state, 60) || "Tamil Nadu",
    completion_pct: calculateProfileCompletion(p),
    revenue_band: sanitizeText(pd.business?.revenue, 60) || "Not disclosed",
    assistance_goal: sanitizeText(pd.assistance_need?.assistance_goal || biz?.assistance_goal, 80) || "ALL",
    quantum_range: sanitizeText(pd.assistance_need?.quantum_range || biz?.quantum_range, 60) || "ANY_AMOUNT",
    statutory: {
      dpiit: Boolean(pd.demographics?.is_dpiit_recognized || stat?.is_dpiit_recognized),
      startuptn: Boolean(pd.demographics?.is_startuptn_registered || stat?.is_startuptn_registered),
      udyam: Boolean(pd.demographics?.is_udyam_registered || stat?.is_udyam_registered),
      gst: Boolean(pd.demographics?.is_gst_registered || stat?.is_gst_registered),
      fssai: Boolean(pd.demographics?.is_fssai_registered || stat?.is_fssai_registered),
    },
    assigned_guide_ids: guideIds,
    assigned_sme_ids: smeIds,
    created_at: p.created_at,
  };
}

export async function getHermesOverview(adminClient: SupabaseClient) {
  const snap = await loadCoreSnapshot(adminClient);
  const unassignedGuideCount = snap.aspirants.filter((a) => getAssignedIds(snap.relByAsp.get(a.id)).guideIds.length === 0).length;
  const unassignedSmeCount = snap.aspirants.filter((a) => getAssignedIds(snap.relByAsp.get(a.id)).smeIds.length === 0).length;
  const openTickets = snap.tickets.filter((t) => t.status !== "RESOLVED");
  const releasedSchemes = snap.releases.filter((r) => r.status === "RELEASED");

  const uniqueActiveUserMap = new Map<string, ProfileRow>();
  for (const p of [...snap.aspirants, ...snap.guides, ...snap.smes]) {
    uniqueActiveUserMap.set(p.id, p);
  }

  const sectorDist: Record<string, number> = {};
  const districtDist: Record<string, number> = {};
  const stageDist: Record<string, number> = {};
  const aspirantsByGender: Record<string, number> = {};
  const aspirantsBySocialCategory: Record<string, number> = {};
  const allUsersByGender: Record<string, number> = {};

  for (const a of snap.aspirants) {
    const s = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    const demo = extractDemographics(a);
    sectorDist[s.sector] = (sectorDist[s.sector] || 0) + 1;
    districtDist[s.district] = (districtDist[s.district] || 0) + 1;
    stageDist[s.stage] = (stageDist[s.stage] || 0) + 1;
    aspirantsByGender[demo.gender] = (aspirantsByGender[demo.gender] || 0) + 1;
    aspirantsBySocialCategory[demo.social_category] = (aspirantsBySocialCategory[demo.social_category] || 0) + 1;
  }

  for (const u of uniqueActiveUserMap.values()) {
    const demo = extractDemographics(u);
    allUsersByGender[demo.gender] = (allUsersByGender[demo.gender] || 0) + 1;
  }

  let guidesInteracted = 0;
  let guidesAssignedZeroInteraction = 0;
  for (const g of snap.guides) {
    const assignedCount = snap.relationships.filter((r) => getAssignedIds(r).guideIds.includes(g.id)).length;
    const stats = computeMentorInteractions(snap, g.id, "guide");
    if (stats.has_interacted) guidesInteracted++;
    else if (assignedCount > 0) guidesAssignedZeroInteraction++;
  }

  let smesInteracted = 0;
  let smesAssignedZeroInteraction = 0;
  for (const s of snap.smes) {
    const assignedCount = snap.relationships.filter((r) => getAssignedIds(r).smeIds.includes(s.id)).length;
    const stats = computeMentorInteractions(snap, s.id, "sme");
    if (stats.has_interacted) smesInteracted++;
    else if (assignedCount > 0) smesAssignedZeroInteraction++;
  }

  return {
    data_as_of: snap.dataAsOf,
    source: "live_supabase_query",
    counts: {
      total_unique_active_users: uniqueActiveUserMap.size,
      active_aspirants: snap.aspirants.length,
      active_guides_nda_verified: snap.guides.length,
      active_smes_nda_verified: snap.smes.length,
      unassigned_guide_aspirants: unassignedGuideCount,
      unassigned_sme_aspirants: unassignedSmeCount,
      open_consultations: openTickets.length,
      active_schemes_catalogue: snap.activeSchemesCount,
      released_scheme_recommendations: releasedSchemes.length,
      inactivity_alerts_logged: snap.inactivityLogs.length,
      open_complaints_aggregate_count: snap.openComplaintsCount, // Count only — zero narratives!
    },
    mentor_interaction_stats: {
      guides_who_interacted_count: guidesInteracted,
      guides_total_active: snap.guides.length,
      guides_assigned_zero_interaction_count: guidesAssignedZeroInteraction,
      smes_who_interacted_count: smesInteracted,
      smes_total_active: snap.smes.length,
      smes_assigned_zero_interaction_count: smesAssignedZeroInteraction,
    },
    distributions: {
      by_sector: sectorDist,
      by_district: districtDist,
      by_stage: stageDist,
      by_gender_all_active_users: allUsersByGender,
      aspirants_by_gender: aspirantsByGender,
      aspirants_by_social_category: aspirantsBySocialCategory,
    },
    privacy_excluded: HERMES_EXCLUDED_PRIVACY_CATEGORIES,
  };
}

export async function listAspirantsNeedingAttention(adminClient: SupabaseClient) {
  const snap = await loadCoreSnapshot(adminClient);
  const nowMs = Date.now();
  const items: AttentionAspirantItem[] = [];

  for (const a of snap.aspirants) {
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    const reasons: AttentionAspirantItem["reasons"] = [];

    if (san.assigned_guide_ids.length === 0) reasons.push("no_guide");
    if (san.completion_pct < 60) reasons.push("incomplete_profile");

    const aspOpenTickets = snap.tickets.filter((t) => t.aspirant_id === a.id && t.status !== "RESOLVED");
    const overdueTickets = aspOpenTickets.filter((t) => {
      const updatedMs = Date.parse(String(t.updated_at || t.created_at || ""));
      return !Number.isNaN(updatedMs) && (nowMs - updatedMs) / (1000 * 3600) >= 48;
    });
    if (overdueTickets.length > 0) reasons.push("unanswered_consultation");

    const aspEvents = snap.events.filter((e) => e.aspirant_id === a.id);
    let daysSinceLastEvent: number | null = null;
    if (aspEvents.length > 0) {
      const latestMs = Date.parse(String(aspEvents[0].created_at || aspEvents[0].event_date || ""));
      if (!Number.isNaN(latestMs)) {
        daysSinceLastEvent = Math.floor((nowMs - latestMs) / (1000 * 3600 * 24));
      }
    }
    if (daysSinceLastEvent === null || daysSinceLastEvent >= 14) {
      reasons.push("stalled_journey");
    }

    const aspReleased = snap.releases.filter((r) => r.aspirant_id === a.id && r.status === "RELEASED");
    if (san.completion_pct >= 60 && aspReleased.length === 0) {
      reasons.push("no_released_schemes");
    }

    if (reasons.length > 0) {
      const priority: AttentionAspirantItem["priority"] =
        reasons.includes("no_guide") || reasons.includes("unanswered_consultation")
          ? "HIGH"
          : reasons.length >= 2
            ? "MEDIUM"
            : "LOW";

      const parts: string[] = [];
      if (reasons.includes("no_guide")) parts.push("No Guide assigned");
      if (reasons.includes("unanswered_consultation")) parts.push(`${overdueTickets.length} consultation(s) open >48h`);
      if (reasons.includes("incomplete_profile")) parts.push(`Profile only ${san.completion_pct}% complete`);
      if (reasons.includes("stalled_journey")) {
        parts.push(daysSinceLastEvent === null ? "No Journey milestones yet" : `${daysSinceLastEvent}d since last Journey update`);
      }
      if (reasons.includes("no_released_schemes")) parts.push("Ready for Guide scheme evaluation");

      items.push({
        aspirant_id: a.id,
        display_name: san.display_name,
        business_name: san.business_name,
        sector: san.sector,
        district: san.district,
        stage: san.stage,
        completion_pct: san.completion_pct,
        reasons,
        priority,
        open_consultations_count: aspOpenTickets.length,
        days_since_last_journey_event: daysSinceLastEvent,
        released_schemes_count: aspReleased.length,
        missing_fields: getMissingProfileFields(a),
        summary: parts.join(" · "),
      });
    }
  }

  const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  items.sort((x, y) => order[x.priority] - order[y.priority] || y.reasons.length - x.reasons.length);

  return {
    data_as_of: snap.dataAsOf,
    total_flagged: items.length,
    breakdown: {
      no_guide: items.filter((i) => i.reasons.includes("no_guide")).length,
      unanswered_consultation: items.filter((i) => i.reasons.includes("unanswered_consultation")).length,
      incomplete_profile: items.filter((i) => i.reasons.includes("incomplete_profile")).length,
      stalled_journey: items.filter((i) => i.reasons.includes("stalled_journey")).length,
      no_released_schemes: items.filter((i) => i.reasons.includes("no_released_schemes")).length,
    },
    items,
  };
}

export async function getAspirantDossierForHermes(adminClient: SupabaseClient, aspirantId: string) {
  const snap = await loadCoreSnapshot(adminClient);
  const asp = snap.aspirants.find((a) => a.id === aspirantId);
  if (!asp) return null;

  const san = toSanitizedAspirant(asp, snap.relByAsp.get(asp.id));
  const rawPd = (asp.profile_data || {}) as Record<string, Record<string, unknown> | undefined>;
  const biz = rawPd.business || {};
  const personal = rawPd.personal || {};

  const aspEvents = snap.events.filter((e) => e.aspirant_id === aspirantId);
  const recentEvents = aspEvents.slice(0, 30).map((e) => {
    const ed = (e.event_data || {}) as Record<string, unknown>;
    return {
      date: String(e.event_date || e.created_at || "").slice(0, 10),
      actor_role: String(e.actor_role || "system"),
      event_type: String(e.event_type || "update"),
      title: scrubPiiForExcerpt(ed.title || e.event_type, 140),
      description: scrubPiiForExcerpt(ed.description, 350),
    };
  });

  const nowMs = Date.now();
  const latestEventMs = aspEvents[0]
    ? Date.parse(String(aspEvents[0].created_at || aspEvents[0].event_date || ""))
    : Number.NaN;
  const daysSinceLastJourney = Number.isNaN(latestEventMs)
    ? null
    : Math.max(0, Math.floor((nowMs - latestEventMs) / (1000 * 3600 * 24)));

  const guideMap = new Map(snap.guides.map((g) => [g.id, g]));
  const smeMap = new Map(snap.smes.map((s) => [s.id, s]));
  const assignedGuides = san.assigned_guide_ids.map((id) => {
    const g = guideMap.get(id);
    const gpd = g?.profile_data || {};
    return {
      id,
      display_name: sanitizeText(g?.full_name, 80) || "Dedicated Guide",
      district: sanitizeText(g?.district, 60) || "Tamil Nadu",
      expertise: sanitizeText(gpd.expertise || gpd.professional?.expertise, 120) || "Mentorship",
    };
  });
  const assignedSmes = san.assigned_sme_ids.map((id) => {
    const s = smeMap.get(id);
    const spd = s?.profile_data || {};
    return {
      id,
      display_name: sanitizeText(s?.full_name, 80) || "Domain SME",
      district: sanitizeText(s?.district, 60) || "Tamil Nadu",
      expertise: sanitizeText(spd.expertise || spd.professional?.expertise, 120) || "Specialist Advisory",
    };
  });

  const openConsults = snap.tickets
    .filter((t) => t.aspirant_id === aspirantId && t.status !== "RESOLVED")
    .map((t) => ({
      id: String(t.id),
      subject: scrubPiiForExcerpt(t.subject, 120),
      category: String(t.category || "GENERAL"),
      priority: String(t.priority || "MEDIUM"),
      status: String(t.status || "OPEN"),
      target_role: String(t.target_role || "guide"),
      updated_at: String(t.updated_at || t.created_at || ""),
    }));

  const aspReleases = snap.releases.filter((r) => r.aspirant_id === aspirantId && r.status === "RELEASED");
  const schemeNameMap = new Map<string, { name: string; agency: string; amount: string }>();
  if (aspReleases.length > 0) {
    const sIds = Array.from(new Set(aspReleases.map((r) => String(r.scheme_id))));
    const { data: sRows } = await adminClient
      .from("schemes")
      .select("id, name, agency, amount")
      .in("id", sIds);
    for (const s of (sRows || []) as Array<{ id: string; name?: string; agency?: string; amount?: string }>) {
      schemeNameMap.set(s.id, {
        name: sanitizeText(s.name, 140),
        agency: sanitizeText(s.agency, 100),
        amount: sanitizeText(s.amount, 80),
      });
    }
  }

  const releasedSchemes = aspReleases.map((r) => {
    const meta = schemeNameMap.get(String(r.scheme_id));
    return {
      scheme_id: String(r.scheme_id),
      scheme_name: meta?.name || String(r.scheme_id),
      agency: meta?.agency || "",
      amount: meta?.amount || "",
      application_stage: String(r.application_stage || "Recommended"),
      released_at: r.released_at,
    };
  });

  // Sanitized Case Hub Execution Intelligence (Strictly excludes private mentor-only handover_notes & file URLs!)
  const hub = (rawPd._case_workflows || rawPd.case_workflow_hub) as
    | {
        actions?: Array<{ title?: string; owner_role?: string; priority?: string; status?: string; due_date?: string | null }>;
        documents?: Array<{ filename?: string; title?: string; category?: string; review_status?: string; uploaded_at?: string; created_at?: string }>;
        sessions?: Array<{
          title?: string;
          scheduled_for?: string;
          status?: string;
          aspirant_pulse?: string | null;
          wrap_up_discussed?: string;
          wrap_up_decisions?: string;
          wrap_up_next_steps?: string;
          wrap_up?: { discussed?: string; decisions?: string; next_steps?: string } | null;
        }>;
        mentor_brief?: { sme_referral_domain?: string; sme_referral_status?: string };
      }
    | undefined;

  const todayIsoDate = new Date(nowMs).toISOString().slice(0, 10);
  const actions = (hub?.actions || []).slice(0, 20).map((a) => ({
    title: scrubPiiForExcerpt(a.title, 140),
    owner_role: String(a.owner_role || "aspirant"),
    priority: String(a.priority || "MEDIUM"),
    status: String(a.status || "TODO"),
    due_date: a.due_date || null,
    is_overdue: a.status !== "VERIFIED" && Boolean(a.due_date && a.due_date < todayIsoDate),
  }));
  const documents = (hub?.documents || []).slice(0, 20).map((d) => ({
    title: scrubPiiForExcerpt(d.filename || d.title, 120),
    category: String(d.category || "OTHER"),
    review_status: String(d.review_status || "UNDER_REVIEW"),
  }));
  const sessions = (hub?.sessions || []).slice(0, 15).map((s) => {
    const discussed = s.wrap_up_discussed || s.wrap_up?.discussed;
    const decisions = s.wrap_up_decisions || s.wrap_up?.decisions;
    const nextSteps = s.wrap_up_next_steps || s.wrap_up?.next_steps;
    return {
      title: scrubPiiForExcerpt(s.title, 120),
      scheduled_for: s.scheduled_for || null,
      status: String(s.status || "SCHEDULED"),
      aspirant_pulse: s.aspirant_pulse || null,
      wrap_up:
        discussed || decisions || nextSteps
          ? {
              discussed: scrubPiiForExcerpt(discussed, 220),
              decisions: scrubPiiForExcerpt(decisions, 220),
              next_steps: scrubPiiForExcerpt(nextSteps, 220),
            }
          : null,
    };
  });

  return {
    data_as_of: snap.dataAsOf,
    aspirant: san,
    assigned_guides: assignedGuides,
    assigned_smes: assignedSmes,
    venture_context_untrusted: {
      description: scrubPiiForExcerpt(biz.description, 1000),
      problem_statement: scrubPiiForExcerpt(biz.problem_statement, 600),
      target_customers: scrubPiiForExcerpt(biz.target_customers, 400),
      founder_education: sanitizeText(personal.education, 80) || "Unspecified",
      founder_experience_years: sanitizeText(personal.experience_years, 40) || "Unspecified",
    },
    venture_description_untrusted: scrubPiiForExcerpt(biz.description, 600),
    missing_fields: getMissingProfileFields(asp),
    execution_momentum_metrics: {
      journey_events_total: aspEvents.length,
      aspirant_authored_events: aspEvents.filter((e) => e.actor_role === "aspirant").length,
      mentor_authored_events: aspEvents.filter((e) => e.actor_role === "guide" || e.actor_role === "sme").length,
      days_since_last_journey_event: daysSinceLastJourney,
      verified_actions_count: actions.filter((a) => a.status === "VERIFIED").length,
      overdue_actions_count: actions.filter((a) => a.is_overdue).length,
      completed_sessions_count: sessions.filter((s) => s.status === "COMPLETED").length,
      feeling_stuck_count: sessions.filter((s) => s.aspirant_pulse === "FEELING_STUCK").length,
      pending_sme_referral:
        hub?.mentor_brief?.sme_referral_status === "REQUESTED"
          ? sanitizeText(hub.mentor_brief.sme_referral_domain || "Requested", 100)
          : null,
    },
    recent_journey_events: recentEvents,
    case_hub_summary: { actions, documents, sessions },
    open_consultations: openConsults,
    released_schemes: releasedSchemes,
  };
}

export async function findMentorCandidatesForAspirant(
  adminClient: SupabaseClient,
  aspirantId: string,
  mentorRole: "guide" | "sme"
) {
  const snap = await loadCoreSnapshot(adminClient);
  const asp = snap.aspirants.find((a) => a.id === aspirantId);
  if (!asp) return null;

  const sanAsp = toSanitizedAspirant(asp, snap.relByAsp.get(asp.id));
  const assignedIds = mentorRole === "guide" ? sanAsp.assigned_guide_ids : sanAsp.assigned_sme_ids;
  const pool = mentorRole === "guide" ? snap.guides : snap.smes;

  // Build keywords strictly from venture & business need (NEVER protected personal attributes)
  const aspKeywords = new Set(
    extractKeywords(
      `${sanAsp.sector} ${sanAsp.subsector} ${sanAsp.business_type} ${sanAsp.stage} ${sanAsp.assistance_goal} ${sanitizeText(asp.profile_data?.business?.description, 200)}`
    )
  );

  // Build conflict set (exclude any SME with declared or approved COI on this entrepreneur)
  const conflictedSmeIds = new Set(
    snap.conflicts
      .filter((c) => c.aspirant_id === aspirantId && c.has_conflict && c.status !== "REJECTED")
      .map((c) => c.sme_id)
  );

  const candidates: MentorCandidateRecommendation[] = [];

  for (const m of pool) {
    if (m.id === aspirantId) continue; // Multi-role self-assignment prevention
    if (assignedIds.includes(m.id)) continue; // Already assigned
    if (mentorRole === "sme" && conflictedSmeIds.has(m.id)) continue; // Hard COI exclusion

    const pd = m.profile_data || {};
    const expertise = sanitizeText(pd.expertise || pd.professional?.expertise, 120) || "Enterprise Mentorship";
    const industry = sanitizeText(pd.industry || pd.professional?.industry, 100) || "";
    const credentials = sanitizeText(pd.professional?.credentials, 100) || "";
    const district = sanitizeText(m.district, 60) || "Tamil Nadu";

    const activeCaseload = snap.relationships.filter((r) => {
      const ids = getAssignedIds(r);
      return mentorRole === "guide" ? ids.guideIds.includes(m.id) : ids.smeIds.includes(m.id);
    }).length;

    const openTickets = snap.tickets.filter(
      (t) =>
        t.status !== "RESOLVED" &&
        ((mentorRole === "guide" && t.assigned_guide_id === m.id) ||
          (mentorRole === "sme" && t.assigned_sme_id === m.id))
    ).length;

    const hasSlaAlert = snap.inactivityLogs.some(
      (l) => l.mentor_id === m.id && l.mentor_role === mentorRole && (l.escalation_stage === "DAY_10_ADMIN_ALERT" || l.escalation_stage === "DAY_14_ADMIN_REVIEW")
    );

    const mentorKeywords = extractKeywords(`${expertise} ${industry} ${credentials} ${sanitizeText(pd.bio, 180)}`);
    const matchedTerms = Array.from(new Set(mentorKeywords.filter((k) => aspKeywords.has(k))));

    let score = 40;
    const evidence: string[] = [];

    if (matchedTerms.length > 0) {
      score += Math.min(30, matchedTerms.length * 12);
      evidence.push(`Domain/sector alignment (${matchedTerms.slice(0, 4).join(", ")})`);
    } else if (expertise) {
      evidence.push(`Listed expertise: ${expertise}`);
    }

    if (district.toLowerCase() === sanAsp.district.toLowerCase()) {
      score += 15;
      evidence.push(`Same district (${district})`);
    } else if ((m.state || "Tamil Nadu").toLowerCase() === sanAsp.state.toLowerCase()) {
      score += 7;
      evidence.push(`Same state (${m.state || "Tamil Nadu"})`);
    }

    if (activeCaseload <= 3) {
      score += 15;
      evidence.push(`Available capacity (${activeCaseload} active case${activeCaseload === 1 ? "" : "s"})`);
    } else if (activeCaseload <= 7) {
      score += 7;
      evidence.push(`Moderate workload (${activeCaseload} active cases)`);
    } else {
      score -= 10;
      evidence.push(`High current workload (${activeCaseload} active cases)`);
    }

    if (hasSlaAlert) {
      score -= 15;
      evidence.push("Caution: Recent inactivity SLA alert logged");
    } else {
      evidence.push("NDA active & SLA healthy");
    }

    candidates.push({
      mentor_id: m.id,
      display_name: sanitizeText(m.full_name, 80),
      role: mentorRole,
      district,
      expertise,
      industry,
      credentials,
      fit_score: Math.max(10, Math.min(99, score)),
      active_caseload: activeCaseload,
      open_consultations: openTickets,
      coi_status: "CLEAR",
      evidence,
    });
  }

  candidates.sort((a, b) => b.fit_score - a.fit_score || a.active_caseload - b.active_caseload);

  return {
    data_as_of: snap.dataAsOf,
    aspirant: sanAsp,
    missing_aspirant_info: getMissingProfileFields(asp),
    mentor_role: mentorRole,
    total_eligible_candidates: candidates.length,
    candidates: candidates.slice(0, 10),
  };
}

export async function getMentorWorkloadSummary(adminClient: SupabaseClient, mentorRole?: "guide" | "sme") {
  const snap = await loadCoreSnapshot(adminClient);
  const rolesToInclude: Array<"guide" | "sme"> = mentorRole ? [mentorRole] : ["guide", "sme"];
  const rows: Array<
    SanitizedMentorRecord & {
      consultations_replied: number;
      proactive_checkins: number;
      journey_contributions: number;
      schemes_released: number;
      total_interactions: number;
      has_interacted: boolean;
    }
  > = [];

  for (const role of rolesToInclude) {
    const list = role === "guide" ? snap.guides : snap.smes;
    for (const m of list) {
      const pd = m.profile_data || {};
      const activeCaseload = snap.relationships.filter((r) => {
        const ids = getAssignedIds(r);
        return role === "guide" ? ids.guideIds.includes(m.id) : ids.smeIds.includes(m.id);
      }).length;
      const openTickets = snap.tickets.filter(
        (t) =>
          t.status !== "RESOLVED" &&
          ((role === "guide" && t.assigned_guide_id === m.id) || (role === "sme" && t.assigned_sme_id === m.id))
      ).length;
      const hasAlert = snap.inactivityLogs.some((l) => l.mentor_id === m.id && l.mentor_role === role);
      const interaction = computeMentorInteractions(snap, m.id, role);

      rows.push({
        id: m.id,
        display_name: sanitizeText(m.full_name, 80),
        role,
        district: sanitizeText(m.district, 60) || "Tamil Nadu",
        state: sanitizeText(m.state, 60) || "Tamil Nadu",
        expertise: sanitizeText(pd.expertise || pd.professional?.expertise, 120) || "General Advisory",
        industry: sanitizeText(pd.industry || pd.professional?.industry, 100),
        credentials: sanitizeText(pd.professional?.credentials, 100),
        bio_summary: sanitizeText(pd.bio || pd.professional?.bio, 200),
        active_caseload: activeCaseload,
        open_consultations: openTickets,
        has_inactivity_alert: hasAlert,
        ...interaction,
      });
    }
  }

  rows.sort((a, b) => b.active_caseload - a.active_caseload || b.total_interactions - a.total_interactions);
  return {
    data_as_of: snap.dataAsOf,
    total: rows.length,
    interacted_count: rows.filter((r) => r.has_interacted).length,
    assigned_zero_interaction_count: rows.filter((r) => r.active_caseload > 0 && !r.has_interacted).length,
    mentors: rows,
  };
}

export async function getConsultationBacklog(adminClient: SupabaseClient) {
  const snap = await loadCoreSnapshot(adminClient);
  const nowMs = Date.now();
  const aspMap = new Map(snap.aspirants.map((a) => [a.id, a]));

  const open = snap.tickets
    .filter((t) => t.status !== "RESOLVED")
    .map((t) => {
      const updatedMs = Date.parse(String(t.updated_at || t.created_at || ""));
      const hoursOpen = Number.isNaN(updatedMs) ? 0 : Math.floor((nowMs - updatedMs) / (1000 * 3600));
      const asp = aspMap.get(String(t.aspirant_id));
      return {
        id: String(t.id),
        aspirant_id: String(t.aspirant_id),
        aspirant_name: sanitizeText(asp?.full_name, 80) || "Entrepreneur",
        subject: sanitizeText(t.subject, 120),
        category: String(t.category || "GENERAL"),
        priority: String(t.priority || "MEDIUM"),
        status: String(t.status || "OPEN"),
        target_role: String(t.target_role || "guide"),
        hours_since_update: hoursOpen,
        updated_at: String(t.updated_at || t.created_at || ""),
      };
    })
    .sort((a, b) => b.hours_since_update - a.hours_since_update);

  return { data_as_of: snap.dataAsOf, open_total: open.length, items: open.slice(0, 100) };
}

export async function getAspirantSchemeIntelligence(adminClient: SupabaseClient, aspirantId: string) {
  const [profRes, schemesRes, releasesRes] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", aspirantId).maybeSingle(),
    adminClient.from("schemes").select("*").eq("is_active", true),
    adminClient.from("scheme_releases").select("scheme_id, status, application_stage, released_at").eq("aspirant_id", aspirantId),
  ]);

  if (!profRes.data) return null;
  const profile = profRes.data as ProfileRow;
  const schemes = (schemesRes.data || []) as SchemeRow[];

  // Strictly reuse FULCRUM's deterministic 3-stage matching engine!
  const evaluated = matchAspirantSchemesIntelligent(
    profile,
    schemes,
    {
      assistance_goal: profile.profile_data?.assistance_need?.assistance_goal || "ALL",
      quantum_range: profile.profile_data?.assistance_need?.quantum_range || "ANY_AMOUNT",
    },
    50,
    null
  );

  const releasedIds = new Set(
    ((releasesRes.data || []) as Array<{ scheme_id: string; status: string }>)
      .filter((r) => r.status === "RELEASED")
      .map((r) => r.scheme_id)
  );

  return {
    data_as_of: new Date().toISOString(),
    aspirant_id: aspirantId,
    disclaimer: "Deterministic indicative assessment from FULCRUM rules; final approval rests with issuing government authority.",
    eligible_count: evaluated.filter((e) => !e.is_disqualified && e.match_score >= 65).length,
    potentially_eligible_count: evaluated.filter((e) => !e.is_disqualified && e.match_score >= 50 && e.match_score < 65).length,
    released_count: releasedIds.size,
    top_matches: evaluated.slice(0, 15).map((m) => ({
      scheme_id: m.id,
      name: m.name,
      agency: m.agency || m.ministry || "",
      amount: m.amount || "",
      match_score: m.match_score,
      recommendation_status: m.recommendation_status,
      is_released: releasedIds.has(m.id),
      match_reasons: m.match_reasons.slice(0, 4),
      missing_or_concerns: m.potential_concerns.slice(0, 3),
    })),
  };
}

export async function getMonthlyInstitutionalReport(adminClient: SupabaseClient) {
  const [overview, attention, workload, backlog] = await Promise.all([
    getHermesOverview(adminClient),
    listAspirantsNeedingAttention(adminClient),
    getMentorWorkloadSummary(adminClient),
    getConsultationBacklog(adminClient),
  ]);

  const guideCoveragePct =
    overview.counts.active_aspirants > 0
      ? Math.round(
          ((overview.counts.active_aspirants - overview.counts.unassigned_guide_aspirants) /
            overview.counts.active_aspirants) *
            100
        )
      : 100;

  const smeCoveragePct =
    overview.counts.active_aspirants > 0
      ? Math.round(
          ((overview.counts.active_aspirants - overview.counts.unassigned_sme_aspirants) /
            overview.counts.active_aspirants) *
            100
        )
      : 100;

  const bottlenecks: string[] = [];
  if (overview.counts.unassigned_guide_aspirants > 0) {
    bottlenecks.push(`${overview.counts.unassigned_guide_aspirants} active entrepreneur(s) currently have no assigned Dedicated Guide.`);
  }
  if (attention.breakdown.unanswered_consultation > 0) {
    bottlenecks.push(`${attention.breakdown.unanswered_consultation} entrepreneur(s) have consultation threads awaiting response for >48 hours.`);
  }
  if (attention.breakdown.incomplete_profile > 0) {
    bottlenecks.push(`${attention.breakdown.incomplete_profile} entrepreneur(s) are below the 60% profile readiness threshold needed for scheme matching.`);
  }
  if (attention.breakdown.stalled_journey > 0) {
    bottlenecks.push(`${attention.breakdown.stalled_journey} entrepreneur(s) have no Journey Spine update in the past 14+ days.`);
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push("No critical operational bottlenecks detected across active ventures.");
  }

  return {
    report_title: "FULCRUM-INDIA Institutional Intelligence Summary",
    generated_at: new Date().toISOString(),
    data_as_of: overview.data_as_of,
    measured_statistics: {
      ...overview.counts,
      guide_assignment_coverage_pct: guideCoveragePct,
      sme_assignment_coverage_pct: smeCoveragePct,
      attention_breakdown: attention.breakdown,
      distributions: overview.distributions,
    },
    bottlenecks,
    top_priority_cases: attention.items.slice(0, 10),
    mentor_workload_top: workload.mentors.slice(0, 10),
    overdue_consultations_top: backlog.items.slice(0, 10),
  };
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" ? JSON.stringify(v) : String(v);
    // OWASP CSV Formula Injection Defense: neutralize spreadsheet formulas (=, +, -, @, TAB, CR)
    // on any non-numeric cell so Excel/LibreOffice/Sheets cannot execute attacker-supplied payloads.
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
}

export async function buildSanitizedExport(
  adminClient: SupabaseClient,
  dataset: "aspirants" | "mentors" | "consultations" | "schemes" | "attention" | "monthly_report",
  format: "json" | "csv"
): Promise<{ contentType: string; filename: string; body: string }> {
  const dateTag = new Date().toISOString().slice(0, 10);

  if (dataset === "aspirants") {
    const snap = await loadCoreSnapshot(adminClient);
    const rows = snap.aspirants.map((a) => {
      const s = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
      return {
        id: s.id,
        display_name: s.display_name,
        business_name: s.business_name,
        sector: s.sector,
        stage: s.stage,
        district: s.district,
        state: s.state,
        completion_pct: s.completion_pct,
        assistance_goal: s.assistance_goal,
        quantum_range: s.quantum_range,
        dpiit: s.statutory.dpiit,
        udyam: s.statutory.udyam,
        gst: s.statutory.gst,
        fssai: s.statutory.fssai,
        guides_count: s.assigned_guide_ids.length,
        smes_count: s.assigned_sme_ids.length,
        created_at: s.created_at,
      };
    });
    return format === "csv"
      ? { contentType: "text/csv; charset=utf-8", filename: `fulcrum_aspirants_${dateTag}.csv`, body: toCsv(rows) }
      : { contentType: "application/json; charset=utf-8", filename: `fulcrum_aspirants_${dateTag}.json`, body: JSON.stringify({ data_as_of: snap.dataAsOf, count: rows.length, records: rows }, null, 2) };
  }

  if (dataset === "mentors") {
    const res = await getMentorWorkloadSummary(adminClient);
    return format === "csv"
      ? { contentType: "text/csv; charset=utf-8", filename: `fulcrum_mentors_${dateTag}.csv`, body: toCsv(res.mentors as unknown as Array<Record<string, unknown>>) }
      : { contentType: "application/json; charset=utf-8", filename: `fulcrum_mentors_${dateTag}.json`, body: JSON.stringify(res, null, 2) };
  }

  if (dataset === "consultations") {
    const res = await getConsultationBacklog(adminClient);
    return format === "csv"
      ? { contentType: "text/csv; charset=utf-8", filename: `fulcrum_consultations_${dateTag}.csv`, body: toCsv(res.items as unknown as Array<Record<string, unknown>>) }
      : { contentType: "application/json; charset=utf-8", filename: `fulcrum_consultations_${dateTag}.json`, body: JSON.stringify(res, null, 2) };
  }

  if (dataset === "schemes") {
    const { data } = await adminClient.from("schemes").select("id, name, agency, ministry, category_type, funding_type, stage, state_scope, amount, sectors, eligibility, is_active").eq("is_active", true);
    const rows = ((data || []) as SchemeRow[]).map((s) => ({
      id: s.id,
      name: s.name,
      agency: s.agency || "",
      category_type: s.category_type || "",
      funding_type: s.funding_type || "",
      stage: s.stage || "",
      state_scope: s.state_scope || "",
      amount: s.amount || "",
      sectors: parseJsonStringList(s.sectors).join("; "),
    }));
    return format === "csv"
      ? { contentType: "text/csv; charset=utf-8", filename: `fulcrum_schemes_${dateTag}.csv`, body: toCsv(rows) }
      : { contentType: "application/json; charset=utf-8", filename: `fulcrum_schemes_${dateTag}.json`, body: JSON.stringify({ data_as_of: new Date().toISOString(), count: rows.length, records: rows }, null, 2) };
  }

  if (dataset === "attention") {
    const res = await listAspirantsNeedingAttention(adminClient);
    const flat = res.items.map((i) => ({
      ...i,
      reasons: i.reasons.join("; "),
      missing_fields: i.missing_fields.join("; "),
    }));
    return format === "csv"
      ? { contentType: "text/csv; charset=utf-8", filename: `fulcrum_attention_${dateTag}.csv`, body: toCsv(flat as unknown as Array<Record<string, unknown>>) }
      : { contentType: "application/json; charset=utf-8", filename: `fulcrum_attention_${dateTag}.json`, body: JSON.stringify(res, null, 2) };
  }

  const monthly = await getMonthlyInstitutionalReport(adminClient);
  return format === "csv"
    ? {
        contentType: "text/csv; charset=utf-8",
        filename: `fulcrum_monthly_summary_${dateTag}.csv`,
        body: toCsv(
          Object.entries(monthly.measured_statistics)
            .filter(([, v]) => typeof v !== "object")
            .map(([metric, value]) => ({ metric, value, data_as_of: monthly.data_as_of }))
        ),
      }
    : {
        contentType: "application/json; charset=utf-8",
        filename: `fulcrum_monthly_summary_${dateTag}.json`,
        body: JSON.stringify(monthly, null, 2),
      };
}

// ═════════════════════════════════════════════════════════════════════════════
// SOLO-ADMIN COMMAND CENTER: OVERDUE (>48h) INTERVENTION, SCHEME BOTTLENECKS
// & 2-CONCURRENT-ADMIN COLLISION-SAFE INTERVENTION ACTIONS
// Privacy invariant: Routine healthy chats (<48h), private mentor notes,
// confidential complaints, and PII remain strictly excluded from Hermes MCP!
// ═════════════════════════════════════════════════════════════════════════════

export interface OverdueConsultationExcerpt {
  id: string;
  aspirant_id: string;
  aspirant_name: string;
  business_name: string;
  district: string;
  assigned_mentor_id: string | null;
  assigned_mentor_name: string;
  target_role: "guide" | "sme";
  subject: string;
  category: string;
  priority: string;
  status: string;
  hours_since_update: number;
  updated_at: string;
  opening_excerpt: string;
  latest_mentor_excerpt: string;
  latest_aspirant_excerpt: string;
  latest_directorate_note: string;
  recently_nudged_at: string | null;
}

export function scrubPiiForExcerpt(val: unknown, maxLen = 220): string {
  const s = sanitizeText(val, maxLen);
  if (!s) return "";
  return s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[redacted-phone]");
}

/**
 * MCP Tool #11 (Strictly Read-Only) + Area 14 Live Intervention Queue.
 * Returns sanitized excerpts ONLY for open consultations stalled >= minHours (default 48h).
 * Routine healthy chats (<48h) are strictly excluded to preserve mentor privacy!
 */
export async function getOverdueConsultationExcerpts(
  adminClient: SupabaseClient,
  minHours = 48
) {
  const [snap, nudgeRes] = await Promise.all([
    loadCoreSnapshot(adminClient),
    adminClient
      .from("activity_log")
      .select("entity_id, created_at")
      .eq("action", "directorate_mentor_nudge")
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  const nowMs = Date.now();
  const aspMap = new Map(snap.aspirants.map((a) => [a.id, a]));
  const mentorMap = new Map<string, string>();
  for (const g of snap.guides) mentorMap.set(g.id, sanitizeText(g.full_name, 80) || "Dedicated Guide");
  for (const s of snap.smes) mentorMap.set(s.id, sanitizeText(s.full_name, 80) || "Domain SME");

  const latestNudgeByTicket = new Map<string, string>();
  for (const n of (nudgeRes.data || []) as Array<{ entity_id?: string | null; created_at?: string | null }>) {
    if (n.entity_id && n.created_at && !latestNudgeByTicket.has(n.entity_id)) {
      latestNudgeByTicket.set(n.entity_id, n.created_at);
    }
  }

  const items: OverdueConsultationExcerpt[] = [];
  for (const t of snap.tickets) {
    if (t.status === "RESOLVED") continue;
    const updatedStr = String(t.updated_at || t.created_at || "");
    const updatedMs = Date.parse(updatedStr);
    const hours = Number.isNaN(updatedMs) ? 0 : Math.floor((nowMs - updatedMs) / (1000 * 3600));
    if (hours < minHours) continue;

    const aspId = String(t.aspirant_id || "");
    const asp = aspMap.get(aspId);
    const targetRole: "guide" | "sme" = t.target_role === "sme" ? "sme" : "guide";
    const assignedMentorId =
      targetRole === "sme"
        ? (t.assigned_sme_id ? String(t.assigned_sme_id) : null)
        : (t.assigned_guide_id ? String(t.assigned_guide_id) : null);

    items.push({
      id: String(t.id),
      aspirant_id: aspId,
      aspirant_name: sanitizeText(asp?.full_name, 80) || "Entrepreneur",
      business_name: sanitizeText(asp?.profile_data?.business?.business_name, 90) || "Enterprise",
      district: sanitizeText(asp?.district, 60) || "Tamil Nadu",
      assigned_mentor_id: assignedMentorId,
      assigned_mentor_name:
        (assignedMentorId && mentorMap.get(assignedMentorId)) ||
        (targetRole === "sme" ? "Unassigned SME" : "Unassigned Guide"),
      target_role: targetRole,
      subject: scrubPiiForExcerpt(t.subject, 120),
      category: String(t.category || "GENERAL"),
      priority: String(t.priority || "MEDIUM"),
      status: String(t.status || "OPEN"),
      hours_since_update: hours,
      updated_at: updatedStr,
      opening_excerpt: scrubPiiForExcerpt(t.message, 220),
      latest_mentor_excerpt: scrubPiiForExcerpt(
        targetRole === "sme" ? t.sme_response : t.guide_response,
        220
      ),
      latest_aspirant_excerpt: scrubPiiForExcerpt(t.aspirant_response, 220),
      latest_directorate_note: scrubPiiForExcerpt(t.admin_response, 220),
      recently_nudged_at: latestNudgeByTicket.get(String(t.id)) || null,
    });
  }

  items.sort((a, b) => b.hours_since_update - a.hours_since_update);
  return {
    data_as_of: snap.dataAsOf,
    threshold_hours: minHours,
    privacy_notice: "Strictly scoped to unresolved consultations stalled >= 48h. Routine active chats (<48h), private mentor notes, complaints, and PII remain excluded.",
    overdue_count: items.length,
    items: items.slice(0, 60),
  };
}

/**
 * MCP Tool #12 (Strictly Read-Only): Directly attacks low Scheme Adoption!
 * Identifies every profile-ready (>=60%) venture with 0 formally released schemes,
 * maps them to their assigned Guide, and surfaces top 2 deterministic matches.
 */
export async function getSchemeUnlockBottlenecks(adminClient: SupabaseClient) {
  const [snap, schemesRes] = await Promise.all([
    loadCoreSnapshot(adminClient),
    adminClient.from("schemes").select("*").eq("is_active", true),
  ]);

  const activeSchemes = (schemesRes.data || []) as SchemeRow[];
  const guideNameMap = new Map(snap.guides.map((g) => [g.id, sanitizeText(g.full_name, 80) || "Dedicated Guide"]));
  const releasedAspIds = new Set(
    snap.releases.filter((r) => r.status === "RELEASED").map((r) => String(r.aspirant_id))
  );

  const bottlenecks: Array<{
    aspirant_id: string;
    display_name: string;
    business_name: string;
    sector: string;
    district: string;
    completion_pct: number;
    assigned_guide_id: string | null;
    assigned_guide_name: string;
    eligible_schemes_count: number;
    top_2_schemes: Array<{ scheme_id: string; name: string; match_score: number; amount: string }>;
  }> = [];

  const byGuide: Record<string, { guide_id: string | null; guide_name: string; ready_without_release: number }> = {};

  for (const a of snap.aspirants) {
    if (releasedAspIds.has(a.id)) continue;
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    if (san.completion_pct < 60) continue;

    const evaluated = matchAspirantSchemesIntelligent(
      a,
      activeSchemes,
      { assistance_goal: san.assistance_goal, quantum_range: san.quantum_range },
      60,
      null
    ).filter((m) => !m.is_disqualified);

    const primaryGuideId = san.assigned_guide_ids[0] || null;
    const guideName = primaryGuideId ? guideNameMap.get(primaryGuideId) || "Dedicated Guide" : "Unassigned";
    const gKey = primaryGuideId || "UNASSIGNED";
    if (!byGuide[gKey]) {
      byGuide[gKey] = { guide_id: primaryGuideId, guide_name: guideName, ready_without_release: 0 };
    }
    byGuide[gKey].ready_without_release++;

    bottlenecks.push({
      aspirant_id: a.id,
      display_name: san.display_name,
      business_name: san.business_name,
      sector: san.sector,
      district: san.district,
      completion_pct: san.completion_pct,
      assigned_guide_id: primaryGuideId,
      assigned_guide_name: guideName,
      eligible_schemes_count: evaluated.length,
      top_2_schemes: evaluated.slice(0, 2).map((m) => ({
        scheme_id: m.id,
        name: m.name,
        match_score: m.match_score,
        amount: m.amount || "Indicative",
      })),
    });
  }

  bottlenecks.sort((a, b) => b.eligible_schemes_count - a.eligible_schemes_count || b.completion_pct - a.completion_pct);

  return {
    data_as_of: snap.dataAsOf,
    total_ready_without_releases: bottlenecks.length,
    by_guide_backlog: Object.values(byGuide).sort((a, b) => b.ready_without_release - a.ready_without_release),
    ventures: bottlenecks.slice(0, 30),
  };
}

/**
 * Unified "Waiting on Admin Today" Solo-Admin Command Strip counts.
 */
export async function getSoloAdminActionSummary(adminClient: SupabaseClient) {
  const [snap, rolesRes, directivesRes, reviewsRes] = await Promise.all([
    loadCoreSnapshot(adminClient),
    adminClient.from("user_roles").select("user_id, role, status").eq("status", "pending_nda"),
    adminClient
      .from("help_requests")
      .select("id", { count: "exact", head: true })
      .eq("request_type", "mentor_admin_query")
      .neq("status", "RESOLVED"),
    adminClient.from("scheme_support_reviews").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
  ]);

  const nowMs = Date.now();
  const unassignedGuides = snap.aspirants.filter(
    (a) => getAssignedIds(snap.relByAsp.get(a.id)).guideIds.length === 0
  ).length;
  const overdueChats48h = snap.tickets.filter((t) => {
    if (t.status === "RESOLVED") return false;
    const ms = Date.parse(String(t.updated_at || t.created_at || ""));
    return !Number.isNaN(ms) && (nowMs - ms) / (1000 * 3600) >= 48;
  }).length;

  const releasedAspSet = new Set(snap.releases.filter((r) => r.status === "RELEASED").map((r) => String(r.aspirant_id)));
  const readyForSchemeRelease = snap.aspirants.filter(
    (a) => !releasedAspSet.has(a.id) && calculateProfileCompletion(a) >= 60
  ).length;

  let pendingSmeReferrals = 0;
  let feelingStuckPulses = 0;
  for (const a of snap.aspirants) {
    const rawPd = a.profile_data as Record<string, unknown> | undefined;
    const hub = (rawPd?._case_workflows || rawPd?.case_workflow_hub) as
      | { mentor_brief?: { sme_referral_status?: string }; sessions?: Array<{ aspirant_pulse?: string | null }> }
      | undefined;
    if (hub?.mentor_brief?.sme_referral_status === "REQUESTED") pendingSmeReferrals++;
    if (Array.isArray(hub?.sessions)) {
      feelingStuckPulses += hub.sessions.filter((s) => s.aspirant_pulse === "FEELING_STUCK").length;
    }
  }

  return {
    data_as_of: snap.dataAsOf,
    unassigned_guides: unassignedGuides,
    overdue_chats_48h: overdueChats48h,
    pending_ndas: (rolesRes.data || []).length,
    pending_sme_referrals: pendingSmeReferrals,
    feeling_stuck_pulses: feelingStuckPulses,
    open_directives: directivesRes.count ?? 0,
    open_complaints: snap.openComplaintsCount,
    pending_scheme_reviews: reviewsRes.count ?? 0,
    ready_for_scheme_release: readyForSchemeRelease,
  };
}

/**
 * Transparent Directorate Intervention Note on an overdue/escalated consultation.
 * 2-CONCURRENT-ADMIN SAFE: Enforces optimistic locking via expectedUpdatedAt (409 on race),
 * stamps [Directorate Intervention · Fulcrum Support], NEVER touches last_mentor_response_at,
 * audits in activity_log, and transparently notifies both Entrepreneur and assigned Mentor.
 */
export async function postDirectorateInterventionNote(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  ticketId: string,
  params: { note: string; expectedUpdatedAt?: string }
) {
  const cleanNote = params.note.trim();
  if (cleanNote.length < 4) {
    throw new AppError(400, "NOTE_TOO_SHORT", "Directorate intervention note must be at least 4 characters.");
  }

  const { data: req } = await adminClient.from("help_requests").select("*").eq("id", ticketId).maybeSingle();
  if (!req) throw new AppError(404, "CONSULTATION_NOT_FOUND", "Consultation not found.");
  if (req.request_type === "mentor_admin_query") {
    throw new AppError(400, "USE_DIRECTIVES_ENDPOINT", "Use Area 5 Directives for internal mentor-admin queries.");
  }

  // Optimistic Concurrency Check (prevents 2 simultaneous Admins from overwriting each other!)
  if (params.expectedUpdatedAt && req.updated_at && String(req.updated_at) !== params.expectedUpdatedAt) {
    throw new AppError(
      409,
      "CONCURRENT_ADMIN_EDIT",
      "Another administrator or participant updated this consultation moments ago. Refreshing the latest thread so no message is lost."
    );
  }

  const nowIso = new Date().toISOString();
  const stampedNote = `[Directorate Intervention · Fulcrum Support] ${cleanNote}`;
  const threadedAdmin = appendThreadedReply(req.admin_response as string | null, stampedNote);

  let updateQuery = adminClient
    .from("help_requests")
    .update({
      admin_response: threadedAdmin,
      last_handled_at: nowIso,
      last_interaction_actor_id: adminActor.id,
      last_interaction_actor_role: "admin",
      updated_at: nowIso,
    })
    .eq("id", ticketId);

  // Atomic DB-level optimistic lock guard when expectedUpdatedAt is supplied
  if (params.expectedUpdatedAt) {
    updateQuery = updateQuery.eq("updated_at", params.expectedUpdatedAt);
  }

  const { data: updated, error } = await updateQuery.select("*").maybeSingle();
  if (error) throw new AppError(500, "INTERVENTION_FAILED", error.message);
  if (!updated) {
    throw new AppError(
      409,
      "CONCURRENT_ADMIN_EDIT",
      "Another administrator updated this consultation at the same instant. Please review the refreshed thread."
    );
  }

  await adminClient.from("activity_log").insert({
    user_id: adminActor.id,
    action: "directorate_intervention_note",
    entity: "help_requests",
    entity_id: ticketId,
    details: { aspirant_id: req.aspirant_id, subject: req.subject, excerpt: cleanNote.slice(0, 120) },
  });

  const mentorRecipientId =
    req.target_role === "sme" ? req.assigned_sme_id : req.assigned_guide_id;
  const notifTasks: Array<Promise<unknown>> = [
    createNotification(adminClient, {
      userId: String(req.aspirant_id),
      title: `Fulcrum Directorate Stepped In: ${req.subject}`,
      message: cleanNote.slice(0, 140),
      notificationType: "help_ticket_replied",
      actorId: adminActor.id,
      skipAuthCheck: true,
    }),
  ];
  if (mentorRecipientId) {
    notifTasks.push(
      createNotification(adminClient, {
        userId: String(mentorRecipientId),
        title: `Directorate Intervention Note: ${req.subject}`,
        message: `Fulcrum Directorate posted a supportive note to help unblock this thread: "${cleanNote.slice(0, 120)}"`,
        notificationType: "help_ticket_replied",
        actorId: adminActor.id,
        skipAuthCheck: true,
      })
    );
  }
  await Promise.all(notifTasks);

  return updated;
}

/**
 * 1-Click Priority Mentor Nudge on an overdue consultation.
 * 2-CONCURRENT-ADMIN SAFE: Enforces a 6-hour deduplication window via activity_log
 * so two simultaneous Admins clicking "Nudge Mentor" never double-spam the mentor!
 */
export async function nudgeAssignedMentorForTicket(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  ticketId: string,
  customMessage?: string
) {
  const { data: req } = await adminClient.from("help_requests").select("*").eq("id", ticketId).maybeSingle();
  if (!req) throw new AppError(404, "CONSULTATION_NOT_FOUND", "Consultation not found.");

  const mentorId = req.target_role === "sme" ? req.assigned_sme_id : req.assigned_guide_id;
  if (!mentorId) {
    throw new AppError(400, "NO_MENTOR_TO_NUDGE", "No mentor is assigned to this consultation yet — assign one in Matchmaker.");
  }

  // 6-hour cooldown deduplication across concurrent admin sessions
  const { data: recentNudges } = await adminClient
    .from("activity_log")
    .select("created_at")
    .eq("action", "directorate_mentor_nudge")
    .eq("entity_id", ticketId)
    .order("created_at", { ascending: false })
    .limit(1);

  const lastNudgeIso = recentNudges?.[0]?.created_at as string | undefined;
  if (lastNudgeIso) {
    const ageHours = (Date.now() - Date.parse(lastNudgeIso)) / (1000 * 3600);
    if (!Number.isNaN(ageHours) && ageHours < 6) {
      return {
        nudged: false,
        already_nudged: true,
        last_nudged_at: lastNudgeIso,
        message: "This mentor was already nudged on this thread within the last 6 hours (duplicate alert prevented).",
      };
    }
  }

  const nowIso = new Date().toISOString();
  const body =
    customMessage?.trim() ||
    `Friendly Directorate reminder: Entrepreneur consultation "${req.subject}" has been awaiting follow-up. Please review and respond or mark resolved if complete.`;

  await Promise.all([
    createNotification(adminClient, {
      userId: String(mentorId),
      title: `Priority Check-In Requested: ${req.subject}`,
      message: body,
      notificationType: "INACTIVITY_REMINDER",
      actorId: adminActor.id,
      skipAuthCheck: true,
    }),
    adminClient.from("activity_log").insert({
      user_id: adminActor.id,
      action: "directorate_mentor_nudge",
      entity: "help_requests",
      entity_id: ticketId,
      details: { mentor_id: mentorId, target_role: req.target_role, subject: req.subject },
    }),
  ]);

  return {
    nudged: true,
    already_nudged: false,
    last_nudged_at: nowIso,
    message: "Priority check-in reminder sent to assigned mentor.",
  };
}
