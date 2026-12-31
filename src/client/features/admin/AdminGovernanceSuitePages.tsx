// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Areas 7–12
//  7. Multi-Role Grants          8. Legal & NDA Records
//  9. Confidential Complaints   10. Inactivity & Aspirant Engagement Monitor
// 11. Contact Aspirants         12. SME Conflict Governance
// =============================================================================

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  RefreshCw,
  Scale,
  ShieldAlert,
  UserCog,
} from "lucide-react";
import { ASPIRANT_CONTACT_PURPOSES } from "@shared/constants/taxonomy";
import {
  generateGmailComposeUrl,
  generateWhatsAppUrl,
  getAspirantContactTemplate,
  getInactivityContactTemplate,
} from "@shared/domain/profile-completion";
import type {
  AspirantEngagementEntry,
  ExternalContactLogRow,
  GuideComplaintRow,
  InactivityLogRow,
  LegalAcceptanceRow,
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
  ConfirmActionModal,
  FieldLabel,
  Input,
  Select,
  Skeleton,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

// ── AREA 7: MULTI-ROLE GRANTS ──
export function AdminRolesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: users = [], isLoading } = useQuery<ProfileRow[]>({
    queryKey: ["admin", "multi-role-users"],
    queryFn: () => api.get("/roles/multi-role-users"),
  });

  const filtered = users.filter((u) =>
    `${u.full_name} ${u.email}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  const [pendingRoleOp, setPendingRoleOp] = useState<{
    endpoint: "suspend" | "revoke";
    userId: string;
    userName: string;
    role: "aspirant" | "guide" | "sme";
  } | null>(null);

  const mutateRole = async (endpoint: string, userId: string, role: "aspirant" | "guide" | "sme", reason = "") => {
    setBusy(true);
    try {
      await api.post(`/roles/${endpoint}`, { user_id: userId, role, reason });
      setPendingRoleOp(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "multi-role-users"] });
      toast({ type: "success", title: `Role ${endpoint} applied (${role.toUpperCase()})` });
    } catch (err) {
      toast({ type: "error", title: "Role operation failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Input className="max-w-md" placeholder="Filter users by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
      {isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((u) => (
            <Card key={u.id}>
              <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{u.full_name}</span>
                    <span className="text-xs text-slate-500">{u.email}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(u.role_grants || []).map((g) => (
                      <Badge
                        key={`${u.id}-${g.role}`}
                        variant={
                          g.status === "active"
                            ? "success"
                            : g.status === "pending_nda"
                              ? "warning"
                              : g.status === "suspended"
                                ? "info"
                                : "danger"
                        }
                      >
                        {g.role.toUpperCase()}: {g.status}
                      </Badge>
                    ))}
                  </div>
                </div>
                {u.role !== "admin" && (
                  <div className="flex flex-wrap gap-1.5">
                    {(["guide", "sme"] as const).map((r) => {
                      const grant = u.role_grants?.find((g) => g.role === r);
                      if (!grant || grant.status === "revoked") {
                        return (
                          <Button key={r} size="sm" variant="subtle" disabled={busy} onClick={() => void mutateRole("grant", u.id, r)}>
                            <UserCog className="h-3.5 w-3.5" /> Grant {r.toUpperCase()}
                          </Button>
                        );
                      }
                      if (grant.status === "suspended") {
                        return (
                          <Button key={r} size="sm" variant="success" disabled={busy} onClick={() => void mutateRole("reinstate", u.id, r)}>
                            Reinstate {r.toUpperCase()}
                          </Button>
                        );
                      }
                      return (
                        <React.Fragment key={r}>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setPendingRoleOp({ endpoint: "suspend", userId: u.id, userName: u.full_name, role: r })}
                          >
                            Suspend {r.toUpperCase()}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => setPendingRoleOp({ endpoint: "revoke", userId: u.id, userName: u.full_name, role: r })}
                          >
                            Revoke {r.toUpperCase()}
                          </Button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(pendingRoleOp)}
        onOpenChange={(o) => !o && setPendingRoleOp(null)}
        title={`${pendingRoleOp?.endpoint === "revoke" ? "Revoke" : "Suspend"} ${pendingRoleOp?.role.toUpperCase()} Role — ${pendingRoleOp?.userName || ""}`}
        description={
          pendingRoleOp?.endpoint === "revoke"
            ? "Immediately invalidates workspace access and unassigns active caseload."
            : "Temporarily pauses this role until explicitly reinstated."
        }
        confirmLabel={pendingRoleOp?.endpoint === "revoke" ? "Revoke Role" : "Suspend Role"}
        confirmVariant="danger"
        requireReason
        defaultReason="Administrative governance action"
        loading={busy}
        onConfirm={(reason) => {
          if (pendingRoleOp) return mutateRole(pendingRoleOp.endpoint, pendingRoleOp.userId, pendingRoleOp.role, reason);
        }}
      />
    </div>
  );
}

// ── AREA 8: LEGAL & NDA AUDIT RECORDS ──
export function AdminLegalPage() {
  const { data: records = [], isLoading } = useQuery<LegalAcceptanceRow[]>({
    queryKey: ["admin", "legal-acceptances"],
    queryFn: () => api.get("/legal/acceptances"),
  });

  if (isLoading) return <Skeleton className="h-56 w-full" />;

  return (
    <Card>
      <CardHeader><CardTitle>Immutable Legal &amp; NDA Signature Audit Log ({records.length})</CardTitle></CardHeader>
      <CardContent>
        {/* Mobile stacked card view (zero hidden columns or awkward horizontal table scrolling) */}
        <div className="space-y-3 md:hidden">
          {records.map((r) => (
            <div key={r.id} className="rounded-xl border border-border bg-muted/20 p-3.5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-foreground">{r.typed_legal_name}</span>
                <Badge variant={r.doc_type.includes("nda") ? "brand" : "default"}>
                  {r.doc_type} v{r.doc_version}
                </Badge>
              </div>
              <div className="text-muted-foreground break-all">{r.user_email_snapshot}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success">{r.typed_acceptance_phrase}</Badge>
                <span className="font-mono text-[11px] text-muted-foreground">{r.doc_hash.slice(0, 14)}…</span>
              </div>
              <div className="text-[11px] text-muted-foreground">{new Date(r.accepted_at).toLocaleString()}</div>
            </div>
          ))}
        </div>

        {/* Tablet & Desktop full audit table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="py-2.5 pr-4">Signed Legal Name</th>
                <th className="py-2.5 pr-4">Email Snapshot</th>
                <th className="py-2.5 pr-4">Document</th>
                <th className="py-2.5 pr-4">Phrase</th>
                <th className="py-2.5 pr-4">SHA-256 Digest</th>
                <th className="py-2.5">Accepted At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {records.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-4 font-bold text-foreground">{r.typed_legal_name}</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">{r.user_email_snapshot}</td>
                  <td className="py-2.5 pr-4"><Badge variant={r.doc_type.includes("nda") ? "brand" : "default"}>{r.doc_type} v{r.doc_version}</Badge></td>
                  <td className="py-2.5 pr-4"><Badge variant="success">{r.typed_acceptance_phrase}</Badge></td>
                  <td className="py-2.5 pr-4 font-mono text-[11px] text-muted-foreground">{r.doc_hash.slice(0, 14)}…</td>
                  <td className="py-2.5 text-muted-foreground">{new Date(r.accepted_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

// ── AREA 9: CONFIDENTIAL GUIDE COMPLAINTS ──
export function AdminComplaintsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});

  const { data: complaints = [], isLoading } = useQuery<GuideComplaintRow[]>({
    queryKey: ["admin", "complaints"],
    queryFn: () => api.get("/complaints"),
  });

  const handleResolve = async (id: string, status: "UNDER_REVIEW" | "RESOLVED" | "DISMISSED") => {
    const resolution_notes = notes[id]?.trim() || `Marked ${status} by Fulcrum Administration.`;
    try {
      await api.post(`/complaints/${id}/resolve`, { status, resolution_notes });
      await queryClient.invalidateQueries({ queryKey: ["admin", "complaints"] });
      toast({ type: "success", title: `Complaint marked ${status}` });
    } catch (err) {
      toast({ type: "error", title: "Update failed", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-3">
      {complaints.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-xs text-slate-500">No confidential complaints filed.</CardContent></Card>
      ) : (
        complaints.map((c) => (
          <Card key={c.id}>
            <CardContent className="p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  <span className="font-bold text-foreground">
                    {c.aspirant_name} → Concerning: {c.guide_name}
                  </span>
                  <Badge variant="danger">{c.reason.replace(/_/g, " ")}</Badge>
                </div>
                <Badge variant={c.status === "RESOLVED" ? "success" : c.status === "PENDING" ? "warning" : "info"}>{c.status}</Badge>
              </div>
              <p className="rounded-xl border border-border bg-muted/40 p-3 text-foreground">{c.details}</p>
              {c.resolution_notes && (
                <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-foreground"><strong>Resolution Notes:</strong> {c.resolution_notes}</p>
              )}
              {c.status !== "RESOLVED" && c.status !== "DISMISSED" && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    className="flex-1"
                    placeholder="Add confidential resolution notes (notifies entrepreneur only)..."
                    value={notes[c.id] || ""}
                    onChange={(e) => setNotes((p) => ({ ...p, [c.id]: e.target.value }))}
                  />
                  <Button size="sm" variant="outline" onClick={() => void handleResolve(c.id, "UNDER_REVIEW")}>Under Review</Button>
                  <Button size="sm" variant="success" onClick={() => void handleResolve(c.id, "RESOLVED")}>Resolve</Button>
                  <Button size="sm" variant="ghost" onClick={() => void handleResolve(c.id, "DISMISSED")}>Dismiss</Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}

// ── AREA 10: INACTIVITY MONITOR + SUPPORTIVE ASPIRANT ENGAGEMENT ROSTER ──
export function AdminInactivityPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [scanning, setScanning] = useState(false);
  const [view, setView] = useState<"mentors" | "aspirants">("mentors");

  const { data: logs = [] } = useQuery<InactivityLogRow[]>({
    queryKey: ["admin", "inactivity"],
    queryFn: () => api.get("/inactivity"),
  });
  const { data: roster = [] } = useQuery<AspirantEngagementEntry[]>({
    queryKey: ["admin", "engagement-roster"],
    queryFn: () => api.get("/inactivity/engagement-roster"),
    enabled: view === "aspirants",
  });

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await api.post<{ new_alerts: number }>("/inactivity/scan");
      await queryClient.invalidateQueries({ queryKey: ["admin", "inactivity"] });
      toast({ type: "success", title: `Caseload scan completed (${res.new_alerts} new alerts)` });
    } catch (err) {
      toast({ type: "error", title: "Scan failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setScanning(false);
    }
  };

  const logOutreach = async (rec: InactivityLogRow, channel: "whatsapp" | "email", status: "DRAFT_OPENED" | "SENT_CONFIRMED") => {
    await api.post("/contacts", {
      recipient_id: rec.mentor_id,
      recipient_role: rec.mentor_role,
      aspirant_id: rec.aspirant_id,
      channel,
      purpose: `${rec.mentor_role.toUpperCase()} Inactivity Follow-up`,
      status,
      inactivity_record_id: rec.id,
      notes: status === "DRAFT_OPENED" ? "Compose window opened; manual send pending." : "Admin confirmed manual dispatch.",
    });
    await queryClient.invalidateQueries({ queryKey: ["admin", "inactivity"] });
    toast({
      type: "info",
      title: status === "DRAFT_OPENED" ? "Draft compose opened (not marked sent yet)" : "Manual dispatch confirmed in audit log",
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          <button onClick={() => setView("mentors")} className={`rounded-lg px-4 py-1.5 text-xs font-bold cursor-pointer ${view === "mentors" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
            Mentor SLA Alerts ({logs.length})
          </button>
          <button onClick={() => setView("aspirants")} className={`rounded-lg px-4 py-1.5 text-xs font-bold cursor-pointer ${view === "aspirants" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
            Supportive Aspirant Engagement (14/30/60d)
          </button>
        </div>
        <Button size="sm" loading={scanning} onClick={handleScan}>
          <RefreshCw className="h-3.5 w-3.5" /> Run Live Caseload Scan
        </Button>
      </div>

      {view === "mentors" ? (
        <div className="space-y-3">
          {logs.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-xs text-slate-500">All assigned Guides &amp; SMEs are within healthy SLA thresholds.</CardContent></Card>
          ) : (
            logs.map((rec) => {
              const tmpl = getInactivityContactTemplate(rec.mentor_role, rec.mentor_name || "Mentor", rec.aspirant_name || "Entrepreneur");
              const waUrl = generateWhatsAppUrl(rec.mentor_phone, tmpl.body);
              const gmUrl = generateGmailComposeUrl(rec.mentor_email, tmpl.subject, tmpl.body);
              return (
                <Card key={rec.id}>
                  <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Clock className="h-4 w-4 text-amber-600" />
                        <span className="font-bold text-slate-900">{rec.mentor_name}</span>
                        <Badge variant="brand">{rec.mentor_role.toUpperCase()}</Badge>
                        <span>→ {rec.aspirant_name}</span>
                        <Badge variant={rec.escalation_stage === "DAY_14_ADMIN_REVIEW" ? "danger" : "warning"}>
                          {rec.days_inactive}d ({rec.escalation_stage.replace(/_/g, " ")})
                        </Badge>
                      </div>
                      <div className="mt-1 text-slate-500">Live Status: <strong>{rec.live_status}</strong></div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {waUrl && (
                        <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => void logOutreach(rec, "whatsapp", "DRAFT_OPENED")}>
                          <Button size="sm" variant="outline"><MessageCircle className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp Draft</Button>
                        </a>
                      )}
                      {gmUrl && (
                        <a href={gmUrl} target="_blank" rel="noopener noreferrer" onClick={() => void logOutreach(rec, "email", "DRAFT_OPENED")}>
                          <Button size="sm" variant="outline"><Mail className="h-3.5 w-3.5 text-indigo-600" /> Gmail Draft</Button>
                        </a>
                      )}
                      <Button size="sm" variant="success" onClick={() => void logOutreach(rec, gmUrl ? "email" : "whatsapp", "SENT_CONFIRMED")}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Sent
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {roster.map((item) => (
            <Card key={item.aspirant_id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{item.full_name}</span>
                    <span className="text-slate-500">({item.business_name} · {item.district})</span>
                    <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white" style={{ backgroundColor: item.badge_color }}>
                      {item.badge_label}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">Guide: {item.guide_name} · Last Activity: {item.last_activity_source} · Action: {item.recommended_action}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ── AREA 11: CONTACT ASPIRANTS (TRANSPARENT DRAFT VS SENT AUDIT) ──
export function AdminContactsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: aspRes } = useQuery({ queryKey: ["admin", "profiles", "aspirant", "", "ALL", 1], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=aspirant&pageSize=100") });
  const { data: logs = [] } = useQuery<ExternalContactLogRow[]>({ queryKey: ["admin", "contacts"], queryFn: () => api.get("/contacts") });

  const aspirants = aspRes?.data || [];
  const [selectedAspId, setSelectedAspId] = useState("");
  const [purpose, setPurpose] = useState<string>(ASPIRANT_CONTACT_PURPOSES[0]);

  const target = aspirants.find((a) => a.id === selectedAspId) || aspirants[0] || null;
  const template = target ? getAspirantContactTemplate(target.full_name, purpose) : { subject: "", body: "" };
  const waUrl = target ? generateWhatsAppUrl(target.phone, template.body) : null;
  const gmUrl = target ? generateGmailComposeUrl(target.email, template.subject, template.body) : null;

  const recordStatus = async (channel: "whatsapp" | "email", status: "DRAFT_OPENED" | "SENT_CONFIRMED") => {
    if (!target) return;
    await api.post("/contacts", {
      recipient_id: target.id,
      recipient_role: "aspirant",
      aspirant_id: target.id,
      channel,
      purpose,
      status,
      notes: status === "DRAFT_OPENED" ? "Compose window opened; not yet sent." : "Admin confirmed manual outreach sent.",
    });
    await queryClient.invalidateQueries({ queryKey: ["admin", "contacts"] });
    toast({ type: "info", title: status === "DRAFT_OPENED" ? "Draft opened (logged as DRAFT_OPENED)" : "Confirmed sent in audit trail" });
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader><CardTitle>Contact Entrepreneur (Fulcrum Support Persona)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>Select Entrepreneur</FieldLabel>
              <Select value={target?.id || ""} onChange={(e) => setSelectedAspId(e.target.value)}>
                {aspirants.map((a) => <option key={a.id} value={a.id}>{a.full_name} ({a.email})</option>)}
              </Select>
            </div>
            <div>
              <FieldLabel>Outreach Purpose Template</FieldLabel>
              <Select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                {ASPIRANT_CONTACT_PURPOSES.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </div>
          </div>

          {target && (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs whitespace-pre-wrap text-slate-700">
                <div className="mb-2 font-bold text-slate-900">Subject: {template.subject}</div>
                {template.body}
              </div>
              <div className="flex flex-wrap gap-2">
                {waUrl && (
                  <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => void recordStatus("whatsapp", "DRAFT_OPENED")}>
                    <Button size="sm" variant="outline"><MessageCircle className="h-4 w-4 text-emerald-600" /> Open WhatsApp Draft <ExternalLink className="h-3 w-3" /></Button>
                  </a>
                )}
                {gmUrl && (
                  <a href={gmUrl} target="_blank" rel="noopener noreferrer" onClick={() => void recordStatus("email", "DRAFT_OPENED")}>
                    <Button size="sm" variant="outline"><Mail className="h-4 w-4 text-indigo-600" /> Open Gmail Compose <ExternalLink className="h-3 w-3" /></Button>
                  </a>
                )}
                <Button size="sm" variant="success" onClick={() => void recordStatus(gmUrl ? "email" : "whatsapp", "SENT_CONFIRMED")}>
                  <CheckCircle2 className="h-4 w-4" /> Confirm Message Manually Sent
                </Button>
              </div>
              <p className="text-[11px] text-slate-400">
                Opening a compose link records only <code>DRAFT_OPENED</code> — FULCRUM never claims automated delivery until manually confirmed.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>External Communication Audit Log ({logs.length})</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-xs">
          {logs.slice(0, 30).map((l) => (
            <div key={l.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2">
              <span>
                <Badge variant="brand">{l.channel.toUpperCase()}</Badge>{" "}
                <Badge variant={l.status === "SENT_CONFIRMED" ? "success" : "warning"}>{l.status}</Badge>{" "}
                <strong>{l.purpose}</strong> · {l.notes}
              </span>
              <span className="text-slate-400">{new Date(l.created_at).toLocaleString()}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ── AREA 12: SME CONFLICT OF INTEREST GOVERNANCE ──
export function AdminConflictsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: conflicts = [], isLoading } = useQuery<SmeConflictRow[]>({
    queryKey: ["admin", "conflicts"],
    queryFn: () => api.get("/conflicts"),
  });

  const decide = async (id: string, decision: "APPROVED" | "REJECTED") => {
    try {
      await api.post(`/conflicts/${id}/resolve`, { decision });
      await queryClient.invalidateQueries({ queryKey: ["admin", "conflicts"] });
      toast({ type: "success", title: decision === "APPROVED" ? "Recusal approved" : "Conflict dismissed / cleared" });
    } catch (err) {
      toast({ type: "error", title: "Action failed", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  if (isLoading) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="space-y-3">
      {conflicts.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-xs text-slate-500">No SME conflict declarations recorded.</CardContent></Card>
      ) : (
        conflicts.map((c) => (
          <Card key={c.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-violet-600" />
                  <span className="font-bold text-slate-900">{c.sme_name} ↔ {c.aspirant_name}</span>
                  <Badge variant={c.has_conflict ? "danger" : "success"}>{c.has_conflict ? "CONFLICT DECLARED" : "No Conflict"}</Badge>
                  <Badge variant={c.status === "DECLARED" ? "warning" : c.status === "APPROVED" ? "danger" : "success"}>{c.status}</Badge>
                </div>
                <p className="mt-1 text-slate-600">{c.conflict_details}</p>
              </div>
              {c.has_conflict && c.status === "DECLARED" && (
                <div className="flex gap-2">
                  <Button size="sm" variant="danger" onClick={() => void decide(c.id, "APPROVED")}>Approve Recusal</Button>
                  <Button size="sm" variant="outline" onClick={() => void decide(c.id, "REJECTED")}>Dismiss / Clear</Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
