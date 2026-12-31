# FULCRUM-INDIA 3.0 — Complete Serverless Architecture Document

## 1. Executive Summary

FULCRUM-INDIA 3.0 migrates the legacy monolithic Python/Streamlit application (`Beta-Version-2.0.0-main/`) onto a stateless, edge-native serverless platform while preserving **100% of the authoritative Supabase PostgreSQL schema, production UUIDs, Row Level Security (RLS) policies, triggers, and institutional governance invariants**.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    CLOUDFLARE EDGE (Workers Runtime)                    │
│                                                                         │
│  ┌─────────────────────────────┐    ┌────────────────────────────────┐ │
│  │  Workers Static Assets      │    │  Hono REST API (/api/v1/*)     │ │
│  │  React 19 + TypeScript SPA  │───▶│  • JWT Verification Middleware │ │
│  │  Vite + Tailwind CSS v4     │    │  • Sole Admin & Role/NDA Gates │ │
│  │  TanStack Query + Radix UI  │    │  • Zod Validation              │ │
│  │  PWA Manifest + Code-Split  │    │  • Deterministic Scheme Engine │ │
│  └──────────────┬──────────────┘    └───────────────┬────────────────┘ │
│                 │                                   │                  │
│  ┌──────────────▼──────────────┐    ┌───────────────▼────────────────┐ │
│  │  Cloudflare Services        │    │  Background Processing         │ │
│  │  • Turnstile (Optional)     │    │  • Cron Trigger (0 3 * * *)    │ │
│  │  • Rate Limiting Binding    │    │  • Workers Queues Consumer     │ │
│  │  • Browser Rendering (PDF)  │    │  • Idempotent Retry Handling   │ │
│  └─────────────────────────────┘    └───────────────┬────────────────┘ │
└─────────────────────────────────────────────────────┼──────────────────┘
                                                      │
         ┌────────────────────────────────────────────▼─────────┐
         │      SUPABASE (Authoritative State & Security)       │
         │  • PostgreSQL 15 (22 Existing Tables + Migration 012)│
         │  • Supabase Auth (JWTs, Recovery, Admin Provision)   │
         │  • Private Storage (aspirant-profile-photos,         │
         │    professional-headshots — Signed URLs ONLY)        │
         │  • Supabase Realtime (Authorization-Aware Channels)  │
         └──────────────────────────────────────────────────────┘
```

## 2. Core Architectural Principles

1. **Zero Global Session State**: Every Worker request instantiates stateless per-request Supabase clients — a **caller-scoped JWT client** (`createCallerClient`) for RLS-enforced ordinary operations and a **privileged admin client** (`createAdminClient`) strictly gated behind verified server-side authorization middleware.
2. **Zero Legacy Python / SQLite Production Dependency**: Removed Streamlit session reruns, local SQLite fallbacks, Python Playwright subprocesses, and ReportLab.
3. **Dual-Layer Defense-in-Depth**: Every sensitive invariant (Sole Admin lock, active role + NDA check, private mentor notes, private photos, append-only audit log) is enforced in **both** the Cloudflare Worker middleware/services **and** PostgreSQL RLS/triggers.
4. **Shared Domain Contract (`src/shared/`)**: Validation schemas (Zod), master taxonomies, TypeScript database interfaces, and the deterministic 3-stage scheme matching engine are shared cleanly between frontend and Worker with zero drift.

## 3. Repository & Canonical Source Resolution

Forensic SHA-256 hash comparison between the root directory (`Beta-Version-2.0.0-main/`) and `FULCRUM_FRESH_DEPLOYMENT/` confirmed **0 byte differences across every deployed file** — `FULCRUM_FRESH_DEPLOYMENT/` is an exact snapshot copy of the root application. Legacy files remain untouched at repository root as a live rollback option until production cutover parity is verified.

## 4. Cloudflare Services Integration

| Service | Usage in FULCRUM 3.0 | Fallback Behavior |
|---|---|---|
| **Workers Static Assets** | Serves compiled React SPA (`dist/client`) with SPA routing and `run_worker_first: ["/api/*"]`. | Vite dev server with `@cloudflare/vite-plugin` locally. |
| **Cron Triggers** | `0 3 * * *` daily caseload inactivity evaluation for Guides & SMEs independently. | Manual Admin trigger via `POST /api/v1/inactivity/scan`. |
| **Workers Queues** | Async decoupled processing (`INACTIVITY_SCAN`, `NOTIFICATION_DISPATCH`, `AUDIT_EVENT`) with exponential retry backoff and idempotency keys. | Executes inline cleanly when `FULCRUM_QUEUE` binding is not yet attached in dev. |
| **Browser Rendering** | Renders A4 executive Venture Dossier HTML/CSS to binary PDF via `env.BROWSER`. | Serves print-formatted A4 HTML dossier (`X-Fulcrum-Render-Mode: html-print-fallback`) locally. |
| **Rate Limiting & Turnstile** | Protects `/api/v1/auth/login`, `/signup`, and `/password-recovery` when `AUTH_RATE_LIMITER` / `TURNSTILE_SECRET_KEY` are configured. | Gracefully bypassed in local unit/dev runs when unset. |
