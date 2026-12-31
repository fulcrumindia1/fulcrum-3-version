// =============================================================================
// FULCRUM-INDIA 3.0 — Schemes Catalogue, Matching, Gatekeeper Releases & Reviews
// Behavioral parity with services/schemes.py & services/scheme_reviews.py
// CRITICAL SECURITY INVARIANT:
//   Aspirants NEVER receive Guide-only intelligence (guide_note, hidden_agenda,
//   red_flags, application_prompt) and ONLY see schemes formally RELEASED to them.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { SCHEME_APPLICATION_STAGES, type SchemeApplicationStage } from "@shared/constants/taxonomy";
import { extractApplicationStage } from "@shared/domain/profile-completion";
import { matchAspirantSchemesIntelligent } from "@shared/domain/scheme-matching";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type {
  AssistanceNeedData,
  ProfileRow,
  SchemeMatchResult,
  SchemeReleaseRow,
  SchemeRow,
  SchemeSupportReviewRow,
} from "@shared/types/database";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { createNotification } from "./notifications.service";
import { getAspirantMentors, getPrimaryAdminId, logMeaningfulJourneyEvent } from "./relationships.service";

export function sanitizeSchemeForAspirant<T extends Record<string, unknown>>(raw: T): Omit<
  T,
  "guide_note" | "hidden_agenda" | "red_flags" | "application_prompt"
> {
  const copy = { ...raw };
  delete copy.guide_note;
  delete copy.hidden_agenda;
  delete copy.red_flags;
  delete copy.application_prompt;
  return copy;
}

export async function listSchemes(
  client: SupabaseClient,
  filters: {
    search?: string;
    category?: string;
    stage?: string;
    sector?: string;
    fundingType?: string;
    stateScope?: string;
    activeOnly?: boolean;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<{ items: SchemeRow[]; total: number }> {
  let q = client.from("schemes").select("*").order("display_order", { ascending: true }).order("name", { ascending: true });
  if (filters.activeOnly !== false) {
    q = q.eq("is_active", true);
  }
  const { data, error } = await q;
  if (error) throw new AppError(500, "SCHEMES_QUERY_FAILED", error.message);

  let rows = (data || []) as SchemeRow[];

  if (filters.category && filters.category !== "ALL") {
    rows = rows.filter((s) => s.category_type === filters.category);
  }
  if (filters.stage && filters.stage !== "ALL") {
    rows = rows.filter((s) => s.stage === filters.stage);
  }
  if (filters.fundingType && filters.fundingType !== "ALL") {
    rows = rows.filter((s) => (s.funding_type || "").toLowerCase().includes(filters.fundingType!.toLowerCase()));
  }
  if (filters.stateScope && filters.stateScope !== "ALL") {
    rows = rows.filter((s) =>
      `${s.state_scope || ""} ${s.geography || ""}`.toLowerCase().includes(filters.stateScope!.toLowerCase())
    );
  }
  if (filters.sector && filters.sector !== "ALL") {
    const target = filters.sector.toLowerCase();
    rows = rows.filter((s) => {
      const list = parseJsonStringList(s.sectors).map((x) => x.toLowerCase());
      return list.includes(target) || list.includes("all sectors") || list.includes("cross-sector / all sectors");
    });
  }
  if (filters.search?.trim()) {
    const term = filters.search.trim().toLowerCase();
    rows = rows.filter((s) =>
      `${s.name || ""} ${s.agency || ""} ${s.ministry || ""} ${s.brief || ""} ${s.description || ""}`
        .toLowerCase()
        .includes(term)
    );
  }

  const total = rows.length;
  if (filters.page && filters.pageSize) {
    const start = (filters.page - 1) * filters.pageSize;
    rows = rows.slice(start, start + filters.pageSize);
  }
  return { items: rows, total };
}

export async function getSchemeById(client: SupabaseClient, schemeId: string): Promise<SchemeRow | null> {
  const { data } = await client
    .from("schemes")
    .select("*")
    .or(`id.eq.${schemeId},source_id.eq.${schemeId}`)
    .limit(1);
  return (data?.[0] as SchemeRow | undefined) ?? null;
}

export async function upsertScheme(
  adminClient: SupabaseClient,
  adminId: string,
  payload: Partial<SchemeRow>
): Promise<SchemeRow> {
  if (!payload.name?.trim()) throw new AppError(400, "NAME_REQUIRED", "Scheme name is required.");
  const id = payload.id?.trim() || `SCH-ADMIN-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const record = {
    ...payload,
    id,
    name: payload.name.trim(),
    updated_at: nowIso,
  };

  const { data, error } = await adminClient
    .from("schemes")
    .upsert(record, { onConflict: "id" })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "SCHEME_UPSERT_FAILED", error?.message || "Failed to save scheme.");

  await adminClient.from("activity_log").insert({
    user_id: adminId,
    action: "upsert_scheme",
    entity: "schemes",
    entity_id: id,
    details: { name: record.name },
  });

  return data as SchemeRow;
}

export async function toggleArchiveScheme(
  adminClient: SupabaseClient,
  adminId: string,
  schemeId: string
): Promise<SchemeRow> {
  const existing = await getSchemeById(adminClient, schemeId);
  if (!existing) throw new AppError(404, "SCHEME_NOT_FOUND", "Scheme not found.");

  const newActive = existing.is_active === false;
  const newStatus = newActive ? "active" : "archived";
  const { data, error } = await adminClient
    .from("schemes")
    .update({ is_active: newActive, status: newStatus, updated_at: new Date().toISOString() })
    .eq("id", existing.id)
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "SCHEME_TOGGLE_FAILED", error?.message || "Failed to toggle scheme status.");

  await adminClient.from("activity_log").insert({
    user_id: adminId,
    action: `set_${newStatus}`,
    entity: "schemes",
    entity_id: existing.id,
    details: { is_active: newActive },
  });
  return data as SchemeRow;
}

export async function deleteScheme(
  adminClient: SupabaseClient,
  adminId: string,
  schemeId: string
): Promise<{ ok: true }> {
  await adminClient.from("scheme_releases").delete().eq("scheme_id", schemeId);
  await adminClient.from("scheme_support_reviews").delete().eq("scheme_id", schemeId);
  const { error } = await adminClient.from("schemes").delete().eq("id", schemeId);
  if (error) throw new AppError(500, "SCHEME_DELETE_FAILED", error.message);

  await adminClient.from("activity_log").insert({
    user_id: adminId,
    action: "delete_scheme",
    entity: "schemes",
    entity_id: schemeId,
  });
  return { ok: true };
}

export async function matchSchemesForAspirant(
  adminClient: SupabaseClient,
  aspirantId: string,
  options: {
    assistanceNeed?: AssistanceNeedData | null;
    minScore?: number | null;
    limit?: number | null;
    sanitizeForAspirant?: boolean;
  } = {}
): Promise<SchemeMatchResult[]> {
  const [{ data: profile }, { items: allSchemes }] = await Promise.all([
    adminClient.from("profiles").select("*").eq("id", aspirantId).maybeSingle(),
    listSchemes(adminClient, { activeOnly: true }),
  ]);
  if (!profile) throw new AppError(404, "ASPIRANT_NOT_FOUND", "Aspirant profile not found.");

  const matches = matchAspirantSchemesIntelligent(
    profile as ProfileRow,
    allSchemes,
    options.assistanceNeed ?? null,
    options.minScore !== undefined ? options.minScore : 50,
    options.limit ?? null
  );

  if (options.sanitizeForAspirant) {
    return matches.map((m) => sanitizeSchemeForAspirant(m as unknown as Record<string, unknown>) as unknown as SchemeMatchResult);
  }
  return matches;
}

export async function releaseSchemeToAspirant(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    aspirantId: string;
    schemeId: string;
    guideRecommendation?: string;
    guideNote?: string;
    allowDisqualifiedOverride?: boolean;
  }
): Promise<SchemeReleaseRow> {
  const mentors = await getAspirantMentors(adminClient, params.aspirantId);
  const guideIds = mentors.guides.map((g) => g.id);
  if (!actor.isSoleAdmin && !guideIds.includes(actor.id)) {
    throw new AppError(403, "RELEASE_UNAUTHORIZED", "You are not authorized to release schemes to this Aspirant.");
  }

  const scheme = await getSchemeById(adminClient, params.schemeId);
  if (!scheme) throw new AppError(404, "SCHEME_NOT_FOUND", "Scheme record not found.");

  const allMatches = await matchSchemesForAspirant(adminClient, params.aspirantId, { minScore: null });
  const evalRec = allMatches.find((m) => m.id === scheme.id || m.source_id === scheme.id);

  let allowOverride = Boolean(params.allowDisqualifiedOverride);
  if (evalRec?.is_disqualified && !allowOverride) {
    const { data: approvedReviews } = await adminClient
      .from("scheme_support_reviews")
      .select("id")
      .eq("aspirant_id", params.aspirantId)
      .eq("scheme_id", scheme.id)
      .eq("status", "APPROVED")
      .limit(1);
    if (approvedReviews && approvedReviews.length > 0) {
      allowOverride = true;
    }
  }

  if (evalRec?.is_disqualified && !allowOverride) {
    const reasons = evalRec.potential_concerns.join("; ") || "Statutory eligibility criteria not met";
    throw new AppError(
      400,
      "GATEKEEPER_DISQUALIFIED",
      `Gatekeeper Restriction: Scheme does not meet mandatory criteria (${reasons}). Submit a Scheme Support Review or confirm verification override to proceed.`
    );
  }

  const eligibilitySummary = evalRec
    ? `Score: ${evalRec.match_score}% Match (${evalRec.recommendation_status}) | ${evalRec.match_reasons.length} criteria met`
    : "Potentially Eligible";

  const nowIso = new Date().toISOString();
  const recText = params.guideRecommendation?.trim() || "Reviewed and recommended by your Guide.";
  const noteText = params.guideNote?.trim() || "";

  const { data: release, error } = await adminClient
    .from("scheme_releases")
    .upsert(
      {
        aspirant_id: params.aspirantId,
        guide_id: actor.id,
        scheme_id: scheme.id,
        status: "RELEASED",
        guide_note: noteText,
        guide_recommendation: recText,
        eligibility_summary: eligibilitySummary,
        application_stage: "Recommended",
        released_at: nowIso,
        released_by: actor.id,
        withdrawn_at: null,
        withdrawn_by: null,
        updated_at: nowIso,
      },
      { onConflict: "aspirant_id,scheme_id" }
    )
    .select("*")
    .single();
  if (error || !release) throw new AppError(500, "RELEASE_FAILED", error?.message || "Failed to release scheme.");

  await Promise.all([
    logMeaningfulJourneyEvent(adminClient, {
      aspirantId: params.aspirantId,
      actorId: actor.id,
      actorRole: actor.isSoleAdmin ? "admin" : "guide",
      eventType: "scheme_released",
      title: `Funding Opportunity Recommended: ${scheme.name}`,
      description: `Guide released ${scheme.name} as a recommended funding opportunity. Note: ${recText}`,
      metadata: { scheme_id: scheme.id, scheme_name: scheme.name, guide_id: actor.id, recommendation: recText },
    }),
    createNotification(adminClient, {
      userId: params.aspirantId,
      title: `Scheme Released: ${scheme.name}`,
      message: `Your Guide has released a curated scheme: '${scheme.name}'. Recommendation: ${recText}`,
      notificationType: "scheme_released",
      actorId: actor.id,
      skipAuthCheck: true,
    }),
  ]);

  return release as SchemeReleaseRow;
}

export async function withdrawSchemeRelease(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: { aspirantId: string; schemeId: string }
): Promise<{ ok: true }> {
  const mentors = await getAspirantMentors(adminClient, params.aspirantId);
  const guideIds = mentors.guides.map((g) => g.id);
  if (!actor.isSoleAdmin && !guideIds.includes(actor.id)) {
    throw new AppError(403, "WITHDRAW_UNAUTHORIZED", "You are not authorized to withdraw schemes for this Aspirant.");
  }

  const scheme = await getSchemeById(adminClient, params.schemeId);
  const nowIso = new Date().toISOString();

  const { error } = await adminClient
    .from("scheme_releases")
    .update({
      status: "WITHDRAWN",
      withdrawn_at: nowIso,
      withdrawn_by: actor.id,
      updated_at: nowIso,
    })
    .eq("aspirant_id", params.aspirantId)
    .eq("scheme_id", params.schemeId);
  if (error) throw new AppError(500, "WITHDRAW_FAILED", error.message);

  await logMeaningfulJourneyEvent(adminClient, {
    aspirantId: params.aspirantId,
    actorId: actor.id,
    actorRole: actor.isSoleAdmin ? "admin" : "guide",
    eventType: "scheme_release_withdrawn",
    title: `Scheme Release Withdrawn: ${scheme?.name || params.schemeId}`,
    description: `Guide withdrew prior release of ${scheme?.name || params.schemeId}.`,
    metadata: { scheme_id: params.schemeId, guide_id: actor.id },
  });

  return { ok: true };
}

/**
 * Aspirant-facing released schemes query.
 * STRICTLY returns ONLY RELEASED schemes and strips all Guide-only private fields.
 */
export async function getReleasedSchemesForAspirant(
  adminClient: SupabaseClient,
  aspirantId: string
): Promise<Array<Record<string, unknown>>> {
  const { data: releases } = await adminClient
    .from("scheme_releases")
    .select("*")
    .eq("aspirant_id", aspirantId)
    .eq("status", "RELEASED")
    .order("released_at", { ascending: false });

  if (!releases || releases.length === 0) return [];
  const schemeIds = releases.map((r) => r.scheme_id).filter(Boolean);
  const { data: schemes } = await adminClient.from("schemes").select("*").in("id", schemeIds);
  const schemeMap = new Map<string, SchemeRow>();
  for (const s of (schemes || []) as SchemeRow[]) {
    schemeMap.set(s.id, s);
  }

  const out: Array<Record<string, unknown>> = [];
  for (const r of releases) {
    const s = schemeMap.get(r.scheme_id);
    if (!s) continue;
    const merged = sanitizeSchemeForAspirant({
      ...s,
      id: s.id,
      scheme_id: s.id,
      release_id: r.id,
      guide_id: r.guide_id,
      guide_recommendation: r.guide_recommendation,
      released_at: r.released_at,
      eligibility_summary: r.eligibility_summary,
      application_stage: extractApplicationStage(r),
      application_note: r.application_note ?? "",
      stage_updated_at: r.stage_updated_at ?? r.updated_at,
    });
    out.push(merged);
  }
  return out;
}

export async function updateSchemeApplicationStage(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    aspirantId: string;
    schemeId: string;
    stage: SchemeApplicationStage;
    note?: string;
    actorRole?: string;
  }
): Promise<{ ok: true }> {
  if (!(SCHEME_APPLICATION_STAGES as readonly string[]).includes(params.stage)) {
    throw new AppError(400, "INVALID_STAGE", "Invalid application stage.");
  }

  const isOwner = actor.id === params.aspirantId;
  const mentors = await getAspirantMentors(adminClient, params.aspirantId);
  const isAssignedGuide = mentors.guides.some((g) => g.id === actor.id);

  if (!actor.isSoleAdmin && !isOwner && !isAssignedGuide) {
    throw new AppError(403, "STAGE_UPDATE_DENIED", "Only the entrepreneur, their assigned Guide, or Admin may update application progress.");
  }

  const { data: existing } = await adminClient
    .from("scheme_releases")
    .select("*")
    .eq("aspirant_id", params.aspirantId)
    .eq("scheme_id", params.schemeId)
    .maybeSingle();

  if (!existing) throw new AppError(404, "RELEASE_NOT_FOUND", "Scheme release record not found.");

  const nowIso = new Date().toISOString();
  const baseElig = String(existing.eligibility_summary || "Potentially Eligible").split("[AppStage:")[0].trim();
  const newElig = `${baseElig} [AppStage: ${params.stage}]`.trim();

  const { error } = await adminClient
    .from("scheme_releases")
    .update({
      eligibility_summary: newElig,
      application_stage: params.stage,
      application_note: params.note?.trim() || existing.application_note || "",
      stage_updated_at: nowIso,
      stage_updated_by: actor.id,
      updated_at: nowIso,
    })
    .eq("aspirant_id", params.aspirantId)
    .eq("scheme_id", params.schemeId);
  if (error) throw new AppError(500, "STAGE_UPDATE_FAILED", error.message);

  const scheme = await getSchemeById(adminClient, params.schemeId);
  const schemeName = scheme?.name || params.schemeId;

  await logMeaningfulJourneyEvent(adminClient, {
    aspirantId: params.aspirantId,
    actorId: actor.id,
    actorRole: actor.isSoleAdmin ? "admin" : isOwner ? "aspirant" : "guide",
    eventType: "scheme_stage_updated",
    title: `Scheme Progress (${params.stage}): ${schemeName}`,
    description: `Scheme application progress for '${schemeName}' updated to: ${params.stage}.${params.note?.trim() ? ` Note: ${params.note.trim()}` : ""}`,
    metadata: { scheme_id: params.schemeId, scheme_name: schemeName, application_stage: params.stage },
  });

  return { ok: true };
}

export async function getGuideSchemeReleases(
  adminClient: SupabaseClient,
  guideId: string,
  aspirantId?: string | null
): Promise<SchemeReleaseRow[]> {
  let q = adminClient
    .from("scheme_releases")
    .select("*, schemes(name, agency, amount), profiles:aspirant_id(full_name, email)")
    .order("updated_at", { ascending: false });

  if (aspirantId) q = q.eq("aspirant_id", aspirantId);
  else q = q.eq("guide_id", guideId);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => {
    const sc = (r.schemes as { name?: string; agency?: string; amount?: string } | null) ?? {};
    const ap = (r.profiles as { full_name?: string; email?: string } | null) ?? {};
    return {
      ...(r as unknown as SchemeReleaseRow),
      scheme_name: sc.name || "Scheme",
      scheme_agency: sc.agency || "",
      scheme_amount: sc.amount || "",
      aspirant_name: ap.full_name || "Entrepreneur",
      aspirant_email: ap.email || "",
      application_stage: extractApplicationStage(r as unknown as SchemeReleaseRow),
    };
  });
}

// ── Scheme Support Reviews & Admin Delegation ──

export async function submitSchemeSupportReview(
  adminClient: SupabaseClient,
  guideId: string,
  params: {
    aspirantId: string;
    schemeId: string;
    matchScore: number;
    guideJustification: string;
    failedCriteria?: string[];
    missingCriteria?: string[];
  }
): Promise<SchemeSupportReviewRow> {
  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("scheme_support_reviews")
    .upsert(
      {
        aspirant_id: params.aspirantId,
        scheme_id: params.schemeId,
        guide_id: guideId,
        match_score: Math.round(params.matchScore),
        guide_justification: params.guideJustification.trim(),
        failed_criteria: params.failedCriteria ?? [],
        missing_criteria: params.missingCriteria ?? [],
        status: "PENDING",
        admin_decision_notes: null,
        reviewed_by: null,
        reviewed_at: null,
        updated_at: nowIso,
      },
      { onConflict: "aspirant_id,scheme_id,guide_id" }
    )
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "REVIEW_SUBMIT_FAILED", error?.message || "Failed to submit scheme support review.");

  const [adminId, aspRes, scheme] = await Promise.all([
    getPrimaryAdminId(adminClient),
    adminClient.from("profiles").select("full_name").eq("id", params.aspirantId).maybeSingle(),
    getSchemeById(adminClient, params.schemeId),
  ]);

  await createNotification(adminClient, {
    userId: adminId,
    title: "Scheme Support Review Requested",
    message: `Guide requested administrative review for '${scheme?.name || params.schemeId}' on behalf of ${aspRes.data?.full_name || "Entrepreneur"} (${params.matchScore}% match).`,
    notificationType: "SCHEME_SUPPORT_REVIEW",
    actorId: guideId,
    skipAuthCheck: true,
  });

  return data as SchemeSupportReviewRow;
}

export async function listSchemeSupportReviews(
  adminClient: SupabaseClient,
  filters: { status?: string; guideId?: string; aspirantId?: string } = {}
): Promise<SchemeSupportReviewRow[]> {
  let q = adminClient
    .from("scheme_support_reviews")
    .select("*, profiles:aspirant_id(full_name, email), schemes:scheme_id(name, agency, amount), guide:guide_id(full_name, email)")
    .order("created_at", { ascending: false });

  if (filters.status) q = q.eq("status", filters.status);
  if (filters.guideId) q = q.eq("guide_id", filters.guideId);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => {
    const asp = (r.profiles as { full_name?: string; email?: string } | null) ?? {};
    const sch = (r.schemes as { name?: string; agency?: string; amount?: string } | null) ?? {};
    const g = (r.guide as { full_name?: string; email?: string } | null) ?? {};
    return {
      ...(r as unknown as SchemeSupportReviewRow),
      aspirant_name: asp.full_name || "Entrepreneur",
      aspirant_email: asp.email || "",
      scheme_name: sch.name || "Scheme",
      scheme_agency: sch.agency || "",
      scheme_amount: sch.amount || "",
      guide_name: g.full_name || "Guide",
      guide_email: g.email || "",
    };
  });
}

export async function decideSchemeSupportReview(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  reviewId: string,
  decision: "APPROVED" | "REJECTED",
  adminNotes: string
): Promise<SchemeSupportReviewRow> {
  const nowIso = new Date().toISOString();
  const { data: updated, error } = await adminClient
    .from("scheme_support_reviews")
    .update({
      status: decision,
      admin_decision_notes: adminNotes.trim(),
      reviewed_by: actor.id,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", reviewId)
    .select("*, profiles:aspirant_id(full_name), schemes:scheme_id(name)")
    .single();

  if (error || !updated) {
    throw new AppError(404, "REVIEW_NOT_FOUND", error?.message || "Scheme support review not found.");
  }

  // Auto-release scheme on administrative approval
  if (decision === "APPROVED" && updated.aspirant_id && updated.scheme_id) {
    try {
      await releaseSchemeToAspirant(adminClient, actor, {
        aspirantId: updated.aspirant_id,
        schemeId: updated.scheme_id,
        guideRecommendation: updated.guide_justification || adminNotes.trim(),
        guideNote: `Approved via Scheme Support Review: ${adminNotes.trim()}`,
        allowDisqualifiedOverride: true,
      });
    } catch {
      // Review decision still persists; notification informs guide
    }
  }

  const schemeName = (updated.schemes as { name?: string } | null)?.name || "Scheme";
  const aspName = (updated.profiles as { full_name?: string } | null)?.full_name || "Entrepreneur";
  if (updated.guide_id) {
    await createNotification(adminClient, {
      userId: updated.guide_id,
      title: decision === "APPROVED" ? `Review Approved: ${schemeName}` : `Review Rejected: ${schemeName}`,
      message:
        decision === "APPROVED"
          ? `Fulcrum Support approved your review for ${aspName} and released '${schemeName}'.`
          : `Fulcrum Support did not approve '${schemeName}' for ${aspName}. Notes: ${adminNotes.trim()}`,
      notificationType: "SCHEME_REVIEW_DECISION",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return updated as unknown as SchemeSupportReviewRow;
}

export async function delegateSchemeToGuide(
  adminClient: SupabaseClient,
  adminId: string,
  params: {
    schemeId: string;
    guideId: string;
    aspirantId?: string | null;
    priority: string;
    note: string;
  }
): Promise<{ ok: true }> {
  const scheme = await getSchemeById(adminClient, params.schemeId);
  if (!scheme) throw new AppError(404, "SCHEME_NOT_FOUND", "Selected scheme not found.");

  const { data: guide } = await adminClient.from("profiles").select("id, full_name").eq("id", params.guideId).maybeSingle();
  if (!guide) throw new AppError(404, "GUIDE_NOT_FOUND", "Selected Guide not found.");

  const aspProf = params.aspirantId
    ? (await adminClient.from("profiles").select("id, full_name").eq("id", params.aspirantId).maybeSingle()).data
    : null;

  const aspLabel = aspProf ? ` for ${aspProf.full_name}` : "";
  await createNotification(adminClient, {
    userId: params.guideId,
    title: `Scheme Priority Recommendation [${params.priority}]: ${scheme.name}`,
    message: `Fulcrum Directorate recommended '${scheme.name}'${aspLabel} [Priority: ${params.priority}]. Directive: ${params.note.trim()}`,
    notificationType: "admin_directive_issued",
    actorId: adminId,
    skipAuthCheck: true,
  });

  if (params.aspirantId && aspProf) {
    const nowIso = new Date().toISOString();
    await adminClient.from("help_requests").insert({
      id: crypto.randomUUID(),
      aspirant_id: params.aspirantId,
      subject: `Scheme Priority Delegation: ${scheme.name}`,
      message: `Delegated scheme recommendation from Scheme Catalogue: ${scheme.name}`,
      priority: params.priority,
      status: "DIRECTIVE_ISSUED",
      assigned_guide_id: params.guideId,
      request_type: "mentor_admin_query",
      target_role: "admin",
      requester_id: adminId,
      requester_role: "admin",
      admin_directive: `[${params.priority}] Scheme '${scheme.name}' (${scheme.id}) recommended by Administration. ${params.note.trim()}`,
      directive_issued_at: nowIso,
      assigned_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  return { ok: true };
}
