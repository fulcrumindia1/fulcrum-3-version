// =============================================================================
// FULCRUM-INDIA 3.0 — Legal Terms & Mandatory NDA Service
// Behavioral parity with services/legal.py
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { LegalAcceptanceRow, LegalDocumentRow } from "@shared/types/database";
import { AppError } from "../lib/errors";

export const DEFAULT_TERMS_CONTENT = `FULCRUM-INDIA PLATFORM TERMS & CONDITIONS
Version 1.0.0 — Effective Date: 2026-09-01

1. PURPOSE & SCOPE
Fulcrum-India is an enterprise guidance operating system designed to assist entrepreneurs in Tamil Nadu and India by coordinating mentorship, journey documentation, and funding scheme intelligence.

2. USER CONDUCT & ACCURACY OF DATA
Entrepreneurs, Guides, Subject Matter Experts (SMEs), and Administrators agree to provide accurate, up-to-date venture information and respect intellectual property.

3. SCHEME RECOMMENDATIONS & DISCLAIMER
Scheme matching scores and recommendations are strictly indicative ("Recommended" or "Potentially Eligible") based on deterministic algorithms and do not constitute a legal grant guarantee or financial approval.

4. PRIVACY & DATA GOVERNANCE
User profile data is protected under institutional governance and Row Level Security. Data is shared with designated Guides and SMEs solely for authorized advisory engagements.

5. TERMINATION & MODIFICATION
Administration reserves the right to suspend accounts violating professional ethics or confidentiality agreements.`;

export const DEFAULT_NDA_CONTENT = `FULCRUM-INDIA CONFIDENTIALITY & NON-DISCLOSURE AGREEMENT (NDA)
For Certified Guides and Domain Subject Matter Experts (SMEs)
Version 1.0.0 — Effective Date: 2026-09-01

1. CONFIDENTIAL INFORMATION
As an institutional mentor (Guide) or specialist advisory consultant (SME), you will receive access to proprietary business plans, financial projections, GST details, trade secrets, intellectual property, private journey events, and funding strategies of grassroots entrepreneurs.

2. MANDATORY CONFIDENTIALITY OBLIGATION
You agree to maintain strict confidentiality of all entrepreneur information. You shall not disclose, copy, distribute, commercialize, or use any entrepreneur data for any purpose other than providing authorized guidance through Fulcrum-India.

3. CONFLICT OF INTEREST
You must promptly disclose any commercial, financial, or personal interest in an entrepreneur's venture or direct competitors before engaging in advisory consults.

4. NON-CIRCUMVENTION
You shall not independently solicit, contract, or transact with assigned entrepreneurs outside the governing framework of Fulcrum-India without prior administrative approval.

5. REMEDIES & GOVERNING LAW
Breach of this agreement shall result in immediate revocation of mentor privileges and may result in legal remedies under the Indian Contract Act, 1872 and Information Technology Act, 2000.`;

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getActiveLegalDocument(
  client: SupabaseClient,
  docType: "terms_and_conditions" | "nda_guide" | "nda_sme" | "nda_dual"
): Promise<LegalDocumentRow> {
  const queryType = docType === "nda_guide" || docType === "nda_sme" ? "nda_dual" : docType;

  const { data } = await client
    .from("legal_documents")
    .select("*")
    .in("doc_type", docType === queryType ? [docType] : [docType, "nda_dual"])
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1);

  const found = (data?.[0] as LegalDocumentRow | undefined) ?? null;
  if (found && (found.content?.length ?? 0) >= 500) {
    return found;
  }

  const isTerms = docType === "terms_and_conditions";
  const content = isTerms ? DEFAULT_TERMS_CONTENT : DEFAULT_NDA_CONTENT;
  return {
    id: isTerms ? "terms_v1_0" : "nda_dual_v1_0",
    doc_type: isTerms ? "terms_and_conditions" : "nda_dual",
    version: "1.0.0",
    title: isTerms
      ? "Fulcrum-India Platform Terms & Conditions"
      : "Fulcrum-India Confidentiality & Non-Disclosure Agreement (Guide & SME)",
    content,
    content_hash: await sha256Hex(content),
    roles_covered: isTerms ? ["aspirant", "guide", "sme", "admin"] : ["guide", "sme"],
    effective_date: "2026-09-01",
    is_mandatory: true,
    is_active: true,
    created_at: new Date().toISOString(),
  };
}

export async function checkUserNdaAccepted(
  adminClient: SupabaseClient,
  userId: string,
  role: string
): Promise<boolean> {
  if (!userId || !["guide", "sme"].includes(role)) return true;
  const { data } = await adminClient
    .from("legal_acceptances")
    .select("doc_type, roles_covered")
    .eq("user_id", userId)
    .in("doc_type", ["nda_dual", "nda_guide", "nda_sme"]);

  for (const acc of data || []) {
    const dt = String(acc.doc_type || "");
    const covered = Array.isArray(acc.roles_covered) ? acc.roles_covered : [];
    if (dt === "nda_dual" || dt === `nda_${role}` || covered.includes(role)) {
      return true;
    }
  }
  return false;
}

export async function recordLegalAcceptance(
  adminClient: SupabaseClient,
  params: {
    userId: string;
    userEmail: string;
    docType: "terms_and_conditions" | "nda_guide" | "nda_sme" | "nda_dual";
    typedLegalName: string;
    typedAcceptancePhrase: string;
    checkboxConfirmed: boolean;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<{ acceptance: LegalAcceptanceRow; activatedRoles: string[] }> {
  if (!params.checkboxConfirmed) {
    throw new AppError(400, "LEGAL_CHECKBOX_REQUIRED", "You must check the confirmation checkbox.");
  }
  if (params.typedAcceptancePhrase.trim().toUpperCase() !== "I ACCEPT") {
    throw new AppError(400, "LEGAL_PHRASE_MISMATCH", "You must explicitly type 'I ACCEPT' in the confirmation box.");
  }
  if (params.typedLegalName.trim().length < 3) {
    throw new AppError(400, "LEGAL_NAME_REQUIRED", "Please enter your full legal name.");
  }

  const doc = await getActiveLegalDocument(adminClient, params.docType);
  const docHash = doc.content_hash || (await sha256Hex(doc.content));
  const rolesCovered = Array.isArray(doc.roles_covered) ? doc.roles_covered : [params.docType];
  const nowIso = new Date().toISOString();

  const record = {
    id: crypto.randomUUID(),
    user_id: params.userId,
    document_id: doc.id,
    doc_type: params.docType,
    doc_version: doc.version,
    doc_hash: docHash,
    user_email_snapshot: params.userEmail,
    typed_legal_name: params.typedLegalName.trim(),
    typed_acceptance_phrase: "I ACCEPT",
    checkbox_confirmed: true,
    roles_covered: rolesCovered,
    ip_address: params.ipAddress || "0.0.0.0",
    user_agent: params.userAgent || "FulcrumWeb/3.0",
    status: "ACCEPTED",
    accepted_at: nowIso,
  };

  const { data, error } = await adminClient
    .from("legal_acceptances")
    .insert(record)
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError(500, "LEGAL_PERSIST_FAILED", `Failed to persist legal acceptance: ${error?.message ?? "unknown"}`);
  }

  // Activate any pending_nda roles covered by this NDA (NEVER activates revoked roles!)
  const activatedRoles: string[] = [];
  if (params.docType !== "terms_and_conditions") {
    const { data: pendingRows } = await adminClient
      .from("user_roles")
      .select("role, status")
      .eq("user_id", params.userId)
      .eq("status", "pending_nda");

    for (const row of pendingRows || []) {
      const r = String(row.role);
      if (rolesCovered.includes(r) || params.docType === "nda_dual" || params.docType === `nda_${r}`) {
        const { data: updated } = await adminClient
          .from("user_roles")
          .update({
            status: "active",
            activated_at: nowIso,
            updated_at: nowIso,
          })
          .eq("user_id", params.userId)
          .eq("role", r)
          .eq("status", "pending_nda")
          .select("role");
        if (updated && updated.length > 0) {
          activatedRoles.push(r);
        }
      }
    }
  }

  return { acceptance: data as LegalAcceptanceRow, activatedRoles };
}

export async function listLegalAcceptances(
  adminClient: SupabaseClient,
  filters: { userId?: string; docType?: string } = {}
): Promise<LegalAcceptanceRow[]> {
  let q = adminClient.from("legal_acceptances").select("*").order("accepted_at", { ascending: false }).limit(500);
  if (filters.userId) q = q.eq("user_id", filters.userId);
  if (filters.docType) q = q.eq("doc_type", filters.docType);
  const { data } = await q;
  return (data || []) as LegalAcceptanceRow[];
}
