// =============================================================================
// FULCRUM-INDIA 3.0 — Messenger-Grade Institutional Consultations & Team Space
// Architecture:
// - Desktop: 3-Panel Layout (Inbox | Chronological Chat Stream | Case Context)
// - Mobile: 2-Stage Navigation (Full-Screen Inbox <-> Full-Screen Chat + Back)
// - Institutional Integrity: Preserves Consultation IDs, SLA attribution,
//   priority/category metadata, status transitions, and fail-closed Private
//   Mentor Advisory Notes (strictly hidden from Entrepreneurs).
// =============================================================================

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  GitBranch,
  Handshake,
  Info,
  Landmark,
  Lock,
  MapPin,
  MessageSquare,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Users,
  X,
} from "lucide-react";
import { CONSULTATION_CATEGORIES, REQUEST_PRIORITIES } from "@shared/constants/taxonomy";
import {
  buildConsultationMessages,
  formatDateSeparator,
  formatRelativeTime,
  getLatestPreview,
  isAwaitingMyResponse,
  isUnrepliedMentorCheckIn,
} from "@shared/domain/consultation-thread";
import type { CaseDiscussionRow, EnrichedMentors, HelpRequestRow, UserRole } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge,
  Button,
  cn,
  EmptyState,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Skeleton,
  Textarea,
  UserAvatar,
} from "../../components/ui/primitives";
import { VoiceDictateButton } from "../../components/ui/VoiceDictateButton";
import { useToast } from "../../components/ui/toast";

interface ConsultationsViewProps {
  workspace: UserRole;
  scopedAspirantId?: string;
}

type InboxFilter = "ALL" | "ACTION" | "WAITING" | "RESOLVED";

export function ConsultationsView({ workspace, scopedAspirantId }: ConsultationsViewProps) {
  const { session } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const effectiveAspirantId = scopedAspirantId || (workspace === "aspirant" ? session?.user.id : undefined);
  const isEmbedded = Boolean(scopedAspirantId);

  const [mode, setMode] = useState<"consultations" | "discussions">("consultations");
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("ALL");
  // Aspirant mentor-contact filter: "ALL" | "guide:<id>" | "sme:<id>" | "role:guide" | "role:sme"
  const [mentorFilter, setMentorFilter] = useState<string>("ALL");
  const [search, setSearch] = useState(() => searchParams.get("q") || "");
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("id"));
  const [mobileShowChat, setMobileShowChat] = useState<boolean>(() => Boolean(searchParams.get("id")));
  const [showContextPanel, setShowContextPanel] = useState<boolean>(true);
  const [mobileContextOpen, setMobileContextOpen] = useState<boolean>(false);

  // Per-conversation drafts & send state (never loses user input on failure)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replyStatus, setReplyStatus] = useState<string>("WAITING_ON_ASPIRANT");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // New Consultation Modal (Full Streamlit Parity: Primary Guide, Co-Guides & Multiple SMEs)
  const [newOpen, setNewOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [category, setCategory] = useState("GENERAL");
  const [categoryDetail, setCategoryDetail] = useState("");
  const [selectedRecipientKey, setSelectedRecipientKey] = useState<string>("guide:default");
  const [creating, setCreating] = useState(false);

  // Resolve (End) / Reopen Consultation Modal
  const [resolveOpen, setResolveOpen] = useState(false);
  const [closingNote, setClosingNote] = useState("");
  const [lifecycleBusy, setLifecycleBusy] = useState(false);

  // Team Space / Case Discussion composer
  const [discTitle, setDiscTitle] = useState("");
  const [discMessage, setDiscMessage] = useState("");
  const [isPrivateNote, setIsPrivateNote] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const { data: mentors } = useQuery<EnrichedMentors>({
    queryKey: ["mentors", session?.user.id],
    queryFn: () => api.get(`/relationships/mentors/${session!.user.id}`),
    enabled: workspace === "aspirant" && Boolean(session?.user.id),
  });

  // Build exact Streamlit mentor recipient list (Primary Guide, Co-Guides, and all assigned Domain SMEs)
  const mentorContacts = useMemo(() => {
    if (workspace !== "aspirant") return [];
    const list: Array<{
      key: string;
      role: "guide" | "sme";
      mentorId: string | null;
      name: string;
      roleLabel: string;
      expertise: string;
      available: boolean;
    }> = [];

    const assignedGuides = mentors?.guides?.length ? mentors.guides : mentors?.guide ? [mentors.guide] : [];
    const assignedSmes = mentors?.smes?.length ? mentors.smes : mentors?.sme ? [mentors.sme] : [];

    if (assignedGuides.length > 0) {
      assignedGuides.forEach((g, idx) => {
        list.push({
          key: `guide:${g.id}`,
          role: "guide",
          mentorId: g.id,
          name: g.full_name || "Dedicated Guide",
          roleLabel: idx === 0 ? "Dedicated Guide" : `Co-Guide #${idx + 1}`,
          expertise: g.profile_data?.expertise || "Business Guidance & Planning",
          available: true,
        });
      });
    } else {
      list.push({
        key: "guide:none",
        role: "guide",
        mentorId: null,
        name: "Dedicated Guide (Pending Assignment)",
        roleLabel: "Dedicated Guide",
        expertise: "Pending assignment by Administration",
        available: false,
      });
    }

    if (assignedSmes.length > 0) {
      assignedSmes.forEach((s, idx) => {
        list.push({
          key: `sme:${s.id}`,
          role: "sme",
          mentorId: s.id,
          name: s.full_name || `Domain SME #${idx + 1}`,
          roleLabel: "Domain SME",
          expertise: s.profile_data?.expertise || s.profile_data?.industry || "Domain Specialist Advisory",
          available: true,
        });
      });
    } else {
      list.push({
        key: "sme:none",
        role: "sme",
        mentorId: null,
        name: "Domain SME (Not Yet Assigned)",
        roleLabel: "Domain SME",
        expertise: "Assigned when specialist help is needed",
        available: false,
      });
    }
    return list;
  }, [workspace, mentors]);

  const activeRecipient = useMemo(
    () =>
      mentorContacts.find((c) => c.key === selectedRecipientKey) ||
      mentorContacts.find((c) => c.available) ||
      mentorContacts[0] ||
      null,
    [mentorContacts, selectedRecipientKey]
  );

  // Sync URL query params (?q=..., ?mentorId=..., ?role=guide|sme, ?compose=1)
  useEffect(() => {
    const qParam = searchParams.get("q");
    if (qParam !== null) setSearch(qParam);

    if (workspace !== "aspirant" || mentorContacts.length === 0) return;
    const mentorIdParam = searchParams.get("mentorId");
    const roleParam = searchParams.get("role");
    const composeParam = searchParams.get("compose");

    let matchedKey: string | null = null;
    if (mentorIdParam) {
      const exact = mentorContacts.find((c) => c.mentorId === mentorIdParam);
      if (exact) matchedKey = exact.key;
    } else if (roleParam === "guide" || roleParam === "sme") {
      const byRole = mentorContacts.find((c) => c.role === roleParam && c.available);
      if (byRole) matchedKey = byRole.key;
    }

    if (matchedKey) {
      setMentorFilter(matchedKey);
      setSelectedRecipientKey(matchedKey);
    } else if (!mentorContacts.some((c) => c.key === selectedRecipientKey)) {
      const firstAvail = mentorContacts.find((c) => c.available) || mentorContacts[0];
      if (firstAvail) setSelectedRecipientKey(firstAvail.key);
    }

    if (composeParam === "1") {
      setNewOpen(true);
    }
  }, [searchParams, mentorContacts, workspace]);

  const { data: tickets = [], isLoading } = useQuery<HelpRequestRow[]>({
    queryKey: ["consultations", workspace, effectiveAspirantId || "ALL"],
    queryFn: () =>
      api.get<HelpRequestRow[]>(
        `/consultations?workspace=${workspace}${effectiveAspirantId ? `&aspirantId=${effectiveAspirantId}` : ""}`
      ),
    enabled: Boolean(session),
  });

  const activeAspirantForDiscussions =
    effectiveAspirantId || tickets.find((t) => t.id === selectedId)?.aspirant_id;

  const { data: discussions = [], isLoading: discussionsLoading } = useQuery<CaseDiscussionRow[]>({
    queryKey: ["discussions", activeAspirantForDiscussions, workspace],
    queryFn: () =>
      api.get<CaseDiscussionRow[]>(
        `/consultations/discussions/${activeAspirantForDiscussions}?workspace=${workspace}`
      ),
    enabled: Boolean(activeAspirantForDiscussions) && (mode === "discussions" || workspace !== "aspirant"),
  });

  // Action-needed count for inbox filter pill
  const actionNeededCount = useMemo(
    () => tickets.filter((t) => isAwaitingMyResponse(t, workspace)).length,
    [tickets, workspace]
  );

  // Filtered conversation list (including Aspirant Guide/SME contact switcher)
  const filteredTickets = useMemo(() => {
    let rows = tickets;
    if (workspace === "aspirant" && mentorFilter !== "ALL") {
      const [mRole, mId] = mentorFilter.split(":");
      if (mRole === "guide") {
        rows = rows.filter(
          (t) => t.target_role !== "sme" && (!mId || mId === "none" || !t.assigned_guide_id || t.assigned_guide_id === mId)
        );
      } else if (mRole === "sme") {
        rows = rows.filter(
          (t) => t.target_role === "sme" && (!mId || mId === "none" || !t.assigned_sme_id || t.assigned_sme_id === mId)
        );
      }
    }
    if (inboxFilter === "ACTION") {
      rows = rows.filter((t) => isAwaitingMyResponse(t, workspace));
    } else if (inboxFilter === "WAITING") {
      rows = rows.filter((t) => t.status !== "RESOLVED" && !isAwaitingMyResponse(t, workspace));
    } else if (inboxFilter === "RESOLVED") {
      rows = rows.filter((t) => t.status === "RESOLVED");
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((t) =>
        `${t.subject} ${t.message} ${t.aspirant_name || ""} ${t.aspirant_business_name || ""} ${t.guide_name || ""} ${t.sme_name || ""} ${t.category || ""} ${t.guide_response || ""} ${t.sme_response || ""} ${t.aspirant_response || ""}`
          .toLowerCase()
          .includes(q)
      );
    }
    return rows;
  }, [tickets, mentorFilter, inboxFilter, search, workspace]);

  // Keep a valid selected conversation on desktop
  useEffect(() => {
    const paramId = searchParams.get("id");
    if (paramId && tickets.some((t) => t.id === paramId)) {
      setSelectedId(paramId);
      setMobileShowChat(true);
      return;
    }
    if (!selectedId && filteredTickets.length > 0) {
      setSelectedId(filteredTickets[0].id);
    } else if (selectedId && tickets.length > 0 && !tickets.some((t) => t.id === selectedId)) {
      setSelectedId(filteredTickets[0]?.id || null);
    }
  }, [tickets, filteredTickets, selectedId, searchParams]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedId) || null,
    [tickets, selectedId]
  );

  const threadMessages = useMemo(
    () => (selectedTicket ? buildConsultationMessages(selectedTicket) : []),
    [selectedTicket]
  );

  // Scroll chat panel smoothly to latest message on thread select or new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [selectedTicket?.id, threadMessages.length]);

  const selectConversation = (ticketId: string) => {
    setSelectedId(ticketId);
    setMobileShowChat(true);
    setSendError(null);
    if (!isEmbedded) {
      setSearchParams({ id: ticketId }, { replace: true });
    }
  };

  const currentDraft = selectedTicket ? drafts[selectedTicket.id] || "" : "";

  const setCurrentDraft = (value: string) => {
    if (!selectedTicket) return;
    setDrafts((prev) => ({ ...prev, [selectedTicket.id]: value }));
    if (sendError) setSendError(null);
  };

  const handleSendMessage = async () => {
    if (!selectedTicket) return;
    const text = currentDraft.trim();
    if (!text || sending) return;

    setSending(true);
    setSendError(null);
    try {
      if (workspace === "aspirant") {
        await api.post(`/consultations/${selectedTicket.id}/aspirant-reply`, { response: text });
      } else {
        await api.post(`/consultations/${selectedTicket.id}/mentor-reply`, {
          mentor_role: workspace === "sme" ? "sme" : "guide",
          new_status: replyStatus,
          response: text,
        });
      }
      setDrafts((prev) => ({ ...prev, [selectedTicket.id]: "" }));
      await queryClient.invalidateQueries({ queryKey: ["consultations"] });
      toast({ type: "success", title: "Message sent" });
      requestAnimationFrame(() => composerRef.current?.focus());
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Network error — your draft was preserved.";
      setSendError(msg);
      toast({ type: "error", title: "Could not send message", description: msg });
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const handleResolveConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      await api.post(`/consultations/${selectedTicket.id}/status`, {
        action: "resolve",
        actor_role: workspace,
        closing_note: closingNote.trim() || undefined,
      });
      setResolveOpen(false);
      setClosingNote("");
      await queryClient.invalidateQueries({ queryKey: ["consultations"] });
      toast({
        type: "success",
        title: "Consultation ended & marked Resolved",
        description: "Archived cleanly under Resolved. You can reopen it anytime if needed.",
      });
    } catch (err) {
      toast({
        type: "error",
        title: "Could not resolve consultation",
        description: err instanceof ApiClientError ? err.message : "Error",
      });
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleReopenConsultation = async () => {
    if (!selectedTicket || lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      await api.post(`/consultations/${selectedTicket.id}/status`, {
        action: "reopen",
        actor_role: workspace,
      });
      await queryClient.invalidateQueries({ queryKey: ["consultations"] });
      toast({ type: "info", title: "Consultation reopened", description: "You can continue messaging on this thread." });
      requestAnimationFrame(() => composerRef.current?.focus());
    } catch (err) {
      toast({
        type: "error",
        title: "Could not reopen consultation",
        description: err instanceof ApiClientError ? err.message : "Error",
      });
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleCreateConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (workspace === "aspirant" && (!activeRecipient || !activeRecipient.available || !activeRecipient.mentorId)) {
      toast({
        type: "error",
        title: "Mentor Not Assigned Yet",
        description: "Select an assigned Guide or Domain SME before sending a consultation.",
      });
      return;
    }
    setCreating(true);
    try {
      let created: HelpRequestRow | null = null;
      if (workspace === "aspirant" && activeRecipient) {
        created = await api.post<HelpRequestRow>("/consultations", {
          subject,
          message,
          priority,
          category,
          category_detail: category === "OTHERS" ? categoryDetail.trim() || null : null,
          target_role: activeRecipient.role,
          assigned_guide_id: activeRecipient.role === "guide" ? activeRecipient.mentorId : null,
          assigned_sme_id: activeRecipient.role === "sme" ? activeRecipient.mentorId : null,
        });
      } else if (effectiveAspirantId && (workspace === "guide" || workspace === "sme")) {
        created = await api.post<HelpRequestRow>("/consultations/mentor-initiated", {
          aspirant_id: effectiveAspirantId,
          mentor_role: workspace,
          subject,
          message,
          priority,
          category,
          category_detail: category === "OTHERS" ? categoryDetail.trim() || null : null,
        });
      }
      setNewOpen(false);
      setSubject("");
      setMessage("");
      setCategoryDetail("");
      await queryClient.invalidateQueries({ queryKey: ["consultations"] });
      if (created?.id) {
        selectConversation(created.id);
      }
      toast({ type: "success", title: "Conversation started" });
    } catch (err) {
      toast({
        type: "error",
        title: "Could not start conversation",
        description: err instanceof ApiClientError ? err.message : "Error",
      });
    } finally {
      setCreating(false);
    }
  };

  const handlePostDiscussion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAspirantForDiscussions) return;
    setSending(true);
    try {
      await api.post("/consultations/discussions", {
        aspirant_id: activeAspirantForDiscussions,
        author_role: workspace,
        title: discTitle.trim() || "Case Update",
        message: discMessage,
        is_private_mentor_note: workspace !== "aspirant" && isPrivateNote,
      });
      setDiscTitle("");
      setDiscMessage("");
      setIsPrivateNote(false);
      await queryClient.invalidateQueries({ queryKey: ["discussions", activeAspirantForDiscussions] });
      toast({
        type: "success",
        title: isPrivateNote ? "Private mentor note saved" : "Message posted to team space",
      });
    } catch (err) {
      toast({ type: "error", title: "Could not post", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSending(false);
    }
  };

  const getCounterparty = (t: HelpRequestRow) => {
    if (workspace === "aspirant") {
      if (t.target_role === "sme") {
        return {
          name: t.sme_name || mentors?.sme?.full_name || "Domain SME",
          roleLabel: "Domain SME",
          subtitle: t.sme_expertise || "Specialist Advisory",
          badgeVariant: "warning" as const,
        };
      }
      return {
        name: t.guide_name || mentors?.guide?.full_name || "Dedicated Guide",
        roleLabel: "Dedicated Guide",
        subtitle: t.guide_expertise || "Enterprise Mentorship",
        badgeVariant: "success" as const,
      };
    }
    return {
      name: t.aspirant_name || "Entrepreneur",
      roleLabel: "Entrepreneur",
      subtitle: t.aspirant_business_name || t.aspirant_district || "Venture Case",
      badgeVariant: "brand" as const,
    };
  };

  const isOutgoingMessage = (role: string) => {
    if (workspace === "aspirant") return role === "aspirant";
    if (workspace === "guide") return role === "guide";
    if (workspace === "sme") return role === "sme";
    return role === "admin";
  };

  const statusPill = (ticket: HelpRequestRow) => {
    const status = ticket.status;
    if (status === "RESOLVED") return <Badge variant="success">Resolved</Badge>;
    if (status === "WAITING_ON_ASPIRANT" || isUnrepliedMentorCheckIn(ticket)) {
      return <Badge variant="info">Waiting on Founder</Badge>;
    }
    if (status === "WAITING_ON_GUIDE_SME" || status === "OPEN") return <Badge variant="warning">Awaiting Mentor</Badge>;
    if (status === "IN_PROGRESS") return <Badge variant="brand">In Progress</Badge>;
    return <Badge variant="default">{status.replace(/_/g, " ")}</Badge>;
  };

  const privateNotes = useMemo(
    () => discussions.filter((d) => d.is_private_mentor_note),
    [discussions]
  );

  return (
    <div
      className={cn(
        "flex flex-col rounded-2xl border border-border bg-card shadow-sm overflow-hidden",
        isEmbedded
          ? "h-[560px] sm:h-[640px]"
          : "h-[calc(100dvh-9.25rem-env(safe-area-inset-bottom,0px))] min-h-[420px] lg:h-[calc(100dvh-5.75rem)]"
      )}
    >
      {/* ── Top Mode Strip (Consultations Messenger vs Team Case Space) ── */}
      {activeAspirantForDiscussions && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2 sm:px-4">
          <div className="inline-flex rounded-xl bg-muted p-0.5">
            <button
              type="button"
              onClick={() => setMode("consultations")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer",
                mode === "consultations" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Consultations ({tickets.length})
            </button>
            <button
              type="button"
              onClick={() => setMode("discussions")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer",
                mode === "discussions" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Users className="h-3.5 w-3.5" />
              Case Space {workspace !== "aspirant" && privateNotes.length > 0 ? `(${discussions.length})` : ""}
            </button>
          </div>

          {(workspace === "aspirant" || (effectiveAspirantId && (workspace === "guide" || workspace === "sme"))) && (
            <Button size="sm" onClick={() => setNewOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {workspace === "aspirant" ? "New Consultation" : "Proactive Check-In"}
              </span>
              <span className="sm:hidden">New</span>
            </Button>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          MODE 1: THREE-PANEL MESSENGER CONSULTATION WORKSPACE
      ═══════════════════════════════════════════════════════════════════ */}
      {mode === "consultations" && (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* ── PANEL 1: CONVERSATION INBOX ── */}
          <section
            aria-label="Conversation inbox"
            className={cn(
              "flex flex-col min-h-0 border-r border-border bg-card w-full md:w-[300px] lg:w-[330px] shrink-0",
              mobileShowChat ? "hidden md:flex" : "flex"
            )}
          >
            {/* Inbox Search + Filter Chips */}
            <div className="shrink-0 space-y-2.5 border-b border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black tracking-tight text-foreground">Chats</h2>
                {!activeAspirantForDiscussions &&
                  (workspace === "aspirant" || (effectiveAspirantId && (workspace === "guide" || workspace === "sme"))) && (
                    <Button size="sm" onClick={() => setNewOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> New
                    </Button>
                  )}
              </div>

              {/* Aspirant Direct Guide & SME Contact Switcher */}
              {workspace === "aspirant" && mentorContacts.some((c) => c.available) && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Switch Mentor Contact
                  </div>
                  <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5">
                    <button
                      type="button"
                      onClick={() => setMentorFilter("ALL")}
                      className={cn(
                        "shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer",
                        mentorFilter === "ALL"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      All ({tickets.length})
                    </button>
                    {mentorContacts
                      .filter((c) => c.available)
                      .map((c) => {
                        const count = tickets.filter((t) =>
                          c.role === "sme"
                            ? t.target_role === "sme" && (!t.assigned_sme_id || t.assigned_sme_id === c.mentorId)
                            : t.target_role !== "sme" && (!t.assigned_guide_id || t.assigned_guide_id === c.mentorId)
                        ).length;
                        const active = mentorFilter === c.key;
                        return (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() => {
                              setMentorFilter(c.key);
                              setSelectedRecipientKey(c.key);
                            }}
                            title={`${c.roleLabel} — ${c.expertise}`}
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer",
                              active
                                ? c.role === "sme"
                                  ? "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                  : "border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                                : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                            )}
                          >
                            <span
                              className={cn(
                                "h-2 w-2 shrink-0 rounded-full",
                                c.role === "sme" ? "bg-amber-500" : "bg-emerald-500"
                              )}
                            />
                            <span className="truncate max-w-[115px]">{c.name}</span>
                            <span className="text-[10px] opacity-75">
                              {c.role === "sme" ? "SME" : "Guide"} ({count})
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  {/* Quick 1-click compose button for the currently selected mentor contact */}
                  {mentorFilter !== "ALL" && (() => {
                    const chosen = mentorContacts.find((c) => c.key === mentorFilter && c.available);
                    if (!chosen) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecipientKey(chosen.key);
                          setNewOpen(true);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer",
                          chosen.role === "sme"
                            ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15"
                            : "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/15"
                        )}
                      >
                        <span className="truncate">Message {chosen.name} ({chosen.roleLabel})</span>
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                      </button>
                    );
                  })()}
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search messages or topics..."
                  className="h-9 w-full rounded-full border border-border bg-muted/40 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    { id: "ALL", label: "All" },
                    { id: "ACTION", label: actionNeededCount > 0 ? `Reply (${actionNeededCount})` : "Needs Reply" },
                    { id: "WAITING", label: "Waiting" },
                    { id: "RESOLVED", label: "Resolved" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setInboxFilter(pill.id)}
                    className={cn(
                      "min-h-[34px] rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer",
                      inboxFilter === pill.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Independently Scrollable Inbox Thread List */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/50">
              {isLoading ? (
                <div className="space-y-2 p-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : filteredTickets.length === 0 ? (
                <div className="p-6 text-center">
                  <MessageSquare className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                  <p className="text-xs font-bold text-foreground">No conversations here</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {search
                      ? "Try another keyword or clear filters."
                      : workspace === "aspirant" && mentorFilter !== "ALL"
                        ? "No threads started with this mentor yet. Click below to message them directly."
                        : "Start a new consultation to chat with your mentorship team."}
                  </p>
                  {workspace === "aspirant" && mentorFilter !== "ALL" && (
                    <Button
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        setSelectedRecipientKey(mentorFilter);
                        setNewOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Start Chat With Selected Mentor
                    </Button>
                  )}
                </div>
              ) : (
                filteredTickets.map((t) => {
                  const isSelected = selectedTicket?.id === t.id;
                  const needsReply = isAwaitingMyResponse(t, workspace);
                  const peer = getCounterparty(t);
                  const { preview: rawPreview } = getLatestPreview(t);
                  const preview = String(rawPreview || "").replace(/^\[[^\]]+\]\s*/, "");

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => selectConversation(t.id)}
                      className={cn(
                        "flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer relative",
                        isSelected ? "bg-primary/10" : "hover:bg-muted/40"
                      )}
                    >
                      {isSelected && (
                        <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary" />
                      )}
                      <div className="relative shrink-0">
                        <UserAvatar name={peer.name} size="md" />
                        {needsReply && (
                          <span
                            title="Awaiting your reply"
                            className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-card bg-primary"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("truncate text-xs", needsReply ? "font-black text-foreground" : "font-bold text-foreground")}>
                            {peer.name}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                            {formatRelativeTime(t.updated_at)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground/90">{t.subject}</span>
                        </div>
                        <p className={cn("mt-0.5 truncate text-[11px]", needsReply ? "font-semibold text-foreground/80" : "text-muted-foreground")}>
                          {preview}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <Badge variant={peer.badgeVariant} className="px-2 py-0 text-[10px]">
                            {peer.roleLabel}
                          </Badge>
                          {t.status === "RESOLVED" ? (
                            <Badge variant="success" className="px-2 py-0 text-[10px]">Resolved</Badge>
                          ) : needsReply ? (
                            <Badge variant="brand" className="px-2 py-0 text-[10px]">Your Turn</Badge>
                          ) : null}
                          {(t.priority === "HIGH" || t.priority === "URGENT") && (
                            <Badge variant="danger" className="px-2 py-0 text-[10px]">{t.priority}</Badge>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* ── PANEL 2: MAIN CONVERSATION STREAM + COMPOSER ── */}
          <section
            aria-label="Active conversation"
            className={cn(
              "flex flex-1 flex-col min-w-0 min-h-0 bg-background/50",
              mobileShowChat ? "flex" : "hidden md:flex"
            )}
          >
            {!selectedTicket ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <MessageSquare className="h-7 w-7" />
                </div>
                <h3 className="text-base font-black text-foreground">Your Institutional Inbox</h3>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">
                  Select a conversation on the left to review threaded guidance and send replies, or start a new consultation with your Guide or Domain SME.
                </p>
                {(workspace === "aspirant" || (effectiveAspirantId && (workspace === "guide" || workspace === "sme"))) && (
                  <Button size="sm" className="mt-4" onClick={() => setNewOpen(true)}>
                    <Plus className="h-4 w-4" /> Start New Consultation
                  </Button>
                )}
              </div>
            ) : (
              <>
                {/* Sticky Conversation Header */}
                {(() => {
                  const peer = getCounterparty(selectedTicket);
                  return (
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-2.5 sm:px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileShowChat(false)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted md:hidden cursor-pointer"
                          aria-label="Back to conversations"
                        >
                          <ArrowLeft className="h-4 w-4" />
                        </button>
                        <UserAvatar name={peer.name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-black text-foreground">{peer.name}</span>
                            <Badge variant={peer.badgeVariant}>{peer.roleLabel}</Badge>
                            <span className="sm:hidden">{statusPill(selectedTicket)}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                            <span className="truncate font-semibold text-foreground/80">{selectedTicket.subject}</span>
                            <span>·</span>
                            <span className="font-mono text-[10px]">#{selectedTicket.id.slice(0, 6)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="hidden sm:flex items-center gap-1.5">
                          {statusPill(selectedTicket)}
                        </div>
                        {selectedTicket.status === "RESOLVED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            loading={lifecycleBusy}
                            onClick={() => void handleReopenConsultation()}
                            title="Reopen this consultation to continue messaging"
                            className="h-9 sm:h-8 px-2.5 text-xs"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Reopen</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setClosingNote("");
                              setResolveOpen(true);
                            }}
                            title="End and mark this consultation as Resolved"
                            className="h-9 sm:h-8 px-2.5 text-xs border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">End / Resolve</span>
                            <span className="sm:hidden">End</span>
                          </Button>
                        )}
                        {/* Mobile & Tablet Case Snapshot Drawer Trigger (< xl) */}
                        <button
                          type="button"
                          onClick={() => setMobileContextOpen(true)}
                          aria-label="Open case details and quick actions"
                          title="Case details & quick actions"
                          className="flex xl:hidden h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
                        >
                          <Info className="h-4 w-4" />
                        </button>
                        {/* Desktop Docked Context Panel Toggle (xl+) */}
                        <button
                          type="button"
                          onClick={() => setShowContextPanel((v) => !v)}
                          aria-label="Toggle case context panel"
                          title="Case details"
                          className={cn(
                            "hidden xl:flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer",
                            showContextPanel
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : "border-border bg-card text-muted-foreground hover:bg-muted"
                          )}
                        >
                          <PanelRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Independently Scrollable Message Feed */}
                <div
                  data-testid="messenger-message-list"
                  className="flex-1 min-h-0 overflow-y-auto px-3 py-4 sm:px-5 space-y-3"
                >
                  {/* Consultation Context System Pill */}
                  <div className="flex justify-center">
                    <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] text-muted-foreground shadow-2xs">
                      <Shield className="h-3 w-3 text-primary" />
                      <span>
                        Consultation <strong className="font-mono text-foreground">#{selectedTicket.id.slice(0, 8)}</strong>
                      </span>
                      {selectedTicket.request_type === "mentor_initiated" && (
                        <>
                          <span>·</span>
                          <span className="font-bold text-primary">
                            Proactive Check-In by {selectedTicket.requester_role === "sme" ? "Domain SME" : "Dedicated Guide"}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span>{(selectedTicket.category || "GENERAL").replace(/_/g, " ")}</span>
                      <span>·</span>
                      <span>Priority: {selectedTicket.priority}</span>
                    </div>
                  </div>

                  {threadMessages.map((msg, index) => {
                    const prevMsg = index > 0 ? threadMessages[index - 1] : null;
                    const dateLabel = formatDateSeparator(msg.timestamp);
                    const prevDateLabel = prevMsg ? formatDateSeparator(prevMsg.timestamp) : null;
                    const showDateSeparator = dateLabel !== prevDateLabel;

                    if (msg.isSystem) {
                      return (
                        <div key={msg.id} className="flex justify-center py-1">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> {msg.body}
                          </span>
                        </div>
                      );
                    }

                    const outgoing = isOutgoingMessage(msg.senderRole);
                    const timeStr = (() => {
                      const d = new Date(msg.timestamp);
                      if (Number.isNaN(d.getTime())) return "";
                      return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
                    })();

                    return (
                      <React.Fragment key={msg.id}>
                        {showDateSeparator && (
                          <div className="flex items-center justify-center py-2">
                            <span className="rounded-full bg-muted px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              {dateLabel}
                            </span>
                          </div>
                        )}

                        <div className={cn("flex items-end gap-2", outgoing ? "justify-end" : "justify-start")}>
                          {!outgoing && <UserAvatar name={msg.senderName} size="sm" className="mb-1" />}
                          <div className={cn("max-w-[82%] sm:max-w-[72%] space-y-1", outgoing ? "items-end text-right" : "items-start text-left")}>
                            {!outgoing && (
                              <div className="flex items-center gap-1.5 px-1">
                                <span className="text-[11px] font-bold text-foreground">{msg.senderName}</span>
                                <span className="text-[10px] font-semibold text-muted-foreground">· {msg.senderLabel}</span>
                              </div>
                            )}
                            <div
                              className={cn(
                                "inline-block rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words text-left shadow-2xs",
                                outgoing
                                  ? "rounded-br-sm bg-primary text-primary-foreground"
                                  : "rounded-bl-sm border border-border bg-card text-foreground"
                              )}
                            >
                              {msg.body}
                            </div>
                            <div className={cn("flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground", outgoing ? "justify-end" : "justify-start")}>
                              <span>{outgoing ? "You" : msg.senderLabel}</span>
                              {timeStr && (
                                <>
                                  <span>·</span>
                                  <span>{timeStr}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Fixed Bottom Composer */}
                <div className="shrink-0 border-t border-border bg-card p-3">
                  {selectedTicket.status === "RESOLVED" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        This consultation has been ended and archived as Resolved.
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          loading={lifecycleBusy}
                          onClick={() => void handleReopenConsultation()}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Reopen Thread
                        </Button>
                        {workspace === "aspirant" && (
                          <Button type="button" size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                            New Consultation
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {sendError && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                          <span className="flex items-center gap-1.5">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {sendError}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSendMessage()}
                            className="inline-flex items-center gap-1 font-bold underline cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" /> Retry
                          </button>
                        </div>
                      )}

                      {workspace !== "aspirant" && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-[11px] font-semibold text-muted-foreground">Status after reply:</span>
                          {(
                            [
                              { val: "WAITING_ON_ASPIRANT", label: "Waiting on Founder" },
                              { val: "IN_PROGRESS", label: "In Progress" },
                              { val: "RESOLVED", label: "Mark Resolved" },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.val}
                              type="button"
                              onClick={() => setReplyStatus(st.val)}
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors cursor-pointer",
                                replyStatus === st.val
                                  ? st.val === "RESOLVED"
                                    ? "bg-emerald-600 text-white"
                                    : "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex items-end gap-2">
                        <textarea
                          ref={composerRef}
                          rows={1}
                          value={currentDraft}
                          onChange={(e) => setCurrentDraft(e.target.value)}
                          onKeyDown={handleComposerKeyDown}
                          placeholder="Write a message..."
                          aria-label="Message composer"
                          className="max-h-32 min-h-[42px] flex-1 resize-none rounded-2xl border border-input bg-background px-3.5 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                        <VoiceDictateButton
                          onTranscript={(t) => setCurrentDraft(currentDraft ? `${currentDraft} ${t}` : t)}
                          className="h-[42px]"
                        />
                        <Button
                          type="button"
                          size="md"
                          loading={sending}
                          disabled={!currentDraft.trim() || sending}
                          onClick={() => void handleSendMessage()}
                          aria-label="Send message"
                          className="h-[42px] rounded-2xl px-4 shrink-0"
                        >
                          <Send className="h-4 w-4" />
                          <span className="hidden sm:inline">Send</span>
                        </Button>
                      </div>
                      <div className="hidden sm:flex items-center justify-between px-1 text-[10px] text-muted-foreground">
                        <span>Press Enter to send · Shift + Enter for a new line</span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* ── PANEL 3: CONTEXTUAL CASE SIDEBAR (Desktop xl+) ── */}
          {selectedTicket && showContextPanel && (
            <aside
              aria-label="Case context details"
              className="hidden xl:flex w-72 2xl:w-80 shrink-0 flex-col min-h-0 border-l border-border bg-card overflow-y-auto p-4 space-y-4"
            >
              {(() => {
                const peer = getCounterparty(selectedTicket);
                return (
                  <>
                    <div className="flex flex-col items-center text-center pb-4 border-b border-border">
                      <UserAvatar name={peer.name} size="lg" />
                      <h3 className="mt-2.5 text-sm font-black text-foreground">{peer.name}</h3>
                      <p className="text-xs text-muted-foreground">{peer.subtitle}</p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <Badge variant={peer.badgeVariant}>{peer.roleLabel}</Badge>
                        {statusPill(selectedTicket)}
                      </div>
                    </div>

                    {/* Venture / Case Snapshot */}
                    <div className="space-y-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Case Snapshot
                      </div>
                      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-xs">
                        {selectedTicket.aspirant_business_name && (
                          <div className="flex items-start gap-2">
                            <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                            <div>
                              <div className="font-bold text-foreground">{selectedTicket.aspirant_business_name}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {[selectedTicket.aspirant_stage, selectedTicket.aspirant_sector].filter(Boolean).join(" · ") || "Enterprise"}
                              </div>
                            </div>
                          </div>
                        )}
                        {selectedTicket.aspirant_district && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                            <span>{selectedTicket.aspirant_district}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>Opened {String(selectedTicket.created_at).slice(0, 10)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Info className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>
                            ID: <strong className="font-mono text-foreground">{selectedTicket.id.slice(0, 8)}</strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quick Contextual Links */}
                    <div className="space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Quick Actions
                      </div>
                      <div className="space-y-1.5">
                        {workspace === "aspirant" ? (
                          <>
                            <Link to="/journey" className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors">
                              <GitBranch className="h-3.5 w-3.5 text-primary" /> Open Venture Journey
                            </Link>
                            <Link to="/schemes" className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors">
                              <Landmark className="h-3.5 w-3.5 text-emerald-500" /> View Released Schemes
                            </Link>
                            <Link to="/mentors" className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors">
                              <Handshake className="h-3.5 w-3.5 text-amber-500" /> My Mentorship Team
                            </Link>
                          </>
                        ) : (
                          <>
                            <Link
                              to={workspace === "sme" ? `/sme/cases?id=${selectedTicket.aspirant_id}` : `/guide/aspirants?id=${selectedTicket.aspirant_id}`}
                              className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors"
                            >
                              <Building2 className="h-3.5 w-3.5 text-primary" /> Open Full Case Dossier
                            </Link>
                            {workspace === "guide" && (
                              <Link
                                to={`/guide/aspirants?id=${selectedTicket.aspirant_id}`}
                                className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors"
                              >
                                <Landmark className="h-3.5 w-3.5 text-emerald-500" /> Scheme Gatekeeper
                              </Link>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Institutional Confidentiality Guarantee */}
                    <div className="mt-auto rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] text-muted-foreground leading-relaxed">
                      <div className="mb-1 flex items-center gap-1.5 font-bold text-primary">
                        <Lock className="h-3.5 w-3.5" /> Institutional Privacy
                      </div>
                      Messages are strictly isolated to authorized case participants.
                      {workspace !== "aspirant" && (
                        <> Use <strong>Case Space</strong> for private mentor-only advisory notes.</>
                      )}
                    </div>
                  </>
                );
              })()}
            </aside>
          )}

          {/* ── PANEL 3 (MOBILE & TABLET SLIDE-OVER DRAWER < xl) ── */}
          {selectedTicket && mobileContextOpen && (
            <div role="dialog" aria-modal="true" aria-label="Case context details" className="fixed inset-0 z-50 xl:hidden">
              <div
                className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
                onClick={() => setMobileContextOpen(false)}
                aria-hidden="true"
              />
              <aside className="fixed inset-y-0 right-0 flex w-80 max-w-[88vw] flex-col border-l border-border bg-card p-4 shadow-2xl overflow-y-auto space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <span className="text-sm font-black text-foreground">Case Details</span>
                  <button
                    type="button"
                    onClick={() => setMobileContextOpen(false)}
                    aria-label="Close case details"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {(() => {
                  const peer = getCounterparty(selectedTicket);
                  return (
                    <>
                      <div className="flex flex-col items-center text-center pb-3 border-b border-border">
                        <UserAvatar name={peer.name} size="lg" />
                        <h3 className="mt-2 text-sm font-black text-foreground">{peer.name}</h3>
                        <p className="text-xs text-muted-foreground">{peer.subtitle}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                          <Badge variant={peer.badgeVariant}>{peer.roleLabel}</Badge>
                          {statusPill(selectedTicket)}
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-xs">
                        {selectedTicket.aspirant_business_name && (
                          <div className="flex items-start gap-2">
                            <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                            <div>
                              <div className="font-bold text-foreground">{selectedTicket.aspirant_business_name}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {[selectedTicket.aspirant_stage, selectedTicket.aspirant_sector].filter(Boolean).join(" · ") || "Enterprise"}
                              </div>
                            </div>
                          </div>
                        )}
                        {selectedTicket.aspirant_district && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                            <span>{selectedTicket.aspirant_district}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>Opened {String(selectedTicket.created_at).slice(0, 10)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Info className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>ID: <strong className="font-mono text-foreground">{selectedTicket.id.slice(0, 8)}</strong></span>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Quick Actions</div>
                        {workspace === "aspirant" ? (
                          <>
                            <Link to="/journey" onClick={() => setMobileContextOpen(false)} className="flex min-h-[40px] items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60">
                              <GitBranch className="h-3.5 w-3.5 text-primary" /> Open Venture Journey
                            </Link>
                            <Link to="/schemes" onClick={() => setMobileContextOpen(false)} className="flex min-h-[40px] items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60">
                              <Landmark className="h-3.5 w-3.5 text-emerald-500" /> View Released Schemes
                            </Link>
                            <Link to="/mentors" onClick={() => setMobileContextOpen(false)} className="flex min-h-[40px] items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60">
                              <Handshake className="h-3.5 w-3.5 text-amber-500" /> My Mentorship Team
                            </Link>
                          </>
                        ) : (
                          <Link
                            to={workspace === "sme" ? `/sme/cases?id=${selectedTicket.aspirant_id}` : `/guide/aspirants?id=${selectedTicket.aspirant_id}`}
                            onClick={() => setMobileContextOpen(false)}
                            className="flex min-h-[40px] items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/60"
                          >
                            <Building2 className="h-3.5 w-3.5 text-primary" /> Open Full Case Dossier
                          </Link>
                        )}
                      </div>
                    </>
                  );
                })()}
              </aside>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════
          MODE 2: CASE DISCUSSIONS & FAIL-CLOSED PRIVATE MENTOR NOTES
      ═══════════════════════════════════════════════════════════════════ */}
      {mode === "discussions" && activeAspirantForDiscussions && (
        <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-background/40">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
            {discussionsLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : discussions.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="No Case Space Messages Yet"
                description="Collaborate across the entrepreneur, Guide, and Domain SME panel in one auditable stream."
              />
            ) : (
              discussions.map((d) => (
                <div
                  key={d.id}
                  className={cn(
                    "rounded-2xl border p-4 shadow-2xs",
                    d.is_private_mentor_note
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-border bg-card"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserAvatar name={d.author_name} size="sm" />
                      <span className="text-xs font-bold text-foreground">{d.author_name}</span>
                      <Badge variant="brand">{d.author_role.toUpperCase()}</Badge>
                      {d.is_private_mentor_note && (
                        <Badge variant="warning">
                          <Lock className="h-3 w-3" /> Private Mentor Note
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">{new Date(d.created_at).toLocaleString()}</span>
                  </div>
                  <h4 className="mt-2 text-sm font-bold text-foreground">{d.title}</h4>
                  <p className="mt-1 whitespace-pre-line text-xs text-foreground/85 leading-relaxed">{d.message}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handlePostDiscussion} className="shrink-0 border-t border-border bg-card p-3 sm:p-4 space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input
                required
                value={discTitle}
                onChange={(e) => setDiscTitle(e.target.value)}
                placeholder="Topic (e.g. DPR Financial Projection Review)"
                className="sm:col-span-2"
              />
              {workspace !== "aspirant" && (
                <label className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-700 dark:text-amber-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPrivateNote}
                    onChange={(e) => setIsPrivateNote(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Private Note</span>
                </label>
              )}
            </div>
            <div className="flex items-end gap-2">
              <Textarea
                required
                rows={2}
                value={discMessage}
                onChange={(e) => setDiscMessage(e.target.value)}
                placeholder={
                  isPrivateNote
                    ? "Write a private advisory note (strictly hidden from Entrepreneur)..."
                    : "Share notes, review findings, or action items with the case team..."
                }
                className="min-h-[46px]"
              />
              <Button type="submit" size="md" loading={sending} className="h-[46px] shrink-0">
                <Send className="h-4 w-4" /> Post
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* ── New Consultation Modal (Full Streamlit Parity: Primary Guide, Co-Guides & SMEs) ── */}
      <ModalDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        title={workspace === "aspirant" ? "Consult a Guide or Domain SME" : "Send Proactive Guidance Check-In"}
        description="Creates an audited institutional conversation thread routed directly to your chosen mentor."
      >
        <form onSubmit={handleCreateConsultation} className="space-y-4">
          {workspace === "aspirant" && (
            <div className="space-y-2.5">
              <div>
                <FieldLabel required>Consult With (Mentor Recipient)</FieldLabel>
                <Select
                  value={activeRecipient?.key || ""}
                  onChange={(e) => setSelectedRecipientKey(e.target.value)}
                >
                  {mentorContacts.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.role === "sme" ? "SME" : "Guide"} — {c.name} ({c.expertise})
                    </option>
                  ))}
                </Select>
              </div>

              {activeRecipient && (
                <div
                  className={cn(
                    "rounded-xl border px-3.5 py-2.5 text-xs",
                    !activeRecipient.available
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      : activeRecipient.role === "sme"
                        ? "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                        : "border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                  )}
                >
                  {activeRecipient.available ? (
                    <>
                      <div className="font-bold">
                        Direct Delivery → {activeRecipient.roleLabel}: {activeRecipient.name}
                      </div>
                      <p className="mt-0.5 text-[11px] opacity-85">
                        Sent directly to this mentor&apos;s private queue. Routine mentorship threads stay strictly between you and your assigned mentor.
                      </p>
                    </>
                  ) : (
                    <div className="font-semibold">
                      No {activeRecipient.roleLabel} is currently assigned to your venture. Please select an assigned mentor or wait for Directorate assignment.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Topic Category</FieldLabel>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CONSULTATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel>Priority</FieldLabel>
              <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                {REQUEST_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {category === "OTHERS" && (
            <div>
              <FieldLabel required>Specify Custom Topic</FieldLabel>
              <Input
                required
                value={categoryDetail}
                onChange={(e) => setCategoryDetail(e.target.value)}
                placeholder="e.g. Export IEC license, Pollution Board NOC, Machinery quote"
              />
            </div>
          )}
          <div>
            <FieldLabel required>Subject</FieldLabel>
            <Input
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary (e.g. PMEGP DPR subsidy checklist)"
            />
          </div>
          <div>
            <FieldLabel required>Message</FieldLabel>
            <Textarea
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe your question, stage, or roadblock clearly..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={creating}
              disabled={workspace === "aspirant" && (!activeRecipient || !activeRecipient.available)}
            >
              <Send className="h-4 w-4" /> Start Conversation
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* ── End & Resolve Consultation Confirmation Modal ── */}
      <ModalDialog
        open={resolveOpen}
        onOpenChange={setResolveOpen}
        title="End & Mark Consultation Resolved?"
        description="Closes this conversation and moves it under Resolved. Both you and your mentor keep the full record and can reopen it later if needed."
      >
        <form onSubmit={handleResolveConsultation} className="space-y-4">
          {selectedTicket && (
            <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
              <div className="font-bold text-foreground">{selectedTicket.subject}</div>
              <div className="mt-0.5 text-muted-foreground">
                Consultation #{selectedTicket.id.slice(0, 8)} · {(selectedTicket.category || "GENERAL").replace(/_/g, " ")}
              </div>
            </div>
          )}
          <div>
            <FieldLabel>Closing Summary / Final Note (Optional)</FieldLabel>
            <Textarea
              rows={3}
              value={closingNote}
              onChange={(e) => setClosingNote(e.target.value)}
              placeholder="e.g. Got clarity on the Udyam registration steps — thank you!"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResolveOpen(false)}>
              Keep Open
            </Button>
            <Button type="submit" variant="primary" loading={lifecycleBusy}>
              <CheckCircle2 className="h-4 w-4" /> Confirm End &amp; Resolve
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export function ConsultationsPage() {
  const { activeWorkspace } = useAuth();
  return <ConsultationsView workspace={activeWorkspace} />;
}
