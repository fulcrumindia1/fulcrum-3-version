# FULCRUM-INDIA 3.0 — Versioned REST API Documentation (`/api/v1`)

Machine-readable OpenAPI 3.1 specification is also served live at **`GET /api/v1/openapi.json`**.

## Conventions

- **Authentication**: `Authorization: Bearer <supabase_jwt>` or HttpOnly cookie `fulcrum_access_token`. Identity is strictly derived from `supabase.auth.getUser(jwt)`.
- **Success Envelope**: `{ "ok": true, "data": <T>, "meta": { "total"?, "page"?, "pageSize"?, "requestId" } }`
- **Error Envelope**: `{ "ok": false, "error": { "code": "...", "message": "...", "details"?, "requestId" } }`
- **Validation**: All payloads validated with Zod schemas (`src/shared/schemas/validation.ts`).
- **Status Codes**: `200`, `201`, `400` (Validation), `401` (Unauthenticated), `403` (Forbidden / NDA / Suspended / Sole Admin), `404` (Not Found), `409` (Conflict / Legal Hold / Optimistic Lock), `413`/`415` (Photo limits), `429` (Rate limit), `500`.

## Endpoint Inventory

### Authentication & Provisioning (`/api/v1/auth`)
- `POST /api/v1/auth/login` — Authenticate with email/password, sets HttpOnly cookies & returns session context.
- `POST /api/v1/auth/signup` — Public Aspirant registration only (hardcoded `role: "aspirant"`).
- `POST /api/v1/auth/refresh` — Refresh Supabase session tokens.
- `POST /api/v1/auth/logout` — Clears session cookies.
- `GET /api/v1/auth/me` — Returns `AuthSessionContext` (profile, active/pending roles, legal/NDA flags, account lifecycle state).
- `POST /api/v1/auth/password-recovery` — Sends Supabase recovery email.
- `POST /api/v1/auth/change-password` — Updates password & clears `temp_password_issued`.
- `POST /api/v1/auth/provision-mentor` — **Sole Admin only**. Creates Guide/SME in Supabase Auth + `profiles` + `user_roles (pending_nda)`.

### Profiles & Private Photographs (`/api/v1/profiles`)
- `GET /api/v1/profiles` — **Sole Admin only**. Paginated directory (`role`, `district`, `search`, `page`, `pageSize`).
- `GET /api/v1/profiles/me` — Current user's profile.
- `PATCH /api/v1/profiles/me/aspirant` — Caller-scoped RLS update of 4-section entrepreneur profile & assistance need.
- `PATCH /api/v1/profiles/me/mentor` — Caller-scoped RLS update of Guide/SME credentials & bio.
- `PATCH /api/v1/profiles/:userId/mentor` — **Sole Admin only**. Edit mentor credentials.
- `GET /api/v1/profiles/:userId` — Actor-authorized case profile inspection.
- `GET / POST / DELETE /api/v1/profiles/:userId/photo/aspirant` — Private signed URL (300s), upload (≤5 MB raw, WebP/PNG/JPEG magic-byte checked), delete.
- `GET / POST / DELETE /api/v1/profiles/:userId/photo/professional` — Private signed URL (900s) strictly limited to Self Mentor or Sole Admin.

### Relationships, Assignments & Multi-Role Grants (`/api/v1/relationships`, `/api/v1/roles`)
- `GET /api/v1/relationships/mentors/:aspirantId` — Assigned Guides (Primary + Co-Guides) & SME Panel.
- `GET /api/v1/relationships/guide/caseload` — Active + NDA-verified Guide's assigned entrepreneurs.
- `GET /api/v1/relationships/sme/caseload` — Active + NDA-verified SME's assigned entrepreneurs.
- `POST /api/v1/relationships/assign-guide` — **Sole Admin only**. Assign, co-assign (`mode: "add"`), or selectively replace (`replace_target_id`).
- `POST /api/v1/relationships/assign-sme` — **Sole Admin only**. Add or selectively replace SME (enforces COI check).
- `POST /api/v1/relationships/unassign-guide` & `/unassign-sme` — **Sole Admin only**. Unassigns & transfers open consultations.
- `GET /api/v1/relationships/history` — Assignment & handover audit trail.
- `GET /api/v1/roles/multi-role-users`, `POST /roles/grant`, `/suspend`, `/reinstate`, `/revoke` — **Sole Admin only**.

### Journey Spine & Dossiers (`/api/v1/journeys`)
- `GET /api/v1/journeys/:aspirantId` — Venture Journey header & chronological timeline (admin name masked to Aspirant).
- `POST /api/v1/journeys/events` — Add milestone, mentor contribution, or admin directive.
- `PATCH /api/v1/journeys/events/:eventId` — Edit with optimistic concurrency & immutable `journey_event_revisions`.
- `PATCH /api/v1/journeys/events/:eventId/roadmap` — **Owning Aspirant only** roadmap inclusion toggle.
- `DELETE /api/v1/journeys/events/:eventId` — Soft delete (`deleted_at`, `deleted_by`).
- `GET /api/v1/journeys/events/:eventId/revisions` — Revision audit log.
- `POST /api/v1/journeys/:aspirantId/complete` — Mark journey completed.
- `GET /api/v1/journeys/:aspirantId/dossier` — Official A4 PDF (Cloudflare Browser Rendering) or print-ready HTML dossier.

### Schemes Intelligence & Gatekeeper (`/api/v1/schemes`)
- `GET /api/v1/schemes` — Search/filter catalogue (sanitized for Aspirants; full intelligence for Guides/Admin).
- `GET /api/v1/schemes/released/me` — Formally released schemes for current Aspirant (private fields stripped).
- `GET /api/v1/schemes/released/:aspirantId` — Release history for Guide/Admin.
- `GET /api/v1/schemes/matches/:aspirantId` — 3-stage deterministic scheme matching engine.
- `POST /api/v1/schemes/release` & `/withdraw` — Guide Gatekeeper release/withdrawal.
- `PATCH /api/v1/schemes/stage` — 5-stage application progress tracking.
- `GET / POST /api/v1/schemes/reviews`, `POST /schemes/reviews/:reviewId/decide`, `POST /schemes/delegate` — Support reviews & Admin priority delegation.
- `POST /api/v1/schemes`, `POST /schemes/:schemeId/toggle-archive`, `DELETE /schemes/:schemeId` — **Sole Admin CRUD**.

### Consultations, Directives & Case Collaboration (`/api/v1/consultations`)
- `GET / POST /api/v1/consultations` — Workspace consultation inbox & creation.
- `POST /api/v1/consultations/mentor-initiated` — Guide/SME proactive guidance check-in.
- `POST /api/v1/consultations/:id/mentor-reply` — Mentor reply (resets mentor SLA clock).
- `POST /api/v1/consultations/:id/aspirant-reply` — Aspirant reply (NEVER resets mentor SLA clock).
- `GET / POST /api/v1/consultations/directives`, `POST /directives/:id/respond` — Internal Mentor-to-Admin inquiries & directives.
- `GET /api/v1/consultations/discussions/:aspirantId`, `POST /discussions` — Collaborative space with fail-closed private mentor notes.

### Governance, Legal, Notifications, Inactivity & Lifecycle (`/api/v1/*`)
- `GET /api/v1/notifications`, `POST /notifications/:id/read`, `/read-all`
- `GET /api/v1/legal/documents/:docType`, `POST /legal/accept`, `GET /legal/acceptances`
- `POST /api/v1/complaints`, `GET /complaints/mine`, `GET /complaints`, `POST /complaints/:id/resolve`
- `POST / GET /api/v1/conflicts`, `POST /conflicts/:id/resolve`
- `GET /api/v1/inactivity`, `POST /inactivity/scan`, `GET /inactivity/engagement-roster`
- `GET / POST /api/v1/contacts`
- `GET /api/v1/accounts`, `/accounts/logs`, `/accounts/:userId/archive-preview`, `POST /accounts/:userId/(suspend|resume|archive|restore|request-deletion|cancel-deletion|legal-hold)`
- `GET /api/v1/admin/metrics`
