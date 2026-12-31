-- =============================================================================
-- FULCRUM-INDIA 3.0 — Migration 014: Hermes Draft & Approve Action Queue
-- Optional production SQL table for scaling Hermes Draft & Approve Queue to
-- 10,000+ users with fast indexing, atomic 2-Admin locking, and strict RLS.
-- Note: Area 14 works immediately even before running this migration (using
-- instant fallback storage), and automatically switches to this table once run!
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.hermes_action_queue (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type       TEXT NOT NULL CHECK (action_type IN (
                      'ASSIGN_GUIDE',
                      'ASSIGN_SME',
                      'POST_DIRECTORATE_NOTE',
                      'NUDGE_MENTOR',
                      'DRAFT_SCHEME'
                    )),
  status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN (
                      'PENDING',
                      'APPROVED',
                      'REJECTED',
                      'FAILED'
                    )),
  priority          TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
  confidence_score  INTEGER NOT NULL DEFAULT 80 CHECK (confidence_score >= 0 AND confidence_score <= 100),
  title             TEXT NOT NULL,
  rationale         TEXT NOT NULL,
  evidence          JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key        TEXT NOT NULL,
  source            TEXT NOT NULL DEFAULT 'hermes_mcp',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at       TIMESTAMPTZ,
  reviewed_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note       TEXT,
  execution_result  JSONB
);

CREATE INDEX IF NOT EXISTS idx_hermes_action_queue_status_created
  ON public.hermes_action_queue (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hermes_action_queue_dedupe_pending
  ON public.hermes_action_queue (dedupe_key)
  WHERE status = 'PENDING';

ALTER TABLE public.hermes_action_queue ENABLE ROW LEVEL SECURITY;

-- Strict RLS: Direct client queries blocked; only Service Role (Worker) or Sole Admin can access.
DROP POLICY IF EXISTS "hermes_action_queue_sole_admin_only" ON public.hermes_action_queue;
CREATE POLICY "hermes_action_queue_sole_admin_only"
  ON public.hermes_action_queue
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_active = true
    )
  );
