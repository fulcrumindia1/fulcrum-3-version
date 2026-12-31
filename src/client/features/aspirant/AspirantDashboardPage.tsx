// =============================================================================
// FULCRUM-INDIA 3.0 — Aspirant (Entrepreneur) Home Dashboard
// Warm, welcoming home experience: personalized greeting, venture identity,
// smart "Next Recommended Step", active Messenger replies, released schemes,
// assigned mentorship team, and Journey Spine highlights.
// =============================================================================

import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Handshake,
  Landmark,
  MapPin,
  MessageSquare,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  formatRelativeTime,
  getLatestPreview,
  isAwaitingMyResponse,
} from "@shared/domain/consultation-thread";
import type { EnrichedMentors, HelpRequestRow, JourneyEventRow, JourneyRow } from "@shared/types/database";
import { api } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Skeleton, UserAvatar } from "../../components/ui/primitives";

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

export function AspirantDashboardPage() {
  const { session } = useAuth();
  const user = session?.user;
  const userId = user?.id || "";

  const { data: photoData } = useQuery<{ signedUrl: string | null }>({
    queryKey: ["photo", "aspirant", userId],
    queryFn: () => api.get(`/profiles/${userId}/photo/aspirant`),
    enabled: Boolean(userId),
  });

  const { data: mentors, isLoading: mentorsLoading } = useQuery<EnrichedMentors>({
    queryKey: ["mentors", userId],
    queryFn: () => api.get<EnrichedMentors>(`/relationships/mentors/${userId}`),
    enabled: Boolean(userId),
  });

  const { data: releasedSchemes = [], isLoading: schemesLoading } = useQuery<Array<Record<string, unknown>>>({
    queryKey: ["schemes", "released", userId],
    queryFn: () => api.get<Array<Record<string, unknown>>>("/schemes/released/me"),
    enabled: Boolean(userId),
  });

  const { data: journeyData, isLoading: journeyLoading } = useQuery<{ journey: JourneyRow; events: JourneyEventRow[] }>({
    queryKey: ["journey", userId],
    queryFn: () => api.get(`/journeys/${userId}`),
    enabled: Boolean(userId),
  });

  const { data: consultations = [] } = useQuery<HelpRequestRow[]>({
    queryKey: ["consultations", "aspirant", userId],
    queryFn: () => api.get<HelpRequestRow[]>("/consultations?workspace=aspirant"),
    enabled: Boolean(userId),
  });

  const completionPct = user?.completion_pct ?? 0;
  const biz = user?.profile_data?.business;
  const activeConsults = useMemo(() => consultations.filter((c) => c.status !== "RESOLVED"), [consultations]);
  const awaitingReplyConsults = useMemo(
    () => activeConsults.filter((c) => isAwaitingMyResponse(c, "aspirant")),
    [activeConsults]
  );
  const recentEvents = (journeyData?.events || []).slice(0, 4);

  // Smart single-focus "Next Recommended Action"
  const nextAction = useMemo(() => {
    if (awaitingReplyConsults.length > 0) {
      const top = awaitingReplyConsults[0];
      return {
        tag: "Reply Waiting",
        title: `Your mentor replied on "${top.subject}"`,
        desc: "Continue the conversation in Messages so your mentorship guidance keeps moving smoothly.",
        cta: "Open Conversation",
        to: `/consultations?id=${top.id}`,
      };
    }
    if (completionPct < 60) {
      return {
        tag: "Unlock Guide Evaluation",
        title: `Complete your Enterprise Profile (${completionPct}% ready)`,
        desc: "Add your business sector, stage, and statutory details so your Dedicated Guide can evaluate and release tailored funding schemes for your venture.",
        cta: "Complete Profile",
        to: "/profile",
      };
    }
    if (releasedSchemes.length > 0) {
      return {
        tag: "Guide Curated Funding",
        title: `${releasedSchemes.length} funding ${releasedSchemes.length === 1 ? "scheme has" : "schemes have"} been released to you`,
        desc: "Review your Dedicated Guide's recommendation notes and track your application stage.",
        cta: "Review Schemes",
        to: "/schemes",
      };
    }
    if ((journeyData?.events?.length ?? 0) === 0) {
      return {
        tag: "Start Your Story",
        title: "Record your first Venture Journey milestone",
        desc: "Your Journey Spine keeps every registration, milestone, and mentor note connected in one chronological timeline.",
        cta: "Add Milestone",
        to: "/journey",
      };
    }
    return {
      tag: "Keep Momentum",
      title: "Connect with your Dedicated Guide or Domain SME",
      desc: "Ask questions about DPR preparation, compliance, or scheme readiness directly in Messages.",
      cta: "Open Messages",
      to: "/consultations",
    };
  }, [awaitingReplyConsults, completionPct, releasedSchemes.length, journeyData?.events?.length]);

  return (
    <div className="space-y-6">
      {/* ── Venture Identity Hero Card ── */}
      <Card className="overflow-hidden">
        <div className="relative bg-[#0B0F19] px-4 py-5 text-white sm:px-8 sm:py-6 overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              background:
                "radial-gradient(ellipse 65% 80% at 15% 0%, rgba(99,102,241,0.28), transparent), radial-gradient(ellipse 50% 70% at 90% 100%, rgba(139,92,246,0.2), transparent)",
            }}
          />
          <div className="relative z-10 flex flex-col gap-4 sm:gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
              <UserAvatar name={user?.full_name} src={photoData?.signedUrl} size="lg" className="shrink-0 sm:h-20 sm:w-20" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-indigo-300">
                  {getGreeting()}, {user?.full_name}
                </p>
                <h2 className="mt-0.5 line-clamp-2 break-words text-lg font-black leading-snug tracking-tight sm:text-2xl">
                  {biz?.business_name || `${user?.full_name}'s Enterprise`}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200 ring-1 ring-indigo-400/30">
                    {biz?.stage || "Ideation / R&D"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-300">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-indigo-300" /> {user?.district || "Tamil Nadu"}, {user?.state || "Tamil Nadu"}
                  </span>
                  {biz?.sector && (
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                      {biz.sector}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Profile Readiness Meter */}
            <div className="rounded-2xl bg-white/10 p-3.5 sm:p-4 backdrop-blur-sm sm:min-w-[240px] border border-white/10">
              <div className="flex items-center justify-between gap-3 text-xs font-semibold">
                <span className="text-slate-200">Profile Readiness</span>
                <span className="font-black text-emerald-300">{completionPct}%</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-400 via-violet-400 to-emerald-400 transition-all duration-500"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-300 leading-tight">
                  {completionPct >= 60 ? "Ready for Guide evaluation" : "Reach 60% for Guide review"}
                </span>
                <Link
                  to="/profile"
                  className="inline-flex min-h-[34px] shrink-0 items-center rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-indigo-100 hover:bg-white/25 hover:text-white transition-colors"
                >
                  Edit →
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Quick KPI Strip */}
        <div className="grid grid-cols-2 divide-x divide-y divide-border bg-card sm:grid-cols-4 sm:divide-y-0">
          <Link to="/journey" className="p-4 transition-colors hover:bg-muted/40">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Journey Milestones</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-foreground">{journeyData?.events?.length ?? 0}</span>
              <span className="text-xs font-semibold text-primary">Recorded</span>
            </div>
          </Link>
          <Link to="/schemes" className="p-4 transition-colors hover:bg-muted/40">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Released Schemes</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-foreground">{releasedSchemes.length}</span>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Guide Curated</span>
            </div>
          </Link>
          <Link to="/consultations" className="p-4 transition-colors hover:bg-muted/40">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Chats</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-foreground">{activeConsults.length}</span>
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                {awaitingReplyConsults.length > 0 ? `${awaitingReplyConsults.length} Your Turn` : "In Progress"}
              </span>
            </div>
          </Link>
          <Link to="/mentors" className="p-4 transition-colors hover:bg-muted/40">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Mentorship Team</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-foreground">
                {(mentors?.guides?.length ?? 0) + (mentors?.smes?.length ?? 0)}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">Assigned</span>
            </div>
          </Link>
        </div>
      </Card>

      {/* ── Single Clear Primary Action Banner ("What Should I Do Next?") ── */}
      <div className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-primary/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
            <Sparkles className="h-3.5 w-3.5" /> Recommended Next Step · {nextAction.tag}
          </div>
          <h3 className="mt-0.5 text-sm font-black text-foreground sm:text-base">{nextAction.title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{nextAction.desc}</p>
        </div>
        <Link to={nextAction.to} className="shrink-0">
          <Button size="md" className="w-full sm:w-auto shadow-sm shadow-primary/20">
            {nextAction.cta} <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </div>

      {/* ── Main Two-Column Feed & Contextual Right Rail ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Active Messages + Released Schemes + Journey Spine */}
        <div className="space-y-6 lg:col-span-2">
          {/* Active Messages / Consultations Preview (Direct into Messenger) */}
          {activeConsults.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-primary" /> Recent Messages
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">Jump straight into your Guide &amp; SME threads</p>
                </div>
                <Link to="/consultations">
                  <Button variant="subtle" size="sm">
                    Open Inbox <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </CardHeader>
              <CardContent className="space-y-2">
                {activeConsults.slice(0, 3).map((c) => {
                  const needsReply = isAwaitingMyResponse(c, "aspirant");
                  const { preview } = getLatestPreview(c);
                  const peerName = c.target_role === "sme" ? c.sme_name || "Domain SME" : c.guide_name || "Dedicated Guide";
                  return (
                    <Link
                      key={c.id}
                      to={`/consultations?id=${c.id}`}
                      className="flex items-center gap-3 rounded-xl border border-border bg-muted/20 p-3 hover:border-primary/40 hover:bg-primary/[0.03] transition-colors"
                    >
                      <UserAvatar name={peerName} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-foreground">{c.subject}</span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {formatRelativeTime(c.updated_at)}
                          </span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{preview}</p>
                      </div>
                      {needsReply ? (
                        <Badge variant="brand">Your Turn</Badge>
                      ) : (
                        <Badge variant="default">Open</Badge>
                      )}
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Formally Released Funding Opportunities */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-primary" /> Formally Released Schemes
                </CardTitle>
                <p className="text-xs text-muted-foreground">Curated and vetted by your Dedicated Guide</p>
              </div>
              <Link to="/schemes">
                <Button variant="subtle" size="sm">
                  View Released <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {schemesLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : releasedSchemes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/30 p-5 text-center">
                  <Sparkles className="mx-auto mb-2 h-5 w-5 text-primary" />
                  <p className="text-xs font-bold text-foreground">No schemes formally released yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Complete your enterprise profile and consult your Guide to unlock tailored funding scheme releases.
                  </p>
                </div>
              ) : (
                releasedSchemes.slice(0, 3).map((s) => (
                  <Link
                    key={String(s.id)}
                    to="/schemes"
                    className="block rounded-xl border border-border bg-muted/20 p-4 hover:border-primary/40 hover:bg-card transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-foreground">{String(s.name)}</h4>
                        <p className="text-xs text-muted-foreground">
                          {String(s.agency || "Institutional Agency")} · {String(s.amount || "Indicative Support")}
                        </p>
                      </div>
                      <Badge variant="success">{String(s.application_stage || "Recommended")}</Badge>
                    </div>
                    {Boolean(s.guide_recommendation) && (
                      <p className="mt-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-foreground">
                        <strong className="text-primary">Guide Note:</strong> {String(s.guide_recommendation)}
                      </p>
                    )}
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          {/* Recent Chronological Journey Spine */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-emerald-500" /> Venture Journey Spine
                </CardTitle>
                <p className="text-xs text-muted-foreground">Latest verified milestones and mentor contributions</p>
              </div>
              <Link to="/journey">
                <Button variant="outline" size="sm">
                  Full Timeline <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {journeyLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : recentEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  Start documenting your venture story — add your first milestone in the Journey Spine.
                </div>
              ) : (
                <div className="space-y-4 border-l-2 border-primary/20 pl-4">
                  {recentEvents.map((ev) => (
                    <div key={ev.id} className="relative">
                      <span className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full border-2 border-card bg-primary shadow-sm" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">{ev.title}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={ev.actor_role === "aspirant" ? "brand" : "success"}>
                            {ev.actor_role_label}
                          </Badge>
                          <span className="text-[11px] text-muted-foreground">
                            {String(ev.event_date || ev.created_at).slice(0, 10)}
                          </span>
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{ev.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Contextual Panel: Assigned Mentors & Venture Checklist */}
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Handshake className="h-4 w-4 text-primary" /> Assigned Mentors
              </CardTitle>
              <Link to="/mentors" className="text-xs font-semibold text-primary hover:underline">
                View All
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {mentorsLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : !mentors?.guides?.length && !mentors?.smes?.length ? (
                <p className="rounded-xl bg-muted/40 p-4 text-xs text-muted-foreground">
                  Fulcrum Directorate is matching your venture with a Dedicated Guide. You will be notified upon assignment.
                </p>
              ) : (
                <>
                  {mentors.guides.map((g, i) => (
                    <Link
                      key={g.id}
                      to={`/consultations?mentorId=${g.id}&role=guide`}
                      className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3 hover:border-emerald-500/40 hover:bg-emerald-500/5 transition-colors"
                    >
                      <UserAvatar name={g.full_name} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-foreground">{g.full_name}</span>
                          <Badge variant="success">{i === 0 ? "Guide" : "Co-Guide"}</Badge>
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {g.profile_data?.expertise || "Enterprise Guidance"}
                        </p>
                      </div>
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    </Link>
                  ))}
                  {mentors.smes.map((s) => (
                    <Link
                      key={s.id}
                      to={`/consultations?mentorId=${s.id}&role=sme`}
                      className="flex items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 hover:border-amber-500/50 hover:bg-amber-500/10 transition-colors"
                    >
                      <UserAvatar name={s.full_name} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-foreground">{s.full_name}</span>
                          <Badge variant="warning">SME</Badge>
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {s.profile_data?.expertise || s.profile_data?.industry || "Domain Specialist"}
                        </p>
                      </div>
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    </Link>
                  ))}
                </>
              )}
              <Link to="/consultations" className="block pt-1">
                <Button variant="primary" size="sm" className="w-full">
                  <MessageSquare className="h-3.5 w-3.5" /> Message Mentors
                </Button>
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-500" /> Venture Readiness Checklist
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {[
                {
                  done: completionPct >= 80,
                  label: "Complete Statutory & Demographic Profile",
                  to: "/profile",
                },
                {
                  done: (journeyData?.events?.length ?? 0) > 0,
                  label: "Log your first Venture Journey milestone",
                  to: "/journey",
                },
                {
                  done: releasedSchemes.length > 0,
                  label: "Review Guide-recommended funding schemes",
                  to: "/schemes",
                },
                {
                  done: consultations.length > 0,
                  label: "Start a consultation with your Guide or SME",
                  to: "/consultations",
                },
              ].map((step) => (
                <Link
                  key={step.label}
                  to={step.to}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5 hover:border-primary/40 hover:bg-muted/40 transition-colors"
                >
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <CheckCircle2 className={`h-4 w-4 shrink-0 ${step.done ? "text-emerald-500" : "text-muted-foreground/40"}`} />
                    {step.label}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
