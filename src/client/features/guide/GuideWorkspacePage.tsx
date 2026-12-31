// =============================================================================
// FULCRUM-INDIA 3.0 — Dedicated Guide Workspace
// Unified Entrepreneur Dossier Inspector (Profile + Private Photo + Journey Spine
// + Scheme Gatekeeper + Consultations + Case Discussions + Escalate to Admin +
// Handover History & Inactivity Alerts).
// =============================================================================

import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FolderLock,
  GitBranch,
  Landmark,
  MessageSquare,
  Send,
  Users,
} from "lucide-react";
import type {
  AssignmentHistoryRow,
  HelpRequestRow,
  InactivityLogRow,
  ProfileRow,
} from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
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
import { SchemesDiscoveryView } from "../schemes/SchemesDiscoveryPage";
import { ConsultationsView } from "../consultations/ConsultationsPage";
import { CaseWorkflowHub } from "../workflows/CaseWorkflowHub";

export function GuideDashboardPage() {
  const { session } = useAuth();
  const { data: caseload = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["caseload", "guide"],
    queryFn: () => api.get<ProfileRow[]>("/relationships/guide/caseload"),
  });
  const { data: tickets = [] } = useQuery<HelpRequestRow[]>({
    queryKey: ["consultations", "guide", "ALL"],
    queryFn: () => api.get<HelpRequestRow[]>("/consultations?workspace=guide"),
  });
  const { data: inactivity = [] } = useQuery<InactivityLogRow[]>({
    queryKey: ["inactivity", "guide"],
    queryFn: () => api.get<InactivityLogRow[]>("/inactivity?mentorRole=guide"),
  });
  const { data: history = [] } = useQuery<AssignmentHistoryRow[]>({
    queryKey: ["assignment-history", "guide"],
    queryFn: () => api.get<AssignmentHistoryRow[]>("/relationships/history"),
  });

  const openTickets = tickets.filter((t) => t.status !== "RESOLVED");
  const awaitingMyReply = openTickets.filter((t) => t.status === "OPEN" || t.status === "WAITING_ON_GUIDE_SME");

  return (
    <div className="space-y-6">
      {/* Welcoming Mentor Hero */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Dedicated Guide Workspace
          </p>
          <h2 className="mt-0.5 text-xl font-black text-foreground">Welcome back, {session?.user.full_name}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {awaitingMyReply.length > 0
              ? `You have ${awaitingMyReply.length} entrepreneur conversation${awaitingMyReply.length === 1 ? "" : "s"} awaiting your guidance.`
              : `Managing ${caseload.length} active entrepreneur${caseload.length === 1 ? "" : "s"} with up-to-date responses.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/guide/consultations">
            <Button size="sm" variant="primary">
              <MessageSquare className="h-3.5 w-3.5" /> Open Messages {awaitingMyReply.length > 0 ? `(${awaitingMyReply.length})` : ""}
            </Button>
          </Link>
          <Link to="/guide/aspirants">
            <Button size="sm" variant="outline">Inspect Dossiers</Button>
          </Link>
        </div>
      </div>

      {/* Clickable KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link to="/guide/aspirants"><Card className="hover:border-primary/40 transition-colors"><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Assigned Entrepreneurs</div><div className="mt-1 text-2xl font-black text-foreground">{caseload.length}</div></CardContent></Card></Link>
        <Link to="/guide/consultations"><Card className="hover:border-primary/40 transition-colors"><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Pending Consultations</div><div className="mt-1 text-2xl font-black text-amber-500">{openTickets.length}</div></CardContent></Card></Link>
        <Card><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Inactivity Alerts</div><div className="mt-1 text-2xl font-black text-rose-500">{inactivity.filter((i) => i.live_status === "Needs Attention").length}</div></CardContent></Card>
        <Card><CardContent className="p-5"><div className="text-xs font-semibold text-muted-foreground">Handover Records</div><div className="mt-1 text-2xl font-black text-primary">{history.length}</div></CardContent></Card>
      </div>

      {/* Action-Needed Messages Queue */}
      {awaitingMyReply.length > 0 && (
        <Card className="border-primary/30 bg-primary/[0.03]">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-primary" /> Awaiting Your Reply</CardTitle>
            <Link to="/guide/consultations" className="text-xs font-bold text-primary hover:underline">Open All Chats →</Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {awaitingMyReply.slice(0, 4).map((t) => (
              <Link
                key={t.id}
                to={`/guide/consultations?id=${t.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 hover:border-primary/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-foreground">{t.aspirant_name || "Entrepreneur"} · {t.subject}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{t.message}</div>
                </div>
                <Badge variant="warning">Reply Now</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Caseload Quick Cards */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2"><Users className="h-4 w-4 text-emerald-600" /> Active Mentorship Caseload</CardTitle>
          <Link to="/guide/aspirants"><Button size="sm">Open Full Dossier Workspace</Button></Link>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : caseload.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No Assigned Entrepreneurs Yet"
              description={`Welcome, ${session?.user.full_name}. Assigned entrepreneurs will appear here as soon as Administration assigns your caseload.`}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {caseload.map((asp) => {
                const openCount = openTickets.filter((t) => t.aspirant_id === asp.id).length;
                return (
                  <Link key={asp.id} to={`/guide/aspirants?id=${asp.id}`} className="block rounded-xl border border-slate-200 p-4 hover:border-indigo-300 hover:bg-indigo-50/20 transition-all">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar name={asp.full_name} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-slate-900">{asp.full_name}</div>
                          <div className="truncate text-xs text-slate-500">{asp.profile_data?.business?.business_name || "Enterprise"}</div>
                        </div>
                      </div>
                      {openCount > 0 ? <Badge variant="danger">{openCount} Open</Badge> : <Badge variant="success">Active</Badge>}
                    </div>
                    <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                      <span>{asp.district || "Tamil Nadu"}</span>
                      <span>Profile {asp.completion_pct ?? 0}%</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Inactivity Alerts */}
      {inactivity.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="h-4 w-4 text-amber-600" /> Inactivity &amp; SLA Notices</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {inactivity.slice(0, 6).map((rec) => (
              <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-xs text-foreground">
                <span><strong>{rec.aspirant_name}</strong> · {rec.days_inactive} days inactive ({rec.escalation_stage.replace(/_/g, " ")})</span>
                <Badge variant={rec.live_status === "Needs Attention" ? "danger" : "info"}>{rec.live_status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function GuideAspirantsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: caseload = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["caseload", "guide"],
    queryFn: () => api.get<ProfileRow[]>("/relationships/guide/caseload"),
  });

  const [selectedId, setSelectedId] = useState<string>("");
  const [subTab, setSubTab] = useState<"profile" | "workflow" | "journey" | "schemes" | "consultations" | "directives">("profile");
  const [dirOpen, setDirOpen] = useState(false);
  const [dirSubject, setDirSubject] = useState("");
  const [dirMsg, setDirMsg] = useState("");
  const [dirPriority, setDirPriority] = useState("HIGH");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const paramId = new URLSearchParams(window.location.search).get("id");
    if (paramId && caseload.some((c) => c.id === paramId)) {
      setSelectedId(paramId);
    } else if (!selectedId && caseload[0]) {
      setSelectedId(caseload[0].id);
    }
  }, [caseload, selectedId]);

  const selected = caseload.find((c) => c.id === selectedId) || null;

  const { data: aspPhoto } = useQuery<{ signedUrl: string | null }>({
    queryKey: ["photo", "aspirant", selectedId],
    queryFn: () => api.get(`/profiles/${selectedId}/photo/aspirant`),
    enabled: Boolean(selectedId),
  });

  const { data: directives = [] } = useQuery<HelpRequestRow[]>({
    queryKey: ["directives", "guide", selectedId],
    queryFn: () => api.get(`/consultations/directives?aspirantId=${selectedId}`),
    enabled: Boolean(selectedId) && subTab === "directives",
  });

  const handleSubmitDirective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.post("/consultations/directives", {
        aspirant_id: selectedId,
        mentor_role: "guide",
        subject: dirSubject,
        message: dirMsg,
        priority: dirPriority,
      });
      setDirOpen(false);
      setDirSubject("");
      setDirMsg("");
      await queryClient.invalidateQueries({ queryKey: ["directives", "guide", selectedId] });
      toast({ type: "success", title: "Escalated to Fulcrum Directorate", description: "Aspirant is not notified of internal mentor-admin queries." });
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
        icon={<Users className="h-6 w-6" />}
        title="No Assigned Entrepreneurs"
        description="Once Fulcrum Administration assigns entrepreneurs to your Guide roster, their full dossiers will appear here."
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Entrepreneur Selector Bar */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1 max-w-md">
            <FieldLabel>Select Entrepreneur Dossier</FieldLabel>
            <Select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
              {caseload.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name} — {a.profile_data?.business?.business_name || "Enterprise"} ({a.district || "Tamil Nadu"})
                </option>
              ))}
            </Select>
          </div>
          {selected && (
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <UserAvatar name={selected.full_name} src={aspPhoto?.signedUrl} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-foreground">{selected.full_name}</div>
                <div className="truncate text-xs text-muted-foreground">{selected.email} · {selected.phone || "No phone"}</div>
              </div>
              <Button size="sm" variant="outline" className="w-full sm:w-auto shrink-0" onClick={() => setDirOpen(true)}>
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Escalate to Admin
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dossier Section Tabs */}
      {selected && (
        <>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: "profile", label: "Venture Profile", icon: <Building2 className="h-3.5 w-3.5" /> },
              { id: "workflow", label: "Case Hub (Tasks · Vault · Brief)", icon: <FolderLock className="h-3.5 w-3.5" /> },
              { id: "journey", label: "Journey Spine", icon: <GitBranch className="h-3.5 w-3.5" /> },
              { id: "schemes", label: "Scheme Gatekeeper", icon: <Landmark className="h-3.5 w-3.5" /> },
              { id: "consultations", label: "Consultations & Notes", icon: <MessageSquare className="h-3.5 w-3.5" /> },
              { id: "directives", label: "Admin Directives", icon: <Send className="h-3.5 w-3.5" /> },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  subTab === t.id ? "bg-primary text-primary-foreground shadow-sm" : "bg-card text-muted-foreground border border-border hover:text-foreground"
                }`}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>

          {subTab === "profile" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>Business Overview</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div><strong>Venture:</strong> {selected.profile_data?.business?.business_name || "—"}</div>
                  <div><strong>Sector:</strong> {selected.profile_data?.business?.sector || "—"}</div>
                  <div><strong>Stage:</strong> {selected.profile_data?.business?.stage || "—"}</div>
                  <div><strong>Structure:</strong> {selected.profile_data?.business?.business_type || "—"}</div>
                  <div><strong>Description:</strong> {selected.profile_data?.business?.description || "—"}</div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Eligibility &amp; Statutory Quotas</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div><strong>District / State:</strong> {selected.district || "—"}, {selected.state || "Tamil Nadu"}</div>
                  <div><strong>Category:</strong> {selected.profile_data?.demographics?.founder_category || "General"}</div>
                  <div><strong>Women Equity:</strong> {selected.profile_data?.demographics?.women_equity_pct ?? 0}%</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selected.profile_data?.demographics?.is_dpiit_recognized && <Badge variant="success">DPIIT</Badge>}
                    {selected.profile_data?.demographics?.is_startuptn_registered && <Badge variant="success">StartupTN</Badge>}
                    {selected.profile_data?.demographics?.is_udyam_registered && <Badge variant="brand">Udyam</Badge>}
                    {selected.profile_data?.demographics?.is_gst_registered && <Badge variant="default">GST</Badge>}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {subTab === "workflow" && <CaseWorkflowHub aspirantId={selected.id} mode="guide" />}
          {subTab === "journey" && <JourneySpineView aspirantId={selected.id} actorRole="guide" canDownloadDossier />}
          {subTab === "schemes" && <SchemesDiscoveryView targetAspirantId={selected.id} mode="guide" />}
          {subTab === "consultations" && <ConsultationsView workspace="guide" scopedAspirantId={selected.id} />}
          {subTab === "directives" && (
            <div className="space-y-3">
              {directives.length === 0 ? (
                <EmptyState
                  icon={<Send className="h-5 w-5" />}
                  title="No Admin Directives for This Case"
                  description="Escalate institutional roadblocks or request Co-Guide / Domain SME support directly from Administration."
                  action={<Button size="sm" onClick={() => setDirOpen(true)}>Submit Admin Inquiry</Button>}
                />
              ) : (
                directives.map((d) => (
                  <Card key={d.id}>
                    <CardContent className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground">{d.subject}</span>
                        <Badge variant={d.status === "DIRECTIVE_ISSUED" ? "success" : "warning"}>{d.status}</Badge>
                      </div>
                      <p className="text-muted-foreground">{d.message}</p>
                      {d.admin_directive && (
                        <div className="rounded-lg border border-primary/20 bg-primary/10 p-3 text-foreground">
                          <strong>Official Admin Directive:</strong> {d.admin_directive}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Escalate to Admin Modal */}
      <ModalDialog open={dirOpen} onOpenChange={setDirOpen} title="Request Administrative Directive (Internal)">
        <form onSubmit={handleSubmitDirective} className="space-y-4">
          <div>
            <FieldLabel>Priority</FieldLabel>
            <Select value={dirPriority} onChange={(e) => setDirPriority(e.target.value)}>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </Select>
          </div>
          <div>
            <FieldLabel required>Roadblock / Request Subject</FieldLabel>
            <Input required value={dirSubject} onChange={(e) => setDirSubject(e.target.value)} placeholder="e.g. Request Domain SME for GST & Export Compliance" />
          </div>
          <div>
            <FieldLabel required>Institutional Details</FieldLabel>
            <Textarea required value={dirMsg} onChange={(e) => setDirMsg(e.target.value)} placeholder="Explain the administrative intervention needed..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDirOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}><CheckCircle2 className="h-4 w-4" /> Submit to Directorate</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
