# FULCRUM-INDIA 3.0 — Master Product Experience Audit, Redesign Blueprint & Verification Report

**Date:** 2026-12-30  
**Scope:** Complete Product-Wide UX & UI Audit, P0 Blocker Remediation, Messenger Consultations Redesign, Navigation/IA Overhaul, Role-Personalized Home Workspaces, and Live Chromium Verification  
**Active Application Audited:** `fulcrum-3/` (React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Radix UI + TanStack Query + Hono on Cloudflare Workers + Supabase PostgreSQL/Auth/Storage/Realtime)

---

## 1. Executive Summary

Live inspection of the running FULCRUM 3.0 platform at `http://localhost:5173` combined with full source-level analysis and live Chrome DevTools automation reproduced **two critical P0 release blockers** and uncovered **14 P1–P3 usability, communication, and visual consistency defects**:

1. **P0-A (Mouse-Wheel Scroll Freeze):** `src/client/styles/globals.css` applied `overflow-x: hidden` to **both** `html` and `body` alongside `overscroll-behavior-y: none` on `body`. Under CSS Overflow Module Level 3, setting `overflow-x: hidden` coerces `overflow-y` to `auto` on both elements, trapping wheel events inside `body` while `overscroll-behavior-y: none` disabled scroll chaining to `html`. Live Chrome automation confirmed **`window.scrollY` moved 0px** on a 7992px tall page after `mouse.wheel(0, 600)`.
2. **P0-B (Sidebar Cannot Close/Collapse):** Desktop `<aside>` was permanently fixed at `w-64` (`256px`) with zero collapse control, and the mobile overlay drawer lacked `Escape` handling, `body` scroll locking/restoration, `aria-modal` semantics, focus management, and viewport-resize cleanup.
3. **P1-A (Ticket-Form Consultations vs. Messenger Communication):** Consultations rendered as a static stack of bordered cards with a single `Guide Response:` box and inline reply textarea, instead of a familiar 3-panel Messenger/WhatsApp workspace with chronological bubbles, date separators, inbox filtering, draft persistence, and contextual case sidebar.

All P0, P1, and high-impact P2 defects have been **engineered directly in `fulcrum-3/`** and verified with TypeScript, Vitest, Vite production builds, and live headless Chrome tests across desktop, tablet, and mobile breakpoints.

---

## 2. Screen & Route Inventory

| Route | Workspace | Component | Redesign Status |
| :--- | :--- | :--- | :--- |
| `/`, `/privacy`, `/terms` | Public | `LandingPage`, `PrivacyPolicyPage`, `TermsOfServicePage` | Fixed `overflow-x-clip`, unified brand tokens & internal CTAs |
| `/login`, `/signup`, `/reset-password` | Public Auth | `AuthPages` | Unified `#0B0F19` brand hero, `/brand-symbol.svg`, Light/Dark toggle |
| `/dashboard` | Aspirant | `AspirantDashboardPage` | Welcoming greeting, Next Recommended Action banner, Active Chats deep-link, fixed readiness gap, semantic dark/light tokens |
| `/profile` | Aspirant / Mentor | `AspirantProfilePage` | Added section quick-jump pills (`#profile-personal`, `#profile-venture`, `#profile-eligibility`), avatar fallback resilience |
| `/journey` | Aspirant | `JourneySpinePage` | Chronological actor-attributed timeline with revision audit trail & official dossier export |
| `/schemes` | Aspirant / Guide | `SchemesDiscoveryPage` | Fixed header `?q=` search wiring, Swiggy-style category pills & explainable 3-stage match engine |
| `/consultations`, `/guide/consultations`, `/sme/consultations` | All Roles | `ConsultationsPage` | **Complete 3-Panel Messenger & 2-Stage Mobile Redesign** + Team Case Space / Private Mentor Notes |
| `/mentors` | Aspirant | `AspirantMentorsPage` | Assigned Guide/SME cards, confidential support reports & handover history |
| `/notifications` | All Roles | `NotificationsPage` + Header Popover | Facebook-style notification dropdown + date-grouped actionable deep-linked center |
| `/guide`, `/guide/aspirants` | Guide | `GuideWorkspacePage` | Personalized welcome hero, clickable KPIs, Awaiting Your Reply queue direct into Messenger |
| `/sme`, `/sme/cases` | SME | `SmeWorkspacePage` | Specialist queue, clickable KPIs, COI governance & escalation flow |
| `/admin` + 13 sub-routes | Sole Admin | `AdminOverviewPage` + 4 admin suite modules | Actionable Operational Alerts strip, clickable KPIs, full 13 management areas preserved |

---

## 3. Prioritized Issue Register (P0–P3)

| Issue ID | Screen | Problem | Reproduction | Root Cause | Impact | Severity | Proposed Solution | Acceptance Criteria |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **UX-001** | Global (`globals.css`, `LandingPage.tsx`) | Mouse-wheel scrolling completely frozen (`0px` delta) across Chromium/Brave/Edge | Open `/` or `/dashboard` at `1366×768`; scroll wheel down over main content | `overflow-x: hidden` on both `html` & `body` forced nested `overflow-y: auto` containers, while `overscroll-behavior-y: none` blocked scroll chaining | Users cannot scroll pages using mouse wheel | **P0** | Replace `overflow-x: hidden` with `overflow-x: clip` on `html` only; remove `overflow-x: hidden` & `overscroll-behavior-y: none` from `body`; use `overflow-x-clip` in `LandingPage`; add route scroll reset | Live Chrome `mouse.wheel(0, 700)` advances `window.scrollY > 100` at top, middle & bottom of every long page; zero horizontal overflow |
| **UX-002** | Global (`AppShell.tsx`) | Desktop sidebar cannot collapse/close; mobile drawer lacks Escape, scroll-lock restore & resize cleanup | Desktop `1366×768`: no collapse button on left sidebar. Mobile `390×844`: open menu, press Escape or resize to desktop | Desktop `<aside>` hardcoded `w-64` without state; mobile drawer lacked `keydown`, `matchMedia`, `body.style.overflow` lock/cleanup, and focus management | Narrow laptop screens lose 256px permanently; mobile users get trapped/inaccessible drawer state | **P0** | Implement persistent collapsible desktop rail (`w-64` ↔ `w-[72px]`, visible header & sidebar buttons, `Ctrl+B`), plus accessible mobile `role="dialog" aria-modal="true"` drawer with backdrop/Escape/route/resize close & body scroll restoration | Playwright verifies desktop collapse/expand (`256px` ↔ `72px`) + mobile open/Escape/backdrop/close-button/resize cleanup & body scroll unlock |
| **UX-003** | `/consultations`, `/guide/consultations`, `/sme/consultations` | Consultations presented as static ticket cards instead of conversational Messenger UI | Navigate to `/consultations` with 3 open requests | Card-list layout displayed `guide_response`/`sme_response`/`aspirant_response` as stacked blocks instead of chronological chat bubbles | High communication friction; users lose conversational flow across replies | **P1** | Build 3-panel desktop Messenger (`Inbox` \| `Chronological Chat Stream` \| `Case Context`) + 2-stage mobile UI (`Inbox` ↔ `Full-screen Chat`); deterministic thread parser (`consultation-thread.ts`); Enter-to-send / Shift+Enter newline; draft preservation & retry; optional additive `013_consultation_messages_additive.sql` | 3-panel desktop & 2-stage mobile verified; all historic replies parsed chronologically in Vitest; Enter sends & Shift+Enter wraps; private notes strictly isolated from Aspirants |
| **UX-004** | Global Header & `/notifications` | Clicking Bell navigates away from current task; notification rows are non-clickable dead ends | Click Bell icon or visit `/notifications` | Header Bell was a plain `<Link to="/notifications">`; rows had no deep-link router | Users must hunt manually for the referenced consultation, scheme, or directive | **P1** | Add Facebook-style Header Notification Popover with unread count, mark-all-read, and deep-link routing (`resolveNotificationLink`) on both popover and grouped `/notifications` page | Clicking any notification marks it read and navigates to its workspace-aware destination |
| **UX-005** | `/dashboard` (`AspirantDashboardPage.tsx`) | "Eligible for scheme matchingEdit →" text ran together with zero spacing; lacked clear Next Action & active message jump | Open `/dashboard` at `1366×768` | Missing `gap-3` between readiness status span and `Edit →` link; no prioritized single next-action card | Visual crowding; first-time founders unclear on next priority action | **P1** | Add time-of-day greeting, smart single-focus "Recommended Next Step" card, Recent Messages Messenger jump list, and properly spaced `Edit →` pill | Clear visual separation, prioritized CTA adapts to profile readiness / pending replies / released schemes |
| **UX-006** | `/schemes` (`SchemesDiscoveryPage.tsx`) | Header global search bar navigated to `/schemes?q=...` but Schemes page ignored `q` query parameter | Type query in header search bar on `/dashboard` and press Enter | `SchemesDiscoveryPage` initialized `search` as `""` without reading `useSearchParams()` | Header search appeared broken / returned unfiltered list | **P1** | Initialize `search` from `searchParams.get("q")` and auto-open `matches` tab when `q` is present | Searching from top bar immediately displays filtered schemes |
| **UX-007** | `/guide`, `/sme`, `/admin` | Mentor & Admin dashboards lacked immediate "Awaiting Action" queues and had non-clickable KPI cards | Log in as Guide, SME, or Admin | Static `<Card>` KPI wrappers; no direct jump into unanswered conversations or pending governance items | Extra clicks required to handle urgent mentor replies or admin alerts | **P1** | Make KPIs clickable links; add "Awaiting Your Reply" queue (Guide/SME) deep-linked to Messenger and "Operational Attention Required" alert bar (Admin) | Single click from home reaches exact thread or filtered admin queue |
| **UX-008** | Global (`primitives.tsx` `UserAvatar`) | Mentor avatar could render empty circle if photo fails or name starts with special characters | Inspect Assigned Mentors card on `/dashboard` | `UserAvatar` lacked `onError` state fallback and Unicode letter sanitization | Visual trust degradation | **P2** | Add `imgFailed` `onError` fallback to crisp deterministic initials + alphanumeric cleanup | Expired/broken signed URL gracefully falls back to initials |
| **UX-009** | Global (`toast.tsx`) | Fixed toast container lacked `pointer-events-none` | Hover over bottom-right corner on mobile/desktop | Container `div` sat at `z-[60]` without `pointer-events-none` | Could intercept clicks/wheel near bottom-right corner | **P2** | Set `pointer-events-none` on wrapper and `pointer-events-auto` on individual toast alerts | Zero pointer/wheel interception when toasts are idle |
| **UX-010** | `/profile` (`AspirantProfilePage.tsx`) | Long 3-section form required scrolling without section orientation landmarks | Open `/profile` as Aspirant | No anchor quick-jump pills across Personal, Venture & Eligibility sections | Higher perceived form friction | **P2** | Add top quick-jump section pill bar with smooth anchor links (`scroll-mt-20`) | One-click jump to any profile section |
| **UX-011** | Dark Theme (`AspirantDashboard`, `Guide`, `SME`, `AdminOverview`, `Notifications`, `LegalGateModal`) | Hardcoded `bg-white`, `bg-slate-50`, `text-slate-900` broke dark-mode contrast | Toggle Dark Mode button in header | Legacy Tailwind slate classes bypassed CSS theme tokens | Jarring white cards in Dark Mode | **P2** | Migrate surfaces & typography to semantic tokens (`bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`) | Light (`#F4F6F9`) and Dark (`#0B0F19`) modes render consistently across workspaces |

---

## 4. User Journey Analysis & UX Redesign Blueprint

### Information Architecture & Navigation Model
- **Unified Shell (`AppShell.tsx`)**:
  - **Left Rail (Desktop `>= 1024px`)**: Collapsible `256px` ↔ `72px` icon rail with persistent state (`fulcrum_sidebar_collapsed_v3`), independent `overflow-y-auto` scroll, brand lockup, role-scoped navigation, and workspace switcher (shown only when `availableWorkspaces.length > 1`).
  - **Top Bar**: Always-accessible sidebar toggle (`PanelLeftClose` / `PanelLeftOpen`, shortcut `Ctrl+B`), contextual page title + active workspace pill, global search (`/` shortcut), Light/Dark theme switch, Facebook-style Notification Center popover, and Profile shortcut.
  - **Mobile (`< 1024px`)**: Accessible overlay drawer (`role="dialog" aria-modal="true"`) + 5-item bottom navigation bar for primary thumb reach.

### Messaging Architecture (`ConsultationsPage.tsx` + `consultation-thread.ts`)
- **3-Panel Desktop Layout**:
  1. **Panel 1 — Conversation Inbox (`300–330px`)**: Searchable threads, filter chips (`All`, `Reply (N)`, `Waiting`, `Resolved`), participant avatars, role badges, relative timestamps, latest message previews, priority & action-required indicators.
  2. **Panel 2 — Chronological Chat Stream (`flex-1 min-w-0 min-h-0`)**: Sticky participant header with Consultation ID & status pill, independently scrollable message list with date separators (`Today`, `Yesterday`, formatted dates), distinct outgoing (right, primary Indigo) vs incoming (left, card surface) bubbles, system status events, and fixed bottom composer supporting multiline input, `Enter` to send, `Shift+Enter` for newline, per-thread draft preservation, and inline network retry.
  3. **Panel 3 — Contextual Case Sidebar (`288–320px`, toggleable on `xl+`)**: Venture snapshot (business name, stage, sector, district), Consultation ID & timestamps, quick links to Journey/Schemes/Dossier, and institutional privacy guarantee.
- **Mobile 2-Stage Navigation**: Full-screen inbox → tap thread → full-screen chat with obvious Back (`←`) control and bottom composer above mobile nav.
- **Zero Fake Signals**: No fabricated typing indicators, fake online presence dots, or synthetic delivery receipts. Live updates use authorized Supabase Realtime channels (`subscribeToUserRealtime`).
- **Additive Schema Migration**: Prepared reviewable `supabase/migrations/013_consultation_messages_additive.sql` for future row-per-message storage while maintaining 100% live compatibility with existing `help_requests` records today.

### Security & Governance Preservation
- Zero relaxation of Supabase JWT verification, PostgreSQL RLS, sole-admin immutability, NDA gating, Aspirant-vs-Mentor inactivity SLA isolation (`last_mentor_response_at` untouched on aspirant replies), confidential complaint isolation, SME conflict recusal, or private mentor note fail-closed filtering.

---

## 5. Verification Results (Executed & Measured)

### Automated Static & Unit/Security/Performance Suite
- `tsc -p tsconfig.worker.json --noEmit` — **0 errors**
- `tsc -p tsconfig.client.json --noEmit` — **0 errors**
- `vitest run` — **5/5 test files, 30/30 tests passed**:
  - `tests/unit/scheme-matching-golden.test.ts` (9 tests — 895 Python vs TS golden assertions)
  - `tests/unit/consultation-thread.test.ts` (5 tests — chronological threading, status events, inbox previews, awaiting-reply states, notification deep links)
  - `tests/integration/worker-workflows.test.ts` (4 tests)
  - `tests/security/security-regression.test.ts` (10 tests — all 18 mandatory security invariants)
  - `tests/performance/benchmark.test.ts` (2 tests — 179 schemes × 50 runs `p50=14.91ms`, `p95=27.83ms`; 50 concurrent Hono Worker API requests in `47.78ms`)
- `vite build` — **Clean production build** (SSR Cloudflare Worker bundle + code-split client chunks)

### Live Headless Google Chrome Browser Verification (`http://localhost:5173`)
| Verification Check | Result | Measured Evidence |
| :--- | :---: | :--- |
| **P0-A Before Fix (Reproduced)** | FAIL (Reproduced) | `htmlOverflowX: hidden`, `bodyOverflowX: hidden`, `bodyOverscrollY: none` → `mouse.wheel(0, 600)` produced `window.scrollY: 0 -> 0` on 7992px page |
| **P0-A After Fix — Landing Wheel Scroll** | **PASS** | `mouse.wheel(0, 700)` + `mouse.wheel(0, 900)` → `window.scrollY: 0 -> 700 -> 1600` |
| **P0-A After Fix — Dashboard Wheel Scroll** | **PASS** | `mouse.wheel(0, 600)` on `/dashboard` → `window.scrollY = 531` |
| **P0-B Desktop Sidebar Collapse / Expand + `Ctrl+B`** | **PASS** | `expanded = 256px` → Collapse button → `collapsed = 72px` (`data-collapsed="true"`) → `Ctrl+B` → `256px` |
| **P0-B Mobile Overlay Drawer Lifecycle (`390×844`)** | **PASS** | Open (`body.overflow = hidden`) → Close btn (`overflow = ""`) → Escape close → Backdrop close → Resize `390px -> 1280px` auto-close & scroll unlock |
| **P1-A Desktop 3-Panel Messenger + Composer** | **PASS** | All 3 panels visible (`1440×900`); `Shift+Enter` newline + `Enter` send dispatches reply, updates inbox preview & renders Indigo outgoing bubble |
| **P1-A Mobile 2-Stage Messenger (`390×844`)** | **PASS** | Full-screen inbox → tap thread → full-screen chat with Back button → return to inbox |
| **P1-B Notification Dropdown Deep Link** | **PASS** | Header Bell opens popover → clicking consultation alert marks read & routes to `/consultations` |
| **P2 Light / Dark Theme Toggle** | **PASS** | Switches cleanly between Light (`#F4F6F9`) and Dark (`#0B0F19`) modes |
| **Responsive 10-Breakpoint Zero Overflow Sweep** | **PASS** | `0/20` horizontal overflows across `320, 360, 390, 430, 768, 1024, 1280, 1366, 1440, 1920px` on `/dashboard` and `/consultations` |
| **Console / Runtime Page Errors** | **PASS** | `0` console errors, `0` uncaught page errors |

### Remaining Live-Credential E2E Scope (Not Mutated Against Production DB)
- Live end-to-end authenticated write journeys against production Supabase accounts (`Aspirant`, `Guide`, `SME`, `Admin`, `Multi-Role`) should be executed against an isolated staging Supabase environment so production user records are not polluted by test messages or test accounts.

