// =============================================================================
// FULCRUM-INDIA 3.0 — Cloudflare Worker Environment & Hono Context Types
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthSessionContext, UserRole } from "@shared/types/database";

export interface QueueJobMessage {
  type:
    | "INACTIVITY_SCAN"
    | "AUDIT_EVENT"
    | "NOTIFICATION_DISPATCH"
    | "DOSSIER_RENDER";
  idempotencyKey: string;
  payload: Record<string, unknown>;
  enqueuedAt: string;
}

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WorkerEnv {
  // Supabase credentials (secrets in production via `wrangler secret put`)
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;

  // Institutional configuration
  APP_ENV?: string;
  APP_BASE_URL?: string;
  SOLE_ADMIN_EMAIL?: string;
  SOLE_ADMIN_UUID?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  CRON_SECRET?: string;
  // Dedicated revocable read-only secret for personal-PC Hermes Agent MCP access
  HERMES_READ_KEY?: string;

  // Cloudflare Bindings
  ASSETS?: Fetcher;
  FULCRUM_QUEUE?: Queue<QueueJobMessage>;
  BROWSER?: Fetcher;
  AUTH_RATE_LIMITER?: RateLimitBinding;
  MCP_RATE_LIMITER?: RateLimitBinding;
}

export interface VerifiedActor {
  id: string;
  email: string;
  jwt: string;
  isSoleAdmin: boolean;
  baseRole: UserRole;
  activeRoles: UserRole[];
  pendingNdaRoles: UserRole[];
  termsAccepted: boolean;
  ndaAcceptedGuide: boolean;
  ndaAcceptedSme: boolean;
  accountStatus: AuthSessionContext["account_status"];
  legalHold: boolean;
  sessionContext: AuthSessionContext;
}

export interface AppVariables {
  requestId: string;
  actor: VerifiedActor | null;
  userClient: SupabaseClient | null;
  adminClient: SupabaseClient;
}
