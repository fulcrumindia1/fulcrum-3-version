# FULCRUM-INDIA 3.0 — Deployment, Cloudflare & Supabase Configuration Guide

## 1. Prerequisites

- Node.js 22+ / npm 10+
- Cloudflare account with Workers enabled (`npx wrangler login`)
- Existing Supabase project (isolated **Staging** instance first, then **Production**)

## 2. Local Development Setup

```bash
cd fulcrum-3
npm install
cp .env.example .dev.vars
# Populate .dev.vars with your STAGING Supabase URL, Publishable Key, and Secret Key
# Also create .env.local with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

## 3. Supabase Configuration Guide

1. **Preserve Existing Production Data**: Do NOT drop tables or overwrite production data with seed scripts.
2. **Apply Additive Migration 012** on Staging first, then Production:
   ```bash
   psql "$SUPABASE_DB_URL" -f supabase/migrations/012_fulcrum3_serverless_indexes_and_rls_hardening.sql
   ```
3. **Run RLS Verification Script**:
   ```bash
   psql "$SUPABASE_DB_URL" -f supabase/tests/rls_security_verification.sql
   ```
4. **Auth Redirect URLs** (Supabase Dashboard → Authentication → URL Configuration):
   - Site URL: `https://app.fulcrumindia.online` (or staging URL)
   - Additional Redirect URLs:
     - `https://staging.fulcrumindia.online/reset-password`
     - `https://app.fulcrumindia.online/reset-password`
5. **Storage Buckets**: Confirm `aspirant-profile-photos` and `professional-headshots` have `public = false`.

## 4. Cloudflare Environment & Secrets Configuration

Set secrets securely per environment (NEVER commit secrets into `wrangler.jsonc`):

```bash
# Staging secrets
npx wrangler secret put SUPABASE_URL --env staging
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY --env staging
npx wrangler secret put SUPABASE_SECRET_KEY --env staging
npx wrangler secret put TURNSTILE_SECRET_KEY --env staging

# Production secrets (only after staging parity sign-off)
npx wrangler secret put SUPABASE_URL --env production
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY --env production
npx wrangler secret put SUPABASE_SECRET_KEY --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
```

Optional Cloudflare bindings in `wrangler.jsonc`:
- **Queues**: `npx wrangler queues create fulcrum-jobs-staging` / `fulcrum-jobs-prod` and uncomment the `queues` block in `wrangler.jsonc`.
- **Browser Rendering**: Uncomment `"browser": { "binding": "BROWSER" }` for native Worker PDF dossier generation.
- **Rate Limiting**: Uncomment `"ratelimits"` to enforce 20 auth attempts / 60s per IP at the edge.

## 5. Staging & Production Cutover Steps

```bash
# Build & deploy to staging
VITE_SUPABASE_URL=https://staging-project.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=staging-anon-key \
npm run deploy:staging

# Verify staging health & OpenAPI
curl https://fulcrum-india-3-staging.<subdomain>.workers.dev/api/v1/health

# After completing the Production Release Checklist, deploy production:
VITE_SUPABASE_URL=https://prod-project.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=prod-anon-key \
npm run deploy:prod
```
