// =============================================================================
// FULCRUM-INDIA 3.0 — Shared Domain Utilities
// Profile completion, workspace notification inference, governance masking,
// external contact normalization & courteous templates
// =============================================================================

import {
  ADMIN_MASKED_NAME,
  SCHEME_APPLICATION_STAGES,
  type SchemeApplicationStage,
} from "../constants/taxonomy";
import type { NotificationRow, ProfileData, ProfileRow } from "../types/database";

export function calculateProfileCompletion(p: Partial<ProfileRow>): number {
  let data: ProfileData = {};
  if (typeof p.profile_data === "string") {
    try {
      data = JSON.parse(p.profile_data) as ProfileData;
    } catch {
      data = {};
    }
  } else if (p.profile_data && typeof p.profile_data === "object") {
    data = p.profile_data;
  }

  const personal = data.personal ?? {};
  const prof = data.professional ?? {};
  const biz = data.business ?? {};
  const demo = data.demographics ?? {};

  let points = 0;
  const total = 10;

  // 1. Personal (2 pts)
  if (p.full_name && p.phone) points += 1;
  if (personal.address || p.district) points += 1;

  // 2. Professional (2 pts)
  if (prof.education || prof.skills) points += 1;
  if (prof.experience || prof.experience_years || prof.expertise) points += 1;

  // 3. Business (4 pts)
  if (biz.business_name) points += 1;
  if (biz.sector) points += 1;
  if (biz.stage) points += 1;
  if (biz.description || biz.revenue || biz.brief) points += 1;

  // 4. Demographics (2 pts)
  if (demo.category || demo.founder_category || demo.social_category) points += 1;
  if (p.district && p.state) points += 1;

  return Math.floor((points / total) * 100);
}

export function getMaskedActorName(realName: string, role: string): string {
  if (["admin", "super_admin", "district_admin", "operational_admin"].includes(role)) {
    return ADMIN_MASKED_NAME;
  }
  return realName;
}

export function getStandardRoleLabel(role: string, isAspirantFacing = false): string {
  const r = (role || "").toLowerCase();
  if (r === "admin" || r === "super_admin") return isAspirantFacing ? ADMIN_MASKED_NAME : "Administration";
  if (r === "guide") return "Dedicated Guide";
  if (r === "sme") return "Domain SME";
  if (r === "aspirant") return "Entrepreneur";
  return "System";
}

export function extractApplicationStage(row: {
  application_stage?: string | null;
  eligibility_summary?: string | null;
  guide_note?: string | null;
}): SchemeApplicationStage {
  if (row.application_stage && (SCHEME_APPLICATION_STAGES as readonly string[]).includes(row.application_stage)) {
    return row.application_stage as SchemeApplicationStage;
  }
  for (const field of [row.eligibility_summary, row.guide_note]) {
    const txt = String(field || "");
    if (txt.includes("[AppStage:")) {
      const part = txt.split("[AppStage:", 2)[1]?.split("]", 2)[0]?.trim();
      if (part && (SCHEME_APPLICATION_STAGES as readonly string[]).includes(part)) {
        return part as SchemeApplicationStage;
      }
    }
  }
  return "Recommended";
}

const MENTOR_ASSIGNED_TITLE_MARKERS = [
  "new mentee",
  "co-guide",
  "assigned as",
  "added to advisory",
  "unassigned",
  "caseload",
  "reassigned from",
];

export function inferNotificationWorkspace(
  notif: Partial<NotificationRow> & { target_role?: string; workspace?: string }
): "aspirant" | "guide" | "sme" | "admin" | "all" {
  const explicit = String(notif.target_role || notif.workspace || "").trim().toLowerCase();
  if (explicit === "aspirant" || explicit === "guide" || explicit === "sme" || explicit === "admin" || explicit === "all") {
    return explicit;
  }

  const ntype = String(notif.notification_type || "").trim();
  const ntypeLow = ntype.toLowerCase();
  const titleLow = String(notif.title || "").toLowerCase();
  const msgLow = String(notif.message || "").toLowerCase();
  const combined = `${titleLow} ${msgLow}`;

  if (["account_restored", "account_resumed", "account_suspended", "system_alert"].includes(ntype)) return "all";
  if (["CONFIDENTIAL_COMPLAINT", "SCHEME_SUPPORT_REVIEW", "admin_directive_needed", "INACTIVITY_CRITICAL"].includes(ntype)) return "admin";
  if (["scheme_released", "CONFIDENTIAL_COMPLAINT_UPDATE", "programme_completed", "mentor_guidance_issued", "help_ticket_replied"].includes(ntype)) return "aspirant";

  if (["SCHEME_REVIEW_DECISION", "INACTIVITY_REMINDER", "INACTIVITY_WARNING", "admin_directive_issued"].includes(ntype)) {
    return combined.includes("domain sme") || combined.includes(" sme") || combined.includes("sme ") ? "sme" : "guide";
  }
  if (["help_ticket_created", "aspirant_reply_submitted"].includes(ntype)) {
    if (combined.includes("[domain sme]") || combined.includes("domain sme") || combined.includes("sme consultation")) {
      return "sme";
    }
    return "guide";
  }
  if (["guide_assigned", "guide_reassigned", "guide_unassigned"].includes(ntype)) {
    if (
      MENTOR_ASSIGNED_TITLE_MARKERS.some((m) => combined.includes(m)) ||
      msgLow.includes("you have been assigned") ||
      msgLow.includes("you are no longer assigned")
    ) {
      return "guide";
    }
    return "aspirant";
  }
  if (["sme_assigned", "sme_reassigned", "sme_unassigned"].includes(ntype)) {
    if (
      MENTOR_ASSIGNED_TITLE_MARKERS.some((m) => combined.includes(m)) ||
      msgLow.includes("you have been assigned") ||
      msgLow.includes("you are no longer assigned")
    ) {
      return "sme";
    }
    return "aspirant";
  }
  if (["role_granted", "role_reinstated", "role_revoked", "role_suspended"].includes(ntype)) {
    if (combined.includes("domain sme") || combined.includes(" sme ") || combined.includes("sme role")) return "sme";
    if (combined.includes("guide")) return "guide";
    if (combined.includes("aspirant")) return "aspirant";
    return "all";
  }
  if (ntypeLow.startsWith("sme")) return "sme";
  if (ntypeLow.startsWith("guide")) return "guide";
  return "all";
}

export function filterNotificationsByWorkspace<T extends Partial<NotificationRow>>(
  notifs: T[],
  workspace?: string | null
): T[] {
  if (!workspace) return [...notifs];
  const ws = workspace.trim().toLowerCase();
  if (!["aspirant", "guide", "sme", "admin"].includes(ws)) return [...notifs];
  return notifs.filter((n) => {
    const inferred = inferNotificationWorkspace(n);
    return inferred === ws || inferred === "all";
  });
}

// ── External Contact Helpers (Never claims automated delivery) ──

export function normalizePhoneNumber(
  phone: string | null | undefined,
  defaultCountryCode = "91"
): { digits: string | null; error: string | null } {
  if (!phone) return { digits: null, error: "Phone number is not provided." };
  const raw = phone.trim();
  if (!raw) return { digits: null, error: "Phone number is empty." };

  let cleaned = raw.replace(/[\s\-().]+/g, "");
  if (cleaned.startsWith("+")) cleaned = cleaned.slice(1);
  if (cleaned.startsWith("0") && cleaned.length === 11) cleaned = cleaned.slice(1);

  if (!/^\d+$/.test(cleaned)) {
    return { digits: null, error: "Phone number contains invalid non-numeric characters." };
  }
  if (cleaned.length === 10) {
    cleaned = `${defaultCountryCode}${cleaned}`;
  }
  if (cleaned.length < 10 || cleaned.length > 15) {
    return { digits: null, error: `Invalid phone length (${cleaned.length} digits). Expected 10-15 digits.` };
  }
  return { digits: cleaned, error: null };
}

export function generateWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  const { digits, error } = normalizePhoneNumber(phone);
  if (!digits || error) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message.trim())}`;
}

export function generateGmailComposeUrl(email: string | null | undefined, subject: string, body: string): string | null {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return null;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email.trim())}&su=${encodeURIComponent(subject.trim())}&body=${encodeURIComponent(body.trim())}`;
}

export function getInactivityContactTemplate(
  role: "guide" | "sme",
  mentorName: string,
  aspirantName: string
): { subject: string; body: string } {
  const m = mentorName.trim() || (role === "guide" ? "Guide" : "Specialist");
  const a = aspirantName.trim() || "the Entrepreneur";
  if (role === "guide") {
    return {
      subject: `Fulcrum Support — Gentle Follow-up on ${a}'s Mentorship Case`,
      body: `Dear ${m},\n\nGreetings from Fulcrum Support.\n\nWe kindly request you to review the mentorship case of ${a} and check whether any guidance, consultation responses, or follow-up actions are pending.\n\nYour valuable time and support are greatly appreciated.\n\nWarm regards,\nFulcrum Support`,
    };
  }
  return {
    subject: `Fulcrum Support — Gentle Follow-up on ${a}'s Advisory Case`,
    body: `Dear ${m},\n\nGreetings from Fulcrum Support.\n\nWe kindly request you to review the advisory case of ${a} and attend to any pending technical guidance or consultation requests when possible.\n\nWarm regards,\nFulcrum Support`,
  };
}

export function getAspirantContactTemplate(
  aspirantName: string,
  purpose = "General check-in"
): { subject: string; body: string } {
  const name = aspirantName.trim() || "Entrepreneur";
  const map: Record<string, { subject: string; body: string }> = {
    "General check-in": {
      subject: "Fulcrum Support — Checking In on Your Entrepreneurial Journey",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nWe are reaching out to check on your entrepreneurial journey and whether you require any additional assistance or mentoring support.\n\nWarm regards,\nFulcrum Support`,
    },
    "Profile completion reminder": {
      subject: "Fulcrum Support — Entrepreneur Profile Update Reminder",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nCompleting your entrepreneur profile ensures our matching engine accurately identifies relevant state and central government funding schemes for your venture.\n\nWarm regards,\nFulcrum Support`,
    },
    "Mentorship follow-up": {
      subject: "Fulcrum Support — Mentorship Progress Follow-up",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nWe are following up regarding your dedicated mentorship case to ensure you are receiving the guidance and milestone direction needed for your venture.\n\nWarm regards,\nFulcrum Support`,
    },
    "Consultation follow-up": {
      subject: "Fulcrum Support — Consultation Status Follow-up",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nWe are checking in regarding your recent consultation on Fulcrum. Please continue the discussion or submit follow-up queries directly from your dashboard.\n\nWarm regards,\nFulcrum Support`,
    },
    "Scheme guidance follow-up": {
      subject: "Fulcrum Support — Government Scheme Guidance Follow-up",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nWe are checking in on your government scheme recommendations and applications. Let us know if you need support with eligibility or DPR documentation.\n\nWarm regards,\nFulcrum Support`,
    },
    "Support request follow-up": {
      subject: "Fulcrum Support — Support Inquiry Follow-up",
      body: `Dear ${name},\n\nGreetings from Fulcrum Support.\n\nWe are following up on your recent support inquiry to ensure your concern has been addressed.\n\nWarm regards,\nFulcrum Support`,
    },
  };
  return map[purpose] ?? map["General check-in"];
}

export function appendThreadedReply(existingText: string | null | undefined, newReply: string): string {
  const cleanNew = newReply.trim();
  const cleanExisting = (existingText || "").trim();
  if (!cleanExisting) return cleanNew;
  const ts = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  return `${cleanExisting}\n\n--- Follow-up (${ts}) ---\n${cleanNew}`;
}
