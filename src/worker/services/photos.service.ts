// =============================================================================
// FULCRUM-INDIA 3.0 — Private Photo Storage & Signed URL Isolation Service
// Behavioral parity with services/aspirant_photos.py & services/professional_photos.py
// CRITICAL PRIVACY RULES:
// - Neither bucket is EVER public. Signed URLs expire in 300s (aspirant) / 900s (mentor).
// - Aspirant photos: visible ONLY to Self, Sole Admin, or Active+NDA Assigned Mentors.
// - Professional headshots: visible ONLY to Self (Guide/SME) or Sole Admin — STRICTLY
//   DENIED to Aspirants and other mentors!
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_CONSTRAINTS, STORAGE_BUCKETS } from "@shared/constants/taxonomy";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { extractGuideIds, extractSmeIds } from "./relationships.service";

export async function canViewAspirantPhoto(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string
): Promise<boolean> {
  if (actor.id === aspirantId) return true;
  if (actor.isSoleAdmin) return true;

  const hasActiveGuide = actor.activeRoles.includes("guide") && actor.ndaAcceptedGuide;
  const hasActiveSme = actor.activeRoles.includes("sme") && actor.ndaAcceptedSme;
  if (!hasActiveGuide && !hasActiveSme) return false;

  const { data: rel } = await adminClient
    .from("relationships")
    .select("guide_id, guide_ids, sme_id, sme_ids, status")
    .eq("aspirant_id", aspirantId)
    .eq("status", "active")
    .maybeSingle();

  if (!rel) return false;
  if (hasActiveGuide && extractGuideIds(rel).includes(actor.id)) return true;
  if (hasActiveSme && extractSmeIds(rel).includes(actor.id)) return true;
  return false;
}

export function canViewProfessionalPhoto(actor: VerifiedActor, subjectUserId: string): boolean {
  if (actor.isSoleAdmin) return true;
  if (
    actor.id === subjectUserId &&
    (actor.activeRoles.includes("guide") ||
      actor.activeRoles.includes("sme") ||
      actor.pendingNdaRoles.includes("guide") ||
      actor.pendingNdaRoles.includes("sme"))
  ) {
    return true;
  }
  return false;
}

export async function getAspirantPhotoSignedUrl(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string
): Promise<{ signedUrl: string | null; metadata: Record<string, unknown> | null }> {
  const allowed = await canViewAspirantPhoto(adminClient, actor, aspirantId);
  if (!allowed) {
    throw new AppError(403, "PHOTO_ACCESS_DENIED", "Unauthorized: You are not permitted to view this entrepreneur's photograph.");
  }

  const { data: row } = await adminClient
    .from("aspirant_photos")
    .select("*")
    .eq("user_id", aspirantId)
    .maybeSingle();

  if (!row) return { signedUrl: null, metadata: null };

  const bucket = row.storage_bucket || STORAGE_BUCKETS.ASPIRANT_PHOTOS;
  const { data: signed, error } = await adminClient.storage
    .from(bucket)
    .createSignedUrl(row.storage_path, PHOTO_CONSTRAINTS.ASPIRANT_SIGNED_URL_TTL);

  if (error) return { signedUrl: null, metadata: row };
  return { signedUrl: signed.signedUrl, metadata: row };
}

export async function uploadAspirantPhoto(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  fileBytes: ArrayBuffer,
  contentType: string
): Promise<{ signedUrl: string | null; storagePath: string }> {
  if (actor.id !== aspirantId && !actor.isSoleAdmin) {
    throw new AppError(403, "PHOTO_UPLOAD_DENIED", "You can only upload your own profile photograph.");
  }

  // Enforce compressed stored ceiling (250 KB) so even direct API calls cannot store multi-MB raw photos
  validatePhotoPayload(fileBytes, contentType, 250 * 1024);

  const ext = contentType === "image/webp" ? "webp" : contentType === "image/png" ? "png" : "jpg";
  const storagePath = `${aspirantId}/avatar_${Date.now()}.${ext}`;

  // Clean up old file if present
  const { data: existing } = await adminClient
    .from("aspirant_photos")
    .select("storage_path")
    .eq("user_id", aspirantId)
    .maybeSingle();

  const { error: upErr } = await adminClient.storage
    .from(STORAGE_BUCKETS.ASPIRANT_PHOTOS)
    .upload(storagePath, fileBytes, { contentType, upsert: true });
  if (upErr) throw new AppError(500, "STORAGE_UPLOAD_FAILED", upErr.message);

  if (existing?.storage_path && existing.storage_path !== storagePath) {
    await adminClient.storage.from(STORAGE_BUCKETS.ASPIRANT_PHOTOS).remove([existing.storage_path]);
  }

  const nowIso = new Date().toISOString();
  await adminClient.from("aspirant_photos").upsert(
    {
      user_id: aspirantId,
      storage_bucket: STORAGE_BUCKETS.ASPIRANT_PHOTOS,
      storage_path: storagePath,
      content_type: contentType,
      file_size_bytes: fileBytes.byteLength,
      width: PHOTO_CONSTRAINTS.TARGET_DIMENSION,
      height: PHOTO_CONSTRAINTS.TARGET_DIMENSION,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  const { data: signed } = await adminClient.storage
    .from(STORAGE_BUCKETS.ASPIRANT_PHOTOS)
    .createSignedUrl(storagePath, PHOTO_CONSTRAINTS.ASPIRANT_SIGNED_URL_TTL);

  return { signedUrl: signed?.signedUrl ?? null, storagePath };
}

export async function deleteAspirantPhoto(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string
): Promise<{ ok: true }> {
  if (actor.id !== aspirantId && !actor.isSoleAdmin) {
    throw new AppError(403, "PHOTO_DELETE_DENIED", "You can only delete your own profile photograph.");
  }
  const { data: existing } = await adminClient
    .from("aspirant_photos")
    .select("storage_path")
    .eq("user_id", aspirantId)
    .maybeSingle();

  if (existing?.storage_path) {
    await adminClient.storage.from(STORAGE_BUCKETS.ASPIRANT_PHOTOS).remove([existing.storage_path]);
  }
  await adminClient.from("aspirant_photos").delete().eq("user_id", aspirantId);
  return { ok: true };
}

export async function getProfessionalPhotoSignedUrl(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  subjectUserId: string
): Promise<{ signedUrl: string | null; metadata: Record<string, unknown> | null }> {
  if (!canViewProfessionalPhoto(actor, subjectUserId)) {
    throw new AppError(
      403,
      "PROFESSIONAL_PHOTO_DENIED",
      "Unauthorized: Professional photographs are private to the Guide/SME and Platform Administration."
    );
  }

  const { data: row } = await adminClient
    .from("professional_photos")
    .select("*")
    .eq("user_id", subjectUserId)
    .maybeSingle();
  if (!row) return { signedUrl: null, metadata: null };

  const bucket = row.storage_bucket || STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS;
  const { data: signed } = await adminClient.storage
    .from(bucket)
    .createSignedUrl(row.storage_path, PHOTO_CONSTRAINTS.PROFESSIONAL_SIGNED_URL_TTL);
  return { signedUrl: signed?.signedUrl ?? null, metadata: row };
}

export async function uploadProfessionalPhoto(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  subjectUserId: string,
  fileBytes: ArrayBuffer,
  contentType: string
): Promise<{ signedUrl: string | null; storagePath: string }> {
  if (!canViewProfessionalPhoto(actor, subjectUserId)) {
    throw new AppError(403, "PROFESSIONAL_PHOTO_DENIED", "Unauthorized to manage this professional photograph.");
  }

  validatePhotoPayload(fileBytes, contentType, PHOTO_CONSTRAINTS.MAX_STORED_BYTES);

  const hashBuf = await crypto.subtle.digest("SHA-256", fileBytes);
  const sha256Hash = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const ext = contentType === "image/webp" ? "webp" : contentType === "image/png" ? "png" : "jpg";
  const storagePath = `${subjectUserId}/headshot_${Date.now()}.${ext}`;

  const { data: existing } = await adminClient
    .from("professional_photos")
    .select("storage_path")
    .eq("user_id", subjectUserId)
    .maybeSingle();

  const { error: upErr } = await adminClient.storage
    .from(STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS)
    .upload(storagePath, fileBytes, { contentType, upsert: true });
  if (upErr) throw new AppError(500, "STORAGE_UPLOAD_FAILED", upErr.message);

  if (existing?.storage_path && existing.storage_path !== storagePath) {
    await adminClient.storage.from(STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS).remove([existing.storage_path]);
  }

  const nowIso = new Date().toISOString();
  await adminClient.from("professional_photos").upsert(
    {
      user_id: subjectUserId,
      storage_bucket: STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS,
      storage_path: storagePath,
      mime_type: contentType,
      byte_size: fileBytes.byteLength,
      width: PHOTO_CONSTRAINTS.TARGET_DIMENSION,
      height: PHOTO_CONSTRAINTS.TARGET_DIMENSION,
      sha256_hash: sha256Hash,
      uploaded_by: actor.id,
      uploaded_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  const { data: signed } = await adminClient.storage
    .from(STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS)
    .createSignedUrl(storagePath, PHOTO_CONSTRAINTS.PROFESSIONAL_SIGNED_URL_TTL);

  return { signedUrl: signed?.signedUrl ?? null, storagePath };
}

export async function deleteProfessionalPhoto(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  subjectUserId: string
): Promise<{ ok: true }> {
  if (!canViewProfessionalPhoto(actor, subjectUserId)) {
    throw new AppError(403, "PROFESSIONAL_PHOTO_DENIED", "Unauthorized to delete this professional photograph.");
  }
  const { data: existing } = await adminClient
    .from("professional_photos")
    .select("storage_path")
    .eq("user_id", subjectUserId)
    .maybeSingle();
  if (existing?.storage_path) {
    await adminClient.storage.from(STORAGE_BUCKETS.PROFESSIONAL_HEADSHOTS).remove([existing.storage_path]);
  }
  await adminClient.from("professional_photos").delete().eq("user_id", subjectUserId);
  return { ok: true };
}

function validatePhotoPayload(
  fileBytes: ArrayBuffer,
  contentType: string,
  maxBytes: number = PHOTO_CONSTRAINTS.MAX_RAW_UPLOAD_BYTES
): void {
  if (!fileBytes || fileBytes.byteLength === 0) {
    throw new AppError(400, "EMPTY_FILE", "Uploaded photo is empty.");
  }
  if (fileBytes.byteLength > maxBytes) {
    throw new AppError(413, "FILE_TOO_LARGE", `Photo exceeds maximum allowed size of ${Math.round(maxBytes / 1024)} KB.`);
  }
  if (!(PHOTO_CONSTRAINTS.ALLOWED_MIME_TYPES as readonly string[]).includes(contentType)) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Only WebP, PNG, and JPEG images are allowed.");
  }
  // Verify magic bytes (prevent disguised executable/HTML uploads)
  const head = new Uint8Array(fileBytes.slice(0, 12));
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebp =
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;

  if (!isJpeg && !isPng && !isWebp) {
    throw new AppError(400, "INVALID_IMAGE_MAGIC", "File content is not a valid JPEG, PNG, or WebP image.");
  }
}
