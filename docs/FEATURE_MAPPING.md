# FULCRUM-INDIA 3.0 — Existing-to-New Feature Mapping & Audit Inventory

## 1. Complete Role & Workspace Parity Matrix

| Legacy V2.1 Module | Legacy Feature | FULCRUM 3.0 Route / UI | FULCRUM 3.0 API Endpoint(s) | Status |
|---|---|---|---|---|
| `views/login.py`, `services/auth.py` | Login, Public Aspirant Signup, Password Recovery, Temp Password Replacement, Logout | `/login`, `/signup`, `/reset-password`, `LegalGateModal` | `POST /api/v1/auth/login`, `/signup`, `/refresh`, `/logout`, `/password-recovery`, `/change-password`, `GET /me` | **Migrated** |
| `views/legal_ui.py`, `services/legal.py` | Mandatory Terms & Conditions + Guide/SME NDA signing (`I ACCEPT` + SHA-256 hash + auto role activation) | `LegalGateModal` (blocking overlay) | `GET /api/v1/legal/documents/:docType`, `POST /api/v1/legal/accept` | **Migrated** |
| `views/aspirant.py` Tab 1 | Entrepreneur Dashboard, completion meter, stage, mentors, schemes, recent journey | `/dashboard` (`AspirantDashboardPage`) | `GET /auth/me`, `/relationships/mentors/:id`, `/schemes/released/me`, `/journeys/:id`, `/consultations` | **Migrated** |
| `views/aspirant.py` Tab 2, `services/aspirant_photos.py` | 4-section Profile (Personal, Professional, Business/Statutory, Demographics/Assistance) + Private Photo + Self-Closure | `/profile` (`ProfilePage`) | `PATCH /profiles/me/aspirant`, `GET/POST/DELETE /profiles/:id/photo/aspirant`, `POST /accounts/:id/request-deletion` | **Migrated** |
| `views/aspirant.py` Tab 3, `services/journey.py` | Chronological Journey Spine, Milestones, Mentor/Admin entries, Aspirant-only Roadmap toggle, Edit + Revisions, Soft Delete | `/journey` (`JourneySpinePage`) | `GET /journeys/:id`, `POST /journeys/events`, `PATCH/DELETE /journeys/events/:id`, `PATCH .../roadmap`, `GET .../revisions` | **Migrated** |
| `views/aspirant.py` Tab 4, `services/governance.py` | Assigned Guide(s) & SME(s) Directory, Handover History, Confidential Guide Complaints | `/mentors` (`AspirantMentorsPage`) | `GET /relationships/mentors/:id`, `/relationships/history`, `POST /complaints`, `GET /complaints/mine` | **Migrated** |
| `views/aspirant.py` Tab 5, `services/schemes.py` | Released Schemes + 5-Stage Application Tracker + Swiggy-inspired Intelligent Matching Explorer | `/schemes` (`SchemesDiscoveryPage`) | `GET /schemes/released/me`, `GET /schemes/matches/:id`, `PATCH /schemes/stage` | **Migrated** |
| `views/aspirant.py` Tab 6, `services/help_requests.py`, `services/collaboration.py` | Consultations to Guide/SME, Threaded Follow-ups, Open Case Discussions | `/consultations` (`ConsultationsPage`) | `GET/POST /consultations`, `POST /consultations/:id/aspirant-reply`, `GET/POST /consultations/discussions` | **Migrated** |
| `services/notifications.py` | Workspace-aware real-time Notifications | `/notifications` (`NotificationsPage`) + Header Bell | `GET /notifications?workspace=...`, `POST /notifications/:id/read`, `/read-all` + Realtime | **Migrated** |
| `views/guide.py` | Guide Dashboard, Assigned Caseload, Entrepreneur Dossier + Private Photo, Journey Contributions, Scheme Gatekeeper (Release/Withdraw/Support Review), Consultations, Private Mentor Notes, Escalate to Admin, Guide Profile & Private Headshot | `/guide`, `/guide/aspirants`, `/guide/consultations`, `/profile` | `GET /relationships/guide/caseload`, `POST /schemes/release`, `/withdraw`, `/reviews`, `POST /consultations/mentor-initiated`, `/:id/mentor-reply`, `/directives`, `/profiles/:id/photo/professional` | **Migrated** |
| `views/sme.py` | SME Dashboard, Assigned Cases, Domain Consultations, Case Discussions, Private Notes, Roadblock Escalation to Admin, Mandatory Conflict-of-Interest Declarations, SME Credentials & Private Headshot | `/sme`, `/sme/cases`, `/sme/consultations`, `/profile` | `GET /relationships/sme/caseload`, `POST/GET /conflicts`, `POST /consultations/directives`, `/:id/mentor-reply` | **Migrated** |

## 2. All 13 Administrator Management Areas Mapping

| # | Legacy Admin Tab (`views/admin.py` / `admin_governance.py` / `admin_account_lifecycle.py`) | FULCRUM 3.0 Route | Component | Backend APIs |
|---|---|---|---|---|
| 0 | Executive KPI Header | `/admin` | `AdminOverviewPage` | `GET /api/v1/admin/metrics` |
| 1 | Aspirants & Journeys + Official PDF Dossier | `/admin/aspirants` | `AdminAspirantsPage` | `GET /profiles?role=aspirant`, `GET /journeys/:id`, `GET /journeys/:id/dossier` |
| 2 | Guides Management (Provision + Edit) | `/admin/guides` | `AdminMentorsPage(guide)` | `GET /profiles?role=guide`, `POST /auth/provision-mentor`, `PATCH /profiles/:id/mentor` |
| 3 | SMEs Management (Provision + Edit) | `/admin/smes` | `AdminMentorsPage(sme)` | `GET /profiles?role=sme`, `POST /auth/provision-mentor`, `PATCH /profiles/:id/mentor` |
| 4 | Mentor Assignments (Co-Guide, Selective Replace, Unassign, History) | `/admin/assignments` | `AdminAssignmentsPage` | `POST /relationships/assign-guide`, `/assign-sme`, `/unassign-guide`, `/unassign-sme`, `GET /history` |
| 5 | Mentor Inquiries, Directives & Scheme Support Reviews | `/admin/governance` | `AdminDirectivesPage` | `GET /consultations/directives`, `POST /directives/:id/respond`, `GET /schemes/reviews`, `POST /reviews/:id/decide` |
| 6 | Scheme Catalogue Management (CRUD + Archive + Delegate) | `/admin/schemes` | `AdminSchemesPage` | `GET/POST /schemes`, `POST /schemes/:id/toggle-archive`, `DELETE /schemes/:id`, `POST /schemes/delegate` |
| 7 | Multi-Role Grants (Grant / Suspend / Reinstate / Revoke) | `/admin/roles` | `AdminRolesPage` | `GET /roles/multi-role-users`, `POST /roles/grant`, `/suspend`, `/reinstate`, `/revoke` |
| 8 | Legal & NDA Audit Records | `/admin/legal` | `AdminLegalPage` | `GET /legal/acceptances` |
| 9 | Confidential Guide Complaints | `/admin/complaints` | `AdminComplaintsPage` | `GET /complaints`, `POST /complaints/:id/resolve` |
| 10 | Inactivity Monitor + Supportive 14/30/60d Engagement | `/admin/inactivity` | `AdminInactivityPage` | `GET /inactivity`, `POST /inactivity/scan`, `GET /inactivity/engagement-roster` |
| 11 | Contact Aspirants (WhatsApp / Gmail Drafts + Confirmed Audit) | `/admin/contacts` | `AdminContactsPage` | `GET/POST /contacts` |
| 12 | SME Conflict Governance | `/admin/conflicts` | `AdminConflictsPage` | `GET /conflicts`, `POST /conflicts/:id/resolve` |
| 13 | Account Lifecycle & Archive (Impact Preview, Legal Hold, Audit Log) | `/admin/accounts` | `AdminAccountsPage` | `GET /accounts`, `/logs`, `/:id/archive-preview`, `POST /:id/suspend`, `/resume`, `/archive`, `/restore`, `/legal-hold`, `/cancel-deletion` |
