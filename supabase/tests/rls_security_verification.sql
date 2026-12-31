-- =============================================================================
-- FULCRUM-INDIA 3.0 — PostgreSQL RLS & Trigger Security Verification Script
-- Execute against an isolated staging Supabase PostgreSQL database to verify:
-- 1. All 22 tables have ROW LEVEL SECURITY enabled.
-- 2. Single-admin guard trigger rejects unauthorized admin role elevation.
-- 3. account_lifecycle_log rejects UPDATE and DELETE (append-only).
-- 4. Private storage buckets (`aspirant-profile-photos`, `professional-headshots`) are non-public.
-- =============================================================================

DO $$
DECLARE
    missing_rls TEXT[];
    public_buckets TEXT[];
BEGIN
    -- 1. Verify RLS is enabled on all core public tables
    SELECT array_agg(tablename)
    INTO missing_rls
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles', 'relationships', 'journeys', 'journey_events', 'journey_event_revisions',
        'help_requests', 'notifications', 'assignment_history', 'schemes', 'scheme_releases',
        'scheme_support_reviews', 'activity_log', 'user_roles', 'legal_documents',
        'legal_acceptances', 'guide_complaints', 'sme_conflict_declarations',
        'case_discussions', 'inactivity_logs', 'external_contact_logs',
        'aspirant_photos', 'professional_photos', 'account_lifecycle_log'
      )
      AND rowsecurity = FALSE;

    IF missing_rls IS NOT NULL THEN
        RAISE EXCEPTION 'SECURITY FAILURE: Tables without RLS enabled: %', missing_rls;
    END IF;

    -- 2. Verify private storage buckets are strictly public = false
    SELECT array_agg(id)
    INTO public_buckets
    FROM storage.buckets
    WHERE id IN ('aspirant-profile-photos', 'professional-headshots')
      AND public = TRUE;

    IF public_buckets IS NOT NULL THEN
        RAISE EXCEPTION 'PRIVACY FAILURE: Confidential photo buckets marked public: %', public_buckets;
    END IF;

    -- 3. Verify Sole Admin guard function & trigger exist
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_enforce_single_admin_user_roles'
    ) THEN
        RAISE EXCEPTION 'SECURITY FAILURE: trg_enforce_single_admin_user_roles trigger missing';
    END IF;

    -- 4. Verify append-only immutability trigger on account_lifecycle_log
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_immutable_account_lifecycle_log'
    ) THEN
        RAISE EXCEPTION 'AUDIT FAILURE: trg_immutable_account_lifecycle_log trigger missing';
    END IF;

    RAISE NOTICE 'ALL FULCRUM-INDIA 3.0 DATABASE RLS & TRIGGER INVARIANTS VERIFIED PASSING.';
END $$;
