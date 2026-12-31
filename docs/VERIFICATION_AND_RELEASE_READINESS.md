# FULCRUM-INDIA 3.0 — Testing, Performance Benchmarks, Known Limitations & Production Release Checklist

## 1. Automated Testing Report (Executed & Verified)

### Baseline Python Verification (Legacy Reference)
- `pytest tests/test_scheme_matching_engine.py tests/test_scheme_relevance_synthetic.py -q`: **15 passed in 20.99s** (0 failures).
- Exported golden reference fixture matrix (`tests/fixtures/scheme_golden.json`): **5 diverse founder archetypes × 179 canonical schemes = 895 deterministic evaluations**.

### FULCRUM 3.0 Vitest Suite (`npx vitest run`) — **25/25 PASSED (4/4 Test Files)**

| Suite | File | Tests | Result | Runtime |
|---|---|---|---|---|
| Golden Parity vs Python | `tests/unit/scheme-matching-golden.test.ts` | 9 (895 scheme assertions) | **PASS** | 572ms |
| End-to-End Domain Workflows | `tests/integration/worker-workflows.test.ts` | 4 | **PASS** | 36ms |
| Mandatory 18 Security & Regression Cases | `tests/security/security-regression.test.ts` | 10 | **PASS** | 78ms |
| Performance & Concurrency Benchmarks | `tests/performance/benchmark.test.ts` | 2 | **PASS** | 975ms |

### Production Build & Bundle Verification (`vite build`)
- **Cloudflare Worker Bundle (`dist/fulcrum_india_3/`)**: `index.js` (478.94 kB) + `wrangler.json` — **BUILT (3.32s)**
- **React Client Static Assets (`dist/client/`)**: 1,817 modules transformed, lazy code-split per feature screen — **BUILT (13.26s)**
  - Main app shell JS: `136.19 kB` (`41.25 kB` gzip)
  - Tailwind CSS v4 bundle: `50.52 kB` (`8.97 kB` gzip)
  - Lazy feature chunks: `1.1 kB – 6.4 kB` gzip each

## 2. Performance Benchmark Report (Measured Locally)

| Workload | Measured Latency | Throughput / Notes |
|---|---|---|
| Full 3-Stage Deterministic Scheme Matching (all 179 schemes, 50 runs) | **p50 = 16.63 ms**, **p95 = 25.96 ms** | Runs completely statelessly inside Workers CPU budget with zero external Python process. |
| 50 Concurrent Stateless Hono Worker API Requests (`/health` + `/openapi.json`) | **53.75 ms total** (~1.08 ms avg/req) | Zero errors, zero shared global memory state. |

*Note on Production Capacity*: Cloudflare Workers isolates scale horizontally automatically, but real concurrent-user capacity depends on **Supabase PostgreSQL connection pooling (Supavisor)** and **Supabase Auth rate limits**. Before production cutover, execute k6/Playwright load tests against the isolated Staging Worker + Staging Supabase database and record live end-to-end DB p95 latency and Supabase tier limits.

## 3. Known Limitations & Environment-Dependent Items (Not Executed Against Live Cloud)

Because no live Cloudflare account credentials or live Supabase Staging/Production credentials (`.env` / `.dev.vars`) exist in this local workspace:

1. **Live Supabase Staging Migration & RLS Test**: `supabase/migrations/012_fulcrum3_serverless_indexes_and_rls_hardening.sql` and `supabase/tests/rls_security_verification.sql` are authored and verified syntactically, but **not yet executed against a live Supabase instance** (requires staging `SUPABASE_DB_URL`).
2. **Playwright Browser E2E Suite**: `tests/e2e/app-smoke.spec.ts` is implemented for Desktop Chrome and Mobile Pixel 7 viewports, ready to execute once a running staging/local preview server (`npm run preview`) and Playwright browsers (`npx playwright install chromium`) are provisioned.
3. **Cloudflare Remote Bindings**: `FULCRUM_QUEUE`, `BROWSER` (Browser Rendering PDF), `AUTH_RATE_LIMITER`, and `TURNSTILE_SECRET_KEY` are wired cleanly in code with graceful local fallbacks (`html-print-fallback` for dossiers, inline fallback for cron inactivity scan) and must be provisioned/uncommented in `wrangler.jsonc` for Staging & Production.
4. **External SMTP / WhatsApp Delivery**: Consistent with legacy institutional policy, WhatsApp/Gmail actions open manual compose drafts (`DRAFT_OPENED`) and require explicit Admin confirmation (`SENT_CONFIRMED`) — never falsely claiming automated delivery.

## 4. Production Release Checklist

- [ ] **Backup**: Run `pg_dump` and `scripts/create_unified_database_backup.py` on production Supabase; verify restore into Staging.
- [ ] **Staging DB Migration**: Apply `012_fulcrum3_serverless_indexes_and_rls_hardening.sql` to Staging; run `supabase/tests/rls_security_verification.sql`.
- [ ] **Staging Secrets**: Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `TURNSTILE_SECRET_KEY` via `wrangler secret put --env staging`.
- [ ] **Staging Deployment**: Run `npm run deploy:staging` and verify `GET /api/v1/health` and `GET /api/v1/openapi.json`.
- [ ] **Staging E2E Verification** across all 4 authenticated identities (Aspirant, Guide, SME, Sole Admin):
  - [ ] Existing user login & UUID preservation
  - [ ] Public Aspirant registration & Terms acceptance
  - [ ] Admin-provisioned Guide/SME first-login temp password replacement & NDA activation
  - [ ] Multi-role workspace switching & workspace-scoped notifications
  - [ ] Private Aspirant photo & Private Professional headshot isolation
  - [ ] Scheme matching, Guide release/withdraw, 5-stage tracking & Support Review approval
  - [ ] Consultations, Aspirant reply SLA non-contamination & Private Mentor Notes gating
  - [ ] Confidential Guide Complaint isolation & Admin resolution
  - [ ] Archive Impact Preview, Safe Handover Archival, Legal Hold & Restoration
  - [ ] Executive A4 PDF Dossier download via Cloudflare Browser Rendering
  - [ ] Playwright Desktop & Mobile responsive check (`npm run test:e2e`)
- [ ] **Production Migration & Cutover**: Apply Migration 012 to Production, deploy `npm run deploy:prod`, route traffic, monitor Workers Observability logs.
- [ ] **Rollback Readiness**: Keep legacy Streamlit runtime running on standby for 14 days post-cutover before decommissioning.
