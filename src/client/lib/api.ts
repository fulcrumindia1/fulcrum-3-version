// =============================================================================
// FULCRUM-INDIA 3.0 — Typed REST API Client (/api/v1/*)
// Security Hardened: Uses HttpOnly; SameSite=Lax cookies strictly via
// `credentials: "include"` — ZERO access or refresh tokens stored in localStorage!
// =============================================================================

import type { ApiErrorResponse, ApiSuccessResponse } from "@shared/types/database";

const LEGACY_ACCESS_TOKEN_KEY = "fulcrum_v3_access_token";
const LEGACY_REFRESH_TOKEN_KEY = "fulcrum_v3_refresh_token";

// Proactively scrub any legacy JWTs left in localStorage from earlier builds
export function clearStoredTokens(): void {
  try {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
  } catch {
    // Ignore storage access errors in private browsing
  }
}

clearStoredTokens();

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptSessionRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: "{}",
      });
      if (!res.ok) return false;
      const json = (await res.json()) as ApiSuccessResponse<{ expires_at?: number }>;
      return Boolean(json.ok);
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    formData?: FormData;
    skipRefresh?: boolean;
    /** Ephemeral in-memory Bearer token used ONLY for password-recovery link completion */
    bearerToken?: string;
  } = {}
): Promise<{ data: T; meta?: ApiSuccessResponse<T>["meta"] }> {
  const url = path.startsWith("/api") ? path : `/api/v1${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {};
  if (options.bearerToken) {
    headers["Authorization"] = `Bearer ${options.bearerToken}`;
  }

  let fetchBody: BodyInit | undefined;
  if (options.formData) {
    fetchBody = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchBody = JSON.stringify(options.body);
  }

  let res = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: fetchBody,
    credentials: "include",
  });

  if (
    res.status === 401 &&
    !options.skipRefresh &&
    !options.bearerToken &&
    !path.includes("/auth/login") &&
    !path.includes("/auth/refresh") &&
    !path.includes("/auth/logout")
  ) {
    const refreshed = await attemptSessionRefresh();
    if (refreshed) {
      res = await fetch(url, {
        method: options.method || "GET",
        headers,
        body: fetchBody,
        credentials: "include",
      });
    }
  }

  let parsed: ApiSuccessResponse<T> | ApiErrorResponse;
  try {
    parsed = (await res.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  } catch {
    throw new ApiClientError(res.status, "INVALID_RESPONSE", `Server returned HTTP ${res.status}`);
  }

  if (!res.ok || !parsed.ok) {
    const errObj = !parsed.ok ? parsed.error : { code: "HTTP_ERROR", message: `Request failed (${res.status})` };
    throw new ApiClientError(res.status, errObj.code, errObj.message, errObj.details);
  }

  return { data: parsed.data, meta: parsed.meta };
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: "GET" }).then((r) => r.data),
  getWithMeta: <T>(path: string) => apiRequest<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }).then((r) => r.data),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PUT", body }).then((r) => r.data),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }).then((r) => r.data),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }).then((r) => r.data),
  upload: <T>(path: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest<T>(path, { method: "POST", formData: fd }).then((r) => r.data);
  },
};

/**
 * Client-side center-crop & WebP compression (320×320, ≤150 KB) before upload
 * so private photos satisfy strict database storage constraints on every device.
 */
export async function compressPhotoToWebP(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const size = Math.min(bitmap.width, bitmap.height);
  const sx = Math.floor((bitmap.width - size) / 2);
  const sy = Math.floor((bitmap.height - size) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, 320, 320);
  bitmap.close();

  for (const quality of [0.85, 0.72, 0.55, 0.38, 0.25]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality)
    );
    if (blob && blob.size <= 150 * 1024) {
      return new File([blob], "avatar.webp", { type: "image/webp" });
    }
  }
  const fallbackBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.25));
  return fallbackBlob ? new File([fallbackBlob], "avatar.webp", { type: "image/webp" }) : file;
}

/**
 * Client-side document image optimizer (max 1600px longest side, WebP <=350 KB)
 * Keeps certificate/quotation text sharp while shrinking 4-8 MB phone camera photos by ~90%+
 * before uploading to Cloudflare Workers & Supabase Storage.
 */
export async function compressDocumentImageToWebP(
  file: File
): Promise<{ file: File; compressed: boolean; originalBytes: number }> {
  const originalBytes = file.size;
  const isImage =
    file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp)$/i.test(file.name);
  if (!isImage || originalBytes <= 180 * 1024) {
    return { file, compressed: false, originalBytes };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return { file, compressed: false, originalBytes };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const baseName = file.name.replace(/\.[^.]+$/, "") || "scan";
    for (const quality of [0.82, 0.7, 0.58, 0.45]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality)
      );
      if (blob && blob.size <= 350 * 1024 && blob.size < originalBytes) {
        return {
          file: new File([blob], `${baseName}.webp`, { type: "image/webp" }),
          compressed: true,
          originalBytes,
        };
      }
    }

    const fallback = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.4)
    );
    if (fallback && fallback.size < originalBytes) {
      return {
        file: new File([fallback], `${baseName}.webp`, { type: "image/webp" }),
        compressed: true,
        originalBytes,
      };
    }
  } catch {
    // Non-decodable image falls through to server magic-byte validation
  }
  return { file, compressed: false, originalBytes };
}
