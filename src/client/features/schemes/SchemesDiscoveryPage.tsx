// =============================================================================
// FULCRUM-INDIA 3.0 — Swiggy-Inspired Funding Intelligence & Scheme Gatekeeper
// Features:
// - Categorized horizontal browsing pills + instant debounced search
// - Formally Released Schemes with interactive 5-stage application tracker
// - Deterministic 3-Stage Matching Explorer with explainable WHY THIS MATCHED
//   checklists, clear Eligible/Potentially Eligible/Needs Info/Disqualified states
// - Prominent institutional disclaimer (never guaranteed approval)
// - Guide Gatekeeper controls (Release, Withdraw, Submit Support Review)
// =============================================================================

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Info,
  Landmark,
  MessageSquare,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Undo2,
  Users,
} from "lucide-react";
import {
  ASSISTANCE_GOALS,
  FUNDING_QUANTUM_RANGES,
  SCHEME_APPLICATION_STAGES,
  type SchemeApplicationStage,
} from "@shared/constants/taxonomy";
import { parseJsonStringList } from "@shared/domain/scheme-rules";
import type { SchemeMatchResult, SchemeReleaseRow } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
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

interface SchemesExplorerProps {
  targetAspirantId?: string;
  mode?: "aspirant" | "guide";
}

export function SchemesDiscoveryView({ targetAspirantId, mode = "aspirant" }: SchemesExplorerProps) {
  const { session } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const isGuideMode = mode === "guide";
  const aspirantId = isGuideMode ? targetAspirantId || "" : targetAspirantId || session?.user.id || "";

  const [tab, setTab] = useState<"released" | "matches">(isGuideMode ? "matches" : "released");
  const [search, setSearch] = useState(initialQuery);
  const [releasedSearch, setReleasedSearch] = useState(initialQuery);
  const [categoryPill, setCategoryPill] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [goalFilter, setGoalFilter] = useState("ALL");
  const [quantumFilter, setQuantumFilter] = useState("ANY_AMOUNT");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Guide release modal
  const [releaseTarget, setReleaseTarget] = useState<SchemeMatchResult | null>(null);
  const [guideRec, setGuideRec] = useState("");
  const [guideNote, setGuideNote] = useState("");
  const [allowOverride, setAllowOverride] = useState(false);

  // Guide Support Review escalation modal
  const [reviewTarget, setReviewTarget] = useState<SchemeMatchResult | null>(null);
  const [reviewJustification, setReviewJustification] = useState("");
  const [withdrawTarget, setWithdrawTarget] = useState<{ schemeId: string; schemeName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: releasedList = [], isLoading: releasedLoading } = useQuery<Array<Record<string, unknown>>>({
    queryKey: ["schemes", "released", aspirantId, isGuideMode],
    queryFn: () =>
      isGuideMode
        ? api.get<SchemeReleaseRow[]>(`/schemes/released/${aspirantId}`) as unknown as Promise<Array<Record<string, unknown>>>
        : api.get<Array<Record<string, unknown>>>("/schemes/released/me"),
    enabled: Boolean(aspirantId),
  });

  // Strict Streamlit Parity: ONLY Guide Gatekeeper (inside an assigned entrepreneur's dossier)
  // calls the deterministic 179-scheme matching engine. Entrepreneurs NEVER see raw matches!
  const { data: matchesList = [], isLoading: matchesLoading } = useQuery<SchemeMatchResult[]>({
    queryKey: ["schemes", "matches", aspirantId, goalFilter, quantumFilter],
    queryFn: () =>
      api.get<SchemeMatchResult[]>(
        `/schemes/matches/${aspirantId}?minScore=all&assistanceGoal=${encodeURIComponent(goalFilter)}&quantumRange=${encodeURIComponent(quantumFilter)}`
      ),
    enabled: isGuideMode && Boolean(aspirantId),
  });

  const filteredReleased = useMemo(() => {
    if (!releasedSearch.trim()) return releasedList;
    const q = releasedSearch.trim().toLowerCase();
    return releasedList.filter((r) =>
      `${r.scheme_name || r.name || ""} ${r.scheme_agency || r.agency || ""} ${r.guide_recommendation || ""} ${r.application_stage || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [releasedList, releasedSearch]);

  const releasedSchemeIdSet = useMemo(
    () =>
      new Set(
        releasedList
          .filter((r) => !isGuideMode || r.status === "RELEASED")
          .map((r) => String(r.scheme_id || r.id))
      ),
    [releasedList, isGuideMode]
  );

  const filteredMatches = useMemo(() => {
    let rows = matchesList;
    if (categoryPill !== "ALL") {
      if (categoryPill === "Tamil Nadu") {
        rows = rows.filter((m) => m.structured_rules?.is_tn_only);
      } else if (categoryPill === "Central Govt") {
        rows = rows.filter((m) => (m.category_type || "").toLowerCase().includes("central"));
      } else {
        rows = rows.filter((m) =>
          `${m.funding_type || ""} ${m.structured_rules?.primary_goal || ""}`
            .toLowerCase()
            .includes(categoryPill.toLowerCase())
        );
      }
    }
    if (statusFilter === "ELIGIBLE") {
      rows = rows.filter((m) => !m.is_disqualified && m.match_score >= 65);
    } else if (statusFilter === "POTENTIAL") {
      rows = rows.filter((m) => !m.is_disqualified && m.match_score >= 50 && m.match_score < 65);
    } else if (statusFilter === "LOW") {
      rows = rows.filter((m) => !m.is_disqualified && m.match_score < 50);
    } else if (statusFilter === "DISQUALIFIED") {
      rows = rows.filter((m) => m.is_disqualified);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((m) =>
        `${m.name} ${m.agency || ""} ${m.brief || ""} ${m.amount || ""}`.toLowerCase().includes(q)
      );
    }
    return rows;
  }, [matchesList, categoryPill, statusFilter, search]);

  const handleStageUpdate = async (schemeId: string, stage: SchemeApplicationStage) => {
    try {
      await api.patch("/schemes/stage", {
        aspirant_id: aspirantId,
        scheme_id: schemeId,
        stage,
        actor_role: isGuideMode ? "guide" : "aspirant",
      });
      await queryClient.invalidateQueries({ queryKey: ["schemes", "released", aspirantId] });
      toast({ type: "success", title: `Application stage updated to "${stage}"` });
    } catch (err) {
      toast({ type: "error", title: "Stage update failed", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const handleReleaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseTarget) return;
    setBusy(true);
    try {
      await api.post("/schemes/release", {
        aspirant_id: aspirantId,
        scheme_id: releaseTarget.id,
        guide_recommendation: guideRec.trim() || "Evaluated and recommended for your venture stage.",
        guide_note: guideNote.trim(),
        allow_disqualified_override: allowOverride,
      });
      setReleaseTarget(null);
      setGuideRec("");
      setGuideNote("");
      setAllowOverride(false);
      await queryClient.invalidateQueries({ queryKey: ["schemes", "released", aspirantId] });
      toast({ type: "success", title: `Released "${releaseTarget.name}" to Entrepreneur` });
    } catch (err) {
      toast({ type: "error", title: "Release blocked", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawConfirmed = async () => {
    if (!withdrawTarget) return;
    setBusy(true);
    try {
      await api.post("/schemes/withdraw", { aspirant_id: aspirantId, scheme_id: withdrawTarget.schemeId });
      await queryClient.invalidateQueries({ queryKey: ["schemes", "released", aspirantId] });
      toast({ type: "info", title: `Withdrew "${withdrawTarget.schemeName}"` });
      setWithdrawTarget(null);
    } catch (err) {
      toast({ type: "error", title: "Withdraw failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusy(true);
    try {
      await api.post("/schemes/reviews", {
        aspirant_id: aspirantId,
        scheme_id: reviewTarget.id,
        match_score: reviewTarget.match_score,
        guide_justification: reviewJustification,
        failed_criteria: reviewTarget.potential_concerns,
        missing_criteria: reviewTarget.checklist
          .filter((c) => c.status !== "Verified Eligible")
          .map((c) => c.item),
      });
      setReviewTarget(null);
      setReviewJustification("");
      toast({ type: "success", title: "Submitted to Fulcrum Support for administrative review" });
    } catch (err) {
      toast({ type: "error", title: "Review submission failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const badgeForStatus = (status: string) => {
    if (status === "HIGHLY RECOMMENDED") return <Badge variant="success">Highly Recommended</Badge>;
    if (status === "RECOMMENDED") return <Badge variant="brand">Eligible · Recommended</Badge>;
    if (status === "POTENTIALLY ELIGIBLE") return <Badge variant="warning">Potentially Eligible</Badge>;
    if (status === "DISQUALIFIED") return <Badge variant="danger">Not Eligible</Badge>;
    return <Badge variant="default">Needs More Info / Low Fit</Badge>;
  };

  // If a Guide navigates directly to /schemes without selecting an assigned entrepreneur,
  // guide them to pick an entrepreneur dossier first (never match against the Guide's own profile!)
  if (isGuideMode && !aspirantId) {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="Select an Assigned Entrepreneur First"
        description="The Scheme Gatekeeper evaluates 179+ funding schemes against a specific entrepreneur's venture profile. Open any assigned entrepreneur's dossier and choose the Schemes tab."
        action={
          <Link to="/guide/aspirants">
            <Button size="sm">Open Assigned Entrepreneurs</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Institutional Banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-primary/20 bg-primary/[0.06] px-4 py-3 text-xs text-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          {isGuideMode ? (
            <>
              <strong>Scheme Gatekeeper Intelligence:</strong> Match scores are computed deterministically from this entrepreneur&apos;s venture profile and statutory criteria. Review eligibility, Red Flags, and Panel Nuances before formally releasing curated schemes to the founder.
            </>
          ) : (
            <>
              <strong>Guide-Curated Funding Schemes:</strong> Your Dedicated Guide reviews government schemes against your venture profile and formally releases the best-fit opportunities here with tailored recommendations. Released recommendations are strictly indicative and never guarantee government approval.
            </>
          )}
        </span>
      </div>

      {/* Primary View Switcher — ONLY shown to Guides (Aspirants strictly view Formally Released Schemes) */}
      {isGuideMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-muted p-1">
            <button
              onClick={() => setTab("released")}
              className={`rounded-lg px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                tab === "released" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Formally Released ({releasedList.filter((r) => r.status === "RELEASED").length})
            </button>
            <button
              onClick={() => setTab("matches")}
              className={`rounded-lg px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                tab === "matches" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Gatekeeper Catalogue ({matchesList.length})
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-foreground">
              Formally Released Schemes ({releasedList.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Vetted and released exclusively for your venture by your Dedicated Guide.
            </p>
          </div>
          {releasedList.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8 h-9 text-xs"
                value={releasedSearch}
                onChange={(e) => setReleasedSearch(e.target.value)}
                placeholder="Filter your released schemes..."
              />
            </div>
          )}
        </div>
      )}

      {/* ── TAB 1: FORMALLY RELEASED SCHEMES + 5-STAGE APPLICATION TRACKER ── */}
      {(!isGuideMode || tab === "released") && (
        <div className="space-y-3">
          {releasedLoading ? (
            <Skeleton className="h-36 w-full" />
          ) : releasedList.length === 0 ? (
            <EmptyState
              icon={<Landmark className="h-6 w-6" />}
              title="No Schemes Released Yet"
              description={
                isGuideMode
                  ? "Evaluate matched schemes in the Gatekeeper Catalogue tab and release top opportunities to this entrepreneur."
                  : "Your Dedicated Guide evaluates your enterprise profile and funding requirements. When suitable opportunities are verified, your Guide will release them directly here with personalized guidance and official application links."
              }
              action={
                isGuideMode ? (
                  <Button size="sm" onClick={() => setTab("matches")}>Open Gatekeeper Catalogue</Button>
                ) : (
                  <Link to="/consultations?role=guide&compose=1">
                    <Button size="sm" variant="primary">
                      <MessageSquare className="h-3.5 w-3.5" /> Ask My Guide About Schemes
                    </Button>
                  </Link>
                )
              }
            />
          ) : filteredReleased.length === 0 ? (
            <EmptyState
              icon={<Search className="h-6 w-6" />}
              title="No Released Schemes Match That Filter"
              description="Clear the search filter to view all schemes formally released by your Guide."
              action={<Button size="sm" variant="outline" onClick={() => setReleasedSearch("")}>Clear Filter</Button>}
            />
          ) : (
            filteredReleased.map((rel) => {
              const sid = String(rel.scheme_id || rel.id);
              const stage = String(rel.application_stage || "Recommended") as SchemeApplicationStage;
              const isWithdrawn = rel.status === "WITHDRAWN";
              return (
                <Card key={String(rel.release_id || rel.id)} className={isWithdrawn ? "opacity-65" : ""}>
                  <CardContent className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-bold text-foreground">{String(rel.scheme_name || rel.name)}</h4>
                          <Badge variant={isWithdrawn ? "danger" : "success"}>
                            {isWithdrawn ? "WITHDRAWN" : stage}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {String(rel.scheme_agency || rel.agency || "")} ·{" "}
                          <strong className="text-foreground">{String(rel.scheme_amount || rel.amount || "See portal")}</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {Boolean(rel.application_url) && (
                          <a href={String(rel.application_url)} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="outline">
                              Official Portal <ExternalLink className="h-3.5 w-3.5" />
                            </Button>
                          </a>
                        )}
                        {isGuideMode && !isWithdrawn && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setWithdrawTarget({ schemeId: sid, schemeName: String(rel.scheme_name || rel.name) })}
                          >
                            <Undo2 className="h-3.5 w-3.5 text-rose-500" /> Withdraw
                          </Button>
                        )}
                      </div>
                    </div>

                    {Boolean(rel.guide_recommendation) && (
                      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                        <strong>Guide Recommendation:</strong> {String(rel.guide_recommendation)}
                      </div>
                    )}

                    {/* 5-Stage Application Progress Stepper */}
                    {!isWithdrawn && (
                      <div className="border-t border-border pt-3">
                        <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Application Progress Tracker
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {SCHEME_APPLICATION_STAGES.map((st) => (
                            <button
                              key={st}
                              onClick={() => void handleStageUpdate(sid, st)}
                              className={`rounded-full px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                                stage === st
                                  ? "bg-primary text-primary-foreground shadow-sm"
                                  : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground"
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* ── TAB 2: GUIDE GATEKEEPER DETERMINISTIC MATCHING CATALOGUE (NEVER RENDERED FOR ASPIRANTS) ── */}
      {isGuideMode && tab === "matches" && (
        <div className="space-y-4">
          {/* Search + Assistance Need Filter Bar */}
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div className="relative md:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    className="pl-9"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search 179+ schemes by name, ministry, agency, or keyword..."
                  />
                </div>
                <Select value={goalFilter} onChange={(e) => setGoalFilter(e.target.value)}>
                  {ASSISTANCE_GOALS.map((g) => (
                    <option key={g} value={g}>{g === "ALL" ? "All Assistance Goals" : g}</option>
                  ))}
                </Select>
                <Select value={quantumFilter} onChange={(e) => setQuantumFilter(e.target.value)}>
                  {FUNDING_QUANTUM_RANGES.map((q) => (
                    <option key={q} value={q}>{q === "ANY_AMOUNT" ? "Any Funding Quantum" : q}</option>
                  ))}
                </Select>
              </div>

              {/* Categorized Swiggy-inspired Pill Rail */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {[
                    "ALL",
                    "Tamil Nadu",
                    "Central Govt",
                    "Grant",
                    "Loan",
                    "Equity",
                    "R&D",
                    "Market",
                  ].map((pill) => (
                    <button
                      key={pill}
                      onClick={() => setCategoryPill(pill)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        categoryPill === pill
                          ? "bg-slate-900 text-white shadow-sm"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {pill === "ALL" ? "All Categories" : pill}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-slate-400" />
                  <Select className="h-8 w-44 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="ALL">All Eligibility Tiers</option>
                    <option value="ELIGIBLE">Eligible (≥ 65%)</option>
                    <option value="POTENTIAL">Potentially Eligible (50–64%)</option>
                    <option value="LOW">Needs Info / Low Fit (&lt; 50%)</option>
                    <option value="DISQUALIFIED">Not Eligible (Excluded)</option>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Scheme Discovery Grid */}
          {matchesLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Skeleton className="h-44 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
          ) : filteredMatches.length === 0 ? (
            <EmptyState
              icon={<Search className="h-6 w-6" />}
              title="No Schemes Match Current Filters"
              description="Try broadening your category pill, eligibility tier, or funding quantum filter."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredMatches.slice(0, 60).map((m) => {
                const isExpanded = expandedId === m.id;
                const isAlreadyReleased = releasedSchemeIdSet.has(m.id);

                return (
                  <Card key={m.id} className="flex flex-col justify-between hover:shadow-md transition-shadow">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            {badgeForStatus(m.recommendation_status)}
                            {m.structured_rules?.is_tn_only && <Badge variant="info">Tamil Nadu</Badge>}
                            {isAlreadyReleased && <Badge variant="success">Released ✓</Badge>}
                          </div>
                          <h4 className="text-sm font-extrabold text-foreground leading-snug">{m.name}</h4>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {m.agency || m.ministry || "Government Programme"} ·{" "}
                            <span className="font-semibold text-foreground">{m.amount || "Varies"}</span>
                          </p>
                        </div>

                        {/* Match Score Pill */}
                        <div
                          className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl text-xs font-extrabold ${
                            m.is_disqualified
                              ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 ring-1 ring-rose-500/25"
                              : m.match_score >= 80
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/25"
                                : m.match_score >= 65
                                  ? "bg-primary/10 text-primary ring-1 ring-primary/25"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-1 ring-amber-500/25"
                          }`}
                        >
                          <span>{m.match_score}%</span>
                          <span className="text-[9px] font-semibold uppercase">Fit</span>
                        </div>
                      </div>

                      {m.brief && <p className="text-xs text-muted-foreground line-clamp-2">{m.brief}</p>}

                      {/* Explainable WHY THIS MATCHED */}
                      {m.match_reasons.length > 0 && (
                        <div className="space-y-1 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            Why This Matched
                          </div>
                          {m.match_reasons.slice(0, isExpanded ? 10 : 3).map((r, i) => (
                            <div key={i} className="flex items-start gap-1.5 text-xs text-foreground/90">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              <span>{r}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Hard Disqualifications or Concerns */}
                      {m.potential_concerns.length > 0 && (
                        <div className={`space-y-1 rounded-xl border p-3 ${m.is_disqualified ? "border-rose-500/25 bg-rose-500/[0.06]" : "border-amber-500/25 bg-amber-500/[0.06]"}`}>
                          <div className={`text-[10px] font-bold uppercase tracking-wider ${m.is_disqualified ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"}`}>
                            {m.is_disqualified ? "Mandatory Gatekeeper Exclusion" : "Verification Notes"}
                          </div>
                          {m.potential_concerns.slice(0, isExpanded ? 10 : 2).map((c, i) => (
                            <div key={i} className="flex items-start gap-1.5 text-xs text-foreground/90">
                              <AlertCircle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${m.is_disqualified ? "text-rose-500" : "text-amber-500"}`} />
                              <span>{c}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Expandable Evidence Checklist & Guide Intelligence */}
                      {isExpanded && (
                        <div className="space-y-3 border-t border-border pt-3">
                          {m.checklist.length > 0 && (
                            <div>
                              <div className="mb-1.5 text-[11px] font-bold text-foreground">Item-by-Item Evidence Checklist</div>
                              <div className="space-y-1.5">
                                {m.checklist.map((item, idx) => (
                                  <div key={idx} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs">
                                    <span className="text-foreground/90">{item.item}</span>
                                    <Badge
                                      variant={
                                        item.status === "Verified Eligible"
                                          ? "success"
                                          : item.status === "Disqualified"
                                            ? "danger"
                                            : "warning"
                                      }
                                    >
                                      {item.status}
                                    </Badge>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Terms, Application Process, Timeline & Contact */}
                          {(parseJsonStringList(m.terms).length > 0 || m.process || m.timeline || m.contact) && (
                            <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1.5">
                              <div className="font-bold text-foreground">Scheme Terms &amp; Application Guide</div>
                              {parseJsonStringList(m.terms).length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                                  {parseJsonStringList(m.terms).map((t, i) => (
                                    <li key={i}>{t}</li>
                                  ))}
                                </ul>
                              )}
                              {m.process && <p className="text-muted-foreground"><strong className="text-foreground">Process:</strong> {m.process}</p>}
                              {m.timeline && <p className="text-muted-foreground"><strong className="text-foreground">Timeline:</strong> {m.timeline}</p>}
                              {m.contact && <p className="text-muted-foreground"><strong className="text-foreground">Contact:</strong> {m.contact}</p>}
                            </div>
                          )}

                          {/* Guide-only Intelligence (never rendered or returned in Aspirant mode!) */}
                          {isGuideMode && (parseJsonStringList(m.red_flags).length > 0 || parseJsonStringList(m.hidden_agenda).length > 0) && (
                            <div className="grid grid-cols-1 gap-2">
                              {parseJsonStringList(m.red_flags).length > 0 && (
                                <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3 text-xs space-y-1">
                                  <div className="font-bold text-rose-700 dark:text-rose-400">Guide-Only Red Flags</div>
                                  <ul className="list-disc pl-4 space-y-0.5 text-foreground/90">
                                    {parseJsonStringList(m.red_flags).map((rf, i) => <li key={i}>{rf}</li>)}
                                  </ul>
                                </div>
                              )}
                              {parseJsonStringList(m.hidden_agenda).length > 0 && (
                                <div className="rounded-xl border border-secondary/30 bg-secondary/[0.06] p-3 text-xs space-y-1">
                                  <div className="font-bold text-secondary">Guide-Only Hidden Agenda / Panel Nuances</div>
                                  <ul className="list-disc pl-4 space-y-0.5 text-foreground/90">
                                    {parseJsonStringList(m.hidden_agenda).map((ha, i) => <li key={i}>{ha}</li>)}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Card Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                        <button
                          onClick={() => setExpandedId(isExpanded ? null : m.id)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          {isExpanded ? "Hide Checklist" : "Evidence Checklist & Details"}
                        </button>

                        <div className="flex items-center gap-2">
                          {isGuideMode && !isAlreadyReleased && (
                            <>
                              {m.is_disqualified ? (
                                <Button size="sm" variant="outline" onClick={() => setReviewTarget(m)}>
                                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> Request Support Review
                                </Button>
                              ) : (
                                <Button size="sm" variant="primary" onClick={() => setReleaseTarget(m)}>
                                  <Send className="h-3.5 w-3.5" /> Release to Founder
                                </Button>
                              )}
                            </>
                          )}
                          {m.application_url && (
                            <a href={m.application_url} target="_blank" rel="noopener noreferrer">
                              <Button size="sm" variant="ghost"><ExternalLink className="h-3.5 w-3.5" /></Button>
                            </a>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Guide Release Scheme Modal */}
      <ModalDialog
        open={Boolean(releaseTarget)}
        onOpenChange={(o) => !o && setReleaseTarget(null)}
        title={`Release Scheme: ${releaseTarget?.name || ""}`}
        description="Formally release this scheme to the entrepreneur's dashboard with your guidance note."
      >
        <form onSubmit={handleReleaseSubmit} className="space-y-4">
          <div>
            <FieldLabel required>Entrepreneur-Facing Recommendation</FieldLabel>
            <Textarea
              required
              value={guideRec}
              onChange={(e) => setGuideRec(e.target.value)}
              placeholder="Explain why this scheme fits their venture and next DPR steps..."
            />
          </div>
          <div>
            <FieldLabel>Internal Guide Evaluation Note (Private — never shown to Aspirant)</FieldLabel>
            <Textarea
              value={guideNote}
              onChange={(e) => setGuideNote(e.target.value)}
              placeholder="Internal checklist remarks or follow-up reminder..."
            />
          </div>
          {releaseTarget?.is_disqualified && (
            <label className="flex items-center gap-2 text-xs text-rose-700 font-semibold">
              <input type="checkbox" checked={allowOverride} onChange={(e) => setAllowOverride(e.target.checked)} />
              Confirm verification override for disqualified gatekeeper criterion
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReleaseTarget(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Confirm Release</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Guide Support Review Modal */}
      <ModalDialog
        open={Boolean(reviewTarget)}
        onOpenChange={(o) => !o && setReviewTarget(null)}
        title={`Escalate for Support Review: ${reviewTarget?.name || ""}`}
        description="Request Fulcrum Directorate approval when a borderline or excluded scheme warrants manual exception."
      >
        <form onSubmit={handleSubmitReview} className="space-y-4">
          <div>
            <FieldLabel required>Guide Justification (min 10 characters)</FieldLabel>
            <Textarea
              required
              minLength={10}
              value={reviewJustification}
              onChange={(e) => setReviewJustification(e.target.value)}
              placeholder="Provide commercial rationale and supporting statutory evidence..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Submit Support Review</Button>
          </div>
        </form>
      </ModalDialog>
      <ConfirmActionModal
        open={Boolean(withdrawTarget)}
        onOpenChange={(o) => !o && setWithdrawTarget(null)}
        title={`Withdraw "${withdrawTarget?.schemeName || ""}"?`}
        description="This removes the scheme from the entrepreneur's formally released shortlist. You can re-release it later if appropriate."
        confirmLabel="Confirm Withdrawal"
        confirmVariant="danger"
        loading={busy}
        onConfirm={() => void handleWithdrawConfirmed()}
      />
    </div>
  );
}

export function SchemesDiscoveryPage() {
  const { activeWorkspace } = useAuth();
  return <SchemesDiscoveryView mode={activeWorkspace === "guide" ? "guide" : "aspirant"} />;
}
