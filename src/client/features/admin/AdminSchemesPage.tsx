// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Area 6: Scheme Catalogue Management (Visual Treat)
// Full inline inspection of Brief, Eligibility, Terms, Process, Timeline,
// Guide-Only Red Flags, Guide-Only Panel Nuances (Hidden Agenda), Contact & URL,
// Swiggy-style category filters, CRUD editor, Priority Delegation & Confirm Modal.
// =============================================================================

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Flag,
  Landmark,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  MASTER_CATEGORY_TYPES,
  MASTER_FUNDING_TYPES,
  MASTER_GEOGRAPHIC_SCOPES,
  MASTER_STAGES,
} from "@shared/constants/taxonomy";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type { ProfileRow, SchemeRow } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmActionModal,
  EmptyState,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Skeleton,
  Textarea,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

export function AdminSchemesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [categoryPill, setCategoryPill] = useState("ALL");
  const [showArchived, setShowArchived] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SchemeRow | null>(null);
  const [delegateScheme, setDelegateScheme] = useState<SchemeRow | null>(null);
  const [delegateGuideId, setDelegateGuideId] = useState("");
  const [delegateAspId, setDelegateAspId] = useState("");
  const [delegateNote, setDelegateNote] = useState("");
  const [busy, setBusy] = useState(false);

  // Scheme form fields
  const [editId, setEditId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [agency, setAgency] = useState("");
  const [ministry, setMinistry] = useState("");
  const [categoryType, setCategoryType] = useState<string>(MASTER_CATEGORY_TYPES[0]);
  const [fundingType, setFundingType] = useState<string>(MASTER_FUNDING_TYPES[0]);
  const [stage, setStage] = useState<string>(MASTER_STAGES[4]);
  const [stateScope, setStateScope] = useState<string>(MASTER_GEOGRAPHIC_SCOPES[1]);
  const [amount, setAmount] = useState("");
  const [brief, setBrief] = useState("");
  const [description, setDescription] = useState("");
  const [sectorsCsv, setSectorsCsv] = useState("All Sectors");
  const [eligibilityLines, setEligibilityLines] = useState("");
  const [termsLines, setTermsLines] = useState("");
  const [redFlagsLines, setRedFlagsLines] = useState("");
  const [hiddenAgendaLines, setHiddenAgendaLines] = useState("");
  const [processText, setProcessText] = useState("");
  const [timelineText, setTimelineText] = useState("");
  const [contactText, setContactText] = useState("");
  const [applicationUrl, setApplicationUrl] = useState("");

  const { data: res, isLoading } = useQuery({
    queryKey: ["admin", "schemes", search, showArchived],
    queryFn: () =>
      api.getWithMeta<SchemeRow[]>(
        `/schemes?search=${encodeURIComponent(search)}&activeOnly=${!showArchived}&pageSize=250`
      ),
  });
  const { data: guideRes } = useQuery({
    queryKey: ["admin", "profiles", "guide", ""],
    queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=guide&pageSize=100"),
  });
  const { data: aspRes } = useQuery({
    queryKey: ["admin", "profiles", "aspirant", "", "ALL", 1],
    queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=aspirant&pageSize=100"),
  });

  const allSchemes = res?.data || [];

  const stats = useMemo(() => {
    const active = allSchemes.filter((s) => s.is_active !== false).length;
    const withRedFlags = allSchemes.filter((s) => parseJsonStringList(s.red_flags).length > 0).length;
    const withNuances = allSchemes.filter((s) => parseJsonStringList(s.hidden_agenda).length > 0).length;
    const tnCount = allSchemes.filter((s) => (s.state_scope || "").toLowerCase().includes("tamil")).length;
    return { total: allSchemes.length, active, withRedFlags, withNuances, tnCount };
  }, [allSchemes]);

  const schemes = useMemo(() => {
    if (categoryPill === "ALL") return allSchemes;
    if (categoryPill === "WITH_RED_FLAGS") {
      return allSchemes.filter(
        (s) => parseJsonStringList(s.red_flags).length > 0 || parseJsonStringList(s.hidden_agenda).length > 0
      );
    }
    if (categoryPill === "Tamil Nadu") {
      return allSchemes.filter((s) => `${s.state_scope || ""} ${s.category_type || ""}`.toLowerCase().includes("tamil") || (s.category_type || "").toLowerCase().includes("state"));
    }
    if (categoryPill === "Central Govt") {
      return allSchemes.filter((s) => (s.category_type || "").toLowerCase().includes("central"));
    }
    if (categoryPill === "Private VC") {
      return allSchemes.filter((s) => `${s.category_type || ""} ${s.funding_type || ""}`.toLowerCase().includes("vc") || (s.funding_type || "").toLowerCase().includes("equity"));
    }
    return allSchemes.filter((s) => `${s.funding_type || ""} ${s.scheme_type || ""}`.toLowerCase().includes(categoryPill.toLowerCase()));
  }, [allSchemes, categoryPill]);

  const openEditor = (s?: SchemeRow) => {
    setEditId(s?.id);
    setName(s?.name || "");
    setAgency(s?.agency || "");
    setMinistry(s?.ministry || "");
    setCategoryType(s?.category_type || MASTER_CATEGORY_TYPES[0]);
    setFundingType(s?.funding_type || MASTER_FUNDING_TYPES[0]);
    setStage(s?.stage || MASTER_STAGES[4]);
    setStateScope(s?.state_scope || MASTER_GEOGRAPHIC_SCOPES[1]);
    setAmount(s?.amount || "");
    setBrief(s?.brief || "");
    setDescription(s?.description || "");
    setSectorsCsv(parseJsonStringList(s?.sectors).join(", ") || "All Sectors");
    setEligibilityLines(parseJsonStringList(s?.eligibility).join("\n"));
    setTermsLines(parseJsonStringList(s?.terms).join("\n"));
    setRedFlagsLines(parseJsonStringList(s?.red_flags).join("\n"));
    setHiddenAgendaLines(parseJsonStringList(s?.hidden_agenda).join("\n"));
    setProcessText(s?.process || "");
    setTimelineText(s?.timeline || "");
    setContactText(s?.contact || "");
    setApplicationUrl(s?.application_url || "");
    setEditorOpen(true);
  };

  const handleSaveScheme = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/schemes", {
        id: editId,
        name,
        agency,
        ministry,
        category_type: categoryType,
        funding_type: fundingType,
        stage,
        state_scope: stateScope,
        amount,
        brief,
        description,
        sectors: sectorsCsv.split(",").map((x) => x.trim()).filter(Boolean),
        eligibility: eligibilityLines.split("\n").map((x) => x.trim()).filter(Boolean),
        terms: termsLines.split("\n").map((x) => x.trim()).filter(Boolean),
        red_flags: redFlagsLines.split("\n").map((x) => x.trim()).filter(Boolean),
        hidden_agenda: hiddenAgendaLines.split("\n").map((x) => x.trim()).filter(Boolean),
        process: processText || null,
        timeline: timelineText || null,
        contact: contactText || null,
        application_url: applicationUrl || null,
        is_active: true,
        status: "active",
      });
      setEditorOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["admin", "schemes"] });
      toast({ type: "success", title: editId ? "Scheme updated" : "New scheme added to catalogue" });
    } catch (err) {
      toast({ type: "error", title: "Save failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchive = async (s: SchemeRow) => {
    try {
      await api.post(`/schemes/${s.id}/toggle-archive`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "schemes"] });
      toast({ type: "info", title: s.is_active ? "Scheme archived" : "Scheme restored to active" });
    } catch (err) {
      toast({ type: "error", title: "Action failed", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.delete(`/schemes/${deleteTarget.id}`);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "schemes"] });
      toast({ type: "info", title: "Scheme deleted" });
    } catch (err) {
      toast({ type: "error", title: "Delete failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleDelegate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delegateScheme || !delegateGuideId) return;
    setBusy(true);
    try {
      await api.post("/schemes/delegate", {
        scheme_id: delegateScheme.id,
        guide_id: delegateGuideId,
        aspirant_id: delegateAspId || null,
        priority: "HIGH",
        note: delegateNote,
      });
      setDelegateScheme(null);
      setDelegateNote("");
      toast({ type: "success", title: "Priority scheme delegated to Guide" });
    } catch (err) {
      toast({ type: "error", title: "Delegation failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Catalogue Intelligence KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Authoritative Schemes</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-foreground">{stats.total}</span>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{stats.active} Active</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tamil Nadu Scoped</div>
            <div className="mt-1 text-2xl font-black text-primary">{stats.tnCount}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">With Red Flags</div>
            <div className="mt-1 text-2xl font-black text-rose-600 dark:text-rose-400">{stats.withRedFlags}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">With Panel Nuances</div>
            <div className="mt-1 text-2xl font-black text-secondary">{stats.withNuances}</div>
          </CardContent>
        </Card>
      </div>

      {/* Search + Category Pills + Add CTA */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="relative w-full sm:flex-1 sm:min-w-[220px] max-w-lg">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search 179+ schemes by name, agency, ministry, or keyword..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary"
                />
                Include Archived
              </label>
              <Button size="sm" onClick={() => openEditor()}>
                <Plus className="h-4 w-4" /> Add New Scheme
              </Button>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {[
              { id: "ALL", label: "All Schemes" },
              { id: "WITH_RED_FLAGS", label: "Red Flags & Nuances" },
              { id: "Tamil Nadu", label: "Tamil Nadu / State" },
              { id: "Central Govt", label: "Central Govt" },
              { id: "Grant", label: "Grants & Subsidies" },
              { id: "Loan", label: "Loans & Credit" },
              { id: "Private VC", label: "VC / Equity" },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCategoryPill(pill.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  categoryPill === pill.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : schemes.length === 0 ? (
        <EmptyState
          icon={<Landmark className="h-6 w-6" />}
          title="No Matching Schemes"
          description="Try clearing your search query or switching category pills."
        />
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-muted-foreground">
            Showing {schemes.length} authoritative schemes · Click any card to inspect Guide-Only Red Flags, Panel Nuances &amp; Eligibility
          </div>
          {schemes.map((s) => {
            const isExpanded = expandedId === s.id;
            const redFlags = parseJsonStringList(s.red_flags);
            const hiddenAgenda = parseJsonStringList(s.hidden_agenda);
            const eligibility = parseJsonStringList(s.eligibility);
            const terms = parseJsonStringList(s.terms);
            const sectors = parseJsonStringList(s.sectors);

            return (
              <Card
                key={s.id}
                className={`transition-all ${s.is_active === false ? "opacity-65" : ""} ${
                  isExpanded ? "border-primary/50 shadow-md" : "hover:border-primary/30"
                }`}
              >
                <CardContent className="p-4 sm:p-5 space-y-3 overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : s.id)}
                      className="min-w-0 flex-1 text-left group cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-black text-foreground group-hover:text-primary transition-colors break-words">
                          {s.name}
                        </span>
                        <Badge variant={s.is_active === false ? "danger" : "success"}>
                          {s.is_active === false ? "Archived" : "Active"}
                        </Badge>
                        {s.category_type && <Badge variant="brand">{s.category_type}</Badge>}
                        {s.state_scope && <Badge variant="default">{s.state_scope}</Badge>}
                        {s.funding_type && <Badge variant="info">{s.funding_type}</Badge>}
                        {redFlags.length > 0 && (
                          <Badge variant="danger">
                            <Flag className="h-3 w-3" /> {redFlags.length} Red Flag{redFlags.length > 1 ? "s" : ""}
                          </Badge>
                        )}
                        {hiddenAgenda.length > 0 && (
                          <Badge variant="purple">
                            <Eye className="h-3 w-3" /> {hiddenAgenda.length} Nuance{hiddenAgenda.length > 1 ? "s" : ""}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        <span className="font-mono text-[11px]">{s.id}</span> · {s.agency || s.ministry || "Nodal Agency"} ·{" "}
                        <strong className="text-foreground">{s.amount || "Indicative Support"}</strong>
                      </p>
                      {s.brief && !isExpanded && (
                        <p className="mt-1 line-clamp-1 text-xs text-muted-foreground/90">{s.brief}</p>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant={isExpanded ? "primary" : "outline"}
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        {isExpanded ? "Hide" : "Inspect"}
                      </Button>
                      <Button size="sm" variant="subtle" onClick={() => setDelegateScheme(s)} title="Delegate to Guide">
                        <Send className="h-3.5 w-3.5" /> Delegate
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEditor(s)} title="Edit scheme" aria-label={`Edit ${s.name}`}>
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void handleToggleArchive(s)} title="Toggle archive" aria-label={`Archive ${s.name}`}>
                        <Archive className="h-3.5 w-3.5 text-amber-500" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)} title="Delete scheme" aria-label={`Delete ${s.name}`}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {/* Expanded Full Institutional Intelligence Panel */}
                  {isExpanded && (
                    <div className="space-y-4 border-t border-border pt-4">
                      {/* Brief & Description + Metadata */}
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                        <div className="lg:col-span-2 space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                          {s.brief && (
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Brief Summary</div>
                              <p className="mt-0.5 font-medium text-foreground leading-relaxed">{s.brief}</p>
                            </div>
                          )}
                          {s.description && s.description !== s.brief && (
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Detailed Overview</div>
                              <p className="mt-0.5 whitespace-pre-line text-muted-foreground leading-relaxed">{s.description}</p>
                            </div>
                          )}
                          {sectors.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {sectors.map((sec) => (
                                <Badge key={sec} variant="default">{sec}</Badge>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Operational Profile</div>
                          <div><strong>Stage:</strong> {s.stage || "All Stages"}</div>
                          <div><strong>Funding Type:</strong> {s.funding_type || "—"}</div>
                          {s.timeline && (
                            <div className="flex items-start gap-1.5">
                              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                              <span><strong>Timeline:</strong> {s.timeline}</span>
                            </div>
                          )}
                          {s.success_rate && (
                            <div className="flex items-start gap-1.5">
                              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                              <span><strong>Success Rate:</strong> {s.success_rate}</span>
                            </div>
                          )}
                          {s.contact && (
                            <div className="flex items-start gap-1.5">
                              <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              <span><strong>Contact:</strong> {s.contact}</span>
                            </div>
                          )}
                          {s.last_verified && (
                            <div className="text-[11px] text-muted-foreground">Last Verified: {s.last_verified}</div>
                          )}
                          {s.application_url && (
                            <a
                              href={s.application_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1.5 font-bold text-primary hover:underline"
                            >
                              Official Application Portal <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Guide & Admin Exclusive Intelligence: RED FLAGS & HIDDEN AGENDA / PANEL NUANCES */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-rose-700 dark:text-rose-400">
                              <ShieldAlert className="h-4 w-4" /> Guide-Only Red Flags
                            </span>
                            <Badge variant="danger">Hidden from Aspirants</Badge>
                          </div>
                          {redFlags.length === 0 ? (
                            <p className="text-xs text-muted-foreground italic">
                              No red flags recorded yet. Click Edit to add caution markers for Guides.
                            </p>
                          ) : (
                            <ul className="space-y-1.5 text-xs text-foreground">
                              {redFlags.map((rf, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                                  <span>{rf}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-xl border border-secondary/30 bg-secondary/[0.06] p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-secondary">
                              <Eye className="h-4 w-4" /> Guide-Only Hidden Agenda / Panel Nuances
                            </span>
                            <Badge variant="purple">Hidden from Aspirants</Badge>
                          </div>
                          {hiddenAgenda.length === 0 ? (
                            <p className="text-xs text-muted-foreground italic">
                              No panel nuances recorded yet. Click Edit to add institutional evaluation tips.
                            </p>
                          ) : (
                            <ul className="space-y-1.5 text-xs text-foreground">
                              {hiddenAgenda.map((ha, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-secondary" />
                                  <span>{ha}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      {/* Eligibility, Terms & Application Process */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                          <div className="text-xs font-black text-foreground">Eligibility Criteria ({eligibility.length})</div>
                          {eligibility.length === 0 ? (
                            <p className="text-xs text-muted-foreground italic">No structured eligibility lines recorded.</p>
                          ) : (
                            <ul className="space-y-1.5 text-xs text-muted-foreground">
                              {eligibility.map((el, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                                  <span className="text-foreground/90">{el}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-xl border border-border bg-card p-4 space-y-2.5 text-xs">
                          <div>
                            <div className="font-black text-foreground mb-1">Terms &amp; Conditions ({terms.length})</div>
                            {terms.length === 0 ? (
                              <p className="text-muted-foreground italic">No special terms listed.</p>
                            ) : (
                              <ul className="space-y-1 text-muted-foreground list-disc pl-4">
                                {terms.map((tm, idx) => (
                                  <li key={idx} className="text-foreground/90">{tm}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                          {s.process && (
                            <div className="border-t border-border pt-2">
                              <div className="font-black text-foreground mb-0.5">Application Process</div>
                              <p className="text-muted-foreground whitespace-pre-line leading-relaxed">{s.process}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Scheme Create / Edit Modal */}
      <ModalDialog open={editorOpen} onOpenChange={setEditorOpen} title={editId ? `Edit Scheme (${editId})` : "Create Funding Scheme"} maxWidth="max-w-2xl">
        <form onSubmit={handleSaveScheme} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><FieldLabel required>Scheme Name</FieldLabel><Input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><FieldLabel>Implementing Agency</FieldLabel><Input value={agency} onChange={(e) => setAgency(e.target.value)} /></div>
            <div><FieldLabel>Ministry / Department</FieldLabel><Input value={ministry} onChange={(e) => setMinistry(e.target.value)} /></div>
            <div>
              <FieldLabel>Jurisdiction Category</FieldLabel>
              <Select value={categoryType} onChange={(e) => setCategoryType(e.target.value)}>
                {MASTER_CATEGORY_TYPES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <FieldLabel>Funding Type</FieldLabel>
              <Select value={fundingType} onChange={(e) => setFundingType(e.target.value)}>
                {MASTER_FUNDING_TYPES.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </div>
            <div>
              <FieldLabel>Stage</FieldLabel>
              <Select value={stage} onChange={(e) => setStage(e.target.value)}>
                {MASTER_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </Select>
            </div>
            <div>
              <FieldLabel>Geographic Scope</FieldLabel>
              <Select value={stateScope} onChange={(e) => setStateScope(e.target.value)}>
                {MASTER_GEOGRAPHIC_SCOPES.map((g) => <option key={g} value={g}>{g}</option>)}
              </Select>
            </div>
            <div><FieldLabel>Funding Amount</FieldLabel><Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Up to ₹25 Lakhs" /></div>
            <div><FieldLabel>Official Portal URL</FieldLabel><Input value={applicationUrl} onChange={(e) => setApplicationUrl(e.target.value)} placeholder="https://..." /></div>
          </div>
          <div><FieldLabel>Sectors (comma separated)</FieldLabel><Input value={sectorsCsv} onChange={(e) => setSectorsCsv(e.target.value)} /></div>
          <div><FieldLabel>Brief Summary</FieldLabel><Textarea value={brief} onChange={(e) => setBrief(e.target.value)} /></div>
          <div><FieldLabel>Full Description</FieldLabel><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><FieldLabel>Eligibility Rules (one per line)</FieldLabel><Textarea value={eligibilityLines} onChange={(e) => setEligibilityLines(e.target.value)} /></div>
            <div><FieldLabel>Terms &amp; Conditions (one per line)</FieldLabel><Textarea value={termsLines} onChange={(e) => setTermsLines(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><FieldLabel>Guide-Only Red Flags (one per line)</FieldLabel><Textarea value={redFlagsLines} onChange={(e) => setRedFlagsLines(e.target.value)} /></div>
            <div><FieldLabel>Guide-Only Hidden Agenda / Panel Nuances (one per line)</FieldLabel><Textarea value={hiddenAgendaLines} onChange={(e) => setHiddenAgendaLines(e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><FieldLabel>Application Process</FieldLabel><Input value={processText} onChange={(e) => setProcessText(e.target.value)} /></div>
            <div><FieldLabel>Timeline</FieldLabel><Input value={timelineText} onChange={(e) => setTimelineText(e.target.value)} /></div>
            <div><FieldLabel>Contact / Helpline</FieldLabel><Input value={contactText} onChange={(e) => setContactText(e.target.value)} /></div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save Scheme</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Delegate Priority Scheme Modal */}
      <ModalDialog open={Boolean(delegateScheme)} onOpenChange={(o) => !o && setDelegateScheme(null)} title={`Delegate Scheme: ${delegateScheme?.name || ""}`}>
        <form onSubmit={handleDelegate} className="space-y-3.5">
          <div>
            <FieldLabel required>Target Guide</FieldLabel>
            <Select required value={delegateGuideId} onChange={(e) => setDelegateGuideId(e.target.value)}>
              <option value="">Choose Guide...</option>
              {(guideRes?.data || []).map((g) => <option key={g.id} value={g.id}>{g.full_name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel>Optional Specific Entrepreneur</FieldLabel>
            <Select value={delegateAspId} onChange={(e) => setDelegateAspId(e.target.value)}>
              <option value="">General Caseload Priority</option>
              {(aspRes?.data || []).map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </Select>
          </div>
          <div>
            <FieldLabel required>Directive Note</FieldLabel>
            <Textarea required value={delegateNote} onChange={(e) => setDelegateNote(e.target.value)} placeholder="Explain why this scheme should be evaluated urgently..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDelegateScheme(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Send Priority Delegation</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Clean Delete Confirmation Modal */}
      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name || ""}"?`}
        description="This permanently removes the scheme from the catalogue. Consider Archiving instead to preserve historical references."
        confirmLabel="Permanently Delete"
        confirmVariant="danger"
        loading={busy}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
