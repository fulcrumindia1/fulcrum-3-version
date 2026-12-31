// =============================================================================
// FULCRUM-INDIA 3.0 — Shared Zod Validation Schemas (Worker API + Client Forms)
// =============================================================================

import { z } from "zod";
import {
  COMPLAINT_REASONS,
  COMPLAINT_STATUSES,
  HELP_REQUEST_STATUSES,
  REQUEST_PRIORITIES,
  SCHEME_APPLICATION_STAGES,
  VALID_GRANTABLE_ROLES,
} from "../constants/taxonomy";

// ── Auth ──
export const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  turnstileToken: z.string().optional(),
});

export const signupAspirantSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().email("Valid email address required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().trim().min(10, "Valid 10-digit phone number required").max(20),
  district: z.string().trim().min(2, "District is required").max(80),
  state: z.string().trim().max(80).default("Tamil Nadu"),
  turnstileToken: z.string().optional(),
});

export const passwordRecoverySchema = z.object({
  email: z.string().trim().email("Valid email address required"),
  turnstileToken: z.string().optional(),
});

export const passwordResetCompleteSchema = z.object({
  new_password: z.string().min(8, "Password must be at least 8 characters"),
  confirm_password: z.string().min(8),
}).refine((d) => d.new_password === d.confirm_password, {
  message: "Passwords do not match",
  path: ["confirm_password"],
});

export const adminCreateMentorSchema = z.object({
  role: z.enum(["guide", "sme"]),
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(25).default(""),
  location: z.string().trim().min(2).max(80).default("Chennai"),
  expertise: z.string().trim().min(2).max(200),
  bio: z.string().trim().max(2000).default(""),
  industry: z.string().trim().max(120).default(""),
  temp_password: z.string().min(8).max(64).optional(),
});

// ── Legal & NDA ──
export const legalAcceptanceSchema = z.object({
  doc_type: z.enum(["terms_and_conditions", "nda_guide", "nda_sme", "nda_dual"]),
  typed_legal_name: z.string().trim().min(3, "Please enter your full legal name (min 3 characters)"),
  typed_acceptance_phrase: z
    .string()
    .trim()
    .refine((v) => v.toUpperCase() === "I ACCEPT", {
      message: "You must explicitly type 'I ACCEPT' to proceed",
    }),
  checkbox_confirmed: z.literal(true, {
    errorMap: () => ({ message: "You must check the confirmation box" }),
  }),
});

// ── Profiles ──
export const aspirantProfileUpdateSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(25).optional(),
  district: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  personal: z
    .object({
      gender: z.string().optional(),
      dob: z.string().optional(),
      address: z.string().optional(),
    })
    .optional(),
  professional: z
    .object({
      education: z.string().optional(),
      skills: z.string().optional(),
      experience: z.string().optional(),
      experience_years: z.union([z.string(), z.number()]).optional(),
    })
    .optional(),
  business: z
    .object({
      business_name: z.string().optional(),
      sector: z.string().optional(),
      subsector: z.string().optional(),
      business_type: z.string().optional(),
      activity: z.string().optional(),
      stage: z.string().optional(),
      description: z.string().optional(),
      revenue: z.string().optional(),
      team_size: z.union([z.string(), z.number()]).optional(),
      udyam_number: z.string().optional(),
      gst_number: z.string().optional(),
      fssai_number: z.string().optional(),
    })
    .optional(),
  demographics: z
    .object({
      state: z.string().optional(),
      district: z.string().optional(),
      gender: z.string().optional(),
      founder_category: z.string().optional(),
      social_category: z.string().optional(),
      is_women_led: z.boolean().optional(),
      women_equity_pct: z.coerce.number().min(0).max(100).optional(),
      differently_abled: z.boolean().optional(),
      minority: z.boolean().optional(),
      ex_serviceman: z.boolean().optional(),
      is_dpiit_recognized: z.boolean().optional(),
      is_startuptn_registered: z.boolean().optional(),
      is_udyam_registered: z.boolean().optional(),
      is_gst_registered: z.boolean().optional(),
      is_fssai_registered: z.boolean().optional(),
      is_drug_license: z.boolean().optional(),
    })
    .optional(),
  assistance_need: z
    .object({
      assistance_goal: z.string().optional(),
      support_type: z.string().optional(),
      quantum_range: z.string().optional(),
      timeframe: z.string().optional(),
    })
    .optional(),
});

export const mentorProfileUpdateSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(25).optional(),
  district: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  expertise: z.string().trim().max(300).optional(),
  bio: z.string().trim().max(2000).optional(),
  industry: z.string().trim().max(150).optional(),
  credentials: z.string().trim().max(500).optional(),
  linkedin: z.string().trim().max(300).optional(),
});

// ── Roles ──
export const grantRoleSchema = z.object({
  user_id: z.string().uuid(),
  role: z.enum(VALID_GRANTABLE_ROLES),
  require_nda: z.boolean().optional(),
});

export const roleMutationSchema = z.object({
  user_id: z.string().uuid(),
  role: z.enum(VALID_GRANTABLE_ROLES),
  reason: z.string().trim().max(500).default(""),
});

// ── Relationships & Assignments ──
export const assignMentorSchema = z.object({
  aspirant_id: z.string().uuid(),
  mentor_id: z.string().uuid(),
  mode: z.enum(["replace", "add"]).default("replace"),
  replace_target_id: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(500).default(""),
  allow_pending_nda: z.boolean().optional(),
  expected_existing_ids: z.array(z.string().uuid()).optional(),
});

export const directorateInterventionNoteSchema = z.object({
  note: z.string().trim().min(4, "Directorate intervention note must be at least 4 characters").max(2000),
  expected_updated_at: z.string().trim().optional(),
});

export const directorateMentorNudgeSchema = z.object({
  custom_message: z.string().trim().max(600).optional(),
});

// ── Hermes Draft & Approve Action Queue (Staging Only — Human-in-the-Loop) ──
export const hermesProposalActionTypeSchema = z.enum([
  "ASSIGN_GUIDE",
  "ASSIGN_SME",
  "POST_DIRECTORATE_NOTE",
  "NUDGE_MENTOR",
  "DRAFT_SCHEME",
]);

export const createHermesProposalSchema = z.object({
  action_type: hermesProposalActionTypeSchema,
  priority: z.enum(["HIGH", "MEDIUM", "LOW"]).default("MEDIUM"),
  confidence_score: z.coerce.number().int().min(0).max(100).default(80),
  title: z.string().trim().min(4).max(180),
  rationale: z.string().trim().min(4).max(1200),
  evidence: z.array(z.string().trim().min(1).max(240)).max(6).default([]),
  payload: z.record(z.unknown()),
});

export const approveHermesProposalSchema = z.object({
  override_note: z.string().trim().max(2000).optional(),
  review_note: z.string().trim().max(500).optional(),
});

export const rejectHermesProposalSchema = z.object({
  reason: z.string().trim().max(500).default("Dismissed by Directorate"),
});

export const batchApproveHermesProposalsSchema = z.object({
  proposal_ids: z.array(z.string().trim().min(4).max(80)).min(1).max(50),
});

export const unassignMentorSchema = z.object({
  aspirant_id: z.string().uuid(),
  mentor_id: z.string().uuid(),
  reason: z.string().trim().max(500).default("Administrative rebalance"),
});

const safeHttpUrlSchema = z
  .string()
  .trim()
  .refine(
    (v) => {
      if (!v) return true;
      try {
        const parsed = new URL(v);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "URL must start with https:// or http://" }
  );

// ── Journey ──
export const createJourneyEventSchema = z.object({
  aspirant_id: z.string().uuid(),
  actor_role: z.enum(["aspirant", "guide", "sme", "admin"]),
  event_type: z.string().trim().min(2).max(80).default("manual_milestone"),
  title: z.string().trim().min(2, "Title is required").max(200),
  description: z.string().trim().min(2, "Description is required").max(4000),
  link: safeHttpUrlSchema.optional().nullable(),
  event_date: z.string().optional(),
  included_in_roadmap: z.boolean().optional(),
});

export const updateJourneyEventSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().min(2).max(4000),
  link: safeHttpUrlSchema.optional().nullable(),
  event_date: z.string().optional(),
  included_in_roadmap: z.boolean().optional(),
  expected_updated_at: z.string().optional(),
  change_reason: z.string().trim().max(500).optional(),
  active_role: z.enum(["aspirant", "guide", "sme", "admin"]).optional(),
});

export const toggleRoadmapSchema = z.object({
  included: z.boolean(),
});

// ── Schemes ──
export const upsertSchemeSchema = z.object({
  id: z.string().trim().optional(),
  source_id: z.string().trim().optional().nullable(),
  name: z.string().trim().min(2, "Scheme name is required").max(300),
  agency: z.string().trim().max(200).optional().nullable(),
  ministry: z.string().trim().max(200).optional().nullable(),
  scheme_type: z.string().trim().max(120).optional().nullable(),
  category_type: z.string().trim().max(120).optional().nullable(),
  funding_type: z.string().trim().max(120).optional().nullable(),
  stage: z.string().trim().max(120).optional().nullable(),
  amount: z.string().trim().max(160).optional().nullable(),
  brief: z.string().trim().max(1500).optional().nullable(),
  description: z.string().trim().max(8000).optional().nullable(),
  sectors: z.array(z.string()).default([]),
  eligibility: z.array(z.string()).default([]),
  terms: z.array(z.string()).default([]),
  hidden_agenda: z.array(z.string()).default([]),
  red_flags: z.array(z.string()).default([]),
  process: z.string().trim().max(4000).optional().nullable(),
  timeline: z.string().trim().max(200).optional().nullable(),
  success_rate: z.string().trim().max(120).optional().nullable(),
  contact: z.string().trim().max(400).optional().nullable(),
  state_scope: z.string().trim().max(120).optional().nullable(),
  geography: z.string().trim().max(120).optional().nullable(),
  application_url: z.string().trim().max(500).optional().nullable(),
  last_verified: z.string().trim().max(80).optional().nullable(),
  application_prompt: z.string().trim().max(4000).optional().nullable(),
  is_active: z.boolean().default(true),
  status: z.enum(["active", "inactive", "archived"]).default("active"),
  display_order: z.coerce.number().int().optional(),
});

export const releaseSchemeSchema = z.object({
  aspirant_id: z.string().uuid(),
  scheme_id: z.string().trim().min(1),
  guide_recommendation: z.string().trim().max(2000).default(""),
  guide_note: z.string().trim().max(2000).default(""),
  allow_disqualified_override: z.boolean().default(false),
});

export const withdrawSchemeSchema = z.object({
  aspirant_id: z.string().uuid(),
  scheme_id: z.string().trim().min(1),
});

export const updateSchemeStageSchema = z.object({
  aspirant_id: z.string().uuid(),
  scheme_id: z.string().trim().min(1),
  stage: z.enum(SCHEME_APPLICATION_STAGES),
  note: z.string().trim().max(1000).default(""),
  actor_role: z.enum(["aspirant", "guide", "admin"]).optional(),
});

export const submitSchemeReviewSchema = z.object({
  aspirant_id: z.string().uuid(),
  scheme_id: z.string().trim().min(1),
  match_score: z.coerce.number().int().min(0).max(100),
  guide_justification: z.string().trim().min(10, "Justification must be at least 10 characters").max(2000),
  failed_criteria: z.array(z.string()).default([]),
  missing_criteria: z.array(z.string()).default([]),
});

export const decideSchemeReviewSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  admin_notes: z.string().trim().min(5, "Administrative notes required (min 5 chars)").max(2000),
});

export const delegateSchemeSchema = z.object({
  scheme_id: z.string().trim().min(1),
  guide_id: z.string().uuid(),
  aspirant_id: z.string().uuid().optional().nullable(),
  priority: z.enum(REQUEST_PRIORITIES).default("HIGH"),
  note: z.string().trim().min(5).max(2000),
});

// ── Consultations & Directives ──
export const createConsultationSchema = z.object({
  subject: z.string().trim().min(3, "Subject is required").max(200),
  message: z.string().trim().min(5, "Message is required").max(4000),
  priority: z.enum(REQUEST_PRIORITIES).default("MEDIUM"),
  category: z.string().trim().max(80).default("GENERAL"),
  category_detail: z.string().trim().max(200).optional().nullable(),
  target_role: z.enum(["guide", "sme"]).default("guide"),
  assigned_guide_id: z.string().uuid().optional().nullable(),
  assigned_sme_id: z.string().uuid().optional().nullable(),
});

export const createMentorConsultationSchema = z.object({
  aspirant_id: z.string().uuid(),
  mentor_role: z.enum(["guide", "sme"]),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(5).max(4000),
  priority: z.enum(REQUEST_PRIORITIES).default("MEDIUM"),
  category: z.string().trim().max(80).default("GENERAL"),
  category_detail: z.string().trim().max(200).optional().nullable(),
});

export const mentorReplyConsultationSchema = z.object({
  mentor_role: z.enum(["guide", "sme"]),
  new_status: z.enum(HELP_REQUEST_STATUSES).default("WAITING_ON_ASPIRANT"),
  response: z.string().trim().min(2, "Response text is required").max(4000),
});

export const aspirantReplyConsultationSchema = z.object({
  response: z.string().trim().min(2, "Response text is required").max(4000),
});

export const consultationStatusTransitionSchema = z.object({
  action: z.enum(["resolve", "reopen"]),
  actor_role: z.enum(["aspirant", "guide", "sme", "admin"]).optional(),
  closing_note: z.string().trim().max(2000).optional(),
});

export const createMentorAdminQuerySchema = z.object({
  aspirant_id: z.string().uuid(),
  mentor_role: z.enum(["guide", "sme"]),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(5).max(4000),
  priority: z.enum(REQUEST_PRIORITIES).default("MEDIUM"),
});

export const adminDirectiveResponseSchema = z.object({
  directive: z.string().trim().min(5, "Official directive is required").max(4000),
  new_status: z.enum(["DIRECTIVE_ISSUED", "RESOLVED", "IN_PROGRESS"]).default("DIRECTIVE_ISSUED"),
  assign_co_guide_id: z.string().uuid().optional().nullable(),
  assign_sme_id: z.string().uuid().optional().nullable(),
});

// ── Case Discussions ──
export const createCaseMessageSchema = z.object({
  aspirant_id: z.string().uuid(),
  author_role: z.enum(["aspirant", "guide", "sme", "admin"]),
  title: z.string().trim().min(2).max(200),
  message: z.string().trim().min(2).max(4000),
  is_private_mentor_note: z.boolean().default(false),
  attachments: z.array(z.string()).default([]),
});

// ── Governance: Complaints, Conflicts, External Contacts ──
export const submitComplaintSchema = z.object({
  guide_id: z.string().uuid().optional().nullable(),
  reason: z.enum(COMPLAINT_REASONS),
  details: z.string().trim().min(10, "Please provide detailed context (minimum 10 characters)").max(4000),
});

export const resolveComplaintSchema = z.object({
  status: z.enum(["UNDER_REVIEW", "RESOLVED", "DISMISSED"]),
  resolution_notes: z.string().trim().min(3).max(2000),
});

export const declareConflictSchema = z.object({
  aspirant_id: z.string().uuid(),
  has_conflict: z.boolean(),
  conflict_details: z.string().trim().max(2000).default(""),
});

export const resolveConflictSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
});

export const recordExternalContactSchema = z.object({
  recipient_id: z.string().uuid(),
  recipient_role: z.enum(["guide", "sme", "aspirant"]),
  aspirant_id: z.string().uuid(),
  channel: z.enum(["whatsapp", "email"]),
  purpose: z.string().trim().max(200).default("General check-in"),
  status: z.enum(["DRAFT_OPENED", "SENT_CONFIRMED", "ACKNOWLEDGED"]).default("DRAFT_OPENED"),
  inactivity_record_id: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(1000).default(""),
});

// ── Account Lifecycle ──
export const lifecycleReasonSchema = z.object({
  reason: z.string().trim().min(3, "A clear administrative reason is required").max(1000),
});

export const requestDeletionSchema = z.object({
  reason: z.string().trim().max(1000).default(""),
  grace_days: z.coerce.number().int().min(1).max(180).default(30),
});

export const setLegalHoldSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().min(3, "Reason is required for legal hold changes").max(1000),
});
