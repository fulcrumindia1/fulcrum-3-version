// =============================================================================
// FULCRUM-INDIA 3.0 — Executive Dossier HTML & Cloudflare Browser Rendering PDF
// Replaces Python Playwright + ReportLab with stateless HTML/CSS + Browser Run
// Preserves all dossier sections: Founder Profile, Mentors, Released & Matched
// Schemes, Chronological Journey Spine, Consultations, Institutional Records.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProfileRow } from "@shared/types/database";
import type { WorkerEnv } from "../lib/env";
import { AppError } from "../lib/errors";
import { listMentorAdminQueries } from "./consultations.service";
import { getJourneyTimeline } from "./journey.service";
import { getAspirantMentors } from "./relationships.service";
import { getReleasedSchemesForAspirant, matchSchemesForAspirant } from "./schemes.service";

function esc(val: unknown, fallback = "—"): string {
  if (val === null || val === undefined || String(val).trim() === "") return fallback;
  return String(val)
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function kvRow(label: string, value: string): string {
  return `<tr><td class="kv-k">${esc(label)}</td><td class="kv-v">${value}</td></tr>`;
}

export async function renderAspirantDossierHtml(
  adminClient: SupabaseClient,
  aspirantId: string
): Promise<{ html: string; filename: string; docRef: string }> {
  const [profRes, mentors, releasedSchemes, matchedSchemes, journeyEvents, ticketsRes, adminQueries] =
    await Promise.all([
      adminClient.from("profiles").select("*").eq("id", aspirantId).maybeSingle(),
      getAspirantMentors(adminClient, aspirantId),
      getReleasedSchemesForAspirant(adminClient, aspirantId),
      matchSchemesForAspirant(adminClient, aspirantId, { minScore: 50, limit: 15 }),
      getJourneyTimeline(adminClient, aspirantId, false),
      adminClient.from("help_requests").select("*").eq("aspirant_id", aspirantId).neq("request_type", "mentor_admin_query").order("created_at", { ascending: false }),
      listMentorAdminQueries(adminClient, { aspirantId }),
    ]);

  if (!profRes.data) throw new AppError(404, "ASPIRANT_NOT_FOUND", "Aspirant record not found.");
  const profile = profRes.data as ProfileRow;
  const pData = profile.profile_data || {};
  const personal = pData.personal || {};
  const professional = pData.professional || {};
  const business = pData.business || {};
  const demographics = pData.demographics || {};

  const docRef = `FULCRUM-DOSSIER-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const genTime = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const safeSlug = (profile.full_name || "aspirant").replace(/[^a-zA-Z0-9]+/g, "_");

  const badges: string[] = [];
  const cat = demographics.founder_category || demographics.category || demographics.social_category;
  if (cat) badges.push(`<span class="badge amber">${esc(cat)}</span>`);
  if (demographics.is_women_led) badges.push(`<span class="badge pink">Women-Led (${esc(demographics.women_equity_pct ?? 51)}%)</span>`);
  if (demographics.is_dpiit_recognized) badges.push(`<span class="badge teal">DPIIT Recognized</span>`);
  if (demographics.is_startuptn_registered) badges.push(`<span class="badge teal">StartupTN Registered</span>`);
  if (demographics.is_udyam_registered) badges.push(`<span class="badge indigo">Udyam MSME</span>`);
  if (demographics.is_gst_registered) badges.push(`<span class="badge slate">GST Registered</span>`);
  if (demographics.is_fssai_registered) badges.push(`<span class="badge slate">FSSAI Licensed</span>`);

  const guidesHtml =
    mentors.guides.length > 0
      ? mentors.guides
          .map(
            (g, i) =>
              `<div class="subcard"><strong>${i === 0 ? "Primary Guide" : `Co-Guide ${i + 1}`}:</strong> ${esc(g.full_name)} (${esc(g.email)}) · ${esc((g.profile_data as Record<string, string>)?.expertise || "Enterprise Guidance")}</div>`
          )
          .join("")
      : `<div class="muted">No Guide assigned yet.</div>`;

  const smesHtml =
    mentors.smes.length > 0
      ? mentors.smes
          .map(
            (s) =>
              `<div class="subcard"><strong>Domain SME:</strong> ${esc(s.full_name)} (${esc(s.email)}) · ${esc((s.profile_data as Record<string, string>)?.expertise || (s.profile_data as Record<string, string>)?.industry || "Specialist")}</div>`
          )
          .join("")
      : `<div class="muted">No Domain SME assigned yet.</div>`;

  const releasedHtml =
    releasedSchemes.length > 0
      ? releasedSchemes
          .map(
            (s) => `
          <div class="scheme-row">
            <div class="row-head">
              <strong>${esc(s.name)}</strong>
              <span class="badge teal">${esc(s.application_stage || "Recommended")}</span>
            </div>
            <div class="meta">${esc(s.agency)} · ${esc(s.amount)} · Released: ${esc(String(s.released_at || "").slice(0, 10))}</div>
            <div class="note">Guide Recommendation: ${esc(s.guide_recommendation)}</div>
          </div>`
          )
          .join("")
      : `<div class="muted">No schemes have been formally released yet.</div>`;

  const matchedHtml =
    matchedSchemes.length > 0
      ? matchedSchemes
          .map(
            (m) => `
          <div class="scheme-row">
            <div class="row-head">
              <strong>${esc(m.name)}</strong>
              <span class="badge indigo">${m.match_score}% · ${esc(m.recommendation_status)}</span>
            </div>
            <div class="meta">${esc(m.agency)} · ${esc(m.amount)} · ${esc(m.state_scope)}</div>
            <div class="note">Reasons: ${esc(m.match_reasons.join(" | "))}</div>
          </div>`
          )
          .join("")
      : `<div class="muted">No eligible schemes scored ≥ 50% yet.</div>`;

  const journeyHtml =
    journeyEvents.length > 0
      ? journeyEvents
          .map(
            (ev) => `
          <div class="timeline-item">
            <div class="row-head">
              <strong>${esc(ev.title)}</strong>
              <span class="badge slate">${esc(ev.actor_role_label)} · ${esc(String(ev.event_date || ev.created_at).slice(0, 10))}</span>
            </div>
            <div class="meta">Author: ${esc(ev.actor_name)} · Roadmap: ${ev.included_in_roadmap ? "Included" : "Excluded"}</div>
            <div class="note">${esc(ev.description)}</div>
          </div>`
          )
          .join("")
      : `<div class="muted">No journey events recorded yet.</div>`;

  const tickets = ticketsRes.data || [];
  const ticketsHtml =
    tickets.length > 0
      ? tickets
          .map(
            (t) => `
          <div class="ticket-card">
            <div class="row-head">
              <strong>${esc(t.subject)}</strong>
              <span class="badge amber">${esc(t.status)} · ${esc(t.priority)}</span>
            </div>
            <div class="note">${esc(t.message)}</div>
            ${t.guide_response ? `<div class="reply"><strong>Guide Response:</strong> ${esc(t.guide_response)}</div>` : ""}
            ${t.sme_response ? `<div class="reply"><strong>SME Response:</strong> ${esc(t.sme_response)}</div>` : ""}
            ${t.aspirant_response ? `<div class="reply"><strong>Entrepreneur Follow-up:</strong> ${esc(t.aspirant_response)}</div>` : ""}
          </div>`
          )
          .join("")
      : `<div class="muted">No consultations recorded.</div>`;

  const directivesHtml =
    adminQueries.length > 0
      ? adminQueries
          .map(
            (q) => `
          <div class="scheme-row">
            <div class="row-head">
              <strong>${esc(q.subject)}</strong>
              <span class="badge indigo">${esc(q.status)}</span>
            </div>
            <div class="meta">Requested by ${esc(q.requester_name)} (${esc(q.requester_role)}) on ${esc(String(q.created_at).slice(0, 10))}</div>
            <div class="note">${esc(q.message)}</div>
            ${q.admin_directive ? `<div class="reply"><strong>Admin Directive:</strong> ${esc(q.admin_directive)}</div>` : ""}
          </div>`
          )
          .join("")
      : `<div class="muted">No institutional mentor directives recorded.</div>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FULCRUM Official Dossier — ${esc(profile.full_name)}</title>
<style>
@page { size: A4; margin: 14mm 16mm; }
@media print { .page-break { page-break-before: always; } .no-print { display: none; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Inter', 'Segoe UI', Arial, sans-serif; color: #0F172A; font-size: 11.5px; line-height: 1.55; background: #fff; }
.header-bar { background: #0F172A; color: #fff; padding: 20px 26px; }
.header-bar h1 { font-size: 18px; font-weight: 800; letter-spacing: 0.5px; }
.header-bar .sub { color: #94A3B8; font-size: 11px; margin-top: 3px; }
.meta-strip { background: #F1F5F9; padding: 8px 26px; font-size: 10px; color: #475569; display: flex; justify-content: space-between; border-bottom: 1px solid #E2E8F0; }
.content { padding: 18px 26px; }
h2 { font-size: 14px; font-weight: 800; color: #0F172A; margin: 22px 0 10px; border-bottom: 2px solid #0F172A; padding-bottom: 4px; letter-spacing: 0.4px; }
table { width: 100%; border-collapse: collapse; }
.kv-k { padding: 4px 12px 4px 0; font-weight: 600; color: #475569; width: 190px; vertical-align: top; }
.kv-v { padding: 4px 0; color: #0F172A; }
.card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px 16px; margin-bottom: 10px; }
.subcard, .scheme-row { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 9px 12px; margin-bottom: 7px; }
.ticket-card { background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 6px; padding: 9px 12px; margin-bottom: 7px; }
.timeline-item { border-left: 3px solid #6366F1; padding: 6px 0 6px 14px; margin-bottom: 8px; }
.row-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 3px; }
.meta { font-size: 10.5px; color: #64748B; }
.note { margin-top: 3px; color: #1E293B; }
.reply { margin-top: 5px; padding: 6px 8px; background: #fff; border-radius: 4px; border: 1px solid #E2E8F0; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; margin-right: 4px; }
.badge.indigo { background: #E0E7FF; color: #3730A3; }
.badge.teal { background: #CCFBF1; color: #115E59; }
.badge.amber { background: #FEF3C7; color: #92400E; }
.badge.pink { background: #FCE7F3; color: #9D174D; }
.badge.slate { background: #E2E8F0; color: #334155; }
.muted { color: #64748B; font-style: italic; padding: 4px 0; }
.footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #CBD5E1; font-size: 9.5px; color: #64748B; text-align: center; }
</style>
</head>
<body>
  <div class="header-bar">
    <h1>FULCRUM-INDIA 3.0 — Institutional Venture Dossier</h1>
    <div class="sub">CONFIDENTIAL — Official Entrepreneur Profile, Journey Spine & Governance Record</div>
  </div>
  <div class="meta-strip">
    <span>Document Ref: ${esc(docRef)}</span>
    <span>Generated: ${esc(genTime)}</span>
    <span>Account Status: ${esc(profile.account_status || "ACTIVE")}</span>
  </div>
  <div class="content">
    <h2>1. FOUNDER &amp; DEMOGRAPHIC PROFILE</h2>
    <div class="card">
      <table>
        ${kvRow("Full Name", `<strong>${esc(profile.full_name)}</strong>`)}
        ${kvRow("Account UUID", esc(profile.id))}
        ${kvRow("Email / Phone", `${esc(profile.email)} · ${esc(profile.phone)}`)}
        ${kvRow("Location", `${esc(profile.district)}, ${esc(profile.state || "Tamil Nadu")}`)}
        ${kvRow("Gender / DOB", `${esc(personal.gender || demographics.gender)} · ${esc(personal.dob)}`)}
        ${kvRow("Education & Experience", `${esc(professional.education)} · ${esc(professional.experience || professional.experience_years)}`)}
      </table>
      <div style="margin-top:8px;">${badges.length ? badges.join(" ") : '<span class="badge slate">Standard Category</span>'}</div>
    </div>

    <h2>2. VENTURE &amp; STATUTORY PROFILE</h2>
    <div class="card">
      <table>
        ${kvRow("Business Name", `<strong>${esc(business.business_name)}</strong>`)}
        ${kvRow("Sector / Subsector", `${esc(business.sector)} ${business.subsector ? `(${esc(business.subsector)})` : ""}`)}
        ${kvRow("Stage / Structure", `${esc(business.stage)} · ${esc(business.business_type)}`)}
        ${kvRow("Summary", esc(business.description || business.brief))}
        ${kvRow("Registrations", `Udyam: ${esc(business.udyam_number)} · GST: ${esc(business.gst_number)} · FSSAI: ${esc(business.fssai_number)}`)}
      </table>
    </div>

    <h2>3. ASSIGNED MENTORSHIP &amp; ADVISORY PANEL</h2>
    ${guidesHtml}
    ${smesHtml}

    <h2>4. FORMALLY RELEASED SCHEMES (${releasedSchemes.length})</h2>
    ${releasedHtml}

    <h2>5. DETERMINISTIC ELIGIBLE MATCHES — INDICATIVE ONLY (${matchedSchemes.length})</h2>
    <div class="meta" style="margin-bottom:6px;">Disclaimer: Scheme match scores are deterministic and indicative only — they do not constitute guaranteed funding approval.</div>
    ${matchedHtml}

    <div class="page-break"></div>
    <h2>6. CHRONOLOGICAL BUSINESS JOURNEY SPINE (${journeyEvents.length} Events)</h2>
    ${journeyHtml}

    <h2>7. CONSULTATION HISTORY (${tickets.length})</h2>
    ${ticketsHtml}

    <h2>8. INSTITUTIONAL DIRECTIVES &amp; GOVERNANCE (${adminQueries.length})</h2>
    ${directivesHtml}

    <div class="footer">
      FULCRUM-INDIA 3.0 Serverless Platform · Generated from Authoritative PostgreSQL Records · Ref ${esc(docRef)}
    </div>
  </div>
</body>
</html>`;

  return {
    html,
    filename: `FULCRUM_Dossier_${safeSlug}_${docRef.slice(-8)}.pdf`,
    docRef,
  };
}

/**
 * Attempts PDF rendering via Cloudflare Browser Rendering API (when BROWSER binding
 * is configured). Returns null when running locally without a remote browser binding,
 * allowing callers to serve the print-ready HTML dossier cleanly.
 */
export async function renderPdfViaCloudflareBrowser(
  env: WorkerEnv,
  html: string
): Promise<ArrayBuffer | null> {
  if (!env.BROWSER) return null;
  try {
    const resp = await env.BROWSER.fetch("https://browser-rendering.internal/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        html,
        pdfOptions: {
          format: "A4",
          printBackground: true,
          margin: { top: "14mm", right: "16mm", bottom: "14mm", left: "16mm" },
        },
      }),
    });
    if (!resp.ok) return null;
    return await resp.arrayBuffer();
  } catch {
    return null;
  }
}
