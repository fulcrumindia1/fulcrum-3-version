// =============================================================================
// FULCRUM-INDIA 3.0 — Centralized Error Handling, Response Contracts & Redacted Logging
// =============================================================================

import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError } from "zod";
import type { ApiErrorResponse, ApiSuccessResponse } from "@shared/types/database";

export class AppError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const REDACT_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /sb_secret_[A-Za-z0-9_\-]+/g,
  /sbp_[A-Za-z0-9_\-]+/g,
  /(password|secret|token|authorization)["']?\s*[:=]\s*["']?[^\s"',}]+/gi,
];

export function redactSensitive(msg: string): string {
  let out = msg;
  for (const pat of REDACT_PATTERNS) {
    out = out.replace(pat, "[REDACTED]");
  }
  return out;
}

export function logAudit(
  level: "info" | "warn" | "error",
  module: string,
  action: string,
  meta: Record<string, unknown> = {}
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    module,
    action,
    ...meta,
  };
  const serialized = redactSensitive(JSON.stringify(entry));
  if (level === "error") console.error(serialized);
  else if (level === "warn") console.warn(serialized);
  else console.log(serialized);
}

export function ok<T>(
  c: Context,
  data: T,
  meta?: ApiSuccessResponse<T>["meta"],
  status: ContentfulStatusCode = 200
) {
  const requestId = c.get("requestId") as string | undefined;
  const body: ApiSuccessResponse<T> = {
    ok: true,
    data,
    meta: { ...meta, requestId },
  };
  return c.json(body, status);
}

export function fail(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  details?: unknown
) {
  const requestId = c.get("requestId") as string | undefined;
  const body: ApiErrorResponse = {
    ok: false,
    error: {
      code,
      message: redactSensitive(message),
      ...(details !== undefined ? { details } : {}),
      requestId,
    },
  };
  return c.json(body, status);
}

export function handleWorkerError(err: unknown, c: Context) {
  const requestId = c.get("requestId") as string | undefined;

  if (err instanceof AppError) {
    return fail(c, err.status, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    const firstMsg = err.issues[0]?.message ?? "Request validation failed";
    return fail(c, 400, "VALIDATION_ERROR", firstMsg, err.issues);
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  logAudit("error", "http", "unhandled_exception", {
    requestId,
    path: c.req.path,
    method: c.req.method,
    error: rawMsg,
  });

  return fail(
    c,
    500,
    "INTERNAL_ERROR",
    "An unexpected institutional service error occurred. Please try again."
  );
}

export async function parseJsonBody<T>(c: Context, schema: { parse: (v: unknown) => T }): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  return schema.parse(raw);
}
