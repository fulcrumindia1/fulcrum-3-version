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
import { calculateProfileCompletion } from "@shared/domain/profile-completion";
import { matchAspirantSchemesIntelligent } from "@shared/domain/scheme-matching";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type { ProfileRow, SchemeRow } from "@shared/types/database";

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

function sanitizeText(input: unknown, maxLen = 280): string {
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

function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !["and", "the", "for", "with", "all", "other", "general", "services"].includes(w));
}

function getAssignedIds(rel: { guide_id?: string | null; guide_ids?: string[] | null; sme_id?: string | null; sme_ids?: string[] | null } | undefined) {
  const gSet = new Set<string>();
  const sSet = new Set<string>();
  if (rel?.guide_id) gSet.add(rel.guide_id);
  if (Array.isArray(rel?.guide_ids)) rel.guide_ids.forEach((id) => id && gSet.add(id));
  if (rel?.sme_id) sSet.add(rel.sme_id);
  if (Array.isArray(rel?.sme_ids)) rel.sme_ids.forEach((id) => id && sSet.add(id));
  return { guideIds: Array.from(gSet), smeIds: Array.from(sSet) };
}

async function loadCoreSnapshot(adminClient: SupabaseClient) {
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
        .select("id, aspirant_id, subject, category, priority, status, target_role, assigned_guide_id, assigned_sme_id, request_type, created_at, updated_at, last_mentor_response_at")
        .neq("request_type", "mentor_admin_query"),
      adminClient.from("scheme_releases").select("id, aspirant_id, scheme_id, status, application_stage, released_at"),
      adminClient
        .from("journey_events")
        .select("id, aspirant_id, actor_role, event_type, event_data, event_date, created_at")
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
  const relationships = (relsRes.data || []) as Array<{
    aspirant_id: string;
    guide_id: string | null;
    guide_ids: string[] | null;
    sme_id: string | null;
    sme_ids: string[] | null;
    status: string;
  }>;
  const tickets = (ticketsRes.data || []) as Array<Record<string, unknown>>;
  const releases = (releasesRes.data || []) as Array<Record<string, unknown>>;
  const events = (eventsRes.data || []) as Array<Record<string, unknown>>;
  const inactivityLogs = (inactivityRes.data || []) as Array<Record<string, unknown>>;
  const conflicts = (conflictsRes.data || []) as Array<{ sme_id: string; aspirant_id: string; has_conflict: boolean; status: string }>;

  const relByAsp = new Map(relationships.map((r) => [r.aspirant_id, r]));

  const hasActiveGrant = (uid: string, role: "aspirant" | "guide" | "sme", baseRole: string) => {
    const grant = roleGrants.find((g) => g.user_id === uid && g.role === role);
    if (grant) return grant.status === "active";
    return role === "aspirant" && baseRole === "aspirant";
  };

  const aspirants = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "aspirant", p.role));
  const guides = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "guide", p.role));
  const smes = activeProfiles.filter((p) => p.role !== "admin" && hasActiveGrant(p.id, "sme", p.role));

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

function toSanitizedAspirant(
  p: ProfileRow,
  rel?: { guide_id?: string | null; guide_ids?: string[] | null; sme_id?: string | null; sme_ids?: string[] | null }
): SanitizedAspirantRecord {
  const pd = p.profile_data || {};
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
    assistance_goal: sanitizeText(pd.assistance_need?.assistance_goal, 80) || "ALL",
    quantum_range: sanitizeText(pd.assistance_need?.quantum_range, 60) || "ANY_AMOUNT",
    statutory: {
      dpiit: Boolean(pd.demographics?.is_dpiit_recognized),
      startuptn: Boolean(pd.demographics?.is_startuptn_registered),
      udyam: Boolean(pd.demographics?.is_udyam_registered),
      gst: Boolean(pd.demographics?.is_gst_registered),
      fssai: Boolean(pd.demographics?.is_fssai_registered),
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

  const sectorDist: Record<string, number> = {};
  const districtDist: Record<string, number> = {};
  const stageDist: Record<string, number> = {};

  for (const a of snap.aspirants) {
    const s = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    sectorDist[s.sector] = (sectorDist[s.sector] || 0) + 1;
    districtDist[s.district] = (districtDist[s.district] || 0) + 1;
    stageDist[s.stage] = (stageDist[s.stage] || 0) + 1;
  }

  return {
    data_as_of: snap.dataAsOf,
    source: "live_supabase_query",
    counts: {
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
    distributions: {
      by_sector: sectorDist,
      by_district: districtDist,
      by_stage: stageDist,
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
  const recentEvents = snap.events
    .filter((e) => e.aspirant_id === aspirantId)
    .slice(0, 10)
    .map((e) => {
      const ed = (e.event_data || {}) as Record<string, unknown>;
      return {
        date: String(e.event_date || e.created_at || "").slice(0, 10),
        actor_role: String(e.actor_role || "system"),
        event_type: String(e.event_type || "update"),
        title: sanitizeText(ed.title || e.event_type, 120),
        description: sanitizeText(ed.description, 220),
      };
    });

  const openConsults = snap.tickets
    .filter((t) => t.aspirant_id === aspirantId && t.status !== "RESOLVED")
    .map((t) => ({
      id: String(t.id),
      subject: sanitizeText(t.subject, 120),
      category: String(t.category || "GENERAL"),
      priority: String(t.priority || "MEDIUM"),
      status: String(t.status || "OPEN"),
      target_role: String(t.target_role || "guide"),
      updated_at: String(t.updated_at || t.created_at || ""),
    }));

  const releasedSchemes = snap.releases
    .filter((r) => r.aspirant_id === aspirantId && r.status === "RELEASED")
    .map((r) => ({
      scheme_id: String(r.scheme_id),
      application_stage: String(r.application_stage || "Recommended"),
      released_at: r.released_at,
    }));

  return {
    data_as_of: snap.dataAsOf,
    aspirant: san,
    venture_description_untrusted: sanitizeText(asp.profile_data?.business?.description, 400),
    missing_fields: getMissingProfileFields(asp),
    recent_journey_events: recentEvents,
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
  const rows: SanitizedMentorRecord[] = [];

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
      });
    }
  }

  rows.sort((a, b) => b.active_caseload - a.active_caseload);
  return { data_as_of: snap.dataAsOf, total: rows.length, mentors: rows };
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
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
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
