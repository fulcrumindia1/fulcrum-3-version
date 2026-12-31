# FULCRUM-INDIA 3.0 — Security, Governance & RLS Audit Report

## 1. Non-Negotiable Security Invariants Verified

| Security Domain | Enforcement Mechanism | Verification Status |
|---|---|---|
| **JWT Identity Derivation** | `middleware/auth.ts` extracts Bearer JWT / HttpOnly cookie and cryptographically verifies it via `supabase.auth.getUser(jwt)`. Client-supplied role or UUID parameters are ignored for identity. | Verified (`security-regression.test.ts`) |
| **Sole Platform Administrator Lock** | Enforced in Worker (`requireSoleAdmin`), PostgreSQL `public.is_admin()`, and triggers `trg_enforce_single_admin_profile` + `trg_enforce_single_admin_user_roles`. | Verified (`security-regression.test.ts` + `rls_security_verification.sql`) |
| **Pending NDA & Revoked Role Gating** | `requireWorkspaceRole("guide" \| "sme")` & `assertCanAccessAspirantCase` require both `user_roles.status = 'active'` AND signed NDA (`nda_dual`/`nda_guide`/`nda_sme`). Revocation immediately unassigns active caseloads and blocks subsequent API requests. | Verified (`security-regression.test.ts`) |
| **Caller-Scoped vs Privileged Clients** | Ordinary user self-writes (`profiles/me`, `notifications`) execute with caller-scoped JWT client (`createCallerClient`). Privileged service-role client (`createAdminClient`) is strictly server-side, never bundled into Vite client code, and gated behind verified authorization helpers. | Verified by static audit & tsconfig separation (`tsconfig.client.json` excludes `src/worker`) |
| **Account Lifecycle Immunity & Rollback** | Sole Admin cannot be suspended, archived, or scheduled for deletion. Legal Hold strictly blocks deletion requests. Failed `account_lifecycle_log` insert triggers profile & relationship snapshot rollback. | Verified (`security-regression.test.ts`) |
| **Mentor SLA Non-Contamination** | `aspirantRespondConsultation` sets `last_interaction_actor_role = 'aspirant'` and NEVER modifies `last_mentor_response_at`. `computeLastMentorInteractionDate` tracks Guide and SME clocks independently and ignores Aspirant replies. | Verified (`security-regression.test.ts`) |
| **Scheme Intelligence Isolation** | `sanitizeSchemeForAspirant` strips `guide_note`, `hidden_agenda`, `red_flags`, and `application_prompt` from all Aspirant endpoints. Aspirants see formally released schemes via `/schemes/released/me`. | Verified (`security-regression.test.ts`) |
| **Private Photo Isolation** | `aspirant-profile-photos` (300s signed URL) accessible only to self, Sole Admin, or active+NDA assigned mentor. `professional-headshots` (900s signed URL) accessible ONLY to self mentor or Sole Admin — strictly denied to Aspirants and peer mentors. Magic-byte validation rejects disguised uploads. | Verified (`security-regression.test.ts`) |
| **Private Case Notes & Complaints** | `is_private_mentor_note` is gated in both `consultations.service.ts` and Migration 012 RLS. `guide_complaints` are visible only to filing Aspirant and Sole Admin; Guides are never notified or permitted to query complaints. | Verified (`security-regression.test.ts` + Migration 012) |
| **Transparent Outreach Reporting** | Opening WhatsApp/Gmail links records `DRAFT_OPENED` only; `SENT_CONFIRMED` requires explicit manual Admin confirmation. | Verified in `governance.service.ts` & `AdminContactsPage.tsx` |

## 2. Secret Hygiene Verification

- `.env.example` contains placeholder values only.
- `VITE_*` browser variables expose ONLY `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and optional `VITE_TURNSTILE_SITE_KEY`.
- `SUPABASE_SECRET_KEY` is accessed strictly inside `src/worker/` and configured via `wrangler secret put`.
- `redactSensitive()` strips Bearer tokens, JWTs, service keys, and password fields from all structured Worker logs and error responses.
