// =============================================================================
// FULCRUM-INDIA 3.0 — Consultations, Mentor Directives & Case Collaboration
// Behavioral parity with services/help_requests.py & services/collaboration.py
// CRITICAL INVARIANTS:
// - Aspirant replies NEVER update last_mentor_response_at (inactivity SLA integrity).
// - Mentor-to-Admin directives are invisible to Aspirants.
// - Private mentor notes in case_discussions are fail-closed hidden from Aspirants
//   and unassigned third parties.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { appendThreadedReply } from "@shared/domain/profile-completion";
import type { CaseDiscussionRow, HelpRequestRow } from "@shared/types/database";
import type { VerifiedActor } from "../lib/env";
import { AppError } from "../lib/errors";
import { assertCanAccessAspirantCase } from "./journey.service";
import { createNotification } from "./notifications.service";
import { assignGuide, assignSme, getAspirantMentors, getPrimaryAdminId } from "./relationships.service";

export async function createAspirantConsultation(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    subject: string;
    message: string;
    priority: string;
    category: string;
    categoryDetail?: string | null;
    targetRole: "guide" | "sme";
    assignedGuideId?: string | null;
    assignedSmeId?: string | null;
  }
): Promise<HelpRequestRow> {
  const mentors = await getAspirantMentors(adminClient, actor.id);
  let targetGuideId: string | null = null;
  let targetSmeId: string | null = null;

  if (params.targetRole === "guide") {
    const validIds = mentors.guides.map((g) => g.id);
    if (params.assignedGuideId && validIds.includes(params.assignedGuideId)) {
      targetGuideId = params.assignedGuideId;
    } else {
      targetGuideId = mentors.guide?.id ?? null;
    }
    if (!targetGuideId) {
      throw new AppError(400, "NO_GUIDE_ASSIGNED", "No Guide is currently assigned to your venture.");
    }
  } else {
    const validIds = mentors.smes.map((s) => s.id);
    if (params.assignedSmeId && validIds.includes(params.assignedSmeId)) {
      targetSmeId = params.assignedSmeId;
    } else {
      targetSmeId = mentors.sme?.id ?? null;
    }
    if (!targetSmeId) {
      throw new AppError(400, "NO_SME_ASSIGNED", "No Domain SME is currently assigned to your advisory panel.");
    }
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("help_requests")
    .insert({
      id: crypto.randomUUID(),
      aspirant_id: actor.id,
      subject: params.subject.trim(),
      message: params.message.trim(),
      priority: params.priority,
      status: "OPEN",
      assigned_guide_id: targetGuideId,
      assigned_sme_id: targetSmeId,
      assigned_at: nowIso,
      category: params.category,
      category_detail: params.categoryDetail?.trim() || null,
      target_role: params.targetRole,
      requester_id: actor.id,
      requester_role: "aspirant",
      request_type: "aspirant_consultation",
      last_interaction_actor_id: actor.id,
      last_interaction_actor_role: "aspirant",
      last_aspirant_response_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "CONSULTATION_CREATE_FAILED", error?.message || "Failed to create consultation.");

  const recipientId = targetGuideId || targetSmeId;
  const roleTag = params.targetRole === "sme" ? "[Domain SME]" : "[Guide]";
  if (recipientId) {
    await createNotification(adminClient, {
      userId: recipientId,
      title: `New Consultation ${roleTag}: ${params.subject.trim()}`,
      message: `${actor.sessionContext.user.full_name} submitted a consultation: "${params.message.trim().slice(0, 100)}"`,
      notificationType: "help_ticket_created",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return data as HelpRequestRow;
}

export async function createMentorInitiatedConsultation(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    aspirantId: string;
    mentorRole: "guide" | "sme";
    subject: string;
    message: string;
    priority: string;
    category: string;
    categoryDetail?: string | null;
  }
): Promise<HelpRequestRow> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, params.aspirantId);
  if (params.mentorRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "Only an assigned Guide can initiate a Guide consultation.");
  }
  if (params.mentorRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "Only an assigned SME can initiate an SME consultation.");
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("help_requests")
    .insert({
      id: crypto.randomUUID(),
      aspirant_id: params.aspirantId,
      subject: params.subject.trim(),
      message: params.message.trim(),
      priority: params.priority,
      status: "WAITING_ON_ASPIRANT",
      assigned_guide_id: params.mentorRole === "guide" ? actor.id : null,
      assigned_sme_id: params.mentorRole === "sme" ? actor.id : null,
      assigned_at: nowIso,
      category: params.category,
      category_detail: params.categoryDetail?.trim() || null,
      target_role: params.mentorRole,
      requester_id: actor.id,
      requester_role: params.mentorRole,
      request_type: "mentor_initiated",
      last_handled_at: nowIso,
      last_mentor_response_at: nowIso,
      last_interaction_actor_id: actor.id,
      last_interaction_actor_role: params.mentorRole,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "MENTOR_CONSULT_FAILED", error?.message || "Failed to send guidance check-in.");

  const roleLabel = params.mentorRole === "guide" ? "Dedicated Guide" : "Domain Specialist";
  await createNotification(adminClient, {
    userId: params.aspirantId,
    title: `Guidance Directive: ${params.subject.trim()}`,
    message: `${actor.sessionContext.user.full_name} (${roleLabel}) issued a guidance check-in: "${params.message.trim().slice(0, 90)}"`,
    notificationType: "mentor_guidance_issued",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return data as HelpRequestRow;
}

export async function listConsultations(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  options: { workspace: "aspirant" | "guide" | "sme" | "admin"; aspirantId?: string }
): Promise<HelpRequestRow[]> {
  let q = adminClient
    .from("help_requests")
    .select(
      "*, aspirant:profiles!aspirant_id(full_name, email, district, profile_data), guide:profiles!assigned_guide_id(full_name, profile_data), sme:profiles!assigned_sme_id(full_name, profile_data)"
    )
    .neq("request_type", "mentor_admin_query")
    .order("updated_at", { ascending: false })
    .limit(200);

  if (options.workspace === "aspirant") {
    q = q.eq("aspirant_id", actor.id);
  } else if (options.workspace === "guide") {
    if (!actor.isSoleAdmin && (!actor.activeRoles.includes("guide") || !actor.ndaAcceptedGuide)) {
      throw new AppError(403, "FORBIDDEN", "Active NDA-verified Guide authorization is required.");
    }
    const { data: rels } = await adminClient.from("relationships").select("aspirant_id, guide_id, guide_ids").eq("status", "active");
    const myAspIds = (rels || [])
      .filter((r) => r.guide_id === actor.id || (Array.isArray(r.guide_ids) && r.guide_ids.includes(actor.id)))
      .map((r) => r.aspirant_id);
    if (options.aspirantId) {
      if (!myAspIds.includes(options.aspirantId) && !actor.isSoleAdmin) {
        throw new AppError(403, "FORBIDDEN", "Not assigned as Guide to this entrepreneur.");
      }
      q = q.eq("aspirant_id", options.aspirantId);
    } else if (myAspIds.length > 0) {
      // Strictly scope to CURRENTLY assigned entrepreneurs — never leak historic tickets after unassignment/revocation!
      q = q.in("aspirant_id", myAspIds).eq("target_role", "guide");
    } else {
      return [];
    }
  } else if (options.workspace === "sme") {
    if (!actor.isSoleAdmin && (!actor.activeRoles.includes("sme") || !actor.ndaAcceptedSme)) {
      throw new AppError(403, "FORBIDDEN", "Active NDA-verified Domain SME authorization is required.");
    }
    const { data: rels } = await adminClient.from("relationships").select("aspirant_id, sme_id, sme_ids").eq("status", "active");
    const myAspIds = (rels || [])
      .filter((r) => r.sme_id === actor.id || (Array.isArray(r.sme_ids) && r.sme_ids.includes(actor.id)))
      .map((r) => r.aspirant_id);
    if (options.aspirantId) {
      if (!myAspIds.includes(options.aspirantId) && !actor.isSoleAdmin) {
        throw new AppError(403, "FORBIDDEN", "Not assigned as SME to this entrepreneur.");
      }
      q = q.eq("aspirant_id", options.aspirantId).eq("target_role", "sme");
    } else if (myAspIds.length > 0) {
      // Strictly scope to CURRENTLY assigned entrepreneurs — never leak historic tickets after unassignment/COI recusal!
      q = q.in("aspirant_id", myAspIds).eq("target_role", "sme");
    } else {
      return [];
    }
  } else if (options.aspirantId) {
    q = q.eq("aspirant_id", options.aspirantId);
  }

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => {
    const asp = r.aspirant as {
      full_name?: string;
      email?: string;
      district?: string | null;
      profile_data?: { business?: { business_name?: string; sector?: string; stage?: string } };
    } | null;
    const guide = r.guide as {
      full_name?: string;
      profile_data?: { expertise?: string; professional?: { expertise?: string } };
    } | null;
    const sme = r.sme as {
      full_name?: string;
      profile_data?: { expertise?: string; industry?: string; professional?: { expertise?: string } };
    } | null;
    return {
      ...(r as unknown as HelpRequestRow),
      aspirant_name: asp?.full_name ?? "Entrepreneur",
      aspirant_email: asp?.email ?? "",
      aspirant_district: asp?.district ?? null,
      aspirant_business_name: asp?.profile_data?.business?.business_name ?? null,
      aspirant_sector: asp?.profile_data?.business?.sector ?? null,
      aspirant_stage: asp?.profile_data?.business?.stage ?? null,
      guide_name: guide?.full_name ?? undefined,
      guide_expertise: guide?.profile_data?.expertise ?? guide?.profile_data?.professional?.expertise ?? null,
      sme_name: sme?.full_name ?? undefined,
      sme_expertise: sme?.profile_data?.expertise ?? sme?.profile_data?.industry ?? sme?.profile_data?.professional?.expertise ?? null,
    };
  });
}

export async function mentorRespondConsultation(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  requestId: string,
  params: { mentorRole: "guide" | "sme"; newStatus: string; response: string }
): Promise<HelpRequestRow> {
  const { data: req } = await adminClient.from("help_requests").select("*").eq("id", requestId).maybeSingle();
  if (!req) throw new AppError(404, "CONSULTATION_NOT_FOUND", "Consultation ticket not found.");

  const access = await assertCanAccessAspirantCase(adminClient, actor, req.aspirant_id);
  if (params.mentorRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "You are not authorized to respond as Guide to this consultation.");
  }
  if (params.mentorRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "You are not authorized to respond as SME to this consultation.");
  }

  const nowIso = new Date().toISOString();
  const field = params.mentorRole === "guide" ? "guide_response" : "sme_response";
  const threaded = appendThreadedReply(req[field] as string | null, params.response);

  const payload: Record<string, unknown> = {
    status: params.newStatus,
    [field]: threaded,
    last_handled_at: nowIso,
    last_mentor_response_at: nowIso,
    last_interaction_actor_id: actor.id,
    last_interaction_actor_role: params.mentorRole,
    responded_by: actor.id,
    updated_at: nowIso,
  };
  if (params.newStatus === "RESOLVED") {
    payload.resolved_by = actor.id;
  }

  const { data: updated, error } = await adminClient
    .from("help_requests")
    .update(payload)
    .eq("id", requestId)
    .select("*")
    .single();
  if (error || !updated) throw new AppError(500, "REPLY_FAILED", error?.message || "Failed to update consultation.");

  const roleTitle = params.mentorRole === "guide" ? "Guide" : "Domain SME";
  await createNotification(adminClient, {
    userId: req.aspirant_id,
    title: `${roleTitle} Responded: ${req.subject}`,
    message: `Your ${roleTitle} replied: "${params.response.trim().slice(0, 100)}" (Status: ${params.newStatus})`,
    notificationType: "help_ticket_replied",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return updated as HelpRequestRow;
}

/**
 * Aspirant replies to an open consultation.
 * CRITICAL SLA INVARIANT: Updates last_aspirant_response_at and sets
 * last_interaction_actor_role='aspirant' — NEVER touches last_mentor_response_at!
 */
export async function aspirantRespondConsultation(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  requestId: string,
  response: string
): Promise<HelpRequestRow> {
  const { data: req } = await adminClient.from("help_requests").select("*").eq("id", requestId).maybeSingle();
  if (!req) throw new AppError(404, "CONSULTATION_NOT_FOUND", "Consultation ticket not found.");
  if (req.aspirant_id !== actor.id) {
    throw new AppError(403, "FORBIDDEN", "You can only respond to your own consultations.");
  }

  const nowIso = new Date().toISOString();
  const threaded = appendThreadedReply(req.aspirant_response as string | null, response);

  const { data: updated, error } = await adminClient
    .from("help_requests")
    .update({
      status: "WAITING_ON_GUIDE_SME",
      aspirant_response: threaded,
      last_handled_at: nowIso,
      last_aspirant_response_at: nowIso,
      last_interaction_actor_id: actor.id,
      last_interaction_actor_role: "aspirant",
      updated_at: nowIso,
    })
    .eq("id", requestId)
    .select("*")
    .single();
  if (error || !updated) throw new AppError(500, "REPLY_FAILED", error?.message || "Failed to post reply.");

  const recipientId = req.assigned_sme_id || req.assigned_guide_id || (req.requester_id !== actor.id ? req.requester_id : null);
  const roleTag = req.target_role === "sme" ? "[Domain SME] " : "";
  if (recipientId) {
    await createNotification(adminClient, {
      userId: recipientId,
      title: `${roleTag}Reply from ${actor.sessionContext.user.full_name}: ${req.subject}`,
      message: `${actor.sessionContext.user.full_name} replied: "${response.trim().slice(0, 90)}"`,
      notificationType: "aspirant_reply_submitted",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return updated as HelpRequestRow;
}

/**
 * Cleanly resolve (end) or reopen a consultation from either the Entrepreneur or
 * the assigned Guide / Domain SME (or Sole Admin).
 * CRITICAL SLA INVARIANT: Entrepreneur resolve/reopen NEVER updates last_mentor_response_at!
 */
export async function updateConsultationLifecycle(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  requestId: string,
  params: { action: "resolve" | "reopen"; actorRole?: "aspirant" | "guide" | "sme" | "admin"; closingNote?: string }
): Promise<HelpRequestRow> {
  const { data: req } = await adminClient.from("help_requests").select("*").eq("id", requestId).maybeSingle();
  if (!req) throw new AppError(404, "CONSULTATION_NOT_FOUND", "Consultation ticket not found.");
  if (req.request_type === "mentor_admin_query") {
    throw new AppError(403, "DIRECTIVES_USE_ADMIN_ROUTE", "Use the Governance Directives endpoint for mentor-admin inquiries.");
  }

  const access = await assertCanAccessAspirantCase(adminClient, actor, req.aspirant_id);
  const effectiveRole: "aspirant" | "guide" | "sme" | "admin" =
    params.actorRole === "admin" && access.isAdmin
      ? "admin"
      : params.actorRole === "sme" && (access.isAssignedSme || access.isAdmin)
        ? "sme"
        : params.actorRole === "guide" && (access.isAssignedGuide || access.isAdmin)
          ? "guide"
          : params.actorRole === "aspirant" && access.isOwner
            ? "aspirant"
            : access.isOwner
              ? "aspirant"
              : access.isAssignedSme && req.target_role === "sme"
                ? "sme"
                : access.isAssignedGuide
                  ? "guide"
                  : access.isAdmin
                    ? "admin"
                    : (() => {
                        throw new AppError(403, "FORBIDDEN", "You are not authorized to update this consultation.");
                      })();

  if (effectiveRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "Only an assigned Guide can resolve or reopen this consultation.");
  }
  if (effectiveRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "Only an assigned Domain SME can resolve or reopen this consultation.");
  }

  const nowIso = new Date().toISOString();
  const note = (params.closingNote || "").trim();
  const payload: Record<string, unknown> = {
    updated_at: nowIso,
    last_handled_at: nowIso,
    last_interaction_actor_id: actor.id,
    last_interaction_actor_role: effectiveRole,
  };

  if (params.action === "resolve") {
    payload.status = "RESOLVED";
    payload.resolved_by = actor.id;
  } else {
    payload.status = effectiveRole === "aspirant" ? "WAITING_ON_GUIDE_SME" : "WAITING_ON_ASPIRANT";
    payload.resolved_by = null;
  }

  if (effectiveRole === "aspirant") {
    // STRICT SLA NON-CONTAMINATION: NEVER touch last_mentor_response_at for Aspirant actions
    payload.last_aspirant_response_at = nowIso;
    if (note) {
      payload.aspirant_response = appendThreadedReply(req.aspirant_response as string | null, note);
    }
  } else if (effectiveRole === "guide" || effectiveRole === "sme") {
    payload.last_mentor_response_at = nowIso;
    payload.responded_by = actor.id;
    if (note) {
      const field = effectiveRole === "guide" ? "guide_response" : "sme_response";
      payload[field] = appendThreadedReply(req[field] as string | null, note);
    }
  } else if (note) {
    payload.admin_response = appendThreadedReply(req.admin_response as string | null, note);
  }

  const { data: updated, error } = await adminClient
    .from("help_requests")
    .update(payload)
    .eq("id", requestId)
    .select("*")
    .single();
  if (error || !updated) {
    throw new AppError(500, "CONSULTATION_STATUS_FAILED", error?.message || "Failed to update consultation status.");
  }

  // Notify counterparty cleanly
  const actorName = actor.sessionContext.user.full_name;
  if (effectiveRole === "aspirant") {
    const recipientId = req.assigned_sme_id || req.assigned_guide_id || (req.requester_id !== actor.id ? req.requester_id : null);
    if (recipientId) {
      await createNotification(adminClient, {
        userId: recipientId,
        title:
          params.action === "resolve"
            ? `Consultation Resolved by Entrepreneur: ${req.subject}`
            : `Consultation Reopened by Entrepreneur: ${req.subject}`,
        message:
          note ||
          (params.action === "resolve"
            ? `${actorName} marked this consultation as resolved.`
            : `${actorName} reopened this consultation for follow-up.`),
        notificationType: params.action === "resolve" ? "help_ticket_replied" : "aspirant_reply_submitted",
        actorId: actor.id,
        skipAuthCheck: true,
      });
    }
  } else {
    const roleLabel = effectiveRole === "sme" ? "Domain SME" : effectiveRole === "guide" ? "Guide" : "Fulcrum Support";
    await createNotification(adminClient, {
      userId: req.aspirant_id,
      title:
        params.action === "resolve"
          ? `Consultation Resolved by ${roleLabel}: ${req.subject}`
          : `Consultation Reopened by ${roleLabel}: ${req.subject}`,
      message:
        note ||
        (params.action === "resolve"
          ? `${actorName} (${roleLabel}) marked this consultation as resolved.`
          : `${actorName} (${roleLabel}) reopened this consultation for further discussion.`),
      notificationType: "help_ticket_replied",
      actorId: actor.id,
      skipAuthCheck: true,
    });
  }

  return updated as HelpRequestRow;
}

// ── Two-Tier Governance: Mentor-to-Admin Inquiries & Official Directives ──

export async function createMentorAdminQuery(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: { aspirantId: string; mentorRole: "guide" | "sme"; subject: string; message: string; priority: string }
): Promise<HelpRequestRow> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, params.aspirantId);
  if (params.mentorRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "DIRECTIVE_ROLE_DENIED", "Only an active assigned Guide may submit a Guide directive inquiry.");
  }
  if (params.mentorRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "DIRECTIVE_ROLE_DENIED", "Only an active assigned Domain SME may submit an SME escalation inquiry.");
  }
  const nowIso = new Date().toISOString();

  const { data, error } = await adminClient
    .from("help_requests")
    .insert({
      id: crypto.randomUUID(),
      aspirant_id: params.aspirantId,
      subject: params.subject.trim(),
      message: params.message.trim(),
      priority: params.priority,
      status: "PENDING_ADMIN",
      requester_id: actor.id,
      requester_role: params.mentorRole,
      request_type: "mentor_admin_query",
      target_role: "admin",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "QUERY_FAILED", error?.message || "Failed to submit admin inquiry.");

  const [adminId, aspRes] = await Promise.all([
    getPrimaryAdminId(adminClient),
    adminClient.from("profiles").select("full_name").eq("id", params.aspirantId).maybeSingle(),
  ]);
  await createNotification(adminClient, {
    userId: adminId,
    title: `New Mentor Inquiry (${params.mentorRole.toUpperCase()}): ${params.subject.trim()}`,
    message: `A mentor requested institutional directive on behalf of ${aspRes.data?.full_name || "Entrepreneur"}.`,
    notificationType: "admin_directive_needed",
    actorId: actor.id,
    skipAuthCheck: true,
  });

  return data as HelpRequestRow;
}

export async function listMentorAdminQueries(
  adminClient: SupabaseClient,
  filters: { mentorId?: string; aspirantId?: string } = {}
): Promise<HelpRequestRow[]> {
  let q = adminClient
    .from("help_requests")
    .select("*, aspirant:profiles!aspirant_id(full_name, email), requester:profiles!requester_id(full_name, role)")
    .eq("request_type", "mentor_admin_query")
    .order("created_at", { ascending: false })
    .limit(200);

  if (filters.mentorId) q = q.eq("requester_id", filters.mentorId);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);

  const { data } = await q;
  return (data || []).map((r: Record<string, unknown>) => ({
    ...(r as unknown as HelpRequestRow),
    aspirant_name: (r.aspirant as { full_name?: string } | null)?.full_name ?? "Entrepreneur",
    aspirant_email: (r.aspirant as { email?: string } | null)?.email ?? "",
    requester_name: (r.requester as { full_name?: string } | null)?.full_name ?? "Mentor",
  }));
}

export async function adminRespondToMentorQuery(
  adminClient: SupabaseClient,
  adminId: string,
  queryId: string,
  params: {
    directive: string;
    newStatus: "DIRECTIVE_ISSUED" | "RESOLVED" | "IN_PROGRESS";
    assignCoGuideId?: string | null;
    assignSmeId?: string | null;
  }
): Promise<HelpRequestRow> {
  const { data: item } = await adminClient.from("help_requests").select("*").eq("id", queryId).maybeSingle();
  if (!item) throw new AppError(404, "QUERY_NOT_FOUND", "Mentor inquiry not found.");

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await adminClient
    .from("help_requests")
    .update({
      status: params.newStatus,
      admin_directive: params.directive.trim(),
      directive_issued_at: nowIso,
      responded_by: adminId,
      resolved_by: params.newStatus !== "IN_PROGRESS" ? adminId : null,
      updated_at: nowIso,
    })
    .eq("id", queryId)
    .select("*")
    .single();
  if (error || !updated) throw new AppError(500, "DIRECTIVE_FAILED", error?.message || "Failed to issue directive.");

  if (params.assignCoGuideId && item.aspirant_id) {
    await assignGuide(adminClient, {
      aspirantId: item.aspirant_id,
      guideId: params.assignCoGuideId,
      adminId,
      mode: "add",
      notes: `Co-Guide assigned via Admin Directive: ${params.directive.trim().slice(0, 60)}`,
    });
  }
  if (params.assignSmeId && item.aspirant_id) {
    await assignSme(adminClient, {
      aspirantId: item.aspirant_id,
      smeId: params.assignSmeId,
      adminId,
      mode: "add",
      notes: `Domain SME assigned via Admin Directive: ${params.directive.trim().slice(0, 60)}`,
    });
  }

  // Notify ONLY the requesting mentor — NEVER the Aspirant
  if (item.requester_id) {
    const roleHint = item.requester_role === "sme" ? "Domain SME" : "Guide";
    await createNotification(adminClient, {
      userId: item.requester_id,
      title: `Administrative Directive Issued (${roleHint}): ${item.subject}`,
      message: `Directorate recorded official directive: "${params.directive.trim().slice(0, 120)}"`,
      notificationType: "admin_directive_issued",
      actorId: adminId,
      skipAuthCheck: true,
    });
  }

  return updated as HelpRequestRow;
}

// ── Case Collaboration & Private Mentor Advisory Notes ──

export async function createCaseMessage(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  params: {
    aspirantId: string;
    authorRole: "aspirant" | "guide" | "sme" | "admin";
    title: string;
    message: string;
    isPrivateMentorNote: boolean;
    attachments?: string[];
  }
): Promise<CaseDiscussionRow> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, params.aspirantId);

  // Enforce strict actor-role authenticity — prevent role spoofing in discussion attribution
  if (params.authorRole === "admin" && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only Platform Administration can post with admin attribution.");
  }
  if (params.authorRole === "guide" && !access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only an assigned Guide can post with Guide attribution.");
  }
  if (params.authorRole === "sme" && !access.isAssignedSme && !access.isAdmin) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only an assigned Domain SME can post with SME attribution.");
  }
  if (params.authorRole === "aspirant" && !access.isOwner) {
    throw new AppError(403, "ROLE_SPOOF_DENIED", "Only the owning entrepreneur can post with Aspirant attribution.");
  }

  if (params.isPrivateMentorNote) {
    if (params.authorRole === "aspirant" || access.isOwner) {
      throw new AppError(403, "PRIVATE_NOTE_DENIED", "Entrepreneurs cannot author private mentor notes.");
    }
    if (!access.isAdmin && !access.isAssignedGuide && !access.isAssignedSme) {
      throw new AppError(403, "PRIVATE_NOTE_DENIED", "Only active NDA-certified assigned mentors or Admin may author private advisory notes.");
    }
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("case_discussions")
    .insert({
      id: crypto.randomUUID(),
      aspirant_id: params.aspirantId,
      author_id: actor.id,
      author_role: actor.isSoleAdmin ? "admin" : params.authorRole,
      title: params.title.trim(),
      message: params.message.trim(),
      attachments: params.attachments ?? [],
      is_private_mentor_note: params.isPrivateMentorNote,
      created_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) throw new AppError(500, "DISCUSSION_CREATE_FAILED", error?.message || "Failed to post case message.");

  return {
    ...(data as CaseDiscussionRow),
    author_name: actor.sessionContext.user.full_name,
  };
}

export async function listCaseMessages(
  adminClient: SupabaseClient,
  actor: VerifiedActor,
  aspirantId: string,
  requestingWorkspace: "aspirant" | "guide" | "sme" | "admin"
): Promise<CaseDiscussionRow[]> {
  const access = await assertCanAccessAspirantCase(adminClient, actor, aspirantId);

  // Fail-closed private note gate
  const canViewPrivate =
    requestingWorkspace !== "aspirant" &&
    !access.isOwner &&
    (access.isAdmin || access.isAssignedGuide || access.isAssignedSme);

  let q = adminClient
    .from("case_discussions")
    .select("*, author:profiles!author_id(full_name)")
    .eq("aspirant_id", aspirantId)
    .order("created_at", { ascending: true });

  if (!canViewPrivate) {
    q = q.eq("is_private_mentor_note", false);
  }

  const { data } = await q;
  return (data || [])
    .filter((r) => canViewPrivate || !r.is_private_mentor_note)
    .map((r: Record<string, unknown>) => ({
      ...(r as unknown as CaseDiscussionRow),
      author_name: (r.author as { full_name?: string } | null)?.full_name ?? "Team Member",
    }));
}
