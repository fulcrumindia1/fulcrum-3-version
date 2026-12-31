// =============================================================================
// FULCRUM-INDIA 3.0 — Mentor Inactivity Monitor & Supportive Aspirant Engagement
// Behavioral parity with services/inactivity.py
// CRITICAL RULES:
// 1. Guide & SME inactivity clocks are strictly independent.
// 2. Aspirant replies NEVER reset a mentor's inactivity timer.
// 3. Episode-level idempotency prevents duplicate alerts while allowing future alerts.
// 4. Triggered via Cloudflare Cron Trigger (`0 3 * * *`) or Admin manual scan.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { calculateProfileCompletion } from "@shared/domain/profile-completion";
import type { AspirantEngagementEntry, InactivityLogRow, ProfileRow, RelationshipRow } from "@shared/types/database";
import { checkUserNdaAccepted } from "./legal.service";
import { createNotification } from "./notifications.service";
import { extractGuideIds, extractSmeIds, getPrimaryAdminId } from "./relationships.service";

export interface MentorInteractionInputs {
  mentorId: string;
  aspirantId: string;
  mentorRole: "guide" | "sme";
  assignmentDate?: Date | null;
  schemeReleases: Array<{ guide_id?: string | null; released_at?: string | null; status?: string }>;
  journeyEvents: Array<{ actor_id?: string | null; created_at?: string | null }>;
  caseDiscussions: Array<{ author_id?: string | null; author_role?: string | null; created_at?: string | null }>;
  helpRequests: Array<{
    assigned_guide_id?: string | null;
    assigned_sme_id?: string | null;
    requester_id?: string | null;
    requester_role?: string | null;
    resolved_by?: string | null;
    last_interaction_actor_id?: string | null;
    last_interaction_actor_role?: string | null;
    last_mentor_response_at?: string | null;
    last_handled_at?: string | null;
    updated_at?: string | null;
    guide_response?: string | null;
    sme_response?: string | null;
  }>;
}

/**
 * Pure deterministic calculation of last verified mentor interaction date.
 * Exported directly for unit & security regression testing (SLA non-contamination).
 */
export function computeLastMentorInteractionDate(input: MentorInteractionInputs): Date | null {
  const { mentorId, mentorRole, assignmentDate } = input;
  const timestamps: number[] = [];

  const pushTs = (iso?: string | null) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) timestamps.push(ms);
  };

  // 1. Scheme releases (Guide ONLY)
  if (mentorRole === "guide") {
    for (const r of input.schemeReleases) {
      if (r.guide_id === mentorId && r.status === "RELEASED") {
        pushTs(r.released_at);
      }
    }
  }

  // 2. Journey events authored by this exact mentor
  for (const ev of input.journeyEvents) {
    if (ev.actor_id === mentorId) {
      pushTs(ev.created_at);
    }
  }

  // 3. Case discussions authored by this mentor in this role
  for (const msg of input.caseDiscussions) {
    if (msg.author_id === mentorId && (!msg.author_role || msg.author_role === mentorRole)) {
      pushTs(msg.created_at);
    }
  }

  // 4. Help requests / consultations (Mentor responses ONLY — NEVER Aspirant replies!)
  for (const req of input.helpRequests) {
    const isRelevant =
      (mentorRole === "guide" &&
        (req.assigned_guide_id === mentorId || (req.requester_role === "guide" && req.requester_id === mentorId))) ||
      (mentorRole === "sme" &&
        (req.assigned_sme_id === mentorId || (req.requester_role === "sme" && req.requester_id === mentorId))) ||
      req.resolved_by === mentorId ||
      req.last_interaction_actor_id === mentorId;

    if (!isRelevant) continue;

    const actorRole = req.last_interaction_actor_role;
    const actorId = req.last_interaction_actor_id;

    // CRITICAL INVARIANT: Aspirant reply NEVER resets mentor inactivity clock!
    if (actorRole === "aspirant") {
      if (req.last_mentor_response_at) {
        const belongsToThisMentor =
          req.resolved_by === mentorId ||
          (mentorRole === "guide" && req.assigned_guide_id === mentorId) ||
          (mentorRole === "sme" && req.assigned_sme_id === mentorId);
        if (belongsToThisMentor) {
          pushTs(req.last_mentor_response_at);
        }
      }
      continue;
    }

    if (actorId === mentorId && actorRole === mentorRole) {
      pushTs(req.last_mentor_response_at || req.last_handled_at || req.updated_at);
    } else if (req.last_mentor_response_at && req.resolved_by === mentorId) {
      pushTs(req.last_mentor_response_at);
    } else if (req.guide_response && mentorRole === "guide" && req.resolved_by === mentorId) {
      pushTs(req.last_handled_at);
    } else if (req.sme_response && mentorRole === "sme" && req.resolved_by === mentorId) {
      pushTs(req.last_handled_at);
    }
  }

  const minMs = assignmentDate ? assignmentDate.getTime() : -Infinity;
  const filtered = timestamps.filter((t) => t >= minMs);
  if (filtered.length === 0) return null;
  return new Date(Math.max(...filtered));
}

export async function runCaseloadInactivityScan(
  adminClient: SupabaseClient
): Promise<Array<{ mentor_id: string; mentor_role: "guide" | "sme"; aspirant_id: string; stage: string; days: number }>> {
  const [adminId, relsRes, rolesRes, histRes] = await Promise.all([
    getPrimaryAdminId(adminClient),
    adminClient.from("relationships").select("*").eq("status", "active"),
    adminClient.from("user_roles").select("user_id, role, status").eq("status", "active"),
    adminClient.from("assignment_history").select("*").eq("action", "ASSIGNED").order("created_at", { ascending: false }),
  ]);

  const activeRoleSet = new Set<string>(
    (rolesRes.data || []).map((r) => `${r.user_id}:${r.role}`)
  );
  const histRows = histRes.data || [];
  const now = new Date();
  const createdAlerts: Array<{ mentor_id: string; mentor_role: "guide" | "sme"; aspirant_id: string; stage: string; days: number }> = [];

  for (const rel of (relsRes.data || []) as RelationshipRow[]) {
    const aspirantId = rel.aspirant_id;
    if (!aspirantId) continue;

    const { data: aspProf } = await adminClient.from("profiles").select("*").eq("id", aspirantId).maybeSingle();
    if (!aspProf) continue;
    const aspStatus = String(aspProf.account_status || "ACTIVE").toUpperCase();
    if (aspStatus === "ARCHIVED" || aspStatus === "TEMPORARILY_SUSPENDED" || aspProf.is_active === false) {
      continue;
    }

    const [srRes, jeRes, cdRes, hrRes] = await Promise.all([
      adminClient.from("scheme_releases").select("guide_id, released_at, status").eq("aspirant_id", aspirantId),
      adminClient.from("journey_events").select("actor_id, created_at").eq("aspirant_id", aspirantId).is("deleted_at", null),
      adminClient.from("case_discussions").select("author_id, author_role, created_at").eq("aspirant_id", aspirantId),
      adminClient.from("help_requests").select("*").eq("aspirant_id", aspirantId),
    ]);

    const assignments: Array<{ mentorId: string; role: "guide" | "sme" }> = [];
    for (const gid of extractGuideIds(rel)) {
      if (activeRoleSet.has(`${gid}:guide`) && (await checkUserNdaAccepted(adminClient, gid, "guide"))) {
        assignments.push({ mentorId: gid, role: "guide" });
      }
    }
    for (const sid of extractSmeIds(rel)) {
      if (activeRoleSet.has(`${sid}:sme`) && (await checkUserNdaAccepted(adminClient, sid, "sme"))) {
        assignments.push({ mentorId: sid, role: "sme" });
      }
    }

    const relCreated = rel.created_at ? new Date(rel.created_at) : new Date(now.getTime() - 86400000);

    for (const asg of assignments) {
      const matchingHist = histRows.find(
        (h) => h.aspirant_id === aspirantId && h.mentor_id === asg.mentorId && h.mentor_role === asg.role
      );
      const effectiveAsgDate = matchingHist?.created_at ? new Date(matchingHist.created_at) : relCreated;

      const lastDate =
        computeLastMentorInteractionDate({
          mentorId: asg.mentorId,
          aspirantId,
          mentorRole: asg.role,
          assignmentDate: effectiveAsgDate,
          schemeReleases: srRes.data || [],
          journeyEvents: jeRes.data || [],
          caseDiscussions: cdRes.data || [],
          helpRequests: hrRes.data || [],
        }) ?? effectiveAsgDate;

      const daysInactive = Math.floor((now.getTime() - lastDate.getTime()) / 86400000);
      if (daysInactive < 7) continue;

      const stage =
        daysInactive >= 14
          ? "DAY_14_ADMIN_REVIEW"
          : daysInactive >= 10
            ? "DAY_10_ADMIN_ALERT"
            : "DAY_7_REMINDER";

      const pad = (n: number) => String(n).padStart(2, "0");
      const epStamp = `${lastDate.getUTCFullYear()}${pad(lastDate.getUTCMonth() + 1)}${pad(lastDate.getUTCDate())}${pad(lastDate.getUTCHours())}${pad(lastDate.getUTCMinutes())}`;
      const episodeId = `ep_${asg.mentorId.slice(0, 8)}_${aspirantId.slice(0, 8)}_${epStamp}`;

      // Episode-idempotent insert
      const nowIso = now.toISOString();
      const { error: insErr } = await adminClient.from("inactivity_logs").insert({
        id: crypto.randomUUID(),
        relationship_id: rel.id,
        guide_id: asg.mentorId,
        mentor_id: asg.mentorId,
        mentor_role: asg.role,
        aspirant_id: aspirantId,
        days_inactive: daysInactive,
        escalation_stage: stage,
        inactivity_episode: episodeId,
        status: "ACTIVE",
        notification_sent_at: nowIso,
        created_at: nowIso,
      });

      if (insErr) continue; // Duplicate episode+stage already recorded

      const { data: mProf } = await adminClient.from("profiles").select("full_name").eq("id", asg.mentorId).maybeSingle();
      const mName = mProf?.full_name || (asg.role === "guide" ? "Guide" : "Domain SME");
      const roleLbl = asg.role === "guide" ? "Guide" : "Domain SME";

      if (stage === "DAY_14_ADMIN_REVIEW") {
        await createNotification(adminClient, {
          userId: adminId,
          title: `Critical Inactivity Escalation (14 Days) — ${roleLbl}`,
          message: `${roleLbl} ${mName} has not interacted with ${aspProf.full_name} for ${daysInactive} days. Urgent review or reassignment recommended.`,
          notificationType: "INACTIVITY_CRITICAL",
          actorId: asg.mentorId,
          skipAuthCheck: true,
        });
      } else if (stage === "DAY_10_ADMIN_ALERT") {
        await createNotification(adminClient, {
          userId: adminId,
          title: `Mentor Inactivity Alert (10 Days) — ${roleLbl}`,
          message: `${roleLbl} ${mName} has not interacted with ${aspProf.full_name} for ${daysInactive} days.`,
          notificationType: "INACTIVITY_WARNING",
          actorId: asg.mentorId,
          skipAuthCheck: true,
        });
      } else {
        await createNotification(adminClient, {
          userId: asg.mentorId,
          title: asg.role === "guide" ? "Friendly Reminder: Entrepreneur Check-in" : "Friendly Reminder: Technical Advisory Check-in",
          message: `It has been ${daysInactive} days since your last verified update with ${aspProf.full_name}. Please review their journey or pending consultations.`,
          notificationType: "INACTIVITY_REMINDER",
          actorId: adminId,
          skipAuthCheck: true,
        });
      }

      createdAlerts.push({ mentor_id: asg.mentorId, mentor_role: asg.role, aspirant_id: aspirantId, stage, days: daysInactive });
    }
  }

  return createdAlerts;
}

export async function listInactivityRecordsWithLiveStatus(
  adminClient: SupabaseClient,
  filters: { mentorRole?: string; aspirantId?: string; mentorId?: string } = {}
): Promise<InactivityLogRow[]> {
  let q = adminClient.from("inactivity_logs").select("*").order("created_at", { ascending: false }).limit(200);
  if (filters.mentorRole && filters.mentorRole !== "ALL") q = q.eq("mentor_role", filters.mentorRole);
  if (filters.aspirantId) q = q.eq("aspirant_id", filters.aspirantId);
  if (filters.mentorId) q = q.eq("mentor_id", filters.mentorId);

  const [{ data: logs }, { data: rels }] = await Promise.all([
    q,
    adminClient.from("relationships").select("*").eq("status", "active"),
  ]);

  const rawLogs = (logs || []) as InactivityLogRow[];
  const userIds = Array.from(
    new Set(rawLogs.flatMap((l) => [l.mentor_id || l.guide_id, l.aspirant_id]).filter(Boolean))
  );
  const { data: profiles } = userIds.length
    ? await adminClient.from("profiles").select("id, full_name, email, phone").in("id", userIds)
    : { data: [] };
  const profMap = new Map<string, { full_name: string; email: string; phone: string | null }>();
  for (const p of profiles || []) profMap.set(p.id, p);

  const activeRels = (rels || []) as RelationshipRow[];

  return rawLogs.map((rec) => {
    const mentorId = rec.mentor_id || rec.guide_id;
    const role = (rec.mentor_role || "guide") as "guide" | "sme";
    const rel = activeRels.find((r) => r.aspirant_id === rec.aspirant_id);
    const assigned =
      Boolean(rel) && (role === "guide" ? extractGuideIds(rel).includes(mentorId) : extractSmeIds(rel).includes(mentorId));

    let liveStatus = "Needs Attention";
    let badgeColor = rec.escalation_stage === "DAY_14_ADMIN_REVIEW" ? "#DC2626" : "#F59E0B";
    if (!assigned) {
      liveStatus = "Historical Record";
      badgeColor = "#64748B";
    } else if (rec.status === "RESOLVED") {
      liveStatus = "Resolved";
      badgeColor = "#059669";
    } else if (rec.follow_up_sent_at || rec.status === "FOLLOW_UP_INITIATED") {
      liveStatus = `Follow-up Initiated (${rec.follow_up_channel || "External"})`;
      badgeColor = "#3B82F6";
    }

    const mProf = profMap.get(mentorId);
    const aProf = profMap.get(rec.aspirant_id);
    return {
      ...rec,
      mentor_id: mentorId,
      mentor_role: role,
      mentor_name: mProf?.full_name || "Mentor",
      mentor_email: mProf?.email || "",
      mentor_phone: mProf?.phone ?? null,
      aspirant_name: aProf?.full_name || "Entrepreneur",
      live_status: liveStatus,
      live_badge_color: badgeColor,
      live_days_inactive: rec.days_inactive,
    };
  });
}

export async function evaluateAspirantEngagementRoster(
  adminClient: SupabaseClient
): Promise<AspirantEngagementEntry[]> {
  const [aspRes, relsRes, hrRes, srRes, jeRes] = await Promise.all([
    adminClient.from("profiles").select("*").eq("role", "aspirant").neq("is_active", false),
    adminClient.from("relationships").select("*").eq("status", "active"),
    adminClient.from("help_requests").select("aspirant_id, status, requester_role, last_aspirant_response_at, created_at"),
    adminClient.from("scheme_releases").select("aspirant_id").eq("status", "RELEASED"),
    adminClient.from("journey_events").select("aspirant_id, actor_role, created_at").is("deleted_at", null),
  ]);

  const relByAsp = new Map<string, RelationshipRow>();
  const mentorIds = new Set<string>();
  for (const r of (relsRes.data || []) as RelationshipRow[]) {
    relByAsp.set(r.aspirant_id, r);
    extractGuideIds(r).forEach((id) => mentorIds.add(id));
    extractSmeIds(r).forEach((id) => mentorIds.add(id));
  }

  const { data: mProfs } = mentorIds.size
    ? await adminClient.from("profiles").select("id, full_name").in("id", Array.from(mentorIds))
    : { data: [] };
  const mMap = new Map<string, string>();
  for (const p of mProfs || []) mMap.set(p.id, p.full_name);

  const now = Date.now();
  const roster: AspirantEngagementEntry[] = [];

  for (const asp of (aspRes.data || []) as ProfileRow[]) {
    if (String(asp.account_status || "ACTIVE").toUpperCase() !== "ACTIVE") continue;
    const compPct = calculateProfileCompletion(asp);
    const rel = relByAsp.get(asp.id);
    const guideId = rel?.guide_id ?? null;
    const guideName = guideId ? (mMap.get(guideId) || "Assigned Guide") : "Unassigned";
    const smeNames = rel ? extractSmeIds(rel).map((id) => mMap.get(id) || "SME") : [];

    const tickets = (hrRes.data || []).filter((t) => t.aspirant_id === asp.id);
    const isUnrepliedCheckIn = (t: Record<string, unknown>) =>
      t.request_type === "mentor_initiated" &&
      t.status === "OPEN" &&
      !String(t.aspirant_response || "").trim() &&
      !/^Aspirant Reply:/i.test(String(t.admin_response || "").trim());
    const waitingMentor = tickets.filter(
      (t) => ["OPEN", "IN_PROGRESS", "WAITING_ON_GUIDE_SME"].includes(t.status) && !isUnrepliedCheckIn(t)
    );
    const waitingAsp = tickets.filter(
      (t) => t.status === "WAITING_ON_ASPIRANT" || isUnrepliedCheckIn(t)
    );
    const releasedCount = (srRes.data || []).filter((s) => s.aspirant_id === asp.id).length;
    const events = (jeRes.data || []).filter((e) => e.aspirant_id === asp.id && e.actor_role === "aspirant");

    const tsPairs: Array<{ ms: number; src: string }> = [];
    if (asp.updated_at) tsPairs.push({ ms: Date.parse(asp.updated_at), src: "Profile / Registration" });
    if (asp.created_at) tsPairs.push({ ms: Date.parse(asp.created_at), src: "Profile / Registration" });
    for (const ev of events) {
      if (ev.created_at) tsPairs.push({ ms: Date.parse(ev.created_at), src: "Journey Milestone" });
    }
    for (const tk of tickets) {
      if (tk.last_aspirant_response_at) tsPairs.push({ ms: Date.parse(tk.last_aspirant_response_at), src: "Consultation Reply" });
      else if (tk.created_at && (!tk.requester_role || tk.requester_role === "aspirant")) {
        tsPairs.push({ ms: Date.parse(tk.created_at), src: "Consultation Reply" });
      }
    }
    const validTs = tsPairs.filter((x) => !Number.isNaN(x.ms));
    const latest = validTs.length
      ? validTs.reduce((a, b) => (b.ms > a.ms ? b : a))
      : { ms: now - 86400000, src: "Registration" };
    const daysQuiet = Math.max(0, Math.floor((now - latest.ms) / 86400000));
    const lastStr = new Date(latest.ms).toISOString().slice(0, 10);

    let category = "ACTIVE_ENGAGED";
    let engagementState = "ACTIVE";
    let isBlocked = false;
    let badgeLabel = `Active & Engaged (${daysQuiet}d ago)`;
    let badgeColor = "#10B981";
    let recommendedAction = "No intervention needed; venture is actively progressing.";

    if (!guideId) {
      category = "BLOCKED_ON_ADMIN";
      engagementState = "BLOCKED_ON_ADMIN";
      isBlocked = true;
      badgeLabel = "Blocked on Admin (No Guide Assigned)";
      badgeColor = "#DC2626";
      recommendedAction = "Assign a Dedicated Guide in Mentor Assignments.";
    } else if (waitingMentor.length > 0) {
      category = "WAITING_ON_MENTOR";
      engagementState = "WAITING_ON_MENTOR";
      isBlocked = true;
      badgeLabel = `Waiting on Mentor Reply (${waitingMentor.length} Open)`;
      badgeColor = "#D97706";
      recommendedAction = "Follow up with assigned Guide/SME to answer pending consultation.";
    } else if (compPct < 60) {
      category = "STALLED_ONBOARDING";
      engagementState = "GENTLE_CHECKIN";
      isBlocked = true;
      badgeLabel = `Stalled Onboarding (${compPct}% Profile)`;
      badgeColor = "#7C3AED";
      recommendedAction = "Guide should send a supportive check-in to complete profile.";
    } else if (releasedCount === 0 && daysQuiet >= 7) {
      category = "WAITING_ON_SCHEME_RELEASE";
      engagementState = "WAITING_ON_SCHEME_RELEASE";
      isBlocked = true;
      badgeLabel = "Waiting on Guide Scheme Release";
      badgeColor = "#2563EB";
      recommendedAction = "Guide should evaluate and release initial curated scheme recommendations.";
    } else if (daysQuiet >= 60) {
      category = "DAY_60_DORMANT_REVIEW";
      engagementState = "DORMANT";
      badgeLabel = `60d+ Dormant Review (${daysQuiet}d quiet)`;
      badgeColor = "#64748B";
      recommendedAction = "Supportive re-engagement outreach (never auto-archived).";
    } else if (daysQuiet >= 30) {
      category = "DAY_30_SUPPORTIVE_OUTREACH";
      engagementState = "SUPPORT_NEEDED";
      badgeLabel = `30d Supportive Outreach (${daysQuiet}d quiet)`;
      badgeColor = "#F59E0B";
      recommendedAction = "Guide outreach recommended via WhatsApp/Email or Proactive Consultation.";
    } else if (daysQuiet >= 14) {
      category = "DAY_14_GENTLE_CHECKIN";
      engagementState = "GENTLE_CHECKIN";
      badgeLabel = `14d Gentle Check-In (${daysQuiet}d quiet)`;
      badgeColor = "#3B82F6";
      recommendedAction = "Gentle Guide check-in on venture milestones or DPR progress.";
    }

    const bizName = asp.profile_data?.business?.business_name || "Enterprise";
    roster.push({
      aspirant_id: asp.id,
      full_name: asp.full_name,
      business_name: bizName,
      email: asp.email,
      phone: asp.phone,
      district: asp.district || "Tamil Nadu",
      completion_pct: compPct,
      guide_id: guideId,
      guide_name: guideName,
      sme_names: smeNames,
      days_quiet: daysQuiet,
      last_active_str: lastStr,
      last_activity_source: `${latest.src} · ${lastStr}`,
      released_schemes_count: releasedCount,
      open_tickets_count: waitingMentor.length,
      waiting_on_aspirant_count: waitingAsp.length,
      category,
      engagement_state: engagementState,
      is_blocked: isBlocked,
      badge_label: badgeLabel,
      badge_color: badgeColor,
      recommended_action: recommendedAction,
    });
  }

  const order: Record<string, number> = {
    BLOCKED_ON_ADMIN: 0,
    WAITING_ON_MENTOR: 1,
    STALLED_ONBOARDING: 2,
    WAITING_ON_SCHEME_RELEASE: 3,
    DAY_60_DORMANT_REVIEW: 4,
    DAY_30_SUPPORTIVE_OUTREACH: 5,
    DAY_14_GENTLE_CHECKIN: 6,
    ACTIVE_ENGAGED: 7,
  };
  roster.sort((a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9) || b.days_quiet - a.days_quiet);
  return roster;
}
