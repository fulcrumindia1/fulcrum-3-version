// =============================================================================
// FULCRUM-INDIA 3.0 — Cloudflare Worker + Hono Serverless Entrypoint
// Serves versioned REST API (/api/v1/*) + React SPA via Workers Static Assets
// =============================================================================

import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { AppVariables, WorkerEnv } from "./lib/env";
import { handleWorkerError, ok } from "./lib/errors";
import { authRoutes } from "./routes/auth.routes";
import { consultationRoutes } from "./routes/consultations.routes";
import { governanceRoutes } from "./routes/governance.routes";
import { hermesAdminRoutes, hermesMcpRoutes } from "./routes/hermes.routes";
import { journeyRoutes } from "./routes/journey.routes";
import { profileRoutes } from "./routes/profiles.routes";
import { relationshipRoutes, roleRoutes } from "./routes/relationships.routes";
import { schemeRoutes } from "./routes/schemes.routes";
import { workflowRoutes } from "./routes/workflows.routes";
import { handleScheduledTrigger } from "./workflows/queue-consumer";

const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

// ── Global Security, Anti-Cache & Tracing Middleware ──
app.use("/api/*", async (c, next) => {
  c.set("requestId", c.req.header("CF-Ray") || crypto.randomUUID());
  await next();
  // Never allow browsers, bfcache, or shared proxies to cache authenticated JSON payloads
  c.header("Cache-Control", "no-store, private, max-age=0");
  c.header("Pragma", "no-cache");
  c.header("Vary", "Cookie, Authorization");
});

app.use(
  "/api/*",
  secureHeaders({
    xFrameOptions: "DENY",
    xContentTypeOptions: "nosniff",
    referrerPolicy: "strict-origin-when-cross-origin",
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
  })
);

app.use(
  "/api/*",
  cors({
    origin: (origin, c) => {
      const allowed = (c.env?.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
      if (!origin) return allowed;
      if (origin === allowed) return origin;
      // Allow strict same-origin requests on any Custom Domain explicitly bound to this Worker
      // (e.g., dev.fulcrumindia.online, fulcrumindia.online, or workers.dev during domain cutover)
      // while still rejecting all third-party origins and localhost in production!
      try {
        const reqOrigin = new URL(c.req.url).origin;
        if (origin === reqOrigin) return origin;
      } catch {
        // ignore invalid URL
      }
      // Only allow arbitrary localhost ports during local development — NEVER in staging/production!
      const isDev = !c.env?.APP_ENV || c.env.APP_ENV === "development";
      if (isDev && (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"))) {
        return origin;
      }
      return allowed;
    },
    credentials: true,
    allowHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })
);

// ── Defense-in-Depth CSRF Origin & Fetch-Metadata Guard on State-Changing Routes ──
// Protects all cookie-authenticated mutations (POST/PUT/PATCH/DELETE) against cross-site
// request forgery, while allowing server-to-server Bearer-key calls on /api/v1/mcp/hermes.
app.use("/api/v1/*", async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    await next();
    return;
  }
  if (c.req.path.startsWith("/api/v1/mcp/hermes")) {
    await next();
    return;
  }

  const fetchSite = (c.req.header("Sec-Fetch-Site") || "").toLowerCase();
  if (fetchSite === "cross-site") {
    return c.json(
      { ok: false, error: { code: "CSRF_CROSS_SITE_BLOCKED", message: "Cross-site state-changing requests are forbidden." } },
      403
    );
  }

  const origin = c.req.header("Origin");
  if (origin) {
    const allowed = (c.env?.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
    let reqOrigin = "";
    try {
      reqOrigin = new URL(c.req.url).origin;
    } catch {
      reqOrigin = "";
    }
    const isDev = !c.env?.APP_ENV || c.env.APP_ENV === "development";
    const isLocalOrigin = isDev && (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"));
    if (origin !== allowed && origin !== reqOrigin && !isLocalOrigin) {
      return c.json(
        { ok: false, error: { code: "CSRF_ORIGIN_DENIED", message: "Request origin is not permitted for state-changing operations." } },
        403
      );
    }
  }

  await next();
});

app.onError(handleWorkerError);

// ── Health Endpoint (Minimal surface — no unauthenticated route discovery map) ──
app.get("/api/v1/health", (c) =>
  ok(c, {
    service: "fulcrum-india-3-worker",
    version: "3.0.0",
    env: c.env?.APP_ENV || "development",
    timestamp: new Date().toISOString(),
  })
);

// ── Mount Versioned REST API Routes ──
app.route("/api/v1/auth", authRoutes);
app.route("/api/v1/profiles", profileRoutes);
app.route("/api/v1/relationships", relationshipRoutes);
app.route("/api/v1/roles", roleRoutes);
app.route("/api/v1/journeys", journeyRoutes);
app.route("/api/v1/schemes", schemeRoutes);
app.route("/api/v1/consultations", consultationRoutes);
app.route("/api/v1/workflows", workflowRoutes);
app.route("/api/v1/mcp/hermes", hermesMcpRoutes);
app.route("/api/v1/hermes", hermesAdminRoutes);
app.route("/api/v1", governanceRoutes);

app.all("/api/*", (c) =>
  c.json({ ok: false, error: { code: "NOT_FOUND", message: `API route not found: ${c.req.method} ${c.req.path}` } }, 404)
);

// ── Static Assets SPA Fallback (for production Cloudflare Workers deployment) ──
app.all("*", async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("FULCRUM-INDIA 3.0 API Worker is running. Serve the React frontend via Vite dev server or Workers Static Assets.", 200);
});

export { app };

export default {
  fetch: app.fetch,
  scheduled: async (controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext) => {
    ctx.waitUntil(handleScheduledTrigger(controller, env));
  },
};
