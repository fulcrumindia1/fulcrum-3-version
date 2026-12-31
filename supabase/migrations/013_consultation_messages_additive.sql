-- =============================================================================
-- FULCRUM-INDIA 3.0 — Additive Migration 013: Normalized Consultation Messages
-- OPTIONAL / FORWARD-COMPATIBLE: Does NOT modify or drop existing columns on
-- public.help_requests. Enables persistent row-per-message threading alongside
-- legacy threaded text columns while preserving full RLS & auditability.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.consultation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  help_request_id UUID NOT NULL REFERENCES public.help_requests(id) ON DELETE CASCADE,
  aspirant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('aspirant', 'guide', 'sme', 'admin', 'system')),
  message_type TEXT NOT NULL DEFAULT 'message' CHECK (message_type IN ('message', 'system_event', 'status_change')),
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consultation_messages_req_created
  ON public.consultation_messages (help_request_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_consultation_messages_aspirant
  ON public.consultation_messages (aspirant_id, created_at DESC);

ALTER TABLE public.consultation_messages ENABLE ROW LEVEL SECURITY;

-- Policy 1: Aspirant reads messages strictly for their own non-directive consultations
DROP POLICY IF EXISTS "consultation_messages_aspirant_select" ON public.consultation_messages;
CREATE POLICY "consultation_messages_aspirant_select" ON public.consultation_messages
  FOR SELECT
  USING (
    aspirant_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.help_requests hr
      WHERE hr.id = consultation_messages.help_request_id
        AND hr.aspirant_id = auth.uid()
        AND COALESCE(hr.request_type, '') <> 'mentor_admin_query'
    )
  );

-- Policy 2: Active assigned Guide or SME reads messages for assigned cases only
DROP POLICY IF EXISTS "consultation_messages_mentor_select" ON public.consultation_messages;
CREATE POLICY "consultation_messages_mentor_select" ON public.consultation_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.relationships rel
      WHERE rel.aspirant_id = consultation_messages.aspirant_id
        AND rel.status = 'active'
        AND (
          rel.guide_id = auth.uid()
          OR rel.sme_id = auth.uid()
          OR auth.uid() = ANY(COALESCE(rel.guide_ids, ARRAY[]::uuid[]))
          OR auth.uid() = ANY(COALESCE(rel.sme_ids, ARRAY[]::uuid[]))
        )
    )
  );

-- Policy 3: Sole Platform Admin retains full read/write oversight
DROP POLICY IF EXISTS "consultation_messages_admin_all" ON public.consultation_messages;
CREATE POLICY "consultation_messages_admin_all" ON public.consultation_messages
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Rollback procedure:
-- DROP TABLE IF EXISTS public.consultation_messages;
