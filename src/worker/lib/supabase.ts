// =============================================================================
// FULCRUM-INDIA 3.0 — Stateless Per-Request Supabase Client Factory
// Strictly zero global user session state in Worker memory.
// =============================================================================

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { WorkerEnv } from "./env";

const NO_PERSIST_AUTH = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
};

/**
 * Creates a caller-scoped Supabase client bound to the user's verified JWT.
 * PostgreSQL Row Level Security (RLS) is fully enforced on every query.
 */
export function createCallerClient(env: WorkerEnv, accessToken: string): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("Supabase configuration missing (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY).");
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: NO_PERSIST_AUTH,
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/**
 * Creates a public unauthenticated Supabase client for sign-in, signup,
 * and password recovery flows only.
 */
export function createPublicAuthClient(env: WorkerEnv): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("Supabase configuration missing (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY).");
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: NO_PERSIST_AUTH,
  });
}

/**
 * Creates a privileged service-role Supabase client for narrowly authorized
 * administrative operations, multi-actor system workflows, and audit logging.
 * NEVER expose SUPABASE_SECRET_KEY to browser code or client bundles.
 */
export function createAdminClient(env: WorkerEnv): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error("Supabase admin configuration missing (SUPABASE_URL / SUPABASE_SECRET_KEY).");
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: NO_PERSIST_AUTH,
  });
}
