// =============================================================================
// FULCRUM-INDIA 3.0 — Mandatory Legal Terms, NDA, Temp Password & Closure Gates
// Enforces:
// 1. Pending Deletion grace banner with one-click cancel closure
// 2. Mandatory first-login temporary password replacement
// 3. Platform Terms & Conditions signature ("I ACCEPT" + Legal Name + Checkbox)
// 4. Mandatory Guide/SME NDA execution before entering mentor workspaces
// =============================================================================

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileSignature, KeyRound, ShieldCheck } from "lucide-react";
import type { LegalDocumentRow } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import { Button, FieldLabel, Input, PasswordInput } from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

export function LegalAndLifecycleGate() {
  const { session, activeWorkspace, refreshSession, setActiveWorkspace } = useAuth();
  const { toast } = useToast();

  // Temp password state
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdLoading, setPwdLoading] = useState(false);

  // Legal signature state
  const [typedName, setTypedName] = useState("");
  const [typedPhrase, setTypedPhrase] = useState("");
  const [checked, setChecked] = useState(false);
  const [legalLoading, setLegalLoading] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const needsTerms = Boolean(session && !session.is_sole_admin && !session.terms_accepted);
  const needsMentorNda = Boolean(
    session &&
      !session.is_sole_admin &&
      ((activeWorkspace === "guide" && (!session.nda_accepted_guide || session.pending_nda_roles.includes("guide"))) ||
        (activeWorkspace === "sme" && (!session.nda_accepted_sme || session.pending_nda_roles.includes("sme"))))
  );

  const activeDocType = needsTerms ? "terms_and_conditions" : needsMentorNda ? "nda_dual" : null;

  const { data: legalDoc } = useQuery<LegalDocumentRow>({
    queryKey: ["legal", "doc", activeDocType],
    queryFn: () => api.get<LegalDocumentRow>(`/legal/documents/${activeDocType}`),
    enabled: Boolean(activeDocType),
  });

  if (!session) return null;

  // 1. Pending Deletion Grace Period Gate
  if (session.account_status === "PENDING_DELETION") {
    const handleCancelDeletion = async () => {
      setCancelLoading(true);
      try {
        await api.post(`/accounts/${session.user.id}/cancel-deletion`, {
          reason: "Cancelled by account owner during 30-day grace window.",
        });
        await refreshSession();
        toast({ type: "success", title: "Account closure cancelled", description: "Your account is active again." });
      } catch (err) {
        toast({ type: "error", title: "Cancellation failed", description: err instanceof ApiClientError ? err.message : "Error" });
      } finally {
        setCancelLoading(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl">
          <div className="mb-3 flex items-center gap-3 text-amber-500">
            <AlertTriangle className="h-6 w-6" />
            <h2 className="text-lg font-extrabold text-foreground">Account Closure Scheduled</h2>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your account is currently in the closure review grace period (scheduled review:{" "}
            <strong className="text-foreground">{session.deletion_scheduled_for?.slice(0, 10) || "Pending"}</strong>). Ordinary operations are paused, while all historical records remain preserved.
          </p>
          <div className="mt-5 flex gap-3">
            <Button className="flex-1" loading={cancelLoading} onClick={handleCancelDeletion}>
              Cancel Closure &amp; Restore Access
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Mandatory Temporary Password Replacement Gate
  if (session.requires_password_change) {
    const handlePwdSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg(null);
      if (newPwd !== confirmPwd) {
        setErrorMsg("Passwords do not match.");
        return;
      }
      setPwdLoading(true);
      try {
        await api.post("/auth/change-password", { new_password: newPwd, confirm_password: confirmPwd });
        await refreshSession();
        toast({ type: "success", title: "Password updated", description: "Your permanent password is now active." });
      } catch (err) {
        setErrorMsg(err instanceof ApiClientError ? err.message : "Could not change password.");
      } finally {
        setPwdLoading(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl">
          <div className="mb-3 flex items-center gap-2.5 text-primary">
            <KeyRound className="h-5 w-5" />
            <h2 className="text-lg font-extrabold text-foreground">Replace Temporary Password</h2>
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            Your account was provisioned with a temporary credential. Please set a private password before accessing FULCRUM.
          </p>
          <form onSubmit={handlePwdSubmit} className="space-y-3">
            {errorMsg && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">{errorMsg}</div>}
            <div>
              <FieldLabel required>New Password (min 8 chars)</FieldLabel>
              <PasswordInput required minLength={8} showStrength autoComplete="new-password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
            </div>
            <div>
              <FieldLabel required>Confirm New Password</FieldLabel>
              <PasswordInput required minLength={8} autoComplete="new-password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} />
              {confirmPwd.length > 0 && (
                <p className={`mt-1 text-[11px] font-semibold ${newPwd === confirmPwd ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                  {newPwd === confirmPwd ? "Passwords match ✓" : "Passwords do not match"}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" loading={pwdLoading}>Save Permanent Password</Button>
          </form>
        </div>
      </div>
    );
  }

  // 3. Mandatory Terms & Conditions OR Mentor NDA Execution Gate
  if (activeDocType) {
    const handleSign = async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg(null);
      setLegalLoading(true);
      try {
        await api.post("/legal/accept", {
          doc_type: activeDocType,
          typed_legal_name: typedName.trim(),
          typed_acceptance_phrase: typedPhrase.trim().toUpperCase(),
          checkbox_confirmed: checked,
        });
        setTypedName("");
        setTypedPhrase("");
        setChecked(false);
        await refreshSession();
        toast({
          type: "success",
          title: activeDocType === "terms_and_conditions" ? "Terms & Conditions Accepted" : "Confidentiality NDA Executed",
          description: "Your signed acceptance has been recorded in the immutable audit trail.",
        });
      } catch (err) {
        setErrorMsg(err instanceof ApiClientError ? err.message : "Could not record legal acceptance.");
      } finally {
        setLegalLoading(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
        <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-2xl">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileSignature className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-foreground">
                  {legalDoc?.title || (needsTerms ? "Platform Terms & Conditions" : "Confidentiality & Non-Disclosure Agreement (NDA)")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Version {legalDoc?.version || "1.0.0"} · Mandatory Institutional Execution Required
                </p>
              </div>
            </div>
            {needsMentorNda && session.active_roles.includes("aspirant") && (
              <Button variant="outline" size="sm" onClick={() => setActiveWorkspace("aspirant")}>
                Return to Entrepreneur
              </Button>
            )}
          </div>

          <div className="my-4 flex-1 min-h-0 overflow-y-auto rounded-xl border border-border bg-muted/40 p-4 text-xs leading-relaxed text-foreground whitespace-pre-wrap font-mono">
            {legalDoc?.content || "Loading legal agreement..."}
          </div>

          <form onSubmit={handleSign} className="space-y-3 border-t border-border pt-4">
            {errorMsg && <div className="rounded-xl bg-destructive/10 p-2.5 text-xs font-medium text-destructive">{errorMsg}</div>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel required>Full Legal Name</FieldLabel>
                <Input
                  required
                  placeholder={session.user.full_name}
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel required>Type exactly: I ACCEPT</FieldLabel>
                <Input
                  required
                  placeholder="I ACCEPT"
                  value={typedPhrase}
                  onChange={(e) => setTypedPhrase(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
              />
              <span>
                I have read, understood, and agree to be legally bound by this institutional agreement. A cryptographic SHA-256 hash of this document and timestamp will be stored.
              </span>
            </label>
            <Button
              type="submit"
              className="w-full"
              loading={legalLoading}
              disabled={!checked || typedPhrase.trim().toUpperCase() !== "I ACCEPT" || typedName.trim().length < 3}
            >
              <ShieldCheck className="h-4 w-4" /> Sign &amp; Activate Access
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return null;
}
