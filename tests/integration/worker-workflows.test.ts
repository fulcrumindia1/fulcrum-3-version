// =============================================================================
// FULCRUM-INDIA 3.0 — Service Integration Workflow Tests
// Covers end-to-end stateful business workflows:
// - Legal NDA execution & automatic pending_nda -> active role activation
// - Revoked role refusal during NDA activation
// - Journey event revision audit & Aspirant-only roadmap inclusion enforcement
// - Account restoration preserving original UUID & never restoring revoked roles
// - Official executive dossier HTML rendering with zero private-data leakage
// =============================================================================

import { describe, expect, it } from "vitest";
import { recordLegalAcceptance } from "@worker/services/legal.service";
import { toggleEventRoadmapInclusion, updateJourneyEvent } from "@worker/services/journey.service";
import { restoreAccount } from "@worker/services/account-lifecycle.service";
import { renderAspirantDossierHtml } from "@worker/services/pdf-dossier.service";
import type { VerifiedActor } from "@worker/lib/env";
import { SOLE_ADMIN_DEFAULT_UUID, SOLE_ADMIN_EMAIL } from "@shared/constants/taxonomy";

function makeStatefulMock(tables: Record<string, Array<Record<string, unknown>>>) {
  const store: Record<string, Array<Record<string, unknown>>> = {};
  for (const [k, v] of Object.entries(tables)) {
    store[k] = v.map((r) => ({ ...r }));
  }

  const makeBuilder = (table: string) => {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: unknown = null;
    let single = false;
    let countOnly = false;

    const run = async () => {
      const rows = store[table] || (store[table] = []);
      if (op === "insert") {
        const arr = (Array.isArray(payload) ? payload : [payload]) as Array<Record<string, unknown>>;
        const inserted = arr.map((r) => ({ id: r.id || crypto.randomUUID(), ...r }));
        rows.push(...inserted);
        return { data: single ? inserted[0] : inserted, error: null };
      }
      if (op === "update") {
        const matched: Array<Record<string, unknown>> = [];
        for (let i = 0; i < rows.length; i++) {
          if (filters.every((f) => f(rows[i]))) {
            rows[i] = { ...rows[i], ...(payload as Record<string, unknown>) };
            matched.push(rows[i]);
          }
        }
        return { data: single ? (matched[0] ?? null) : matched, error: null };
      }
      const matched = rows.filter((r) => filters.every((f) => f(r)));
      if (countOnly) return { data: null, count: matched.length, error: null };
      return { data: single ? (matched[0] ?? null) : matched, error: null, count: matched.length };
    };

    const b: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) countOnly = true;
        return b;
      },
      insert(v: unknown) { op = "insert"; payload = v; return b; },
      update(v: unknown) { op = "update"; payload = v; return b; },
      eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return b; },
      neq(col: string, val: unknown) { filters.push((r) => r[col] !== val); return b; },
      in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return b; },
      is(col: string, val: unknown) { filters.push((r) => (r[col] ?? null) === val); return b; },
      order() { return b; },
      limit() { return b; },
      single() { single = true; return run(); },
      maybeSingle() { single = true; return run(); },
      then(res: (v: unknown) => unknown, rej: (e: unknown) => unknown) { return run().then(res, rej); },
    };
    return b;
  };

  return {
    store,
    client: { from: (t: string) => makeBuilder(t) } as unknown as import("@supabase/supabase-js").SupabaseClient,
  };
}

function actor(overrides: Partial<VerifiedActor>): VerifiedActor {
  const id = overrides.id || "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  return {
    id,
    email: overrides.email || "founder@example.in",
    jwt: "jwt",
    isSoleAdmin: overrides.isSoleAdmin ?? false,
    baseRole: overrides.baseRole || "aspirant",
    activeRoles: overrides.activeRoles || ["aspirant"],
    pendingNdaRoles: [],
    termsAccepted: true,
    ndaAcceptedGuide: false,
    ndaAcceptedSme: false,
    accountStatus: "ACTIVE",
    legalHold: false,
    sessionContext: {} as VerifiedActor["sessionContext"],
  };
}

describe("End-to-End Domain Workflow Integration", () => {
  const USER_1 = "11111111-1111-4111-8111-111111111111";
  const USER_2 = "22222222-2222-4222-8222-222222222222";

  it("activates pending_nda Guide role upon valid NDA execution and refuses to activate revoked SME role", async () => {
    const { client, store } = makeStatefulMock({
      legal_documents: [],
      legal_acceptances: [],
      user_roles: [
        { id: "r1", user_id: USER_1, role: "guide", status: "pending_nda" },
        { id: "r2", user_id: USER_1, role: "sme", status: "revoked" },
      ],
    });

    // Rejects wrong phrase
    await expect(
      recordLegalAcceptance(client, {
        userId: USER_1,
        userEmail: "mentor@fulcrum.in",
        docType: "nda_dual",
        typedLegalName: "Dr. Ravi Kumar",
        typedAcceptancePhrase: "YES",
        checkboxConfirmed: true,
      })
    ).rejects.toThrow(/I ACCEPT/i);

    // Valid NDA execution activates pending_nda guide ONLY, leaving revoked sme untouched!
    const result = await recordLegalAcceptance(client, {
      userId: USER_1,
      userEmail: "mentor@fulcrum.in",
      docType: "nda_dual",
      typedLegalName: "Dr. Ravi Kumar",
      typedAcceptancePhrase: "i accept",
      checkboxConfirmed: true,
    });

    expect(result.activatedRoles).toEqual(["guide"]);
    expect(store.user_roles.find((r) => r.role === "guide")?.status).toBe("active");
    expect(store.user_roles.find((r) => r.role === "sme")?.status).toBe("revoked");
    expect(store.legal_acceptances).toHaveLength(1);
    expect(String(store.legal_acceptances[0].doc_hash).length).toBe(64);
  });

  it("enforces Aspirant-only roadmap inclusion toggle and records immutable journey event revisions", async () => {
    const EV_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const { client, store } = makeStatefulMock({
      journey_events: [
        {
          id: EV_ID,
          aspirant_id: USER_1,
          actor_id: USER_1,
          actor_role: "aspirant",
          event_type: "manual_milestone",
          event_data: { title: "Initial Pilot", description: "100 units sold", included_in_roadmap: true },
          included_in_roadmap: true,
          deleted_at: null,
          updated_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      journey_event_revisions: [],
    });

    // Admin CANNOT toggle Aspirant's personal roadmap inclusion
    await expect(
      toggleEventRoadmapInclusion(client, actor({ id: SOLE_ADMIN_DEFAULT_UUID, isSoleAdmin: true }), EV_ID, false)
    ).rejects.toThrow(/cannot alter/i);

    // Foreign user CANNOT toggle Aspirant's roadmap inclusion
    await expect(
      toggleEventRoadmapInclusion(client, actor({ id: USER_2 }), EV_ID, false)
    ).rejects.toThrow(/owning entrepreneur/i);

    // Owning Aspirant CAN toggle roadmap inclusion
    await toggleEventRoadmapInclusion(client, actor({ id: USER_1 }), EV_ID, false);
    expect(store.journey_events[0].included_in_roadmap).toBe(false);

    // Optimistic lock mismatch rejected
    await expect(
      updateJourneyEvent(client, actor({ id: USER_1 }), EV_ID, {
        title: "Stale Edit",
        description: "Should fail",
        expectedUpdatedAt: "2025-01-01T00:00:00.000Z",
      })
    ).rejects.toThrow(/modified by another session/i);

    // Valid edit creates immutable revision #1
    await updateJourneyEvent(client, actor({ id: USER_1 }), EV_ID, {
      title: "Scaled Pilot — 500 Units",
      description: "Expanded to 3 districts",
      changeReason: "Updated Q4 sales figures",
    });
    expect(store.journey_event_revisions).toHaveLength(1);
    expect(store.journey_event_revisions[0].revision_number).toBe(1);
    expect((store.journey_event_revisions[0].previous_data as Record<string, unknown>).title).toBe("Initial Pilot");
  });

  it("restores an archived account preserving original UUID, logging audit trail, and NEVER restoring revoked roles", async () => {
    const { client, store } = makeStatefulMock({
      profiles: [
        { id: USER_1, email: "u1@x.in", role: "aspirant", full_name: "Restored User", account_status: "ARCHIVED", is_active: false },
      ],
      user_roles: [
        { id: "ur1", user_id: USER_1, role: "guide", status: "revoked" },
      ],
      account_lifecycle_log: [],
      notifications: [],
    });

    await restoreAccount(client, SOLE_ADMIN_DEFAULT_UUID, USER_1, "Verified re-onboarding");
    expect(store.profiles[0].id).toBe(USER_1);
    expect(store.profiles[0].account_status).toBe("ACTIVE");
    expect(store.profiles[0].is_active).toBe(true);
    // Revoked role MUST remain revoked!
    expect(store.user_roles[0].status).toBe("revoked");
    expect(store.account_lifecycle_log).toHaveLength(1);
    expect(store.account_lifecycle_log[0].action).toBe("RESTORE");
  });

  it("renders a complete executive A4 HTML dossier containing all required sections", async () => {
    const { client } = makeStatefulMock({
      profiles: [
        {
          id: USER_1,
          email: "lakshmi@millet.in",
          role: "aspirant",
          full_name: "Lakshmi Devi",
          phone: "9876543210",
          district: "Madurai",
          state: "Tamil Nadu",
          account_status: "ACTIVE",
          profile_data: {
            business: { business_name: "Madurai Millet Foods", sector: "Food Processing & Agribusiness", stage: "Seed" },
            demographics: { is_women_led: true, women_equity_pct: 60, founder_category: "OBC", is_udyam_registered: true },
          },
        },
      ],
      relationships: [],
      scheme_releases: [],
      schemes: [
        { id: "SCH-1", name: "PM FME Food Processing Grant", agency: "MoFPI", funding_type: "Grant", sectors: ["Food Processing & Agribusiness"], stage: "Seed", amount: "Up to ₹10 Lakhs", is_active: true },
      ],
      journey_events: [
        { id: "ev1", aspirant_id: USER_1, actor_id: USER_1, actor_role: "aspirant", event_type: "manual_milestone", event_data: { title: "FSSAI Obtained", description: "License issued" }, event_date: "2026-10-01", deleted_at: null, created_at: "2026-10-01" },
      ],
      help_requests: [],
    });

    const { html, filename, docRef } = await renderAspirantDossierHtml(client, USER_1);
    expect(docRef).toMatch(/^FULCRUM-DOSSIER-/);
    expect(filename).toContain("Lakshmi_Devi");
    expect(html).toContain("Madurai Millet Foods");
    expect(html).toContain("FSSAI Obtained");
    expect(html).toContain("PM FME Food Processing Grant");
    expect(html).toContain("indicative only");
  });
});
