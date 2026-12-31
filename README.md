# FULCRUM-INDIA 3.0 — Serverless Institutional Entrepreneurship, Mentorship & AI Command Platform

**FULCRUM-INDIA 3.0** is a production-grade serverless entrepreneurship development, white-glove mentorship, deterministic government-scheme intelligence, and institutional governance platform running on **Cloudflare Workers + React 19 + Supabase PostgreSQL/Auth/Storage**, paired with a **21-Tool Hermes AI MCP Gateway**.

- **Live Production URL:** `https://fulcrum-3-version.fulcrumindia1.workers.dev`
- **Repository:** `https://github.com/fulcrumindia1/fulcrum-3-version`

---

## 1. End-to-End Platform Architecture (Cloudflare Workers + Supabase + Hermes AI)

```mermaid
flowchart TB
    subgraph Users["Platform Users (Desktop & Mobile PWA)"]
        U1["Entrepreneurs (Aspirants)"]
        U2["Dedicated Guides & Co-Guides"]
        U3["Domain SMEs (CA / Legal / Food Tech)"]
        U4["Directorate Admins (2-Admin Safe)"]
    end

    subgraph Laptop["Personal Secure PC (Zero Open Ports)"]
        H["NousResearch Hermes Agent (v1.1.2+)"]
        LLM["DeepSeek V3.2 / Gemini Flash LLM"]
        SC["Scrapling (External .gov.in Portals Only)"]
        H <--> LLM
        H --> SC
    end

    subgraph CF["Cloudflare Edge Network (fulcrum-3-version)"]
        SPA["Static Assets: React 19 + Vite 6 + Tailwind v4 SPA"]
        API["Hono Serverless API (/api/v1/*) - HttpOnly Cookies + CSP/HSTS"]
        MCP["Hermes MCP Gateway (/api/v1/mcp/hermes) - 20 Read + 1 Staging Tool"]
        CRON["Cloudflare Cron Trigger (0 3 * * * UTC Inactivity SLA Scan)"]
        SPA -->|"Same-Origin Fetch (credentials: include)"| API
    end

    subgraph SB["Supabase Backend Platform (Single Source of Truth)"]
        AUTH["Supabase Auth + Resend Custom SMTP"]
        DB["PostgreSQL Database (23 Tables + Strict RLS + Audit Logs)"]
        ST1["Private Bucket: aspirant-profile-photos (<=250 KB WebP)"]
        ST2["Private Bucket: professional-headshots (<=150 KB WebP)"]
        ST3["Private Bucket: case-documents (<=5 MB/file, 25 MB/venture)"]
    end

    U1 & U2 & U3 & U4 -->|"HTTPS Browser"| SPA
    H -->|"Outbound HTTPS POST (Bearer HERMES_READ_KEY)"| MCP

    API -->|"Auth & Session Verify"| AUTH
    API -->|"Scoped Queries & Audited Mutations"| DB
    API -->|"Magic-Byte Validated Uploads & Expiring Signed URLs"| ST1 & ST2 & ST3
    MCP -->|"PII-Scrubbed Read-Only Projections & Staging Proposals"| DB
    CRON -->|"Daily SLA Escalations"| DB
```

---

## 2. How Every Layer Connects (Plain-English Summary)

| Layer | Technology | Role in FULCRUM 3.0 |
|---|---|---|
| **Frontend UI** | React 19, TypeScript, Vite 6, Tailwind v4, Radix UI, TanStack Query | Served globally as static assets straight from Cloudflare Edge (`dist/client`). Stores **zero** JWTs in `localStorage` and **zero** user data locally. |
| **Edge API & Security** | Hono on Cloudflare Workers (`src/worker/`) | Runs `/api/v1/*` on every request with `HttpOnly; SameSite=Lax` cookies, CSP/HSTS headers (`public/_headers`), Zod schema validation, Turnstile anti-bot checks, and optimistic locking (`409`) for concurrent Admins. |
| **Database & Auth** | Supabase PostgreSQL + Supabase Auth + Resend SMTP | Authoritative storage for all profiles, multi-role grants, relationships, Journey Spine events, Messenger consultations, 179 government schemes, audit logs, and auth emails. |
| **Private File Storage** | 3 Non-Public Supabase Storage Buckets | Isolated storage for profile photos, mentor headshots, and private Case Vault documents — never public, always served via short-lived signed URLs (`60s`–`15m`). |
| **AI Chief of Staff** | Hermes Agent on Personal PC + `/api/v1/mcp/hermes` | Connects outbound over HTTPS using a dedicated revocable `HERMES_READ_KEY`. Reads live structured Supabase truth via 20 read-only tools and submits 1-click drafts via 1 staging-only tool (`propose_admin_action`). |

---

## 3. Private Photo & Case Document Upload Pipeline

Every photo and image scan is **automatically shrunk in the user's browser** before it ever hits Cloudflare Workers or Supabase Storage, keeping 10,000-user storage inside Supabase Pro's base allowance.

```mermaid
sequenceDiagram
    autonumber
    actor User as Entrepreneur / Mentor
    participant UI as React Browser App
    participant API as Cloudflare Worker (/api/v1)
    participant DB as Supabase Postgres
    participant ST as Supabase Private Bucket

    User->>UI: Picks Photo (6 MB) or DPR/Certificate Scan
    alt Image File (Avatar or Certificate Scan)
        UI->>UI: Auto-resize & compress to WebP (Avatar <=150 KB, Scan <=350 KB)
    else PDF / DOCX / XLSX / CSV / TXT
        UI->>UI: Pre-check <=5 MB per file & <=25 files / 25 MB venture quota
    end
    UI->>API: POST multipart/form-data (HttpOnly Cookie)
    API->>API: Verify Session, Role/Case Auth, Binary Magic Bytes & Quotas
    API->>ST: Upload to Private Bucket (public: false)
    API->>DB: Save metadata & delete replaced avatar if applicable
    API-->>UI: 201 Created + Updated Quota Meter

    Note over User,ST: When Authorized Mentor Clicks Download
    User->>API: GET /workflows/:aspirantId/documents/:docId/url
    API->>DB: Re-verify Active NDA + Current Assignment (Blocks Revoked Mentors!)
    API->>ST: Generate 60-Second Attachment Signed URL
    API-->>User: Time-Limited Private Download Link
```

---

## 4. Hermes 21-Tool MCP & Human-in-the-Loop Draft Queue Flow

Hermes can analyze **100% of live sanitized profiles, 30-milestone Journeys, Case Hub wrap-ups, 179 schemes, market demand, and quant stats** — while executing **zero direct live database mutations**.

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Sole Administrator
    participant Hermes as Hermes Laptop (DeepSeek / Gemini)
    participant MCP as Cloudflare Worker (/api/v1/mcp/hermes)
    participant DB as Supabase Postgres
    participant Area14 as Area 14 Approve Queue (Web UI)

    Hermes->>MCP: Outbound HTTPS POST (Bearer HERMES_READ_KEY)
    MCP->>MCP: Constant-Time Key Check + Rate Limit
    MCP->>DB: Execute Read-Only Tools (#1-#12, #14-#21)
    DB-->>MCP: Raw Rows
    MCP->>MCP: Strip PII (Emails/Phones/Photos/Complaints/Private Notes/<48h Chats)
    MCP-->>Hermes: Clean Structured JSON (~150ms)

    Hermes->>MCP: Call Tool #13 propose_admin_action (Staging Only)
    MCP->>DB: Insert PENDING Card into hermes_action_queue (Deduplicated)
    MCP-->>Hermes: Queued for Human Approval (0 Live Writes!)

    Admin->>Area14: Opens Area 14 -> Approve Queue
    Admin->>Area14: Reviews / Edits Draft -> Clicks Approve (or Batch Approve Selected)
    Area14->>DB: Atomic PENDING Claim (409 on 2-Admin Race) -> Execute Audited Service
    DB-->>Admin: Live Assignment / Directorate Note / Nudge / Scheme Logged in Audit Trail
```

---

## 5. Core Institutional Data Model (Supabase PostgreSQL)

```mermaid
erDiagram
    PROFILES ||--o{ USER_ROLES : "holds multi-role grants"
    PROFILES ||--o| RELATIONSHIPS : "assigned mentors"
    PROFILES ||--o{ JOURNEY_EVENTS : "chronological spine"
    PROFILES ||--o{ HELP_REQUESTS : "consultations & directives"
    PROFILES ||--o{ SCHEME_RELEASES : "released schemes"
    PROFILES ||--o{ ASPIRANT_PHOTOS : "private photo"
    PROFILES ||--o{ PROFESSIONAL_PHOTOS : "mentor headshot"
    SCHEMES ||--o{ SCHEME_RELEASES : "evaluated & released"
    PROFILES ||--o{ HERMES_ACTION_QUEUE : "reviewed by admin"
    PROFILES ||--o{ ACTIVITY_LOG : "immutable audit trail"

    PROFILES {
        uuid id PK
        text role
        text full_name
        text district
        jsonb profile_data "business, statutory, _case_workflows"
        text account_status
        boolean legal_hold
    }
    RELATIONSHIPS {
        uuid aspirant_id PK
        uuid guide_id
        uuid_array guide_ids "Primary + Co-Guides"
        uuid sme_id
        uuid_array sme_ids "Multiple Domain SMEs"
        text status
    }
    JOURNEY_EVENTS {
        uuid id PK
        uuid aspirant_id FK
        uuid actor_id
        text actor_role
        text event_type
        jsonb event_data
    }
    HELP_REQUESTS {
        uuid id PK
        uuid aspirant_id FK
        uuid assigned_guide_id
        uuid assigned_sme_id
        text target_role
        text status
        timestamptz last_mentor_response_at
    }
    HERMES_ACTION_QUEUE {
        uuid id PK
        text action_type "ASSIGN_GUIDE / SME / NOTE / NUDGE / DRAFT_SCHEME"
        text status "PENDING / APPROVED / REJECTED / FAILED"
        int confidence_score
        text dedupe_key
    }
```

---

## 6. Workspace Modules & Features

- **Entrepreneur Workspace:** Venture Home, Enterprise Profile & Statutory Readiness, Chronological Journey Spine, Private Case Hub (Bespoke Action Plan → Journey Graduation, Private Document Vault with live `25 files / 25 MB` meter, 1-on-1 Session Scheduler + Quiet Session Pulse), Formally Released Schemes *(strict gatekeeper parity)*, and Messenger Consultations with Mentor Contact Switcher.
- **Guide Workspace:** Assigned Entrepreneur Directory, Full Case Inspection, Deterministic 179-Scheme Gatekeeper Evaluation & Release, Inline Red Flags / Panel Nuances, Consultation Inbox, and Proactive Check-Ins.
- **Domain SME Workspace:** COI Declaration Enforcement, Assigned Cases, Specialist Consultations, Private Mentor Advisory Notes, and Confidential Admin Directives.
- **Directorate Admin (Areas 1–15):**
  - Areas 1–13: Directories, Selective Co-Guide/SME Rebalancing, 179-Scheme Catalogue (inline Red Flags/Nuances), Multi-Role Grants, NDA/Legal Records, Confidential Complaints, Inactivity SLA Monitor, External Contact Log, COI Reviews, Account Lifecycle & Legal Holds.
  - **Area 14 (`Hermes AI Intelligence`):** Unified *"Waiting on Directorate Today"* Command Strip, **Approve Queue** (1-click & Batch Approve + Auto-Generate Morning Drafts), **Live Intervention** (`≥48h` stalled chats + Scheme Rollout Bottlenecks), Deterministic Matchmaker, Monthly Report, Sanitized Exports, and 21-Tool Setup Kit.
  - **Area 15 (`Analytics & Telemetry`):** Grafana-grade clickable drill-down KPI gauges, activity time-series, lifecycle & scheme funnels, district supply-vs-demand bars, mentor caseload + Median Response SLA (`Xh`), Case Hub Execution Health, and IT/InfoSec production readiness checks.

---

## 7. FinOps Model — Running **10,000 Active Users** (Per Day & Per Month)

Assumptions for a **10,000-user institutional cohort** *(~8,000 Entrepreneurs + 1,200 Guides + 800 SMEs)* staying **100% on Supabase Pro + Cloudflare Workers**, using our built-in WebP auto-compression (`~45 KB` avatars, `~220 KB` document scans) and per-venture quotas (`25 docs / 25 MB max`):

### A. Daily & Monthly Operational Volume (10,000 Users)

| Workload Metric | Estimated Daily Volume | Estimated Monthly Volume | Included Allowance |
|---|---:|---:|---|
| **Active Daily Users (DAU ~20%)** | ~2,000 users / day | ~10,000 MAU | `100,000` MAU in Supabase Pro |
| **API Requests (Cloudflare Workers)** | ~150,000 – 250,000 req / day | ~4.5M – 7.5M req / mo | `10,000,000` req / mo in Workers Paid |
| **Static SPA Asset Loads** | Unlimited | Unlimited | `Unlimited` & `$0` on Cloudflare Workers Assets |
| **New Journey Milestones Logged** | ~500 – 800 events / day | ~15,000 – 24,000 / mo *(~200k total)* | `8 GB` DB in Supabase Pro *(~1.2 GB total used)* |
| **Profile Photos Stored** *(10k × ~45 KB WebP)* | ~20–50 updates / day | **~0.45 GB** total | `100 GB` Storage in Supabase Pro |
| **Case Vault Docs Stored** *(8k × ~6–8 MB avg)* | ~150–300 uploads / day | **~45 – 65 GB** total | `100 GB` Storage in Supabase Pro |
| **File Downloads & API Egress** | ~1.5 – 3.0 GB / day | **~45 – 90 GB / mo** | `250 GB` Egress in Supabase Pro |

### B. Exact Daily & Monthly Cost Breakdown *(USD & ~INR @ ₹85/$1)*

| Cost Line Item | **Mode 1: Monthly Laptop Hermes** *(1×/mo DeepSeek on Your PC)* | **Mode 2: Daily 24/7 Cloud Hermes** *(Daily 8 AM Autopilot + Q&A)* | Notes |
|---|---|---|---|
| **Supabase Pro** *(Postgres 8 GB + Auth 100k MAU + 100 GB Storage + 250 GB Egress + Daily Backups)* | **$25.00 / mo** *(~₹71 / day)* | **$25.00 / mo** *(~₹71 / day)* | Fits inside base limits (`$0` overage) |
| **Cloudflare Workers Paid** *(10M API req/mo + Cron + Rate Limit + Free Turnstile)* | **$5.00 / mo** *(~₹14 / day)* | **$5.00 / mo** *(~₹14 / day)* | Static React files are `$0` |
| **Hermes Host** | **$0.00 / mo** *(Your Laptop)* | **$5.00 / mo** *(~₹14 / day — CF Container / Fly.io)* | Laptop = `$0`; Cloud = 24/7 cron |
| **Hermes LLM Tokens (DeepSeek V3.2)** | **~$0.50 / mo** *(~₹1.50 / day)* | **~$4.00 / mo** *(~₹11 / day)* | Exception-only MCP + 90% prefix caching |
| **Custom Domain + Resend SMTP** | **$1.00 – $21.00 / mo** *(~₹3 – ₹60 / day)* | **$1.00 – $21.00 / mo** *(~₹3 – ₹60 / day)* | Free `<3k` emails/mo; `$20/mo` Pro `50k`/mo |
| **TOTAL COST PER DAY (10,000 Users)** | **~$1.05 – $1.72 / day *(~₹90 – ₹146 / day)*** | **~$1.33 – $2.00 / day *(~₹113 – ₹170 / day)*** | — |
| **TOTAL COST PER MONTH (10,000 Users)** | **~$31.50 – $51.50 / mo *(~₹2,680 – ₹4,380 / mo)*** | **~$40.00 – $60.00 / mo *(~₹3,400 – ₹5,100 / mo)*** | **~₹0.27 – ₹0.51 per user / month!** |

> **Scale-Up Note (Past 1,000 Users):** Apply [migrations/014_hermes_action_queue.sql](migrations/014_hermes_action_queue.sql) in Supabase SQL Editor and switch MCP summary queries to paginated SQL exception views so Worker memory stays lean well past 10,000 users.

---

## 8. Quick Start & Cloudflare Deployment

### Local Development
```powershell
cd fulcrum-3
npm install
# Create gitignored .dev.vars with your 3 Supabase keys (+ optional HERMES_READ_KEY):
#   SUPABASE_URL=https://YOUR_PROJECT.supabase.co
#   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
#   SUPABASE_SECRET_KEY=sb_secret_...
#   HERMES_READ_KEY=<random-48-char-secret>
npm run dev
```

### Cloudflare Workers Production Secrets
`wrangler.jsonc` enables `"keep_vars": true` and production defaults so GitHub pushes **never** erase your secrets. Add these 4 values once in **Cloudflare Dashboard → Workers & Pages → `fulcrum-3-version` → Settings → Variables and secrets** using **`Type: Secret`**:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `HERMES_READ_KEY` *(generate any random 48-character key)*

### Pushing Updates to GitHub (Auto-Deploys to Cloudflare Workers)
```powershell
cd fulcrum-3
git add .
git commit -m "describe your update"
git push origin main
```

---

## 9. Scripts & Guides

| Command | Description |
|---|---|
| `npm run dev` | Start Vite + Cloudflare Workers local dev server (`http://localhost:5173`) |
| `npm run typecheck` | Strict TypeScript verification across Worker & Client |
| `npm test` | Run all 47 Vitest tests (Golden 179-Scheme Parity, Security, Chaos Acts I–X, Benchmarks) |
| `npm run build` | Production build (`dist/client` static assets + Worker SSR bundle) |
| `node scripts/seed-sandbox-simulation.mjs --seed` | Seed 7 reversible `@sandbox.fulcrum.test` simulation accounts (`--cleanup` removes them) |

- [Hermes Personal Secure PC Setup Guide (ELI5)](HERMES_CONNECT_ELI5_GUIDE.md)
- [Hermes Master Prompt Playbook (154+ Prompts & 1,080+ Matrix)](HERMES_PROMPT_PLAYBOOK.md)
- [Architecture, Security & Operations Docs (`docs/`)](docs/ARCHITECTURE.md)
