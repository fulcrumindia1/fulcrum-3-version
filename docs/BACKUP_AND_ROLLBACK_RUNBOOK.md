# FULCRUM-INDIA 3.0 — Backup & Rollback Runbook

## 1. Pre-Cutover Mandatory Backup Procedure

Before executing Migration 012 or switching DNS to Cloudflare Workers:

1. **Logical Full PostgreSQL Backup** (preserving all 22 tables, triggers, RLS, and `auth.users` metadata):
   ```bash
   pg_dump "$SUPABASE_PROD_DB_URL" --format=custom --no-owner --no-acl \
     -f "backup_fulcrum_prod_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. **Legacy Unified Backup Script Verification** (still preserved in root):
   ```bash
   python scripts/create_unified_database_backup.py
   ```
3. **Verify Backup Integrity** by restoring into an isolated staging database before touching production.

## 2. Application Rollback (Zero Data Loss)

Because FULCRUM 3.0 shares the exact same Supabase PostgreSQL schema and keeps the legacy Streamlit runtime (`app.py`, `docker-compose.yml`, `Caddyfile`) intact at the repository root:

1. **Instant Traffic Rollback**: Point `app.fulcrumindia.online` DNS / Caddy reverse proxy back to the running Streamlit KVM container (`scripts/SAFE_FULCRUM_ONLY_ROLLBACK.sh`).
2. **Cloudflare Worker Rollback**:
   ```bash
   npx wrangler deployments list --env production
   npx wrangler rollback <PREVIOUS_VERSION_ID> --env production
   ```

## 3. Database Migration 012 Rollback Procedure

Migration 012 is strictly additive. If rollback is ever required:

```sql
BEGIN;

DROP INDEX IF EXISTS public.idx_profiles_district_role;
DROP INDEX IF EXISTS public.idx_journey_events_aspirant_active;
DROP INDEX IF EXISTS public.idx_help_requests_type_status;
DROP INDEX IF EXISTS public.idx_scheme_releases_aspirant_status;
DROP INDEX IF EXISTS public.idx_case_discussions_aspirant_created;

-- Note: Retaining hardened case_discussions RLS and help_requests.aspirant_response
-- is safe and backward-compatible with Streamlit V2.1; do NOT drop aspirant_response
-- if any rows have been written.

NOTIFY pgrst, 'reload schema';
COMMIT;
```
