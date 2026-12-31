// =============================================================================
// FULCRUM-INDIA 3.0 — Database-Side Admin Dashboard KPI Aggregates (O(1))
// Behavioral parity with services/admin_metrics.py
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminDashboardMetrics } from "@shared/types/database";

export async function getAdminDashboardMetrics(adminClient: SupabaseClient): Promise<AdminDashboardMetrics> {
  const [
    baseAspRes,
    urAspRes,
    guidesRes,
    smesRes,
    journeysRes,
    directivesRes,
    schemesRes,
    complaintsRes,
    reviewsRes,
    conflictsRes,
  ] = await Promise.all([
    adminClient.from("profiles").select("id", { count: "exact", head: true }).eq("role", "aspirant").neq("is_active", false),
    adminClient.from("user_roles").select("user_id").eq("role", "aspirant").eq("status", "active"),
    adminClient.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "guide").eq("status", "active"),
    adminClient.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "sme").eq("status", "active"),
    adminClient.from("journeys").select("id", { count: "exact", head: true }).eq("status", "active"),
    adminClient
      .from("help_requests")
      .select("id", { count: "exact", head: true })
      .eq("request_type", "mentor_admin_query")
      .eq("status", "PENDING_ADMIN"),
    adminClient.from("schemes").select("id", { count: "exact", head: true }),
    adminClient
      .from("guide_complaints")
      .select("id", { count: "exact", head: true })
      .in("status", ["OPEN", "PENDING", "UNDER_REVIEW", "open", "pending", "under_review"]),
    adminClient.from("scheme_support_reviews").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    adminClient
      .from("sme_conflict_declarations")
      .select("id", { count: "exact", head: true })
      .eq("has_conflict", true)
      .in("status", ["DECLARED", "OPEN", "UNDER_REVIEW", "declared", "open", "under_review"]),
  ]);

  let extraAsp = 0;
  const grantIds = (urAspRes.data || []).map((r) => r.user_id).filter(Boolean);
  if (grantIds.length > 0) {
    const extraRes = await adminClient
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("id", grantIds)
      .neq("role", "aspirant")
      .neq("role", "admin")
      .neq("is_active", false);
    extraAsp = extraRes.count ?? 0;
  }

  return {
    aspirants_count: (baseAspRes.count ?? 0) + extraAsp,
    guides_count: guidesRes.count ?? 0,
    smes_count: smesRes.count ?? 0,
    active_journeys_count: journeysRes.count ?? 0,
    pending_directives_count: directivesRes.count ?? 0,
    schemes_count: schemesRes.count ?? 0,
    open_complaints_count: complaintsRes.count ?? 0,
    pending_reviews_count: reviewsRes.count ?? 0,
    open_conflicts_count: conflictsRes.count ?? 0,
  };
}
