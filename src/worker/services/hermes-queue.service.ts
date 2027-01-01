// =============================================================================
// FULCRUM-INDIA 3.0 — Hermes Draft & Approve Action Queue Service
// Enables Hermes AI Agent to heavy-lift 80% of daily administrative work safely:
//   - Hermes calls `propose_admin_action` (STAGING ONLY — ZERO live DB writes!)
//   - Proposals appear as 1-click cards in Area 14 ("Draft Queue")
//   - Sole Administrator reviews, optionally edits notes, and clicks Approve or
//     Batch Approve Selected (2-Concurrent-Admin atomic locking prevents races!)
//
// ZERO-FRICTION DUAL STORAGE:
//   1. Uses dedicated `hermes_action_queue` PostgreSQL table (migration 014) when
//      available (recommended for 1,000–10,000+ user scale).
//   2. Automatically falls back to Sole Admin's `profiles.profile_data.hermes_action_queue`
//      when migration 014 has not been applied yet — works Day 1 with zero setup!
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import {
  findMentorCandidatesForAspirant,
  getOverdueConsultationExcerpts,
  listAspirantsNeedingAttention,
  nudgeAssignedMentorForTicket,
  postDirectorateInterventionNote,
} from "./hermes.service";
import { assignGuide, assignSme, getPrimaryAdminId } from "./relationships.service";
import { upsertScheme } from "./schemes.service";

export type HermesActionType =
  | "ASSIGN_GUIDE"
  | "ASSIGN_SME"
  | "POST_DIRECTORATE_NOTE"
  | "NUDGE_MENTOR"
  | "DRAFT_SCHEME";

export type HermesProposalStatus = "PENDING" | "APPROVED" | "REJECTED" | "FAILED";

export interface HermesActionProposal {
  id: string;
  action_type: HermesActionType;
  status: HermesProposalStatus;
  priority: "HIGH" | "MEDIUM" | "LOW";
  confidence_score: number;
  title: string;
  rationale: string;
  evidence: string[];
  payload: Record<string, unknown>;
  dedupe_key: string;
  source: string;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  execution_result: Record<string, unknown> | null;
}

const MAX_PENDING_PROPOSALS = 200;
const MAX_FALLBACK_STORED = 250;
// Prompt-injection / spam circuit breaker: cap external MCP proposals at 25 new cards/hour
const MAX_MCP_PROPOSALS_PER_HOUR = 25;

function scrubProposalText(val: unknown, maxLen: number): string {
  const s = String(val ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const redacted = s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[redacted-phone]");
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen - 1)}…` : redacted;
}

function isMissingQueueTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("hermes_action_queue") && (msg.includes("does not exist") || msg.includes("not found") || msg.includes("schema cache"))
  );
}

function validateAndBuildDedupeKey(actionType: HermesActionType, payload: Record<string, unknown>): {
  cleanPayload: Record<string, unknown>;
  dedupeKey: string;
} {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (actionType === "ASSIGN_GUIDE" || actionType === "ASSIGN_SME") {
    const aspirantId = String(payload.aspirant_id || "").trim();
    const mentorId = String(payload.mentor_id || "").trim();
    if (!uuidRegex.test(aspirantId) || !uuidRegex.test(mentorId)) {
      throw new AppError(400, "INVALID_PROPOSAL_PAYLOAD", `${actionType} requires valid UUIDs for aspirant_id and mentor_id.`);
    }
    const mode = payload.mode === "add" ? "add" : "replace";
    const expectedExisting = Array.isArray(payload.expected_existing_ids)
      ? payload.expected_existing_ids.filter((x): x is string => typeof x === "string" && uuidRegex.test(x))
      : undefined;
    return {
      cleanPayload: {
        aspirant_id: aspirantId,
        mentor_id: mentorId,
        aspirant_name: scrubProposalText(payload.aspirant_name || "", 90) || undefined,
        mentor_name: scrubProposalText(payload.mentor_name || "", 90) || undefined,
        mode,
        expected_existing_ids: expectedExisting,
        fit_score: typeof payload.fit_score === "number" ? Math.max(0, Math.min(100, Math.round(payload.fit_score))) : undefined,
        notes: scrubProposalText(payload.notes || "", 450),
      },
      dedupeKey: `${actionType}:${aspirantId}:${mentorId}`,
    };
  }

  if (actionType === "POST_DIRECTORATE_NOTE") {
    const ticketId = String(payload.ticket_id || "").trim();
    const note = scrubProposalText(payload.note || "", 1800);
    if (!uuidRegex.test(ticketId) || note.length < 4) {
      throw new AppError(400, "INVALID_PROPOSAL_PAYLOAD", "POST_DIRECTORATE_NOTE requires valid ticket_id UUID and note (>= 4 chars).");
    }
    return {
      cleanPayload: {
        ticket_id: ticketId,
        subject: scrubProposalText(payload.subject || "", 120) || undefined,
        aspirant_name: scrubProposalText(payload.aspirant_name || "", 90) || undefined,
        mentor_name: scrubProposalText(payload.mentor_name || "", 90) || undefined,
        note,
        expected_updated_at: typeof payload.expected_updated_at === "string" ? payload.expected_updated_at : undefined,
      },
      dedupeKey: `POST_DIRECTORATE_NOTE:${ticketId}`,
    };
  }

  if (actionType === "NUDGE_MENTOR") {
    const ticketId = String(payload.ticket_id || "").trim();
    if (!uuidRegex.test(ticketId)) {
      throw new AppError(400, "INVALID_PROPOSAL_PAYLOAD", "NUDGE_MENTOR requires a valid ticket_id UUID.");
    }
    return {
      cleanPayload: {
        ticket_id: ticketId,
        subject: scrubProposalText(payload.subject || "", 120) || undefined,
        mentor_name: scrubProposalText(payload.mentor_name || "", 90) || undefined,
        custom_message: scrubProposalText(payload.custom_message || "", 550) || undefined,
      },
      dedupeKey: `NUDGE_MENTOR:${ticketId}`,
    };
  }

  // DRAFT_SCHEME (from Scrapling / Govt Portal discovery)
  const name = scrubProposalText(payload.name || "", 260);
  if (name.length < 3) {
    throw new AppError(400, "INVALID_PROPOSAL_PAYLOAD", "DRAFT_SCHEME requires a scheme name (>= 3 chars).");
  }
  const appUrlRaw = String(payload.application_url || "").trim();
  let safeUrl: string | undefined;
  if (appUrlRaw) {
    try {
      const parsed = new URL(appUrlRaw);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("bad protocol");
      }
      safeUrl = parsed.toString();
    } catch {
      throw new AppError(400, "INVALID_SCHEME_URL", "DRAFT_SCHEME application_url must start with https:// or http://.");
    }
  }
  const toStrArray = (v: unknown) =>
    Array.isArray(v)
      ? v.map((x) => scrubProposalText(x, 220)).filter(Boolean).slice(0, 15)
      : [];

  return {
    cleanPayload: {
      name,
      agency: scrubProposalText(payload.agency || "Government Authority", 180),
      scheme_type: scrubProposalText(payload.scheme_type || "State Govt", 80),
      category_type: scrubProposalText(payload.category_type || "Grant / Subsidy", 80),
      amount: scrubProposalText(payload.amount || "Indicative", 140),
      brief: scrubProposalText(payload.brief || "", 1000),
      state_scope: scrubProposalText(payload.state_scope || "Tamil Nadu", 100),
      sectors: toStrArray(payload.sectors),
      eligibility: toStrArray(payload.eligibility),
      red_flags: toStrArray(payload.red_flags),
      hidden_agenda: toStrArray(payload.hidden_agenda),
      application_url: safeUrl,
      last_verified: new Date().toISOString().slice(0, 10),
    },
    dedupeKey: `DRAFT_SCHEME:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80)}`,
  };
}

// ── Fallback Storage Helpers (Zero-Migration Instant Mode on Sole Admin Profile) ──
async function readFallbackQueue(adminClient: SupabaseClient): Promise<{
  adminId: string;
  profileData: Record<string, unknown>;
  items: HermesActionProposal[];
  updatedAt: string | null;
}> {
  const adminId = await getPrimaryAdminId(adminClient);
  if (!adminId) {
    throw new AppError(500, "ADMIN_PROFILE_MISSING", "Sole Administrator profile not found for queue storage.");
  }
  const { data: prof } = await adminClient
    .from("profiles")
    .select("id, profile_data, updated_at")
    .eq("id", adminId)
    .maybeSingle();

  const pd = ((prof?.profile_data as Record<string, unknown> | null) || {});
  const raw = Array.isArray(pd.hermes_action_queue) ? (pd.hermes_action_queue as HermesActionProposal[]) : [];
  return {
    adminId,
    profileData: pd,
    items: raw,
    updatedAt: (prof?.updated_at as string | null) || null,
  };
}

async function writeFallbackQueue(
  adminClient: SupabaseClient,
  adminId: string,
  profileData: Record<string, unknown>,
  items: HermesActionProposal[]
): Promise<void> {
  const trimmed = items.slice(0, MAX_FALLBACK_STORED);
  const nextProfileData = { ...profileData, hermes_action_queue: trimmed };
  const { error } = await adminClient
    .from("profiles")
    .update({ profile_data: nextProfileData, updated_at: new Date().toISOString() })
    .eq("id", adminId);
  if (error) {
    throw new AppError(500, "QUEUE_SAVE_FAILED", error.message);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. PROPOSE ADMIN ACTION (Staging Only — Called by Hermes MCP Tool #13)
// ═════════════════════════════════════════════════════════════════════════════
export async function proposeHermesAdminAction(
  adminClient: SupabaseClient,
  input: {
    action_type: HermesActionType;
    priority?: "HIGH" | "MEDIUM" | "LOW";
    confidence_score?: number;
    title: string;
    rationale: string;
    evidence?: string[];
    payload: Record<string, unknown>;
  },
  source = "hermes_mcp"
): Promise<{ proposal: HermesActionProposal; deduplicated: boolean; storage_mode: "sql_table" | "profile_fallback" }> {
  const { cleanPayload, dedupeKey } = validateAndBuildDedupeKey(input.action_type, input.payload || {});
  const nowIso = new Date().toISOString();

  const cleanProposal: HermesActionProposal = {
    id: crypto.randomUUID(),
    action_type: input.action_type,
    status: "PENDING",
    priority: input.priority || "MEDIUM",
    confidence_score: Math.max(0, Math.min(100, Math.round(Number(input.confidence_score ?? 80)))),
    title: scrubProposalText(input.title, 180),
    rationale: scrubProposalText(input.rationale, 1200),
    evidence: (input.evidence || []).map((e) => scrubProposalText(e, 220)).filter(Boolean).slice(0, 6),
    payload: cleanPayload,
    dedupe_key: dedupeKey,
    source,
    created_at: nowIso,
    updated_at: nowIso,
    reviewed_at: null,
    reviewed_by: null,
    review_note: null,
    execution_result: null,
  };

  // Try dedicated SQL table first
  const { data: existingSql, error: probeErr } = await adminClient
    .from("hermes_action_queue")
    .select("*")
    .eq("status", "PENDING")
    .eq("dedupe_key", dedupeKey)
    .limit(1);

  if (!probeErr) {
    if (existingSql && existingSql.length > 0) {
      const existing = existingSql[0] as HermesActionProposal;
      const { data: refreshed } = await adminClient
        .from("hermes_action_queue")
        .update({
          priority: cleanProposal.priority,
          confidence_score: cleanProposal.confidence_score,
          title: cleanProposal.title,
          rationale: cleanProposal.rationale,
          evidence: cleanProposal.evidence,
          payload: cleanProposal.payload,
          updated_at: nowIso,
        })
        .eq("id", existing.id)
        .eq("status", "PENDING")
        .select("*")
        .maybeSingle();
      return {
        proposal: (refreshed as HermesActionProposal) || existing,
        deduplicated: true,
        storage_mode: "sql_table",
      };
    }

    const { count: pendingCount } = await adminClient
      .from("hermes_action_queue")
      .select("id", { count: "exact", head: true })
      .eq("status", "PENDING");
    if ((pendingCount ?? 0) >= MAX_PENDING_PROPOSALS) {
      throw new AppError(429, "QUEUE_FULL", `Draft queue reached ${MAX_PENDING_PROPOSALS} pending items. Review or clear pending items first.`);
    }

    if (source === "hermes_mcp") {
      const oneHourAgoMs = Date.now() - 60 * 60 * 1000;
      const { data: recentMcpRows } = await adminClient
        .from("hermes_action_queue")
        .select("created_at")
        .eq("source", "hermes_mcp")
        .limit(MAX_PENDING_PROPOSALS);
      const recentMcpCount = ((recentMcpRows || []) as Array<{ created_at?: string }>).filter(
        (r) => r.created_at && Date.parse(r.created_at) >= oneHourAgoMs
      ).length;
      if (recentMcpCount >= MAX_MCP_PROPOSALS_PER_HOUR) {
        throw new AppError(
          429,
          "MCP_PROPOSAL_RATE_CAP",
          `Hermes MCP proposal cap reached (${MAX_MCP_PROPOSALS_PER_HOUR}/hour). Review existing drafts in Area 14 before queuing more.`
        );
      }
    }

    const { data: inserted, error: insErr } = await adminClient
      .from("hermes_action_queue")
      .insert(cleanProposal)
      .select("*")
      .single();
    if (insErr || !inserted) {
      throw new AppError(500, "QUEUE_INSERT_FAILED", insErr?.message || "Failed to store Hermes proposal.");
    }
    return { proposal: inserted as HermesActionProposal, deduplicated: false, storage_mode: "sql_table" };
  }

  if (!isMissingQueueTableError(probeErr)) {
    throw new AppError(500, "QUEUE_QUERY_FAILED", probeErr.message);
  }

  // Fallback Mode (Zero-Migration Instant Storage on Sole Admin profile)
  const fb = await readFallbackQueue(adminClient);
  const existingIdx = fb.items.findIndex((i) => i.status === "PENDING" && i.dedupe_key === dedupeKey);
  if (existingIdx >= 0) {
    const updated: HermesActionProposal = {
      ...fb.items[existingIdx],
      priority: cleanProposal.priority,
      confidence_score: cleanProposal.confidence_score,
      title: cleanProposal.title,
      rationale: cleanProposal.rationale,
      evidence: cleanProposal.evidence,
      payload: cleanProposal.payload,
      updated_at: nowIso,
    };
    const next = [...fb.items];
    next[existingIdx] = updated;
    await writeFallbackQueue(adminClient, fb.adminId, fb.profileData, next);
    return { proposal: updated, deduplicated: true, storage_mode: "profile_fallback" };
  }

  const pendingCount = fb.items.filter((i) => i.status === "PENDING").length;
  if (pendingCount >= MAX_PENDING_PROPOSALS) {
    throw new AppError(429, "QUEUE_FULL", `Draft queue reached ${MAX_PENDING_PROPOSALS} pending items. Review or clear pending items first.`);
  }
  if (source === "hermes_mcp") {
    const oneHourAgoMs = Date.now() - 60 * 60 * 1000;
    const recentMcpCount = fb.items.filter(
      (i) => i.source === "hermes_mcp" && Date.parse(i.created_at) >= oneHourAgoMs
    ).length;
    if (recentMcpCount >= MAX_MCP_PROPOSALS_PER_HOUR) {
      throw new AppError(
        429,
        "MCP_PROPOSAL_RATE_CAP",
        `Hermes MCP proposal cap reached (${MAX_MCP_PROPOSALS_PER_HOUR}/hour). Review existing drafts in Area 14 before queuing more.`
      );
    }
  }

  await writeFallbackQueue(adminClient, fb.adminId, fb.profileData, [cleanProposal, ...fb.items]);
  return { proposal: cleanProposal, deduplicated: false, storage_mode: "profile_fallback" };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. LIST QUEUE PROPOSALS (Sole Admin Area 14)
// ═════════════════════════════════════════════════════════════════════════════
export async function listHermesProposals(
  adminClient: SupabaseClient,
  statusFilter: "PENDING" | "APPROVED" | "REJECTED" | "FAILED" | "ALL" = "PENDING"
): Promise<{
  storage_mode: "sql_table" | "profile_fallback";
  counts: { pending: number; approved: number; rejected: number; failed: number };
  items: HermesActionProposal[];
}> {
  const { data: sqlRows, error: sqlErr } = await adminClient
    .from("hermes_action_queue")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  let allItems: HermesActionProposal[];
  let storageMode: "sql_table" | "profile_fallback" = "sql_table";

  if (!sqlErr) {
    allItems = (sqlRows || []) as HermesActionProposal[];
  } else if (isMissingQueueTableError(sqlErr)) {
    storageMode = "profile_fallback";
    const fb = await readFallbackQueue(adminClient);
    allItems = [...fb.items].sort((a, b) => b.created_at.localeCompare(a.created_at));
  } else {
    throw new AppError(500, "QUEUE_LIST_FAILED", sqlErr.message);
  }

  const counts = {
    pending: allItems.filter((i) => i.status === "PENDING").length,
    approved: allItems.filter((i) => i.status === "APPROVED").length,
    rejected: allItems.filter((i) => i.status === "REJECTED").length,
    failed: allItems.filter((i) => i.status === "FAILED").length,
  };

  const priorityRank: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const filtered =
    statusFilter === "ALL" ? allItems : allItems.filter((i) => i.status === statusFilter);
  if (statusFilter === "PENDING") {
    filtered.sort(
      (a, b) =>
        (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2) ||
        b.confidence_score - a.confidence_score ||
        b.created_at.localeCompare(a.created_at)
    );
  }

  return { storage_mode: storageMode, counts, items: filtered };
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. APPROVE PROPOSAL (Atomic 2-Admin Safe Execution -> Audited Domain Services)
// ═════════════════════════════════════════════════════════════════════════════
async function executeProposalAction(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  proposal: HermesActionProposal,
  overrideNote?: string
): Promise<Record<string, unknown>> {
  const p = proposal.payload;

  if (proposal.action_type === "ASSIGN_GUIDE") {
    await assignGuide(adminClient, {
      aspirantId: String(p.aspirant_id),
      guideId: String(p.mentor_id),
      adminId: adminActor.id,
      mode: p.mode === "add" ? "add" : "replace",
      expectedExistingIds: Array.isArray(p.expected_existing_ids)
        ? (p.expected_existing_ids as string[])
        : undefined,
      notes:
        overrideNote?.trim() ||
        String(p.notes || "") ||
        `Approved from Hermes Draft Queue (${proposal.confidence_score}% confidence).`,
    });
    return { executed: "assign_guide", aspirant_id: p.aspirant_id, mentor_id: p.mentor_id };
  }

  if (proposal.action_type === "ASSIGN_SME") {
    await assignSme(adminClient, {
      aspirantId: String(p.aspirant_id),
      smeId: String(p.mentor_id),
      adminId: adminActor.id,
      mode: p.mode === "replace" ? "replace" : "add",
      expectedExistingIds: Array.isArray(p.expected_existing_ids)
        ? (p.expected_existing_ids as string[])
        : undefined,
      notes:
        overrideNote?.trim() ||
        String(p.notes || "") ||
        `Approved from Hermes Draft Queue (${proposal.confidence_score}% confidence).`,
    });
    return { executed: "assign_sme", aspirant_id: p.aspirant_id, mentor_id: p.mentor_id };
  }

  if (proposal.action_type === "POST_DIRECTORATE_NOTE") {
    const finalNote = overrideNote?.trim() || String(p.note || "").trim();
    const updated = await postDirectorateInterventionNote(adminClient, adminActor, String(p.ticket_id), {
      note: finalNote,
      expectedUpdatedAt: typeof p.expected_updated_at === "string" ? p.expected_updated_at : undefined,
    });
    return { executed: "directorate_intervention_note", ticket_id: p.ticket_id, updated_at: updated.updated_at };
  }

  if (proposal.action_type === "NUDGE_MENTOR") {
    const res = await nudgeAssignedMentorForTicket(
      adminClient,
      adminActor,
      String(p.ticket_id),
      overrideNote?.trim() || (typeof p.custom_message === "string" ? p.custom_message : undefined)
    );
    return { executed: "nudge_mentor", ...res };
  }

  // DRAFT_SCHEME -> Publish directly into 6. Scheme Catalogue
  const saved = await upsertScheme(adminClient, adminActor.id, {
    name: String(p.name),
    agency: typeof p.agency === "string" ? p.agency : "Government Authority",
    scheme_type: typeof p.scheme_type === "string" ? p.scheme_type : "State Govt",
    category_type: typeof p.category_type === "string" ? p.category_type : "Grant / Subsidy",
    amount: typeof p.amount === "string" ? p.amount : "Indicative",
    brief: typeof p.brief === "string" ? p.brief : undefined,
    state_scope: typeof p.state_scope === "string" ? p.state_scope : "Tamil Nadu",
    sectors: Array.isArray(p.sectors) ? (p.sectors as string[]) : [],
    eligibility: Array.isArray(p.eligibility) ? (p.eligibility as string[]) : [],
    red_flags: Array.isArray(p.red_flags) ? (p.red_flags as string[]) : [],
    hidden_agenda: Array.isArray(p.hidden_agenda) ? (p.hidden_agenda as string[]) : [],
    application_url: typeof p.application_url === "string" ? p.application_url : undefined,
    last_verified: typeof p.last_verified === "string" ? p.last_verified : new Date().toISOString().slice(0, 10),
    is_active: true,
    status: "active",
  });
  return { executed: "upsert_scheme", scheme_id: saved.id, scheme_name: saved.name };
}

export async function approveHermesProposal(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  proposalId: string,
  options: { overrideNote?: string; reviewNote?: string } = {}
): Promise<{ proposal: HermesActionProposal; execution_result: Record<string, unknown> }> {
  const nowIso = new Date().toISOString();

  // Probe SQL table first
  const { data: sqlRow, error: sqlErr } = await adminClient
    .from("hermes_action_queue")
    .select("*")
    .eq("id", proposalId)
    .maybeSingle();

  if (!sqlErr) {
    if (!sqlRow) throw new AppError(404, "PROPOSAL_NOT_FOUND", "Draft proposal not found.");
    const proposal = sqlRow as HermesActionProposal;
    if (proposal.status !== "PENDING") {
      throw new AppError(
        409,
        "PROPOSAL_ALREADY_PROCESSED",
        `This draft was already marked ${proposal.status} by another session. Refreshing queue.`
      );
    }

    // Atomic claim: transition PENDING -> APPROVED only if STILL PENDING (prevents 2-Admin double execution!)
    const { data: claimed, error: claimErr } = await adminClient
      .from("hermes_action_queue")
      .update({
        status: "APPROVED",
        reviewed_at: nowIso,
        reviewed_by: adminActor.id,
        review_note: options.reviewNote?.trim() || "Approved by Directorate",
        updated_at: nowIso,
      })
      .eq("id", proposalId)
      .eq("status", "PENDING")
      .select("*")
      .maybeSingle();

    if (claimErr) throw new AppError(500, "PROPOSAL_CLAIM_FAILED", claimErr.message);
    if (!claimed) {
      throw new AppError(
        409,
        "PROPOSAL_ALREADY_PROCESSED",
        "Another administrator approved or dismissed this draft at the exact same moment."
      );
    }

    try {
      const execResult = await executeProposalAction(adminClient, adminActor, proposal, options.overrideNote);
      const { data: finalized } = await adminClient
        .from("hermes_action_queue")
        .update({ execution_result: execResult, updated_at: new Date().toISOString() })
        .eq("id", proposalId)
        .select("*")
        .maybeSingle();

      await adminClient.from("activity_log").insert({
        user_id: adminActor.id,
        action: "hermes_proposal_approved",
        entity: "hermes_action_queue",
        entity_id: proposalId,
        details: { action_type: proposal.action_type, title: proposal.title, execResult },
      });

      return { proposal: (finalized as HermesActionProposal) || (claimed as HermesActionProposal), execution_result: execResult };
    } catch (execErr) {
      const errMsg = execErr instanceof Error ? execErr.message : "Execution failed";
      await adminClient
        .from("hermes_action_queue")
        .update({
          status: "FAILED",
          review_note: errMsg.slice(0, 400),
          execution_result: { error: errMsg.slice(0, 400) },
          updated_at: new Date().toISOString(),
        })
        .eq("id", proposalId);
      throw execErr;
    }
  }

  if (!isMissingQueueTableError(sqlErr)) {
    throw new AppError(500, "QUEUE_LOOKUP_FAILED", sqlErr.message);
  }

  // Fallback Mode
  const fb = await readFallbackQueue(adminClient);
  const idx = fb.items.findIndex((i) => i.id === proposalId);
  if (idx === -1) throw new AppError(404, "PROPOSAL_NOT_FOUND", "Draft proposal not found.");
  const proposal = fb.items[idx];
  if (proposal.status !== "PENDING") {
    throw new AppError(
      409,
      "PROPOSAL_ALREADY_PROCESSED",
      `This draft was already marked ${proposal.status} by another session. Refreshing queue.`
    );
  }

  try {
    const execResult = await executeProposalAction(adminClient, adminActor, proposal, options.overrideNote);
    const updated: HermesActionProposal = {
      ...proposal,
      status: "APPROVED",
      reviewed_at: nowIso,
      reviewed_by: adminActor.id,
      review_note: options.reviewNote?.trim() || "Approved by Directorate",
      execution_result: execResult,
      updated_at: nowIso,
    };
    const next = [...fb.items];
    next[idx] = updated;
    await writeFallbackQueue(adminClient, fb.adminId, fb.profileData, next);
    await adminClient.from("activity_log").insert({
      user_id: adminActor.id,
      action: "hermes_proposal_approved",
      entity: "hermes_action_queue",
      entity_id: proposalId,
      details: { action_type: proposal.action_type, title: proposal.title, execResult },
    });
    return { proposal: updated, execution_result: execResult };
  } catch (execErr) {
    const errMsg = execErr instanceof Error ? execErr.message : "Execution failed";
    const failedItem: HermesActionProposal = {
      ...proposal,
      status: "FAILED",
      reviewed_at: nowIso,
      reviewed_by: adminActor.id,
      review_note: errMsg.slice(0, 400),
      execution_result: { error: errMsg.slice(0, 400) },
      updated_at: nowIso,
    };
    const next = [...fb.items];
    next[idx] = failedItem;
    await writeFallbackQueue(adminClient, fb.adminId, fb.profileData, next);
    throw execErr;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. REJECT / DISMISS PROPOSAL
// ═════════════════════════════════════════════════════════════════════════════
export async function rejectHermesProposal(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  proposalId: string,
  reason = "Dismissed by Directorate"
): Promise<HermesActionProposal> {
  const nowIso = new Date().toISOString();
  const { data: sqlRow, error: sqlErr } = await adminClient
    .from("hermes_action_queue")
    .select("*")
    .eq("id", proposalId)
    .maybeSingle();

  if (!sqlErr) {
    if (!sqlRow) throw new AppError(404, "PROPOSAL_NOT_FOUND", "Draft proposal not found.");
    if ((sqlRow as HermesActionProposal).status !== "PENDING") {
      throw new AppError(409, "PROPOSAL_ALREADY_PROCESSED", "This draft has already been processed.");
    }
    const { data: updated } = await adminClient
      .from("hermes_action_queue")
      .update({
        status: "REJECTED",
        reviewed_at: nowIso,
        reviewed_by: adminActor.id,
        review_note: scrubProposalText(reason, 400),
        updated_at: nowIso,
      })
      .eq("id", proposalId)
      .eq("status", "PENDING")
      .select("*")
      .maybeSingle();
    if (!updated) throw new AppError(409, "PROPOSAL_ALREADY_PROCESSED", "Draft was already processed concurrently.");

    await adminClient.from("activity_log").insert({
      user_id: adminActor.id,
      action: "hermes_proposal_rejected",
      entity: "hermes_action_queue",
      entity_id: proposalId,
      details: { reason: scrubProposalText(reason, 200) },
    });
    return updated as HermesActionProposal;
  }

  if (!isMissingQueueTableError(sqlErr)) {
    throw new AppError(500, "QUEUE_REJECT_FAILED", sqlErr.message);
  }

  const fb = await readFallbackQueue(adminClient);
  const idx = fb.items.findIndex((i) => i.id === proposalId);
  if (idx === -1) throw new AppError(404, "PROPOSAL_NOT_FOUND", "Draft proposal not found.");
  if (fb.items[idx].status !== "PENDING") {
    throw new AppError(409, "PROPOSAL_ALREADY_PROCESSED", "This draft has already been processed.");
  }
  const updated: HermesActionProposal = {
    ...fb.items[idx],
    status: "REJECTED",
    reviewed_at: nowIso,
    reviewed_by: adminActor.id,
    review_note: scrubProposalText(reason, 400),
    updated_at: nowIso,
  };
  const next = [...fb.items];
  next[idx] = updated;
  await writeFallbackQueue(adminClient, fb.adminId, fb.profileData, next);
  return updated;
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. BATCH APPROVE SELECTED PROPOSALS (Built for 1k–10k Scale Velocity!)
// ═════════════════════════════════════════════════════════════════════════════
export async function batchApproveHermesProposals(
  adminClient: SupabaseClient,
  adminActor: VerifiedActor,
  proposalIds: string[]
) {
  const results: Array<{ id: string; status: "approved" | "conflict_skipped" | "failed"; message?: string }> = [];
  let approvedCount = 0;
  let conflictSkippedCount = 0;
  let failedCount = 0;

  for (const id of Array.from(new Set(proposalIds))) {
    try {
      await approveHermesProposal(adminClient, adminActor, id, { reviewNote: "Batch approved by Directorate" });
      approvedCount++;
      results.push({ id, status: "approved" });
    } catch (err) {
      if (err instanceof AppError && err.status === 409) {
        conflictSkippedCount++;
        results.push({ id, status: "conflict_skipped", message: err.message });
      } else {
        failedCount++;
        results.push({ id, status: "failed", message: err instanceof Error ? err.message : "Failed" });
      }
    }
  }

  return {
    approved_count: approvedCount,
    conflict_skipped_count: conflictSkippedCount,
    failed_count: failedCount,
    results,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 6. 1-CLICK DETERMINISTIC MORNING DRAFT GENERATOR (Works Even Without External PC!)
// Scans live unassigned ventures + >48h overdue consultations and stages clean
// 1-click approval cards in Area 14.
// ═════════════════════════════════════════════════════════════════════════════
export async function generateDeterministicMorningQueue(adminClient: SupabaseClient) {
  const [attention, overdue] = await Promise.all([
    listAspirantsNeedingAttention(adminClient),
    getOverdueConsultationExcerpts(adminClient, 48),
  ]);

  let createdCount = 0;
  let deduplicatedCount = 0;

  // 1. Draft Top #1 Guide match for up to 15 unassigned founders
  const unassigned = attention.items.filter((i) => i.reasons.includes("no_guide")).slice(0, 15);
  for (const asp of unassigned) {
    const matchRes = await findMentorCandidatesForAspirant(adminClient, asp.aspirant_id, "guide");
    const topGuide = matchRes?.candidates[0];
    if (!topGuide) continue;
    const res = await proposeHermesAdminAction(
      adminClient,
      {
        action_type: "ASSIGN_GUIDE",
        priority: "HIGH",
        confidence_score: topGuide.fit_score,
        title: `Assign Guide ${topGuide.display_name} -> ${asp.display_name}`,
        rationale: `${asp.display_name} (${asp.business_name}, ${asp.district}) currently has no Dedicated Guide. ${topGuide.display_name} ranks #1 with Fit ${topGuide.fit_score}/100 and ${topGuide.active_caseload} active cases.`,
        evidence: topGuide.evidence.slice(0, 4),
        payload: {
          aspirant_id: asp.aspirant_id,
          mentor_id: topGuide.mentor_id,
          aspirant_name: asp.display_name,
          mentor_name: topGuide.display_name,
          mode: "replace",
          expected_existing_ids: [],
          fit_score: topGuide.fit_score,
          notes: `Auto-drafted #1 Guide Match (Fit ${topGuide.fit_score}/100): ${topGuide.evidence.slice(0, 2).join("; ")}`,
        },
      },
      "fulcrum_morning_autopilot"
    );
    if (res.deduplicated) deduplicatedCount++;
    else createdCount++;
  }

  // 2. Draft polite Mentor Nudges for up to 15 overdue (>48h) consultations that have an assigned mentor & weren't nudged recently
  const overdueToNudge = overdue.items
    .filter((t) => Boolean(t.assigned_mentor_id) && !t.recently_nudged_at)
    .slice(0, 15);

  for (const tk of overdueToNudge) {
    const res = await proposeHermesAdminAction(
      adminClient,
      {
        action_type: "NUDGE_MENTOR",
        priority: tk.hours_since_update >= 96 ? "HIGH" : "MEDIUM",
        confidence_score: 92,
        title: `Nudge ${tk.assigned_mentor_name} on "${tk.subject}" (${tk.hours_since_update}h waiting)`,
        rationale: `Consultation with ${tk.aspirant_name} (${tk.district}) has been open for ${tk.hours_since_update} hours without recent follow-up.`,
        evidence: [
          `Stalled ${tk.hours_since_update}h (threshold >=48h)`,
          `Target: ${tk.target_role.toUpperCase()} · ${tk.assigned_mentor_name}`,
          `6h duplicate-nudge cooldown enforced`,
        ],
        payload: {
          ticket_id: tk.id,
          subject: tk.subject,
          mentor_name: tk.assigned_mentor_name,
          custom_message: `Friendly Directorate check-in: "${tk.subject}" with ${tk.aspirant_name} has been waiting ${tk.hours_since_update}h. Please reply or mark resolved if already handled offline.`,
        },
      },
      "fulcrum_morning_autopilot"
    );
    if (res.deduplicated) deduplicatedCount++;
    else createdCount++;
  }

  return {
    generated_at: new Date().toISOString(),
    created_count: createdCount,
    deduplicated_count: deduplicatedCount,
    total_drafted: createdCount + deduplicatedCount,
  };
}
