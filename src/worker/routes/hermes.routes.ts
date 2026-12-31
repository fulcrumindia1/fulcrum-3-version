// =============================================================================
// FULCRUM-INDIA 3.0 — Hermes AI Read-Only MCP Server & Admin Intelligence Routes
// 1. /api/v1/mcp/hermes : Streamable HTTP MCP (JSON-RPC 2.0) for Personal PC
//    NousResearch Hermes Agent, authenticated strictly via revocable
//    HERMES_READ_KEY (ZERO write tools, ZERO PII/complaints/photos).
// 2. /api/v1/hermes/*   : Sole-Admin-only dashboard API powering Admin Tab 14
//    (Attention Triage, Mentor Match Candidates, Monthly Report, Clean Exports).
// =============================================================================

import { Hono } from "hono";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, logAudit, ok } from "../lib/errors";
import { createAdminClient } from "../lib/supabase";
import { applyAuthRateLimit, requireAuth, requireSoleAdmin } from "../middleware/auth";
import {
  buildSanitizedExport,
  findMentorCandidatesForAspirant,
  getAspirantDossierForHermes,
  getAspirantSchemeIntelligence,
  getConsultationBacklog,
  getHermesOverview,
  getMentorWorkloadSummary,
  getMonthlyInstitutionalReport,
  HERMES_EXCLUDED_PRIVACY_CATEGORIES,
  listAspirantsNeedingAttention,
} from "../services/hermes.service";
import { getSanitizedWorkflowSignalsForHermes } from "../services/mentorship-workflows.service";
import { getGrafanaTelemetry, type TelemetryRange } from "../services/telemetry.service";

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const MCP_TOOLS = [
  {
    name: "get_institutional_overview",
    description: "Live sanitized institutional KPI counts and sector/district/stage distributions across active FULCRUM ventures.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_aspirants_needing_attention",
    description: "Lists active entrepreneurs requiring institutional attention (no Guide, profile <60%, consultations >48h, stalled Journey >14d, or ready for scheme release).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_unassigned_aspirants",
    description: "Lists all active entrepreneurs currently lacking an assigned Dedicated Guide.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_aspirant_dossier",
    description: "Returns sanitized venture profile, statutory flags, missing fields, last 10 Journey milestones, and open consultation summaries for one entrepreneur.",
    inputSchema: {
      type: "object",
      properties: { aspirant_id: { type: "string", description: "Entrepreneur UUID" } },
      required: ["aspirant_id"],
      additionalProperties: false,
    },
  },
  {
    name: "find_mentor_candidates",
    description: "Deterministically ranks active, NDA-signed, non-conflicted Guide or SME candidates for a specific entrepreneur with verifiable evidence and caseload capacity.",
    inputSchema: {
      type: "object",
      properties: {
        aspirant_id: { type: "string", description: "Entrepreneur UUID" },
        mentor_role: { type: "string", enum: ["guide", "sme"], description: "Whether to match a Guide or Domain SME" },
      },
      required: ["aspirant_id", "mentor_role"],
      additionalProperties: false,
    },
  },
  {
    name: "get_mentor_workload_summary",
    description: "Returns sanitized active caseload counts, open consultations, and SLA health for Guides and/or Domain SMEs.",
    inputSchema: {
      type: "object",
      properties: {
        mentor_role: { type: "string", enum: ["guide", "sme"], description: "Optional role filter" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_consultation_backlog",
    description: "Returns active/open consultation metadata summaries sorted by age (excludes private directives and PII).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_aspirant_scheme_matches",
    description: "Executes FULCRUM's deterministic 179-scheme matching engine for an entrepreneur and returns verified match scores and missing eligibility items.",
    inputSchema: {
      type: "object",
      properties: { aspirant_id: { type: "string", description: "Entrepreneur UUID" } },
      required: ["aspirant_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_monthly_institutional_report",
    description: "Generates a factual institutional report separating measured live statistics from identified operational bottlenecks.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_case_workflow_signals",
    description: "Returns sanitized aggregate counts of overdue action items, scheduled 1-on-1 mentorship calls, documents awaiting review, pending SME referrals, and Feeling Stuck early-warning pulses.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;

// ═════════════════════════════════════════════════════════════════════════════
// 1. REMOTE READ-ONLY MCP ENDPOINT (/api/v1/mcp/hermes)
// ═════════════════════════════════════════════════════════════════════════════
export const hermesMcpRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

hermesMcpRoutes.use("*", applyAuthRateLimit);
hermesMcpRoutes.use("*", async (c, next) => {
  const configured = (c.env?.HERMES_READ_KEY || "").trim();
  if (!configured) {
    throw new AppError(
      503,
      "HERMES_NOT_CONFIGURED",
      "Hermes Read-Only MCP endpoint is disabled until HERMES_READ_KEY is configured in Worker secrets."
    );
  }
  const authHeader = c.req.header("Authorization") || "";
  const supplied = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  if (!supplied || !constantTimeEqual(supplied, configured)) {
    logAudit("warn", "hermes_mcp", "auth_denied", { path: c.req.path });
    throw new AppError(401, "INVALID_HERMES_KEY", "Valid read-only HERMES_READ_KEY bearer token is required.");
  }
  await next();
});

// Discovery GET endpoint (quick health check for Hermes / operator verification)
hermesMcpRoutes.get("/", (c) =>
  ok(c, {
    protocol: "mcp-streamable-http",
    version: "2025-03-26",
    mode: "STRICTLY_READ_ONLY",
    tools_count: MCP_TOOLS.length,
    privacy_excluded: HERMES_EXCLUDED_PRIVACY_CATEGORIES,
  })
);

// JSON-RPC 2.0 Streamable HTTP MCP Endpoint
hermesMcpRoutes.post("/", async (c) => {
  let rpc: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
  try {
    rpc = await c.req.json();
  } catch {
    return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON-RPC payload." } }, 400);
  }

  const id = rpc.id ?? null;
  const method = rpc.method || "";

  if (method === "initialize") {
    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "fulcrum-india-readonly-mcp", version: "3.0.0" },
      },
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return c.json({ jsonrpc: "2.0", id, result: {} });
  }

  if (method === "tools/list") {
    return c.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }

  if (method === "tools/call") {
    const toolName = String(rpc.params?.name || "");
    const args = (rpc.params?.arguments || {}) as Record<string, unknown>;
    const adminClient = createAdminClient(c.env);

    logAudit("info", "hermes_mcp", "tool_call", { tool: toolName, requestId: c.get("requestId") });

    let toolResult: unknown;
    switch (toolName) {
      case "get_institutional_overview":
        toolResult = await getHermesOverview(adminClient);
        break;
      case "list_aspirants_needing_attention":
        toolResult = await listAspirantsNeedingAttention(adminClient);
        break;
      case "list_unassigned_aspirants": {
        const att = await listAspirantsNeedingAttention(adminClient);
        toolResult = {
          data_as_of: att.data_as_of,
          count: att.items.filter((i) => i.reasons.includes("no_guide")).length,
          items: att.items.filter((i) => i.reasons.includes("no_guide")),
        };
        break;
      }
      case "get_aspirant_dossier": {
        const aspId = String(args.aspirant_id || "").trim();
        if (!aspId) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "aspirant_id is required." } }, 400);
        toolResult = await getAspirantDossierForHermes(adminClient, aspId);
        if (!toolResult) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "Entrepreneur not found or inactive." } }, 404);
        break;
      }
      case "find_mentor_candidates": {
        const aspId = String(args.aspirant_id || "").trim();
        const mRole = args.mentor_role === "sme" ? "sme" : "guide";
        if (!aspId) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "aspirant_id is required." } }, 400);
        toolResult = await findMentorCandidatesForAspirant(adminClient, aspId, mRole);
        if (!toolResult) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "Entrepreneur not found." } }, 404);
        break;
      }
      case "get_mentor_workload_summary": {
        const mRole = args.mentor_role === "guide" || args.mentor_role === "sme" ? args.mentor_role : undefined;
        toolResult = await getMentorWorkloadSummary(adminClient, mRole);
        break;
      }
      case "get_consultation_backlog":
        toolResult = await getConsultationBacklog(adminClient);
        break;
      case "get_aspirant_scheme_matches": {
        const aspId = String(args.aspirant_id || "").trim();
        if (!aspId) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "aspirant_id is required." } }, 400);
        toolResult = await getAspirantSchemeIntelligence(adminClient, aspId);
        if (!toolResult) return c.json({ jsonrpc: "2.0", id, error: { code: -32602, message: "Entrepreneur not found." } }, 404);
        break;
      }
      case "get_monthly_institutional_report":
        toolResult = await getMonthlyInstitutionalReport(adminClient);
        break;
      case "get_case_workflow_signals":
        toolResult = await getSanitizedWorkflowSignalsForHermes(adminClient);
        break;
      default:
        return c.json({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown read-only tool: ${toolName}` } }, 404);
    }

    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(toolResult) }],
        isError: false,
      },
    });
  }

  return c.json({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unsupported MCP method: ${method}` } }, 404);
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. SOLE-ADMIN INTELLIGENCE DASHBOARD API (/api/v1/hermes/*)
// ═════════════════════════════════════════════════════════════════════════════
export const hermesAdminRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

hermesAdminRoutes.use("*", requireAuth(), requireSoleAdmin);

hermesAdminRoutes.get("/status", async (c) => {
  const overview = await getHermesOverview(c.get("adminClient"));
  const baseUrl = (c.env?.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  return ok(c, {
    hermes_read_key_configured: Boolean((c.env?.HERMES_READ_KEY || "").trim()),
    mcp_endpoint_url: `${baseUrl}/api/v1/mcp/hermes`,
    mcp_tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    overview,
  });
});

hermesAdminRoutes.get("/attention", async (c) => {
  const data = await listAspirantsNeedingAttention(c.get("adminClient"));
  return ok(c, data);
});

hermesAdminRoutes.get("/match-candidates/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const [guideMatches, smeMatches, schemeIntel] = await Promise.all([
    findMentorCandidatesForAspirant(c.get("adminClient"), aspirantId, "guide"),
    findMentorCandidatesForAspirant(c.get("adminClient"), aspirantId, "sme"),
    getAspirantSchemeIntelligence(c.get("adminClient"), aspirantId),
  ]);
  if (!guideMatches) throw new AppError(404, "ASPIRANT_NOT_FOUND", "Active entrepreneur not found.");
  return ok(c, {
    data_as_of: guideMatches.data_as_of,
    aspirant: guideMatches.aspirant,
    missing_aspirant_info: guideMatches.missing_aspirant_info,
    guide_candidates: guideMatches.candidates,
    sme_candidates: smeMatches?.candidates || [],
    scheme_intelligence: schemeIntel,
  });
});

hermesAdminRoutes.get("/monthly-report", async (c) => {
  const report = await getMonthlyInstitutionalReport(c.get("adminClient"));
  return ok(c, report);
});

hermesAdminRoutes.get("/telemetry", async (c) => {
  const rawRange = c.req.query("range") || "30d";
  const range: TelemetryRange =
    rawRange === "7d" || rawRange === "30d" || rawRange === "90d" || rawRange === "all" ? rawRange : "30d";
  const data = await getGrafanaTelemetry(c.get("adminClient"), c.env, range);
  return ok(c, data);
});

hermesAdminRoutes.post("/test-mcp", async (c) => {
  const started = Date.now();
  const configured = Boolean((c.env?.HERMES_READ_KEY || "").trim());
  const baseUrl = (c.env?.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
  const overview = await getHermesOverview(c.get("adminClient"));
  const latencyMs = Date.now() - started;

  const writePattern = /^(create|update|delete|assign|unassign|revoke|suspend|archive|send|write|mutate|drop|exec)/i;
  const zeroWriteToolsVerified = MCP_TOOLS.every((t) => !writePattern.test(t.name));

  return ok(c, {
    checked_at: new Date().toISOString(),
    hermes_read_key_configured: configured,
    mcp_endpoint_url: `${baseUrl}/api/v1/mcp/hermes`,
    is_public_https: baseUrl.startsWith("https://"),
    protocol_version: "2025-03-26",
    tools_count: MCP_TOOLS.length,
    zero_write_tools_verified: zeroWriteToolsVerified,
    supabase_roundtrip_ms: latencyMs,
    records_reachable: {
      active_aspirants: overview.counts.active_aspirants,
      active_guides: overview.counts.active_guides_nda_verified,
      active_smes: overview.counts.active_smes_nda_verified,
      active_schemes: overview.counts.active_schemes_catalogue,
    },
    status: configured ? "READY_FOR_HERMES" : "KEY_NOT_SET",
  });
});

hermesAdminRoutes.get("/export/:dataset", async (c) => {
  const rawDataset = c.req.param("dataset") || "aspirants";
  const allowed = ["aspirants", "mentors", "consultations", "schemes", "attention", "monthly_report"] as const;
  if (!(allowed as readonly string[]).includes(rawDataset)) {
    throw new AppError(400, "INVALID_DATASET", `Dataset must be one of: ${allowed.join(", ")}`);
  }
  const format = c.req.query("format") === "csv" ? "csv" : "json";
  const out = await buildSanitizedExport(
    c.get("adminClient"),
    rawDataset as (typeof allowed)[number],
    format
  );
  logAudit("info", "hermes_export", "sanitized_export_downloaded", {
    actorId: c.get("actor")!.id,
    dataset: rawDataset,
    format,
  });
  return new Response(out.body, {
    status: 200,
    headers: {
      "Content-Type": out.contentType,
      "Content-Disposition": `attachment; filename="${out.filename}"`,
      "Cache-Control": "no-store",
    },
  });
});
