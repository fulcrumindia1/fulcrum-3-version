// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Area 15: Grafana-Grade Analytics & IT Telemetry
// Combines Business Analyst intelligence (conversion funnels, supply-vs-demand
// district heatbars, mentor utilization, scheme pipelines, activity time-series)
// with Full IT Department / SRE / InfoSec observability (SLA aging, audit log
// velocity, account lifecycle counts, and live production-readiness checks).
// =============================================================================

import React, { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Printer,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { api } from "../../lib/api";
import {
  DonutBreakdownChart,
  FunnelBarChart,
  GrafanaPanel,
  HistogramColumnChart,
  MultiSeriesTimeChart,
  SemiGaugeCard,
} from "../../components/charts/GrafanaPrimitives";
import { Badge, Button, Skeleton } from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

type RangeOption = "7d" | "30d" | "90d" | "all";
type TimeChartMode = "journey" | "growth" | "audit";

interface TelemetryPayload {
  generated_at: string;
  range: RangeOption;
  query_latency_ms: number;
  headline: {
    active_aspirants: number;
    active_guides: number;
    active_smes: number;
    active_schemes: number;
    total_journey_events: number;
    open_consultations: number;
    total_consultations: number;
    released_schemes: number;
  };
  gauges: {
    guide_coverage_pct: number;
    sme_coverage_pct: number;
    avg_profile_readiness_pct: number;
    consultation_resolution_pct: number;
    nda_compliance_pct: number;
    scheme_adoption_pct: number;
  };
  time_series: Array<{
    label: string;
    registrations: number;
    journey_aspirant: number;
    journey_guide: number;
    journey_sme: number;
    journey_admin: number;
    journey_total: number;
    consultations_opened: number;
    consultations_resolved: number;
    audit_events: number;
  }>;
  lifecycle_funnel: Array<{ step: string; count: number; pct: number }>;
  scheme_pipeline: Array<{ stage: string; count: number }>;
  scheme_catalogue: {
    total_active: number;
    total_archived: number;
    tamil_nadu_scoped: number;
    central_or_all_india: number;
    with_red_flags: number;
    with_panel_nuances: number;
  };
  district_supply_demand: Array<{
    district: string;
    ventures: number;
    guides: number;
    smes: number;
    ventures_per_guide: number;
  }>;
  mentor_caseload: Array<{
    id: string;
    name: string;
    role: "guide" | "sme";
    district: string;
    active_caseload: number;
    open_consultations: number;
    median_response_hours: number | null;
    utilization_tier: "available" | "moderate" | "overloaded";
    has_sla_alert: boolean;
  }>;
  median_mentor_response_hours: number | null;
  case_hub_telemetry: {
    overdue_actions: number;
    open_actions: number;
    pending_vault_reviews: number;
    total_vault_documents: number;
    scheduled_sessions: number;
    completed_sessions: number;
    pending_sme_referrals: number;
    feeling_stuck_warnings: number;
  };
  sector_distribution: Array<{ name: string; value: number }>;
  stage_distribution: Array<{ name: string; value: number }>;
  profile_readiness_histogram: Array<{ label: string; count: number; tone: "success" | "info" | "warning" | "danger" }>;
  it_telemetry: {
    consultation_sla_aging: Array<{ label: string; count: number; tone: "success" | "info" | "warning" | "danger" }>;
    inactivity_alerts_total: number;
    inactivity_unresolved: number;
    audit_by_entity: Array<{ entity: string; count: number }>;
    account_lifecycle: {
      active: number;
      suspended: number;
      archived: number;
      pending_deletion: number;
      legal_holds: number;
    };
    governance_health: {
      pending_nda_grants: number;
      open_coi_reviews: number;
      open_complaints_count: number;
      pending_scheme_reviews: number;
      open_directives: number;
    };
    production_readiness: Array<{
      id: string;
      label: string;
      status: "pass" | "warn";
      detail: string;
    }>;
  };
}

export function AdminAnalyticsPage() {
  const { toast } = useToast();
  const [range, setRange] = useState<RangeOption>("30d");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [timeMode, setTimeMode] = useState<TimeChartMode>("journey");

  const { data, isLoading, isFetching, refetch } = useQuery<TelemetryPayload>({
    queryKey: ["admin", "telemetry", range],
    queryFn: () => api.get<TelemetryPayload>(`/hermes/telemetry?range=${range}`),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    refetchInterval: autoRefresh ? 30_000 : false,
  });

  const handleExportSnapshot = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fulcrum-telemetry-${range}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ type: "success", title: "Exported live Grafana telemetry JSON" });
  };

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const maxDistrictVal = Math.max(
    1,
    ...data.district_supply_demand.map((d) => Math.max(d.ventures, d.guides + d.smes))
  );
  const maxMentorLoad = Math.max(4, ...data.mentor_caseload.map((m) => m.active_caseload));
  const totalPipelineReleases = Math.max(1, data.scheme_pipeline.reduce((sum, p) => sum + p.count, 0));

  const timeChartSeries =
    timeMode === "journey"
      ? [
          { key: "journey_aspirant", label: "Entrepreneur", color: "#4F46E5" },
          { key: "journey_guide", label: "Guide", color: "#10B981" },
          { key: "journey_sme", label: "Domain SME", color: "#F59E0B" },
          { key: "journey_admin", label: "Directorate", color: "#E11D48" },
        ]
      : timeMode === "growth"
        ? [
            { key: "registrations", label: "New Ventures", color: "#4F46E5" },
            { key: "consultations_opened", label: "Chats Opened", color: "#F59E0B" },
            { key: "consultations_resolved", label: "Chats Resolved", color: "#10B981" },
          ]
        : [{ key: "audit_events", label: "Audit Log Events", color: "#0EA5E9" }];

  const timeChartData = data.time_series.map((row) => ({
    label: row.label,
    values: {
      journey_aspirant: row.journey_aspirant,
      journey_guide: row.journey_guide,
      journey_sme: row.journey_sme,
      journey_admin: row.journey_admin,
      registrations: row.registrations,
      consultations_opened: row.consultations_opened,
      consultations_resolved: row.consultations_resolved,
      audit_events: row.audit_events,
    },
  }));

  const passCount = data.it_telemetry.production_readiness.filter((r) => r.status === "pass").length;

  const timeSeriesTotal = timeChartData.reduce(
    (sum, row) => {
      const vals = row.values as Record<string, number>;
      return sum + timeChartSeries.reduce((sSum, s) => sSum + (vals[s.key] || 0), 0);
    },
    0
  );
  const latencyLabel =
    data.query_latency_ms >= 1000
      ? `${(data.query_latency_ms / 1000).toFixed(1)}s`
      : `${data.query_latency_ms}ms`;

  return (
    <div className="space-y-4">
      {/* ── Compact Single-Row Executive Command Toolbar (Zero duplicate title; keeps gauges & chart above the fold) ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Live · {latencyLabel}
          </span>
          <span className="text-muted-foreground">
            Updated {new Date(data.generated_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
          </span>
          {isFetching && (
            <span className="text-[11px] font-semibold text-primary">Refreshing…</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Touch-Friendly Time Range Pills */}
          <div className="inline-flex rounded-xl border border-border bg-muted/50 p-0.5">
            {(["7d", "30d", "90d", "all"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`min-h-[36px] sm:min-h-[32px] rounded-lg px-3 py-1 font-mono text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                  range === r ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {r === "all" ? "All" : r.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex min-h-[36px] sm:min-h-[32px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold cursor-pointer transition-colors ${
              autoRefresh
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-background text-muted-foreground hover:text-foreground"
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            {autoRefresh ? "Auto 30s" : "Auto-refresh"}
          </button>

          <Button size="sm" variant="outline" className="min-h-[36px] sm:min-h-0" onClick={() => void refetch()}>
            Refresh
          </Button>
          <Button size="sm" variant="outline" className="min-h-[36px] sm:min-h-0" onClick={handleExportSnapshot}>
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          <Button size="sm" variant="outline" className="min-h-[36px] sm:min-h-0" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
        </div>
      </div>

      {/* ── Row 1: 6 Clickable Drill-Down Grafana Threshold Gauges ── */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Link to="/admin/hermes?tab=matching" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to assign Guides in Area 14 Matchmaker">
          <SemiGaugeCard
            label="Guide Coverage"
            value={data.gauges.guide_coverage_pct}
            sublabel={`${data.headline.active_guides} Guides · Act →`}
            goodThreshold={85}
            warnThreshold={65}
          />
        </Link>
        <Link to="/admin/assignments" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to manage Domain SME assignments">
          <SemiGaugeCard
            label="SME Coverage"
            value={data.gauges.sme_coverage_pct}
            sublabel={`${data.headline.active_smes} SMEs · Manage →`}
            goodThreshold={60}
            warnThreshold={30}
          />
        </Link>
        <Link to="/admin/hermes?tab=attention" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to review incomplete venture profiles">
          <SemiGaugeCard
            label="Avg Readiness"
            value={data.gauges.avg_profile_readiness_pct}
            sublabel={`${data.headline.active_aspirants} ventures · Triage →`}
            goodThreshold={70}
            warnThreshold={50}
          />
        </Link>
        <Link to="/admin/hermes?tab=intervention" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to inspect & intervene on overdue >48h chats">
          <SemiGaugeCard
            label="Chat Resolution"
            value={data.gauges.consultation_resolution_pct}
            sublabel={`${data.headline.open_consultations}/${data.headline.total_consultations} open · Act →`}
            goodThreshold={75}
            warnThreshold={45}
          />
        </Link>
        <Link to="/admin/legal" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to inspect Pending NDA agreements">
          <SemiGaugeCard
            label="NDA Compliance"
            value={data.gauges.nda_compliance_pct}
            sublabel={`${data.it_telemetry.governance_health.pending_nda_grants} pending · Legal →`}
            goodThreshold={90}
            warnThreshold={75}
          />
        </Link>
        <Link to="/admin/hermes?tab=intervention" className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40" title="Click to view Guides ready to release schemes">
          <SemiGaugeCard
            label="Scheme Adoption"
            value={data.gauges.scheme_adoption_pct}
            sublabel={`${data.headline.released_schemes} released · Gaps →`}
            goodThreshold={60}
            warnThreshold={25}
          />
        </Link>
      </div>

      {/* ── Row 2: Main Grafana Time-Series Activity Panel ── */}
      <GrafanaPanel
        title="Platform Activity & Growth"
        subtitle={`Chronological breakdown across ${range === "all" ? "full institutional history" : `last ${range.toUpperCase()}`}`}
        accent="bg-indigo-500"
        actions={
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            {(
              [
                { id: "journey", label: "Journey by Role" },
                { id: "growth", label: "Ventures & Chats" },
                { id: "audit", label: "Audit Velocity" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setTimeMode(m.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                  timeMode === m.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        }
      >
        {timeSeriesTotal === 0 && range !== "all" ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 py-10 px-4 text-center">
            <Activity className="mb-2 h-6 w-6 text-muted-foreground" />
            <p className="text-xs font-bold text-foreground">
              No {timeMode === "journey" ? "Journey milestones" : timeMode === "growth" ? "new ventures or chats" : "audit events"} recorded in the last {range.toUpperCase()}
            </p>
            <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
              Expand the time window to view full historical institutional activity.
            </p>
            <div className="mt-3 flex gap-2">
              {range !== "90d" && (
                <Button size="sm" variant="outline" onClick={() => setRange("90d")}>
                  Try Last 90D
                </Button>
              )}
              <Button size="sm" variant="primary" onClick={() => setRange("all")}>
                View All Time
              </Button>
            </div>
          </div>
        ) : (
          <MultiSeriesTimeChart
            data={timeChartData}
            series={timeChartSeries}
            mode={timeMode === "journey" ? "stacked-bar" : "area-line"}
          />
        )}
      </GrafanaPanel>

      {/* ── Row 3: Business Analyst Funnels & Scheme Pipeline ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <GrafanaPanel
          title="Entrepreneur Lifecycle Conversion Funnel"
          subtitle="Tracks drop-off from registration through profile readiness, mentor assignment, and funding execution"
          accent="bg-emerald-500"
          actions={
            <Link to="/admin/hermes" className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3" /> Open Matchmaker
            </Link>
          }
        >
          <FunnelBarChart steps={data.lifecycle_funnel} />
        </GrafanaPanel>

        <GrafanaPanel
          title="Scheme Release-to-Sanction Pipeline & Catalogue Intelligence"
          subtitle={`${data.scheme_catalogue.total_active} active schemes (${data.scheme_catalogue.tamil_nadu_scoped} TN scoped · ${data.scheme_catalogue.with_red_flags} with Red Flags · ${data.scheme_catalogue.with_panel_nuances} with Nuances)`}
          accent="bg-violet-500"
          actions={
            <Link to="/admin/schemes" className="text-[11px] font-bold text-primary hover:underline">
              Inspect Catalogue →
            </Link>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {data.scheme_pipeline.map((p) => (
                <div key={p.stage} className="rounded-xl border border-border bg-muted/25 p-2.5 text-center">
                  <div className="font-mono text-lg font-black text-foreground">{p.count}</div>
                  <div className="text-[10px] font-bold text-muted-foreground leading-tight mt-0.5">{p.stage}</div>
                </div>
              ))}
            </div>

            {/* Proportional Pipeline Ribbon */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-muted-foreground">Release Stage Composition</div>
              <div className="flex h-4 w-full overflow-hidden rounded-full bg-muted">
                {data.scheme_pipeline.map((p, idx) => {
                  const pct = (p.count / totalPipelineReleases) * 100;
                  if (pct <= 0) return null;
                  const colors = ["#6366F1", "#0EA5E9", "#F59E0B", "#10B981", "#F43F5E", "#64748B"];
                  return (
                    <div
                      key={p.stage}
                      style={{ width: `${pct}%`, backgroundColor: colors[idx % colors.length] }}
                      title={`${p.stage}: ${p.count}`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Catalogue Enrichment Coverage */}
            <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">Red Flags Curated</div>
                <div className="font-mono text-base font-black text-foreground mt-0.5">
                  {data.scheme_catalogue.with_red_flags} / {data.scheme_catalogue.total_active}
                </div>
              </div>
              <div className="rounded-xl border border-secondary/20 bg-secondary/[0.06] px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-secondary">Panel Nuances Curated</div>
                <div className="font-mono text-base font-black text-foreground mt-0.5">
                  {data.scheme_catalogue.with_panel_nuances} / {data.scheme_catalogue.total_active}
                </div>
              </div>
            </div>
          </div>
        </GrafanaPanel>
      </div>

      {/* ── Row 4: District Supply vs Demand & Mentor Utilization Leaderboard ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <GrafanaPanel
          title="District Demand vs. Mentor Supply"
          subtitle="Paired comparison of active entrepreneurs (Indigo) vs local Guides + SMEs (Emerald) — flags recruitment gaps"
          accent="bg-sky-500"
        >
          <div className="space-y-3">
            {data.district_supply_demand.map((d) => {
              const ventureW = Math.max(4, Math.round((d.ventures / maxDistrictVal) * 100));
              const mentorSupply = d.guides + d.smes;
              const mentorW = Math.max(mentorSupply > 0 ? 4 : 0, Math.round((mentorSupply / maxDistrictVal) * 100));
              const underserved = d.ventures >= 3 && d.guides === 0;
              return (
                <div key={d.district} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-bold text-foreground truncate">{d.district}</span>
                      {underserved && <Badge variant="danger">0 Local Guides</Badge>}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground shrink-0">
                      <span className="text-indigo-500 font-bold">{d.ventures}V</span> ·{" "}
                      <span className="text-emerald-500 font-bold">{d.guides}G</span> ·{" "}
                      <span className="text-amber-500 font-bold">{d.smes}S</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${ventureW}%` }} />
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted/60 overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${mentorW}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </GrafanaPanel>

        <GrafanaPanel
          title="Mentor Caseload & Response-Time SLA"
          subtitle="Green: Available (0–3) · Amber: Moderate (4–7) · Rose: Overloaded (8+)"
          accent="bg-amber-500"
          badge={
            data.median_mentor_response_hours !== null && data.median_mentor_response_hours !== undefined ? (
              <Badge variant={data.median_mentor_response_hours <= 24 ? "success" : data.median_mentor_response_hours <= 48 ? "warning" : "danger"}>
                Median Reply: {data.median_mentor_response_hours}h
              </Badge>
            ) : undefined
          }
          actions={
            <Link to="/admin/assignments" className="text-[11px] font-bold text-primary hover:underline">
              Rebalance →
            </Link>
          }
        >
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {data.mentor_caseload.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">No active mentors recorded yet.</div>
            ) : (
              data.mentor_caseload.map((m) => {
                const barW = Math.max(m.active_caseload > 0 ? 8 : 2, Math.round((m.active_caseload / maxMentorLoad) * 100));
                const barColor =
                  m.utilization_tier === "overloaded"
                    ? "#F43F5E"
                    : m.utilization_tier === "moderate"
                      ? "#F59E0B"
                      : "#10B981";
                return (
                  <div key={`${m.role}-${m.id}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge variant={m.role === "guide" ? "success" : "brand"}>{m.role.toUpperCase()}</Badge>
                        <span className="font-bold text-foreground truncate">{m.name}</span>
                        <span className="text-[11px] text-muted-foreground hidden sm:inline">· {m.district}</span>
                        {m.has_sla_alert && <Badge variant="danger">SLA Alert</Badge>}
                      </div>
                      <div className="font-mono text-[11px] shrink-0 flex items-center gap-1.5">
                        {m.median_response_hours !== null && m.median_response_hours !== undefined && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                              m.median_response_hours <= 24
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : m.median_response_hours <= 48
                                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                  : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {m.median_response_hours}h SLA
                          </span>
                        )}
                        <strong className="text-foreground">{m.active_caseload} cases</strong>
                        {m.open_consultations > 0 && (
                          <span className="text-amber-600 dark:text-amber-400">({m.open_consultations} open)</span>
                        )}
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted/70 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${barW}%`, backgroundColor: barColor }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </GrafanaPanel>
      </div>

      {/* ── Row 5: Sector Mix, Venture Stage Mix & Profile Readiness Histogram ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <GrafanaPanel title="Venture Sector Composition" subtitle="Hover ring slices for exact share" accent="bg-indigo-500">
          <DonutBreakdownChart items={data.sector_distribution} centerLabel="Ventures" />
        </GrafanaPanel>

        <GrafanaPanel title="Enterprise Maturity Stages" subtitle="Portfolio distribution across lifecycle stages" accent="bg-emerald-500">
          <DonutBreakdownChart items={data.stage_distribution} centerLabel="Stages" />
        </GrafanaPanel>

        <GrafanaPanel
          title="Profile Readiness Histogram"
          subtitle="60%+ required for deterministic 179-scheme matching"
          accent="bg-amber-500"
        >
          <HistogramColumnChart buckets={data.profile_readiness_histogram} unit="entrepreneurs" />
        </GrafanaPanel>
      </div>

      {/* ── Row 5B: Case Hub & 1-on-1 Mentorship Execution Health ── */}
      {data.case_hub_telemetry && (
        <GrafanaPanel
          title="Case Hub & 1-on-1 Mentorship Execution Health"
          subtitle="Live bespoke action plans, document vault reviews, 1-on-1 calls, SME referrals, and quiet 'Feeling Stuck' early warnings"
          accent="bg-teal-500"
          badge={
            data.case_hub_telemetry.feeling_stuck_warnings > 0 ? (
              <Badge variant="danger">{data.case_hub_telemetry.feeling_stuck_warnings} Feeling Stuck</Badge>
            ) : (
              <Badge variant="success">No Drop-Off Alerts</Badge>
            )
          }
          actions={
            <Link to="/admin/hermes?tab=intervention" className="text-[11px] font-bold text-primary hover:underline">
              Open Intervention Queue →
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Overdue / Open Tasks</div>
              <div className={`font-mono text-lg font-black mt-0.5 ${data.case_hub_telemetry.overdue_actions > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"}`}>
                {data.case_hub_telemetry.overdue_actions} <span className="text-xs font-semibold text-muted-foreground">/ {data.case_hub_telemetry.open_actions}</span>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Vault Awaiting Review</div>
              <div className={`font-mono text-lg font-black mt-0.5 ${data.case_hub_telemetry.pending_vault_reviews > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
                {data.case_hub_telemetry.pending_vault_reviews} <span className="text-xs font-semibold text-muted-foreground">/ {data.case_hub_telemetry.total_vault_documents} docs</span>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">1-on-1 Calls Scheduled</div>
              <div className="font-mono text-lg font-black text-indigo-600 dark:text-indigo-400 mt-0.5">
                {data.case_hub_telemetry.scheduled_sessions}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">1-on-1 Calls Completed</div>
              <div className="font-mono text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                {data.case_hub_telemetry.completed_sessions}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Pending SME Referrals</div>
              <div className={`font-mono text-lg font-black mt-0.5 ${data.case_hub_telemetry.pending_sme_referrals > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
                {data.case_hub_telemetry.pending_sme_referrals}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/25 p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Feeling Stuck Pulses</div>
              <div className={`font-mono text-lg font-black mt-0.5 ${data.case_hub_telemetry.feeling_stuck_warnings > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                {data.case_hub_telemetry.feeling_stuck_warnings}
              </div>
            </div>
          </div>
        </GrafanaPanel>
      )}

      {/* ── Row 6: Full IT Department / SRE / InfoSec Observability Cockpit ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <GrafanaPanel
          title="Consultation SLA Aging"
          subtitle="Unresolved threads grouped by response wait time"
          accent="bg-rose-500"
          badge={
            data.it_telemetry.inactivity_unresolved > 0 ? (
              <Badge variant="danger">{data.it_telemetry.inactivity_unresolved} SLA Alerts</Badge>
            ) : (
              <Badge variant="success">SLA Healthy</Badge>
            )
          }
        >
          <HistogramColumnChart buckets={data.it_telemetry.consultation_sla_aging} unit="open chats" />
        </GrafanaPanel>

        <GrafanaPanel
          title="Governance & Account Lifecycle"
          subtitle="Real-time security, compliance & audit log distribution"
          accent="bg-violet-500"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-border bg-muted/25 p-2.5">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Active / Total</div>
                <div className="font-mono text-base font-black text-emerald-600 dark:text-emerald-400">
                  {data.it_telemetry.account_lifecycle.active}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-2.5">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Suspended / Archived</div>
                <div className="font-mono text-base font-black text-foreground">
                  {data.it_telemetry.account_lifecycle.suspended} / {data.it_telemetry.account_lifecycle.archived}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-2.5">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Pending Deletion / Holds</div>
                <div className="font-mono text-base font-black text-amber-600 dark:text-amber-400">
                  {data.it_telemetry.account_lifecycle.pending_deletion} / {data.it_telemetry.account_lifecycle.legal_holds}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-2.5">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">COI / Complaints / Reviews</div>
                <div className="font-mono text-base font-black text-rose-600 dark:text-rose-400">
                  {data.it_telemetry.governance_health.open_coi_reviews} /{" "}
                  {data.it_telemetry.governance_health.open_complaints_count} /{" "}
                  {data.it_telemetry.governance_health.pending_scheme_reviews}
                </div>
              </div>
            </div>

            {data.it_telemetry.audit_by_entity.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Recent Audit Volume by Domain
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {data.it_telemetry.audit_by_entity.slice(0, 6).map((a) => (
                    <span
                      key={a.entity}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/30 px-2 py-0.5 font-mono text-[11px]"
                    >
                      <span className="text-muted-foreground">{a.entity}</span>
                      <strong className="text-foreground">{a.count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </GrafanaPanel>

        <GrafanaPanel
          title="IT & InfoSec Production Readiness"
          subtitle={`${passCount}/${data.it_telemetry.production_readiness.length} live platform safeguards green`}
          accent={passCount === data.it_telemetry.production_readiness.length ? "bg-emerald-500" : "bg-amber-500"}
          badge={
            <Badge variant={passCount === data.it_telemetry.production_readiness.length ? "success" : "warning"}>
              <Server className="mr-1 h-3 w-3" /> {passCount}/{data.it_telemetry.production_readiness.length}
            </Badge>
          }
        >
          <div className="space-y-2">
            {data.it_telemetry.production_readiness.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start gap-2 rounded-xl border border-border bg-muted/20 px-2.5 py-2 text-xs"
              >
                {chk.status === "pass" ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                )}
                <div className="min-w-0">
                  <div className="font-bold text-foreground leading-tight">{chk.label}</div>
                  <div className="text-[11px] text-muted-foreground leading-snug mt-0.5">{chk.detail}</div>
                </div>
              </div>
            ))}
            <div className="pt-1 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Strictly Read-Only Telemetry
              </span>
              <Link to="/admin/hermes" className="font-bold text-primary hover:underline inline-flex items-center gap-1">
                <Users className="h-3 w-3" /> Area 14 Setup
              </Link>
            </div>
          </div>
        </GrafanaPanel>
      </div>
    </div>
  );
}
