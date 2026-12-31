-- =============================================================================
-- FULCRUM-INDIA 3.0 — Additive Migration 014: Hermes AI Governance Tables
-- OPTIONAL / REVIEWABLE: Adds isolated staging tables for future persistent
-- Hermes recommendations, saved reports, and append-only AI audit logs.
-- Zero modifications to existing operational tables or RLS policies.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.hermes_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aspirant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recommendation_type TEXT NOT NULL CHECK (recommendation_type IN ('assign_guide', 'assign_sme', 'inactivity_escalation', 'scheme_evaluation', 'other')),
  suggested_mentor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_info JSONB NOT NULL DEFAULT '[]'::jsonb,
  rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'DEFERRED')),
  decided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_notes TEXT,
  decided_at TIMESTAMPTZ,
  data_as_of TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hermes_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type TEXT NOT NULL,
  title TEXT NOT NULL,
  measured_statistics JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_commentary TEXT,
  data_as_of TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  generated_by TEXT NOT NULL DEFAULT 'hermes_ai',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hermes_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('hermes_mcp', 'sole_admin')),
  action TEXT NOT NULL,
  tool_or_endpoint TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hermes_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hermes_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hermes_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sole_admin_all_hermes_recommendations" ON public.hermes_recommendations;
CREATE POLICY "sole_admin_all_hermes_recommendations" ON public.hermes_recommendations
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "sole_admin_all_hermes_reports" ON public.hermes_reports;
CREATE POLICY "sole_admin_all_hermes_reports" ON public.hermes_reports
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "sole_admin_read_hermes_audit_log" ON public.hermes_audit_log;
CREATE POLICY "sole_admin_read_hermes_audit_log" ON public.hermes_audit_log
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS "sole_admin_insert_hermes_audit_log" ON public.hermes_audit_log;
CREATE POLICY "sole_admin_insert_hermes_audit_log" ON public.hermes_audit_log
  FOR INSERT WITH CHECK (public.is_admin());

-- Rollback:
-- DROP TABLE IF EXISTS public.hermes_audit_log;
-- DROP TABLE IF EXISTS public.hermes_reports;
-- DROP TABLE IF EXISTS public.hermes_recommendations;
