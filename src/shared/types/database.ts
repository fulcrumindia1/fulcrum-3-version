// =============================================================================
// FULCRUM-INDIA 3.0 — Authoritative Supabase PostgreSQL & Domain Types
// Matches migrations 000 through 011 (22 tables + 2 storage buckets)
// =============================================================================

export type {
  AccountStatus,
  ComplaintReason,
  ComplaintStatus,
  HelpRequestStatus,
  LifecycleAction,
  RequestPriority,
  RoleGrantStatus,
  SchemeApplicationStage,
  UserRole,
} from "../constants/taxonomy";

import type {
  AccountStatus,
  ComplaintReason,
  ComplaintStatus,
  HelpRequestStatus,
  LifecycleAction,
  RequestPriority,
  RoleGrantStatus,
  SchemeApplicationStage,
  UserRole,
} from "../constants/taxonomy";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface ProfilePersonalData {
  full_name?: string;
  email?: string;
  phone?: string;
  district?: string;
  gender?: string;
  dob?: string;
  address?: string;
}

export interface ProfileProfessionalData {
  education?: string;
  skills?: string;
  experience?: string;
  experience_years?: string | number;
  expertise?: string;
  bio?: string;
  industry?: string;
  credentials?: string;
  linkedin?: string;
}

export interface ProfileBusinessData {
  business_name?: string;
  sector?: string;
  subsector?: string;
  business_type?: string;
  activity?: string;
  stage?: string;
  description?: string;
  brief?: string;
  revenue?: string;
  team_size?: string | number;
  dpiit_registered?: boolean | string;
  startup_tn_registered?: boolean | string;
  udyam_number?: string;
  gst_number?: string;
  fssai_number?: string;
}

export interface ProfileDemographicsData {
  state?: string;
  district?: string;
  gender?: string;
  category?: string;
  founder_category?: string;
  social_category?: string;
  is_women_led?: boolean;
  women_equity_pct?: number;
  differently_abled?: boolean | string;
  minority?: boolean | string;
  ex_serviceman?: boolean | string;
  is_dpiit_recognized?: boolean;
  is_startuptn_registered?: boolean;
  is_udyam_registered?: boolean;
  is_gst_registered?: boolean;
  is_fssai_registered?: boolean;
  is_drug_license?: boolean;
}

export interface AssistanceNeedData {
  assistance_goal?: string;
  support_type?: string;
  quantum_range?: string;
  timeframe?: string;
}

export interface ProfileData {
  personal?: ProfilePersonalData;
  professional?: ProfileProfessionalData;
  business?: ProfileBusinessData;
  demographics?: ProfileDemographicsData;
  assistance_need?: AssistanceNeedData;
  expertise?: string;
  bio?: string;
  industry?: string;
  temp_password_issued?: boolean;
  [key: string]: unknown;
}

export interface ProfileRow {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
  phone: string | null;
  district: string | null;
  state: string | null;
  profile_data: ProfileData;
  is_active: boolean;
  account_status?: AccountStatus;
  status_reason?: string | null;
  lifecycle_reason?: string | null;
  status_updated_at?: string | null;
  status_updated_by?: string | null;
  archived_at?: string | null;
  restored_at?: string | null;
  reactivated_at?: string | null;
  deletion_requested_at?: string | null;
  deletion_requested_by?: string | null;
  deletion_scheduled_for?: string | null;
  legal_hold?: boolean;
  retention_notes?: string | null;
  created_at: string;
  updated_at: string;
  // Computed fields attached by API
  completion_pct?: number;
  active_roles?: UserRole[];
  role_grants?: UserRoleRow[];
  role_status?: RoleGrantStatus;
  assigned_at?: string;
  assignment_notes?: string | null;
  photo_url?: string | null;
}

export interface UserRoleRow {
  id: string;
  user_id: string;
  role: string;
  status: RoleGrantStatus;
  granted_by: string | null;
  granted_at: string;
  activated_at: string | null;
  suspended_at: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface RelationshipRow {
  id: string;
  aspirant_id: string;
  guide_id: string | null;
  guide_ids: string[] | null;
  sme_id: string | null;
  sme_ids: string[] | null;
  assigned_by: string | null;
  status: "active" | "completed" | "inactive";
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnrichedMentors {
  guide: ProfileRow | null;
  guide_b: ProfileRow | null;
  guides: ProfileRow[];
  sme: ProfileRow | null;
  smes: ProfileRow[];
  relationship: RelationshipRow | null;
}

export interface JourneyRow {
  id: string;
  aspirant_id: string;
  title: string;
  business_type: string | null;
  stage: string | null;
  start_date: string | null;
  status: "active" | "completed" | "paused" | "archived";
  created_at: string;
  updated_at: string;
}

export interface JourneyEventData {
  title?: string;
  description?: string;
  link?: string | null;
  included_in_roadmap?: boolean;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface JourneyEventRow {
  id: string;
  journey_id: string;
  aspirant_id: string;
  actor_id: string;
  actor_role: "aspirant" | "guide" | "sme" | "admin" | "system";
  event_type: string;
  event_data: JourneyEventData;
  event_date: string;
  included_in_roadmap: boolean;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;
  // Enriched UI fields
  title?: string;
  description?: string;
  link?: string | null;
  actor_name?: string;
  actor_role_label?: string;
}

export interface JourneyEventRevisionRow {
  id: string;
  journey_event_id: string;
  editor_id: string;
  editor_role: string;
  previous_data: Record<string, unknown>;
  new_data: Record<string, unknown>;
  revision_number: number;
  change_reason: string | null;
  created_at: string;
}

export interface HelpRequestRow {
  id: string;
  aspirant_id: string;
  subject: string;
  message: string;
  priority: RequestPriority;
  status: HelpRequestStatus;
  assigned_guide_id: string | null;
  assigned_sme_id: string | null;
  assigned_at: string | null;
  last_handled_at: string | null;
  escalated_at: string | null;
  escalation_reason: string | null;
  resolved_by: string | null;
  guide_response: string | null;
  sme_response: string | null;
  admin_response: string | null;
  aspirant_response?: string | null;
  responded_by: string | null;
  category: string | null;
  category_detail: string | null;
  target_role: string | null;
  requester_id: string | null;
  requester_role: string | null;
  request_type: string | null;
  admin_directive: string | null;
  directive_issued_at: string | null;
  last_interaction_actor_id?: string | null;
  last_interaction_actor_role?: string | null;
  last_mentor_response_at?: string | null;
  last_aspirant_response_at?: string | null;
  created_at: string;
  updated_at: string;
  // Enriched names & contextual metadata for Messenger case sidebar
  aspirant_name?: string;
  aspirant_email?: string;
  aspirant_district?: string | null;
  aspirant_business_name?: string | null;
  aspirant_sector?: string | null;
  aspirant_stage?: string | null;
  guide_name?: string;
  guide_expertise?: string | null;
  sme_name?: string;
  sme_expertise?: string | null;
  requester_name?: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  actor_id: string | null;
  title: string;
  message: string;
  notification_type: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
  workspace?: string;
}

export interface AssignmentHistoryRow {
  id: string;
  aspirant_id: string;
  mentor_id: string;
  mentor_role: "guide" | "sme";
  assigned_by: string | null;
  action: "ASSIGNED" | "REPLACED" | "UNASSIGNED";
  previous_mentor_id: string | null;
  notes: string | null;
  created_at: string;
  aspirant_name?: string;
  mentor_name?: string;
  previous_mentor_name?: string | null;
}

export interface SchemeRow {
  id: string;
  source_id?: string | null;
  name: string;
  agency?: string | null;
  ministry?: string | null;
  scheme_type?: string | null;
  category_type?: string | null;
  funding_type?: string | null;
  stage?: string | null;
  amount?: string | null;
  brief?: string | null;
  description?: string | null;
  sectors?: string[] | string | null;
  eligibility?: string[] | string | null;
  terms?: string[] | string | null;
  hidden_agenda?: string[] | string | null;
  red_flags?: string[] | string | null;
  process?: string | null;
  timeline?: string | null;
  success_rate?: string | null;
  contact?: string | null;
  state_scope?: string | null;
  geography?: string | null;
  application_url?: string | null;
  last_verified?: string | null;
  application_prompt?: string | null;
  source_dataset?: string | null;
  status?: "active" | "inactive" | "archived";
  is_active?: boolean;
  display_order?: number;
  created_at?: string;
  updated_at?: string;
}

export interface SchemeStructuredRules {
  scheme_id: string | null;
  allowed_states: string[];
  is_tn_only: boolean;
  is_women_only: boolean;
  mandatory_women_equity_pct: number;
  is_sc_st_only: boolean;
  target_categories: string[];
  is_all_sectors: boolean;
  sectors: string[];
  allowed_stages: string[];
  mandatory_registrations: string[];
  min_lakhs: number | null;
  max_lakhs: number | null;
  primary_goal: string;
  funding_type: string;
}

export interface EvidenceChecklistItem {
  item: string;
  status: string;
}

export type RecommendationStatus =
  | "HIGHLY RECOMMENDED"
  | "RECOMMENDED"
  | "POTENTIALLY ELIGIBLE"
  | "LOW FIT"
  | "DISQUALIFIED";

export interface SchemeMatchResult extends SchemeRow {
  match_score: number;
  score: number;
  recommendation_status: RecommendationStatus;
  match_reasons: string[];
  reasons: string[];
  potential_concerns: string[];
  checklist: EvidenceChecklistItem[];
  is_disqualified: boolean;
  structured_rules: SchemeStructuredRules;
}

export interface SchemeReleaseRow {
  id: string;
  aspirant_id: string;
  guide_id: string;
  scheme_id: string;
  status: "DRAFT" | "RELEASED" | "WITHDRAWN";
  guide_note?: string | null;
  guide_recommendation: string | null;
  eligibility_summary: string | null;
  application_stage: SchemeApplicationStage;
  application_note?: string | null;
  stage_updated_at?: string | null;
  stage_updated_by?: string | null;
  released_at: string | null;
  released_by: string | null;
  withdrawn_at: string | null;
  withdrawn_by: string | null;
  created_at: string;
  updated_at: string;
  // Enriched
  scheme_name?: string;
  scheme_agency?: string;
  scheme_amount?: string;
  aspirant_name?: string;
  aspirant_email?: string;
}

export interface SchemeSupportReviewRow {
  id: string;
  aspirant_id: string;
  scheme_id: string;
  guide_id: string;
  match_score: number;
  guide_justification: string;
  failed_criteria: string[];
  missing_criteria: string[];
  status: "PENDING" | "APPROVED" | "REJECTED";
  admin_decision_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  aspirant_name?: string;
  aspirant_email?: string;
  scheme_name?: string;
  scheme_agency?: string;
  scheme_amount?: string;
  guide_name?: string;
  guide_email?: string;
}

export interface LegalDocumentRow {
  id: string;
  doc_type: "terms_and_conditions" | "nda_guide" | "nda_sme" | "nda_dual";
  version: string;
  title: string;
  content: string;
  content_hash: string;
  roles_covered: string[];
  effective_date: string;
  is_mandatory: boolean;
  is_active: boolean;
  created_at: string;
}

export interface LegalAcceptanceRow {
  id: string;
  user_id: string;
  document_id: string;
  doc_type: string;
  doc_version: string;
  doc_hash: string;
  user_email_snapshot: string;
  typed_legal_name: string;
  typed_acceptance_phrase: string;
  checkbox_confirmed: boolean;
  roles_covered: string[];
  ip_address: string | null;
  user_agent: string | null;
  status: string;
  accepted_at: string;
}

export interface GuideComplaintRow {
  id: string;
  aspirant_id: string;
  guide_id: string;
  reason: ComplaintReason;
  details: string | null;
  status: ComplaintStatus;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  aspirant_name?: string;
  guide_name?: string;
}

export interface SmeConflictRow {
  id: string;
  sme_id: string;
  aspirant_id: string;
  has_conflict: boolean;
  conflict_details: string | null;
  status: "DECLARED" | "APPROVED" | "REJECTED";
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  sme_name?: string;
  aspirant_name?: string;
}

export interface CaseDiscussionRow {
  id: string;
  aspirant_id: string;
  author_id: string;
  author_role: string;
  title: string;
  message: string;
  attachments: string[];
  is_private_mentor_note: boolean;
  created_at: string;
  author_name?: string;
}

export interface InactivityLogRow {
  id: string;
  relationship_id: string | null;
  guide_id: string;
  mentor_id: string;
  mentor_role: "guide" | "sme";
  aspirant_id: string;
  days_inactive: number;
  escalation_stage: "DAY_7_REMINDER" | "DAY_10_ADMIN_ALERT" | "DAY_14_ADMIN_REVIEW";
  inactivity_episode: string | null;
  status: string;
  follow_up_channel: string | null;
  follow_up_sent_at: string | null;
  follow_up_notes: string | null;
  notification_sent_at: string;
  created_at: string;
  // Live evaluation fields
  mentor_name?: string;
  mentor_email?: string;
  mentor_phone?: string | null;
  aspirant_name?: string;
  live_status?: string;
  live_badge_color?: string;
  live_days_inactive?: number;
  last_verified_engagement?: string;
}

export interface ExternalContactLogRow {
  id: string;
  admin_id: string;
  recipient_id: string;
  recipient_role: "guide" | "sme" | "aspirant";
  aspirant_id: string;
  inactivity_record_id: string | null;
  channel: "whatsapp" | "email";
  purpose: string;
  status: "DRAFT_OPENED" | "SENT_CONFIRMED" | "ACKNOWLEDGED";
  notes: string | null;
  created_at: string;
}

export interface AccountLifecycleLogRow {
  id: string;
  user_id: string;
  actor_id: string;
  action: LifecycleAction;
  previous_status: string | null;
  new_status: string | null;
  reason: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ArchiveImpactPreview {
  user_id: string;
  full_name: string;
  email: string;
  current_status: AccountStatus;
  legal_hold: boolean;
  active_roles: string[];
  assigned_guide_cases_count: number;
  assigned_sme_cases_count: number;
  orphaned_guide_cases_count: number;
  orphaned_sme_cases_count: number;
  open_consultations_count: number;
  is_admin_user: boolean;
  is_archive_eligible: boolean;
  is_deletion_eligible: boolean;
}

export interface AdminDashboardMetrics {
  aspirants_count: number;
  guides_count: number;
  smes_count: number;
  active_journeys_count: number;
  pending_directives_count: number;
  schemes_count: number;
  open_complaints_count: number;
  pending_reviews_count: number;
  open_conflicts_count: number;
}

export interface AspirantEngagementEntry {
  aspirant_id: string;
  full_name: string;
  business_name: string;
  email: string;
  phone: string | null;
  district: string;
  completion_pct: number;
  guide_id: string | null;
  guide_name: string;
  sme_names: string[];
  days_quiet: number;
  last_active_str: string;
  last_activity_source: string;
  released_schemes_count: number;
  open_tickets_count: number;
  waiting_on_aspirant_count: number;
  category: string;
  engagement_state: string;
  is_blocked: boolean;
  badge_label: string;
  badge_color: string;
  recommended_action: string;
}

export interface AuthSessionContext {
  user: ProfileRow;
  active_roles: UserRole[];
  pending_nda_roles: UserRole[];
  role_grants: UserRoleRow[];
  terms_accepted: boolean;
  nda_accepted_guide: boolean;
  nda_accepted_sme: boolean;
  account_status: AccountStatus;
  legal_hold: boolean;
  deletion_scheduled_for: string | null;
  requires_password_change: boolean;
  is_sole_admin: boolean;
}

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta?: {
    total?: number;
    page?: number;
    pageSize?: number;
    requestId?: string;
  };
}

export interface ApiErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}
