-- =============================================================================
-- FULCRUM-INDIA 3.0 — Migration 015: Bespoke 1-on-1 Mentorship Workflows
-- Additive, non-destructive schema for:
--   1. Private Case Document Vault (case-documents bucket + case_documents)
--   2. Per-Case Bespoke Action Plan (case_action_items)
--   3. 1-on-1 Mentorship Session Scheduler, Call Wrap-Up & Session Pulse
--   4. Pinned Mentor-Only Case Brief & Guide->SME Referral Brief
-- Zero drops or alterations to existing production tables.
-- =============================================================================

-- 1. Private Case Document Vault Storage Bucket (NEVER public!)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'case-documents',
  'case-documents',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- 2. Private Case Documents Metadata Table
CREATE TABLE IF NOT EXISTS public.case_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aspirant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  uploader_role TEXT NOT NULL CHECK (uploader_role IN ('aspirant', 'guide', 'sme', 'admin')),
  category TEXT NOT NULL DEFAULT 'DPR',
  filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  notes TEXT,
  review_status TEXT NOT NULL DEFAULT 'UNDER_REVIEW' CHECK (review_status IN ('UNDER_REVIEW', 'VERIFIED', 'NEEDS_REVISION')),
  review_note TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_case_documents_aspirant ON public.case_documents (aspirant_id, created_at DESC);

-- 3. Per-Case Bespoke Action Plan Table
CREATE TABLE IF NOT EXISTS public.case_action_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aspirant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  creator_role TEXT NOT NULL CHECK (creator_role IN ('aspirant', 'guide', 'sme', 'admin')),
  owner_role TEXT NOT NULL DEFAULT 'aspirant' CHECK (owner_role IN ('aspirant', 'guide', 'sme')),
  title TEXT NOT NULL,
  description TEXT,
  due_date DATE,
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('HIGH', 'MEDIUM', 'LOW')),
  status TEXT NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO', 'IN_PROGRESS', 'SUBMITTED', 'VERIFIED')),
  graduated_journey_event_id UUID,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_case_action_items_aspirant ON public.case_action_items (aspirant_id, status, due_date);

-- 4. 1-on-1 Mentorship Sessions, Post-Call Wrap-Ups & Quiet Session Pulse
CREATE TABLE IF NOT EXISTS public.mentorship_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aspirant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mentor_id UUID NOT NULL REFERENCES public.profiles(id),
  mentor_role TEXT NOT NULL CHECK (mentor_role IN ('guide', 'sme', 'admin')),
  title TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  mode TEXT NOT NULL DEFAULT 'GOOGLE_MEET' CHECK (mode IN ('PHONE', 'GOOGLE_MEET', 'ZOOM', 'IN_PERSON')),
  meeting_link TEXT,
  agenda TEXT,
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED')),
  wrap_up_discussed TEXT,
  wrap_up_decisions TEXT,
  wrap_up_next_steps TEXT,
  completed_at TIMESTAMPTZ,
  aspirant_pulse TEXT CHECK (aspirant_pulse IN ('CLEAR_HELPFUL', 'NEED_CLARITY', 'FEELING_STUCK')),
  aspirant_pulse_note TEXT,
  pulse_submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mentorship_sessions_aspirant ON public.mentorship_sessions (aspirant_id, scheduled_for DESC);

-- 5. Pinned Mentor-Only Case Brief & Guide->SME Referral Brief (NEVER visible to Aspirants!)
CREATE TABLE IF NOT EXISTS public.case_handover_briefs (
  aspirant_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  core_goal TEXT,
  key_roadblock TEXT,
  preferred_contact_style TEXT,
  handover_notes TEXT,
  sme_referral_domain TEXT,
  sme_referral_question TEXT,
  sme_referral_status TEXT NOT NULL DEFAULT 'NONE' CHECK (sme_referral_status IN ('NONE', 'REQUESTED', 'ACTIVE', 'COMPLETED')),
  sme_mandate_summary TEXT,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security on all 4 new tables
ALTER TABLE public.case_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_action_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mentorship_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_handover_briefs ENABLE ROW LEVEL SECURITY;

-- Note: Worker enforces strict case-scoped authorization via assertCanAccessAspirantCase
-- and service-role adminClient; explicit owner policies below protect direct client queries.
DROP POLICY IF EXISTS "case_documents_owner_select" ON public.case_documents;
CREATE POLICY "case_documents_owner_select" ON public.case_documents
  FOR SELECT USING (auth.uid() = aspirant_id);

DROP POLICY IF EXISTS "case_action_items_owner_select" ON public.case_action_items;
CREATE POLICY "case_action_items_owner_select" ON public.case_action_items
  FOR SELECT USING (auth.uid() = aspirant_id);

DROP POLICY IF EXISTS "mentorship_sessions_owner_select" ON public.mentorship_sessions;
CREATE POLICY "mentorship_sessions_owner_select" ON public.mentorship_sessions
  FOR SELECT USING (auth.uid() = aspirant_id OR auth.uid() = mentor_id);

-- case_handover_briefs has ZERO Aspirant SELECT policy (fail-closed mentor/admin only!)
