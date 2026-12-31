// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Area 13: Account Lifecycle, Archive & Legal Hold
// Upgraded with accessible ConfirmActionModal (zero native window.prompt)
// and full Dark/Light semantic token alignment.
// =============================================================================

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Archive, History, Lock, RotateCcw, ShieldCheck, Unlock } from "lucide-react";
import type { AccountLifecycleLogRow, ArchiveImpactPreview, ProfileRow } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmActionModal,
  FieldLabel,
  ModalDialog,
  Skeleton,
  Textarea,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

interface PendingLifecyclePrompt {
  userId: string;
  userName: string;
  kind: "suspend" | "resume" | "restore" | "cancel-deletion" | "legal-hold-on" | "legal-hold-off";
  title: string;
  description: string;
  confirmLabel: string;
  variant: "primary" | "danger" | "success";
  defaultReason: string;
}

export function AdminAccountsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"ACTIVE" | "TEMPORARILY_SUSPENDED" | "ARCHIVED" | "PENDING_DELETION" | "LOGS">("ACTIVE");
  const [previewUserId, setPreviewUserId] = useState<string | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingLifecyclePrompt | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: accounts = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["admin", "accounts", tab],
    queryFn: () => api.get(`/accounts?status=${tab}`),
    enabled: tab !== "LOGS",
  });

  const { data: logs = [] } = useQuery<AccountLifecycleLogRow[]>({
    queryKey: ["admin", "account-logs"],
    queryFn: () => api.get("/accounts/logs"),
    enabled: tab === "LOGS",
  });

  const { data: preview } = useQuery<ArchiveImpactPreview>({
    queryKey: ["admin", "archive-preview", previewUserId],
    queryFn: () => api.get(`/accounts/${previewUserId}/archive-preview`),
    enabled: Boolean(previewUserId),
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "account-logs"] }),
    ]);
  };

  const executePendingAction = async (reason: string) => {
    if (!pendingAction) return;
    setBusy(true);
    try {
      if (pendingAction.kind === "legal-hold-on" || pendingAction.kind === "legal-hold-off") {
        const enabled = pendingAction.kind === "legal-hold-on";
        await api.post(`/accounts/${pendingAction.userId}/legal-hold`, { enabled, reason });
        toast({ type: "info", title: enabled ? "Legal Hold applied" : "Legal Hold released" });
      } else {
        await api.post(`/accounts/${pendingAction.userId}/${pendingAction.kind}`, { reason });
        toast({ type: "success", title: `Account ${pendingAction.kind} completed` });
      }
      setPendingAction(null);
      await refresh();
    } catch (err) {
      toast({ type: "error", title: "Action rejected", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const confirmArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewUserId) return;
    setBusy(true);
    try {
      await api.post(`/accounts/${previewUserId}/archive`, { reason: archiveReason });
      setPreviewUserId(null);
      setArchiveReason("");
      await refresh();
      toast({ type: "success", title: "Account archived with safe mentor handover" });
    } catch (err) {
      toast({ type: "error", title: "Archival aborted", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: "ACTIVE", label: "Active Accounts" },
          { id: "TEMPORARILY_SUSPENDED", label: "Suspended" },
          { id: "ARCHIVED", label: "Archived" },
          { id: "PENDING_DELETION", label: "Pending Closure (Grace)" },
          { id: "LOGS", label: "Immutable Action History" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer transition-all ${
              tab === t.id
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-card text-muted-foreground border border-border hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "LOGS" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" /> Append-Only Account Lifecycle Audit Log ({logs.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {logs.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
                <span>
                  <Badge variant="brand">{l.action}</Badge>{" "}
                  <span className="font-mono text-[11px] text-muted-foreground">{l.user_id.slice(0, 8)}</span>{" "}
                  <span className="text-foreground">
                    {l.previous_status} → <strong>{l.new_status}</strong>
                  </span>{" "}
                  <span className="text-muted-foreground">· {l.reason}</span>
                </span>
                <span className="text-muted-foreground">{new Date(l.created_at).toLocaleString()}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : accounts.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-xs text-muted-foreground">No accounts in status {tab}.</CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {accounts.map((u) => {
            const isAdmin = u.role === "admin";
            return (
              <Card key={u.id}>
                <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between text-xs">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{u.full_name}</span>
                      <span className="text-muted-foreground">{u.email}</span>
                      <Badge variant="brand">{u.role.toUpperCase()}</Badge>
                      {u.legal_hold && (
                        <Badge variant="danger">
                          <Lock className="h-3 w-3" /> LEGAL HOLD
                        </Badge>
                      )}
                      {isAdmin && (
                        <Badge variant="success">
                          <ShieldCheck className="h-3 w-3" /> Sole Admin Immune
                        </Badge>
                      )}
                    </div>
                    {u.lifecycle_reason && <p className="mt-1 text-muted-foreground">Note: {u.lifecycle_reason}</p>}
                    {u.deletion_scheduled_for && (
                      <p className="mt-0.5 font-semibold text-amber-600 dark:text-amber-400">
                        Scheduled Review: {u.deletion_scheduled_for.slice(0, 10)}
                      </p>
                    )}
                  </div>

                  {!isAdmin && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setPendingAction({
                            userId: u.id,
                            userName: u.full_name,
                            kind: u.legal_hold ? "legal-hold-off" : "legal-hold-on",
                            title: u.legal_hold ? `Release Legal Hold — ${u.full_name}` : `Apply Legal Hold — ${u.full_name}`,
                            description: u.legal_hold
                              ? "Allows normal lifecycle transitions once compliance review concludes."
                              : "Blocks archival and account closure until explicitly released.",
                            confirmLabel: u.legal_hold ? "Release Hold" : "Apply Legal Hold",
                            variant: u.legal_hold ? "primary" : "danger",
                            defaultReason: u.legal_hold
                              ? "Compliance review concluded"
                              : "Audit & compliance preservation hold",
                          })
                        }
                      >
                        {u.legal_hold ? (
                          <>
                            <Unlock className="h-3.5 w-3.5" /> Release Hold
                          </>
                        ) : (
                          <>
                            <Lock className="h-3.5 w-3.5 text-amber-500" /> Legal Hold
                          </>
                        )}
                      </Button>

                      {tab === "ACTIVE" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              setPendingAction({
                                userId: u.id,
                                userName: u.full_name,
                                kind: "suspend",
                                title: `Suspend Account — ${u.full_name}`,
                                description: "Temporarily pauses sign-in and workspace access while preserving all data.",
                                confirmLabel: "Suspend Account",
                                variant: "danger",
                                defaultReason: "Administrative temporary suspension",
                              })
                            }
                          >
                            Suspend
                          </Button>
                          <Button size="sm" variant="danger" disabled={busy} onClick={() => setPreviewUserId(u.id)}>
                            <Archive className="h-3.5 w-3.5" /> Archive (Preview Impact)
                          </Button>
                        </>
                      )}

                      {tab === "TEMPORARILY_SUSPENDED" && (
                        <Button
                          size="sm"
                          variant="success"
                          disabled={busy}
                          onClick={() =>
                            setPendingAction({
                              userId: u.id,
                              userName: u.full_name,
                              kind: "resume",
                              title: `Resume Account — ${u.full_name}`,
                              description: "Restores active access without automatically restoring previously revoked roles.",
                              confirmLabel: "Resume Account",
                              variant: "success",
                              defaultReason: "Suspension review cleared",
                            })
                          }
                        >
                          Resume Account
                        </Button>
                      )}

                      {(tab === "ARCHIVED" || tab === "PENDING_DELETION") && (
                        <Button
                          size="sm"
                          variant="success"
                          disabled={busy}
                          onClick={() =>
                            setPendingAction({
                              userId: u.id,
                              userName: u.full_name,
                              kind: "restore",
                              title: `Restore Account — ${u.full_name}`,
                              description: "Preserves original UUID and historical audit records; revoked roles remain revoked.",
                              confirmLabel: "Restore Account",
                              variant: "success",
                              defaultReason: "Administrative account restoration",
                            })
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Restore Account
                        </Button>
                      )}

                      {tab === "PENDING_DELETION" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            setPendingAction({
                              userId: u.id,
                              userName: u.full_name,
                              kind: "cancel-deletion",
                              title: `Cancel Closure — ${u.full_name}`,
                              description: "Cancels the pending 30-day closure request and returns the account to active status.",
                              confirmLabel: "Cancel Closure",
                              variant: "primary",
                              defaultReason: "Closure cancelled by Administration",
                            })
                          }
                        >
                          Cancel Closure
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Archive Impact Preview Modal */}
      <ModalDialog
        open={Boolean(previewUserId)}
        onOpenChange={(o) => !o && setPreviewUserId(null)}
        title="Forensic Archive Impact Preview"
        description="Review active caseload handover impact before archiving. Historical records & UUID remain preserved."
      >
        {!preview ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <form onSubmit={confirmArchive} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/40 p-4">
              <div><strong>Guide Cases Handed Over:</strong> {preview.assigned_guide_cases_count}</div>
              <div><strong>SME Cases Handed Over:</strong> {preview.assigned_sme_cases_count}</div>
              <div className={preview.orphaned_guide_cases_count > 0 ? "text-destructive font-bold" : ""}>
                <strong>Orphaned Guide Cases:</strong> {preview.orphaned_guide_cases_count}
              </div>
              <div className={preview.orphaned_sme_cases_count > 0 ? "text-destructive font-bold" : ""}>
                <strong>Orphaned SME Cases:</strong> {preview.orphaned_sme_cases_count}
              </div>
              <div><strong>Open Consultations Re-routed:</strong> {preview.open_consultations_count}</div>
              <div><strong>Legal Hold:</strong> {preview.legal_hold ? "ACTIVE" : "None"}</div>
            </div>

            {preview.orphaned_guide_cases_count > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{preview.orphaned_guide_cases_count} entrepreneur(s) have no co-guide and will enter the Admin reassignment queue.</span>
              </div>
            )}

            <div>
              <FieldLabel required>Official Archival Reason (Recorded in Immutable Audit Log)</FieldLabel>
              <Textarea
                required
                minLength={3}
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder="Provide clear institutional archival reason..."
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPreviewUserId(null)}>Cancel</Button>
              <Button type="submit" variant="danger" loading={busy} disabled={!preview.is_archive_eligible}>
                Confirm Archive &amp; Safe Handover
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Clean Audit-Reason Modal (Replaces native window.prompt) */}
      <ConfirmActionModal
        open={Boolean(pendingAction)}
        onOpenChange={(o) => !o && setPendingAction(null)}
        title={pendingAction?.title || "Confirm Action"}
        description={pendingAction?.description}
        confirmLabel={pendingAction?.confirmLabel || "Confirm"}
        confirmVariant={pendingAction?.variant || "primary"}
        requireReason
        defaultReason={pendingAction?.defaultReason || ""}
        loading={busy}
        onConfirm={executePendingAction}
      />
    </div>
  );
}
