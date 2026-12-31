# FULCRUM-INDIA 3.0 — Serverless Institutional Entrepreneurship & Mentorship Platform

**FULCRUM-INDIA 3.0** is a production-grade serverless entrepreneurship development, white-glove mentorship, deterministic government-scheme intelligence, and institutional governance platform running on **Cloudflare Workers + React 19 + Supabase PostgreSQL/Auth/Storage**, paired with a **21-tool Hermes AI MCP Intelligence Gateway**.

Live Production Origin: `https://fulcrum-3-version.fulcrumindia1.workers.dev`

---

## Core Architecture & Capabilities

- **4 Role-Isolated Workspaces (`src/client/`)**:
  - **Entrepreneur (Aspirant):** Venture Home, Enterprise Profile & Statutory Readiness, Chronological Journey Spine, Private Case Hub (Action Plan, Document Vault, 1-on-1 Session Scheduler), Formally Released Schemes *(strict Streamlit gatekeeper parity)*, and Messenger Consultations with Mentor Contact Switcher.
  - **Dedicated Guide:** Assigned Entrepreneur Directory, Full Case & Journey Inspection, Deterministic 179-Scheme Gatekeeper Evaluation & Release, Red Flags / Panel Nuances Intelligence, Consultation Inbox, and Proactive Check-Ins.
  - **Domain SME:** Conflict-of-Interest (COI) Enforcement, Assigned Cases, Specialist Consultations, Private Mentor Notes, and Confidential Admin Directives.
  - **Directorate Admin (Areas 1–15):** Complete operational governance — User Directories, Co-Guide & Selective Replacement Assignments, 179-Scheme Catalogue with Inline Red Flags/Nuances, Multi-Role Grants, NDA/Legal & Account Lifecycle Holds, **Area 14: Hermes AI Command Center & Draft Approve Queue**, and **Area 15: Grafana-Grade Analytics & IT Telemetry**.
- **Edge Serverless API (`src/worker/`)**: Hono REST API (`/api/v1/*`) on Cloudflare Workers with:
  - Strictly **`HttpOnly; SameSite=Lax`** cookie sessions (zero JWTs in `localStorage`, local-scope `signOut(jwt, "local")` for 2-Admin safety).
  - Production CSP / HSTS / `X-Frame-Options: DENY` headers (`public/_headers`), locked production CORS, Turnstile anti-bot checks, and rate limiting.
  - **2-Concurrent-Admin Collision Protection:** Optimistic locking (`409`) on Directorate intervention notes, mentor assignments, and Draft Queue approvals, plus 6-hour mentor nudge deduplication.
- **Private Storage, Auto-Compression & 10k-Safe Quotas**:
  - **Profile Photos (`aspirant-profile-photos` & `professional-headshots`):** Private buckets (`public: false`), client auto-cropped to `320×320` WebP (`≤150 KB`, server cap `250 KB`), magic-byte verified, old file auto-deleted on replacement, served via expiring signed URLs (`5–15 min`).
  - **Private Case Document Vault (`case-documents`):** Private bucket (`public: false`), supports `PDF, DOCX, XLSX, CSV, TXT, PNG, JPEG, WebP`, **client auto-compresses photo/certificate scans to max `1600px` WebP (`≤350 KB`, ~90% size reduction)**, binary magic-byte verified, **60-second signed attachment downloads**, and hard per-venture quotas (**max 25 documents · max 5 MB per file · max 25 MB total per venture**).
- **21-Tool Hermes AI MCP Server (`/api/v1/mcp/hermes`)**:
  - **20 Strictly Read-Only Tools** (live KPIs, inclusion/gender stats, real mentor interaction metrics, 30-milestone dossiers, 7-signal Distress Index, Global Market Supply-Demand Matcher, High-LLM Peer/B2B/Guide Synergies, Cross-Platform Journey/Loan Search, Quant & Standout Success Terminal) + **1 Staging-Only Draft Queue Tool (`propose_admin_action`)**.
  - **0 direct live write/delete tools** and strict PII stripping (no emails, phones, photos, confidential complaint narratives, private mentor notes, or routine `<48h` chat bodies).
  - See [HERMES_CONNECT_ELI5_GUIDE.md](HERMES_CONNECT_ELI5_GUIDE.md) and [HERMES_PROMPT_PLAYBOOK.md](HERMES_PROMPT_PLAYBOOK.md).

---

## Quick Start (Local Development)

```powershell
cd fulcrum-3
npm install
# Create .dev.vars (gitignored) with your 3 Supabase keys (+ optional HERMES_READ_KEY):
#   SUPABASE_URL=https://YOUR_PROJECT.supabase.co
#   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
#   SUPABASE_SECRET_KEY=sb_secret_...
#   HERMES_READ_KEY=<random-48-char-secret>
npm run dev
```

## Production Cloudflare Workers Setup

`wrangler.jsonc` sets `"keep_vars": true` and production defaults so GitHub pushes **never** erase your secrets. Add these 4 values once in **Cloudflare Dashboard → Workers & Pages → `fulcrum-3-version` → Settings → Variables and secrets** using **`Type: Secret`**:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `HERMES_READ_KEY` *(generate any random 48-character secret)*

Optional SQL migration for 10,000-user Draft Queue indexing: run [migrations/014_hermes_action_queue.sql](migrations/014_hermes_action_queue.sql) in Supabase SQL Editor (Area 14 automatically upgrades from Instant Mode to the dedicated table).

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite + Cloudflare Workers local dev server (`http://localhost:5173`) |
| `npm run typecheck` | Strict TypeScript check across Worker & Client |
| `npm test` | Run all 47 Vitest tests (Golden 179-Scheme Parity, Security, Chaos Acts I–X, Benchmarks) |
| `npm run build` | Build production Worker SSR bundle & `dist/client` SPA |
| `node scripts/seed-sandbox-simulation.mjs --seed` | Seed 7 reversible `@sandbox.fulcrum.test` simulation accounts (`--cleanup` wipes them) |

---

## FinOps Estimate — Running 10,000 Active Users on Supabase + Cloudflare + Monthly Laptop Hermes

With auto-WebP photo/scan compression (`~45 KB` avatars, `~220 KB` document scans) and per-venture Case Vault quotas (`25 docs / 25 MB max`):

| Resource (10,000 Users · Profiles, Journeys, Photos & Vault Docs) | Estimated Footprint | Monthly Cost *(USD / ~INR)* |
|---|---|---|
| **Supabase Pro** *(PostgreSQL ~1.2 GB / 8 GB · Storage ~45–65 GB / 100 GB · Egress ~40–80 GB / 250 GB · 100k MAU)* | Comfortably inside base Pro limits (`$0` overage) | **\$25 / mo** *(~₹2,125)* |
| **Cloudflare Workers Paid** *(10M API req/mo + unlimited static React assets + Turnstile)* | Edge API + static SPA | **\$5 / mo** *(~₹425)* |
| **Self-Hosted Laptop Hermes** *(1×/month deep Quant/Triage run on DeepSeek V3.2)* | `$0` hosting + ~1.5M in / 250k out tokens | **~\$0.50 / mo** *(~₹45)* |
| **Domain + Resend Email SMTP** *(Free up to 3k/mo; Pro 50k/mo at scale)* | Transactional auth emails | **\$1 – \$21 / mo** *(~₹85 – ₹1,785)* |
| **TOTAL ALL-IN (10,000 USERS)** | **~₹0.27 – ₹0.44 per user / month** | **~\$31.50 – \$51.50 / mo** *(~₹2,680 – ₹4,380)* |

---

## Guides & Documentation

- [Hermes Personal Secure PC Setup Guide (ELI5)](HERMES_CONNECT_ELI5_GUIDE.md)
- [Hermes Master Prompt Playbook (154+ Prompts & 1,000+ Matrix)](HERMES_PROMPT_PLAYBOOK.md)
- [Architecture, Security & Operations Docs (`docs/`)](docs/ARCHITECTURE.md)
