// =============================================================================
// FULCRUM-INDIA 3.0 — Client Supabase Helper (Publishable Key ONLY)
// Security Hardened: Never embeds SUPABASE_SECRET_KEY and never reads JWTs
// from localStorage (all auth uses HttpOnly cookies via the Worker API).
// =============================================================================

export function subscribeToUserRealtime(): () => void {
  return () => {};
}
