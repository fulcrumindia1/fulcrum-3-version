// =============================================================================
// FULCRUM-INDIA 3.0 — 60-User Dynamic Lifecycle, Hermes AI Value-Drift,
// Cybersecurity Hardening & Chaos Engineering Simulation Suite
//
// Runs 100% in-memory against the ACTUAL Worker domain services, Hono router,
// all 21 Hermes MCP tools, Area 15 Grafana Telemetry, and Storage rollback
// paths — ZERO mutations to live production Supabase data!
// =============================================================================

import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VerifiedActor, WorkerEnv } from "@worker/lib/env";
import { app } from "@worker/index";
import {
  archiveAccount,
  restoreAccount,
  resumeAccount,
  suspendAccount,
} from "@worker/services/account-lifecycle.service";
import {
  createAspirantConsultation,
  createCaseMessage,
  createMentorInitiatedConsultation,
  mentorRespondConsultation,
  updateConsultationLifecycle,
} from "@worker/services/consultations.service";
import {
  declareSmeConflict,
  submitGuideComplaint,
} from "@worker/services/governance.service";
import {
  buildSanitizedExport,
  findMentorCandidatesForAspirant,
  getAspirantDossierForHermes,
  getConsultationBacklog,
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
  proposeHermesAdminAction,
} from "@worker/services/hermes-queue.service";
import {
  addJourneyEvent,
  softDeleteJourneyEvent,
} from "@worker/services/journey.service";
import {
  completeSessionWrapUp,
  confirmOrCancelSession,
  createCaseActionItem,
  deleteCaseDocument,
  getSanitizedWorkflowSignalsForHermes,
  scheduleMentorshipSession,
  submitSessionPulse,
  updateCaseMentorBrief,
  uploadCaseDocument,
} from "@worker/services/mentorship-workflows.service";
import {
  assignGuide,
  assignSme,
} from "@worker/services/relationships.service";
import {
  releaseSchemeToAspirant,
  withdrawSchemeRelease,
} from "@worker/services/schemes.service";
import { getGrafanaTelemetry } from "@worker/services/telemetry.service";

type Row = Record<string, unknown>;

interface FaultRule {
  table: string;
  op: "insert" | "update" | "upsert" | "delete" | "select";
  message: string;
  once?: boolean;
}

class FullChaosSupabaseSimulator {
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
    hermes_action_queue: [],
  };

  public faults: FaultRule[] = [];
  public buckets = new Set<string>(["case-documents", "aspirant-profile-photos", "professional-headshots"]);
  public storedObjects = new Map<string, { contentType: string; bytes: number }>();
  public removedPaths: string[] = [];

  public auth = {
    admin: {
      updateUserById: async () => ({ data: { user: null }, error: null }),
      signOut: async () => ({ error: null }),
      deleteUser: async () => ({ data: null, error: null }),
    },
  };

  public storage = {
    listBuckets: async () => ({
      data: [...this.buckets].map((name) => ({ name, id: name, public: false })),
      error: null,
    }),
    createBucket: async (name: string) => {
      this.buckets.add(name);
      return { data: { name }, error: null };
    },
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array, opts?: { contentType?: string }) => {
        this.storedObjects.set(`${bucket}/${path}`, {
          contentType: opts?.contentType || "application/octet-stream",
          bytes: bytes.byteLength,
        });
        return { data: { path }, error: null };
      },
      remove: async (paths: string[]) => {
        for (const p of paths) {
          this.storedObjects.delete(`${bucket}/${p}`);
          this.removedPaths.push(p);
        }
        return { data: paths, error: null };
      },
      createSignedUrl: async (path: string) => ({
        data: { signedUrl: `https://storage.local/${bucket}/${encodeURIComponent(path)}?sig=sim` },
        error: null,
      }),
    }),
  };

  public injectFault(rule: FaultRule) {
    this.faults.push(rule);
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
        if (faultMsg) return { data: null, error: { message: faultMsg } };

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
          if (mode !== "select") selectAfterWrite = true;
          else if (opts?.head) isCountHead = true;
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
        gte(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? "") >= String(val));
          return builder;
        },
        lte(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? "") <= String(val));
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

const ADMIN_ID = "616304b5-aef5-4cd0-88be-2fda7ddf7f88";
const DISTRICTS = ["Chennai", "Coimbatore", "Madurai", "Cuddalore", "Kanyakumari", "Salem"] as const;
const SECTORS = [
  "Food Processing & Agribusiness",
  "Manufacturing & Engineering",
  "CleanTech & Renewable Energy",
  "Information Technology & AI",
] as const;
const STAGES = [
  "Ideation / R&D",
  "MVP / Prototype",
  "Revenue / Early Traction",
  "Growth / Scaling",
] as const;
const SOCIAL_CATS = ["SC", "ST", "OBC", "General"] as const;

function makeUuid(prefix: string, n: number): string {
  return `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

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
    jwt: "sim-jwt",
    baseRole,
    isSoleAdmin,
    activeRoles: opts.activeRoles ?? [baseRole],
    pendingNdaRoles: opts.pendingNdaRoles ?? [],
    accountStatus: "ACTIVE",
    legalHold: false,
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
        district: "Chennai",
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        legal_hold: false,
        profile_data: {},
        created_at: new Date().toISOString(),
      },
      is_sole_admin: isSoleAdmin,
      base_role: baseRole,
      active_roles: opts.activeRoles ?? [baseRole],
      pending_nda_roles: opts.pendingNdaRoles ?? [],
      account_status: "ACTIVE",
      legal_hold: false,
      terms_accepted: true,
      nda_accepted_guide: opts.ndaAcceptedGuide ?? (baseRole === "guide" || isSoleAdmin),
      nda_accepted_sme: opts.ndaAcceptedSme ?? (baseRole === "sme" || isSoleAdmin),
      requires_password_reset: false,
      profile_completion_pct: 85,
    },
  };
}

function makeValidPdfBytes(label: string): Uint8Array {
  const raw = `%PDF-1.4\n% FULCRUM-CHAOS-DOC ${label}\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n`;
  return new TextEncoder().encode(raw);
}

function seed60UserEcosystem() {
  const sim = new FullChaosSupabaseSimulator();
  const client = sim as unknown as SupabaseClient;
  const nowIso = new Date().toISOString();
  const adminActor = makeActor(ADMIN_ID, "fulcrumindia1@gmail.com", "Fulcrum Directorate", "admin");

  // Active NDA legal documents (required for fail-closed NDA gate)
  sim.tables.legal_documents.push(
    { id: "doc-nda-guide", doc_type: "nda_guide", version: "1.0.0", is_active: true },
    { id: "doc-nda-sme", doc_type: "nda_sme", version: "1.0.0", is_active: true },
    { id: "doc-nda-dual", doc_type: "nda_dual", version: "1.0.0", is_active: true }
  );

  // Sole Platform Administrator
  sim.tables.profiles.push({
    id: ADMIN_ID,
    email: "fulcrumindia1@gmail.com",
    full_name: "Fulcrum Directorate",
    role: "admin",
    phone: "+919000000000",
    district: "Chennai",
    state: "Tamil Nadu",
    is_active: true,
    account_status: "ACTIVE",
    legal_hold: false,
    profile_data: {},
    created_at: nowIso,
  });

  // ── 40 ASPIRANTS ──
  const aspirantIds: string[] = [];
  const aspirantActors = new Map<string, VerifiedActor>();
  for (let i = 1; i <= 40; i++) {
    const id = makeUuid("10000000", i);
    aspirantIds.push(id);
    const district = i === 1 ? "Cuddalore" : i === 2 ? "Chennai" : i === 3 ? "Coimbatore" : DISTRICTS[(i - 1) % DISTRICTS.length];
    const sector = i <= 2 ? "Food Processing & Agribusiness" : i === 3 ? "Manufacturing & Engineering" : SECTORS[(i - 1) % SECTORS.length];
    const stage = i === 1 ? "Revenue / Early Traction" : i === 2 ? "MVP / Prototype" : STAGES[(i - 1) % STAGES.length];
    // Deterministic 16 Female (i <= 16) + 24 Male (i > 16)
    const gender = i <= 16 ? "Female" : "Male";
    // Deterministic 8 SC, 4 ST, 16 OBC, 12 General
    const socialCategory = i <= 8 ? "SC" : i <= 12 ? "ST" : i <= 28 ? "OBC" : "General";
    const fullName = i === 4 ? "+CMD|calc Attacker" : `Founder ${String(i).padStart(2, "0")}`;
    const businessName =
      i === 1
        ? "Panruti Gold Cashews"
        : i === 2
          ? "Madras NutriBars"
          : i === 3
            ? "Kongu EcoPack Pouches"
            : i === 4
              ? '=HYPERLINK("https://evil.test","Pwn")'
              : `${district} ${sector.split(" ")[0]} Venture ${i}`;
    const email = `secret.asp.${i}@fulcrum-sim.test`;
    const phone = `+9198400${String(10000 + i)}`;

    sim.tables.profiles.push({
      id,
      email,
      full_name: fullName,
      role: "aspirant",
      phone,
      district,
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      created_at: new Date(Date.now() - (45 - i) * 86400_000).toISOString(),
      updated_at: nowIso,
      profile_data: {
        personal: {
          full_name: fullName,
          email,
          phone,
          gender,
          social_category: socialCategory,
          education: i % 2 === 0 ? "B.Tech" : "MBA",
          experience_years: String((i % 8) + 2),
        },
        demographics: {
          district,
          state: "Tamil Nadu",
          is_udyam_registered: i <= 30,
          is_gst_registered: i <= 20,
          is_fssai_registered: i === 1 || (sector.includes("Food") && i % 2 === 1),
          is_dpiit_recognized: i <= 10,
          is_startuptn_registered: i <= 15,
        },
        business: {
          business_name: businessName,
          sector,
          subsector: i === 1 ? "Cashew & Tree Nuts" : i === 3 ? "Food-Grade Packaging" : "MSME Growth",
          stage,
          business_type: i % 2 === 0 ? "Private Limited" : "Proprietorship",
          revenue: i === 1 ? "Rs 48 Lakhs Annual Revenue" : i <= 6 ? "Rs 15 Lakhs Annual Revenue" : "",
          description:
            i === 1
              ? "Grading, roasting and vacuum-packing organic Panruti cashew kernels for export markets."
              : i === 2
                ? "Healthy millet and date protein bars crafted in Chennai."
                : i === 3
                  ? "Manufactures nitrogen-flush food pouches for cashew, millet, and spice exporters."
                  : `Grassroots ${sector} venture scaling in ${district}, Tamil Nadu.`,
          problem_statement:
            i === 2
              ? "Looking for bulk cashew nut supply and FSSAI guidance."
              : "Scaling production equipment and working capital.",
          target_customers: i === 3 ? "Food processing MSMEs & cashew exporters" : "Regional B2B and D2C buyers",
          assistance_goal: i % 2 === 0 ? "Capital Subsidy" : "Working Capital Loan",
          quantum_range: i <= 10 ? "Rs 25L - Rs 1Cr" : "Rs 10L - Rs 25L",
        },
        assistance_need: {
          assistance_goal: i % 2 === 0 ? "Capital Subsidy" : "Working Capital Loan",
          quantum_range: i <= 10 ? "Rs 25L - Rs 1Cr" : "Rs 10L - Rs 25L",
        },
      },
    });
    sim.tables.user_roles.push({
      id: crypto.randomUUID(),
      user_id: id,
      role: "aspirant",
      status: "active",
      granted_at: nowIso,
    });
    sim.tables.journeys.push({
      id: crypto.randomUUID(),
      aspirant_id: id,
      title: `${businessName} Journey`,
      business_type: sector,
      stage: "active",
      status: "active",
    });
    sim.tables.relationships.push({
      id: crypto.randomUUID(),
      aspirant_id: id,
      guide_id: null,
      guide_ids: [],
      sme_id: null,
      sme_ids: [],
      status: "active",
    });

    aspirantActors.set(id, makeActor(id, email, fullName, "aspirant"));
  }

  // ── 10 GUIDES (9 NDA-verified active + 1 pending_nda) ──
  const guideIds: string[] = [];
  const guideActors = new Map<string, VerifiedActor>();
  for (let i = 1; i <= 10; i++) {
    const id = makeUuid("20000000", i);
    guideIds.push(id);
    const district = DISTRICTS[(i - 1) % DISTRICTS.length];
    const sector = SECTORS[(i - 1) % SECTORS.length];
    const isPending = i === 10;
    const gender = i <= 4 ? "Female" : "Male";
    const fullName = `Guide ${String(i).padStart(2, "0")}`;
    const email = `secret.guide.${i}@fulcrum-sim.test`;

    sim.tables.profiles.push({
      id,
      email,
      full_name: fullName,
      role: "guide",
      phone: `+9198500${String(20000 + i)}`,
      district,
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      created_at: new Date(Date.now() - 60 * 86400_000).toISOString(),
      profile_data: {
        personal: { gender },
        professional: {
          expertise: `${sector}, MSME DPR, Bankability`,
          industry: sector,
          credentials: "Senior Institutional Mentor",
          bio: `Experienced enterprise guide supporting ${district} founders.`,
        },
      },
    });
    sim.tables.user_roles.push({
      id: crypto.randomUUID(),
      user_id: id,
      role: "guide",
      status: isPending ? "pending_nda" : "active",
      granted_at: nowIso,
    });
    if (!isPending) {
      sim.tables.legal_acceptances.push({
        id: crypto.randomUUID(),
        user_id: id,
        doc_type: "nda_guide",
        doc_version: "1.0.0",
        accepted_at: nowIso,
      });
    }
    guideActors.set(
      id,
      makeActor(id, email, fullName, "guide", {
        activeRoles: isPending ? [] : ["guide"],
        pendingNdaRoles: isPending ? ["guide"] : [],
        ndaAcceptedGuide: !isPending,
      })
    );
  }

  // ── 10 DOMAIN SMEs (9 NDA-verified active + 1 pending_nda) ──
  const smeIds: string[] = [];
  const smeActors = new Map<string, VerifiedActor>();
  const smeDomains = [
    "Food Processing & FSSAI Export",
    "MSME Banking & CA DPR",
    "Packaging & Supply Chain",
    "CleanTech & Solar Subsidies",
    "IP & StartupTN Grants",
  ];
  for (let i = 1; i <= 10; i++) {
    const id = makeUuid("30000000", i);
    smeIds.push(id);
    const district = DISTRICTS[(i - 1) % DISTRICTS.length];
    const domain = smeDomains[(i - 1) % smeDomains.length];
    const isPending = i === 10;
    const gender = i <= 5 ? "Female" : "Male";
    const fullName = `Domain SME ${String(i).padStart(2, "0")}`;
    const email = `secret.sme.${i}@fulcrum-sim.test`;

    sim.tables.profiles.push({
      id,
      email,
      full_name: fullName,
      role: "sme",
      phone: `+9198600${String(30000 + i)}`,
      district,
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      legal_hold: false,
      created_at: new Date(Date.now() - 55 * 86400_000).toISOString(),
      profile_data: {
        personal: { gender },
        professional: {
          expertise: `${domain}, Cashew Export, Compliance`,
          industry: SECTORS[(i - 1) % SECTORS.length],
          credentials: "Chartered Specialist",
          bio: `Domain expert in ${domain}.`,
        },
      },
    });
    sim.tables.user_roles.push({
      id: crypto.randomUUID(),
      user_id: id,
      role: "sme",
      status: isPending ? "pending_nda" : "active",
      granted_at: nowIso,
    });
    if (!isPending) {
      sim.tables.legal_acceptances.push({
        id: crypto.randomUUID(),
        user_id: id,
        doc_type: "nda_sme",
        doc_version: "1.0.0",
        accepted_at: nowIso,
      });
    }
    smeActors.set(
      id,
      makeActor(id, email, fullName, "sme", {
        activeRoles: isPending ? [] : ["sme"],
        pendingNdaRoles: isPending ? ["sme"] : [],
        ndaAcceptedSme: !isPending,
      })
    );
  }

  // ── 10 ACTIVE GOVERNMENT SCHEMES ──
  for (let i = 1; i <= 10; i++) {
    sim.tables.schemes.push({
      id: `SCH-SIM-${String(i).padStart(2, "0")}`,
      name:
        i === 1
          ? "PMFME Micro Food Processing Subsidy"
          : i === 2
            ? "NEEDS Tamil Nadu Capital Subsidy"
            : i === 3
              ? "AABCS (Annal Ambedkar Business Champions Scheme)"
              : `Institutional MSME Scheme ${i}`,
      agency: i <= 3 ? "MoFPI / TN DIC" : "SIDBI / MSME Directorate",
      scheme_type: i % 2 === 0 ? "Tamil Nadu State" : "Central Govt",
      category_type: i % 2 === 0 ? "Subsidy" : "Grant",
      amount: "Up to Rs 50 Lakhs (35% subsidy)",
      sectors: [SECTORS[(i - 1) % SECTORS.length], "All Sectors"],
      state_scope: i % 2 === 0 ? "Tamil Nadu" : "All India",
      is_active: true,
      red_flags: [`PRIVATE_RED_FLAG_${i}: Second-hand machinery ineligible`],
      hidden_agenda: [`PRIVATE_PANEL_NUANCE_${i}: Prefer ODOP export cluster`],
    });
  }

  return { sim, client, adminActor, aspirantIds, aspirantActors, guideIds, guideActors, smeIds, smeActors };
}

describe("FULCRUM 3.0 — 60-User Dynamic Chaos, Hermes Value-Drift & Cybersecurity Audit", () => {
  it("ACT A — 60 Users Adding/Mutating/Suspending/Archiving/Restoring + Full Hermes AI Role & Exact Area 14/15 Value-Drift Proof", async () => {
    const { sim, client, adminActor, aspirantIds, aspirantActors, guideIds, guideActors, smeIds, smeActors } =
      seed60UserEcosystem();

    // =========================================================================
    // WAVE 1: BASELINE 60-USER PRODUCTION ACTIVITY
    // =========================================================================
    // Assign Guides to 32 of 40 Aspirants (leave asp-33..40 unassigned -> exactly 8 unassigned!)
    // Put asp-05..08 specifically under guide-01 (4 mentees) so archiving guide-01 has a clear deterministic impact!
    for (let idx = 0; idx < 32; idx++) {
      const aspId = aspirantIds[idx];
      let gId: string;
      if (idx >= 4 && idx <= 7) {
        gId = guideIds[0]; // guide-01 gets exactly 4 mentees (asp-05..08)
      } else {
        // Distribute remaining 28 aspirants across guide-02..guide-09 (8 active guides)
        gId = guideIds[1 + (idx % 8)];
      }
      await assignGuide(client, { aspirantId: aspId, guideId: gId, adminId: ADMIN_ID });
    }
    // Add Co-Guides for asp-01..04 (preserving primary Guide!)
    for (let idx = 0; idx < 4; idx++) {
      await assignGuide(client, {
        aspirantId: aspirantIds[idx],
        guideId: guideIds[7],
        adminId: ADMIN_ID,
        mode: "add",
      });
    }
    // Assign Domain SMEs to first 20 Aspirants (across sme-01..sme-09)
    for (let idx = 0; idx < 20; idx++) {
      await assignSme(client, {
        aspirantId: aspirantIds[idx],
        smeId: smeIds[idx % 9],
        adminId: ADMIN_ID,
      });
    }

    // Consultations (20 total):
    // - 6 stalled >72h OPEN (asp-09..14) with embedded PII in messages
    // - 8 answered OPEN (asp-01..08: 5 by Guides, 3 by SMEs) -> tests real Guide & SME interaction metrics
    // - 4 fresh OPEN (<6h, asp-15..18)
    // - 2 already RESOLVED (asp-19..20)
    const overdueTicketIds: string[] = [];
    const old72h = new Date(Date.now() - 72 * 3600_000).toISOString();
    for (let idx = 8; idx < 14; idx++) {
      const aspId = aspirantIds[idx];
      const t = await createAspirantConsultation(client, aspirantActors.get(aspId)!, {
        subject: `Urgent DPR Blocker ${idx + 1}`,
        message: `Bank manager stalled our subsidy file. Call me on +919840123456 or email leak${idx}@biz.in!`,
        priority: "HIGH",
        category: "SCHEME_APPLICATION",
        targetRole: "guide",
      });
      // Backdate to 72h ago to simulate overdue SLA breach
      const stored = sim.tables.help_requests.find((r) => r.id === t.id)!;
      stored.created_at = old72h;
      stored.updated_at = old72h;
      overdueTicketIds.push(t.id);
    }

    for (let idx = 0; idx < 5; idx++) {
      const aspId = aspirantIds[idx];
      const t = await createAspirantConsultation(client, aspirantActors.get(aspId)!, {
        subject: `Guide Review ${idx + 1}`,
        message: "Sharing updated bank projections.",
        priority: "MEDIUM",
        category: "GENERAL",
        targetRole: "guide",
      });
      const assignedGuideId = String(t.assigned_guide_id);
      await mentorRespondConsultation(client, guideActors.get(assignedGuideId)!, t.id, {
        mentorRole: "guide",
        newStatus: "IN_PROGRESS",
        response: "Looks solid — refine DSCR row before submitting.",
      });
    }

    for (let idx = 5; idx < 8; idx++) {
      const aspId = aspirantIds[idx];
      const rel = sim.tables.relationships.find((r) => r.aspirant_id === aspId)!;
      const smeId = String(rel.sme_id);
      await createMentorInitiatedConsultation(client, smeActors.get(smeId)!, {
        aspirantId: aspId,
        mentorRole: "sme",
        subject: `Proactive SME Check-in ${idx + 1}`,
        message: "Reviewing your compliance checklist this week.",
        priority: "MEDIUM",
        category: "COMPLIANCE",
      });
    }

    for (let idx = 14; idx < 18; idx++) {
      const aspId = aspirantIds[idx];
      await createAspirantConsultation(client, aspirantActors.get(aspId)!, {
        subject: `Fresh Question ${idx + 1}`,
        message: "Checking machinery vendor quote eligibility.",
        priority: "LOW",
        category: "GENERAL",
        targetRole: "guide",
      });
    }

    for (let idx = 18; idx < 20; idx++) {
      const aspId = aspirantIds[idx];
      const t = await createAspirantConsultation(client, aspirantActors.get(aspId)!, {
        subject: `Resolved Case ${idx + 1}`,
        message: "Need Udyam confirmation.",
        priority: "LOW",
        category: "GENERAL",
        targetRole: "guide",
      });
      await mentorRespondConsultation(client, guideActors.get(String(t.assigned_guide_id))!, t.id, {
        mentorRole: "guide",
        newStatus: "RESOLVED",
        response: "Udyam verified and completed!",
      });
    }

    // Journey Milestones (including cashew export + loan sanction + 3 soft-deletable milestones)
    const createdJourneyEventIds: string[] = [];
    const eCashew = await addJourneyEvent(client, aspirantActors.get(aspirantIds[0])!, {
      aspirantId: aspirantIds[0],
      actorRole: "aspirant",
      eventType: "manual_milestone",
      title: "Received Rs 45 Lakh PMFME Loan Sanction for W240 Cashew Export Line",
      description: "Indian Bank sanctioned subsidy-linked loan for Panruti cashew vacuum line. Call 9840010001.",
    });
    createdJourneyEventIds.push(eCashew.id);

    for (let idx = 1; idx < 12; idx++) {
      const aspId = aspirantIds[idx];
      const ev = await addJourneyEvent(client, aspirantActors.get(aspId)!, {
        aspirantId: aspId,
        actorRole: "aspirant",
        eventType: "manual_milestone",
        title: `Milestone ${idx + 1} Completed`,
        description: `Completed statutory and vendor readiness step ${idx + 1}.`,
      });
      createdJourneyEventIds.push(ev.id);
    }

    // Schemes Released (10 released across asp-01..10: 3 Approved, 3 Applied, 4 Recommended)
    for (let idx = 0; idx < 10; idx++) {
      const aspId = aspirantIds[idx];
      const rel = sim.tables.relationships.find((r) => r.aspirant_id === aspId)!;
      const guideId = String(rel.guide_id);
      const schemeId = `SCH-SIM-${String((idx % 3) + 1).padStart(2, "0")}`;
      const released = await releaseSchemeToAspirant(client, guideActors.get(guideId)!, {
        aspirantId: aspId,
        schemeId,
        recommendation: "Strong sector & eligibility match.",
      });
      const storedRel = sim.tables.scheme_releases.find((r) => r.id === released.id)!;
      storedRel.application_stage = idx < 3 ? "Approved" : idx < 6 ? "Applied" : "Recommended";
    }

    // Case Vault Uploads (6 PDFs via REAL uploadCaseDocument), 1-on-1 Sessions (4 completed, 3 FEELING_STUCK with PII in title), Actions, Private Briefs & Confidential Complaints
    const uploadedDocRefs: Array<{ aspId: string; docId: string; storagePath: string }> = [];
    for (let idx = 0; idx < 6; idx++) {
      const aspId = aspirantIds[idx];
      const doc = await uploadCaseDocument(client, aspirantActors.get(aspId)!, aspId, {
        filename: `DPR_v1_${idx + 1}.pdf`,
        mimeType: "application/pdf",
        category: "DPR",
        fileBytes: makeValidPdfBytes(`venture-${idx + 1}`),
      });
      uploadedDocRefs.push({ aspId, docId: doc.id, storagePath: doc.storage_path });
    }

    for (let idx = 0; idx < 4; idx++) {
      const aspId = aspirantIds[idx];
      const rel = sim.tables.relationships.find((r) => r.aspirant_id === aspId)!;
      const guideActor = guideActors.get(String(rel.guide_id))!;
      const sess = await scheduleMentorshipSession(client, guideActor, aspId, {
        title: idx === 1 ? "Call Founder +919998887776 / founder.leak@example.com" : `Strategy Review ${idx + 1}`,
        scheduled_for: new Date(Date.now() - 24 * 3600_000).toISOString(),
        duration_minutes: 45,
        mode: "GOOGLE_MEET",
      });
      await completeSessionWrapUp(client, guideActor, aspId, sess.id, {
        discussed: "Reviewed DPR and quotation breakdown.",
        decisions: "Target PMFME / NEEDS bank submission.",
        next_steps: "Upload revised financials.",
      });
      if (idx >= 1) {
        await submitSessionPulse(client, aspirantActors.get(aspId)!, aspId, sess.id, {
          pulse: "FEELING_STUCK",
          note: "Bank branch asked for collateral despite CGTMSE.",
        });
      }
    }

    await createCaseActionItem(client, guideActors.get(String(sim.tables.relationships[0].guide_id))!, aspirantIds[0], {
      title: "Submit APEDA Export Registration",
      owner_role: "aspirant",
      due_date: "2024-01-15", // Overdue!
      priority: "HIGH",
    });

    // Seed strict privacy secrets that MUST NEVER leak into ANY Hermes response
    await updateCaseMentorBrief(client, adminActor, aspirantIds[0], {
      handover_notes: "SUPER_SECRET_MENTOR_HANDOVER_DO_NOT_LEAK",
      sme_referral_domain: "Export Legal — reach admin@internal.gov or +919112233445",
      sme_referral_status: "REQUESTED",
    });
    await submitGuideComplaint(client, {
      aspirantId: aspirantIds[0],
      guideId: guideIds[1],
      reason: "OTHER",
      details: "CONFIDENTIAL_COMPLAINT_NARRATIVE_NEVER_EXPOSE_999",
    });
    await createCaseMessage(client, smeActors.get(smeIds[0])!, {
      aspirantId: aspirantIds[0],
      authorRole: "sme",
      title: "Internal Only Risk",
      message: "PRIVATE_MENTOR_ADVISORY_NOTE_NEVER_EXPOSE_888",
      isPrivateMentorNote: true,
    });

    // =========================================================================
    // SNAPSHOT #1: CAPTURE EXACT PRE-CHURN BASELINE (ALL HERMES TOOLS + AREA 15)
    // =========================================================================
    const [
      ov1,
      att1,
      wl1,
      backlog1,
      overdue1,
      wf1,
      distress1,
      quant1,
      market1,
      synergy1,
      outcomes1,
      tel1,
    ] = await Promise.all([
      getHermesOverview(client),
      listAspirantsNeedingAttention(client),
      getMentorWorkloadSummary(client),
      getConsultationBacklog(client),
      getOverdueConsultationExcerpts(client, 48),
      getSanitizedWorkflowSignalsForHermes(client),
      getDistressAndSufferingIndex(client),
      getQuantAnalyticsAndStandouts(client),
      matchMarketOpportunity(client, {
        opportunity: "Global cashew export demand",
        keywords: ["cashew", "nuts", "roasting", "packaging", "export"],
      }),
      findEcosystemSynergies(client, { person_id: aspirantIds[1] }),
      searchJourneyAndOutcomes(client, { query: "loan cashew" }),
      getGrafanaTelemetry(client, "ALL"),
    ]);

    expect(ov1.counts.active_aspirants).toBe(40);
    expect(ov1.counts.active_guides_nda_verified).toBe(9);
    expect(ov1.counts.active_smes_nda_verified).toBe(9);
    expect(ov1.counts.total_unique_active_users).toBe(58); // 40 + 9 + 9 active NDA (2 pending_nda excluded)
    expect(ov1.counts.unassigned_guide_aspirants).toBe(8);
    expect(ov1.counts.unassigned_sme_aspirants).toBe(20);
    expect(ov1.counts.open_consultations).toBe(18);
    expect(ov1.counts.active_schemes_catalogue).toBe(10);
    expect(ov1.counts.released_scheme_recommendations).toBe(10);
    expect(ov1.distributions.aspirants_by_gender.Female).toBe(16);
    expect(ov1.distributions.aspirants_by_gender.Male).toBe(24);
    expect(ov1.distributions.aspirants_by_social_category.SC).toBe(8);
    expect(ov1.distributions.aspirants_by_social_category.ST).toBe(4);
    expect(ov1.mentor_interaction_stats.guides_who_interacted_count).toBeGreaterThanOrEqual(5);
    expect(ov1.mentor_interaction_stats.smes_who_interacted_count).toBeGreaterThanOrEqual(3);
    expect(overdue1.overdue_count).toBe(6);
    expect(wf1.summary.private_vault_documents_total).toBe(6);
    expect(wf1.summary.feeling_stuck_early_warnings).toBe(3);
    expect(tel1.gauges.guide_coverage_pct).toBe(80); // 32 / 40
    expect(tel1.gauges.sme_coverage_pct).toBe(50); // 20 / 40
    expect(tel1.it_telemetry.governance_health.pending_nda_grants).toBe(2);
    expect(tel1.case_hub_telemetry.total_vault_documents).toBe(6);
    expect(market1.direct_suppliers.some((s) => s.aspirant_id === aspirantIds[0])).toBe(true);
    expect(market1.potential_internal_demand.some((b) => b.aspirant_id === aspirantIds[1])).toBe(true);
    expect(synergy1.proven_peer_mentors.some((p) => p.aspirant_id === aspirantIds[0])).toBe(true);
    expect(outcomes1.funding_outcomes.approved_count).toBe(3);
    expect(quant1.standout_successes[0].id).toBe(aspirantIds[0]);

    // STRICT ZERO-LEAK PRIVACY CHECK ON SNAPSHOT #1 ACROSS ALL HERMES OUTPUTS!
    const allHermesSnap1 = JSON.stringify({
      ov1,
      att1,
      wl1,
      backlog1,
      overdue1,
      wf1,
      distress1,
      quant1,
      market1,
      synergy1,
      outcomes1,
    });
    expect(allHermesSnap1).not.toContain("SUPER_SECRET_MENTOR_HANDOVER_DO_NOT_LEAK");
    expect(allHermesSnap1).not.toContain("CONFIDENTIAL_COMPLAINT_NARRATIVE_NEVER_EXPOSE_999");
    expect(allHermesSnap1).not.toContain("PRIVATE_MENTOR_ADVISORY_NOTE_NEVER_EXPOSE_888");
    expect(allHermesSnap1).not.toContain("secret.asp.1@fulcrum-sim.test");
    expect(allHermesSnap1).not.toContain("9840123456");
    expect(allHermesSnap1).not.toContain("9998887776");
    expect(allHermesSnap1).not.toContain("founder.leak@example.com");
    expect(allHermesSnap1).not.toContain("admin@internal.gov");
    expect(allHermesSnap1).not.toContain("9112233445");
    expect(allHermesSnap1).not.toContain("PRIVATE_RED_FLAG_");
    expect(allHermesSnap1).not.toContain("PRIVATE_PANEL_NUANCE_");
    expect(allHermesSnap1).toContain("[redacted-phone]");
    expect(allHermesSnap1).toContain("[redacted-email]");

    // =========================================================================
    // WAVE 2: HEAVY DYNAMIC CHURN (ADD, SUSPEND, ARCHIVE, COI, RESOLVE, DELETE,
    //         AND HERMES AI DRAFT-QUEUE + BATCH APPROVAL!)
    // =========================================================================
    // 1. Add 4 brand-new Aspirants (2 Female Chennai, 2 Male Madurai -> unassigned!)
    const newAspIds: string[] = [];
    for (let k = 41; k <= 44; k++) {
      const id = makeUuid("10000000", k);
      newAspIds.push(id);
      const isFemale = k <= 42;
      const district = isFemale ? "Chennai" : "Madurai";
      sim.tables.profiles.push({
        id,
        email: `secret.asp.${k}@fulcrum-sim.test`,
        full_name: `New Wave Founder ${k}`,
        role: "aspirant",
        phone: `+9198400${10000 + k}`,
        district,
        state: "Tamil Nadu",
        is_active: true,
        account_status: "ACTIVE",
        legal_hold: false,
        created_at: new Date().toISOString(),
        profile_data: {
          personal: { gender: isFemale ? "Female" : "Male", social_category: "OBC" },
          demographics: { district, state: "Tamil Nadu", is_udyam_registered: true },
          business: {
            business_name: `${district} Growth Wave ${k}`,
            sector: "Food Processing & Agribusiness",
            stage: "Ideation / R&D",
            quantum_range: "Rs 10L - Rs 25L",
          },
        },
      });
      sim.tables.user_roles.push({ id: crypto.randomUUID(), user_id: id, role: "aspirant", status: "active" });
      sim.tables.relationships.push({
        id: crypto.randomUUID(),
        aspirant_id: id,
        guide_id: null,
        guide_ids: [],
        sme_id: null,
        sme_ids: [],
        status: "active",
      });
    }

    // 2. Suspend 2 active Aspirants (asp-10 has overdue ticket #2 + released scheme #10 + Guide; asp-11 has overdue ticket #3 + Guide)
    await suspendAccount(client, ADMIN_ID, aspirantIds[9], "Temporary KYC review pause");
    await suspendAccount(client, ADMIN_ID, aspirantIds[10], "Founder requested 30-day pause");

    // 3. Archive 2 active Aspirants (asp-12 has overdue ticket #4 + Guide; asp-13 has overdue ticket #5 + Guide)
    await archiveAccount(client, ADMIN_ID, aspirantIds[11], "Venture closed voluntarily");
    await archiveAccount(client, ADMIN_ID, aspirantIds[12], "Relocated out of state");

    // 4. Archive 1 active Guide (guide-01, mentoring 4 active Aspirants: asp-05..08!)
    await archiveAccount(client, ADMIN_ID, guideIds[0], "Mentor retired from panel");

    // 5. Activate the pending_nda Guide (guide-10 -> completes NDA!)
    const g10Role = sim.tables.user_roles.find((r) => r.user_id === guideIds[9] && r.role === "guide")!;
    g10Role.status = "active";
    sim.tables.legal_acceptances.push({
      id: crypto.randomUUID(),
      user_id: guideIds[9],
      doc_type: "nda_guide",
      doc_version: "1.0.0",
      accepted_at: new Date().toISOString(),
    });

    // 6. COI-recuse sme-01 on asp-02 -> must vanish from SME candidates for asp-02 & increment Area 15 open_coi_reviews
    await declareSmeConflict(client, smeIds[0], {
      aspirantId: aspirantIds[1],
      hasConflict: true,
      conflictDetails: "Advisor to competing Chennai nutrition bar brand.",
    });

    // 7. Resolve remaining 2 overdue tickets (asp-09's overdue[0] and asp-14's overdue[5]):
    //    Wait — let's resolve overdue[0], and on overdue[5] post a Directorate Intervention Note + Nudge Mentor twice (test 6h dedup!)
    await updateConsultationLifecycle(client, adminActor, overdueTicketIds[0], {
      action: "resolve",
      note: "Resolved during Directorate triage.",
    });
    await postDirectorateInterventionNote(client, adminActor, overdueTicketIds[5], {
      note: "Directorate stepping in: scheduling a joint bank-readiness call this Friday.",
    });
    const nudge1 = await nudgeAssignedMentorForTicket(client, adminActor, overdueTicketIds[5]);
    const nudge2 = await nudgeAssignedMentorForTicket(client, adminActor, overdueTicketIds[5]);
    expect(nudge1.already_nudged).toBe(false);
    expect(nudge1.nudged).toBe(true);
    expect(nudge2.already_nudged).toBe(true);
    expect(nudge2.nudged).toBe(false);

    // 8. Delete 2 Case Vault documents (real deleteCaseDocument), soft-delete 3 Journey events, withdraw 1 released scheme
    await deleteCaseDocument(client, adminActor, uploadedDocRefs[4].aspId, uploadedDocRefs[4].docId);
    await deleteCaseDocument(client, adminActor, uploadedDocRefs[5].aspId, uploadedDocRefs[5].docId);
    await softDeleteJourneyEvent(client, adminActor, createdJourneyEventIds[9]);
    await softDeleteJourneyEvent(client, adminActor, createdJourneyEventIds[10]);
    await softDeleteJourneyEvent(client, adminActor, createdJourneyEventIds[11]);
    await withdrawSchemeRelease(client, adminActor, {
      aspirantId: aspirantIds[8],
      schemeId: "SCH-SIM-03",
    });

    // 9. HERMES AI AGENT ROLE: Auto-generate Morning Queue + Propose ASSIGN_GUIDE & DRAFT_SCHEME + Batch Approve + 2-Admin Race!
    const morningDrafts = await generateDeterministicMorningQueue(client);
    expect(morningDrafts.generated_at).toBeTruthy();

    const propAssign = await proposeHermesAdminAction(
      client,
      {
        action_type: "ASSIGN_GUIDE",
        title: "Assign newly NDA-verified Guide 10 to Chennai Founder 41",
        rationale: "Chennai sector & district match with 0 current caseload.",
        confidence_score: 94,
        priority: "HIGH",
        payload: { aspirant_id: newAspIds[0], mentor_id: guideIds[9], mentor_role: "guide" },
      },
      "hermes_mcp"
    );
    const propScheme = await proposeHermesAdminAction(
      client,
      {
        action_type: "DRAFT_SCHEME",
        title: "Tamil Nadu Cashew Export Promotion Subsidy 2026",
        rationale: "Discovered via Scrapling from official msmeonline.tn.gov.in circular.",
        confidence_score: 91,
        priority: "MEDIUM",
        payload: {
          name: "Tamil Nadu Cashew Export Promotion Subsidy 2026",
          agency: "TN Agro & Export Directorate",
          scheme_type: "Tamil Nadu State",
          category_type: "Subsidy",
          amount: "Up to Rs 35 Lakhs (25% export capex subsidy)",
          state_scope: "Tamil Nadu",
          sectors: ["Food Processing & Agribusiness"],
        },
      },
      "hermes_mcp"
    );

    const batchRes = await batchApproveHermesProposals(client, adminActor, [
      propAssign.proposal.id,
      propScheme.proposal.id,
    ]);
    expect(batchRes.approved_count).toBe(2);
    expect(batchRes.failed_count).toBe(0);

    // 2nd Concurrent Admin trying to re-approve the already-processed card MUST get 409!
    await expect(approveHermesProposal(client, adminActor, propAssign.proposal.id)).rejects.toMatchObject({
      status: 409,
      code: "PROPOSAL_ALREADY_PROCESSED",
    });

    // =========================================================================
    // SNAPSHOT #2: EXACT VALUE-DRIFT PROOF ACROSS ALL HERMES TOOLS & AREA 15!
    // =========================================================================
    const [ov2, overdue2, wf2, distress2, schemes2, smeCandsAsp2, guideCandsAsp5, tel2, solo2] = await Promise.all([
      getHermesOverview(client),
      getOverdueConsultationExcerpts(client, 48),
      getSanitizedWorkflowSignalsForHermes(client),
      getDistressAndSufferingIndex(client),
      searchSchemesCatalogue(client, { query: "Cashew Export Promotion" }),
      findMentorCandidatesForAspirant(client, aspirantIds[1], "sme"),
      findMentorCandidatesForAspirant(client, aspirantIds[4], "guide"),
      getGrafanaTelemetry(client, "ALL"),
      getSoloAdminActionSummary(client),
    ]);

    // 1. Exact User Counts After +4 Added, -2 Suspended, -2 Archived, -1 Archived Guide, +1 Activated NDA Guide:
    expect(ov2.counts.active_aspirants).toBe(40); // 40 + 4 - 4 = 40
    expect(ov2.counts.active_guides_nda_verified).toBe(9); // 9 - 1 (archived) + 1 (guide-10 NDA) = 9
    expect(ov2.counts.active_smes_nda_verified).toBe(9);
    expect(ov2.counts.total_unique_active_users).toBe(58);
    expect(tel2.it_telemetry.governance_health.pending_nda_grants).toBe(1); // Dropped 2 -> 1!

    // 2. Exact Gender Delta: 4 removed aspirants (asp-10..13) were ALL Female (i<=16), +2 new Female (asp-41..42) -> 16 - 4 + 2 = 14 Female; Male 24 + 2 = 26!
    expect(ov2.distributions.aspirants_by_gender.Female).toBe(14);
    expect(ov2.distributions.aspirants_by_gender.Male).toBe(26);

    // 3. Exact Unassigned Guide Delta:
    //    Started 8 unassigned + 4 new unassigned + 4 orphaned by archived guide-01 - 1 assigned by Hermes batch approve = 15 unassigned!
    expect(ov2.counts.unassigned_guide_aspirants).toBe(15);
    expect(tel2.gauges.guide_coverage_pct).toBe(Math.round(((40 - 15) / 40) * 100)); // 63%!

    // 4. Exact Open & Overdue Consultation Delta (ZERO ghost tickets from suspended/archived asp-10..13!):
    //    Started 18 open -> 4 suspended/archived aspirants' overdue tickets vanished (-4) -> 1 resolved (-1) = 13 open!
    //    Overdue >48h: started 6 -> 4 vanished (suspended/archived) - 1 resolved - 1 unblocked by Directorate Intervention Note = 0 stalled!
    //    AND verify Directorate Intervention NEVER contaminated last_mentor_response_at (Mentor SLA remains intact)!
    expect(ov2.counts.open_consultations).toBe(13);
    expect(overdue2.overdue_count).toBe(0);
    const intervenedRow = sim.tables.help_requests.find((r) => r.id === overdueTicketIds[5])!;
    expect(String(intervenedRow.admin_response || "")).toContain("[Directorate Intervention · Fulcrum Support]");
    expect(intervenedRow.last_mentor_response_at ?? null).toBeNull();

    // 5. Exact Scheme & Catalogue Delta:
    //    Catalogue grew 10 -> 11 via Hermes DRAFT_SCHEME batch approve!
    //    Released schemes dropped 10 -> 8 (-1 suspended asp-10, -1 withdrawn asp-09)!
    expect(ov2.counts.active_schemes_catalogue).toBe(11);
    expect(schemes2.schemes.some((s) => s.name === "Tamil Nadu Cashew Export Promotion Subsidy 2026")).toBe(true);
    expect(ov2.counts.released_scheme_recommendations).toBe(8);

    // 6. Exact Case Vault & Storage Cleanup Delta: 6 -> 4 docs!
    expect(wf2.summary.private_vault_documents_total).toBe(4);
    expect(tel2.case_hub_telemetry.total_vault_documents).toBe(4);
    expect(sim.removedPaths).toContain(uploadedDocRefs[4].storagePath);
    expect(sim.removedPaths).toContain(uploadedDocRefs[5].storagePath);

    // 7. Archived Guide & COI SME MUST NEVER appear as recommended candidates; Suspended/Archived Aspirants MUST NOT appear in Distress Index!
    expect(guideCandsAsp5?.candidates.some((c) => c.mentor_id === guideIds[0])).toBe(false);
    expect(guideCandsAsp5?.candidates.some((c) => c.mentor_id === guideIds[9])).toBe(true); // Newly NDA-verified guide-10 IS eligible!
    expect(smeCandsAsp2?.candidates.some((c) => c.mentor_id === smeIds[0])).toBe(false); // COI-recused SME blocked!
    expect(tel2.it_telemetry.governance_health.open_coi_reviews).toBeGreaterThanOrEqual(1);
    expect(distress2.ranked_cases.some((c) => c.aspirant_id === aspirantIds[9])).toBe(false); // Suspended asp-10 excluded
    expect(distress2.ranked_cases.some((c) => c.aspirant_id === aspirantIds[11])).toBe(false); // Archived asp-12 excluded
    expect(solo2.unassigned_guides).toBe(15);
    expect(solo2.overdue_chats_48h).toBe(0);
    expect(solo2.pending_ndas).toBe(1);

    // =========================================================================
    // WAVE 3: RESUME SUSPENDED (asp-10) & RESTORE ARCHIVED (asp-12) -> EXACT BOUNCE-BACK PROOF!
    // =========================================================================
    // Strict state-machine check: restoreAccount MUST reject TEMPORARILY_SUSPENDED (requires resumeAccount!)
    await expect(restoreAccount(client, ADMIN_ID, aspirantIds[9], "Wrong transition")).rejects.toMatchObject({
      status: 400,
      code: "INVALID_RESTORE",
    });

    await resumeAccount(client, ADMIN_ID, aspirantIds[9], "KYC verification completed — reactivating venture");
    const [ov3, overdue3, tel3] = await Promise.all([
      getHermesOverview(client),
      getOverdueConsultationExcerpts(client, 48),
      getGrafanaTelemetry(client, "ALL"),
    ]);
    expect(ov3.counts.active_aspirants).toBe(41); // 40 -> 41!
    expect(ov3.distributions.aspirants_by_gender.Female).toBe(15); // 14 -> 15!
    expect(ov3.counts.open_consultations).toBe(14); // asp-10's preserved ticket cleanly restored (13 -> 14)!
    expect(overdue3.overdue_count).toBe(1); // asp-10's 72h overdue ticket cleanly back on radar (0 -> 1)!
    expect(overdue3.items[0].id).toBe(overdueTicketIds[1]);
    expect(ov3.counts.released_scheme_recommendations).toBe(9); // asp-10's preserved scheme cleanly back (8 -> 9)!
    expect(tel3.gauges.guide_coverage_pct).toBe(Math.round(((41 - 15) / 41) * 100));

    // Also restore an ARCHIVED account (asp-12) -> jumps 41 -> 42!
    await restoreAccount(client, ADMIN_ID, aspirantIds[11], "Venture re-incorporated in Tamil Nadu");
    const ov4 = await getHermesOverview(client);
    expect(ov4.counts.active_aspirants).toBe(42);
    expect(ov4.distributions.aspirants_by_gender.Female).toBe(16);
  });

  it("ACT B — Cybersecurity Hardening, Fault-Injected Storage Chaos & 100-Request Concurrent Worker Stress Flood", async () => {
    const { sim, client, adminActor, aspirantIds, aspirantActors, guideIds, guideActors } = seed60UserEcosystem();
    await assignGuide(client, { aspirantId: aspirantIds[0], guideId: guideIds[0], adminId: ADMIN_ID });

    // 1. OWASP CSV FORMULA INJECTION DEFENSE (aspirantIds[3] has '=HYPERLINK(...)' & '+CMD|calc')
    const csvExport = await buildSanitizedExport(client, "aspirants", "csv");
    expect(csvExport.contentType).toContain("text/csv");
    expect(csvExport.body).toContain("'+CMD|calc");
    expect(csvExport.body).toContain(`"'=HYPERLINK(""https://evil.test"",""Pwn"")"`);
    // Ensure raw un-prefixed formula does NOT appear at start of any CSV cell
    expect(csvExport.body).not.toContain(",=HYPERLINK");
    expect(csvExport.body).not.toContain(",+CMD|calc");

    // 2. CHAOS FAULT INJECTION — uploadCaseDocument DB Commit Failure MUST Roll Back Storage Blob (ZERO Orphans!)
    const storageBefore = sim.storedObjects.size;
    sim.injectFault({ table: "profiles", op: "update", message: "Simulated Postgres Timeout", once: true });
    await expect(
      uploadCaseDocument(client, aspirantActors.get(aspirantIds[0])!, aspirantIds[0], {
        filename: "Orphan_Test_DPR.pdf",
        mimeType: "application/pdf",
        category: "DPR",
        fileBytes: makeValidPdfBytes("orphan-rollback"),
      })
    ).rejects.toMatchObject({ status: 500, code: "WORKFLOW_SAVE_FAILED" });
    // Storage size unchanged & rollback remove() was invoked!
    expect(sim.storedObjects.size).toBe(storageBefore);
    expect(sim.removedPaths.some((p) => p.includes("Orphan_Test_DPR.pdf"))).toBe(true);

    // 3. CHAOS FAULT INJECTION — deleteCaseDocument DB Commit Failure MUST Preserve Live Storage Blob (ZERO Broken Pointers!)
    const goodDoc = await uploadCaseDocument(client, aspirantActors.get(aspirantIds[0])!, aspirantIds[0], {
      filename: "Protected_DPR.pdf",
      mimeType: "application/pdf",
      category: "DPR",
      fileBytes: makeValidPdfBytes("db-first-delete"),
    });
    sim.injectFault({ table: "profiles", op: "update", message: "Simulated DB Lock During Delete", once: true });
    await expect(deleteCaseDocument(client, adminActor, aspirantIds[0], goodDoc.id)).rejects.toMatchObject({
      status: 500,
      code: "WORKFLOW_SAVE_FAILED",
    });
    expect(sim.storedObjects.has(`case-documents/${goodDoc.storage_path}`)).toBe(true);

    // 4. STATE MACHINE INTEGRITY — Completed 1-on-1 Session CANNOT be reverted to CANCELLED/CONFIRMED (409!)
    const sess = await scheduleMentorshipSession(client, guideActors.get(guideIds[0])!, aspirantIds[0], {
      title: "Final Sanction Call",
      scheduled_for: new Date().toISOString(),
      duration_minutes: 30,
      mode: "PHONE",
    });
    await completeSessionWrapUp(client, guideActors.get(guideIds[0])!, aspirantIds[0], sess.id, {
      discussed: "Loan approved",
      decisions: "Disbursement initiated",
      next_steps: "Track machinery delivery",
    });
    await expect(
      confirmOrCancelSession(client, adminActor, aspirantIds[0], sess.id, "CANCELLED")
    ).rejects.toMatchObject({ status: 409, code: "SESSION_ALREADY_COMPLETED" });

    // 5. P0 SIGNUP SECURITY — Public signup targeting Sole Admin email MUST be rejected 403 BEFORE touching Supabase!
    const testEnv: WorkerEnv = {
      SUPABASE_URL: "https://unit-test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SECRET_KEY: "sb_secret_test",
      HERMES_READ_KEY: "fulcrum-60user-chaos-secret-key-999888777",
      SOLE_ADMIN_EMAIL: "fulcrumindia1@gmail.com",
      APP_ENV: "production",
      APP_BASE_URL: "https://fulcrum-3-version.fulcrumindia1.workers.dev",
    };

    const adminSignupAttack = await app.fetch(
      new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "FULCRUMINDIA1@GMAIL.COM",
          password: "AttackPassword123!",
          full_name: "Impersonator",
          phone: "9876543210",
          district: "Chennai",
          state: "Tamil Nadu",
        }),
      }),
      testEnv
    );
    expect(adminSignupAttack.status).toBe(403);
    const attackBody = (await adminSignupAttack.json()) as { error?: { code?: string } };
    expect(attackBody.error?.code).toBe("SOLE_ADMIN_EMAIL_RESERVED");

    // 6. 100 CONCURRENT WORKER HTTP FLOOD (Health, Valid MCP Discovery/ToolsList, Invalid Keys, Forged Admin Routes, CORS Check)
    const requests: Array<Promise<{ kind: string; status: number }>> = [];
    for (let i = 0; i < 100; i++) {
      if (i % 5 === 0) {
        // Valid MCP tools/list (20 calls)
        requests.push(
          app
            .fetch(
              new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/mcp/hermes", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${testEnv.HERMES_READ_KEY}`,
                },
                body: JSON.stringify({ jsonrpc: "2.0", id: i, method: "tools/list" }),
              }),
              testEnv
            )
            .then((r) => ({ kind: "mcp_valid", status: r.status }))
        );
      } else if (i % 5 === 1) {
        // Brute-force / timing-attack wrong MCP keys (20 calls -> 401)
        requests.push(
          app
            .fetch(
              new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/mcp/hermes", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer wrong-key-${i}`,
                },
                body: JSON.stringify({ jsonrpc: "2.0", id: i, method: "tools/list" }),
              }),
              testEnv
            )
            .then((r) => ({ kind: "mcp_bad_key", status: r.status }))
        );
      } else if (i % 5 === 2) {
        // Unauthenticated Admin Analytics / Hermes Dashboard probes (20 calls -> 401)
        requests.push(
          app
            .fetch(
              new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/hermes/status", {
                method: "GET",
              }),
              testEnv
            )
            .then((r) => ({ kind: "unauth_admin", status: r.status }))
        );
      } else if (i % 5 === 3) {
        // Unknown / forbidden write tool via valid MCP key (20 calls -> 404)
        requests.push(
          app
            .fetch(
              new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/mcp/hermes", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${testEnv.HERMES_READ_KEY}`,
                },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: i,
                  method: "tools/call",
                  params: { name: "delete_all_users", arguments: {} },
                }),
              }),
              testEnv
            )
            .then((r) => ({ kind: "mcp_unknown_tool", status: r.status }))
        );
      } else {
        // Health endpoint with forged localhost origin in production mode (20 calls -> 200, NO localhost ACAO!)
        requests.push(
          app
            .fetch(
              new Request("https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/health", {
                method: "GET",
                headers: { Origin: "http://localhost:9999" },
              }),
              testEnv
            )
            .then((r) => {
              expect(r.headers.get("Access-Control-Allow-Origin")).not.toBe("http://localhost:9999");
              return { kind: "health_cors", status: r.status };
            })
        );
      }
    }

    const floodResults = await Promise.all(requests);
    expect(floodResults).toHaveLength(100);
    expect(floodResults.filter((r) => r.kind === "mcp_valid").every((r) => r.status === 200)).toBe(true);
    expect(floodResults.filter((r) => r.kind === "mcp_bad_key").every((r) => r.status === 401)).toBe(true);
    expect(floodResults.filter((r) => r.kind === "unauth_admin").every((r) => r.status === 401)).toBe(true);
    expect(floodResults.filter((r) => r.kind === "mcp_unknown_tool").every((r) => r.status === 404)).toBe(true);
    expect(floodResults.filter((r) => r.kind === "health_cors").every((r) => r.status === 200)).toBe(true);
    expect(floodResults.some((r) => r.status >= 500)).toBe(false);
  });
});
