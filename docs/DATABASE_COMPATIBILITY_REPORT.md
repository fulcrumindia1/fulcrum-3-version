# FULCRUM-INDIA 3.0 — Database Schema Compatibility Report

## 1. Existing Schema Inventory (Migrations 000–011)

All **22 PostgreSQL tables**, **2 private storage buckets**, **5 PL/pgSQL functions**, **4 security/immutability triggers**, and **all existing RLS policies** in Supabase PostgreSQL are preserved 100% intact.

### Tables Verified
1. `public.profiles` (extended by migrations 009 & 010 with `account_status`, `legal_hold`, `lifecycle_reason`, `status_reason`, `deletion_scheduled_for`, etc.)
2. `public.relationships` (supports `guide_id`, `guide_ids` JSONB, `sme_id`, `sme_ids` JSONB)
3. `public.journeys`
4. `public.journey_events` (includes `included_in_roadmap`, soft delete `deleted_at`/`deleted_by`)
5. `public.journey_event_revisions` (migration 002)
6. `public.help_requests` (extended by migrations 004 & 011 with actor tracking columns + expanded status CHECK)
7. `public.notifications`
8. `public.assignment_history`
9. `public.schemes`
10. `public.scheme_releases` (extended by migration 008 with `application_stage`, `application_note`, `stage_updated_at`, `stage_updated_by`)
11. `public.scheme_support_reviews` (migration 004)
12. `public.activity_log`
13. `public.user_roles` (migrations 001, 007, 008)
14. `public.legal_documents`
15. `public.legal_acceptances`
16. `public.guide_complaints`
17. `public.sme_conflict_declarations`
18. `public.case_discussions`
19. `public.inactivity_logs` (extended by migration 006 with `mentor_id`, `mentor_role`, `inactivity_episode`, follow-up tracking)
20. `public.external_contact_logs` (migration 006)
21. `public.aspirant_photos` + private bucket `aspirant-profile-photos` (migrations 003 & 005)
22. `public.professional_photos` + private bucket `professional-headshots` (migration 008)
23. `public.account_lifecycle_log` (migrations 009 & 010 — append-only trigger + restrictive RLS)

### Stored Functions & Triggers Preserved
- `public.is_admin()` — Locked exclusively to `lower(email) = 'fulcrumindia1@gmail.com' AND role = 'admin'` (Migration 008).
- `public.current_role()` — Helper for RLS.
- `public.handle_new_user()` — Trigger `on_auth_user_created` on `auth.users`.
- `public.enforce_single_admin_profile_guard()` — Trigger `trg_enforce_single_admin_profile` on `public.profiles`.
- `public.enforce_single_admin_user_roles_guard()` — Trigger `trg_enforce_single_admin_user_roles` on `public.user_roles`.
- `public.enforce_account_lifecycle_log_immutability()` — Trigger `trg_immutable_account_lifecycle_log` blocking UPDATE/DELETE on `public.account_lifecycle_log`.

## 2. Investigation of Seed Discrepancy (170 vs 179 Schemes)

Forensic JSON diff executed against `seed/schemes.json` and `seed/canonical_179_schemes.json`:
- `seed/schemes.json`: **170 unique scheme IDs** (original base dataset from Founder AI Digital Playbook 2026).
- `seed/canonical_179_schemes.json`: **179 unique scheme IDs** — a strict superset containing all 170 base schemes PLUS **9 Admin-authored production schemes**:
  `SCH-ADMIN-366B9476`, `SCH-ADMIN-7A3102E5`, `SCH-ADMIN-7C70C2C1`, `SCH-ADMIN-87C960FF`, `SCH-ADMIN-94414B4C`, `SCH-ADMIN-CB588EA9`, `SCH-ADMIN-DE82AEA2`, `SCH-ADMIN-E6C86C37`, `SCH-ADMIN-F2FF246B`.
- **Policy Decision**: The live production Supabase `public.schemes` table is the sole authoritative source. **NEVER overwrite production `schemes` with either seed JSON file.** `seed/seed_179_schemes_idempotent.sql` is strictly for bootstrapping isolated fresh/staging databases (`ON CONFLICT DO NOTHING`).

## 3. Additive Migration 012 (`012_fulcrum3_serverless_indexes_and_rls_hardening.sql`)

Strictly additive, transactional (`BEGIN ... COMMIT`), and zero-downtime:
1. Adds `aspirant_response TEXT` to `public.help_requests` if missing (aligns threaded reply persistence).
2. Hardens `public.case_discussions` SELECT RLS so `is_private_mentor_note = TRUE` is never exposed to Aspirants even over direct PostgreSQL/Realtime connections.
3. Extends `public.profiles` Guide/SME SELECT RLS to recognize multi-mentor arrays (`guide_ids`, `sme_ids`).
4. Adds 5 targeted btree/partial indexes for paginated serverless queries.
5. Idempotently registers 5 tables in `supabase_realtime` publication.

No tables dropped, no columns removed, no UUIDs modified, no audit rows touched.
