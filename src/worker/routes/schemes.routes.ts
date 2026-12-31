// =============================================================================
// FULCRUM-INDIA 3.0 — Schemes Catalogue, Matching, Releases & Reviews Routes
// =============================================================================

import { Hono } from "hono";
import {
  decideSchemeReviewSchema,
  delegateSchemeSchema,
  releaseSchemeSchema,
  submitSchemeReviewSchema,
  updateSchemeStageSchema,
  upsertSchemeSchema,
  withdrawSchemeSchema,
} from "@shared/schemas/validation";
import type { AppVariables, WorkerEnv } from "../lib/env";
import { AppError, ok, parseJsonBody } from "../lib/errors";
import { requireAuth, requireSoleAdmin, requireWorkspaceRole } from "../middleware/auth";
import { assertCanAccessAspirantCase } from "../services/journey.service";
import {
  decideSchemeSupportReview,
  delegateSchemeToGuide,
  deleteScheme,
  getGuideSchemeReleases,
  getReleasedSchemesForAspirant,
  getSchemeById,
  listSchemes,
  listSchemeSupportReviews,
  matchSchemesForAspirant,
  releaseSchemeToAspirant,
  sanitizeSchemeForAspirant,
  submitSchemeSupportReview,
  toggleArchiveScheme,
  updateSchemeApplicationStage,
  upsertScheme,
  withdrawSchemeRelease,
} from "../services/schemes.service";

export const schemeRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

schemeRoutes.use("*", requireAuth());

// GET /api/v1/schemes (Master Catalogue — restricted to Administration & NDA-verified Guides;
// matches original Streamlit where Aspirants ONLY see formally released schemes via /released/me and SMEs have no scheme tab)
schemeRoutes.get("/", async (c) => {
  const actor = c.get("actor")!;
  const isGuideOrAdmin =
    actor.isSoleAdmin ||
    (actor.activeRoles.includes("guide") && actor.ndaAcceptedGuide);
  if (!isGuideOrAdmin) {
    throw new AppError(
      403,
      "SCHEME_CATALOGUE_RESTRICTED",
      "The full funding scheme catalogue is restricted to Platform Administration and NDA-verified Guides. Entrepreneurs view schemes formally released by their Dedicated Guide."
    );
  }

  const activeOnly = actor.isSoleAdmin ? c.req.query("activeOnly") !== "false" : true;
  const page = Number(c.req.query("page") || 1);
  const pageSize = Math.min(200, Math.max(1, Number(c.req.query("pageSize") || 50)));

  const { items, total } = await listSchemes(c.get("adminClient"), {
    search: c.req.query("search") || undefined,
    category: c.req.query("category") || "ALL",
    stage: c.req.query("stage") || "ALL",
    sector: c.req.query("sector") || "ALL",
    fundingType: c.req.query("fundingType") || "ALL",
    stateScope: c.req.query("stateScope") || "ALL",
    activeOnly,
    page,
    pageSize,
  });

  return ok(c, items, { total, page, pageSize });
});

// GET /api/v1/schemes/released/me (Aspirant's formally released schemes — sanitized)
schemeRoutes.get("/released/me", async (c) => {
  const actor = c.get("actor")!;
  const released = await getReleasedSchemesForAspirant(c.get("adminClient"), actor.id);
  return ok(c, released);
});

// GET /api/v1/schemes/released/:aspirantId
schemeRoutes.get("/released/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const access = await assertCanAccessAspirantCase(c.get("adminClient"), actor, aspirantId);
  if (access.isOwner) {
    const released = await getReleasedSchemesForAspirant(c.get("adminClient"), aspirantId);
    return ok(c, released);
  }
  const releases = await getGuideSchemeReleases(c.get("adminClient"), actor.id, aspirantId);
  return ok(c, releases);
});

// GET /api/v1/schemes/matches/:aspirantId (Intelligent 3-Stage Matching Engine —
// strictly restricted to Administration & the entrepreneur's assigned NDA-verified Guide;
// NEVER exposed to Aspirants or Domain SMEs, matching original Streamlit views/aspirant.py & views/sme.py)
schemeRoutes.get("/matches/:aspirantId", async (c) => {
  const aspirantId = c.req.param("aspirantId");
  const actor = c.get("actor")!;
  const access = await assertCanAccessAspirantCase(c.get("adminClient"), actor, aspirantId);

  if (!access.isAdmin && !access.isAssignedGuide) {
    throw new AppError(
      403,
      "SCHEME_MATCHES_RESTRICTED",
      "Intelligent scheme matching is restricted to Platform Administration and the entrepreneur's assigned Dedicated Guide. Entrepreneurs see schemes formally released by their Guide."
    );
  }

  const minScoreParam = c.req.query("minScore");
  const minScore = minScoreParam === "all" ? null : Number(minScoreParam ?? 50);
  const limitParam = c.req.query("limit");
  const limit = limitParam ? Number(limitParam) : null;
  const assistanceGoal = c.req.query("assistanceGoal");
  const quantumRange = c.req.query("quantumRange");

  const matches = await matchSchemesForAspirant(c.get("adminClient"), aspirantId, {
    assistanceNeed:
      assistanceGoal || quantumRange
        ? {
            assistance_goal: assistanceGoal || "ALL",
            quantum_range: quantumRange || "ANY_AMOUNT",
          }
        : undefined,
    minScore,
    limit,
    sanitizeForAspirant: false,
  });

  return ok(c, matches, { total: matches.length });
});

// POST /api/v1/schemes/release (Guide Gatekeeper / Admin)
schemeRoutes.post("/release", requireWorkspaceRole("guide"), async (c) => {
  const body = await parseJsonBody(c, releaseSchemeSchema);
  const release = await releaseSchemeToAspirant(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    schemeId: body.scheme_id,
    guideRecommendation: body.guide_recommendation,
    guideNote: body.guide_note,
    allowDisqualifiedOverride: body.allow_disqualified_override,
  });
  return ok(c, release, undefined, 201);
});

// POST /api/v1/schemes/withdraw (Guide Gatekeeper / Admin)
schemeRoutes.post("/withdraw", requireWorkspaceRole("guide"), async (c) => {
  const body = await parseJsonBody(c, withdrawSchemeSchema);
  const res = await withdrawSchemeRelease(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    schemeId: body.scheme_id,
  });
  return ok(c, res);
});

// PATCH /api/v1/schemes/stage (Application Progress Tracking — Aspirant, Assigned Guide, Admin)
schemeRoutes.patch("/stage", async (c) => {
  const body = await parseJsonBody(c, updateSchemeStageSchema);
  const res = await updateSchemeApplicationStage(c.get("adminClient"), c.get("actor")!, {
    aspirantId: body.aspirant_id,
    schemeId: body.scheme_id,
    stage: body.stage,
    note: body.note,
    actorRole: body.actor_role,
  });
  return ok(c, res);
});

// ── Scheme Support Reviews & Admin Delegation ──

schemeRoutes.get("/reviews", async (c) => {
  const actor = c.get("actor")!;
  const status = c.req.query("status") || undefined;
  const aspirantId = c.req.query("aspirantId") || undefined;
  const guideId = actor.isSoleAdmin ? c.req.query("guideId") || undefined : actor.id;
  const rows = await listSchemeSupportReviews(c.get("adminClient"), { status, guideId, aspirantId });
  return ok(c, rows);
});

schemeRoutes.post("/reviews", requireWorkspaceRole("guide"), async (c) => {
  const body = await parseJsonBody(c, submitSchemeReviewSchema);
  const actor = c.get("actor")!;
  const access = await assertCanAccessAspirantCase(c.get("adminClient"), actor, body.aspirant_id);
  if (!access.isAssignedGuide && !access.isAdmin) {
    throw new AppError(403, "FORBIDDEN", "Only an assigned Guide or Administration may submit a Scheme Support Review for this entrepreneur.");
  }
  const review = await submitSchemeSupportReview(c.get("adminClient"), actor.id, {
    aspirantId: body.aspirant_id,
    schemeId: body.scheme_id,
    matchScore: body.match_score,
    guideJustification: body.guide_justification,
    failedCriteria: body.failed_criteria,
    missingCriteria: body.missing_criteria,
  });
  return ok(c, review, undefined, 201);
});

schemeRoutes.post("/reviews/:reviewId/decide", requireSoleAdmin, async (c) => {
  const reviewId = c.req.param("reviewId")!;
  const body = await parseJsonBody(c, decideSchemeReviewSchema);
  const updated = await decideSchemeSupportReview(
    c.get("adminClient"),
    c.get("actor")!,
    reviewId,
    body.decision,
    body.admin_notes
  );
  return ok(c, updated);
});

schemeRoutes.post("/delegate", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, delegateSchemeSchema);
  const res = await delegateSchemeToGuide(c.get("adminClient"), c.get("actor")!.id, {
    schemeId: body.scheme_id,
    guideId: body.guide_id,
    aspirantId: body.aspirant_id,
    priority: body.priority,
    note: body.note,
  });
  return ok(c, res);
});

// ── Admin Scheme CRUD ──

schemeRoutes.post("/", requireSoleAdmin, async (c) => {
  const body = await parseJsonBody(c, upsertSchemeSchema);
  const saved = await upsertScheme(c.get("adminClient"), c.get("actor")!.id, body);
  return ok(c, saved, undefined, 201);
});

schemeRoutes.get("/:schemeId", async (c) => {
  const schemeId = c.req.param("schemeId");
  const scheme = await getSchemeById(c.get("adminClient"), schemeId);
  if (!scheme) throw new AppError(404, "SCHEME_NOT_FOUND", "Scheme not found.");
  const actor = c.get("actor")!;
  const isGuideOrAdmin =
    actor.isSoleAdmin ||
    (actor.activeRoles.includes("guide") && actor.ndaAcceptedGuide);
  if (isGuideOrAdmin) {
    return ok(c, scheme);
  }
  // Aspirants may ONLY inspect a scheme if it has been formally released to them (never raw catalogue)
  const released = await getReleasedSchemesForAspirant(c.get("adminClient"), actor.id);
  const isReleasedToActor = released.some(
    (r) => String(r.scheme_id || r.id) === schemeId && String(r.status || "RELEASED") === "RELEASED"
  );
  if (!isReleasedToActor) {
    throw new AppError(403, "SCHEME_NOT_RELEASED", "This funding scheme has not been formally released to your venture.");
  }
  return ok(c, sanitizeSchemeForAspirant(scheme as unknown as Record<string, unknown>));
});

schemeRoutes.post("/:schemeId/toggle-archive", requireSoleAdmin, async (c) => {
  const schemeId = c.req.param("schemeId")!;
  const updated = await toggleArchiveScheme(c.get("adminClient"), c.get("actor")!.id, schemeId);
  return ok(c, updated);
});

schemeRoutes.delete("/:schemeId", requireSoleAdmin, async (c) => {
  const schemeId = c.req.param("schemeId")!;
  const res = await deleteScheme(c.get("adminClient"), c.get("actor")!.id, schemeId);
  return ok(c, res);
});
