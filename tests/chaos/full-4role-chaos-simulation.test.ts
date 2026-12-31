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
  createMentorInitiatedConsultation,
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
  getAspirantDossierForHermes,
  getHermesOverview,
  getMentorWorkloadSummary,
  getOverdueConsultationExcerpts,
  getSchemeUnlockBottlenecks,
  getSoloAdminActionSummary,
  listAspirantsNeedingAttention,
  nudgeAssignedMentorForTicket,
  postDirectorateInterventionNote,
} from "@worker/services/hermes.service";
import {
  findEcosystemSynergies,
  getDistressAndSufferingIndex,
  getQuantAnalyticsAndStandouts,
  matchMarketOpportunity,
  queryVenturesCohort,
  searchFulcrumPeople,
  searchJourneyAndOutcomes,
  searchSchemesCatalogue,
} from "@worker/services/hermes-intelligence.service";
import {
  approveHermesProposal,
  batchApproveHermesProposals,
  generateDeterministicMorningQueue,
  listHermesProposals,
  proposeHermesAdminAction,
  rejectHermesProposal,
} from "@worker/services/hermes-queue.service";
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
  MAX_CASE_DOCS_PER_VENTURE,
  scheduleMentorshipSession,
  submitSessionPulse,
  updateCaseActionItem,
  updateCaseMentorBrief,
  uploadCaseDocument,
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

    // 4. FinOps Storage Quota Enforcement: reject >5MB files AND reject 26th document per venture!
    const oversizedPdf = new Uint8Array(5 * 1024 * 1024 + 64);
    oversizedPdf.set([0x25, 0x50, 0x44, 0x46]); // %PDF
    await expect(
      uploadCaseDocument(client, actors.aspA, IDS.aspA, {
        fileBytes: oversizedPdf.buffer,
        filename: "huge_dpr.pdf",
        mimeType: "application/pdf",
        category: "DPR",
      })
    ).rejects.toMatchObject({ status: 413, code: "INVALID_FILE_SIZE" });

    // Fill 25 existing docs and verify 26th is cleanly blocked with 400 VAULT_COUNT_LIMIT_REACHED
    const aspARow = sim.tables.profiles.find((p) => p.id === IDS.aspA)!;
    const aspPd = aspARow.profile_data as Record<string, Record<string, unknown>>;
    aspPd._case_workflows.documents = Array.from({ length: MAX_CASE_DOCS_PER_VENTURE }, (_, i) => ({
      id: `doc-${i}`,
      size_bytes: 1024,
    }));
    const tinyPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    await expect(
      uploadCaseDocument(client, actors.aspA, IDS.aspA, {
        fileBytes: tinyPdf.buffer,
        filename: "26th_file.pdf",
        mimeType: "application/pdf",
        category: "DPR",
      })
    ).rejects.toMatchObject({ status: 400, code: "VAULT_COUNT_LIMIT_REACHED" });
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

  it("ACT VII — Multi-User Bidirectional Cohort (Aspirant<->Guide<->SME), Area 14/15 Telemetry & 2-Concurrent-Admin Collision Safety", async () => {
    const { sim, client, actors } = seedEcosystem();

    // Seed an additional profile-ready unassigned Aspirant C + 2 active Tamil Nadu funding schemes
    const aspCId = "cccccccc-1111-4000-8000-000000000099";
    sim.tables.profiles.push({
      id: aspCId,
      email: "founder.c@example.com",
      full_name: "Founder C (Coimbatore)",
      role: "aspirant",
      district: "Coimbatore",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      created_at: new Date(Date.now() - 5 * 86400_000).toISOString(),
      profile_data: {
        personal: { gender: "Female", education: "B.Tech", experience_years: "4", social_category: "General" },
        demographics: { state: "Tamil Nadu", district: "Coimbatore", age: 30 },
        business: {
          business_name: "Kongu Precision Tools",
          sector: "Manufacturing & Engineering",
          stage: "Revenue / Early Traction",
          business_type: "Private Limited",
          description: "Precision CNC components for EV & agri-machinery",
          problem_statement: "High precision machining lead times in Tier-2 Tamil Nadu",
          target_customers: "OEM manufacturers",
          assistance_goal: "Capital Subsidy / Machinery",
          quantum_range: "Rs 25L - Rs 1Cr",
        },
        statutory: { is_udyam_registered: true, is_gst_registered: true },
        case_workflow_hub: {
          actions: [
            { id: "act-1", title: "Submit CMA Report", status: "TODO", due_date: "2024-01-01" },
          ],
          documents: [
            { id: "doc-1", title: "DPR_v2.pdf", review_status: "UNDER_REVIEW" },
          ],
          sessions: [
            { id: "sess-1", title: "Bankability Prep", status: "COMPLETED", aspirant_pulse: "FEELING_STUCK" },
            { id: "sess-2", title: "DIC Mock Interview", status: "SCHEDULED", aspirant_pulse: null },
          ],
          mentor_brief: { sme_referral_status: "REQUESTED" },
        },
      },
    });
    sim.tables.user_roles.push({ id: crypto.randomUUID(), user_id: aspCId, role: "aspirant", status: "active" });

    sim.tables.schemes.push(
      {
        id: "SCH-TN-NEEDS",
        name: "Tamil Nadu NEEDS (New Entrepreneur-cum-Enterprise Development Scheme)",
        agency: "DIC Tamil Nadu",
        scheme_type: "State Govt",
        category_type: "Grant / Subsidy",
        amount: "Up to Rs 75 Lakhs subsidy",
        sectors: ["Food Processing & Agribusiness", "Manufacturing & Engineering"],
        state_scope: "Tamil Nadu",
        geography: "Tamil Nadu",
        is_active: true,
        red_flags: ["Second-hand machinery is not eligible"],
        hidden_agenda: ["DIC district panel prioritizes local job creation"],
      },
      {
        id: "SCH-CENTRAL-PMEGP",
        name: "PMEGP (Prime Minister's Employment Generation Programme)",
        agency: "KVIC / DIC",
        scheme_type: "Central Govt",
        category_type: "Subsidy",
        amount: "Up to Rs 50 Lakhs (Manufacturing)",
        sectors: ["All Sectors"],
        state_scope: "All India",
        geography: "All India",
        is_active: true,
        red_flags: ["Existing units cannot apply"],
        hidden_agenda: ["Bank branch service-area match critical"],
      }
    );

    // Connect Aspirant A with Guide A + SME Clear (leaving Aspirant B & C unassigned to verify bottlenecks)
    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideA, adminId: IDS.admin });
    await assignSme(client, { aspirantId: IDS.aspA, smeId: IDS.smeClear, adminId: IDS.admin });

    // 1. Bidirectional Flow #1: Aspirant A -> Guide A (fast 6-hour reply -> drives median_response_hours!)
    const fastTicket = await createAspirantConsultation(client, actors.aspA, {
      subject: "NEEDS Project Cost Structure",
      message: "Should we include working capital in the DPR?",
      priority: "MEDIUM",
      category: "SCHEME_APPLICATION",
      targetRole: "guide",
      assignedGuideId: IDS.guideA,
    });
    const createdSixHoursAgo = new Date(Date.now() - 6 * 3600_000).toISOString();
    const fastRow = sim.tables.help_requests.find((t) => t.id === fastTicket.id)!;
    fastRow.created_at = createdSixHoursAgo;
    await mentorRespondConsultation(client, actors.guideA, fastTicket.id, {
      mentorRole: "guide",
      newStatus: "WAITING_ON_ASPIRANT",
      response: "Yes — include 1 cycle working capital margin in the CMA sheet.",
    });

    // 2. Bidirectional Flow #2: Guide A -> Aspirant A (Proactive Check-In, <48h routine chat)
    const proactiveGuideChat = await createMentorInitiatedConsultation(client, actors.guideA, {
      aspirantId: IDS.aspA,
      mentorRole: "guide",
      subject: "Weekly Milestone Check-In",
      message: "Hi Founder A, checking how your FSSAI lab test went.",
      priority: "MEDIUM",
      category: "GENERAL",
    });
    expect(proactiveGuideChat.request_type).toBe("mentor_initiated");

    // 3. Bidirectional Flow #3: SME Clear -> Aspirant A (Fresh <12h routine chat — MUST NOT appear in >=48h overdue queue!)
    const freshSmeChat = await createMentorInitiatedConsultation(client, actors.smeClear, {
      aspirantId: IDS.aspA,
      mentorRole: "sme",
      subject: "Fresh FSSAI Form B Draft",
      message: "Routine fresh SME message that must stay private under 48h.",
      priority: "MEDIUM",
      category: "COMPLIANCE",
    });
    expect(freshSmeChat.target_role).toBe("sme");

    // 4. Bidirectional Flow #4: Aspirant A -> SME Clear (Stalled 72h with embedded phone & email PII!)
    const overdueSmeTicket = await createAspirantConsultation(client, actors.aspA, {
      subject: "Urgent GST & FSSAI Filing Doubt",
      message: "Please call me on 9840123456 or email private.founder@example.com about HSN code.",
      priority: "HIGH",
      category: "COMPLIANCE",
      targetRole: "sme",
      assignedSmeId: IDS.smeClear,
    });
    const stale72hIso = new Date(Date.now() - 72 * 3600_000).toISOString();
    const overdueRow = sim.tables.help_requests.find((t) => t.id === overdueSmeTicket.id)!;
    overdueRow.created_at = stale72hIso;
    overdueRow.updated_at = stale72hIso;

    // Verify MCP Tool #11 (getOverdueConsultationExcerpts):
    // - Includes ONLY the >=48h overdue SME thread
    // - Excludes fresh <48h Guide & SME chats
    // - Scrubs both phone number & email address!
    const overdueRes = await getOverdueConsultationExcerpts(client, 48);
    expect(overdueRes.overdue_count).toBe(1);
    expect(overdueRes.items[0].id).toBe(overdueSmeTicket.id);
    expect(overdueRes.items[0].hours_since_update).toBeGreaterThanOrEqual(71);
    expect(overdueRes.items[0].opening_excerpt).toContain("[redacted-phone]");
    expect(overdueRes.items[0].opening_excerpt).toContain("[redacted-email]");
    expect(overdueRes.items[0].opening_excerpt).not.toContain("9840123456");
    expect(overdueRes.items[0].opening_excerpt).not.toContain("private.founder@example.com");
    expect(overdueRes.items.some((i) => i.id === freshSmeChat.id)).toBe(false);
    expect(overdueRes.items.some((i) => i.id === proactiveGuideChat.id)).toBe(false);

    // Verify MCP Tool #12 (getSchemeUnlockBottlenecks) & Command Strip (getSoloAdminActionSummary)
    const [bottlenecks, commandStrip] = await Promise.all([
      getSchemeUnlockBottlenecks(client),
      getSoloAdminActionSummary(client),
    ]);
    expect(bottlenecks.total_ready_without_releases).toBeGreaterThanOrEqual(2);
    expect(bottlenecks.ventures.some((v) => v.aspirant_id === aspCId && v.top_2_schemes.length > 0)).toBe(true);
    expect(commandStrip.overdue_chats_48h).toBe(1);
    expect(commandStrip.unassigned_guides).toBeGreaterThanOrEqual(2); // aspB + aspC
    expect(commandStrip.pending_ndas).toBeGreaterThanOrEqual(1); // guidePendingNda
    expect(commandStrip.pending_sme_referrals).toBe(1);
    expect(commandStrip.feeling_stuck_pulses).toBe(1);

    // Verify Area 15 Grafana Telemetry: median_mentor_response_hours + Case Hub Execution Health!
    const env: WorkerEnv = {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_pub",
      SUPABASE_SECRET_KEY: "sb_sec",
      SOLE_ADMIN_EMAIL: "fulcrumindia1@gmail.com",
      SOLE_ADMIN_UUID: IDS.admin,
      APP_BASE_URL: "https://fulcrum-3-version.fulcrumindia1.workers.dev",
      HERMES_READ_KEY: "test-hermes-key-32-chars-minimum",
    };
    const telemetry = await getGrafanaTelemetry(client, env, "30d");
    expect(telemetry.median_mentor_response_hours).toBeGreaterThanOrEqual(5.5);
    expect(telemetry.median_mentor_response_hours).toBeLessThanOrEqual(6.5);
    const guideACard = telemetry.mentor_caseload.find((m) => m.id === IDS.guideA && m.role === "guide");
    expect(guideACard?.median_response_hours).toBeGreaterThanOrEqual(5.5);
    expect(telemetry.case_hub_telemetry.overdue_actions).toBe(1);
    expect(telemetry.case_hub_telemetry.pending_vault_reviews).toBe(1);
    expect(telemetry.case_hub_telemetry.completed_sessions).toBe(1);
    expect(telemetry.case_hub_telemetry.scheduled_sessions).toBe(1);
    expect(telemetry.case_hub_telemetry.pending_sme_referrals).toBe(1);
    expect(telemetry.case_hub_telemetry.feeling_stuck_warnings).toBe(1);

    // ═══════════════════════════════════════════════════════════════════════
    // 2-CONCURRENT-ADMIN SAME-CREDENTIALS COLLISION TESTS
    // Simulates Admin Laptop #1 & Admin Laptop #2 signed in simultaneously as
    // fulcrumindia1@gmail.com acting on the exact same records!
    // ═══════════════════════════════════════════════════════════════════════
    const adminSession1 = { ...actors.admin };
    const adminSession2 = { ...actors.admin };

    // Collision Test 1: Simultaneous Directorate Intervention Note on same overdue thread
    const beforeNoteSlaTs = overdueRow.last_mentor_response_at ?? null;
    const note1 = await postDirectorateInterventionNote(client, adminSession1, overdueSmeTicket.id, {
      note: "Directorate checking in — please confirm HSN classification today.",
      expectedUpdatedAt: stale72hIso,
    });
    expect(String(note1.admin_response)).toContain("[Directorate Intervention · Fulcrum Support]");
    expect(note1.last_mentor_response_at ?? null).toBe(beforeNoteSlaTs); // SLA clock untouched!

    // Admin Laptop #2 still holds stale72hIso -> MUST cleanly receive 409 CONCURRENT_ADMIN_EDIT!
    await expect(
      postDirectorateInterventionNote(client, adminSession2, overdueSmeTicket.id, {
        note: "Duplicate concurrent note from Laptop 2",
        expectedUpdatedAt: stale72hIso,
      })
    ).rejects.toMatchObject({ status: 409, code: "CONCURRENT_ADMIN_EDIT" });

    // Collision Test 2: Simultaneous 1-Click Mentor Nudge on same overdue thread -> 6h deduplication!
    const smeNotifsBefore = sim.tables.notifications.filter((n) => n.user_id === IDS.smeClear).length;
    const nudge1 = await nudgeAssignedMentorForTicket(client, adminSession1, overdueSmeTicket.id);
    const nudge2 = await nudgeAssignedMentorForTicket(client, adminSession2, overdueSmeTicket.id);
    expect(nudge1.nudged).toBe(true);
    expect(nudge1.already_nudged).toBe(false);
    expect(nudge2.nudged).toBe(false);
    expect(nudge2.already_nudged).toBe(true);
    const smeNotifsAfter = sim.tables.notifications.filter((n) => n.user_id === IDS.smeClear).length;
    expect(smeNotifsAfter - smeNotifsBefore).toBe(1); // Exactly ONE reminder sent, zero double-spam!

    // Collision Test 3: Simultaneous Guide Assignment on unassigned Aspirant C with expectedExistingIds: []
    await assignGuide(client, {
      aspirantId: aspCId,
      guideId: IDS.guideA,
      adminId: adminSession1.id,
      mode: "replace",
      expectedExistingIds: [],
    });
    await expect(
      assignGuide(client, {
        aspirantId: aspCId,
        guideId: IDS.guideB,
        adminId: adminSession2.id,
        mode: "replace",
        expectedExistingIds: [],
      })
    ).rejects.toMatchObject({ status: 409, code: "CONCURRENT_ADMIN_ASSIGNMENT" });
    // Verify Guide A was NOT silently overwritten by Laptop #2!
    const finalAspCMentors = await getAspirantMentors(client, aspCId);
    expect(finalAspCMentors.guides.map((g) => g.id)).toEqual([IDS.guideA]);
  });

  it("ACT VIII — Hermes Draft & Approve Queue: Staging-Only Guarantee, Deduplication, 2-Admin Atomic Claim, Scheme Publishing & Batch Approve", async () => {
    const { sim, client, actors } = seedEcosystem();
    // Ensure hermes_action_queue table exists in simulator
    sim.tables.hermes_action_queue = [];

    await assignGuide(client, { aspirantId: IDS.aspA, guideId: IDS.guideA, adminId: IDS.admin });
    const overdueTicket = await createAspirantConsultation(client, actors.aspA, {
      subject: "PMFME Collateral Question",
      message: "Need clarity on CGTMSE guarantee fee.",
      priority: "HIGH",
      category: "SCHEME_APPLICATION",
      targetRole: "guide",
      assignedGuideId: IDS.guideA,
    });
    const staleIso = new Date(Date.now() - 80 * 3600_000).toISOString();
    const row = sim.tables.help_requests.find((t) => t.id === overdueTicket.id)!;
    row.created_at = staleIso;
    row.updated_at = staleIso;

    // 1. STAGING-ONLY GUARANTEE: Hermes calls propose_admin_action -> ZERO live DB changes before Admin approves!
    const relCountBefore = sim.tables.relationships.length;
    const schemesBefore = sim.tables.schemes.length;
    const notifsBefore = sim.tables.notifications.length;

    const pAssign1 = await proposeHermesAdminAction(client, {
      action_type: "ASSIGN_GUIDE",
      priority: "HIGH",
      confidence_score: 94,
      title: "Assign Guide B to Unassigned Founder B",
      rationale: "Top match by sector & district with 0 active load.",
      evidence: ["NDA Verified", "Same district"],
      payload: {
        aspirant_id: IDS.aspB,
        mentor_id: IDS.guideB,
        mode: "replace",
        expected_existing_ids: [],
        fit_score: 94,
      },
    });
    expect(pAssign1.deduplicated).toBe(false);

    // 2. DEDUPLICATION: Submitting the exact same proposal updates existing PENDING card (no spam!)
    const pAssignDup = await proposeHermesAdminAction(client, {
      action_type: "ASSIGN_GUIDE",
      priority: "HIGH",
      confidence_score: 96,
      title: "Assign Guide B to Unassigned Founder B (Updated)",
      rationale: "Refreshed fit score 96/100.",
      evidence: ["NDA Verified"],
      payload: {
        aspirant_id: IDS.aspB,
        mentor_id: IDS.guideB,
        mode: "replace",
        expected_existing_ids: [],
        fit_score: 96,
      },
    });
    expect(pAssignDup.deduplicated).toBe(true);
    expect(pAssignDup.proposal.id).toBe(pAssign1.proposal.id);

    // 3. Reject malicious javascript: URL inside DRAFT_SCHEME
    await expect(
      proposeHermesAdminAction(client, {
        action_type: "DRAFT_SCHEME",
        title: "Bad Scheme",
        rationale: "XSS URL test",
        payload: { name: "Evil Scheme", application_url: "javascript:alert(1)" },
      })
    ).rejects.toMatchObject({ status: 400, code: "INVALID_SCHEME_URL" });

    // 4. Stage valid Directorate Note, Nudge Mentor, and Scrapling-discovered Govt Scheme
    const pNote = await proposeHermesAdminAction(client, {
      action_type: "POST_DIRECTORATE_NOTE",
      priority: "HIGH",
      confidence_score: 90,
      title: "Step in on 80h overdue CGTMSE ticket",
      rationale: "Stalled past 48h SLA.",
      payload: {
        ticket_id: overdueTicket.id,
        note: "Hermes initial draft note",
        expected_updated_at: staleIso,
      },
    });
    const pNudge = await proposeHermesAdminAction(client, {
      action_type: "NUDGE_MENTOR",
      priority: "MEDIUM",
      confidence_score: 91,
      title: "Nudge Guide A on overdue thread",
      rationale: "Reminder to reply on CGTMSE fee.",
      payload: { ticket_id: overdueTicket.id },
    });
    const pScheme = await proposeHermesAdminAction(client, {
      action_type: "DRAFT_SCHEME",
      priority: "MEDIUM",
      confidence_score: 88,
      title: "Add StartupTN TANSEED 2027 Cohort",
      rationale: "Discovered via Scrapling on startuptn.in.",
      payload: {
        name: "StartupTN TANSEED 2027 Grant",
        agency: "StartupTN",
        amount: "Up to Rs 15 Lakhs Equity-Free Grant",
        state_scope: "Tamil Nadu",
        application_url: "https://startuptn.in/tanseed",
      },
    });

    // Verify ZERO live mutations happened during staging!
    expect(sim.tables.relationships.length).toBe(relCountBefore);
    expect(sim.tables.schemes.length).toBe(schemesBefore);
    expect(sim.tables.notifications.length).toBe(notifsBefore);

    // 5. 2-ADMIN ATOMIC CLAIM: Admin 1 approves ASSIGN_GUIDE -> Admin 2 gets 409 PROPOSAL_ALREADY_PROCESSED!
    await approveHermesProposal(client, actors.admin, pAssign1.proposal.id);
    expect((await getAspirantMentors(client, IDS.aspB)).guides.map((g) => g.id)).toEqual([IDS.guideB]);
    await expect(
      approveHermesProposal(client, { ...actors.admin }, pAssign1.proposal.id)
    ).rejects.toMatchObject({ status: 409, code: "PROPOSAL_ALREADY_PROCESSED" });

    // 6. Admin edits draft note before approving -> transparently stamped [Directorate Intervention · Fulcrum Support]
    await approveHermesProposal(client, actors.admin, pNote.proposal.id, {
      overrideNote: "Edited by Admin: Please share CGTMSE circular PDF by Friday.",
    });
    const updatedTicketRow = sim.tables.help_requests.find((t) => t.id === overdueTicket.id)!;
    expect(String(updatedTicketRow.admin_response)).toContain("[Directorate Intervention · Fulcrum Support]");
    expect(String(updatedTicketRow.admin_response)).toContain("Edited by Admin: Please share CGTMSE circular PDF by Friday.");
    expect(updatedTicketRow.last_mentor_response_at ?? null).toBeNull();

    // 7. BATCH APPROVE (1k–10k Scale Velocity): Approve NUDGE_MENTOR + DRAFT_SCHEME + already-approved ID in ONE call!
    const batchRes = await batchApproveHermesProposals(client, actors.admin, [
      pNudge.proposal.id,
      pScheme.proposal.id,
      pAssign1.proposal.id, // Already processed -> must count as conflict_skipped!
    ]);
    expect(batchRes.approved_count).toBe(2);
    expect(batchRes.conflict_skipped_count).toBe(1);
    expect(batchRes.failed_count).toBe(0);
    expect(sim.tables.schemes.some((s) => s.name === "StartupTN TANSEED 2027 Grant")).toBe(true);

    // 8. Reject & Morning Autopilot Draft Generator check
    const pExtra = await proposeHermesAdminAction(client, {
      action_type: "NUDGE_MENTOR",
      title: "Dismiss test card",
      rationale: "Testing reject flow",
      payload: { ticket_id: overdueTicket.id },
    });
    const rejected = await rejectHermesProposal(client, actors.admin, pExtra.proposal.id, "Handled via phone call");
    expect(rejected.status).toBe("REJECTED");

    const listed = await listHermesProposals(client, "ALL");
    expect(listed.counts.approved).toBe(4);
    expect(listed.counts.rejected).toBe(1);

    const autoRes = await generateDeterministicMorningQueue(client);
    expect(autoRes.generated_at).toBeTruthy();
  });

  it("ACT IX — Universal Hermes Super-Tools: Profile+Journey Search, Chennai Cohort Capital, Distress Index, Global Cashew Market Matcher & High-LLM Ecosystem Synergies", async () => {
    const { sim, client, actors } = seedEcosystem();

    // Seed 3 diverse entrepreneurs (Cashew exporter in Cuddalore, Organic Snack buyer in Chennai, Packaging supplier in Coimbatore)
    const cashewId = "dddd1111-1111-4000-8000-000000000101";
    const snackBuyerId = "dddd1111-1111-4000-8000-000000000102";
    const pouchMakerId = "dddd1111-1111-4000-8000-000000000103";

    sim.tables.profiles.push(
      {
        id: cashewId,
        email: "secret.cashew@example.com",
        phone: "+919840998877",
        full_name: "Pravin Cashew Agro",
        role: "aspirant",
        district: "Cuddalore",
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        created_at: new Date(Date.now() - 40 * 86400_000).toISOString(),
        profile_data: {
          personal: { education: "B.Sc Agriculture", experience_years: "6" },
          demographics: { state: "Tamil Nadu", district: "Cuddalore", is_udyam_registered: true, is_fssai_registered: true, is_gst_registered: true },
          business: {
            business_name: "Panruti Gold Cashews",
            sector: "Food Processing & Agribusiness",
            subsector: "Cashew & Tree Nuts",
            stage: "Revenue / Early Traction",
            business_type: "Proprietorship",
            description: "Grading, roasting and vacuum-packing organic Panruti cashew kernels for domestic & export markets.",
            problem_statement: "Need automated colour-sorter machinery and eco-friendly export pouches.",
            target_customers: "Dry-fruit wholesalers, supermarkets & Middle East exporters",
            assistance_goal: "Capital Subsidy / Export Scaling",
            quantum_range: "Rs 25L - Rs 1Cr",
          },
          case_workflow_hub: {
            actions: [{ id: "a1", title: "Obtain APEDA & IEC Code", owner_role: "aspirant", status: "VERIFIED", due_date: "2026-12-01" }],
            documents: [{ id: "d1", title: "Cashew_DPR_Final.pdf", category: "DPR", review_status: "VERIFIED" }],
            sessions: [
              {
                id: "s1",
                title: "Export Packaging Review",
                status: "COMPLETED",
                aspirant_pulse: "CLEAR_AND_HELPFUL",
                wrap_up: {
                  discussed: "Vacuum pouch oxygen barrier testing",
                  decisions: "Source pouches from Coimbatore packaging partner",
                  next_steps: "Apply for PMFME machinery subsidy",
                },
              },
            ],
            mentor_brief: { handover_notes: "PRIVATE_MENTOR_HANDOVER_NEVER_EXPOSE_TO_HERMES" },
          },
        },
      },
      {
        id: snackBuyerId,
        email: "secret.chennai.bar@example.com",
        full_name: "Ananya Energy Bars",
        role: "aspirant",
        district: "Chennai",
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        created_at: new Date(Date.now() - 25 * 86400_000).toISOString(),
        profile_data: {
          demographics: { state: "Tamil Nadu", district: "Chennai", is_udyam_registered: true, is_fssai_registered: false },
          business: {
            business_name: "Madras NutriBars",
            sector: "Food Processing & Agribusiness",
            stage: "MVP / Prototype",
            business_type: "Private Limited",
            description: "Healthy millet and date protein bars crafted in Chennai.",
            problem_statement: "Looking for reliable bulk cashew and roasted nut supplier plus FSSAI registration guidance.",
            target_customers: "Urban fitness consumers in Chennai",
            assistance_goal: "Working Capital + FSSAI",
            quantum_range: "Rs 10L - Rs 25L",
          },
          case_workflow_hub: {
            actions: [{ id: "a2", title: "Apply FSSAI Form B", owner_role: "aspirant", status: "TODO", due_date: "2024-05-01" }],
            sessions: [{ id: "s2", title: "Onboarding", status: "COMPLETED", aspirant_pulse: "FEELING_STUCK" }],
          },
        },
      },
      {
        id: pouchMakerId,
        email: "secret.pouch@example.com",
        full_name: "Senthil EcoPack",
        role: "aspirant",
        district: "Coimbatore",
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        created_at: new Date(Date.now() - 30 * 86400_000).toISOString(),
        profile_data: {
          demographics: { state: "Tamil Nadu", district: "Coimbatore", is_udyam_registered: true, is_gst_registered: true },
          business: {
            business_name: "Kongu EcoPack Pouches",
            sector: "Manufacturing & Engineering",
            subsector: "Food-Grade Packaging",
            stage: "Revenue / Early Traction",
            business_type: "Private Limited",
            description: "Manufactures nitrogen-flush moisture-barrier pouches for food, spice and dry-fruit exporters.",
            problem_statement: "Expanding B2B food-processor clientele across Tamil Nadu.",
            target_customers: "Food processing MSMEs, cashew & millet brands",
            assistance_goal: "Market Linkage",
            quantum_range: "Rs 25L - Rs 1Cr",
          },
        },
      }
    );

    sim.tables.user_roles.push(
      { id: crypto.randomUUID(), user_id: cashewId, role: "aspirant", status: "active" },
      { id: crypto.randomUUID(), user_id: snackBuyerId, role: "aspirant", status: "active" },
      { id: crypto.randomUUID(), user_id: pouchMakerId, role: "aspirant", status: "active" }
    );

    sim.tables.schemes.push({
      id: "SCH-PMFME-CASHEW",
      name: "PMFME Micro Food Processing Subsidy",
      agency: "MoFPI / TN DIC",
      scheme_type: "Central Govt",
      category_type: "Subsidy",
      amount: "35% subsidy up to Rs 10 Lakhs",
      sectors: ["Food Processing & Agribusiness"],
      state_scope: "Tamil Nadu",
      is_active: true,
      red_flags: ["Second-hand roasting machines are ineligible"],
      hidden_agenda: ["ODOP district agro-products get priority screening"],
    });

    await assignGuide(client, { aspirantId: cashewId, guideId: IDS.guideA, adminId: IDS.admin });
    await assignSme(client, { aspirantId: cashewId, smeId: IDS.smeClear, adminId: IDS.admin });

    // Log Journey events (including a keyword ONLY inside Journey to verify Journey indexing!)
    const cashewActor: VerifiedActor = {
      ...actors.aspA,
      id: cashewId,
      email: "secret.cashew@example.com",
    };
    await addJourneyEvent(client, cashewActor, {
      aspirantId: cashewId,
      actorRole: "aspirant",
      eventType: "manual_milestone",
      title: "Completed W240 Cashew Kernel Export Lab Test",
      description: "Achieved moisture <5% certification; buyer inquiry from Dubai for 2 tons/month. Call 9840998877.",
    });

    sim.tables.scheme_releases.push({
      id: crypto.randomUUID(),
      aspirant_id: cashewId,
      scheme_id: "SCH-PMFME-CASHEW",
      status: "RELEASED",
      application_stage: "Approved",
      released_at: new Date().toISOString(),
    });

    // 1. Tool #14 (search_fulcrum_people): finds "Pravin" AND finds by Journey-only keyword "W240"
    const byName = await searchFulcrumPeople(client, { query: "Pravin" });
    expect(byName.matches.some((m) => m.id === cashewId)).toBe(true);
    const byJourneyKw = await searchFulcrumPeople(client, { query: "W240" });
    expect(byJourneyKw.matches.some((m) => m.id === cashewId && m.matched_in.includes("journey"))).toBe(true);

    // 2. Enriched get_aspirant_dossier: deep profile + Journey (PII scrubbed!) + Case Hub wrap-ups + ZERO private handover notes!
    const dossier = await getAspirantDossierForHermes(client, cashewId);
    expect(dossier?.venture_context_untrusted.problem_statement).toContain("colour-sorter");
    expect(dossier?.assigned_guides[0].display_name).toBeTruthy();
    expect(dossier?.released_schemes[0].scheme_name).toBe("PMFME Micro Food Processing Subsidy");
    expect(dossier?.case_hub_summary.sessions[0].wrap_up?.decisions).toContain("Coimbatore packaging");
    expect(dossier?.execution_momentum_metrics.verified_actions_count).toBe(1);
    const dossierJson = JSON.stringify(dossier);
    expect(dossierJson).not.toContain("PRIVATE_MENTOR_HANDOVER_NEVER_EXPOSE_TO_HERMES");
    expect(dossierJson).not.toContain("9840998877");
    expect(dossierJson).toContain("[redacted-phone]");

    // 3. Tool #15 (query_ventures_cohort): Chennai cohort + quantum_range capital targets
    const chennaiCohort = await queryVenturesCohort(client, { district: "Chennai", sector: "Food Processing" });
    expect(chennaiCohort.total_matching).toBeGreaterThanOrEqual(1);
    expect(chennaiCohort.aggregates.by_quantum_range["Rs 10L - Rs 25L"]).toBe(1);

    // 4. Tool #16 (get_distress_and_suffering_index): Ananya (Feeling Stuck + No Guide + Overdue task) scores CRITICAL!
    const distress = await getDistressAndSufferingIndex(client);
    const ananyaDistress = distress.ranked_cases.find((c) => c.aspirant_id === snackBuyerId);
    expect(ananyaDistress).toBeTruthy();
    expect(ananyaDistress!.distress_score).toBeGreaterThanOrEqual(60);
    expect(ananyaDistress!.tier).toBe("CRITICAL");

    // 5. Tool #17 (search_schemes_catalogue): surfaces Red Flags & Panel Nuances
    const schemeHits = await searchSchemesCatalogue(client, { query: "PMFME", state_scope: "Tamil Nadu" });
    expect(schemeHits.total_matching).toBeGreaterThanOrEqual(1);
    const cashewScheme = schemeHits.schemes.find((s) => s.id === "SCH-PMFME-CASHEW")!;
    expect((cashewScheme.red_flags as string[])[0]).toContain("Second-hand");
    expect((cashewScheme.panel_nuances_hidden_agenda as string[])[0]).toContain("ODOP");

    // 6. Tool #18 (match_market_opportunity): Global Cashew Demand finds Direct Supplier + Internal Demand Buyer + Packaging Adjacent!
    const market = await matchMarketOpportunity(client, {
      opportunity: "Global cashew export demand",
      keywords: ["cashew", "nuts", "roasting", "packaging", "export"],
      sector_hint: "Food Processing",
    });
    expect(market.direct_suppliers.some((s) => s.aspirant_id === cashewId && s.matched_in_journey)).toBe(true);
    expect(market.potential_internal_demand.some((b) => b.aspirant_id === snackBuyerId)).toBe(true);
    expect(
      [...market.direct_suppliers, ...market.adjacent_capable_ventures].some((v) => v.aspirant_id === pouchMakerId)
    ).toBe(true);
    expect(JSON.stringify(market)).not.toContain("secret.cashew@example.com");

    // 7. Tool #19 (find_ecosystem_synergies):
    // - For Ananya (missing FSSAI, MVP): finds Pravin Cashew as a Proven Peer Mentor (has FSSAI + Approved PMFME!) + EcoPack B2B!
    // - Also works when targeting a Guide directly!
    const aspSynergy = await findEcosystemSynergies(client, { person_id: snackBuyerId });
    expect(aspSynergy.proven_peer_mentors.some((p) => p.aspirant_id === cashewId && p.already_achieved.includes("FSSAI Licensed"))).toBe(true);
    expect(aspSynergy.complementary_b2b_ventures.some((v) => v.aspirant_id === pouchMakerId)).toBe(true);
    expect(JSON.stringify(aspSynergy)).not.toContain("PRIVATE_MENTOR_HANDOVER_NEVER_EXPOSE_TO_HERMES");

    const guideSynergy = await findEcosystemSynergies(client, { person_id: IDS.guideA });
    expect((guideSynergy.target as { role?: string })?.role).toBe("guide");
    expect(guideSynergy.supporting_guides_and_smes.some((m) => m.id === IDS.guideA)).toBe(false);
  });

  it("ACT X — Quant Terminal, Standout Successes, Gender/Inclusion Counts, Real Mentor Interaction Stats & Cross-Platform Loan/Revenue Search", async () => {
    const { sim, client, actors } = seedEcosystem();

    // Seed a standout female founder in Chennai with disclosed revenue, approved loan/scheme, and rich Journey
    const standoutId = "eeee1111-1111-4000-8000-000000000201";
    sim.tables.profiles.push({
      id: standoutId,
      email: "secret.standout@example.com",
      full_name: "Lakshmi Solar Dryers",
      role: "aspirant",
      district: "Chennai",
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      created_at: new Date(Date.now() - 60 * 86400_000).toISOString(),
      profile_data: {
        personal: { gender: "Female", social_category: "SC", education: "M.Tech", experience_years: "7" },
        demographics: {
          state: "Tamil Nadu",
          district: "Chennai",
          is_udyam_registered: true,
          is_gst_registered: true,
          is_dpiit_recognized: true,
          is_startuptn_registered: true,
        },
        business: {
          business_name: "SunCraft Agri-Solar",
          sector: "CleanTech & Renewable Energy",
          stage: "Growth / Scaling",
          business_type: "Private Limited",
          revenue: "Rs 45 Lakhs Annual Revenue",
          description: "Solar-thermal dryers for agro & cashew processors across Tamil Nadu.",
          quantum_range: "Rs 25L - Rs 1Cr",
          assistance_goal: "Capital Subsidy",
        },
        case_workflow_hub: {
          actions: [
            { id: "st-a1", title: "Bank Sanction Checklist", status: "VERIFIED", due_date: "2026-11-01" },
          ],
          documents: [{ id: "st-d1", title: "Signed_DPR.pdf", review_status: "VERIFIED" }],
          sessions: [{ id: "st-s1", title: "Scale-Up Call", status: "COMPLETED", aspirant_pulse: "CLEAR_AND_HELPFUL" }],
        },
      },
    });
    sim.tables.user_roles.push({ id: crypto.randomUUID(), user_id: standoutId, role: "aspirant", status: "active" });

    // Assign Guide A (interacts!) and Guide B (assigned to aspB with ZERO interactions!) + SME Clear (interacts!)
    await assignGuide(client, { aspirantId: standoutId, guideId: IDS.guideA, adminId: IDS.admin });
    await assignSme(client, { aspirantId: standoutId, smeId: IDS.smeClear, adminId: IDS.admin });
    await assignGuide(client, { aspirantId: IDS.aspB, guideId: IDS.guideB, adminId: IDS.admin });

    // Guide A replies to a consultation & logs a Journey event; SME Clear initiates a proactive check-in
    const standoutActor: VerifiedActor = { ...actors.aspA, id: standoutId, email: "secret.standout@example.com" };
    const t = await createAspirantConsultation(client, standoutActor, {
      subject: "AABCS Loan Disbursal",
      message: "Need final confirmation before bank signing.",
      priority: "HIGH",
      category: "SCHEME_APPLICATION",
      targetRole: "guide",
      assignedGuideId: IDS.guideA,
    });
    await mentorRespondConsultation(client, actors.guideA, t.id, {
      mentorRole: "guide",
      newStatus: "RESOLVED",
      response: "All documents verified — proceed with SBI disbursal!",
    });
    await createMentorInitiatedConsultation(client, actors.smeClear, {
      aspirantId: standoutId,
      mentorRole: "sme",
      subject: "GST Input Credit Audit",
      message: "Checked your GSTR-3B filings for solar panels.",
      priority: "MEDIUM",
      category: "COMPLIANCE",
    });

    await addJourneyEvent(client, standoutActor, {
      aspirantId: standoutId,
      actorRole: "aspirant",
      eventType: "manual_milestone",
      title: "Received Rs 35 Lakh AABCS Bank Loan Sanction & Earned Rs 45 Lakh FY Revenue",
      description: "SBI MSME branch sanctioned term loan with 35% TN subsidy.",
    });

    sim.tables.schemes.push({
      id: "SCH-AABCS-LIVE",
      name: "AABCS (Annal Ambedkar Business Champions Scheme)",
      agency: "Adi Dravidar Welfare Dept, TN",
      amount: "Up to Rs 1 Crore (35% subsidy)",
      state_scope: "Tamil Nadu",
      is_active: true,
    });
    sim.tables.scheme_releases.push({
      id: crypto.randomUUID(),
      aspirant_id: standoutId,
      scheme_id: "SCH-AABCS-LIVE",
      released_by: IDS.guideA,
      status: "RELEASED",
      application_stage: "Approved",
      released_at: new Date().toISOString(),
    });

    // 1. "How many users?", "How many female users?", "How many Guides/SMEs interacted?"
    const [overview, guideWorkload, femaleCohort] = await Promise.all([
      getHermesOverview(client),
      getMentorWorkloadSummary(client, "guide"),
      queryVenturesCohort(client, { gender: "Female", social_category: "SC" }),
    ]);
    expect(overview.counts.total_unique_active_users).toBeGreaterThanOrEqual(6);
    expect(overview.distributions.aspirants_by_gender.Female).toBeGreaterThanOrEqual(1);
    expect(overview.distributions.aspirants_by_social_category.SC).toBeGreaterThanOrEqual(1);
    expect(overview.mentor_interaction_stats.guides_who_interacted_count).toBeGreaterThanOrEqual(1);
    expect(overview.mentor_interaction_stats.smes_who_interacted_count).toBeGreaterThanOrEqual(1);
    expect(guideWorkload.interacted_count).toBeGreaterThanOrEqual(1);
    expect(femaleCohort.total_matching).toBe(1);
    expect(femaleCohort.ventures[0].aspirant_id).toBe(standoutId);

    // 2. Tool #20 (search_journey_and_outcomes): "Which aspirant earned revenue or got a loan?"
    const outcomes = await searchJourneyAndOutcomes(client, { query: "loan revenue" });
    expect(outcomes.matching_journey_events.some((e) => e.aspirant_id === standoutId)).toBe(true);
    expect(outcomes.funding_outcomes.approved_count).toBe(1);
    expect(outcomes.funding_outcomes.items[0].scheme_name).toContain("AABCS");
    expect(outcomes.ventures_with_disclosed_revenue.some((v) => v.aspirant_id === standoutId)).toBe(true);

    // 3. Tool #21 (get_quant_analytics_and_standouts): Full Quant Report + #1 Standout Success + ZERO PII!
    const quant = await getQuantAnalyticsAndStandouts(client);
    expect(quant.statistical_summary.profile_completion_pct.n).toBeGreaterThanOrEqual(3);
    expect(quant.standout_successes[0].id).toBe(standoutId);
    expect(quant.standout_successes[0].success_score).toBeGreaterThanOrEqual(75);
    expect(quant.cohort_lift_comparisons.mentor_interaction_engagement.guides_interacted_n).toBeGreaterThanOrEqual(1);
    expect(quant.cohort_lift_comparisons.mentor_interaction_engagement.smes_interacted_n).toBeGreaterThanOrEqual(1);
    expect(quant.ventures_quant_table.length).toBeGreaterThanOrEqual(3);
    expect(quant.mentors_quant_table.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(quant)).not.toContain("secret.standout@example.com");
  });
});
