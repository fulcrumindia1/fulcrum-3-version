// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Executive Overview (All 13 Institutional Areas)
// Features actionable Operational Alerts banner, clickable database KPIs,
// and unified Dark/Light Fulcrum-India design system.
// =============================================================================

import React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Archive,
  Briefcase,
  Building2,
  Clock,
  Compass,
  FileCheck2,
  Handshake,
  Landmark,
  PhoneCall,
  Scale,
  ShieldAlert,
  Sparkles,
  UserCog,
  Users,
} from "lucide-react";
import type { AdminDashboardMetrics } from "@shared/types/database";
import { api } from "../../lib/api";
import { Badge, Card, CardContent, Skeleton } from "../../components/ui/primitives";

export function AdminOverviewPage() {
  const { data: metrics, isLoading } = useQuery<AdminDashboardMetrics>({
    queryKey: ["admin", "metrics"],
    queryFn: () => api.get<AdminDashboardMetrics>("/admin/metrics"),
  });

  const attentionCount =
    (metrics?.pending_directives_count ?? 0) +
    (metrics?.open_complaints_count ?? 0) +
    (metrics?.pending_reviews_count ?? 0) +
    (metrics?.open_conflicts_count ?? 0);

  const kpis = [
    { label: "Active Aspirants", val: metrics?.aspirants_count ?? 0, tone: "text-primary", to: "/admin/aspirants" },
    { label: "Active Guides", val: metrics?.guides_count ?? 0, tone: "text-emerald-600 dark:text-emerald-400", to: "/admin/guides" },
    { label: "Active Domain SMEs", val: metrics?.smes_count ?? 0, tone: "text-amber-600 dark:text-amber-400", to: "/admin/smes" },
    { label: "Active Journeys", val: metrics?.active_journeys_count ?? 0, tone: "text-foreground", to: "/admin/aspirants" },
    { label: "Funding Schemes", val: metrics?.schemes_count ?? 0, tone: "text-primary", to: "/admin/schemes" },
    { label: "Pending Directives", val: metrics?.pending_directives_count ?? 0, tone: "text-rose-600 dark:text-rose-400", to: "/admin/governance" },
    { label: "Open Complaints", val: metrics?.open_complaints_count ?? 0, tone: "text-rose-600 dark:text-rose-400", to: "/admin/complaints" },
    { label: "Scheme Support Reviews", val: metrics?.pending_reviews_count ?? 0, tone: "text-amber-600 dark:text-amber-400", to: "/admin/governance" },
    { label: "Open SME Conflicts", val: metrics?.open_conflicts_count ?? 0, tone: "text-secondary", to: "/admin/conflicts" },
  ];

  const areas = [
    { num: 1, title: "Aspirants & Journeys", desc: "Directory, case inspection, timelines & PDF dossiers", to: "/admin/aspirants", icon: <Users className="h-5 w-5" /> },
    { num: 2, title: "Guides Management", desc: "Provision certified Guides, edit credentials & headshots", to: "/admin/guides", icon: <Compass className="h-5 w-5" /> },
    { num: 3, title: "SMEs Management", desc: "Provision Domain SMEs & manage specialist directory", to: "/admin/smes", icon: <Briefcase className="h-5 w-5" /> },
    { num: 4, title: "Mentor Assignments", desc: "Assign, co-assign, selectively replace & handover history", to: "/admin/assignments", icon: <Handshake className="h-5 w-5" /> },
    { num: 5, title: "Inquiries & Directives", desc: "Issue official mentor directives & review scheme overrides", to: "/admin/governance", icon: <Building2 className="h-5 w-5" /> },
    { num: 6, title: "Scheme Catalogue (CRUD)", desc: "Manage 179+ schemes, archive/restore & delegate priorities", to: "/admin/schemes", icon: <Landmark className="h-5 w-5" /> },
    { num: 7, title: "Multi-Role Grants", desc: "Grant, suspend, reinstate & revoke role capabilities", to: "/admin/roles", icon: <UserCog className="h-5 w-5" /> },
    { num: 8, title: "Legal & NDA Records", desc: "Immutable signed Terms & NDA cryptographic audit trail", to: "/admin/legal", icon: <FileCheck2 className="h-5 w-5" /> },
    { num: 9, title: "Confidential Complaints", desc: "Private entrepreneur complaints & reassignment reviews", to: "/admin/complaints", icon: <ShieldAlert className="h-5 w-5" /> },
    { num: 10, title: "Inactivity Monitor", desc: "Guide/SME SLA alerts + supportive 14/30/60d engagement", to: "/admin/inactivity", icon: <Clock className="h-5 w-5" /> },
    { num: 11, title: "Contact Aspirants", desc: "Courteous WhatsApp & Gmail outreach with audit tracking", to: "/admin/contacts", icon: <PhoneCall className="h-5 w-5" /> },
    { num: 12, title: "SME Conflict Governance", desc: "Review conflict-of-interest declarations & recusals", to: "/admin/conflicts", icon: <Scale className="h-5 w-5" /> },
    { num: 13, title: "Account Lifecycle & Archive", desc: "Impact previews, suspend, archive, restore & legal holds", to: "/admin/accounts", icon: <Archive className="h-5 w-5" /> },
    { num: 14, title: "Hermes AI Intelligence", desc: "Attention triage, Guide/SME matchmaking, reports, sanitized exports & Personal PC MCP", to: "/admin/hermes", icon: <Sparkles className="h-5 w-5" /> },
    { num: 15, title: "Analytics & Telemetry", desc: "Grafana-grade conversion funnels, district supply/demand, SLA aging & IT readiness", to: "/admin/analytics", icon: <Activity className="h-5 w-5" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-[#0B0F19] p-6 text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(ellipse 65% 80% at 10% 0%, rgba(99,102,241,0.28), transparent), radial-gradient(ellipse 50% 70% at 90% 100%, rgba(139,92,246,0.2), transparent)",
          }}
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Badge variant="brand" className="mb-2 bg-indigo-500/20 text-indigo-200 ring-indigo-400/30">
              Sole Platform Directorate · Institutional Control Centre
            </Badge>
            <h2 className="text-2xl font-black tracking-tight">Fulcrum-India Governance Overview</h2>
            <p className="mt-1 text-xs text-slate-300">
              Real-time database aggregates across all 15 institutional management, AI intelligence &amp; telemetry areas.
            </p>
          </div>
        </div>
      </div>

      {/* Actionable Operational Alerts Banner */}
      {!isLoading && attentionCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5 text-xs font-bold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{attentionCount} governance item{attentionCount === 1 ? "" : "s"} awaiting Directorate action</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(metrics?.pending_directives_count ?? 0) > 0 && (
              <Link to="/admin/governance" className="rounded-full bg-card px-3 py-1 text-xs font-bold text-foreground border border-border hover:border-primary">
                {metrics?.pending_directives_count} Directives →
              </Link>
            )}
            {(metrics?.open_complaints_count ?? 0) > 0 && (
              <Link to="/admin/complaints" className="rounded-full bg-card px-3 py-1 text-xs font-bold text-foreground border border-border hover:border-primary">
                {metrics?.open_complaints_count} Complaints →
              </Link>
            )}
            {(metrics?.pending_reviews_count ?? 0) > 0 && (
              <Link to="/admin/governance" className="rounded-full bg-card px-3 py-1 text-xs font-bold text-foreground border border-border hover:border-primary">
                {metrics?.pending_reviews_count} Scheme Reviews →
              </Link>
            )}
            {(metrics?.open_conflicts_count ?? 0) > 0 && (
              <Link to="/admin/conflicts" className="rounded-full bg-card px-3 py-1 text-xs font-bold text-foreground border border-border hover:border-primary">
                {metrics?.open_conflicts_count} SME Conflicts →
              </Link>
            )}
          </div>
        </div>
      )}

      {/* KPI Grid */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {kpis.map((k) => (
            <Link key={k.label} to={k.to}>
              <Card className="h-full hover:border-primary/40 hover:shadow-sm transition-all">
                <CardContent className="p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{k.label}</div>
                  <div className={`mt-1 text-2xl font-black ${k.tone}`}>{k.val}</div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {/* 15 Management Areas Launcher */}
      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          15 Institutional Management, AI &amp; Telemetry Areas
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {areas.map((a) => (
            <Link key={a.num} to={a.to}>
              <Card className="h-full hover:border-primary/40 hover:shadow-md transition-all">
                <CardContent className="flex items-start gap-3.5 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    {a.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-foreground">
                      {a.num}. {a.title}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{a.desc}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
