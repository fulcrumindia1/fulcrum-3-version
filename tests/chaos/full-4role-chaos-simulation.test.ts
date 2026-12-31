// =============================================================================
// FULCRUM-INDIA 3.0 — Full 4-Role End-to-End Simulation & Chaos Engineering Suite
// Exercises the ACTUAL Worker domain services across:
//   ACT I   : Aspirant Onboarding, Journey Spine, Isolation & Spoof Defenses
//   ACT II  : Guide NDA Gate, Co-Guide Preservation, Selective Replacement,
//             Unassigned/Revoked Immediate Revocation & SLA Isolation
//   ACT III : Domain SME COI Recusal, Private Notes, Escalations & Directives
//   ACT IV  : Sole-Admin Immunity, Legal Holds, Fault-Injected Rollbacks
//             (Split-Brain Chaos), Archival Handover, Hermes Privacy & Concurrency
// Runs against a faithful in-memory PostgreSQL/Supabase simulator with fault
// injection — ZERO mutations to live production Supabase data!
// =============================================================================

import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VerifiedActor, WorkerEnv } from "@worker/lib/env";
import { app } from "@worker/index";
import {
  buildConsultationMessages,
  isAwaitingMyResponse,
  isUnrepliedMentorCheckIn,
} from "@shared/domain/consultation-thread";
import type { HelpRequestRow } from "@shared/types/database";
import { evaluateAspirantEngagementRoster } from "@worker/services/inactivity.service";
import {
  archiveAccount,
  cancelAccountDeletion,
  getArchiveImpactPreview,
  requestAccountDeletion,
  restoreAccount,
  setLegalHold,
  suspendAccount,
} from "@worker/services/account-lifecycle.service";
import {
  adminRespondToMentorQuery,
  aspirantRespondConsultation,
  createAspirantConsultation,
  createCaseMessage,
  createMentorAdminQuery,
  listCaseMessages,
  listConsultations,
  mentorRespondConsultation,
  updateConsultationLifecycle,
} from "@worker/services/consultations.service";
import {
  declareSmeConflict,
  submitGuideComplaint,
} from "@worker/services/governance.service";
import {
  findMentorCandidatesForAspirant,
  getHermesOverview,
  listAspirantsNeedingAttention,
} from "@worker/services/hermes.service";
import {
  addJourneyEvent,
  assertCanAccessAspirantCase,
  toggleEventRoadmapInclusion,
} from "@worker/services/journey.service";
import {
  assignGuide,
  assignSme,
  getAspirantMentors,
  unassignGuide,
} from "@worker/services/relationships.service";
import { sanitizeSchemeForAspirant } from "@worker/services/schemes.service";
import { getGrafanaTelemetry } from "@worker/services/telemetry.service";
import {
  completeSessionWrapUp,
  createCaseActionItem,
  getCaseWorkflowHub,
  getSanitizedWorkflowSignalsForHermes,
  scheduleMentorshipSession,
  submitSessionPulse,
  updateCaseActionItem,
  updateCaseMentorBrief,
} from "@worker/services/mentorship-workflows.service";

type Row = Record<string, unknown>;

interface FaultRule {
  table: string;
  op: "insert" | "update" | "upsert" | "delete" | "select";
  message: string;
  once?: boolean;
}

class InMemorySupabaseSimulator {
  public tables: Record<string, Row[]> = {
    profiles: [],
    user_roles: [],
    relationships: [],
    assignment_history: [],
    journeys: [],
    journey_events: [],
    journey_event_revisions: [],
    help_requests: [],
    case_discussions: [],
    notifications: [],
    legal_documents: [],
    legal_acceptances: [],
    guide_complaints: [],
    sme_conflict_declarations: [],
    inactivity_logs: [],
    schemes: [],
    scheme_releases: [],
    scheme_support_reviews: [],
    account_lifecycle_log: [],
    activity_log: [],
    external_contact_logs: [],
  };

  public faults: FaultRule[] = [];

  public injectFault(rule: FaultRule) {
    this.faults.push(rule);
  }

  public clearFaults() {
    this.faults = [];
  }

  private consumeFault(table: string, op: FaultRule["op"]): string | null {
    const idx = this.faults.findIndex((f) => f.table === table && f.op === op);
    if (idx === -1) return null;
    const rule = this.faults[idx];
    if (rule.once !== false) this.faults.splice(idx, 1);
    return rule.message;
  }

  public from(table: string) {
    const sim = this;
    const getStore = () => {
      if (!sim.tables[table]) sim.tables[table] = [];
      return sim.tables[table];
    };

    const makeBuilder = (
      mode: "select" | "insert" | "update" | "upsert" | "delete" = "select",
      payload?: Row | Row[],
      options?: { onConflict?: string; count?: string; head?: boolean }
    ) => {
      const filters: Array<(r: Row) => boolean> = [];
      let orderSpec: { col: string; asc: boolean } | null = null;
      let limitN: number | null = null;
      let wantSingle = false;
      let wantMaybeSingle = false;
      let selectAfterWrite = false;
      let isCountHead = Boolean(options?.head);

      const execute = async (): Promise<{ data: unknown; error: { message: string } | null; count?: number }> => {
        const faultMsg = sim.consumeFault(table, mode);
        if (faultMsg) {
          return { data: null, error: { message: faultMsg } };
        }

        const store = getStore();
        const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

        if (mode === "insert") {
          const items = (Array.isArray(payload) ? payload : [payload!]).map((item) => ({
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            ...clone(item),
          }));
          store.push(...items);
          if (wantSingle || wantMaybeSingle) return { data: clone(items[0]), error: null };
          return { data: selectAfterWrite ? clone(items) : null, error: null };
        }

        if (mode === "upsert") {
          const items = Array.isArray(payload) ? payload : [payload!];
          const conflictCols = (options?.onConflict || "id").split(",").map((c) => c.trim());
          const out: Row[] = [];
          for (const item of items) {
            const existingIdx = store.findIndex((r) => conflictCols.every((c) => r[c] === item[c]));
            if (existingIdx >= 0) {
              store[existingIdx] = { ...store[existingIdx], ...clone(item) };
              out.push(clone(store[existingIdx]));
            } else {
              const inserted = {
                id: item.id || crypto.randomUUID(),
                created_at: item.created_at || new Date().toISOString(),
                ...clone(item),
              };
              store.push(inserted);
              out.push(clone(inserted));
            }
          }
          if (wantSingle || wantMaybeSingle) return { data: out[0] ?? null, error: null };
          return { data: out, error: null };
        }

        if (mode === "update") {
          const updated: Row[] = [];
          for (let i = 0; i < store.length; i++) {
            if (filters.every((fn) => fn(store[i]))) {
              store[i] = { ...store[i], ...clone(payload as Row) };
              updated.push(clone(store[i]));
            }
          }
          if (wantSingle) {
            if (updated.length === 0) return { data: null, error: { message: "No row updated" } };
            return { data: updated[0], error: null };
          }
          if (wantMaybeSingle) return { data: updated[0] ?? null, error: null };
          return { data: updated, error: null };
        }

        if (mode === "delete") {
          for (let i = store.length - 1; i >= 0; i--) {
            if (filters.every((fn) => fn(store[i]))) store.splice(i, 1);
          }
          return { data: null, error: null };
        }

        // SELECT
        let rows = store.filter((r) => filters.every((fn) => fn(r))).map((r) => clone(r));
        if (orderSpec) {
          const { col, asc } = orderSpec;
          rows.sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return asc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        const total = rows.length;
        if (limitN !== null) rows = rows.slice(0, limitN);
        if (isCountHead) return { data: null, error: null, count: total };
        if (wantSingle) {
          if (rows.length === 0) return { data: null, error: { message: "Not found" } };
          return { data: rows[0], error: null };
        }
        if (wantMaybeSingle) return { data: rows[0] ?? null, error: null };
        return { data: rows, error: null, count: total };
      };

      const builder: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (mode !== "select") {
            selectAfterWrite = true;
          } else if (opts?.head) {
            isCountHead = true;
          }
          return builder;
        },
        insert(p: Row | Row[]) {
          return makeBuilder("insert", p);
        },
        update(p: Row) {
          return makeBuilder("update", p);
        },
        upsert(p: Row | Row[], opts?: { onConflict?: string }) {
          return makeBuilder("upsert", p, opts);
        },
        delete() {
          return makeBuilder("delete");
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        neq(col: string, val: unknown) {
          filters.push((r) => r[col] !== val);
          return builder;
        },
        ilike(col: string, val: string) {
          filters.push((r) => String(r[col] ?? "").toLowerCase() === val.toLowerCase());
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        is(col: string, val: unknown) {
          filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
          return builder;
        },
        or(expr: string) {
          // Simple support for col.eq.val comma clauses
          const clauses = expr.split(",");
          filters.push((r) =>
            clauses.some((cl) => {
              const parts = cl.split(".");
              if (parts[1] === "eq") return String(r[parts[0]]) === parts[2];
              return false;
            })
          );
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderSpec = { col, asc: opts?.ascending !== false };
          return builder;
        },
        limit(n: number) {
          limitN = n;
          return builder;
        },
        single() {
          wantSingle = true;
          return execute();
        },
        maybeSingle() {
          wantMaybeSingle = true;
          return execute();
        },
        then(resolve: (val: unknown) => void, reject: (err: unknown) => void) {
          return execute().then(resolve, reject);
        },
      };
      return builder;
    };

    return makeBuilder("select");
  }
}

const IDS = {
  admin: "616304b5-aef5-4cd0-88be-2fda7ddf7f88",
  aspA: "11111111-1111-4111-8111-111111111111",
  aspB: "22222222-2222-4222-8222-222222222222",
  guideA: "33333333-3333-4333-8333-333333333333",
  guideB: "44444444-4444-4444-8444-444444444444",
  guideC: "55555555-5555-4555-8555-555555555555",
  guidePendingNda: "66666666-6666-4666-8666-666666666666",
  smeConflict: "77777777-7777-4777-8777-777777777777",
  smeClear: "88888888-8888-4888-8888-888888888888",
};

function makeActor(
  id: string,
  email: string,
  fullName: string,
  baseRole: "aspirant" | "guide" | "sme" | "admin",
  opts: Partial<VerifiedActor> = {}
): VerifiedActor {
  const isSoleAdmin = baseRole === "admin";
  return {
    id,
    email,
    accessToken: "sim-token",
    baseRole,
    isSoleAdmin,
    activeRoles: opts.activeRoles ?? [baseRole],
    pendingNdaRoles: opts.pendingNdaRoles ?? [],
    accountStatus: "ACTIVE",
    termsAccepted: true,
    ndaAcceptedGuide: opts.ndaAcceptedGuide ?? (baseRole === "guide" || isSoleAdmin),
    ndaAcceptedSme: opts.ndaAcceptedSme ?? (baseRole === "sme" || isSoleAdmin),
    sessionContext: {
      user: {
        id,
        email,
        full_name: fullName,
        role: baseRole,
        phone: "+919876543210",
        district: "Kanyakumari",
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        legal_hold: false,
        profile_data: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      is_sole_admin: isSoleAdmin,
      active_roles: opts.activeRoles ?? [baseRole],
      pending_nda_roles: opts.pendingNdaRoles ?? [],
      account_status: "ACTIVE",
      terms_accepted: true,
      nda_accepted_guide: opts.ndaAcceptedGuide ?? (baseRole === "guide" || isSoleAdmin),
      nda_accepted_sme: opts.ndaAcceptedSme ?? (baseRole === "sme" || isSoleAdmin),
      requires_password_reset: false,
    },
  };
}

function seedEcosystem() {
  const sim = new InMemorySupabaseSimulator();
  const now = new Date().toISOString();

  sim.tables.profiles.push(
    {
      id: IDS.admin,
      email: "fulcrumindia1@gmail.com",
      full_name: "Fulcrum Directorate",
      role: "admin",
      phone: "+919000000001",
      district: "Chennai",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      profile_data: {},
      created_at: now,
    },
    {
      id: IDS.aspA,
      email: "secret.founder.a@example.com",
      full_name: "Ananya Krishnan",
      role: "aspirant",
      phone: "+919888877777",
      district: "Kanyakumari",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      profile_data: {
        business: {
          business_name: "Kanyakumari Millet Foods",
          sector: "Food Processing & Agribusiness",
          stage: "MVP / Prototype",
          description: "Organic millet snacks unit in Kanyakumari.",
        },
        demographics: { is_udyam_registered: true, district: "Kanyakumari", state: "Tamil Nadu" },
        assistance_need: { assistance_goal: "Capital Subsidy", quantum_range: "10L_50L" },
      },
      created_at: now,
    },
    {
      id: IDS.aspB,
      email: "secret.founder.b@example.com",
      full_name: "Karthik Subramanian",
      role: "aspirant",
      phone: "+919777766666",
      district: "Coimbatore",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      profile_data: {
        business: { business_name: "Coimbatore Precision Works", sector: "Manufacturing", stage: "Ideation / R&D" },
      },
      created_at: now,
    },
    {
      id: IDS.guideA,
      email: "guide.a@example.com",
      full_name: "Guide Alpha",
      role: "guide",
      district: "Kanyakumari",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "Food Processing & Agribusiness DPR" },
      created_at: now,
    },
    {
      id: IDS.guideB,
      email: "guide.b@example.com",
      full_name: "Guide Beta (Co-Guide)",
      role: "guide",
      district: "Chennai",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "Export Marketing & Packaging" },
      created_at: now,
    },
    {
      id: IDS.guideC,
      email: "guide.c@example.com",
      full_name: "Guide Gamma",
      role: "guide",
      district: "Kanyakumari",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "MSME Subsidy & Bank Appraisal" },
      created_at: now,
    },
    {
      id: IDS.guidePendingNda,
      email: "guide.pending@example.com",
      full_name: "Guide Pending NDA",
      role: "guide",
      district: "Kanyakumari",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "Food Processing" },
      created_at: now,
    },
    {
      id: IDS.smeConflict,
      email: "sme.conflict@example.com",
      full_name: "SME Conflicted",
      role: "sme",
      district: "Kanyakumari",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "Food Processing Compliance" },
      created_at: now,
    },
    {
      id: IDS.smeClear,
      email: "sme.clear@example.com",
      full_name: "CA Meenakshi Sundaram",
      role: "sme",
      district: "Chennai",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: { expertise: "FSSAI, Udyam & Subsidy Documentation", industry: "Food Processing" },
      created_at: now,
    }
  );

  sim.tables.user_roles.push(
    { user_id: IDS.aspA, role: "aspirant", status: "active" },
    { user_id: IDS.aspB, role: "aspirant", status: "active" },
    { user_id: IDS.guideA, role: "guide", status: "active" },
    { user_id: IDS.guideB, role: "guide", status: "active" },
    { user_id: IDS.guideC, role: "guide", status: "active" },
    { user_id: IDS.guidePendingNda, role: "guide", status: "pending_nda" },
    { user_id: IDS.smeConflict, role: "sme", status: "active" },
    { user_id: IDS.smeClear, role: "sme", status: "active" }
  );

  // Active NDA legal documents + acceptances for NDA-signed mentors (exact schema: doc_type & doc_version)
  sim.tables.legal_documents.push(
    { id: "doc-nda-guide", doc_type: "nda_guide", version: "1.0.0", is_active: true },
    { id: "doc-nda-sme", doc_type: "nda_sme", version: "1.0.0", is_active: true },
    { id: "doc-nda-dual", doc_type: "nda_dual", version: "1.0.0", is_active: true }
  );
  for (const [uid, docType] of [
    [IDS.guideA, "nda_guide"],
    [IDS.guideB, "nda_guide"],
    [IDS.guideC, "nda_guide"],
    [IDS.smeConflict, "nda_sme"],
    [IDS.smeClear, "nda_sme"],
  ] as const) {
    sim.tables.legal_acceptances.push({
      id: crypto.randomUUID(),
      user_id: uid,
      doc_type: docType,
      doc_version: "1.0.0",
      accepted_at: now,
    });
  }

  sim.tables.schemes.push({
    id: "SCH-PMFME-1",
    name: "PMFME Micro Food Processing Scheme",
    agency: "MoFPI",
    category_type: "Central Govt",
    state_scope: "All India",
    is_active: true,
    red_flags: ["Second-hand machinery strictly disqualified"],
    hidden_agenda: ["Strong bank appraisal accelerates sanction"],
  });

  const client = sim as unknown as SupabaseClient;
  const actors = {
    admin: makeActor(IDS.admin, "fulcrumindia1@gmail.com", "Fulcrum Directorate", "admin"),
    aspA: makeActor(IDS.aspA, "secret.founder.a@example.com", "Ananya Krishnan", "aspirant"),
    aspB: makeActor(IDS.aspB, "secret.founder.b@example.com", "Karthik Subramanian", "aspirant"),
    guideA: makeActor(IDS.guideA, "guide.a@example.com", "Guide Alpha", "guide"),
    guideB: makeActor(IDS.guideB, "guide.b@example.com", "Guide Beta", "guide"),
    guideC: makeActor(IDS.guideC, "guide.c@example.com", "Guide Gamma", "guide"),
    guidePendingNda: makeActor(IDS.guidePendingNda, "guide.pending@example.com", "Guide Pending NDA", "guide", {
      activeRoles: [],
      pendingNdaRoles: ["guide"],
      ndaAcceptedGuide: false,
    }),
    smeConflict: makeActor(IDS.smeConflict, "sme.conflict@example.com", "SME Conflicted", "sme"),
    smeClear: makeActor(IDS.smeClear, "sme.clear@example.com", "CA Meenakshi Sundaram", "sme"),
  };

  return { sim, client, actors };
}

describe("FULL 4-ROLE END-TO-END SIMULATION & CHAOS ENGINEERING AUDIT", () => {
  it("ACT I — Aspirant isolation, anti-spoofing, private notes lock, and confidential complaints", async () => {
    const { sim, client, actors } = seedEcosystem();

    // 1. Aspirant A creates personal milestone & controls roadmap inclusion
    const ev = await addJourneyEvent(client, actors.aspA, {
      aspirantId: IDS.aspA,
      actorRole: "aspirant",
      eventType: "manual_milestone",
      title: "Completed FSSAI Trial Batch",
      description: "First 50kg millet batch passed shelf-life testing.",
    });
    expect(ev.actor_role).toBe("aspirant");

    await expect(toggleEventRoadmapInclusion(client, actors.aspA, ev.id, false)).resolves.toEqual({ ok: true });
    // Admin cannot hijack entrepreneur's personal roadmap toggle
    await expect(toggleEventRoadmapInclusion(client, actors.admin, ev.id, true)).rejects.toMatchObject({
      status: 403,
      code: "ROADMAP_OWNER_ONLY",
    });

    // 2. Aspirant B cannot access Aspirant A's case or add milestones
    await expect(assertCanAccessAspirantCase(client, actors.aspB, IDS.aspA)).rejects.toMatchObject({ status: 403 });
    await expect(
      addJourneyEvent(client, actors.aspB, {
        aspirantId: IDS.aspA,
        actorRole: "aspirant",
        eventType: "manual_milestone",
        title: "Cross-Tenant Injection",
        description: "Should never succeed",
      })
    ).rejects.toMatchObject({ status: 403 });

    // 3. Aspirant A cannot spoof Guide/Admin attribution in Case Discussions (Audit Fix #6)
    await expect(
      createCaseMessage(client, actors.aspA, {
        aspirantId: IDS.aspA,
        authorRole: "guide",
        title: "Spoofed Guide Approval",
        message: "Pretending to be a Guide",
        isPrivateMentorNote: false,
      })
    ).rejects.toMatchObject({ status: 403, code: "ROLE_SPOOF_DENIED" });

    // 4. Aspirant A cannot author private mentor advisory notes
    await expect(
      createCaseMessage(client, actors.aspA, {
        aspirantId: IDS.aspA,
        authorRole: "aspirant",
        title: "Private Attempt",
        message: "Trying private note flag",
        isPrivateMentorNote: true,
      })
    ).rejects.toMatchObject({ status: 403, code: "PRIVATE_NOTE_DENIED" });

    // 5. Aspirant A cannot spoof a Mentor-to-Admin Governance Directive (Audit Fix #2)
    await expect(
      createMentorAdminQuery(client, actors.aspA, {
        aspirantId: IDS.aspA,
        mentorRole: "guide",
        subject: "Spoofed Directive",
        message: "Pretending to escalate as Guide",
        priority: "HIGH",
      })
    ).rejects.toMatchObject({ status: 403, code: "DIRECTIVE_ROLE_DENIED" });

    // 6. Confidential Guide Complaint notifies ONLY Sole Admin — NEVER the Guide!
    await submitGuideComplaint(client, {
      aspirantId: IDS.aspA,
      guideId: IDS.guideA,
      reason: "UNRESPONSIVE",
      details: "TOP_SECRET_COMPLAINT_NARRATIVE_XYZ123",
    });
    const guideNotifs = sim.tables.notifications.filter((n) => n.user_id === IDS.guideA);
    const adminNotifs = sim.tables.notifications.filter((n) => n.user_id === IDS.admin);
    expect(guideNotifs.length).toBe(0);
    expect(adminNotifs.length).toBe(1);
  });

  it("ACT II — Guide NDA gate, Co-Guide preservation, selective replace, immediate revocation & SLA integrity", async () => {
    const { sim, client, actors } = seedEcosystem();

    // 1. Pending-NDA Guide cannot be assigned and cannot list Guide consultations (Audit Fix #1)
    await expect(
      assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guidePendingNda, adminId: IDS.admin })
    ).rejects.toMatchObject({ status: 400, code: "MENTOR_NOT_ASSIGNABLE" });
    await expect(listConsultations(client, actors.guidePendingNda, { workspace: "guide" })).rejects.toMatchObject({
      status: 403,
    });

    // 2. Assign Primary Guide A + Add Co-Guide B
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideA, adminId: IDS.admin, mode: "replace" });
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideB, adminId: IDS.admin, mode: "add" });

    const beforeReplace = await getAspirantMentors(client, IDS.aspA);
    expect(beforeReplace.guides.map((g) => g.id)).toEqual([IDS.guideA, IDS.guideB]);

    // 3. Aspirant opens consultation with Guide A
    const ticket = await createAspirantConsultation(client, actors.aspA, {
      subject: "PMFME DPR Review",
      message: "Please check machinery quotation.",
      priority: "HIGH",
      category: "SCHEME_APPLICATION",
      targetRole: "guide",
      assignedGuideId: IDS.guideA,
    });
    expect(ticket.assigned_guide_id).toBe(IDS.guideA);

    // 4. Selective replacement: Replace Guide A -> Guide C while PRESERVING Co-Guide B!
    await assignGuide(client, {
      aspirantId: IDS.aspA,
      guideId: IDS.guideC,
      adminId: IDS.admin,
      mode: "replace",
      replaceTargetId: IDS.guideA,
      notes: "Selective handover",
    });

    const afterReplace = await getAspirantMentors(client, IDS.aspA);
    expect(afterReplace.guides.map((g) => g.id)).toEqual([IDS.guideC, IDS.guideB]);

    // Open ticket was atomically handed over to Guide C
    const handedTicket = sim.tables.help_requests.find((t) => t.id === ticket.id);
    expect(handedTicket?.assigned_guide_id).toBe(IDS.guideC);

    // 5. Unassigned Guide A IMMEDIATELY loses access to Aspirant A's consultations & case (Audit Fix #1)
    const guideATickets = await listConsultations(client, actors.guideA, { workspace: "guide" });
    expect(guideATickets.length).toBe(0);
    await expect(
      mentorRespondConsultation(client, actors.guideA, ticket.id, {
        mentorRole: "guide",
        newStatus: "WAITING_ON_ASPIRANT",
        response: "Unauthorized stale reply",
      })
    ).rejects.toMatchObject({ status: 403 });

    // 6. Guide C replies (sets last_mentor_response_at), then Aspirant A replies -> MUST NOT reset mentor clock!
    const afterGuideReply = await mentorRespondConsultation(client, actors.guideC, ticket.id, {
      mentorRole: "guide",
      newStatus: "WAITING_ON_ASPIRANT",
      response: "Quotation looks compliant; attach Udyam certificate.",
    });
    const mentorReplyTs = afterGuideReply.last_mentor_response_at;
    expect(mentorReplyTs).toBeTruthy();

    const afterAspReply = await aspirantRespondConsultation(client, actors.aspA, ticket.id, "Attached Udyam certificate.");
    expect(afterAspReply.last_mentor_response_at).toBe(mentorReplyTs);
    expect(afterAspReply.last_interaction_actor_role).toBe("aspirant");
    expect(afterAspReply.status).toBe("WAITING_ON_GUIDE_SME");

    // 7. Scheme sanitization strips all Guide-only intelligence before Aspirant visibility
    const sanitized = sanitizeSchemeForAspirant({
      id: "SCH-PMFME-1",
      name: "PMFME",
      guide_note: "SECRET_GUIDE_NOTE",
      red_flags: ["Second-hand machinery disqualified"],
      hidden_agenda: ["DIC preference"],
      application_prompt: "INTERNAL_PROMPT",
    });
    expect("guide_note" in sanitized).toBe(false);
    expect("red_flags" in sanitized).toBe(false);
    expect("hidden_agenda" in sanitized).toBe(false);
    expect("application_prompt" in sanitized).toBe(false);
  });

  it("ACT III — SME COI hard block, private advisory note isolation & confidential admin directives", async () => {
    const { sim, client, actors } = seedEcosystem();
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideC, adminId: IDS.admin });

    // 1. SME declares Conflict of Interest -> Admin assignment MUST be blocked!
    await declareSmeConflict(client, IDS.smeConflict, {
      aspirantId: IDS.aspA,
      hasConflict: true,
      conflictDetails: "Family shareholding in competing millet mill.",
    });
    await expect(
      assignSme(client, { aspirantId: IDS.aspA, smeId: IDS.smeConflict, adminId: IDS.admin })
    ).rejects.toMatchObject({ status: 400, code: "MENTOR_NOT_ASSIGNABLE" });

    // 2. COI-clear SME is assigned and posts a PRIVATE mentor advisory note
    await assignSme(client, { aspirantId: IDS.aspA, smeId: IDS.smeClear, adminId: IDS.admin });
    await createCaseMessage(client, actors.smeClear, {
      aspirantId: IDS.aspA,
      authorRole: "sme",
      title: "Private Compliance Risk",
      message: "PRIVATE_MENTOR_ADVISORY_SECRET_999",
      isPrivateMentorNote: true,
    });
    await createCaseMessage(client, actors.smeClear, {
      aspirantId: IDS.aspA,
      authorRole: "sme",
      title: "Public FSSAI Checklist",
      message: "Please prepare Form B and water test certificate.",
      isPrivateMentorNote: false,
    });

    // Aspirant A sees ONLY public message — ZERO private notes!
    const aspMsgs = await listCaseMessages(client, actors.aspA, IDS.aspA, "aspirant");
    expect(aspMsgs.length).toBe(1);
    expect(JSON.stringify(aspMsgs)).not.toContain("PRIVATE_MENTOR_ADVISORY_SECRET_999");

    // Assigned Guide C & SME see BOTH messages!
    const guideMsgs = await listCaseMessages(client, actors.guideC, IDS.aspA, "guide");
    expect(guideMsgs.length).toBe(2);

    // 3. SME escalates via Mentor-to-Admin Directive -> Admin responds -> Aspirant NEVER notified!
    const beforeAspNotifCount = sim.tables.notifications.filter((n) => n.user_id === IDS.aspA).length;
    const query = await createMentorAdminQuery(client, actors.smeClear, {
      aspirantId: IDS.aspA,
      mentorRole: "sme",
      subject: "Need Special DIC Escalation",
      message: "INTERNAL_DIRECTIVE_SECRET_777",
      priority: "HIGH",
    });
    await adminRespondToMentorQuery(client, IDS.admin, query.id, {
      directive: "Directorate coordinated with Kanyakumari DIC.",
      newStatus: "DIRECTIVE_ISSUED",
    });
    const afterAspNotifCount = sim.tables.notifications.filter((n) => n.user_id === IDS.aspA).length;
    expect(afterAspNotifCount).toBe(beforeAspNotifCount);
  });

  it("ACT IV — CHAOS ENGINEERING: Sole-Admin immunity, Legal Holds, Fault-Injected Rollbacks, Privacy & Concurrency", async () => {
    const { sim, client, actors } = seedEcosystem();
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideC, adminId: IDS.admin });
    await assignSme(client, { aspirantId: IDS.aspA, smeId: IDS.smeClear, adminId: IDS.admin });
    await declareSmeConflict(client, IDS.smeConflict, {
      aspirantId: IDS.aspA,
      hasConflict: true,
      conflictDetails: "Competitor conflict",
    });
    await submitGuideComplaint(client, {
      aspirantId: IDS.aspA,
      guideId: IDS.guideC,
      reason: "OTHER",
      details: "CONFIDENTIAL_COMPLAINT_SHOULD_NEVER_LEAK_TO_HERMES",
    });
    await createCaseMessage(client, actors.smeClear, {
      aspirantId: IDS.aspA,
      authorRole: "sme",
      title: "Internal Only",
      message: "PRIVATE_NOTE_SHOULD_NEVER_LEAK_TO_HERMES",
      isPrivateMentorNote: true,
    });

    // 1. Sole Platform Administrator Immunity Chaos
    await expect(suspendAccount(client, IDS.admin, IDS.admin, "Chaos test")).rejects.toMatchObject({
      status: 403,
      code: "SOLE_ADMIN_IMMUNE",
    });
    await expect(archiveAccount(client, IDS.admin, IDS.admin, "Chaos test")).rejects.toMatchObject({
      status: 403,
      code: "SOLE_ADMIN_IMMUNE",
    });
    await expect(requestAccountDeletion(client, actors.admin, IDS.admin, { reason: "Chaos test" })).rejects.toMatchObject({
      status: 403,
      code: "SOLE_ADMIN_IMMUNE",
    });

    // 2. Legal Hold blocks deletion; Release permits deletion; Cancel restores ACTIVE
    await setLegalHold(client, IDS.admin, IDS.aspA, true, "Active institutional audit");
    await expect(
      requestAccountDeletion(client, actors.aspA, IDS.aspA, { reason: "Leaving", graceDays: 30 })
    ).rejects.toMatchObject({ status: 409, code: "LEGAL_HOLD_ACTIVE" });

    await setLegalHold(client, IDS.admin, IDS.aspA, false, "Audit concluded");
    const delRes = await requestAccountDeletion(client, actors.aspA, IDS.aspA, { reason: "Leaving", graceDays: 30 });
    expect(delRes.scheduled_for).toBeTruthy();
    await cancelAccountDeletion(client, actors.aspA, IDS.aspA, "Changed mind");
    expect(sim.tables.profiles.find((p) => p.id === IDS.aspA)?.account_status).toBe("ACTIVE");

    // 3. CHAOS FAULT INJECTION #1: Crash immutable audit log during suspendAccount -> MUST ROLL BACK profile!
    sim.injectFault({ table: "account_lifecycle_log", op: "insert", message: "Simulated DB disk full" });
    await expect(suspendAccount(client, IDS.admin, IDS.guideC, "Testing rollback")).rejects.toMatchObject({
      status: 500,
      code: "AUDIT_LOG_FAILED",
    });
    const guideCAfterFailedSuspend = sim.tables.profiles.find((p) => p.id === IDS.guideC);
    expect(guideCAfterFailedSuspend?.account_status).toBe("ACTIVE");
    expect(guideCAfterFailedSuspend?.is_active).toBe(true);

    // 4. CHAOS FAULT INJECTION #2: Crash audit log during archiveAccount AFTER handover -> MUST ROLL BACK relationships AND profile!
    sim.injectFault({ table: "account_lifecycle_log", op: "insert", message: "Simulated network partition" });
    await expect(archiveAccount(client, IDS.admin, IDS.guideC, "Testing archival rollback")).rejects.toMatchObject({
      status: 500,
      code: "AUDIT_LOG_FAILED",
    });
    const relAfterAbortedArchive = sim.tables.relationships.find((r) => r.aspirant_id === IDS.aspA);
    expect(relAfterAbortedArchive?.guide_id).toBe(IDS.guideC);
    expect(sim.tables.profiles.find((p) => p.id === IDS.guideC)?.account_status).toBe("ACTIVE");

    // 5. Clean Archive Impact Preview -> Archive -> Restore (UUID preserved, old caseload NOT auto-restored!)
    const impact = await getArchiveImpactPreview(client, IDS.guideC);
    expect(impact.assigned_guide_cases_count).toBe(1);
    expect(impact.orphaned_guide_cases_count).toBe(1);

    await archiveAccount(client, IDS.admin, IDS.guideC, "Voluntary exit");
    expect(sim.tables.profiles.find((p) => p.id === IDS.guideC)?.account_status).toBe("ARCHIVED");
    expect((await getAspirantMentors(client, IDS.aspA)).guides.length).toBe(0);

    await restoreAccount(client, IDS.admin, IDS.guideC, "Rejoined institution");
    expect(sim.tables.profiles.find((p) => p.id === IDS.guideC)?.account_status).toBe("ACTIVE");
    // Restoration MUST NOT automatically re-attach old caseload!
    expect((await getAspirantMentors(client, IDS.aspA)).guides.length).toBe(0);

    // 6. Hermes AI & Grafana Telemetry Privacy, COI Exclusion & Accuracy Audit (verifies Bug #8 fix!)
    const env: WorkerEnv = {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_pub",
      SUPABASE_SECRET_KEY: "sb_sec",
      SOLE_ADMIN_EMAIL: "fulcrumindia1@gmail.com",
      SOLE_ADMIN_UUID: IDS.admin,
      APP_BASE_URL: "https://fulcrum.example.com",
      HERMES_READ_KEY: "test-hermes-key-32-chars-minimum",
    };

    const [telemetry, hermesOverview, attention, smeMatch, guideMatch] = await Promise.all([
      getGrafanaTelemetry(client, env, "30d"),
      getHermesOverview(client),
      listAspirantsNeedingAttention(client),
      findMentorCandidatesForAspirant(client, IDS.aspA, "sme"),
      findMentorCandidatesForAspirant(client, IDS.aspA, "guide"),
    ]);

    // Verify Bug #8 fix: open_coi_reviews accurately counts status='DECLARED'
    expect(telemetry.it_telemetry.governance_health.open_coi_reviews).toBe(1);
    // Verify COI-conflicted SME is strictly excluded from Hermes recommendations
    expect(smeMatch?.candidates.some((c) => c.mentor_id === IDS.smeConflict)).toBe(false);
    // Verify Pending-NDA Guide is strictly excluded from Hermes recommendations
    expect(guideMatch?.candidates.some((c) => c.mentor_id === IDS.guidePendingNda)).toBe(false);

    // Verify ZERO PII, confidential complaints, or private mentor notes leak into Hermes or Telemetry!
    const serialized = JSON.stringify({ telemetry, hermesOverview, attention, smeMatch, guideMatch });
    expect(serialized).not.toContain("secret.founder.a@example.com");
    expect(serialized).not.toContain("+919888877777");
    expect(serialized).not.toContain("CONFIDENTIAL_COMPLAINT_SHOULD_NEVER_LEAK_TO_HERMES");
    expect(serialized).not.toContain("PRIVATE_NOTE_SHOULD_NEVER_LEAK_TO_HERMES");

    // 7. CONCURRENCY CHAOS: 50 simultaneous mixed Worker HTTP requests (unauth, malformed MCP, valid MCP, health)
    const chaosRequests = Array.from({ length: 50 }, (_, idx) => {
      if (idx % 5 === 0) {
        return app.request("/api/v1/health", { method: "GET" }, env);
      }
      if (idx % 5 === 1) {
        return app.request("/api/v1/mcp/hermes", {
          method: "POST",
          headers: { Authorization: `Bearer ${env.HERMES_READ_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: idx, method: "tools/list" }),
        }, env);
      }
      if (idx % 5 === 2) {
        return app.request("/api/v1/mcp/hermes", {
          method: "POST",
          headers: { Authorization: "Bearer forged-token", "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: idx, method: "tools/call", params: { name: "drop_tables" } }),
        }, env);
      }
      if (idx % 5 === 3) {
        return app.request("/api/v1/hermes/telemetry?range=30d", { method: "GET" }, env);
      }
      return app.request("/api/v1/mcp/hermes", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.HERMES_READ_KEY}`, "Content-Type": "application/json" },
        body: "{broken-json",
      }, env);
    });

    const responses = await Promise.all(chaosRequests);
    for (let i = 0; i < responses.length; i++) {
      const expected = i % 5 === 0 ? 200 : i % 5 === 1 ? 200 : i % 5 === 2 ? 401 : i % 5 === 3 ? 401 : 400;
      expect(responses[i].status).toBe(expected);
    }

    // Also confirm redundant unassignGuide rejects cleanly instead of corrupting relationship state
    await expect(
      unassignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideA, adminId: IDS.admin, reason: "Idempotency check" })
    ).rejects.toThrow(/not currently assigned/i);
  });

  it("ACT V — Bespoke Case Hub Workflows: Action Plan -> Journey, Mentor-Only Brief Privacy, Sessions & Feeling-Stuck Pulse", async () => {
    const { sim, client, actors } = seedEcosystem();
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideC, adminId: IDS.admin });
    await assignSme(client, { aspirantId: IDS.aspA, smeId: IDS.smeClear, adminId: IDS.admin });

    // 1. Guide creates bespoke action item -> Aspirant CANNOT self-verify -> Guide verifies & graduates to Journey Spine!
    const act = await createCaseActionItem(client, actors.guideC, IDS.aspA, {
      title: "Collect 2 Coimbatore Machinery Quotations",
      owner_role: "aspirant",
      priority: "HIGH",
      due_date: "2025-01-01", // Intentionally overdue to verify Hermes signal!
    });
    await expect(
      updateCaseActionItem(client, actors.aspA, IDS.aspA, act.id, { status: "VERIFIED" })
    ).rejects.toMatchObject({ status: 403, code: "VERIFY_MENTOR_ONLY" });

    await updateCaseActionItem(client, actors.aspA, IDS.aspA, act.id, { status: "SUBMITTED" });
    const verified = await updateCaseActionItem(client, actors.guideC, IDS.aspA, act.id, {
      status: "VERIFIED",
      graduate_to_journey: true,
    });
    expect(verified.graduated_to_journey).toBe(true);
    expect(sim.tables.journey_events.some((e) => e.event_type === "action_completed")).toBe(true);

    // 2. Mentor-Only Case Brief & SME Referral Brief: strictly HIDDEN from Aspirant & blocked from Aspirant edits!
    await updateCaseMentorBrief(client, actors.guideC, IDS.aspA, {
      core_goal: "PMFME subsidy sanction",
      handover_notes: "SECRET_HANDOVER_NOTE_FOR_MENTORS_ONLY",
      sme_referral_domain: "FSSAI & DPR Compliance",
      sme_referral_question: "Verify Form B licensing before bank visit",
      sme_referral_status: "REQUESTED",
    });

    const aspHub = await getCaseWorkflowHub(client, actors.aspA, IDS.aspA);
    expect(aspHub.mentor_brief).toBeNull();
    expect(JSON.stringify(aspHub)).not.toContain("SECRET_HANDOVER_NOTE_FOR_MENTORS_ONLY");

    await expect(
      updateCaseMentorBrief(client, actors.aspA, IDS.aspA, { handover_notes: "Tamper attempt" })
    ).rejects.toMatchObject({ status: 403, code: "MENTOR_BRIEF_FORBIDDEN" });

    // Unassigned Guide A is blocked 403 from reading Case Hub
    await expect(getCaseWorkflowHub(client, actors.guideA, IDS.aspA)).rejects.toMatchObject({ status: 403 });

    // Assigned SME sees Mentor Brief and completes SME Mandate -> auto-logs Journey event!
    const smeHub = await getCaseWorkflowHub(client, actors.smeClear, IDS.aspA);
    expect(smeHub.mentor_brief?.handover_notes).toBe("SECRET_HANDOVER_NOTE_FOR_MENTORS_ONLY");

    // 3. 1-on-1 Session Scheduler -> Wrap-Up -> Auto-logs to Journey Spine -> Quiet FEELING_STUCK pulse alerts ONLY Sole Admin!
    const sess = await scheduleMentorshipSession(client, actors.guideC, IDS.aspA, {
      title: "PMFME Bankability Call",
      scheduled_for: new Date(Date.now() + 86400000).toISOString(),
      duration_minutes: 45,
      mode: "GOOGLE_MEET",
    });
    await completeSessionWrapUp(client, actors.guideC, IDS.aspA, sess.id, {
      discussed: "Reviewed quotations and Udyam NIC code",
      decisions: "Target SBI MSME Specialized branch",
      next_steps: "Upload revised DPR v2 to Private Vault",
    });
    expect(sim.tables.journey_events.some((e) => e.event_type === "mentorship_session_completed")).toBe(true);

    await submitSessionPulse(client, actors.aspA, IDS.aspA, sess.id, {
      pulse: "FEELING_STUCK",
      note: "Still confused about bank margin money",
    });
    // Mentor view strips FEELING_STUCK for psychological safety; Admin + Hermes see early-warning signal!
    const guideViewAfterPulse = await getCaseWorkflowHub(client, actors.guideC, IDS.aspA);
    expect(guideViewAfterPulse.sessions[0].aspirant_pulse).toBeNull();

    const hermesSignals = await getSanitizedWorkflowSignalsForHermes(client);
    expect(hermesSignals.summary.feeling_stuck_early_warnings).toBe(1);
    expect(hermesSignals.summary.pending_sme_referral_requests).toBe(1);
    expect(JSON.stringify(hermesSignals)).not.toContain("SECRET_HANDOVER_NOTE_FOR_MENTORS_ONLY");
  });

  it("ACT VI — Streamlit Parity: Legacy Consultation Thread Attribution & Turn Detection", async () => {
    // 1. Legacy Streamlit proactive check-in saved with status='OPEN' & request_type='mentor_initiated'
    const mentorCheckIn = {
      id: "9fb46973-0000-4000-8000-000000000001",
      aspirant_id: IDS.aspA,
      subject: "learn business 101",
      message: "learn",
      priority: "MEDIUM",
      status: "OPEN",
      target_role: "guide",
      request_type: "mentor_initiated",
      requester_id: IDS.guideA,
      requester_role: "guide",
      guide_name: "Pravin A",
      aspirant_name: "mathew60666",
      created_at: "2026-12-30T15:37:00.000Z",
      updated_at: "2026-12-30T15:37:00.000Z",
    } as HelpRequestRow;

    expect(isUnrepliedMentorCheckIn(mentorCheckIn)).toBe(true);
    expect(isAwaitingMyResponse(mentorCheckIn, "aspirant")).toBe(true);
    expect(isAwaitingMyResponse(mentorCheckIn, "guide")).toBe(false);

    const msgs1 = buildConsultationMessages(mentorCheckIn);
    expect(msgs1[0].senderRole).toBe("guide");
    expect(msgs1[0].senderName).toBe("Pravin A");

    // 2. Legacy Streamlit pre-011 fallback where aspirant reply was stored in admin_response as "Aspirant Reply: ..."
    //    AND multi-turn em-dash follow-up marker
    const legacyTicket = {
      id: "legacy-0000-4000-8000-000000000002",
      aspirant_id: IDS.aspA,
      subject: "learn the processess of this and that",
      message: "sdfsdfd",
      guide_response: "ewrr\n\n— [17 Nov 2026 10:15 UTC] Follow-up —\nPlease share your Udyam draft",
      admin_response: "Aspirant Reply: ok sir",
      priority: "MEDIUM",
      status: "WAITING_ON_ASPIRANT",
      target_role: "guide",
      request_type: "aspirant_consultation",
      guide_name: "Pravin A",
      aspirant_name: "mathew60666",
      created_at: "2026-11-16T08:00:00.000Z",
      updated_at: "2026-11-17T11:00:00.000Z",
    } as HelpRequestRow;

    const msgs2 = buildConsultationMessages(legacyTicket);
    expect(msgs2.filter((m) => m.senderRole === "admin")).toHaveLength(0);
    const legacyAspReply = msgs2.find((m) => m.body === "ok sir");
    expect(legacyAspReply?.senderRole).toBe("aspirant");
    expect(msgs2.filter((m) => m.senderRole === "guide")).toHaveLength(2);

    // 3. Aspirant engagement roster does NOT falsely blame Guide when a legacy mentor_initiated check-in is OPEN
    const { sim, client, actors } = seedEcosystem();
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideA, adminId: IDS.admin });
    sim.tables.help_requests.push({ ...mentorCheckIn });
    const roster = await evaluateAspirantEngagementRoster(client);
    const rowA = roster.find((r) => r.aspirant_id === IDS.aspA);
    expect(rowA?.open_tickets_count).toBe(0);
    expect(rowA?.waiting_on_aspirant_count).toBe(1);
    expect(rowA?.category).not.toBe("WAITING_ON_MENTOR");
    expect(actors.admin.isSoleAdmin).toBe(true);

    // 4. Consultation End/Resolve & Reopen lifecycle + SLA anti-contamination + unassigned 403 block
    const resolvedByAsp = await updateConsultationLifecycle(client, actors.aspA, mentorCheckIn.id, {
      action: "resolve",
      actorRole: "aspirant",
      closingNote: "Clear now, thank you!",
    });
    expect(resolvedByAsp.status).toBe("RESOLVED");
    expect(resolvedByAsp.last_mentor_response_at ?? null).toBeNull(); // Aspirant resolve NEVER contaminates mentor SLA!

    const reopenedByAsp = await updateConsultationLifecycle(client, actors.aspA, mentorCheckIn.id, {
      action: "reopen",
      actorRole: "aspirant",
    });
    expect(reopenedByAsp.status).toBe("WAITING_ON_GUIDE_SME");

    // Unassigned Guide C is strictly blocked from resolving Asp A's consultation
    await expect(
      updateConsultationLifecycle(client, actors.guideC, mentorCheckIn.id, { action: "resolve", actorRole: "guide" })
    ).rejects.toMatchObject({ status: 403 });

    // Assigned Guide A resolves cleanly and updates mentor SLA timestamp
    const resolvedByGuide = await updateConsultationLifecycle(client, actors.guideA, mentorCheckIn.id, {
      action: "resolve",
      actorRole: "guide",
      closingNote: "Next step logged in Journey.",
    });
    expect(resolvedByGuide.status).toBe("RESOLVED");
    expect(Boolean(resolvedByGuide.last_mentor_response_at)).toBe(true);
  });
});
