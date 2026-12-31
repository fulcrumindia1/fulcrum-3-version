// =============================================================================
// FULCRUM-INDIA 3.0 — Domain SME Specialist Workspace
// Assigned Cases, Domain Consultations, Case Discussions, Escalation to Admin,
// Mandatory Conflict-of-Interest Declarations, Assignment History & Inactivity.
// =============================================================================

import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, Briefcase, CheckCircle2, Clock, FolderLock, GitBranch, MessageSquare, Scale, Send } from "lucide-react";
import type {
  AssignmentHistoryRow,
  HelpRequestRow,
  InactivityLogRow,
  ProfileRow,
  SmeConflictRow,
} from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Skeleton,
  Textarea,
  UserAvatar,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";
import { JourneySpineView } from "../journey/JourneySpinePage";
import { ConsultationsView } from "../consultations/ConsultationsPage";
import { CaseWorkflowHub } from "../workflows/CaseWorkflowHub";

export function SmeDashboardPage() {
  const { data: caseload = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["caseload", "sme"],
    queryFn: () => api.get<ProfileRow[]>("/relationships/sme/caseload"),
  });
  const { data: tickets = [] } = useQuery<HelpRequestRow[]>({
    queryKey: ["consultations", "sme", "ALL"],
    queryFn: () => api.get<HelpRequestRow[]>("/consultations?workspace=sme"),
  });
  const { data: conflicts = [] } = useQuery<SmeConflictRow[]>({
    queryKey: ["conflicts", "mine"],
    queryFn: () => api.get<SmeConflictRow[]>("/conflicts"),
  });
  const { data: inactivity = [] } = useQuery<InactivityLogRow[]>({
    queryKey: ["inactivity", "sme"],
    queryFn: () => api.get<InactivityLogRow[]>("/inactivity?mentorRole=sme"),
  });
  const { data: history = [] } = useQuery<AssignmentHistoryRow[]>({
    queryKey: ["assignment-history", "sme"],
    queryFn: () => api.get<AssignmentHistoryRow[]>("/relationships/history"),
  });

  const openTickets = tickets.filter((t) => t.status !== "RESOLVED");
  const awaitingMyReply = openTickets.filter((t) => t.status === "OPEN" || t.status === "WAITING_ON_GUIDE_SME");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Domain Specialist Workspace
          </p>
          <h2 className="mt-0.5 text-xl font-black text-foreground">Specialist Advisory Overview</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {awaitingMyReply.length > 0
              ? `${awaitingMyReply.length} domain consultation${awaitingMyReply.length === 1 ? "" : "s"} awaiting your specialist input.`
              : `Assigned to ${caseload.length} active venture case${caseload.length === 1 ? "" : "s"}.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/sme/consultations">
            <Button size="sm" variant="primary">
              <MessageSquare className="h-3.5 w-3.5" /> Open Messages {awaitingMyReply.length > 0 ? `(${awaitingMyReply.length})` : ""}
            </Button>
          </Link>
          <Link to="/sme/cases">
            <Button size="sm" variant="outline">Review Cases &amp; COI</Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link to="/sme/cases"><Card className="hover:border-primary/40 transition-colors"><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Assigned Cases</div><div className="mt-1 text-2xl font-black text-foreground">{caseload.length}</div></CardContent></Card></Link>
        <Link to="/sme/consultations"><Card className="hover:border-primary/40 transition-colors"><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Pending Consultations</div><div className="mt-1 text-2xl font-black text-amber-500">{openTickets.length}</div></CardContent></Card></Link>
        <Link to="/sme/cases"><Card className="hover:border-primary/40 transition-colors"><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">COI Declarations</div><div className="mt-1 text-2xl font-black text-primary">{conflicts.length}</div></CardContent></Card></Link>
        <Card><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Inactivity Alerts</div><div className="mt-1 text-2xl font-black text-rose-500">{inactivity.filter((i) => i.live_status === "Needs Attention").length}</div></CardContent></Card>
      </div>

      {awaitingMyReply.length > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/[0.04]">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-amber-500" /> Specialist Queue</CardTitle>
            <Link to="/sme/consultations" className="text-xs font-bold text-primary hover:underline">Open All Chats →</Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {awaitingMyReply.slice(0, 4).map((t) => (
              <Link
                key={t.id}
                to={`/sme/consultations?id=${t.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 hover:border-primary/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-foreground">{t.aspirant_name || "Entrepreneur"} · {t.subject}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{t.message}</div>
                </div>
                <Badge variant="warning">Respond</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2"><Briefcase className="h-4 w-4 text-amber-600" /> Assigned Specialist Cases</CardTitle>
          <Link to="/sme/cases"><Button size="sm">Open Specialist Workspace</Button></Link>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : caseload.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="h-6 w-6" />}
              title="No Assigned Advisory Cases"
              description="Cases assigned to your specialist domain by Administration will appear here."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {caseload.map((asp) => (
                <Link key={asp.id} to={`/sme/cases?id=${asp.id}`} className="block rounded-xl border border-slate-200 p-4 hover:border-amber-300 hover:bg-amber-50/20 transition-all">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar name={asp.full_name} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{asp.full_name}</div>
                      <div className="truncate text-xs text-muted-foreground">{asp.profile_data?.business?.sector || "Entrepreneur"}</div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {history.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-500" /> Assignment History</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-xs">
            {history.slice(0, 6).map((h) => (
              <div key={h.id} className="flex justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2 text-foreground">
                <span><strong>{h.aspirant_name}</strong> · <Badge variant="warning">{h.action}</Badge> {h.notes}</span>
                <span className="text-muted-foreground">{String(h.created_at).slice(0, 10)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function SmeCasesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: caseload = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["caseload", "sme"],
    queryFn: () => api.get<ProfileRow[]>("/relationships/sme/caseload"),
  });

  const [selectedId, setSelectedId] = useState("");
  const [tab, setTab] = useState<"workflow" | "consultations" | "journey" | "conflict">("workflow");
  const [hasConflict, setHasConflict] = useState(false);
  const [conflictDetails, setConflictDetails] = useState("");
  const [escOpen, setEscOpen] = useState(false);
  const [escSubject, setEscSubject] = useState("");
  const [escMsg, setEscMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const paramId = new URLSearchParams(window.location.search).get("id");
    if (paramId && caseload.some((c) => c.id === paramId)) setSelectedId(paramId);
    else if (!selectedId && caseload[0]) setSelectedId(caseload[0].id);
  }, [caseload, selectedId]);

  const selected = caseload.find((c) => c.id === selectedId) || null;

  const { data: caseConflicts = [] } = useQuery<SmeConflictRow[]>({
    queryKey: ["conflicts", "mine", selectedId],
    queryFn: () => api.get(`/conflicts?aspirantId=${selectedId}`),
    enabled: Boolean(selectedId) && tab === "conflict",
  });

  const handleDeclareConflict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.post("/conflicts", {
        aspirant_id: selectedId,
        has_conflict: hasConflict,
        conflict_details: conflictDetails,
      });
      setConflictDetails("");
      await queryClient.invalidateQueries({ queryKey: ["conflicts"] });
      toast({
        type: hasConflict ? "info" : "success",
        title: hasConflict ? "Conflict of Interest Declared" : "No-Conflict Attestation Recorded",
      });
    } catch (err) {
      toast({ type: "error", title: "Declaration failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleEscalate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.post("/consultations/directives", {
        aspirant_id: selectedId,
        mentor_role: "sme",
        subject: escSubject,
        message: escMsg,
        priority: "HIGH",
      });
      setEscOpen(false);
      setEscSubject("");
      setEscMsg("");
      toast({ type: "success", title: "Roadblock escalated to Fulcrum Directorate" });
    } catch (err) {
      toast({ type: "error", title: "Escalation failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (caseload.length === 0) {
    return (
      <EmptyState
        icon={<Briefcase className="h-6 w-6" />}
        title="No Specialist Cases Assigned"
        description="Assigned cases will appear here with consultations, Journey context, and Conflict-of-Interest governance."
      />
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1 max-w-md">
            <FieldLabel>Select Assigned Entrepreneur Case</FieldLabel>
            <Select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
              {caseload.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name} — {a.profile_data?.business?.business_name || "Enterprise"}
                </option>
              ))}
            </Select>
          </div>
          <Button size="sm" variant="outline" onClick={() => setEscOpen(true)}>
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Escalate Institutional Roadblock
          </Button>
        </CardContent>
      </Card>

      {selected && (
        <>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {[
              { id: "workflow", label: "Case Hub & Referral Brief", icon: <FolderLock className="h-3.5 w-3.5" /> },
              { id: "consultations", label: "Domain Consultations & Notes", icon: <MessageSquare className="h-3.5 w-3.5" /> },
              { id: "journey", label: "Journey Spine", icon: <GitBranch className="h-3.5 w-3.5" /> },
              { id: "conflict", label: "Conflict of Interest", icon: <Scale className="h-3.5 w-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer whitespace-nowrap ${
                  tab === t.id ? "bg-primary text-primary-foreground shadow-sm" : "bg-card text-muted-foreground border border-border hover:text-foreground"
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          {tab === "workflow" && <CaseWorkflowHub aspirantId={selected.id} mode="sme" />}
          {tab === "consultations" && <ConsultationsView workspace="sme" scopedAspirantId={selected.id} />}
          {tab === "journey" && <JourneySpineView aspirantId={selected.id} actorRole="sme" />}
          {tab === "conflict" && (
            <Card>
              <CardHeader><CardTitle>Mandatory Conflict-of-Interest Declaration</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleDeclareConflict} className="space-y-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasConflict}
                      onChange={(e) => setHasConflict(e.target.checked)}
                      className="h-4 w-4 rounded border-input text-destructive"
                    />
                    I have a commercial, financial, or personal conflict of interest with {selected.full_name} and request recusal
                  </label>
                  {hasConflict && (
                    <div>
                      <FieldLabel required>Conflict Disclosure Details</FieldLabel>
                      <Textarea required value={conflictDetails} onChange={(e) => setConflictDetails(e.target.value)} placeholder="Describe the nature of the conflict for Administration review..." />
                    </div>
                  )}
                  <Button type="submit" size="sm" variant={hasConflict ? "danger" : "primary"} loading={busy}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> {hasConflict ? "Submit Recusal Declaration" : "Attest No Conflict"}
                  </Button>
                </form>

                {caseConflicts.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <div className="text-xs font-bold text-foreground">Declaration History</div>
                    {caseConflicts.map((c) => (
                      <div key={c.id} className="flex items-center justify-between rounded-xl border border-border bg-muted/30 p-3 text-xs text-foreground">
                        <span>{c.has_conflict ? "CONFLICT DECLARED" : "No Conflict"} — {c.conflict_details}</span>
                        <Badge variant={c.status === "APPROVED" ? "danger" : c.status === "REJECTED" ? "success" : "warning"}>{c.status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <ModalDialog open={escOpen} onOpenChange={setEscOpen} title="Escalate Roadblock to Administration">
        <form onSubmit={handleEscalate} className="space-y-4">
          <div>
            <FieldLabel required>Subject</FieldLabel>
            <Input required value={escSubject} onChange={(e) => setEscSubject(e.target.value)} placeholder="e.g. Regulatory bottleneck requiring institutional escalation" />
          </div>
          <div>
            <FieldLabel required>Roadblock Summary</FieldLabel>
            <Textarea required value={escMsg} onChange={(e) => setEscMsg(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEscOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}><Send className="h-3.5 w-3.5" /> Send to Directorate</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
