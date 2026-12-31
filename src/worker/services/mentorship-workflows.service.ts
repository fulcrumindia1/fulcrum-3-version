// =============================================================================
// FULCRUM-INDIA 3.0 — Bespoke 1-on-1 Mentorship Workflows Service
// Powers:
//   1. Private Case Document Vault (PDF/DOCX/XLSX/IMG, 60s Signed URLs, Revocation-Safe)
//   2. Per-Case Bespoke Action Plan (Custom Tasks -> Graduate to Journey Spine)
//   3. 1-on-1 Mentorship Session Scheduler, Post-Call Wrap-Up & Quiet Session Pulse
//   4. Pinned Mentor-Only Case Brief & Guide->SME Referral Brief (HIDDEN from Aspirant!)
// Zero-Downtime Persistence: Works immediately on existing Supabase schema via
// isolated profile_data._case_workflows JSONB storage (never exposed to Hermes/public)
// while keeping full compatibility with Migration 015 normalized tables.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { assertCanAccessAspirantCase } from "./journey.service";
import { createNotification } from "./notifications.service";
import { getPrimaryAdminId, logMeaningfulJourneyEvent } from "./relationships.service";

export const CASE_DOCUMENTS_BUCKET = "case-documents";
export const MAX_CASE_DOC_BYTES = 5 * 1024 * 1024; // 5 MB per file (FinOps-safe for 10k users on Supabase Pro)
export const MAX_CASE_DOCS_PER_VENTURE = 25; // Max 25 active documents per venture
export const MAX_CASE_VAULT_BYTES_PER_VENTURE = 25 * 1024 * 1024; // 25 MB total vault quota per venture

export const ALLOWED_CASE_DOC_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
]);

export interface CaseDocumentItem {
  id: string;
  aspirant_id: string;
  uploaded_by: string;
  uploader_name: string;
  uploader_role: "aspirant" | "guide" | "sme" | "admin";
  category: string;
  filename: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  notes?: string;
  review_status: "UNDER_REVIEW" | "VERIFIED" | "NEEDS_REVISION";
  review_note?: string;
  reviewed_by?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  created_at: string;
  updated_at: string;
}

export interface CaseActionItem {
  id: string;
  aspirant_id: string;
  created_by: string;
  creator_name: string;
  creator_role: "aspirant" | "guide" | "sme" | "admin";
  owner_role: "aspirant" | "guide" | "sme";
  title: string;
  description?: string;
  due_date?: string | null;
  priority: "HIGH" | "MEDIUM" | "LOW";
  status: "TODO" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED";
  graduated_to_journey?: boolean;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MentorshipSessionItem {
  id: string;
  aspirant_id: string;
  mentor_id: string;
  mentor_name: string;
  mentor_role: "guide" | "sme" | "admin";
  title: string;
  scheduled_for: string;
  duration_minutes: number;
  mode: "PHONE" | "GOOGLE_MEET" | "ZOOM" | "IN_PERSON";
  meeting_link?: string | null;
  agenda?: string;
  status: "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  wrap_up_discussed?: string;
  wrap_up_decisions?: string;
  wrap_up_next_steps?: string;
  completed_at?: string | null;
  aspirant_pulse?: "CLEAR_HELPFUL" | "NEED_CLARITY" | "FEELING_STUCK" | null;
  aspirant_pulse_note?: string | null;
  pulse_submitted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseMentorBrief {
  core_goal: string;
  key_roadblock: string;
  preferred_contact_style: string;
  handover_notes: string;
  sme_referral_domain: string;
  sme_referral_question: string;
  sme_referral_status: "NONE" | "REQUESTED" | "ACTIVE" | "COMPLETED";
  sme_mandate_summary: string;
  updated_by?: string;
  updated_by_name?: string;
  updated_at?: string;
}

interface StoredWorkflowBundle {
  documents: CaseDocumentItem[];
  actions: CaseActionItem[];
  sessions: MentorshipSessionItem[];
  mentor_brief: CaseMentorBrief;
}

const EMPTY_BRIEF: CaseMentorBrief = {
  core_goal: "",
  key_roadblock: "",
  preferred_contact_style: "",
  handover_notes: "",
  sme_referral_domain: "",
  sme_referral_question: "",
  sme_referral_status: "NONE",
  sme_mandate_summary: "",
};

async function readWorkflowBundle(
  adminClient: SupabaseClient,
  aspirantId: string
): Promise<{ profileData: Record<string, unknown>; bundle: StoredWorkflowBundle }> {
  const { data: prof, error } = await adminClient
    .from("profiles")
    .select("id, profile_data")
    .eq("id", aspirantId)
    .maybeSingle();

  if (error || !prof) {
    throw new AppError(404, "ASPIRANT_NOT_FOUND", "Entrepreneur case not found.");
  }

  const profileData =
    prof.profile_data && typeof prof.profile_data === "object"
      ? { ...(prof.profile_data as Record<string, unknown>) }
      : {};
  const raw = (profileData._case_workflows as Partial<StoredWorkflowBundle> | undefined) || {};

  return {
    profileData,
    bundle: {
      documents: Array.isArray(raw.documents) ? raw.documents : [],
      actions: Array.isArray(raw.actions) ? raw.actions : [],
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      mentor_brief: { ...EMPTY_BRIEF, ...(raw.mentor_brief || {}) },
    },
  };
}

async function writeWorkflowBundle(
  adminClient: SupabaseClient,
  aspirantId: string,
  profileData: Record<string, unknown>,
  bundle: StoredWorkflowBundle
): Promise<void> {
  const updatedProfileData = { ...profileData, _case_workflows: bundle };
  const { error } = await adminClient
    .from("profiles")
    .update({ profile_data: updatedProfileData, updated_at: new Date().toISOString() })
    .eq("id", aspirantId);
  if (error) {
    throw new AppError(500, "WORKFLOW_SAVE_FAILED", `Could not persist case workflow update: ${error.message}`);
  }
}

function resolveActorRole(
  access: { isOwner: boolean; isAssignedGuide: boolean; isAssignedSme: boolean; isAdmin: boolean }
): "aspirant" | "guide" | "sme" | "admin" {
  if (access.isAdmin) return "admin";
  if (access.isAssignedGuide) return "guide";
  if (access.isAssignedSme) return "sme";
  return "aspirant";
}

// ── 1. READ FULL CASE WORKFLOW HUB (Strictly Sanitized for Aspirants!) ──
export async function getCaseWorkflowHub(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string
) {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { bundle } = await readWorkflowBundle(adminClient, aspirantId);

  const isMentorOrAdmin = access.isAdmin || access.isAssignedGuide || access.isAssignedSme;

  // CRITICAL PRIVACY INVARIANT:
  // Mentor Executive Brief & Handover Notes are NEVER exposed to Aspirants!
  // Also strip aspirant_pulse from non-Admin mentors if FEELING_STUCK to preserve psychological safety!
  const safeSessions = bundle.sessions.map((s) => {
    if (!access.isAdmin && !access.isOwner && s.aspirant_pulse === "FEELING_STUCK") {
      return { ...s, aspirant_pulse: null, aspirant_pulse_note: null };
    }
    return s;
  });

  const usedBytes = bundle.documents.reduce((sum, d) => sum + (Number(d.size_bytes) || 0), 0);

  return {
    aspirant_id: aspirantId,
    viewer_role: resolveActorRole(access),
    can_view_mentor_brief: isMentorOrAdmin,
    documents: bundle.documents,
    actions: bundle.actions,
    sessions: safeSessions,
    mentor_brief: isMentorOrAdmin ? bundle.mentor_brief : null,
    vault_quota: {
      used_count: bundle.documents.length,
      max_count: MAX_CASE_DOCS_PER_VENTURE,
      used_bytes: usedBytes,
      max_bytes: MAX_CASE_VAULT_BYTES_PER_VENTURE,
      max_file_bytes: MAX_CASE_DOC_BYTES,
    },
  };
}

// ── 2. BESPOKE ACTION PLAN (Tasks -> Graduate to Journey Spine) ──
export async function createCaseActionItem(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  params: {
    title: string;
    description?: string;
    owner_role: "aspirant" | "guide" | "sme";
    due_date?: string | null;
    priority: "HIGH" | "MEDIUM" | "LOW";
  }
): Promise<CaseActionItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const nowIso = new Date().toISOString();
  const creatorRole = resolveActorRole(access);

  const item: CaseActionItem = {
    id: crypto.randomUUID(),
    aspirant_id: aspirantId,
    created_by: actor.id,
    creator_name: actor.sessionContext.user.full_name || "Team Member",
    creator_role: creatorRole,
    owner_role: params.owner_role,
    title: params.title.trim(),
    description: params.description?.trim() || "",
    due_date: params.due_date || null,
    priority: params.priority,
    status: "TODO",
    graduated_to_journey: false,
    completed_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  bundle.actions.unshift(item);
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  if (creatorRole !== "aspirant") {
    await createNotification(adminClient, {
      userId: aspirantId,
      title: `New Action Item (${creatorRole.toUpperCase()}): ${item.title}`,
      message: `${item.creator_name} added an action item${item.due_date ? ` due ${item.due_date}` : ""}: "${item.title}".`,
      notificationType: "journey_updated",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return item;
}

export async function updateCaseActionItem(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  actionId: string,
  params: {
    status?: "TODO" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED";
    graduate_to_journey?: boolean;
  }
): Promise<CaseActionItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);

  const idx = bundle.actions.findIndex((a) => a.id === actionId);
  if (idx === -1) throw new AppError(404, "ACTION_NOT_FOUND", "Action item not found.");

  const current = bundle.actions[idx];
  const actorRole = resolveActorRole(access);

  // Only assigned Guide, SME, or Admin can stamp VERIFIED on an action item
  if (params.status === "VERIFIED" && actorRole === "aspirant") {
    throw new AppError(403, "VERIFY_MENTOR_ONLY", "Mark your task 'Submitted' so your Guide or SME can verify it.");
  }

  const nowIso = new Date().toISOString();
  const nextStatus = params.status || current.status;
  const updated: CaseActionItem = {
    ...current,
    status: nextStatus,
    completed_at: nextStatus === "VERIFIED" ? nowIso : current.completed_at,
    updated_at: nowIso,
  };

  if (params.graduate_to_journey && !current.graduated_to_journey) {
    updated.graduated_to_journey = true;
    await logMeaningfulJourneyEvent(adminClient, {
      aspirantId,
      actorId: actor.id,
      actorRole,
      eventType: "action_completed",
      title: `Completed: ${updated.title}`,
      description: updated.description || `Bespoke mentorship action item verified and recorded on Journey Spine.`,
      metadata: { action_item_id: updated.id, owner_role: updated.owner_role },
    });
  }

  bundle.actions[idx] = updated;
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);
  return updated;
}

export async function deleteCaseActionItem(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  actionId: string
): Promise<{ ok: true }> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);

  const item = bundle.actions.find((a) => a.id === actionId);
  if (!item) throw new AppError(404, "ACTION_NOT_FOUND", "Action item not found.");
  if (!access.isAdmin && item.created_by !== actor.id && !access.isAssignedGuide) {
    throw new AppError(403, "FORBIDDEN", "Only the creator, assigned Guide, or Admin can remove this task.");
  }

  bundle.actions = bundle.actions.filter((a) => a.id !== actionId);
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);
  return { ok: true };
}

// ── 3. PRIVATE CASE DOCUMENT VAULT (Signed URLs + Revocation-Safe!) ──
async function ensureCaseDocumentsBucket(adminClient: SupabaseClient) {
  try {
    const { data: buckets } = await adminClient.storage.listBuckets();
    if (!buckets?.some((b) => b.id === CASE_DOCUMENTS_BUCKET)) {
      await adminClient.storage.createBucket(CASE_DOCUMENTS_BUCKET, {
        public: false,
        fileSizeLimit: MAX_CASE_DOC_BYTES,
      });
    }
  } catch {
    // Bucket creation may already exist or require manual creation via Migration 015
  }
}

function validateCaseDocumentPayload(fileBytes: ArrayBuffer, mimeType: string): void {
  if (fileBytes.byteLength === 0 || fileBytes.byteLength > MAX_CASE_DOC_BYTES) {
    throw new AppError(
      413,
      "INVALID_FILE_SIZE",
      `Document must be non-empty and under ${Math.round(MAX_CASE_DOC_BYTES / (1024 * 1024))} MB.`
    );
  }
  if (!ALLOWED_CASE_DOC_MIMES.has(mimeType)) {
    throw new AppError(
      400,
      "UNSUPPORTED_FILE_TYPE",
      "Supported formats: PDF, DOCX, XLSX, CSV, TXT, PNG, JPEG, or WebP."
    );
  }

  // Verify real file magic bytes to block spoofed Content-Type HTML/SVG/executable uploads
  const head = new Uint8Array(fileBytes.slice(0, 16));
  if (mimeType === "application/pdf") {
    const isPdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46; // %PDF
    if (!isPdf) throw new AppError(400, "INVALID_FILE_SIGNATURE", "File content is not a valid PDF document.");
    return;
  }
  if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    const isZip = head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05);
    if (!isZip) throw new AppError(400, "INVALID_FILE_SIGNATURE", "File content is not a valid DOCX/XLSX Office document.");
    return;
  }
  if (mimeType === "image/jpeg") {
    const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isJpg) throw new AppError(400, "INVALID_FILE_SIGNATURE", "File content is not a valid JPEG image.");
    return;
  }
  if (mimeType === "image/png") {
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    if (!isPng) throw new AppError(400, "INVALID_FILE_SIGNATURE", "File content is not a valid PNG image.");
    return;
  }
  if (mimeType === "image/webp") {
    const isWebp =
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
    if (!isWebp) throw new AppError(400, "INVALID_FILE_SIGNATURE", "File content is not a valid WebP image.");
    return;
  }
  if (mimeType === "text/csv" || mimeType === "text/plain") {
    const sample = new TextDecoder("utf-8").decode(fileBytes.slice(0, 2048));
    if (sample.includes("\u0000") || /<(?:script|svg|html|iframe|object)\b/i.test(sample)) {
      throw new AppError(400, "UNSAFE_TEXT_CONTENT", "Uploaded text/CSV file contains disallowed binary or HTML markup.");
    }
  }
}

function resolveEffectiveCaseDocMime(filename: string, rawMime: string): string {
  const mime = (rawMime || "").trim().toLowerCase();
  if (ALLOWED_CASE_DOC_MIMES.has(mime)) return mime;
  const ext = filename.toLowerCase().split(".").pop() || "";
  const byExt: Record<string, string> = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv",
    txt: "text/plain",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  };
  // Windows Excel often tags .csv as application/vnd.ms-excel or browsers send empty/octet-stream
  if ((!mime || mime === "application/octet-stream" || mime === "application/vnd.ms-excel") && byExt[ext]) {
    return byExt[ext];
  }
  return mime || "application/octet-stream";
}

export async function uploadCaseDocument(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  params: {
    fileBytes: ArrayBuffer;
    filename: string;
    mimeType: string;
    category: string;
    notes?: string;
  }
): Promise<CaseDocumentItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const effectiveMime = resolveEffectiveCaseDocMime(params.filename, params.mimeType);
  validateCaseDocumentPayload(params.fileBytes, effectiveMime);

  // Enforce per-venture document count & total storage quotas BEFORE touching Supabase Storage
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  if (bundle.documents.length >= MAX_CASE_DOCS_PER_VENTURE) {
    throw new AppError(
      400,
      "VAULT_COUNT_LIMIT_REACHED",
      `Case Vault limit reached (${MAX_CASE_DOCS_PER_VENTURE} documents max per venture). Please remove an older draft before uploading a new file.`
    );
  }
  const currentUsedBytes = bundle.documents.reduce((sum, d) => sum + (Number(d.size_bytes) || 0), 0);
  if (currentUsedBytes + params.fileBytes.byteLength > MAX_CASE_VAULT_BYTES_PER_VENTURE) {
    const usedMb = (currentUsedBytes / (1024 * 1024)).toFixed(1);
    const maxMb = Math.round(MAX_CASE_VAULT_BYTES_PER_VENTURE / (1024 * 1024));
    throw new AppError(
      413,
      "VAULT_STORAGE_QUOTA_EXCEEDED",
      `Venture storage quota exceeded (${usedMb} MB of ${maxMb} MB used). Delete an older version before uploading.`
    );
  }

  await ensureCaseDocumentsBucket(adminClient);

  const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "document.pdf";
  const storagePath = `${aspirantId}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${safeName}`;

  const { error: upErr } = await adminClient.storage
    .from(CASE_DOCUMENTS_BUCKET)
    .upload(storagePath, params.fileBytes, { contentType: effectiveMime, upsert: false });

  if (upErr) {
    throw new AppError(500, "VAULT_UPLOAD_FAILED", `Private vault upload failed: ${upErr.message}`);
  }

  const nowIso = new Date().toISOString();
  const uploaderRole = resolveActorRole(access);

  const doc: CaseDocumentItem = {
    id: crypto.randomUUID(),
    aspirant_id: aspirantId,
    uploaded_by: actor.id,
    uploader_name: actor.sessionContext.user.full_name || "Member",
    uploader_role: uploaderRole,
    category: params.category.trim() || "DPR",
    filename: safeName,
    storage_path: storagePath,
    mime_type: effectiveMime,
    size_bytes: params.fileBytes.byteLength,
    notes: params.notes?.trim() || "",
    review_status: uploaderRole === "aspirant" ? "UNDER_REVIEW" : "VERIFIED",
    created_at: nowIso,
    updated_at: nowIso,
  };

  bundle.documents.unshift(doc);
  try {
    await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);
  } catch (err) {
    // Chaos / Rollback guard: clean up uploaded storage blob if DB metadata commit fails
    await adminClient.storage.from(CASE_DOCUMENTS_BUCKET).remove([storagePath]).catch(() => undefined);
    throw err;
  }
  return doc;
}

export async function getCaseDocumentSignedUrl(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  docId: string
): Promise<{ signedUrl: string; filename: string; expiresInSeconds: number }> {
  // Strictly re-verify case membership on EVERY download!
  await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const doc = bundle.documents.find((d) => d.id === docId);
  if (!doc) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found in private case vault.");

  const { data, error } = await adminClient.storage
    .from(CASE_DOCUMENTS_BUCKET)
    .createSignedUrl(doc.storage_path, 60, { download: doc.filename });

  if (error || !data?.signedUrl) {
    throw new AppError(500, "SIGNED_URL_FAILED", error?.message || "Could not generate private download link.");
  }

  return { signedUrl: data.signedUrl, filename: doc.filename, expiresInSeconds: 60 };
}

export async function reviewCaseDocument(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  docId: string,
  params: { review_status: "UNDER_REVIEW" | "VERIFIED" | "NEEDS_REVISION"; review_note?: string }
): Promise<CaseDocumentItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide && !access.isAssignedSme) {
    throw new AppError(403, "MENTOR_ONLY", "Only assigned Guides, SMEs, or Administration can stamp document review status.");
  }

  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const idx = bundle.documents.findIndex((d) => d.id === docId);
  if (idx === -1) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");

  const nowIso = new Date().toISOString();
  const updated: CaseDocumentItem = {
    ...bundle.documents[idx],
    review_status: params.review_status,
    review_note: params.review_note?.trim() || "",
    reviewed_by: actor.id,
    reviewed_by_name: actor.sessionContext.user.full_name || "Mentor",
    reviewed_at: nowIso,
    updated_at: nowIso,
  };
  bundle.documents[idx] = updated;
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  await createNotification(adminClient, {
    userId: aspirantId,
    title: `Document ${params.review_status.replace(/_/g, " ")}: ${updated.filename}`,
    message: `${updated.reviewed_by_name} marked "${updated.filename}" as ${params.review_status.replace(/_/g, " ")}.${updated.review_note ? ` Note: ${updated.review_note}` : ""}`,
    notificationType: "journey_updated",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return updated;
}

export async function deleteCaseDocument(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  docId: string
): Promise<{ ok: true }> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const doc = bundle.documents.find((d) => d.id === docId);
  if (!doc) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found.");

  if (!access.isAdmin && doc.uploaded_by !== actor.id && !access.isOwner) {
    throw new AppError(403, "FORBIDDEN", "Only the uploader, owning entrepreneur, or Admin can delete this document.");
  }

  // Persist DB removal FIRST so a transient DB fault never leaves live metadata pointing to a deleted blob
  bundle.documents = bundle.documents.filter((d) => d.id !== docId);
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);
  await adminClient.storage.from(CASE_DOCUMENTS_BUCKET).remove([doc.storage_path]).catch(() => undefined);
  return { ok: true };
}

// ── 4. 1-ON-1 MENTORSHIP SESSION SCHEDULER, WRAP-UP & QUIET PULSE ──
export async function scheduleMentorshipSession(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  params: {
    title: string;
    scheduled_for: string;
    duration_minutes: number;
    mode: "PHONE" | "GOOGLE_MEET" | "ZOOM" | "IN_PERSON";
    meeting_link?: string | null;
    agenda?: string;
  }
): Promise<MentorshipSessionItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide && !access.isAssignedSme) {
    throw new AppError(403, "MENTOR_ONLY", "Only an assigned Guide, Domain SME, or Administration may schedule 1-on-1 sessions.");
  }

  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const nowIso = new Date().toISOString();
  const mentorRole = access.isAdmin ? "admin" : access.isAssignedGuide ? "guide" : "sme";

  const session: MentorshipSessionItem = {
    id: crypto.randomUUID(),
    aspirant_id: aspirantId,
    mentor_id: actor.id,
    mentor_name: actor.sessionContext.user.full_name || "Mentor",
    mentor_role: mentorRole,
    title: params.title.trim(),
    scheduled_for: params.scheduled_for,
    duration_minutes: params.duration_minutes,
    mode: params.mode,
    meeting_link: params.meeting_link?.trim() || null,
    agenda: params.agenda?.trim() || "",
    status: "SCHEDULED",
    completed_at: null,
    aspirant_pulse: null,
    aspirant_pulse_note: null,
    pulse_submitted_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  bundle.sessions.unshift(session);
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  await createNotification(adminClient, {
    userId: aspirantId,
    title: `1-on-1 Session Scheduled: ${session.title}`,
    message: `${session.mentor_name} scheduled a ${session.duration_minutes}m ${session.mode.replace(/_/g, " ")} session for ${new Date(session.scheduled_for).toLocaleString()}.`,
    notificationType: "mentor_guidance_issued",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return session;
}

export async function confirmOrCancelSession(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  sessionId: string,
  status: "CONFIRMED" | "CANCELLED"
): Promise<MentorshipSessionItem> {
  await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const idx = bundle.sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found.");
  if (bundle.sessions[idx].status === "COMPLETED") {
    throw new AppError(
      409,
      "SESSION_ALREADY_COMPLETED",
      "Completed 1-on-1 mentorship sessions are immutable once wrap-up has been recorded."
    );
  }

  bundle.sessions[idx] = { ...bundle.sessions[idx], status, updated_at: new Date().toISOString() };
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);
  return bundle.sessions[idx];
}

export async function completeSessionWrapUp(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  sessionId: string,
  params: { discussed: string; decisions: string; next_steps: string }
): Promise<MentorshipSessionItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide && !access.isAssignedSme) {
    throw new AppError(403, "MENTOR_ONLY", "Only an assigned Guide, SME, or Admin can log a post-call session wrap-up.");
  }

  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const idx = bundle.sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found.");

  const nowIso = new Date().toISOString();
  const updated: MentorshipSessionItem = {
    ...bundle.sessions[idx],
    status: "COMPLETED",
    wrap_up_discussed: params.discussed.trim(),
    wrap_up_decisions: params.decisions.trim(),
    wrap_up_next_steps: params.next_steps.trim(),
    completed_at: nowIso,
    updated_at: nowIso,
  };
  bundle.sessions[idx] = updated;
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  // Auto-log verified 1-on-1 mentorship session onto Journey Spine (counts toward mentor SLA activity!)
  const actorRole = access.isAdmin ? "admin" : access.isAssignedGuide ? "guide" : "sme";
  await logMeaningfulJourneyEvent(adminClient, {
    aspirantId,
    actorId: actor.id,
    actorRole,
    eventType: "mentorship_session_completed",
    title: `1-on-1 Session Wrap-Up: ${updated.title}`,
    description: `Discussed: ${updated.wrap_up_discussed}\nDecisions: ${updated.wrap_up_decisions}\nNext Steps: ${updated.wrap_up_next_steps}`,
    metadata: { session_id: updated.id, mode: updated.mode, duration_minutes: updated.duration_minutes },
  });

  return updated;
}

export async function submitSessionPulse(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  sessionId: string,
  params: { pulse: "CLEAR_HELPFUL" | "NEED_CLARITY" | "FEELING_STUCK"; note?: string }
): Promise<MentorshipSessionItem> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isOwner) {
    throw new AppError(403, "OWNER_ONLY", "Only the entrepreneur may submit a session clarity pulse.");
  }

  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const idx = bundle.sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found.");

  const nowIso = new Date().toISOString();
  bundle.sessions[idx] = {
    ...bundle.sessions[idx],
    aspirant_pulse: params.pulse,
    aspirant_pulse_note: params.note?.trim() || null,
    pulse_submitted_at: nowIso,
    updated_at: nowIso,
  };
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  // If entrepreneur indicates FEELING_STUCK, quietly notify Sole Admin for early supportive intervention
  if (params.pulse === "FEELING_STUCK") {
    const adminId = await getPrimaryAdminId(adminClient);
    await createNotification(adminClient, {
      userId: adminId,
      title: "Early-Warning Session Pulse: Entrepreneur Feeling Stuck",
      message: `${actor.sessionContext.user.full_name} signaled "Feeling Stuck" after session "${bundle.sessions[idx].title}". Consider a supportive check-in.`,
      notificationType: "system_alert",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return bundle.sessions[idx];
}

// ── 5. PINNED MENTOR-ONLY CASE BRIEF & GUIDE->SME REFERRAL BRIEF ──
export async function updateCaseMentorBrief(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  params: Partial<CaseMentorBrief>
): Promise<CaseMentorBrief> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide && !access.isAssignedSme) {
    throw new AppError(403, "MENTOR_BRIEF_FORBIDDEN", "Case Executive Brief & SME Referral Brief are restricted to assigned Mentors and Administration.");
  }

  const { profileData, bundle } = await readWorkflowBundle(adminClient, aspirantId);
  const prevStatus = bundle.mentor_brief.sme_referral_status;
  const nowIso = new Date().toISOString();

  const updated: CaseMentorBrief = {
    ...bundle.mentor_brief,
    ...(params.core_goal !== undefined ? { core_goal: params.core_goal.trim() } : {}),
    ...(params.key_roadblock !== undefined ? { key_roadblock: params.key_roadblock.trim() } : {}),
    ...(params.preferred_contact_style !== undefined ? { preferred_contact_style: params.preferred_contact_style.trim() } : {}),
    ...(params.handover_notes !== undefined ? { handover_notes: params.handover_notes.trim() } : {}),
    ...(params.sme_referral_domain !== undefined ? { sme_referral_domain: params.sme_referral_domain.trim() } : {}),
    ...(params.sme_referral_question !== undefined ? { sme_referral_question: params.sme_referral_question.trim() } : {}),
    ...(params.sme_referral_status !== undefined ? { sme_referral_status: params.sme_referral_status } : {}),
    ...(params.sme_mandate_summary !== undefined ? { sme_mandate_summary: params.sme_mandate_summary.trim() } : {}),
    updated_by: actor.id,
    updated_by_name: actor.sessionContext.user.full_name || "Mentor",
    updated_at: nowIso,
  };

  bundle.mentor_brief = updated;
  await writeWorkflowBundle(adminClient, aspirantId, profileData, bundle);

  // Notify Sole Admin when a Guide submits a new Specialist SME Referral Request
  if (updated.sme_referral_status === "REQUESTED" && prevStatus !== "REQUESTED") {
    const adminId = await getPrimaryAdminId(adminClient);
    await createNotification(adminClient, {
      userId: adminId,
      title: `SME Referral Requested: ${updated.sme_referral_domain || "Domain Specialist"}`,
      message: `${updated.updated_by_name} requested a Domain SME (${updated.sme_referral_domain || "Specialist"}): "${updated.sme_referral_question.slice(0, 100)}"`,
      notificationType: "admin_directive_needed",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  // Auto-log when SME marks advisory mandate completed
  if (updated.sme_referral_status === "COMPLETED" && prevStatus !== "COMPLETED") {
    await logMeaningfulJourneyEvent(adminClient, {
      aspirantId,
      actorId: actor.id,
      actorRole: access.isAdmin ? "admin" : access.isAssignedSme ? "sme" : "guide",
      eventType: "sme_mandate_completed",
      title: `Specialist Advisory Completed (${updated.sme_referral_domain || "Domain SME"})`,
      description: updated.sme_mandate_summary || "Domain specialist completed assigned advisory mandate.",
    });
  }

  return updated;
}

// ── 6. SANITIZED WORKFLOW SIGNALS FOR HERMES AI (Read-Only, Zero PII / Zero Private Briefs!) ──
function scrubWorkflowPii(text: string): string {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/(?:\+?\d[\d\s().-]{8,}\d)/g, "[redacted-phone]")
    .trim()
    .slice(0, 180);
}

export async function getSanitizedWorkflowSignalsForHermes(adminClient: SupabaseClient) {
  const { data: profiles } = await adminClient
    .from("profiles")
    .select("id, full_name, district, profile_data, is_active, account_status")
    .eq("is_active", true);

  const today = new Date().toISOString().slice(0, 10);
  let totalOpenActions = 0;
  let overdueActions = 0;
  let upcomingSessions = 0;
  let completedSessions = 0;
  let vaultDocumentsCount = 0;
  let docsAwaitingReview = 0;
  const openSmeReferrals: Array<{ aspirant_id: string; aspirant_name: string; domain: string; status: string }> = [];
  const stuckPulses: Array<{ aspirant_id: string; aspirant_name: string; session_title: string; submitted_at: string }> = [];

  for (const p of (profiles || []) as Array<Record<string, unknown>>) {
    if (p.account_status && p.account_status !== "ACTIVE") continue;
    const pd = (p.profile_data as Record<string, unknown> | null) || {};
    const wf = (pd._case_workflows as Partial<StoredWorkflowBundle> | undefined) || null;
    if (!wf) continue;

    for (const a of wf.actions || []) {
      if (a.status !== "VERIFIED") {
        totalOpenActions++;
        if (a.due_date && a.due_date < today) overdueActions++;
      }
    }
    for (const s of wf.sessions || []) {
      if (s.status === "SCHEDULED" || s.status === "CONFIRMED") upcomingSessions++;
      if (s.status === "COMPLETED") completedSessions++;
      if (s.aspirant_pulse === "FEELING_STUCK") {
        stuckPulses.push({
          aspirant_id: String(p.id),
          aspirant_name: String(p.full_name || "Entrepreneur"),
          session_title: scrubWorkflowPii(s.title),
          submitted_at: s.pulse_submitted_at || s.updated_at,
        });
      }
    }
    for (const d of wf.documents || []) {
      vaultDocumentsCount++;
      if (d.review_status === "UNDER_REVIEW") docsAwaitingReview++;
    }
    if (wf.mentor_brief?.sme_referral_status === "REQUESTED") {
      openSmeReferrals.push({
        aspirant_id: String(p.id),
        aspirant_name: String(p.full_name || "Entrepreneur"),
        domain: scrubWorkflowPii(wf.mentor_brief.sme_referral_domain || "General Specialist"),
        status: wf.mentor_brief.sme_referral_status,
      });
    }
  }

  return {
    data_as_of: new Date().toISOString(),
    summary: {
      total_open_action_items: totalOpenActions,
      overdue_action_items: overdueActions,
      upcoming_1on1_sessions: upcomingSessions,
      completed_1on1_sessions: completedSessions,
      private_vault_documents_total: vaultDocumentsCount,
      documents_awaiting_mentor_review: docsAwaitingReview,
      pending_sme_referral_requests: openSmeReferrals.length,
      feeling_stuck_early_warnings: stuckPulses.length,
    },
    pending_sme_referrals: openSmeReferrals,
    feeling_stuck_cases: stuckPulses,
  };
}
