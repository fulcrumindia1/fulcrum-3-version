// =============================================================================
// FULCRUM-INDIA 3.0 — Consultation Thread Parser & Notification Routing Engine
// Converts legacy/production help_requests threaded text columns into an
// ordered, Messenger-grade chronological message timeline without losing a
// single historical character or altering database invariants.
// =============================================================================

import type { HelpRequestRow, NotificationRow, UserRole } from "../types/database";

export interface ThreadMessage {
  id: string;
  senderRole: "aspirant" | "guide" | "sme" | "admin" | "system";
  senderName: string;
  senderLabel: string;
  body: string;
  timestamp: string;
  sortOrder: number;
  isSystem?: boolean;
}

// Matches both Fulcrum 3.0 `--- Follow-up (2026-...) ---` and legacy Streamlit `— [30 Dec 2026 12:34 UTC] Follow-up —`
const FOLLOW_UP_SPLIT_RE = /\n*(?:---\s*Follow-up\s*\(([^)]+)\)\s*---|—\s*\[([^\]]+)\]\s*Follow-up\s*—)\n*/gi;

function parseFollowUpTimestamp(raw: string, fallback: string): string {
  const direct = Date.parse(raw.trim());
  if (!Number.isNaN(direct)) return new Date(direct).toISOString();
  const cleaned = raw.trim().replace(/\s+UTC$/i, "").replace(" ", "T");
  const isoCandidate = cleaned.endsWith("Z") ? cleaned : `${cleaned}:00Z`;
  const parsed = Date.parse(isoCandidate);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  return fallback;
}

function splitThreadedColumn(
  rawText: string | null | undefined,
  firstTimestamp: string
): Array<{ body: string; timestamp: string }> {
  const text = (rawText || "").trim();
  if (!text) return [];

  const parts: Array<{ body: string; timestamp: string }> = [];
  let lastIndex = 0;
  let currentTs = firstTimestamp;
  let match: RegExpExecArray | null;

  FOLLOW_UP_SPLIT_RE.lastIndex = 0;
  while ((match = FOLLOW_UP_SPLIT_RE.exec(text)) !== null) {
    const chunk = text.slice(lastIndex, match.index).trim();
    if (chunk) {
      parts.push({ body: chunk, timestamp: currentTs });
    }
    currentTs = parseFollowUpTimestamp(match[1] || match[2] || "", firstTimestamp);
    lastIndex = match.index + match[0].length;
  }

  const tail = text.slice(lastIndex).trim();
  if (tail) {
    parts.push({ body: tail, timestamp: currentTs });
  }

  return parts;
}

/**
 * Legacy Streamlit saved mentor-initiated check-ins with status="OPEN" (instead of WAITING_ON_ASPIRANT).
 * Detecting this cleanly prevents displaying "Awaiting Mentor" when the mentor actually spoke last!
 */
export function isUnrepliedMentorCheckIn(ticket: HelpRequestRow): boolean {
  const hasAspirantReply =
    Boolean(ticket.aspirant_response?.trim()) ||
    Boolean(ticket.admin_response && /^Aspirant Reply:/i.test(ticket.admin_response.trim()));
  return (
    ticket.request_type === "mentor_initiated" &&
    ticket.status === "OPEN" &&
    !hasAspirantReply
  );
}

/**
 * Builds a deterministic chronological list of chat bubbles from a HelpRequestRow.
 * Preserves original request, Guide replies, SME replies, Aspirant follow-ups,
 * and institutional system events (creation / resolution).
 */
export function buildConsultationMessages(ticket: HelpRequestRow): ThreadMessage[] {
  const messages: ThreadMessage[] = [];
  const createdTs = ticket.created_at || new Date().toISOString();
  const updatedTs = ticket.updated_at || createdTs;

  const isMentorInitiated = ticket.request_type === "mentor_initiated";
  const initialRole: ThreadMessage["senderRole"] = isMentorInitiated
    ? ticket.requester_role === "sme"
      ? "sme"
      : "guide"
    : "aspirant";

  const aspirantName = ticket.aspirant_name || "Entrepreneur";
  const guideName = ticket.guide_name || "Dedicated Guide";
  const smeName = ticket.sme_name || "Domain SME";

  // 1. Initial opening message
  messages.push({
    id: `${ticket.id}-init`,
    senderRole: initialRole,
    senderName:
      initialRole === "aspirant"
        ? aspirantName
        : initialRole === "sme"
          ? smeName
          : guideName,
    senderLabel:
      initialRole === "aspirant"
        ? "Entrepreneur"
        : initialRole === "sme"
          ? "Domain SME"
          : "Dedicated Guide",
    body: ticket.message || "",
    timestamp: createdTs,
    sortOrder: Date.parse(createdTs) || 0,
  });

  // 2. Guide responses
  const guideBaseTs = ticket.last_mentor_response_at || ticket.last_handled_at || updatedTs;
  const guideParts = splitThreadedColumn(ticket.guide_response, guideBaseTs);
  guideParts.forEach((p, idx) => {
    const parsedTime = Date.parse(p.timestamp) || (Date.parse(createdTs) + 1000 + idx * 1000);
    messages.push({
      id: `${ticket.id}-guide-${idx}`,
      senderRole: "guide",
      senderName: guideName,
      senderLabel: "Dedicated Guide",
      body: p.body,
      timestamp: p.timestamp,
      sortOrder: parsedTime,
    });
  });

  // 3. SME responses
  const smeBaseTs = ticket.last_mentor_response_at || ticket.last_handled_at || updatedTs;
  const smeParts = splitThreadedColumn(ticket.sme_response, smeBaseTs);
  smeParts.forEach((p, idx) => {
    const parsedTime = Date.parse(p.timestamp) || (Date.parse(createdTs) + 1500 + idx * 1000);
    messages.push({
      id: `${ticket.id}-sme-${idx}`,
      senderRole: "sme",
      senderName: smeName,
      senderLabel: "Domain SME",
      body: p.body,
      timestamp: p.timestamp,
      sortOrder: parsedTime,
    });
  });

  // 4. Aspirant follow-ups
  const aspBaseTs = ticket.last_aspirant_response_at || updatedTs;
  const aspParts = splitThreadedColumn(ticket.aspirant_response, aspBaseTs);
  aspParts.forEach((p, idx) => {
    const parsedTime = Date.parse(p.timestamp) || (Date.parse(createdTs) + 2000 + idx * 1000);
    messages.push({
      id: `${ticket.id}-asp-${idx}`,
      senderRole: "aspirant",
      senderName: aspirantName,
      senderLabel: "Entrepreneur",
      body: p.body,
      timestamp: p.timestamp,
      sortOrder: parsedTime,
    });
  });

  // 5. Admin response (OR legacy Streamlit pre-011 fallback where aspirant replies were stored as "Aspirant Reply: ...")
  if (ticket.admin_response?.trim()) {
    const rawAdmin = ticket.admin_response.trim();
    const isLegacyAspirantReply = /^Aspirant Reply:\s*/i.test(rawAdmin);
    if (isLegacyAspirantReply) {
      const cleanedBody = rawAdmin.replace(/^Aspirant Reply:\s*/i, "").trim();
      const legacyParts = splitThreadedColumn(cleanedBody, ticket.last_aspirant_response_at || updatedTs);
      legacyParts.forEach((p, idx) => {
        const parsedTime = Date.parse(p.timestamp) || (Date.parse(updatedTs) || 0) + 300 + idx * 1000;
        messages.push({
          id: `${ticket.id}-asp-legacy-${idx}`,
          senderRole: "aspirant",
          senderName: aspirantName,
          senderLabel: "Entrepreneur",
          body: p.body.replace(/^Aspirant Reply:\s*/i, "").trim(),
          timestamp: p.timestamp,
          sortOrder: parsedTime,
        });
      });
    } else {
      messages.push({
        id: `${ticket.id}-admin`,
        senderRole: "admin",
        senderName: "Fulcrum Support",
        senderLabel: "Directorate",
        body: rawAdmin,
        timestamp: updatedTs,
        sortOrder: (Date.parse(updatedTs) || 0) + 500,
      });
    }
  }

  // Sort chronologically while keeping opening message strictly first
  const [opening, ...rest] = messages;
  rest.sort((a, b) => a.sortOrder - b.sortOrder);

  const ordered: ThreadMessage[] = [opening, ...rest];

  if (ticket.status === "RESOLVED") {
    ordered.push({
      id: `${ticket.id}-resolved`,
      senderRole: "system",
      senderName: "System",
      senderLabel: "Status Update",
      body: "Consultation marked as Resolved.",
      timestamp: updatedTs,
      sortOrder: Number.MAX_SAFE_INTEGER,
      isSystem: true,
    });
  }

  return ordered;
}

/**
 * Returns the latest human message snippet for the Messenger conversation inbox preview.
 */
export function getLatestPreview(ticket: HelpRequestRow): { preview: string; senderPrefix: string } {
  const msgs = buildConsultationMessages(ticket).filter((m) => !m.isSystem);
  const last = msgs[msgs.length - 1];
  if (!last) return { preview: ticket.message || "", senderPrefix: "" };
  return {
    preview: last.body.replace(/\s+/g, " ").trim(),
    senderPrefix: last.senderLabel,
  };
}

/**
 * Determines whether the consultation currently awaits a reply from the viewer's workspace.
 */
export function isAwaitingMyResponse(ticket: HelpRequestRow, workspace: UserRole): boolean {
  if (ticket.status === "RESOLVED") return false;
  const unrepliedCheckIn = isUnrepliedMentorCheckIn(ticket);
  if (workspace === "aspirant") {
    return ticket.status === "WAITING_ON_ASPIRANT" || unrepliedCheckIn;
  }
  if (workspace === "guide" || workspace === "sme") {
    if (unrepliedCheckIn) return false;
    return ticket.status === "OPEN" || ticket.status === "WAITING_ON_GUIDE_SME" || ticket.status === "IN_PROGRESS";
  }
  return ticket.status === "PENDING_ADMIN" || ticket.status === "ESCALATED";
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return String(iso).slice(0, 10);
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function formatDateSeparator(iso: string | null | undefined): string {
  if (!iso) return "Earlier";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const now = new Date();
  const todayStr = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === todayStr) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Resolves any notification into an actionable workspace-aware deep link.
 */
export function resolveNotificationLink(notif: Partial<NotificationRow>, workspace: UserRole): string {
  if (notif.link && notif.link.startsWith("/")) return notif.link;
  const ntype = String(notif.notification_type || "");

  if (["help_ticket_created", "help_ticket_replied", "aspirant_reply_submitted", "mentor_guidance_issued"].includes(ntype)) {
    if (workspace === "guide") return "/guide/consultations";
    if (workspace === "sme") return "/sme/consultations";
    if (workspace === "admin") return "/admin/governance";
    return "/consultations";
  }
  if (["scheme_released", "SCHEME_REVIEW_DECISION"].includes(ntype)) {
    return "/schemes";
  }
  if (["guide_assigned", "guide_reassigned", "guide_unassigned", "sme_assigned", "sme_reassigned", "sme_unassigned"].includes(ntype)) {
    if (workspace === "guide") return "/guide/aspirants";
    if (workspace === "sme") return "/sme/cases";
    if (workspace === "admin") return "/admin/assignments";
    return "/mentors";
  }
  if (ntype === "CONFIDENTIAL_COMPLAINT" || ntype === "CONFIDENTIAL_COMPLAINT_UPDATE") {
    return workspace === "admin" ? "/admin/complaints" : "/mentors";
  }
  if (ntype === "SCHEME_SUPPORT_REVIEW" || ntype === "admin_directive_needed") {
    return "/admin/governance";
  }
  if (ntype === "admin_directive_issued") {
    return workspace === "sme" ? "/sme/cases" : "/guide/aspirants";
  }
  if (ntype.startsWith("INACTIVITY_")) {
    if (workspace === "admin") return "/admin/inactivity";
    if (workspace === "sme") return "/sme";
    return "/guide";
  }
  if (ntype.startsWith("role_")) {
    return workspace === "admin" ? "/admin/roles" : "/dashboard";
  }
  return workspace === "admin" ? "/admin" : workspace === "guide" ? "/guide" : workspace === "sme" ? "/sme" : "/dashboard";
}
