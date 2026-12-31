-- =============================================================================
-- FULCRUM-INDIA 3.0 — Migration 012: Additive Indexes, RLS Hardening & Realtime
-- =============================================================================
-- NON-DESTRUCTIVE, ADDITIVE & IDEMPOTENT.
-- Preserves all existing production tables, UUIDs, rows, triggers, and audit logs.
-- Rollback instructions are documented in docs/BACKUP_AND_ROLLBACK_RUNBOOK.md.
-- =============================================================================

BEGIN;

-- 1. Ensure aspirant_response column exists on help_requests (used by threaded replies)
ALTER TABLE public.help_requests
    ADD COLUMN IF NOT EXISTS aspirant_response TEXT;

-- 2. Strengthen case_discussions RLS so private mentor advisory notes are NEVER
--    readable by Aspirants or unassigned third parties even via direct SQL / Realtime!
DROP POLICY IF EXISTS "Authenticated users view authorized case_discussions" ON public.case_discussions;
CREATE POLICY "Authenticated users view authorized case_discussions" ON public.case_discussions
    FOR SELECT TO authenticated
    USING (
        public.is_admin()
        OR (aspirant_id = auth.uid() AND is_private_mentor_note = FALSE)
        OR (
            EXISTS (
                SELECT 1 FROM public.relationships r
                WHERE r.aspirant_id = case_discussions.aspirant_id
                  AND r.status = 'active'
                  AND (
                      r.guide_id = auth.uid()
                      OR (r.guide_ids IS NOT NULL AND r.guide_ids ? auth.uid()::text)
                      OR r.sme_id = auth.uid()
                      OR (r.sme_ids IS NOT NULL AND r.sme_ids ? auth.uid()::text)
                  )
            )
            AND EXISTS (
                SELECT 1 FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND ur.role IN ('guide', 'sme')
                  AND ur.status = 'active'
            )
            AND EXISTS (
                SELECT 1 FROM public.legal_acceptances la
                WHERE la.user_id = auth.uid()
                  AND la.doc_type IN ('nda_dual', 'nda_guide', 'nda_sme')
                  AND la.status = 'ACCEPTED'
            )
        )
    );

-- 3. Strengthen multi-mentor visibility on relationships & profiles for Co-Guides / Multi-SMEs
DROP POLICY IF EXISTS "Guides read assigned aspirants profiles" ON public.profiles;
CREATE POLICY "Guides read assigned aspirants profiles" ON public.profiles
    FOR SELECT TO authenticated USING (
        id IN (
            SELECT r.aspirant_id FROM public.relationships r
            WHERE r.status = 'active'
              AND (r.guide_id = auth.uid() OR (r.guide_ids IS NOT NULL AND r.guide_ids ? auth.uid()::text))
        )
    );

DROP POLICY IF EXISTS "SMEs read assigned aspirants profiles" ON public.profiles;
CREATE POLICY "SMEs read assigned aspirants profiles" ON public.profiles
    FOR SELECT TO authenticated USING (
        id IN (
            SELECT r.aspirant_id FROM public.relationships r
            WHERE r.status = 'active'
              AND (r.sme_id = auth.uid() OR (r.sme_ids IS NOT NULL AND r.sme_ids ? auth.uid()::text))
        )
    );

-- 4. Performance indexes for paginated serverless queries
CREATE INDEX IF NOT EXISTS idx_profiles_district_role
    ON public.profiles (district, role)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_journey_events_aspirant_active
    ON public.journey_events (aspirant_id, event_date DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_help_requests_type_status
    ON public.help_requests (request_type, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_scheme_releases_aspirant_status
    ON public.scheme_releases (aspirant_id, status, released_at DESC);

CREATE INDEX IF NOT EXISTS idx_case_discussions_aspirant_created
    ON public.case_discussions (aspirant_id, created_at ASC);

-- 5. Enable Supabase Realtime publication idempotently for live workspace updates
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'notifications',
            'help_requests',
            'case_discussions',
            'scheme_releases',
            'relationships'
        ] LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
