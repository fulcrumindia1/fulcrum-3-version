// =============================================================================
// FULCRUM-INDIA 3.0 — Hermes Universal Institutional Intelligence Super-Tools
// 6 Read-Only High-LLM Intelligence Tools pulling deeply from BOTH `profiles`
// (business descriptions, problem statements, target customers, capital ranges,
// statutory flags, Case Hub tasks/sessions, mentor expertise) AND `journey_events`:
//   #14 search_fulcrum_people           — Find any Entrepreneur/Guide/SME by name/topic
//   #15 query_ventures_cohort           — Slice & aggregate by city/sector/stage/capital
//   #16 get_distress_and_suffering_index — 7-signal 0-100 suffering & rescue radar
//   #17 search_schemes_catalogue        — Search all 179+ schemes incl. red flags/nuances
//   #18 match_market_opportunity        — External demand <-> internal supply/SME matcher
//   #19 find_ecosystem_synergies        — High-LLM Peer, B2B & Guide support matchmaking
// PRIVACY INVARIANT: ZERO emails, phone numbers, photos, private mentor notes,
// confidential complaint narratives, or routine <48h consultation bodies!
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type { ProfileRow, SchemeRow } from "@shared/types/database";
import {
  computeMentorInteractions,
  extractDemographics,
  extractKeywords,
  getAssignedIds,
  loadCoreSnapshot,
  sanitizeText,
  scrubPiiForExcerpt,
  toSanitizedAspirant,
} from "./hermes.service";

function buildJourneyCorpusForAspirant(
  events: Array<Record<string, unknown>>,
  aspirantId: string,
  maxItems = 25
): { count: number; titles: string[]; fullText: string; latestDate: string | null } {
  const mine = events.filter((e) => e.aspirant_id === aspirantId);
  const sliced = mine.slice(0, maxItems);
  const titles: string[] = [];
  const textParts: string[] = [];
  for (const e of sliced) {
    const ed = (e.event_data || {}) as Record<string, unknown>;
    const t = scrubPiiForExcerpt(ed.title || e.event_type, 100);
    const d = scrubPiiForExcerpt(ed.description, 200);
    if (t) titles.push(t);
    textParts.push(`${t} ${d}`);
  }
  const latestDate = mine[0] ? String(mine[0].event_date || mine[0].created_at || "").slice(0, 10) : null;
  return {
    count: mine.length,
    titles: titles.slice(0, 8),
    fullText: textParts.join(" "),
    latestDate,
  };
}

function extractAspirantProfileText(p: ProfileRow): {
  description: string;
  problem: string;
  customers: string;
  combined: string;
} {
  const rawPd = (p.profile_data || {}) as Record<string, Record<string, unknown> | undefined>;
  const biz = rawPd.business || {};
  const description = scrubPiiForExcerpt(biz.description, 450);
  const problem = scrubPiiForExcerpt(biz.problem_statement, 350);
  const customers = scrubPiiForExcerpt(biz.target_customers, 250);
  const combined = [
    sanitizeText(p.full_name, 80),
    sanitizeText(biz.business_name, 100),
    sanitizeText(biz.sector, 80),
    sanitizeText(biz.subsector, 80),
    sanitizeText(biz.business_type, 60),
    sanitizeText(biz.stage, 60),
    sanitizeText(p.district, 60),
    description,
    problem,
    customers,
  ].join(" ");
  return { description, problem, customers, combined };
}

function extractMentorSummary(
  p: ProfileRow,
  role: "guide" | "sme",
  relationships: Array<{ guide_id?: string | null; guide_ids?: string[] | null; sme_id?: string | null; sme_ids?: string[] | null }>
) {
  const pd = p.profile_data || {};
  const expertise = sanitizeText(pd.expertise || pd.professional?.expertise, 160) || "Enterprise Mentorship";
  const industry = sanitizeText(pd.industry || pd.professional?.industry, 120) || "";
  const credentials = sanitizeText(pd.professional?.credentials, 120) || "";
  const bio = scrubPiiForExcerpt(pd.bio, 300);
  const caseload = relationships.filter((r) => {
    const ids = getAssignedIds(r);
    return role === "guide" ? ids.guideIds.includes(p.id) : ids.smeIds.includes(p.id);
  }).length;
  return {
    id: p.id,
    display_name: sanitizeText(p.full_name, 80) || "Mentor",
    role,
    district: sanitizeText(p.district, 60) || "Tamil Nadu",
    state: sanitizeText(p.state, 60) || "Tamil Nadu",
    expertise,
    industry,
    credentials,
    bio,
    active_caseload: caseload,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #14: search_fulcrum_people
// Universal lookup across Entrepreneurs, Guides, and SMEs by name, business,
// district, sector, expertise, or Journey content!
// ═════════════════════════════════════════════════════════════════════════════
export async function searchFulcrumPeople(
  adminClient: SupabaseClient,
  params: {
    query?: string;
    role?: "aspirant" | "guide" | "sme" | "all";
    district?: string;
    sector?: string;
    limit?: number;
  } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const q = (params.query || "").trim().toLowerCase();
  const qTerms = q ? q.split(/\s+/).filter((t) => t.length >= 2) : [];
  const distFilter = (params.district || "").trim().toLowerCase();
  const sectorFilter = (params.sector || "").trim().toLowerCase();
  const roleFilter = params.role || "all";
  const maxResults = Math.max(1, Math.min(40, Number(params.limit || 20)));

  const results: Array<{
    id: string;
    role: "aspirant" | "guide" | "sme";
    display_name: string;
    district: string;
    state: string;
    headline: string;
    sector_or_industry: string;
    stage_or_caseload: string;
    completion_pct?: number;
    quantum_range?: string;
    matched_in: string[];
    relevance_score: number;
    snippet: string;
  }> = [];

  if (roleFilter === "all" || roleFilter === "aspirant") {
    for (const a of snap.aspirants) {
      const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
      if (distFilter && !san.district.toLowerCase().includes(distFilter)) continue;
      if (sectorFilter && !`${san.sector} ${san.subsector}`.toLowerCase().includes(sectorFilter)) continue;

      const profText = extractAspirantProfileText(a);
      const journey = buildJourneyCorpusForAspirant(snap.events, a.id, 20);
      const nameHit = q && (`${san.display_name} ${san.business_name}`).toLowerCase().includes(q);
      const profLower = profText.combined.toLowerCase();
      const journeyLower = journey.fullText.toLowerCase();

      let score = q ? 0 : 50;
      const matchedIn: string[] = [];
      if (nameHit) {
        score += 60;
        matchedIn.push("name_or_business");
      }
      if (qTerms.length > 0) {
        const profHits = qTerms.filter((t) => profLower.includes(t)).length;
        const jHits = qTerms.filter((t) => journeyLower.includes(t)).length;
        if (profHits > 0) {
          score += profHits * 18;
          matchedIn.push("profile");
        }
        if (jHits > 0) {
          score += jHits * 12;
          matchedIn.push("journey");
        }
      }
      if (q && score === 0) continue;

      results.push({
        id: a.id,
        role: "aspirant",
        display_name: san.display_name,
        district: san.district,
        state: san.state,
        headline: san.business_name,
        sector_or_industry: san.sector,
        stage_or_caseload: `${san.stage} (${journey.count} journey events)`,
        completion_pct: san.completion_pct,
        quantum_range: san.quantum_range,
        matched_in: matchedIn,
        relevance_score: score,
        snippet: profText.description || profText.problem || journey.titles[0] || "Active entrepreneur venture",
      });
    }
  }

  for (const [pool, mRole] of [[snap.guides, "guide"], [snap.smes, "sme"]] as const) {
    if (roleFilter !== "all" && roleFilter !== mRole) continue;
    for (const m of pool) {
      const info = extractMentorSummary(m, mRole, snap.relationships);
      if (distFilter && !info.district.toLowerCase().includes(distFilter)) continue;
      if (sectorFilter && !`${info.expertise} ${info.industry} ${info.bio}`.toLowerCase().includes(sectorFilter)) continue;

      const fullLower = `${info.display_name} ${info.district} ${info.expertise} ${info.industry} ${info.credentials} ${info.bio}`.toLowerCase();
      let score = q ? 0 : 45;
      const matchedIn: string[] = [];
      if (q && info.display_name.toLowerCase().includes(q)) {
        score += 60;
        matchedIn.push("name");
      }
      if (qTerms.length > 0) {
        const hits = qTerms.filter((t) => fullLower.includes(t)).length;
        if (hits > 0) {
          score += hits * 18;
          matchedIn.push("expertise_profile");
        }
      }
      if (q && score === 0) continue;

      results.push({
        id: m.id,
        role: mRole,
        display_name: info.display_name,
        district: info.district,
        state: info.state,
        headline: info.expertise,
        sector_or_industry: info.industry || info.expertise,
        stage_or_caseload: `${info.active_caseload} active cases`,
        matched_in: matchedIn,
        relevance_score: score,
        snippet: info.bio || info.credentials || `${mRole.toUpperCase()} in ${info.district}`,
      });
    }
  }

  results.sort((a, b) => b.relevance_score - a.relevance_score || a.display_name.localeCompare(b.display_name));

  return {
    data_as_of: snap.dataAsOf,
    query: params.query || "",
    total_matches: results.length,
    matches: results.slice(0, maxResults),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #15: query_ventures_cohort
// Universal cohort filter & statistical aggregator (districts, sectors, capital
// ranges `quantum_range`, stages, statutory flags, keyword across Profile+Journey)
// ═════════════════════════════════════════════════════════════════════════════
export async function queryVenturesCohort(
  adminClient: SupabaseClient,
  filters: {
    district?: string;
    state?: string;
    sector?: string;
    stage?: string;
    business_type?: string;
    gender?: string;
    social_category?: string;
    assistance_goal?: string;
    quantum_range?: string;
    has_guide?: boolean;
    has_sme?: boolean;
    has_released_schemes?: boolean;
    udyam?: boolean;
    gst?: boolean;
    fssai?: boolean;
    dpiit?: boolean;
    startuptn?: boolean;
    min_completion_pct?: number;
    max_completion_pct?: number;
    keyword?: string;
    limit?: number;
  } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const releasedAspSet = new Set(
    snap.releases.filter((r) => r.status === "RELEASED").map((r) => String(r.aspirant_id))
  );
  const kw = (filters.keyword || "").trim().toLowerCase();
  const maxItems = Math.max(1, Math.min(50, Number(filters.limit || 25)));

  const matched: Array<{
    aspirant_id: string;
    display_name: string;
    business_name: string;
    sector: string;
    subsector: string;
    stage: string;
    business_type: string;
    gender: string;
    social_category: string;
    district: string;
    state: string;
    completion_pct: number;
    quantum_range: string;
    revenue_band: string;
    assistance_goal: string;
    statutory: ReturnType<typeof toSanitizedAspirant>["statutory"];
    has_guide: boolean;
    has_sme: boolean;
    has_released_schemes: boolean;
    journey_events_count: number;
    latest_journey_title: string | null;
    description_excerpt: string;
    problem_excerpt: string;
  }> = [];

  for (const a of snap.aspirants) {
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    const demo = extractDemographics(a);
    const hasGuide = san.assigned_guide_ids.length > 0;
    const hasSme = san.assigned_sme_ids.length > 0;
    const hasReleased = releasedAspSet.has(a.id);

    if (filters.district && !san.district.toLowerCase().includes(filters.district.toLowerCase())) continue;
    if (filters.state && !san.state.toLowerCase().includes(filters.state.toLowerCase())) continue;
    if (filters.sector && !`${san.sector} ${san.subsector}`.toLowerCase().includes(filters.sector.toLowerCase())) continue;
    if (filters.stage && !san.stage.toLowerCase().includes(filters.stage.toLowerCase())) continue;
    if (filters.business_type && !san.business_type.toLowerCase().includes(filters.business_type.toLowerCase())) continue;
    if (filters.gender && demo.gender.toLowerCase() !== filters.gender.trim().toLowerCase()) continue;
    if (filters.social_category && !demo.social_category.toLowerCase().includes(filters.social_category.trim().toLowerCase())) continue;
    if (filters.assistance_goal && !san.assistance_goal.toLowerCase().includes(filters.assistance_goal.toLowerCase())) continue;
    if (filters.quantum_range && !san.quantum_range.toLowerCase().includes(filters.quantum_range.toLowerCase())) continue;
    if (typeof filters.has_guide === "boolean" && hasGuide !== filters.has_guide) continue;
    if (typeof filters.has_sme === "boolean" && hasSme !== filters.has_sme) continue;
    if (typeof filters.has_released_schemes === "boolean" && hasReleased !== filters.has_released_schemes) continue;
    if (typeof filters.udyam === "boolean" && san.statutory.udyam !== filters.udyam) continue;
    if (typeof filters.gst === "boolean" && san.statutory.gst !== filters.gst) continue;
    if (typeof filters.fssai === "boolean" && san.statutory.fssai !== filters.fssai) continue;
    if (typeof filters.dpiit === "boolean" && san.statutory.dpiit !== filters.dpiit) continue;
    if (typeof filters.startuptn === "boolean" && san.statutory.startuptn !== filters.startuptn) continue;
    if (typeof filters.min_completion_pct === "number" && san.completion_pct < filters.min_completion_pct) continue;
    if (typeof filters.max_completion_pct === "number" && san.completion_pct > filters.max_completion_pct) continue;

    const profText = extractAspirantProfileText(a);
    const journey = buildJourneyCorpusForAspirant(snap.events, a.id, 20);

    if (kw) {
      const hay = `${profText.combined} ${journey.fullText} ${san.quantum_range} ${san.assistance_goal}`.toLowerCase();
      if (!hay.includes(kw)) continue;
    }

    matched.push({
      aspirant_id: a.id,
      display_name: san.display_name,
      business_name: san.business_name,
      sector: san.sector,
      subsector: san.subsector,
      stage: san.stage,
      business_type: san.business_type,
      gender: demo.gender,
      social_category: demo.social_category,
      district: san.district,
      state: san.state,
      completion_pct: san.completion_pct,
      quantum_range: san.quantum_range,
      revenue_band: san.revenue_band,
      assistance_goal: san.assistance_goal,
      statutory: san.statutory,
      has_guide: hasGuide,
      has_sme: hasSme,
      has_released_schemes: hasReleased,
      journey_events_count: journey.count,
      latest_journey_title: journey.titles[0] || null,
      description_excerpt: profText.description,
      problem_excerpt: profText.problem,
    });
  }

  const byQuantum: Record<string, number> = {};
  const byStage: Record<string, number> = {};
  const bySector: Record<string, number> = {};
  const byDistrict: Record<string, number> = {};
  const byBusinessType: Record<string, number> = {};
  const byGender: Record<string, number> = {};
  const bySocialCategory: Record<string, number> = {};
  let readinessSum = 0;
  const statutoryCounts = { udyam: 0, gst: 0, fssai: 0, dpiit: 0, startuptn: 0 };

  for (const v of matched) {
    byQuantum[v.quantum_range] = (byQuantum[v.quantum_range] || 0) + 1;
    byStage[v.stage] = (byStage[v.stage] || 0) + 1;
    bySector[v.sector] = (bySector[v.sector] || 0) + 1;
    byDistrict[v.district] = (byDistrict[v.district] || 0) + 1;
    byBusinessType[v.business_type] = (byBusinessType[v.business_type] || 0) + 1;
    byGender[v.gender] = (byGender[v.gender] || 0) + 1;
    bySocialCategory[v.social_category] = (bySocialCategory[v.social_category] || 0) + 1;
    readinessSum += v.completion_pct;
    if (v.statutory.udyam) statutoryCounts.udyam++;
    if (v.statutory.gst) statutoryCounts.gst++;
    if (v.statutory.fssai) statutoryCounts.fssai++;
    if (v.statutory.dpiit) statutoryCounts.dpiit++;
    if (v.statutory.startuptn) statutoryCounts.startuptn++;
  }

  const total = matched.length;
  return {
    data_as_of: snap.dataAsOf,
    note_on_setup_costs:
      "FULCRUM stores entrepreneur-reported capital targets (quantum_range) & revenue_band rather than personal bank expenditure; combine these live figures with indicative Indian MSME sector benchmarks.",
    total_matching: total,
    aggregates: {
      avg_completion_pct: total > 0 ? Math.round(readinessSum / total) : 0,
      with_guide_count: matched.filter((v) => v.has_guide).length,
      with_sme_count: matched.filter((v) => v.has_sme).length,
      with_released_schemes_count: matched.filter((v) => v.has_released_schemes).length,
      by_quantum_range: byQuantum,
      by_stage: byStage,
      by_sector: bySector,
      by_district: byDistrict,
      by_business_type: byBusinessType,
      by_gender: byGender,
      by_social_category: bySocialCategory,
      statutory_counts: statutoryCounts,
    },
    ventures: matched.slice(0, maxItems),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #16: get_distress_and_suffering_index
// Multi-signal 0-100 Distress Score across ALL 7 real suffering indicators in
// Supabase (Feeling Stuck, >48h/>96h chats, no Guide, overdue tasks, unreviewed
// vault docs, stalled Journey >14d/>30d, ready-with-0-schemes / <40% profile).
// ═════════════════════════════════════════════════════════════════════════════
export async function getDistressAndSufferingIndex(
  adminClient: SupabaseClient,
  params: { district?: string; sector?: string; min_score?: number; limit?: number } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const nowMs = Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const releasedAspSet = new Set(
    snap.releases.filter((r) => r.status === "RELEASED").map((r) => String(r.aspirant_id))
  );
  const minScore = Math.max(0, Math.min(100, Number(params.min_score ?? 15)));
  const maxItems = Math.max(1, Math.min(50, Number(params.limit || 25)));

  const rootCauseCounts: Record<string, number> = {};
  const byDistrict: Record<string, { total: number; suffering: number; critical: number }> = {};
  const bySector: Record<string, { total: number; suffering: number; critical: number }> = {};
  const tierCounts = { CRITICAL: 0, ELEVATED: 0, WATCH: 0, HEALTHY: 0 };

  const scored: Array<{
    aspirant_id: string;
    display_name: string;
    business_name: string;
    district: string;
    sector: string;
    stage: string;
    completion_pct: number;
    distress_score: number;
    tier: "CRITICAL" | "ELEVATED" | "WATCH" | "HEALTHY";
    signals: string[];
    max_chat_wait_hours: number;
    days_since_last_journey_event: number | null;
    latest_journey_title: string | null;
  }> = [];

  for (const a of snap.aspirants) {
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    if (params.district && !san.district.toLowerCase().includes(params.district.toLowerCase())) continue;
    if (params.sector && !`${san.sector} ${san.subsector}`.toLowerCase().includes(params.sector.toLowerCase())) continue;

    let score = 0;
    const signals: string[] = [];
    const addSignal = (key: string, pts: number, label: string) => {
      score += pts;
      signals.push(label);
      rootCauseCounts[key] = (rootCauseCounts[key] || 0) + 1;
    };

    // Signal 1: Quiet "Feeling Stuck" early warning from Case Hub sessions
    const rawPd = a.profile_data as Record<string, unknown> | undefined;
    const hub = (rawPd?._case_workflows || rawPd?.case_workflow_hub) as
      | {
          actions?: Array<{ status?: string; due_date?: string | null }>;
          documents?: Array<{ review_status?: string }>;
          sessions?: Array<{ aspirant_pulse?: string | null }>;
        }
      | undefined;

    const stuckCount = (hub?.sessions || []).filter((s) => s.aspirant_pulse === "FEELING_STUCK").length;
    if (stuckCount > 0) {
      addSignal("feeling_stuck_pulse", 35, `Quiet 'Feeling Stuck' pulse (${stuckCount}x)`);
    }

    // Signal 2: Unresolved consultations stalled >= 48h / >= 96h
    const aspOpen = snap.tickets.filter((t) => t.aspirant_id === a.id && t.status !== "RESOLVED");
    let maxWaitHrs = 0;
    for (const t of aspOpen) {
      const ms = Date.parse(String(t.updated_at || t.created_at || ""));
      if (!Number.isNaN(ms)) {
        maxWaitHrs = Math.max(maxWaitHrs, Math.floor((nowMs - ms) / (1000 * 3600)));
      }
    }
    if (maxWaitHrs >= 96) {
      addSignal("chat_waiting_96h", 35, `Consultation waiting ${maxWaitHrs}h (>96h severe SLA breach)`);
    } else if (maxWaitHrs >= 48) {
      addSignal("chat_waiting_48h", 25, `Consultation waiting ${maxWaitHrs}h (>48h SLA breach)`);
    }

    // Signal 3: No Dedicated Guide assigned
    if (san.assigned_guide_ids.length === 0) {
      addSignal("no_dedicated_guide", 25, "No Dedicated Guide assigned");
    }

    // Signal 4: Stalled Journey Spine (>14d / >30d)
    const journey = buildJourneyCorpusForAspirant(snap.events, a.id, 5);
    const latestMs = journey.latestDate ? Date.parse(journey.latestDate) : Number.NaN;
    const daysSilent = Number.isNaN(latestMs) ? null : Math.max(0, Math.floor((nowMs - latestMs) / (1000 * 3600 * 24)));
    if (daysSilent !== null && daysSilent >= 30) {
      addSignal("stalled_journey_30d", 25, `Journey silent for ${daysSilent} days (>30d drop-off risk)`);
    } else if (daysSilent !== null && daysSilent >= 14) {
      addSignal("stalled_journey_14d", 15, `Journey silent for ${daysSilent} days (>14d)`);
    }

    // Signal 5: Overdue Case Hub Action Items
    const overdueTasks = (hub?.actions || []).filter(
      (act) => act.status !== "VERIFIED" && Boolean(act.due_date && act.due_date < todayIso)
    ).length;
    if (overdueTasks > 0) {
      addSignal("overdue_tasks", 15, `${overdueTasks} overdue Case Hub task(s)`);
    }

    // Signal 6: Vault Documents waiting for mentor review
    const pendingDocs = (hub?.documents || []).filter((d) => d.review_status === "UNDER_REVIEW").length;
    if (pendingDocs > 0) {
      addSignal("pending_vault_review", 10, `${pendingDocs} document(s) awaiting mentor review`);
    }

    // Signal 7: Funding or Onboarding stall
    if (san.completion_pct < 40) {
      addSignal("low_profile_readiness", 15, `Profile stuck at ${san.completion_pct}% (<40%)`);
    } else if (san.completion_pct >= 60 && !releasedAspSet.has(a.id)) {
      addSignal("ready_zero_schemes", 10, `Profile ${san.completion_pct}% ready but 0 schemes released`);
    }

    const clamped = Math.min(100, score);
    const tier: "CRITICAL" | "ELEVATED" | "WATCH" | "HEALTHY" =
      clamped >= 60 ? "CRITICAL" : clamped >= 35 ? "ELEVATED" : clamped >= 15 ? "WATCH" : "HEALTHY";
    tierCounts[tier]++;

    if (!byDistrict[san.district]) byDistrict[san.district] = { total: 0, suffering: 0, critical: 0 };
    byDistrict[san.district].total++;
    if (clamped >= 35) byDistrict[san.district].suffering++;
    if (tier === "CRITICAL") byDistrict[san.district].critical++;

    if (!bySector[san.sector]) bySector[san.sector] = { total: 0, suffering: 0, critical: 0 };
    bySector[san.sector].total++;
    if (clamped >= 35) bySector[san.sector].suffering++;
    if (tier === "CRITICAL") bySector[san.sector].critical++;

    if (clamped >= minScore) {
      scored.push({
        aspirant_id: a.id,
        display_name: san.display_name,
        business_name: san.business_name,
        district: san.district,
        sector: san.sector,
        stage: san.stage,
        completion_pct: san.completion_pct,
        distress_score: clamped,
        tier,
        signals,
        max_chat_wait_hours: maxWaitHrs,
        days_since_last_journey_event: daysSilent,
        latest_journey_title: journey.titles[0] || null,
      });
    }
  }

  scored.sort((a, b) => b.distress_score - a.distress_score || b.max_chat_wait_hours - a.max_chat_wait_hours);

  return {
    data_as_of: snap.dataAsOf,
    total_evaluated: tierCounts.CRITICAL + tierCounts.ELEVATED + tierCounts.WATCH + tierCounts.HEALTHY,
    total_suffering_critical_or_elevated: tierCounts.CRITICAL + tierCounts.ELEVATED,
    tier_counts: tierCounts,
    top_root_causes: rootCauseCounts,
    distress_by_district: byDistrict,
    distress_by_sector: bySector,
    ranked_cases: scored.slice(0, maxItems),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #17: search_schemes_catalogue
// Deep search across all 179+ active schemes including curated Red Flags &
// Panel Nuances (Hidden Agenda) for Directorate & Hermes advisory.
// ═════════════════════════════════════════════════════════════════════════════
export async function searchSchemesCatalogue(
  adminClient: SupabaseClient,
  filters: {
    query?: string;
    state_scope?: string;
    sector?: string;
    category_type?: string;
    scheme_type?: string;
    stage?: string;
    limit?: number;
  } = {}
) {
  const { data } = await adminClient
    .from("schemes")
    .select("*")
    .eq("is_active", true)
    .order("name", { ascending: true });

  const all = (data || []) as SchemeRow[];
  const q = (filters.query || "").trim().toLowerCase();
  const qTerms = q ? q.split(/\s+/).filter((t) => t.length >= 2) : [];
  const maxItems = Math.max(1, Math.min(40, Number(filters.limit || 20)));

  const scored: Array<{ score: number; scheme: Record<string, unknown> }> = [];

  for (const s of all) {
    const sectorsList = parseJsonStringList(s.sectors);
    const eligList = parseJsonStringList(s.eligibility);
    const redFlags = parseJsonStringList(s.red_flags);
    const hiddenAgenda = parseJsonStringList(s.hidden_agenda);
    const termsList = parseJsonStringList(s.terms);

    const stateStr = `${s.state_scope || ""} ${s.geography || ""}`.toLowerCase();
    if (filters.state_scope && !stateStr.includes(filters.state_scope.toLowerCase()) && !stateStr.includes("all india")) {
      continue;
    }
    if (filters.category_type && !String(s.category_type || "").toLowerCase().includes(filters.category_type.toLowerCase())) {
      continue;
    }
    if (filters.scheme_type && !String(s.scheme_type || "").toLowerCase().includes(filters.scheme_type.toLowerCase())) {
      continue;
    }
    if (filters.stage && !String(s.stage || "").toLowerCase().includes(filters.stage.toLowerCase())) {
      continue;
    }
    if (filters.sector) {
      const secTarget = filters.sector.toLowerCase();
      const hasSec = sectorsList.some(
        (x) => x.toLowerCase().includes(secTarget) || x.toLowerCase().includes("all sector")
      );
      if (!hasSec) continue;
    }

    const corpus = [
      s.name,
      s.agency,
      s.ministry,
      s.brief,
      s.description,
      s.amount,
      s.process,
      sectorsList.join(" "),
      eligList.join(" "),
      redFlags.join(" "),
      hiddenAgenda.join(" "),
    ]
      .join(" ")
      .toLowerCase();

    let score = q ? 0 : 10;
    if (q && String(s.name || "").toLowerCase().includes(q)) score += 50;
    if (qTerms.length > 0) {
      const hits = qTerms.filter((t) => corpus.includes(t)).length;
      if (hits === 0) continue;
      score += hits * 15;
    }

    scored.push({
      score,
      scheme: {
        id: s.id,
        name: s.name,
        agency: s.agency || s.ministry || "Government Authority",
        scheme_type: s.scheme_type || "",
        category_type: s.category_type || "",
        funding_type: s.funding_type || "",
        stage: s.stage || "",
        amount: s.amount || "Indicative",
        state_scope: s.state_scope || s.geography || "All India",
        brief: sanitizeText(s.brief || s.description, 260),
        sectors: sectorsList,
        eligibility: eligList.slice(0, 6),
        terms: termsList.slice(0, 5),
        red_flags: redFlags.slice(0, 6),
        panel_nuances_hidden_agenda: hiddenAgenda.slice(0, 6),
        timeline: s.timeline || "",
        application_url: s.application_url || null,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    data_as_of: new Date().toISOString(),
    total_active_catalogue: all.length,
    total_matching: scored.length,
    schemes: scored.slice(0, maxItems).map((x) => x.scheme),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #18: match_market_opportunity
// External Market Demand <-> Internal FULCRUM Suppliers, Adjacent Capable
// Ventures, Potential Internal Buyers/Need, & Domain SMEs!
// Scans BOTH `profiles` AND `journey_events` across 100% of active ventures!
// ═════════════════════════════════════════════════════════════════════════════
export async function matchMarketOpportunity(
  adminClient: SupabaseClient,
  params: {
    opportunity: string;
    keywords?: string[];
    sector_hint?: string;
    district?: string;
    limit?: number;
  }
) {
  const snap = await loadCoreSnapshot(adminClient);
  const baseTerms = extractKeywords(params.opportunity || "");
  const explicitTerms = (params.keywords || [])
    .map((k) => String(k).trim().toLowerCase())
    .filter((k) => k.length >= 2);
  const allTerms = Array.from(new Set([...explicitTerms, ...baseTerms]));
  const sectorHint = (params.sector_hint || "").trim().toLowerCase();
  const distFilter = (params.district || "").trim().toLowerCase();
  const maxPerBucket = Math.max(1, Math.min(25, Number(params.limit || 12)));

  const demandSignals = ["need", "looking for", "require", "sourcing", "raw material", "supplier", "buy", "procurement", "packaging"];

  type MarketVentureCard = {
    aspirant_id: string;
    display_name: string;
    business_name: string;
    sector: string;
    subsector: string;
    stage: string;
    district: string;
    quantum_range: string;
    statutory: ReturnType<typeof toSanitizedAspirant>["statutory"];
    missing_supply_readiness: string[];
    matched_terms: string[];
    matched_in_journey: boolean;
    score: number;
    description_excerpt: string;
    problem_excerpt: string;
    target_customers: string;
    relevant_journey_titles: string[];
  };

  const directSuppliers: MarketVentureCard[] = [];
  const adjacentCapable: MarketVentureCard[] = [];
  const internalDemand: MarketVentureCard[] = [];

  for (const a of snap.aspirants) {
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    if (distFilter && !san.district.toLowerCase().includes(distFilter)) continue;

    const profText = extractAspirantProfileText(a);
    const journey = buildJourneyCorpusForAspirant(snap.events, a.id, 25);
    const profLower = profText.combined.toLowerCase();
    const journeyLower = journey.fullText.toLowerCase();
    const fullLower = `${profLower} ${journeyLower}`;

    const matchedTerms = allTerms.filter((t) => fullLower.includes(t));
    const matchedInJourney = allTerms.some((t) => journeyLower.includes(t));
    const sectorMatch = Boolean(
      sectorHint && `${san.sector} ${san.subsector}`.toLowerCase().includes(sectorHint)
    );

    if (matchedTerms.length === 0 && !sectorMatch) continue;

    const missingReadiness: string[] = [];
    if (!san.statutory.udyam) missingReadiness.push("Udyam MSME");
    if (!san.statutory.gst) missingReadiness.push("GST");
    if (
      `${san.sector} ${params.opportunity}`.toLowerCase().match(/food|agro|cashew|millet|oil|spice|dairy|beverage/) &&
      !san.statutory.fssai
    ) {
      missingReadiness.push("FSSAI");
    }

    const stageBonus =
      san.stage.toLowerCase().includes("scale") || san.stage.toLowerCase().includes("growth")
        ? 18
        : san.stage.toLowerCase().includes("revenue") || san.stage.toLowerCase().includes("traction")
          ? 14
          : san.stage.toLowerCase().includes("mvp") || san.stage.toLowerCase().includes("prototype")
            ? 8
            : 2;

    const score = matchedTerms.length * 22 + (matchedInJourney ? 10 : 0) + (sectorMatch ? 12 : 0) + stageBonus;

    const card: MarketVentureCard = {
      aspirant_id: a.id,
      display_name: san.display_name,
      business_name: san.business_name,
      sector: san.sector,
      subsector: san.subsector,
      stage: san.stage,
      district: san.district,
      quantum_range: san.quantum_range,
      statutory: san.statutory,
      missing_supply_readiness: missingReadiness,
      matched_terms: matchedTerms,
      matched_in_journey: matchedInJourney,
      score,
      description_excerpt: profText.description,
      problem_excerpt: profText.problem,
      target_customers: profText.customers,
      relevant_journey_titles: journey.titles.slice(0, 5),
    };

    const problemAndGoalLower = `${profText.problem} ${san.assistance_goal} ${journeyLower}`.toLowerCase();
    const looksLikeBuyerOrNeed =
      matchedTerms.length > 0 &&
      demandSignals.some((sig) => problemAndGoalLower.includes(sig)) &&
      !`${san.business_name} ${profText.description}`.toLowerCase().includes(explicitTerms[0] || baseTerms[0] || "___");

    if (looksLikeBuyerOrNeed) {
      internalDemand.push(card);
    } else if (matchedTerms.length >= 2 || (explicitTerms[0] && fullLower.includes(explicitTerms[0]))) {
      directSuppliers.push(card);
    } else {
      adjacentCapable.push(card);
    }
  }

  directSuppliers.sort((a, b) => b.score - a.score);
  adjacentCapable.sort((a, b) => b.score - a.score);
  internalDemand.sort((a, b) => b.score - a.score);

  // Matching Guides & Domain SMEs who can help capture this market opportunity
  const matchingMentors: Array<ReturnType<typeof extractMentorSummary> & { matched_terms: string[]; score: number }> = [];
  for (const [pool, mRole] of [[snap.smes, "sme"], [snap.guides, "guide"]] as const) {
    for (const m of pool) {
      const info = extractMentorSummary(m, mRole, snap.relationships);
      const hay = `${info.expertise} ${info.industry} ${info.credentials} ${info.bio} ${info.district}`.toLowerCase();
      const hits = allTerms.filter((t) => hay.includes(t));
      const secHit = Boolean(sectorHint && hay.includes(sectorHint));
      if (hits.length === 0 && !secHit) continue;
      matchingMentors.push({
        ...info,
        matched_terms: hits,
        score: hits.length * 20 + (secHit ? 12 : 0) + (info.active_caseload <= 4 ? 10 : 0),
      });
    }
  }
  matchingMentors.sort((a, b) => b.score - a.score);

  return {
    data_as_of: snap.dataAsOf,
    opportunity: params.opportunity,
    searched_terms: allTerms,
    corpus_scanned: {
      active_ventures: snap.aspirants.length,
      journey_milestones_indexed: snap.events.length,
      verified_mentors: snap.guides.length + snap.smes.length,
    },
    direct_suppliers: directSuppliers.slice(0, maxPerBucket),
    adjacent_capable_ventures: adjacentCapable.slice(0, maxPerBucket),
    potential_internal_demand: internalDemand.slice(0, maxPerBucket),
    matching_mentors_and_smes: matchingMentors.slice(0, 10),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #19: find_ecosystem_synergies
// High-LLM Peer, B2B Venture-to-Venture, Proven-Peer & Guide Support Matcher!
// Pulls target's Profile + Journey roadblocks alongside Proven Peers (who
// already cleared Udyam/FSSAI/DPIIT/Revenue/Schemes), compact B2B Network
// Capability Cards for DeepSeek's semantic reasoning, and supporting Mentors!
// ═════════════════════════════════════════════════════════════════════════════
export async function findEcosystemSynergies(
  adminClient: SupabaseClient,
  params: {
    person_id?: string;
    query?: string;
    sector?: string;
    district?: string;
    limit?: number;
  } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const maxPeers = Math.max(5, Math.min(60, Number(params.limit || 40)));

  // 1. Resolve optional target person (can be an Entrepreneur, Guide, OR SME!)
  let targetAsp: ProfileRow | undefined;
  let targetMentor: { row: ProfileRow; role: "guide" | "sme" } | undefined;

  if (params.person_id) {
    targetAsp = snap.aspirants.find((a) => a.id === params.person_id);
    if (!targetAsp) {
      const g = snap.guides.find((x) => x.id === params.person_id);
      if (g) targetMentor = { row: g, role: "guide" };
      else {
        const s = snap.smes.find((x) => x.id === params.person_id);
        if (s) targetMentor = { row: s, role: "sme" };
      }
    }
  } else if (params.query?.trim()) {
    const q = params.query.trim().toLowerCase();
    targetAsp = snap.aspirants.find((a) =>
      `${a.full_name} ${a.profile_data?.business?.business_name || ""}`.toLowerCase().includes(q)
    );
    if (!targetAsp) {
      const g = snap.guides.find((x) => String(x.full_name || "").toLowerCase().includes(q));
      if (g) targetMentor = { row: g, role: "guide" };
      else {
        const s = snap.smes.find((x) => String(x.full_name || "").toLowerCase().includes(q));
        if (s) targetMentor = { row: s, role: "sme" };
      }
    }
  }

  let targetSummary: Record<string, unknown> | null = null;
  let targetIdToExclude = "";
  let targetSector = (params.sector || "").trim().toLowerCase();
  let targetDistrict = (params.district || "").trim().toLowerCase();
  let targetMissingStatutory: string[] = [];
  let targetKeywords: string[] = extractKeywords(params.query || "");

  if (targetAsp) {
    targetIdToExclude = targetAsp.id;
    const san = toSanitizedAspirant(targetAsp, snap.relByAsp.get(targetAsp.id));
    const profText = extractAspirantProfileText(targetAsp);
    const journey = buildJourneyCorpusForAspirant(snap.events, targetAsp.id, 15);
    targetSector = targetSector || san.sector.toLowerCase();
    targetDistrict = targetDistrict || san.district.toLowerCase();
    targetKeywords = Array.from(
      new Set([...targetKeywords, ...extractKeywords(`${san.sector} ${san.subsector} ${profText.combined} ${journey.fullText}`)])
    );
    if (!san.statutory.udyam) targetMissingStatutory.push("udyam");
    if (!san.statutory.gst) targetMissingStatutory.push("gst");
    if (!san.statutory.fssai) targetMissingStatutory.push("fssai");
    if (!san.statutory.dpiit) targetMissingStatutory.push("dpiit");

    targetSummary = {
      id: targetAsp.id,
      role: "aspirant",
      display_name: san.display_name,
      business_name: san.business_name,
      sector: san.sector,
      stage: san.stage,
      district: san.district,
      quantum_range: san.quantum_range,
      assistance_goal: san.assistance_goal,
      statutory: san.statutory,
      missing_statutory: targetMissingStatutory,
      description: profText.description,
      problem_statement: profText.problem,
      target_customers: profText.customers,
      recent_journey_titles: journey.titles.slice(0, 8),
    };
  } else if (targetMentor) {
    targetIdToExclude = targetMentor.row.id;
    const info = extractMentorSummary(targetMentor.row, targetMentor.role, snap.relationships);
    targetSector = targetSector || info.industry.toLowerCase();
    targetDistrict = targetDistrict || info.district.toLowerCase();
    targetKeywords = Array.from(
      new Set([...targetKeywords, ...extractKeywords(`${info.expertise} ${info.industry} ${info.bio}`)])
    );
    targetSummary = { ...info };
  }

  // Track which entrepreneurs already have approved/applied schemes (for Proven Peer Mentors)
  const appliedOrApprovedByAsp = new Map<string, number>();
  for (const r of snap.releases) {
    if (r.status === "RELEASED" && ["Applied", "Under Review", "Approved"].includes(String(r.application_stage || ""))) {
      const aid = String(r.aspirant_id);
      appliedOrApprovedByAsp.set(aid, (appliedOrApprovedByAsp.get(aid) || 0) + 1);
    }
  }

  // 2. Build Proven Peer Mentors + Compact B2B Venture Capability Digest (for High-LLM Reasoning!)
  const provenPeers: Array<{
    aspirant_id: string;
    display_name: string;
    business_name: string;
    sector: string;
    stage: string;
    district: string;
    already_achieved: string[];
    journey_proof: string[];
    score: number;
  }> = [];

  const networkVentures: Array<{
    aspirant_id: string;
    display_name: string;
    business_name: string;
    sector: string;
    subsector: string;
    stage: string;
    district: string;
    offers_summary: string;
    needs_summary: string;
    target_customers: string;
    statutory: ReturnType<typeof toSanitizedAspirant>["statutory"];
    journey_highlights: string[];
    relevance_score: number;
  }> = [];

  for (const a of snap.aspirants) {
    if (a.id === targetIdToExclude) continue;
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    const profText = extractAspirantProfileText(a);
    const journey = buildJourneyCorpusForAspirant(snap.events, a.id, 10);

    const sameSector = Boolean(targetSector && `${san.sector} ${san.subsector}`.toLowerCase().includes(targetSector));
    const sameDistrict = Boolean(targetDistrict && san.district.toLowerCase().includes(targetDistrict));
    const hayLower = `${profText.combined} ${journey.fullText}`.toLowerCase();
    const sharedKeywords = targetKeywords.filter((k) => hayLower.includes(k));

    // Check Proven Peer status (already solved statutory / revenue / scheme milestones)
    const achieved: string[] = [];
    if (targetMissingStatutory.includes("udyam") && san.statutory.udyam) achieved.push("Udyam Registered");
    if (targetMissingStatutory.includes("gst") && san.statutory.gst) achieved.push("GST Registered");
    if (targetMissingStatutory.includes("fssai") && san.statutory.fssai) achieved.push("FSSAI Licensed");
    if (targetMissingStatutory.includes("dpiit") && san.statutory.dpiit) achieved.push("DPIIT Recognized");
    if (san.stage.toLowerCase().includes("revenue") || san.stage.toLowerCase().includes("scale") || san.stage.toLowerCase().includes("growth")) {
      achieved.push(`Stage: ${san.stage}`);
    }
    const schemeProgCount = appliedOrApprovedByAsp.get(a.id) || 0;
    if (schemeProgCount > 0) achieved.push(`${schemeProgCount} Scheme Application(s) Progressed`);

    if (achieved.length > 0 && (sameSector || sameDistrict || sharedKeywords.length >= 2)) {
      provenPeers.push({
        aspirant_id: a.id,
        display_name: san.display_name,
        business_name: san.business_name,
        sector: san.sector,
        stage: san.stage,
        district: san.district,
        already_achieved: achieved,
        journey_proof: journey.titles.slice(0, 4),
        score: achieved.length * 15 + (sameSector ? 25 : 0) + (sameDistrict ? 15 : 0) + sharedKeywords.length * 6,
      });
    }

    networkVentures.push({
      aspirant_id: a.id,
      display_name: san.display_name,
      business_name: san.business_name,
      sector: san.sector,
      subsector: san.subsector,
      stage: san.stage,
      district: san.district,
      offers_summary: profText.description || `${san.business_name} (${san.sector})`,
      needs_summary: profText.problem || san.assistance_goal,
      target_customers: profText.customers,
      statutory: san.statutory,
      journey_highlights: journey.titles.slice(0, 4),
      relevance_score: (sameSector ? 20 : 0) + (sameDistrict ? 12 : 0) + sharedKeywords.length * 8 + (journey.count > 0 ? 5 : 0),
    });
  }

  provenPeers.sort((a, b) => b.score - a.score);
  networkVentures.sort((a, b) => b.relevance_score - a.relevance_score);

  // 3. Supporting Guides & COI-Clear SMEs (for entrepreneur support OR Co-Guide / Guide venture support!)
  const conflictedSmeIds = new Set(
    targetAsp
      ? snap.conflicts
          .filter((c) => c.aspirant_id === targetAsp!.id && c.has_conflict && c.status !== "REJECTED")
          .map((c) => c.sme_id)
      : []
  );

  const supportingMentors: Array<ReturnType<typeof extractMentorSummary> & { relevance_score: number }> = [];
  for (const [pool, mRole] of [[snap.guides, "guide"], [snap.smes, "sme"]] as const) {
    for (const m of pool) {
      if (m.id === targetIdToExclude) continue;
      if (mRole === "sme" && conflictedSmeIds.has(m.id)) continue;
      const info = extractMentorSummary(m, mRole, snap.relationships);
      const hay = `${info.expertise} ${info.industry} ${info.credentials} ${info.bio} ${info.district}`.toLowerCase();
      const kwHits = targetKeywords.filter((k) => hay.includes(k)).length;
      const sameDist = Boolean(targetDistrict && info.district.toLowerCase().includes(targetDistrict));
      const sameSec = Boolean(targetSector && hay.includes(targetSector));
      supportingMentors.push({
        ...info,
        relevance_score: kwHits * 12 + (sameSec ? 20 : 0) + (sameDist ? 12 : 0) + (info.active_caseload <= 4 ? 8 : 0),
      });
    }
  }
  supportingMentors.sort((a, b) => b.relevance_score - a.relevance_score);

  return {
    data_as_of: snap.dataAsOf,
    consent_policy:
      "All peer-to-peer, B2B, and Co-Guide synergy suggestions are strictly for Directorate review — Administrator mediates warm, consented introductions (zero personal contact PII exposed).",
    target: targetSummary,
    proven_peer_mentors: provenPeers.slice(0, 10),
    complementary_b2b_ventures: networkVentures.slice(0, maxPeers),
    supporting_guides_and_smes: supportingMentors.slice(0, 16),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #20: search_journey_and_outcomes
// Cross-platform Journey milestone search ("loan", "grant", "revenue", "lakh",
// "crore", "earned", "machinery", "DIC", "export") + live Funding & Revenue
// Outcomes Leaderboard!
// ═════════════════════════════════════════════════════════════════════════════
export async function searchJourneyAndOutcomes(
  adminClient: SupabaseClient,
  params: {
    query?: string;
    actor_role?: "aspirant" | "guide" | "sme" | "admin" | "all";
    district?: string;
    sector?: string;
    limit?: number;
  } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const aspMap = new Map(snap.aspirants.map((a) => [a.id, a]));
  const q = (params.query || "").trim().toLowerCase();
  const qTerms = q ? q.split(/\s+/).filter((t) => t.length >= 2) : [];
  const distFilter = (params.district || "").trim().toLowerCase();
  const sectorFilter = (params.sector || "").trim().toLowerCase();
  const roleFilter = params.actor_role || "all";
  const maxEvents = Math.max(1, Math.min(80, Number(params.limit || 35)));

  const matchedEvents: Array<{
    aspirant_id: string;
    aspirant_name: string;
    business_name: string;
    district: string;
    sector: string;
    date: string;
    actor_role: string;
    event_type: string;
    title: string;
    description: string;
  }> = [];

  for (const e of snap.events) {
    const aid = String(e.aspirant_id || "");
    const asp = aspMap.get(aid);
    if (!asp) continue;
    const san = toSanitizedAspirant(asp, snap.relByAsp.get(aid));
    if (distFilter && !san.district.toLowerCase().includes(distFilter)) continue;
    if (sectorFilter && !`${san.sector} ${san.subsector}`.toLowerCase().includes(sectorFilter)) continue;
    if (roleFilter !== "all" && String(e.actor_role || "") !== roleFilter) continue;

    const ed = (e.event_data || {}) as Record<string, unknown>;
    const title = scrubPiiForExcerpt(ed.title || e.event_type, 140);
    const description = scrubPiiForExcerpt(ed.description, 320);

    if (qTerms.length > 0) {
      const hay = `${title} ${description} ${san.business_name} ${san.display_name} ${san.sector}`.toLowerCase();
      if (!qTerms.some((t) => hay.includes(t))) continue;
    }

    matchedEvents.push({
      aspirant_id: aid,
      aspirant_name: san.display_name,
      business_name: san.business_name,
      district: san.district,
      sector: san.sector,
      date: String(e.event_date || e.created_at || "").slice(0, 10),
      actor_role: String(e.actor_role || "system"),
      event_type: String(e.event_type || "update"),
      title,
      description,
    });
  }

  // Resolve scheme names for all progressed funding outcomes (Approved / Under Review / Applied)
  const activeReleases = snap.releases.filter((r) => r.status === "RELEASED");
  const schemeIds = Array.from(new Set(activeReleases.map((r) => String(r.scheme_id))));
  const schemeMeta = new Map<string, { name: string; amount: string; agency: string }>();
  if (schemeIds.length > 0) {
    const { data: sRows } = await adminClient
      .from("schemes")
      .select("id, name, amount, agency")
      .in("id", schemeIds);
    for (const s of (sRows || []) as Array<{ id: string; name?: string; amount?: string; agency?: string }>) {
      schemeMeta.set(s.id, {
        name: sanitizeText(s.name, 140),
        amount: sanitizeText(s.amount, 80),
        agency: sanitizeText(s.agency, 100),
      });
    }
  }

  const stagePriority: Record<string, number> = { Approved: 0, "Under Review": 1, Applied: 2, Recommended: 3 };
  const fundingOutcomes = activeReleases
    .map((r) => {
      const aid = String(r.aspirant_id);
      const asp = aspMap.get(aid);
      if (!asp) return null;
      const san = toSanitizedAspirant(asp, snap.relByAsp.get(aid));
      if (distFilter && !san.district.toLowerCase().includes(distFilter)) continueFilter();
      if (sectorFilter && !`${san.sector} ${san.subsector}`.toLowerCase().includes(sectorFilter)) return null;
      const meta = schemeMeta.get(String(r.scheme_id));
      return {
        aspirant_id: aid,
        aspirant_name: san.display_name,
        business_name: san.business_name,
        district: san.district,
        sector: san.sector,
        scheme_id: String(r.scheme_id),
        scheme_name: meta?.name || String(r.scheme_id),
        scheme_amount: meta?.amount || "Indicative",
        application_stage: String(r.application_stage || "Recommended"),
        released_at: r.released_at,
      };
      function continueFilter() {
        return null;
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && (!distFilter || x.district.toLowerCase().includes(distFilter)))
    .sort((a, b) => (stagePriority[a.application_stage] ?? 9) - (stagePriority[b.application_stage] ?? 9));

  const revenueDisclosed = snap.aspirants
    .map((a) => {
      const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
      return {
        aspirant_id: a.id,
        display_name: san.display_name,
        business_name: san.business_name,
        district: san.district,
        sector: san.sector,
        stage: san.stage,
        revenue_band: san.revenue_band,
        quantum_range: san.quantum_range,
      };
    })
    .filter(
      (v) =>
        v.revenue_band !== "Not disclosed" &&
        v.revenue_band.trim().length > 0 &&
        (!distFilter || v.district.toLowerCase().includes(distFilter)) &&
        (!sectorFilter || v.sector.toLowerCase().includes(sectorFilter))
    );

  return {
    data_as_of: snap.dataAsOf,
    query: params.query || "",
    total_matching_journey_events: matchedEvents.length,
    matching_journey_events: matchedEvents.slice(0, maxEvents),
    funding_outcomes: {
      total_released: fundingOutcomes.length,
      approved_count: fundingOutcomes.filter((f) => f.application_stage === "Approved").length,
      under_review_count: fundingOutcomes.filter((f) => f.application_stage === "Under Review").length,
      applied_count: fundingOutcomes.filter((f) => f.application_stage === "Applied").length,
      items: fundingOutcomes.slice(0, 35),
    },
    ventures_with_disclosed_revenue: revenueDisclosed.slice(0, 35),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL #21: get_quant_analytics_and_standouts
// Institutional Quant & Statistical Research Terminal!
// Computes descriptive stats (mean/median/p25/p75/p90/min/max), cohort lift
// comparisons, Standout Success Leaderboard (0-100), statistical outliers, AND
// compact sanitized Venture & Mentor Quant Tables so Hermes can answer ANY
// ad-hoc statistical, correlation, ranking, or executive quant question!
// ═════════════════════════════════════════════════════════════════════════════
function computeQuantDistribution(nums: number[]) {
  if (nums.length === 0) {
    return { n: 0, mean: 0, median: 0, p25: 0, p75: 0, p90: 0, min: 0, max: 0 };
  }
  const sorted = [...nums].sort((a, b) => a - b);
  const pct = (p: number) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
    return Number(sorted[idx].toFixed(1));
  };
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    n: sorted.length,
    mean: Number((sum / sorted.length).toFixed(1)),
    median: pct(50),
    p25: pct(25),
    p75: pct(75),
    p90: pct(90),
    min: Number(sorted[0].toFixed(1)),
    max: Number(sorted[sorted.length - 1].toFixed(1)),
  };
}

export async function getQuantAnalyticsAndStandouts(
  adminClient: SupabaseClient,
  params: {
    district?: string;
    sector?: string;
    include_tables?: boolean;
    limit?: number;
  } = {}
) {
  const snap = await loadCoreSnapshot(adminClient);
  const nowMs = Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const distFilter = (params.district || "").trim().toLowerCase();
  const sectorFilter = (params.sector || "").trim().toLowerCase();
  const tableLimit = Math.max(10, Math.min(150, Number(params.limit || 100)));

  const venturesQuant: Array<{
    id: string;
    name: string;
    business_name: string;
    district: string;
    sector: string;
    stage: string;
    gender: string;
    social_category: string;
    completion_pct: number;
    quantum_range: string;
    revenue_band: string;
    statutory_count: number;
    has_guide: boolean;
    has_sme: boolean;
    journey_total: number;
    journey_self: number;
    journey_mentor: number;
    days_since_signup: number;
    days_since_last_journey: number | null;
    open_chats: number;
    resolved_chats: number;
    released_schemes: number;
    applied_or_approved_schemes: number;
    approved_schemes: number;
    verified_actions: number;
    overdue_actions: number;
    completed_sessions: number;
    feeling_stuck: number;
    success_score: number;
    standout_reasons: string[];
  }> = [];

  for (const a of snap.aspirants) {
    const san = toSanitizedAspirant(a, snap.relByAsp.get(a.id));
    if (distFilter && !san.district.toLowerCase().includes(distFilter)) continue;
    if (sectorFilter && !`${san.sector} ${san.subsector}`.toLowerCase().includes(sectorFilter)) continue;

    const demo = extractDemographics(a);
    const aspEvents = snap.events.filter((e) => e.aspirant_id === a.id);
    const journeySelf = aspEvents.filter((e) => e.actor_role === "aspirant").length;
    const journeyMentor = aspEvents.filter((e) => e.actor_role === "guide" || e.actor_role === "sme").length;
    const latestMs = aspEvents[0]
      ? Date.parse(String(aspEvents[0].created_at || aspEvents[0].event_date || ""))
      : Number.NaN;
    const daysSinceLastJourney = Number.isNaN(latestMs)
      ? null
      : Math.max(0, Math.floor((nowMs - latestMs) / (1000 * 3600 * 24)));
    const signupMs = Date.parse(a.created_at);
    const daysSinceSignup = Number.isNaN(signupMs) ? 0 : Math.max(0, Math.floor((nowMs - signupMs) / (1000 * 3600 * 24)));

    const aspTickets = snap.tickets.filter((t) => t.aspirant_id === a.id);
    const openChats = aspTickets.filter((t) => t.status !== "RESOLVED").length;
    const resolvedChats = aspTickets.filter((t) => t.status === "RESOLVED").length;

    const aspReleases = snap.releases.filter((r) => r.aspirant_id === a.id && r.status === "RELEASED");
    const approvedSchemes = aspReleases.filter((r) => r.application_stage === "Approved").length;
    const appliedOrApproved = aspReleases.filter((r) =>
      ["Applied", "Under Review", "Approved"].includes(String(r.application_stage || ""))
    ).length;

    const rawPd = a.profile_data as Record<string, unknown> | undefined;
    const hub = (rawPd?._case_workflows || rawPd?.case_workflow_hub) as
      | {
          actions?: Array<{ status?: string; due_date?: string | null }>;
          documents?: Array<{ review_status?: string }>;
          sessions?: Array<{ status?: string; aspirant_pulse?: string | null }>;
        }
      | undefined;

    const verifiedActions = (hub?.actions || []).filter((x) => x.status === "VERIFIED").length;
    const overdueActions = (hub?.actions || []).filter(
      (x) => x.status !== "VERIFIED" && Boolean(x.due_date && x.due_date < todayIso)
    ).length;
    const completedSessions = (hub?.sessions || []).filter((s) => s.status === "COMPLETED").length;
    const feelingStuck = (hub?.sessions || []).filter((s) => s.aspirant_pulse === "FEELING_STUCK").length;
    const verifiedDocs = (hub?.documents || []).filter((d) => d.review_status === "VERIFIED").length;

    const statutoryCount = [
      san.statutory.udyam,
      san.statutory.gst,
      san.statutory.fssai,
      san.statutory.dpiit,
      san.statutory.startuptn,
    ].filter(Boolean).length;

    // Quantitative 0-100 Standout Success Score
    let successScore = 0;
    const reasons: string[] = [];
    const stLower = san.stage.toLowerCase();
    if (stLower.includes("scale") || stLower.includes("growth")) {
      successScore += 22;
      reasons.push(`Advanced Stage: ${san.stage}`);
    } else if (stLower.includes("revenue") || stLower.includes("traction")) {
      successScore += 18;
      reasons.push(`Revenue Traction (${san.stage})`);
    } else if (stLower.includes("mvp") || stLower.includes("prototype")) {
      successScore += 10;
    }

    if (approvedSchemes > 0) {
      successScore += 25;
      reasons.push(`${approvedSchemes} Funding Scheme(s) Approved`);
    } else if (appliedOrApproved > 0) {
      successScore += 15;
      reasons.push(`${appliedOrApproved} Scheme Application(s) Submitted`);
    } else if (aspReleases.length > 0) {
      successScore += 6;
    }

    if (statutoryCount >= 3) {
      successScore += 16;
      reasons.push(`${statutoryCount}/5 Statutory Registrations Verified`);
    } else if (statutoryCount >= 1) {
      successScore += statutoryCount * 4;
    }

    if (san.completion_pct >= 80) {
      successScore += 12;
      reasons.push(`${san.completion_pct}% Profile Ready`);
    } else if (san.completion_pct >= 60) {
      successScore += 7;
    }

    const executionPts = Math.min(20, aspEvents.length * 2 + verifiedActions * 4 + completedSessions * 4 + verifiedDocs * 3);
    successScore += executionPts;
    if (aspEvents.length >= 4 || verifiedActions >= 1 || completedSessions >= 1) {
      reasons.push(
        `Execution velocity: ${aspEvents.length} Journey events, ${verifiedActions} verified tasks, ${completedSessions} calls`
      );
    }

    if (san.revenue_band !== "Not disclosed" && san.revenue_band.trim().length > 0) {
      successScore += 5;
      reasons.push(`Revenue disclosed: ${san.revenue_band}`);
    }

    venturesQuant.push({
      id: a.id,
      name: san.display_name,
      business_name: san.business_name,
      district: san.district,
      sector: san.sector,
      stage: san.stage,
      gender: demo.gender,
      social_category: demo.social_category,
      completion_pct: san.completion_pct,
      quantum_range: san.quantum_range,
      revenue_band: san.revenue_band,
      statutory_count: statutoryCount,
      has_guide: san.assigned_guide_ids.length > 0,
      has_sme: san.assigned_sme_ids.length > 0,
      journey_total: aspEvents.length,
      journey_self: journeySelf,
      journey_mentor: journeyMentor,
      days_since_signup: daysSinceSignup,
      days_since_last_journey: daysSinceLastJourney,
      open_chats: openChats,
      resolved_chats: resolvedChats,
      released_schemes: aspReleases.length,
      applied_or_approved_schemes: appliedOrApproved,
      approved_schemes: approvedSchemes,
      verified_actions: verifiedActions,
      overdue_actions: overdueActions,
      completed_sessions: completedSessions,
      feeling_stuck: feelingStuck,
      success_score: Math.min(100, successScore),
      standout_reasons: reasons,
    });
  }

  // Build Mentor Quant Table (including real interaction & median reply latency!)
  const mentorsQuant: Array<{
    id: string;
    name: string;
    role: "guide" | "sme";
    district: string;
    caseload: number;
    open_chats: number;
    consultations_replied: number;
    proactive_checkins: number;
    journey_contributions: number;
    schemes_released: number;
    total_interactions: number;
    has_interacted: boolean;
    median_response_hours: number | null;
    has_sla_alert: boolean;
  }> = [];

  const allReplyLatencies: number[] = [];
  for (const [pool, role] of [[snap.guides, "guide"], [snap.smes, "sme"]] as const) {
    for (const m of pool) {
      const dist = sanitizeText(m.district, 60) || "Tamil Nadu";
      if (distFilter && !dist.toLowerCase().includes(distFilter)) continue;
      const caseload = snap.relationships.filter((r) => {
        const ids = getAssignedIds(r);
        return role === "guide" ? ids.guideIds.includes(m.id) : ids.smeIds.includes(m.id);
      }).length;
      const myTickets = snap.tickets.filter(
        (t) => (role === "guide" && t.assigned_guide_id === m.id) || (role === "sme" && t.assigned_sme_id === m.id)
      );
      const openChats = myTickets.filter((t) => t.status !== "RESOLVED").length;
      const latencies: number[] = [];
      for (const tk of myTickets) {
        if (tk.request_type === "mentor_initiated") continue;
        if (!tk.last_mentor_response_at || !tk.created_at) continue;
        const cMs = Date.parse(String(tk.created_at));
        const rMs = Date.parse(String(tk.last_mentor_response_at));
        if (!Number.isNaN(cMs) && !Number.isNaN(rMs) && rMs >= cMs) {
          const hrs = Math.min(720, (rMs - cMs) / (1000 * 3600));
          latencies.push(hrs);
          allReplyLatencies.push(hrs);
        }
      }
      const interaction = computeMentorInteractions(snap, m.id, role);
      const hasAlert = snap.inactivityLogs.some((l) => l.mentor_id === m.id && l.mentor_role === role && l.status !== "RESOLVED");
      mentorsQuant.push({
        id: m.id,
        name: sanitizeText(m.full_name, 80) || "Mentor",
        role,
        district: dist,
        caseload,
        open_chats: openChats,
        ...interaction,
        median_response_hours: latencies.length > 0 ? computeQuantDistribution(latencies).median : null,
        has_sla_alert: hasAlert,
      });
    }
  }

  // Cohort Lift & Comparative Analytics
  const avg = (arr: number[]) => (arr.length ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2)) : 0);
  const withGuide = venturesQuant.filter((v) => v.has_guide);
  const withoutGuide = venturesQuant.filter((v) => !v.has_guide);
  const withSme = venturesQuant.filter((v) => v.has_sme);
  const withoutSme = venturesQuant.filter((v) => !v.has_sme);
  const femaleV = venturesQuant.filter((v) => v.gender === "Female");
  const maleV = venturesQuant.filter((v) => v.gender === "Male");

  const sortedBySuccess = [...venturesQuant].sort(
    (a, b) => b.success_score - a.success_score || b.journey_total - a.journey_total
  );
  const journeyStats = computeQuantDistribution(venturesQuant.map((v) => v.journey_total));
  const standoutOutliers = venturesQuant
    .filter(
      (v) =>
        (v.journey_total > Math.max(3, journeyStats.p90) && v.journey_total > 0) ||
        (v.success_score >= 65 && v.released_schemes === 0) ||
        (v.stage.toLowerCase().includes("ideation") && v.completion_pct >= 80 && v.journey_self >= 2)
    )
    .slice(0, 10)
    .map((v) => ({
      id: v.id,
      name: v.name,
      business_name: v.business_name,
      district: v.district,
      sector: v.sector,
      success_score: v.success_score,
      outlier_note:
        v.success_score >= 65 && v.released_schemes === 0
          ? "High-momentum standout still awaiting formal scheme release"
          : v.journey_total > journeyStats.p90
            ? `Top 10% Journey velocity (${v.journey_total} events vs p90=${journeyStats.p90})`
            : "Early-stage founder outperforming peers on self-driven execution",
    }));

  return {
    data_as_of: snap.dataAsOf,
    scope: {
      ventures_evaluated: venturesQuant.length,
      mentors_evaluated: mentorsQuant.length,
      district_filter: params.district || "ALL",
      sector_filter: params.sector || "ALL",
    },
    statistical_summary: {
      profile_completion_pct: computeQuantDistribution(venturesQuant.map((v) => v.completion_pct)),
      journey_events_per_venture: journeyStats,
      success_score_0_to_100: computeQuantDistribution(venturesQuant.map((v) => v.success_score)),
      mentor_caseload: computeQuantDistribution(mentorsQuant.map((m) => m.caseload)),
      mentor_response_hours: computeQuantDistribution(allReplyLatencies),
    },
    cohort_lift_comparisons: {
      guide_assigned_vs_unassigned: {
        with_guide_n: withGuide.length,
        with_guide_avg_journey: avg(withGuide.map((v) => v.journey_total)),
        with_guide_avg_success_score: avg(withGuide.map((v) => v.success_score)),
        without_guide_n: withoutGuide.length,
        without_guide_avg_journey: avg(withoutGuide.map((v) => v.journey_total)),
        without_guide_avg_success_score: avg(withoutGuide.map((v) => v.success_score)),
      },
      sme_assigned_vs_unassigned: {
        with_sme_n: withSme.length,
        with_sme_avg_journey: avg(withSme.map((v) => v.journey_total)),
        with_sme_avg_success_score: avg(withSme.map((v) => v.success_score)),
        without_sme_n: withoutSme.length,
        without_sme_avg_journey: avg(withoutSme.map((v) => v.journey_total)),
        without_sme_avg_success_score: avg(withoutSme.map((v) => v.success_score)),
      },
      gender_inclusion_metrics: {
        female_ventures_n: femaleV.length,
        female_avg_completion: avg(femaleV.map((v) => v.completion_pct)),
        female_avg_success_score: avg(femaleV.map((v) => v.success_score)),
        male_ventures_n: maleV.length,
        male_avg_completion: avg(maleV.map((v) => v.completion_pct)),
        male_avg_success_score: avg(maleV.map((v) => v.success_score)),
      },
      mentor_interaction_engagement: {
        guides_interacted_n: mentorsQuant.filter((m) => m.role === "guide" && m.has_interacted).length,
        guides_total_n: mentorsQuant.filter((m) => m.role === "guide").length,
        smes_interacted_n: mentorsQuant.filter((m) => m.role === "sme" && m.has_interacted).length,
        smes_total_n: mentorsQuant.filter((m) => m.role === "sme").length,
      },
    },
    standout_successes: sortedBySuccess.slice(0, 10).map((v) => ({
      id: v.id,
      name: v.name,
      business_name: v.business_name,
      district: v.district,
      sector: v.sector,
      stage: v.stage,
      success_score: v.success_score,
      reasons: v.standout_reasons,
    })),
    statistical_outliers: standoutOutliers,
    ventures_quant_table:
      params.include_tables === false
        ? []
        : sortedBySuccess.slice(0, tableLimit).map(({ standout_reasons: _r, ...row }) => row),
    mentors_quant_table:
      params.include_tables === false
        ? []
        : [...mentorsQuant].sort((a, b) => b.total_interactions - a.total_interactions).slice(0, tableLimit),
  };
}
