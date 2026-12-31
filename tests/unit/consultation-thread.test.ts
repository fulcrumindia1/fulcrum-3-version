// =============================================================================
// FULCRUM-INDIA 3.0 — Consultation Threading & Notification Routing Unit Tests
// =============================================================================

import { describe, expect, it } from "vitest";
import {
  buildConsultationMessages,
  getLatestPreview,
  isAwaitingMyResponse,
  resolveNotificationLink,
} from "@shared/domain/consultation-thread";
import type { HelpRequestRow } from "@shared/types/database";

const BASE_TICKET: HelpRequestRow = {
  id: "11111111-2222-3333-4444-555555555555",
  aspirant_id: "asp-1",
  subject: "PMEGP DPR Preparation",
  message: "Need checklist for food processing unit.",
  priority: "HIGH",
  status: "WAITING_ON_ASPIRANT",
  assigned_guide_id: "guide-1",
  assigned_sme_id: null,
  assigned_at: "2026-11-16T08:00:00Z",
  last_handled_at: "2026-11-16T10:00:00Z",
  escalated_at: null,
  escalation_reason: null,
  resolved_by: null,
  guide_response:
    "Please share your machinery quotation.\n\n--- Follow-up (2026-11-16 14:30 UTC) ---\nAlso include FSSAI application draft.",
  sme_response: null,
  admin_response: null,
  aspirant_response: "Uploading machinery quotation today.",
  responded_by: "guide-1",
  category: "BANKING_DPR",
  category_detail: null,
  target_role: "guide",
  requester_id: "asp-1",
  requester_role: "aspirant",
  request_type: "aspirant_consultation",
  admin_directive: null,
  directive_issued_at: null,
  last_mentor_response_at: "2026-11-16T10:00:00Z",
  last_aspirant_response_at: "2026-11-16T12:00:00Z",
  created_at: "2026-11-16T08:00:00Z",
  updated_at: "2026-11-16T14:30:00Z",
  aspirant_name: "Lakshmi Devi",
  guide_name: "Pravin A",
};

describe("Consultation Messenger Thread Engine", () => {
  it("parses threaded replies into chronologically ordered chat bubbles preserving all history", () => {
    const msgs = buildConsultationMessages(BASE_TICKET);
    expect(msgs.length).toBe(4);
    expect(msgs[0].senderRole).toBe("aspirant");
    expect(msgs[0].body).toContain("Need checklist");
    expect(msgs[1].senderRole).toBe("guide");
    expect(msgs[1].body).toContain("machinery quotation");
    expect(msgs[2].senderRole).toBe("aspirant");
    expect(msgs[2].body).toContain("Uploading machinery quotation");
    expect(msgs[3].senderRole).toBe("guide");
    expect(msgs[3].body).toContain("FSSAI application draft");
  });

  it("appends system status event when ticket is RESOLVED", () => {
    const msgs = buildConsultationMessages({ ...BASE_TICKET, status: "RESOLVED" });
    const last = msgs[msgs.length - 1];
    expect(last.isSystem).toBe(true);
    expect(last.body).toMatch(/resolved/i);
  });

  it("extracts latest human preview ignoring system messages", () => {
    const { preview, senderPrefix } = getLatestPreview({ ...BASE_TICKET, status: "RESOLVED" });
    expect(preview).toContain("FSSAI application draft");
    expect(senderPrefix).toBe("Dedicated Guide");
  });

  it("computes awaiting-my-response accurately per workspace", () => {
    expect(isAwaitingMyResponse(BASE_TICKET, "aspirant")).toBe(true);
    expect(isAwaitingMyResponse(BASE_TICKET, "guide")).toBe(false);

    const openTicket: HelpRequestRow = { ...BASE_TICKET, status: "WAITING_ON_GUIDE_SME" };
    expect(isAwaitingMyResponse(openTicket, "aspirant")).toBe(false);
    expect(isAwaitingMyResponse(openTicket, "guide")).toBe(true);
    expect(isAwaitingMyResponse({ ...BASE_TICKET, status: "RESOLVED" }, "aspirant")).toBe(false);
  });

  it("resolves workspace-aware deep links for notifications", () => {
    expect(resolveNotificationLink({ notification_type: "help_ticket_replied" }, "aspirant")).toBe("/consultations");
    expect(resolveNotificationLink({ notification_type: "help_ticket_created" }, "guide")).toBe("/guide/consultations");
    expect(resolveNotificationLink({ notification_type: "help_ticket_created" }, "sme")).toBe("/sme/consultations");
    expect(resolveNotificationLink({ notification_type: "scheme_released" }, "aspirant")).toBe("/schemes");
    expect(resolveNotificationLink({ notification_type: "CONFIDENTIAL_COMPLAINT" }, "admin")).toBe("/admin/complaints");
    expect(resolveNotificationLink({ notification_type: "guide_assigned" }, "aspirant")).toBe("/mentors");
  });
});
