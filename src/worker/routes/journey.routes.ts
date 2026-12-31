// =============================================================================
// FULCRUM-INDIA 3.0 — Journey Spine & Official Dossier Routes (/api/v1/journeys)
// =============================================================================

import { Hono } from "hono";
import { z } from "zod";
import {
  createJourneyEventSchema,
  toggleRoadmapSchema,
  updateJourneyEventSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth, requireSoleAdmin } from "../middleware/auth";
import {
  addJourneyEvent,
  assertCanAccessAspirantCase,
  getJourneyTimeline,
  getOrCreateJourney,
  listEventRevisions,
  markJourneyCompleted,
  softDeleteJourneyEvent,
  toggleEventRoadmapInclusion,
  updateJourneyEvent,
} from "../services/journey.service";
import { renderAspirantDossierHtml, renderPdfViaCloudflareBrowser } from "../services/pdf-dossier.service";

export const journeyRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

journeyRoutes.use("*", requireAuth());

// GET /api/v1/journeys/:aspirantId
journeyRoutes.get("/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");
  const access = await assertCanAccessAspirantCase(admin, actor, aspirantId);

  const [journey, events] = await Promise.all([
    getOrCreateJourney(admin, aspirantId),
    getJourneyTimeline(admin, aspirantId, access.isOwner),
  ]);
  return ok(c, { journey, events });
});

// POST /api/v1/journeys/events
journeyRoutes.post("/events", async (c) => {
  const body = await parseJsonBody(c, createJourneyEventSchema);
  const event = await addJourneyEvent(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    actorRole: body.actor_role,
    eventType: body.event_type,
    title: body.title,
    description: body.description,
    link: body.link,
    eventDate: body.event_date,
    includedInRoadmap: body.included_in_roadmap,
  });
  return ok(c, event, undefined, 201);
});

// PATCH /api/v1/journeys/events/:eventId
journeyRoutes.patch("/events/:eventId", async (c) => {
  const eventId = c.req.param("eventId");
  const body = await parseJsonBody(c, updateJourneyEventSchema);
  const updated = await updateJourneyEvent(c.get("adminClient"), c.get("actor")!, eventId, {
    title: body.title,
    description: body.description,
    link: body.link,
    eventDate: body.event_date,
    includedInRoadmap: body.included_in_roadmap,
    expectedUpdatedAt: body.expected_updated_at,
    changeReason: body.change_reason,
    activeRole: body.active_role,
  });
  return ok(c, updated);
});

// PATCH /api/v1/journeys/events/:eventId/roadmap (Owning Aspirant ONLY)
journeyRoutes.patch("/events/:eventId/roadmap", async (c) => {
  const eventId = c.req.param("eventId");
  const body = await parseJsonBody(c, toggleRoadmapSchema);
  const res = await toggleEventRoadmapInclusion(c.get("adminClient"), c.get("actor")!, eventId, body.included);
  return ok(c, res);
});

// DELETE /api/v1/journeys/events/:eventId (Soft delete)
journeyRoutes.delete("/events/:eventId", async (c) => {
  const eventId = c.req.param("eventId");
  const res = await softDeleteJourneyEvent(c.get("adminClient"), c.get("actor")!, eventId);
  return ok(c, res);
});

// GET /api/v1/journeys/events/:eventId/revisions (Strictly case-authorized!)
journeyRoutes.get("/events/:eventId/revisions", async (c) => {
  const eventId = c.req.param("eventId");
  const admin = c.get("adminClient");
  const { data: ev } = await admin.from("journey_events").select("aspirant_id").eq("id", eventId).maybeSingle();
  if (!ev?.aspirant_id) {
    throw new AppError(404, "EVENT_NOT_FOUND", "Journey event not found.");
  }
  await assertCanAccessAspirantCase(admin, c.get("actor")!, String(ev.aspirant_id));
  const revisions = await listEventRevisions(admin, eventId);
  return ok(c, revisions);
});

// POST /api/v1/journeys/:aspirantId/complete
journeyRoutes.post("/:aspirantId/complete", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const body = await parseJsonBody(c, z.object({ summary: z.string().trim().max(1500).default("") }));
  const res = await markJourneyCompleted(c.get("adminClient"), c.get("actor")!, aspirantId, body.summary);
  return ok(c, res);
});

// GET /api/v1/journeys/:aspirantId/dossier (Official PDF / Print-ready HTML Dossier — Admin or Assigned Guide)
journeyRoutes.get("/:aspirantId/dossier", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const admin = c.get("adminClient");
  const access = await assertCanAccessAspirantCase(admin, actor, aspirantId);
  if (!access.isAdmin && !access.isAssignedGuide) {
    return c.json({ ok: false, error: { code: "FORBIDDEN", message: "Official dossier download is restricted to Administration and Assigned Guides." } }, 403);
  }

  const format = c.req.query("format") || "pdf";
  const { html, filename, docRef } = await renderAspirantDossierHtml(admin, aspirantId);

  if (format === "html") {
    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Fulcrum-Dossier-Ref": docRef,
        "Cache-Control": "no-store",
      },
    });
  }

  const pdfBytes = await renderPdfViaCloudflareBrowser(c.env, html);
  if (pdfBytes) {
    return new Response(pdfBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Fulcrum-Dossier-Ref": docRef,
        "Cache-Control": "no-store",
      },
    });
  }

  // Graceful HTML print fallback when Cloudflare BROWSER binding is not configured locally
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Fulcrum-Dossier-Ref": docRef,
      "X-Fulcrum-Render-Mode": "html-print-fallback",
      "Cache-Control": "no-store",
    },
  });
});

// Keep explicit Sole Admin dossier alias for backwards compatibility
journeyRoutes.get("/:aspirantId/dossier/admin", requireSoleAdmin, async (c) => {
  const aspirantId = c.req.param("aspirantId")!;
  const { html, docRef } = await renderAspirantDossierHtml(c.get("adminClient"), aspirantId);
  return ok(c, { docRef, html });
});
