# FULCRUM-INDIA 3.0 — Serverless Entrepreneurship & Mentorship Platform

FULCRUM-INDIA 3.0 is the complete serverless modernization of FULCRUM-INDIA V2.1, running a modern **React + TypeScript + Vite + Tailwind CSS + shadcn/ui** web application and a **Hono REST API (`/api/v1/*`)** on **Cloudflare Workers**, backed by the existing authoritative **Supabase PostgreSQL** database, Auth, Private Storage, and Realtime.

## Architecture Highlights

- **Frontend (`src/client/`)**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Radix UI primitives, React Router 7, TanStack Query, Zod validation, Lucide icons, PWA manifest, responsive desktop sidebar + mobile bottom navigation.
- **Serverless API (`src/worker/`)**: Cloudflare Workers + Hono (`/api/v1/*`), stateless per-request Supabase clients (caller-scoped JWT client for RLS + narrowly authorized service-role client), centralized Zod validation, OpenAPI 3.1 spec at `/api/v1/openapi.json`.
- **Shared Domain (`src/shared/`)**: Master taxonomies, database types, Zod schemas, and the deterministic 3-stage Scheme Matching Engine verified to 100% golden parity against Python across all 179 canonical schemes.
- **Background Operations**: Cloudflare Cron Triggers (`0 3 * * *`) for independent Guide/SME inactivity scanning, Cloudflare Queues consumer with idempotency & exponential retries, and Cloudflare Browser Rendering for executive A4 PDF dossiers.
- **Zero-Data-Loss Preservation**: Preserves all 22 Supabase PostgreSQL tables, UUIDs, RLS policies, triggers, Sole Admin invariants, and legacy Streamlit files at the parent repository root for rollback safety.

## Quick Start

```bash
cd fulcrum-3
npm install
cp .env.example .dev.vars
# Configure STAGING Supabase keys in .dev.vars and VITE_* keys in .env.local
npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite + Cloudflare Workers local dev server |
| `npm run typecheck` | Strict TypeScript build check across client & worker |
| `npm test` | Run Vitest unit, golden parity, security & performance suites |
| `npm run build` | Production build (`dist/client` static assets + Worker bundle) |
| `npm run test:e2e` | Run Playwright desktop & mobile browser smoke tests |
| `npm run deploy:staging` | Deploy to Cloudflare Workers staging environment |
| `npm run deploy:prod` | Deploy to Cloudflare Workers production environment |

## Documentation Suite (`docs/`)

- [Architecture Document](docs/ARCHITECTURE.md)
- [Existing-to-New Feature Mapping](docs/FEATURE_MAPPING.md)
- [Database Compatibility Report (incl. 170 vs 179 Schemes Audit)](docs/DATABASE_COMPATIBILITY_REPORT.md)
- [Versioned REST API Documentation](docs/API_DOCUMENTATION.md)
- [Security & RLS Audit Report](docs/SECURITY_AND_RLS_AUDIT.md)
- [Migration Execution Report & Risk Register](docs/MIGRATION_EXECUTION_REPORT.md)
- [Deployment, Cloudflare & Supabase Configuration Guide](docs/DEPLOYMENT_AND_CLOUDFLARE_GUIDE.md)
- [Backup & Rollback Runbook](docs/BACKUP_AND_ROLLBACK_RUNBOOK.md)
- [Verification, Benchmarks, Limitations & Release Checklist](docs/VERIFICATION_AND_RELEASE_READINESS.md)
