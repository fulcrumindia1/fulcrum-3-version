// =============================================================================
// FULCRUM-INDIA 3.0 — Hermes Read-Only MCP & Admin Intelligence Security Tests
// Verifies:
// 1. /api/v1/mcp/hermes fails closed (503) when HERMES_READ_KEY is unset
// 2. /api/v1/mcp/hermes rejects missing or invalid bearer tokens (401)
// 3. /api/v1/mcp/hermes initialize & tools/list succeed with valid key
// 4. ZERO write/delete/mutation tools exist on the MCP server
// 5. /api/v1/mcp/hermes rejects unknown tool invocations (-32601 / 404)
// 6. /api/v1/hermes/* blocks unauthenticated requests (401)
// =============================================================================

import { describe, expect, it } from "vitest";
import { app } from "@worker/index";
import type { WorkerEnv } from "../../src/worker/lib/env";

const BASE_ENV: WorkerEnv = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  SUPABASE_SECRET_KEY: "sb_secret_test",
  SOLE_ADMIN_EMAIL: "fulcrumindia1@gmail.com",
  SOLE_ADMIN_UUID: "616304b5-aef5-4cd0-88be-2fda7ddf7f88",
  APP_BASE_URL: "http://localhost:5173",
  HERMES_READ_KEY: "hermes-test-secret-readonly-key-32chars",
};

describe("Hermes Read-Only MCP Security Boundaries", () => {
  it("fails closed with 503 when HERMES_READ_KEY is not configured", async () => {
    const res = await app.request(
      "/api/v1/mcp/hermes",
      {
        method: "GET",
        headers: { Authorization: "Bearer anything" },
      },
      { ...BASE_ENV, HERMES_READ_KEY: "" }
    );
    expect(res.status).toBe(503);
    const json = (await res.json()) as { error?: { code?: string } };
    expect(json.error?.code).toBe("HERMES_NOT_CONFIGURED");
  });

  it("rejects missing Authorization header with 401", async () => {
    const res = await app.request("/api/v1/mcp/hermes", { method: "GET" }, BASE_ENV);
    expect(res.status).toBe(401);
  });

  it("rejects wrong HERMES_READ_KEY with 401", async () => {
    const res = await app.request(
      "/api/v1/mcp/hermes",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer wrong-key-attempt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      },
      BASE_ENV
    );
    expect(res.status).toBe(401);
  });

  it("responds to MCP initialize with strictly read-only server metadata", async () => {
    const res = await app.request(
      "/api/v1/mcp/hermes",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${BASE_ENV.HERMES_READ_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      },
      BASE_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { serverInfo: { name: string } } };
    expect(body.result.serverInfo.name).toBe("fulcrum-india-readonly-mcp");
  });

  it("exposes strictly read-only tools and ZERO mutation/delete/admin-write tools", async () => {
    const res = await app.request(
      "/api/v1/mcp/hermes",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${BASE_ENV.HERMES_READ_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      },
      BASE_ENV
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    const names = body.result.tools.map((t) => t.name);
    expect(names.length).toBe(21);

    const forbiddenWritePattern = /^(create|update|delete|assign|unassign|revoke|suspend|archive|send|write|mutate|drop|exec)/i;
    for (const name of names) {
      expect(name).not.toMatch(forbiddenWritePattern);
    }
    expect(names).toContain("find_mentor_candidates");
    expect(names).toContain("get_aspirant_scheme_matches");
    expect(names).toContain("get_monthly_institutional_report");
    expect(names).toContain("get_case_workflow_signals");
    expect(names).toContain("get_overdue_consultation_excerpts");
    expect(names).toContain("get_scheme_unlock_bottlenecks");
    expect(names).toContain("propose_admin_action");
    expect(names).toContain("search_fulcrum_people");
    expect(names).toContain("query_ventures_cohort");
    expect(names).toContain("get_distress_and_suffering_index");
    expect(names).toContain("search_schemes_catalogue");
    expect(names).toContain("match_market_opportunity");
    expect(names).toContain("find_ecosystem_synergies");
    expect(names).toContain("search_journey_and_outcomes");
    expect(names).toContain("get_quant_analytics_and_standouts");
  });

  it("rejects unknown/unauthorized tool calls with JSON-RPC -32601", async () => {
    const res = await app.request(
      "/api/v1/mcp/hermes",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${BASE_ENV.HERMES_READ_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "delete_all_users", arguments: {} },
        }),
      },
      BASE_ENV
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: number } };
    expect(body.error.code).toBe(-32601);
  });

  it("blocks unauthenticated callers on Admin Tab 14 & Tab 15 endpoints (/api/v1/hermes/*)", async () => {
    for (const path of [
      "/api/v1/hermes/status",
      "/api/v1/hermes/attention",
      "/api/v1/hermes/command-strip",
      "/api/v1/hermes/intervention-queue",
      "/api/v1/hermes/queue?status=PENDING",
      "/api/v1/hermes/monthly-report",
      "/api/v1/hermes/telemetry?range=30d",
      "/api/v1/hermes/export/aspirants?format=json",
    ]) {
      const res = await app.request(path, { method: "GET" }, BASE_ENV);
      expect(res.status).toBe(401);
    }
    for (const postPath of [
      "/api/v1/hermes/test-mcp",
      "/api/v1/hermes/intervene/00000000-0000-4000-8000-000000000001/note",
      "/api/v1/hermes/intervene/00000000-0000-4000-8000-000000000001/nudge",
      "/api/v1/hermes/queue/generate-drafts",
      "/api/v1/hermes/queue/batch-approve",
      "/api/v1/hermes/queue/00000000-0000-4000-8000-000000000001/approve",
      "/api/v1/hermes/queue/00000000-0000-4000-8000-000000000001/reject",
    ]) {
      const postRes = await app.request(
        postPath,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: "test" }) },
        BASE_ENV
      );
      expect(postRes.status).toBe(401);
    }
  });
});
