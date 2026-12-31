// =============================================================================
// FULCRUM-INDIA 3.0 — Bespoke 1-on-1 Case Workflow Hub
// Unified white-glove mentorship suite for Aspirant, Guide, Domain SME & Admin:
//   1. Per-Case Bespoke Action Plan (Tasks -> 1-click Graduate to Journey Spine)
//   2. Private Case Document Vault (PDF/DOCX/XLSX/IMG, 60s Signed URLs, Review Stamps)
//   3. 1-on-1 Mentorship Session Scheduler, Post-Call Wrap-Up & Quiet Session Pulse
//   4. Pinned Mentor-Only Case Brief & Guide->SME Referral Brief (HIDDEN from Aspirant!)
// =============================================================================

import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileText,
  FolderLock,
  GitBranch,
  HeartHandshake,
  Lock,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { api, ApiClientError, compressDocumentImageToWebP } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmActionModal,
  EmptyState,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Skeleton,
  Textarea,
} from "../../components/ui/primitives";
import { VoiceDictateButton } from "../../components/ui/VoiceDictateButton";
import { useToast } from "../../components/ui/toast";

interface CaseDocument {
  id: string;
  filename: string;
  category: string;
  mime_type: string;
  size_bytes: number;
  uploader_name: string;
  uploader_role: string;
  notes?: string;
  review_status: "UNDER_REVIEW" | "VERIFIED" | "NEEDS_REVISION";
  review_note?: string;
  reviewed_by_name?: string;
  created_at: string;
}

interface CaseAction {
  id: string;
  title: string;
  description?: string;
  creator_name: string;
  creator_role: string;
  owner_role: "aspirant" | "guide" | "sme";
  due_date?: string | null;
  priority: "HIGH" | "MEDIUM" | "LOW";
  status: "TODO" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED";
  graduated_to_journey?: boolean;
  created_at: string;
}

interface MentorshipSession {
  id: string;
  title: string;
  mentor_name: string;
  mentor_role: string;
  scheduled_for: string;
  duration_minutes: number;
  mode: "PHONE" | "GOOGLE_MEET" | "ZOOM" | "IN_PERSON";
  meeting_link?: string | null;
  agenda?: string;
  status: "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  wrap_up_discussed?: string;
  wrap_up_decisions?: string;
  wrap_up_next_steps?: string;
  aspirant_pulse?: "CLEAR_HELPFUL" | "NEED_CLARITY" | "FEELING_STUCK" | null;
  aspirant_pulse_note?: string | null;
}

interface CaseMentorBrief {
  core_goal: string;
  key_roadblock: string;
  preferred_contact_style: string;
  handover_notes: string;
  sme_referral_domain: string;
  sme_referral_question: string;
  sme_referral_status: "NONE" | "REQUESTED" | "ACTIVE" | "COMPLETED";
  sme_mandate_summary: string;
  updated_by_name?: string;
  updated_at?: string;
}

interface WorkflowHubPayload {
  aspirant_id: string;
  viewer_role: "aspirant" | "guide" | "sme" | "admin";
  can_view_mentor_brief: boolean;
  documents: CaseDocument[];
  actions: CaseAction[];
  sessions: MentorshipSession[];
  mentor_brief: CaseMentorBrief | null;
  vault_quota?: {
    used_count: number;
    max_count: number;
    used_bytes: number;
    max_bytes: number;
    max_file_bytes: number;
  };
}

const DOC_CATEGORIES = [
  "DPR / Project Report",
  "Statutory Registration (Udyam/GST/FSSAI)",
  "Machinery / Vendor Quotation",
  "Financials / Bank Statement",
  "Pitch Deck / Business Plan",
  "Other Supporting Document",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CaseWorkflowHub({
  aspirantId,
  mode = "aspirant",
}: {
  aspirantId: string;
  mode?: "aspirant" | "guide" | "sme" | "admin";
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const isMentorOrAdmin = mode === "guide" || mode === "sme" || mode === "admin";
  const [subTab, setSubTab] = useState<"actions" | "vault" | "sessions" | "brief">(
    mode === "sme" ? "brief" : "actions"
  );

  // Action Item state
  const [actionOpen, setActionOpen] = useState(false);
  const [actTitle, setActTitle] = useState("");
  const [actDesc, setActDesc] = useState("");
  const [actOwner, setActOwner] = useState<"aspirant" | "guide" | "sme">("aspirant");
  const [actDue, setActDue] = useState("");
  const [actPriority, setActPriority] = useState<"HIGH" | "MEDIUM" | "LOW">("MEDIUM");

  // Document Vault state
  const [uploadCategory, setUploadCategory] = useState(DOC_CATEGORIES[0]);
  const [uploadNotes, setUploadNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const [reviewDoc, setReviewDoc] = useState<CaseDocument | null>(null);
  const [reviewStatus, setReviewStatus] = useState<"VERIFIED" | "NEEDS_REVISION" | "UNDER_REVIEW">("VERIFIED");
  const [reviewNote, setReviewNote] = useState("");
  const [deleteDocTarget, setDeleteDocTarget] = useState<CaseDocument | null>(null);

  // Session Scheduler & Wrap-Up state
  const [schedOpen, setSchedOpen] = useState(false);
  const [sessTitle, setSessTitle] = useState("");
  const [sessWhen, setSessWhen] = useState("");
  const [sessDuration, setSessDuration] = useState("30");
  const [sessMode, setSessMode] = useState<"PHONE" | "GOOGLE_MEET" | "ZOOM" | "IN_PERSON">("GOOGLE_MEET");
  const [sessLink, setSessLink] = useState("");
  const [sessAgenda, setSessAgenda] = useState("");
  const [wrapTarget, setWrapTarget] = useState<MentorshipSession | null>(null);
  const [wrapDiscussed, setWrapDiscussed] = useState("");
  const [wrapDecisions, setWrapDecisions] = useState("");
  const [wrapNext, setWrapNext] = useState("");
  const [pulseNote, setPulseNote] = useState("");
  const [pulseTarget, setPulseTarget] = useState<MentorshipSession | null>(null);

  // Mentor Brief & SME Referral state
  const [briefForm, setBriefForm] = useState<CaseMentorBrief>({
    core_goal: "",
    key_roadblock: "",
    preferred_contact_style: "",
    handover_notes: "",
    sme_referral_domain: "",
    sme_referral_question: "",
    sme_referral_status: "NONE",
    sme_mandate_summary: "",
  });

  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery<WorkflowHubPayload>({
    queryKey: ["workflows", aspirantId],
    queryFn: () => api.get<WorkflowHubPayload>(`/workflows/${aspirantId}`),
    enabled: Boolean(aspirantId),
  });

  useEffect(() => {
    if (data?.mentor_brief) {
      setBriefForm(data.mentor_brief);
    }
  }, [data?.mentor_brief]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["workflows", aspirantId] });

  const handleCreateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/workflows/${aspirantId}/actions`, {
        title: actTitle,
        description: actDesc,
        owner_role: actOwner,
        due_date: actDue || null,
        priority: actPriority,
      });
      setActionOpen(false);
      setActTitle("");
      setActDesc("");
      setActDue("");
      await refresh();
      toast({ type: "success", title: "Action item added to bespoke plan" });
    } catch (err) {
      toast({ type: "error", title: "Failed to add task", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateAction = async (
    actionId: string,
    payload: { status?: CaseAction["status"]; graduate_to_journey?: boolean }
  ) => {
    try {
      await api.patch(`/workflows/${aspirantId}/actions/${actionId}`, payload);
      await refresh();
      if (payload.graduate_to_journey) {
        await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
        toast({ type: "success", title: "Verified & Graduated to Journey Spine!" });
      } else {
        toast({ type: "success", title: "Action status updated" });
      }
    } catch (err) {
      toast({ type: "error", title: "Update blocked", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setUploading(true);
    try {
      const optimized = await compressDocumentImageToWebP(rawFile);
      const file = optimized.file;
      const maxFileBytes = data?.vault_quota?.max_file_bytes ?? 5 * 1024 * 1024;
      const maxCount = data?.vault_quota?.max_count ?? 25;
      const maxVaultBytes = data?.vault_quota?.max_bytes ?? 25 * 1024 * 1024;
      const usedBytes = data?.vault_quota?.used_bytes ?? docs.reduce((s, d) => s + (d.size_bytes || 0), 0);

      if (docs.length >= maxCount) {
        throw new Error(`Vault limit reached (${maxCount} files max). Delete an older file before uploading.`);
      }
      if (file.size > maxFileBytes) {
        throw new Error(
          `File is ${formatBytes(file.size)}, which exceeds the ${Math.round(maxFileBytes / (1024 * 1024))} MB per-file limit.`
        );
      }
      if (usedBytes + file.size > maxVaultBytes) {
        throw new Error(
          `Uploading this file would exceed your ${Math.round(maxVaultBytes / (1024 * 1024))} MB venture storage quota. Remove an older draft first.`
        );
      }

      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", uploadCategory);
      fd.append("notes", uploadNotes);
      const res = await fetch(`/api/v1/workflows/${aspirantId}/documents`, {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) throw new Error(json.error?.message || "Upload failed");
      setUploadNotes("");
      await refresh();
      toast({
        type: "success",
        title: `Uploaded "${file.name}" to Private Case Vault`,
        description: optimized.compressed
          ? `Auto-shrunk image from ${formatBytes(optimized.originalBytes)} → ${formatBytes(file.size)} WebP (60s signed access).`
          : "Isolated from public access; authorized mentors access via 60s signed URLs.",
      });
    } catch (err) {
      toast({ type: "error", title: "Upload failed", description: err instanceof Error ? err.message : "Error" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDownloadDoc = async (doc: CaseDocument) => {
    try {
      const res = await api.get<{ signedUrl: string; filename: string }>(
        `/workflows/${aspirantId}/documents/${doc.id}/url`
      );
      window.open(res.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast({ type: "error", title: "Download denied", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const handleReviewDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewDoc) return;
    setBusy(true);
    try {
      await api.patch(`/workflows/${aspirantId}/documents/${reviewDoc.id}/review`, {
        review_status: reviewStatus,
        review_note: reviewNote,
      });
      setReviewDoc(null);
      setReviewNote("");
      await refresh();
      toast({ type: "success", title: `Document marked ${reviewStatus.replace(/_/g, " ")}` });
    } catch (err) {
      toast({ type: "error", title: "Review failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDoc = async () => {
    if (!deleteDocTarget) return;
    setBusy(true);
    try {
      await api.delete(`/workflows/${aspirantId}/documents/${deleteDocTarget.id}`);
      setDeleteDocTarget(null);
      await refresh();
      toast({ type: "info", title: "Document removed from Private Vault" });
    } catch (err) {
      toast({ type: "error", title: "Delete failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/workflows/${aspirantId}/sessions`, {
        title: sessTitle,
        scheduled_for: new Date(sessWhen).toISOString(),
        duration_minutes: Number(sessDuration) || 30,
        mode: sessMode,
        meeting_link: sessLink || null,
        agenda: sessAgenda,
      });
      setSchedOpen(false);
      setSessTitle("");
      setSessWhen("");
      setSessLink("");
      setSessAgenda("");
      await refresh();
      toast({ type: "success", title: "1-on-1 Session Scheduled & Entrepreneur Notified" });
    } catch (err) {
      toast({ type: "error", title: "Scheduling failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleSessionStatus = async (sessionId: string, status: "CONFIRMED" | "CANCELLED") => {
    try {
      await api.patch(`/workflows/${aspirantId}/sessions/${sessionId}/status`, { status });
      await refresh();
      toast({ type: "success", title: `Session marked ${status}` });
    } catch (err) {
      toast({ type: "error", title: "Action failed", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const handleSaveWrapUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wrapTarget) return;
    setBusy(true);
    try {
      await api.post(`/workflows/${aspirantId}/sessions/${wrapTarget.id}/wrap-up`, {
        discussed: wrapDiscussed,
        decisions: wrapDecisions,
        next_steps: wrapNext,
      });
      setWrapTarget(null);
      setWrapDiscussed("");
      setWrapDecisions("");
      setWrapNext("");
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
      toast({ type: "success", title: "Post-Call Wrap-Up Saved & Logged to Journey Spine!" });
    } catch (err) {
      toast({ type: "error", title: "Wrap-up failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitPulse = async (pulse: "CLEAR_HELPFUL" | "NEED_CLARITY" | "FEELING_STUCK") => {
    if (!pulseTarget) return;
    setBusy(true);
    try {
      await api.post(`/workflows/${aspirantId}/sessions/${pulseTarget.id}/pulse`, {
        pulse,
        note: pulseNote,
      });
      setPulseTarget(null);
      setPulseNote("");
      await refresh();
      toast({
        type: "success",
        title: "Session pulse recorded",
        description:
          pulse === "FEELING_STUCK"
            ? "Privately shared with Fulcrum Support so we can check in and help."
            : "Thank you for helping us keep your mentorship clear and effective.",
      });
    } catch (err) {
      toast({ type: "error", title: "Pulse failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBrief = async (e: React.FormEvent, overrideStatus?: CaseMentorBrief["sme_referral_status"]) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = overrideStatus ? { ...briefForm, sme_referral_status: overrideStatus } : briefForm;
      await api.put(`/workflows/${aspirantId}/mentor-brief`, payload);
      await refresh();
      toast({
        type: "success",
        title:
          overrideStatus === "REQUESTED"
            ? "SME Specialist Referral Submitted to Directorate"
            : overrideStatus === "COMPLETED"
              ? "SME Mandate Marked Completed & Logged to Journey"
              : "Mentor Case Brief Saved",
      });
    } catch (err) {
      toast({ type: "error", title: "Save failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <Skeleton className="h-64 w-full" />;

  const actions = data?.actions || [];
  const docs = data?.documents || [];
  const sessions = data?.sessions || [];
  const today = new Date().toISOString().slice(0, 10);
  const openActionsCount = actions.filter((a) => a.status !== "VERIFIED").length;
  const upcomingSessionsCount = sessions.filter((s) => s.status === "SCHEDULED" || s.status === "CONFIRMED").length;

  return (
    <div className="space-y-4">
      {/* ── Sub-Tab Navigation ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "actions" as const, label: "Bespoke Action Plan", count: openActionsCount, icon: <ClipboardList className="h-3.5 w-3.5" /> },
            { id: "vault" as const, label: "Private Case Vault", count: docs.length, icon: <FolderLock className="h-3.5 w-3.5" /> },
            { id: "sessions" as const, label: "1-on-1 Sessions", count: upcomingSessionsCount, icon: <Calendar className="h-3.5 w-3.5" /> },
            ...(isMentorOrAdmin
              ? [{ id: "brief" as const, label: "Mentor Brief & SME Referral", count: undefined, icon: <Lock className="h-3.5 w-3.5" /> }]
              : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer ${
                subTab === t.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {typeof t.count === "number" && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${subTab === t.id ? "bg-white/20 text-white" : "bg-muted text-foreground"}`}>
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {subTab === "actions" && (
            <Button size="sm" onClick={() => setActionOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Action Item
            </Button>
          )}
          {subTab === "sessions" && isMentorOrAdmin && (
            <Button size="sm" onClick={() => setSchedOpen(true)}>
              <Calendar className="h-3.5 w-3.5" /> Schedule 1-on-1 Call
            </Button>
          )}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 1. BESPOKE PER-CASE ACTION PLAN                                     */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "actions" && (
        <div className="space-y-3">
          {actions.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" />}
              title="No Bespoke Action Items Yet"
              description="Capture concrete next steps agreed between Entrepreneur, Guide, and SME — then graduate completed tasks directly onto the Journey Spine."
              action={<Button size="sm" onClick={() => setActionOpen(true)}><Plus className="h-3.5 w-3.5" /> Create First Action Item</Button>}
            />
          ) : (
            actions.map((item) => {
              const isOverdue = Boolean(item.due_date && item.due_date < today && item.status !== "VERIFIED");
              return (
                <Card key={item.id} className={item.status === "VERIFIED" ? "opacity-80" : ""}>
                  <CardContent className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={item.status === "VERIFIED" ? "success" : item.status === "SUBMITTED" ? "brand" : item.status === "IN_PROGRESS" ? "info" : "default"}>
                          {item.status.replace(/_/g, " ")}
                        </Badge>
                        <Badge variant={item.priority === "HIGH" ? "danger" : item.priority === "MEDIUM" ? "warning" : "default"}>
                          {item.priority}
                        </Badge>
                        <Badge variant="default">Owner: {item.owner_role.toUpperCase()}</Badge>
                        {item.due_date && (
                          <Badge variant={isOverdue ? "danger" : "info"}>
                            <Clock className="mr-1 h-3 w-3" /> {isOverdue ? `Overdue (${item.due_date})` : `Due ${item.due_date}`}
                          </Badge>
                        )}
                        {item.graduated_to_journey && (
                          <Badge variant="success"><GitBranch className="mr-1 h-3 w-3" /> On Journey Spine</Badge>
                        )}
                      </div>
                      <h4 className={`text-sm font-black text-foreground ${item.status === "VERIFIED" ? "line-through opacity-70" : ""}`}>
                        {item.title}
                      </h4>
                      {item.description && <p className="text-xs text-muted-foreground leading-relaxed">{item.description}</p>}
                      <p className="text-[11px] text-muted-foreground">
                        Added by {item.creator_name} ({item.creator_role.toUpperCase()})
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.status === "TODO" && (
                        <Button size="sm" variant="outline" onClick={() => void handleUpdateAction(item.id, { status: "IN_PROGRESS" })}>
                          Start
                        </Button>
                      )}
                      {(item.status === "TODO" || item.status === "IN_PROGRESS") && (
                        <Button size="sm" variant="secondary" onClick={() => void handleUpdateAction(item.id, { status: "SUBMITTED" })}>
                          Mark Submitted
                        </Button>
                      )}
                      {isMentorOrAdmin && item.status !== "VERIFIED" && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => void handleUpdateAction(item.id, { status: "VERIFIED", graduate_to_journey: true })}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verify &amp; Log to Journey
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 2. PRIVATE CASE DOCUMENT VAULT (RLS-ISOLATED, 60s SIGNED URLs)      */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "vault" && (
        <div className="space-y-4">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                  Isolated Private Vault — Visible ONLY to Entrepreneur, Assigned NDA Mentors &amp; Directorate (60s Signed Links)
                </div>
                {(() => {
                  const usedCount = data?.vault_quota?.used_count ?? docs.length;
                  const maxCount = data?.vault_quota?.max_count ?? 25;
                  const usedBytes = data?.vault_quota?.used_bytes ?? docs.reduce((s, d) => s + (d.size_bytes || 0), 0);
                  const maxBytes = data?.vault_quota?.max_bytes ?? 25 * 1024 * 1024;
                  const nearCap = usedCount >= maxCount - 3 || usedBytes >= maxBytes * 0.85;
                  return (
                    <Badge variant={nearCap ? "warning" : "info"}>
                      {usedCount}/{maxCount} files · {formatBytes(usedBytes)} / {Math.round(maxBytes / (1024 * 1024))} MB
                    </Badge>
                  );
                })()}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value)}>
                  {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
                <Input
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder="Version or brief note (e.g. DPR v2 with bank quotations)..."
                />
                <div className="flex items-center">
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => void handleUploadDoc(e)}
                  />
                  <Button
                    className="w-full"
                    loading={uploading}
                    disabled={docs.length >= (data?.vault_quota?.max_count ?? 25)}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" /> Upload Document (≤5 MB · Auto-WebP Scans)
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {docs.length === 0 ? (
            <EmptyState
              icon={<FolderLock className="h-6 w-6" />}
              title="Private Case Vault Is Empty"
              description="Upload your DPR, Udyam certificate, vendor quotations, or financial sheets securely here instead of sending confidential files over WhatsApp."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {docs.map((doc) => (
                <Card key={doc.id}>
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-black text-foreground truncate">{doc.filename}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {doc.category} · {formatBytes(doc.size_bytes)} · by {doc.uploader_name}
                          </div>
                        </div>
                      </div>
                      <Badge
                        variant={
                          doc.review_status === "VERIFIED"
                            ? "success"
                            : doc.review_status === "NEEDS_REVISION"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {doc.review_status.replace(/_/g, " ")}
                      </Badge>
                    </div>

                    {doc.notes && <p className="text-xs text-muted-foreground">{doc.notes}</p>}
                    {doc.review_note && (
                      <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground">
                        <strong>Mentor Review ({doc.reviewed_by_name}):</strong> {doc.review_note}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border">
                      <Button size="sm" variant="outline" onClick={() => void handleDownloadDoc(doc)}>
                        <Download className="h-3.5 w-3.5" /> Secure View
                      </Button>
                      <div className="flex items-center gap-1.5">
                        {isMentorOrAdmin && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReviewDoc(doc);
                              setReviewStatus("VERIFIED");
                              setReviewNote(doc.review_note || "");
                            }}
                          >
                            Review Stamp
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setDeleteDocTarget(doc)}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 3. 1-ON-1 MENTORSHIP SESSIONS, CALL WRAP-UP & QUIET PULSE           */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "sessions" && (
        <div className="space-y-3">
          {sessions.length === 0 ? (
            <EmptyState
              icon={<Calendar className="h-6 w-6" />}
              title="No 1-on-1 Sessions Logged Yet"
              description={
                isMentorOrAdmin
                  ? "Schedule your next Phone, Google Meet, or Zoom session here. Post-call wrap-ups auto-record onto the Journey Spine and keep SLA clocks accurate."
                  : "Your Guide or Domain SME can schedule upcoming 1-on-1 calls here so every call summary and decision stays permanently saved."
              }
              action={
                isMentorOrAdmin ? (
                  <Button size="sm" onClick={() => setSchedOpen(true)}>
                    <Calendar className="h-3.5 w-3.5" /> Schedule First 1-on-1 Session
                  </Button>
                ) : undefined
              }
            />
          ) : (
            sessions.map((s) => (
              <Card key={s.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={s.status === "COMPLETED" ? "success" : s.status === "CONFIRMED" ? "brand" : s.status === "CANCELLED" ? "danger" : "warning"}>
                          {s.status}
                        </Badge>
                        <Badge variant="default">
                          {s.mode === "PHONE" ? <Phone className="mr-1 h-3 w-3" /> : <Video className="mr-1 h-3 w-3" />}
                          {s.mode.replace(/_/g, " ")} · {s.duration_minutes}m
                        </Badge>
                        <span className="text-xs font-mono text-muted-foreground">
                          {new Date(s.scheduled_for).toLocaleString()}
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-foreground">{s.title}</h4>
                      <p className="text-xs text-muted-foreground">
                        Hosted by <strong className="text-foreground">{s.mentor_name}</strong> ({s.mentor_role.toUpperCase()})
                        {s.agenda ? ` · Agenda: ${s.agenda}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {s.meeting_link && s.status !== "COMPLETED" && s.status !== "CANCELLED" && (
                        <a href={s.meeting_link} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="outline">Join Call</Button>
                        </a>
                      )}
                      {mode === "aspirant" && s.status === "SCHEDULED" && (
                        <Button size="sm" onClick={() => void handleSessionStatus(s.id, "CONFIRMED")}>
                          Confirm Slot
                        </Button>
                      )}
                      {isMentorOrAdmin && (s.status === "SCHEDULED" || s.status === "CONFIRMED") && (
                        <Button size="sm" variant="success" onClick={() => setWrapTarget(s)}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Log Call Wrap-Up
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Completed Post-Call Wrap-Up Summary */}
                  {s.status === "COMPLETED" && (
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-xs space-y-1.5">
                      <div className="font-extrabold text-emerald-700 dark:text-emerald-400">
                        Verified Call Wrap-Up (Recorded on Journey Spine)
                      </div>
                      {s.wrap_up_discussed && <p className="text-foreground/90"><strong>Discussed:</strong> {s.wrap_up_discussed}</p>}
                      {s.wrap_up_decisions && <p className="text-foreground/90"><strong>Decisions:</strong> {s.wrap_up_decisions}</p>}
                      {s.wrap_up_next_steps && <p className="text-foreground/90"><strong>Next Steps:</strong> {s.wrap_up_next_steps}</p>}
                    </div>
                  )}

                  {/* Quiet 1-Tap Session Clarity Pulse for Aspirant */}
                  {mode === "aspirant" && s.status === "COMPLETED" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                      {s.aspirant_pulse ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                          <HeartHandshake className="h-3.5 w-3.5 text-emerald-500" />
                          Your Pulse: <strong className="text-foreground">{s.aspirant_pulse.replace(/_/g, " ")}</strong>
                        </span>
                      ) : (
                        <>
                          <span className="text-xs text-muted-foreground">How clear are your next steps after this call?</span>
                          <Button size="sm" variant="outline" onClick={() => setPulseTarget(s)}>
                            <HeartHandshake className="h-3.5 w-3.5 text-primary" /> Share Quiet Pulse
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* 4. MENTOR-ONLY CASE BRIEF & GUIDE -> SME REFERRAL BRIEF             */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === "brief" && isMentorOrAdmin && (
        <form onSubmit={(e) => void handleSaveBrief(e)} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  Pinned Case Executive Brief (Handover Context)
                </span>
                <Badge variant="danger">Hidden from Aspirant</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <FieldLabel>Founder&apos;s Core Venture Goal</FieldLabel>
                <Textarea
                  rows={2}
                  value={briefForm.core_goal}
                  onChange={(e) => setBriefForm((b) => ({ ...b, core_goal: e.target.value }))}
                  placeholder="e.g. Set up 200kg/day millet processing unit in Kanyakumari via PMFME/AABCS..."
                />
              </div>
              <div>
                <FieldLabel>Current Biggest Roadblock</FieldLabel>
                <Textarea
                  rows={2}
                  value={briefForm.key_roadblock}
                  onChange={(e) => setBriefForm((b) => ({ ...b, key_roadblock: e.target.value }))}
                  placeholder="e.g. Needs FSSAI state license clarity and bankable machinery quotation..."
                />
              </div>
              <div>
                <FieldLabel>Preferred Communication Style / Language / Call Window</FieldLabel>
                <Input
                  value={briefForm.preferred_contact_style}
                  onChange={(e) => setBriefForm((b) => ({ ...b, preferred_contact_style: e.target.value }))}
                  placeholder="e.g. Prefers Tamil voice calls after 6 PM IST"
                />
              </div>
              <div>
                <FieldLabel>Handover Notes for Co-Guide / Replacement Guide / SME</FieldLabel>
                <Textarea
                  rows={3}
                  value={briefForm.handover_notes}
                  onChange={(e) => setBriefForm((b) => ({ ...b, handover_notes: e.target.value }))}
                  placeholder="Key context so any incoming mentor gets up to speed in 30 seconds..."
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-muted-foreground">
                  {briefForm.updated_by_name ? `Last updated by ${briefForm.updated_by_name}` : "Not saved yet"}
                </span>
                <Button type="submit" size="sm" loading={busy}>Save Case Brief</Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-secondary" />
                  Guide → SME Warm Referral Brief &amp; Mandate
                </span>
                <Badge
                  variant={
                    briefForm.sme_referral_status === "COMPLETED"
                      ? "success"
                      : briefForm.sme_referral_status === "REQUESTED"
                        ? "warning"
                        : briefForm.sme_referral_status === "ACTIVE"
                          ? "brand"
                          : "default"
                  }
                >
                  {briefForm.sme_referral_status}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <FieldLabel>Specialist Domain Needed</FieldLabel>
                <Input
                  value={briefForm.sme_referral_domain}
                  onChange={(e) => setBriefForm((b) => ({ ...b, sme_referral_domain: e.target.value }))}
                  placeholder="e.g. Chartered Accountant (DPR/GST), Food Technologist (FSSAI), IP Lawyer..."
                />
              </div>
              <div>
                <FieldLabel>Exact Specialist Question / Scope for SME</FieldLabel>
                <Textarea
                  rows={3}
                  value={briefForm.sme_referral_question}
                  onChange={(e) => setBriefForm((b) => ({ ...b, sme_referral_question: e.target.value }))}
                  placeholder="Explain specifically what the SME needs to review so they don't land cold..."
                />
              </div>
              <div>
                <FieldLabel>SME Mandate Closing Summary</FieldLabel>
                <Textarea
                  rows={3}
                  value={briefForm.sme_mandate_summary}
                  onChange={(e) => setBriefForm((b) => ({ ...b, sme_mandate_summary: e.target.value }))}
                  placeholder="Once specialist advisory is complete, summarize key deliverable & outcome..."
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {(mode === "guide" || mode === "admin") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={busy}
                    onClick={(e) => void handleSaveBrief(e, "REQUESTED")}
                  >
                    <Send className="h-3.5 w-3.5" /> Request SME Referral
                  </Button>
                )}
                {(mode === "sme" || mode === "admin") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="success"
                    loading={busy}
                    onClick={(e) => void handleSaveBrief(e, "COMPLETED")}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Mark SME Mandate Completed
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </form>
      )}

      {/* ── Modals ── */}
      <ModalDialog open={actionOpen} onOpenChange={setActionOpen} title="Add Bespoke Action Item" description="Define a clear next step for this unique venture.">
        <form onSubmit={(e) => void handleCreateAction(e)} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel required>Action Title</FieldLabel>
              <VoiceDictateButton onTranscript={(t) => setActTitle((p) => (p ? `${p} ${t}` : t))} />
            </div>
            <Input required value={actTitle} onChange={(e) => setActTitle(e.target.value)} placeholder="e.g. Collect 2 machinery quotations from Coimbatore vendors" />
          </div>
          <div>
            <FieldLabel>Details / Acceptance Criteria</FieldLabel>
            <Textarea rows={2} value={actDesc} onChange={(e) => setActDesc(e.target.value)} placeholder="Optional guidance..." />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <FieldLabel>Owner</FieldLabel>
              <Select value={actOwner} onChange={(e) => setActOwner(e.target.value as "aspirant" | "guide" | "sme")}>
                <option value="aspirant">Entrepreneur</option>
                <option value="guide">Dedicated Guide</option>
                <option value="sme">Domain SME</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Priority</FieldLabel>
              <Select value={actPriority} onChange={(e) => setActPriority(e.target.value as "HIGH" | "MEDIUM" | "LOW")}>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Target Due Date</FieldLabel>
              <Input type="date" value={actDue} onChange={(e) => setActDue(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setActionOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Add Action Item</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(reviewDoc)} onOpenChange={(o) => !o && setReviewDoc(null)} title={`Review Document: ${reviewDoc?.filename || ""}`}>
        <form onSubmit={(e) => void handleReviewDoc(e)} className="space-y-3.5">
          <div>
            <FieldLabel>Verification Status</FieldLabel>
            <Select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value as "VERIFIED" | "NEEDS_REVISION" | "UNDER_REVIEW")}>
              <option value="VERIFIED">Verified ✓ (Ready for Submission)</option>
              <option value="NEEDS_REVISION">Needs Revision</option>
              <option value="UNDER_REVIEW">Under Review</option>
            </Select>
          </div>
          <div>
            <FieldLabel>Mentor Review Note</FieldLabel>
            <Textarea rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Feedback or revision specifics..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReviewDoc(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save Review Stamp</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={schedOpen} onOpenChange={setSchedOpen} title="Schedule 1-on-1 Mentorship Session" description="Entrepreneur is notified immediately and can confirm the slot.">
        <form onSubmit={(e) => void handleScheduleSession(e)} className="space-y-3.5">
          <div>
            <FieldLabel required>Session Topic</FieldLabel>
            <Input required value={sessTitle} onChange={(e) => setSessTitle(e.target.value)} placeholder="e.g. DPR Financial Walkthrough & Subsidy Selection" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <FieldLabel required>Date &amp; Time</FieldLabel>
              <Input required type="datetime-local" value={sessWhen} onChange={(e) => setSessWhen(e.target.value)} />
            </div>
            <div>
              <FieldLabel>Minutes</FieldLabel>
              <Input type="number" min={10} max={240} value={sessDuration} onChange={(e) => setSessDuration(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>Call Mode</FieldLabel>
              <Select value={sessMode} onChange={(e) => setSessMode(e.target.value as MentorshipSession["mode"])}>
                <option value="GOOGLE_MEET">Google Meet</option>
                <option value="PHONE">Phone Call</option>
                <option value="ZOOM">Zoom</option>
                <option value="IN_PERSON">In-Person Meeting</option>
              </Select>
            </div>
            <div>
              <FieldLabel>Meeting Link / Phone Note</FieldLabel>
              <Input value={sessLink} onChange={(e) => setSessLink(e.target.value)} placeholder="https://meet.google.com/..." />
            </div>
          </div>
          <div>
            <FieldLabel>Agenda</FieldLabel>
            <Textarea rows={2} value={sessAgenda} onChange={(e) => setSessAgenda(e.target.value)} placeholder="Topics to cover on this call..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSchedOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Schedule Session</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(wrapTarget)} onOpenChange={(o) => !o && setWrapTarget(null)} title={`Post-Call Wrap-Up: ${wrapTarget?.title || ""}`} description="Automatically records verified mentorship activity onto the chronological Journey Spine.">
        <form onSubmit={(e) => void handleSaveWrapUp(e)} className="space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel required>Key Points Discussed</FieldLabel>
              <VoiceDictateButton onTranscript={(t) => setWrapDiscussed((p) => (p ? `${p} ${t}` : t))} />
            </div>
            <Textarea required rows={2} value={wrapDiscussed} onChange={(e) => setWrapDiscussed(e.target.value)} placeholder="Summary of call discussion..." />
          </div>
          <div>
            <FieldLabel required>Decisions Made</FieldLabel>
            <Textarea required rows={2} value={wrapDecisions} onChange={(e) => setWrapDecisions(e.target.value)} placeholder="Agreed venture or funding decisions..." />
          </div>
          <div>
            <FieldLabel required>Agreed Next Steps</FieldLabel>
            <Textarea required rows={2} value={wrapNext} onChange={(e) => setWrapNext(e.target.value)} placeholder="Who is doing what next..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWrapTarget(null)}>Cancel</Button>
            <Button type="submit" variant="success" loading={busy}>Complete &amp; Log to Journey</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(pulseTarget)} onOpenChange={(o) => !o && setPulseTarget(null)} title="Quiet Session Clarity Pulse" description="Helps FULCRUM support you early. Selecting 'Feeling Stuck' privately alerts Fulcrum Support (never shown awkwardly to your mentor).">
        <div className="space-y-3.5">
          <div>
            <FieldLabel>Optional Private Note</FieldLabel>
            <Textarea rows={2} value={pulseNote} onChange={(e) => setPulseNote(e.target.value)} placeholder="Anything you need extra clarity or support on?" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button variant="success" loading={busy} onClick={() => void handleSubmitPulse("CLEAR_HELPFUL")}>
              Clear &amp; Helpful
            </Button>
            <Button variant="secondary" loading={busy} onClick={() => void handleSubmitPulse("NEED_CLARITY")}>
              Need More Clarity
            </Button>
            <Button variant="outline" loading={busy} onClick={() => void handleSubmitPulse("FEELING_STUCK")}>
              Feeling Stuck
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ConfirmActionModal
        open={Boolean(deleteDocTarget)}
        onOpenChange={(o) => !o && setDeleteDocTarget(null)}
        title={`Remove "${deleteDocTarget?.filename || ""}"?`}
        description="Permanently removes this file from the Private Case Vault storage bucket."
        confirmLabel="Remove Document"
        confirmVariant="danger"
        loading={busy}
        onConfirm={() => void handleDeleteDoc()}
      />
    </div>
  );
}

export function AspirantCaseHubPage() {
  const { session } = useAuth();
  if (!session?.user.id) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl bg-[#0B0F19] p-6 text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(ellipse 65% 80% at 10% 0%, rgba(99,102,241,0.32), transparent), radial-gradient(ellipse 50% 80% at 90% 100%, rgba(16,185,129,0.2), transparent)",
          }}
        />
        <div className="relative z-10">
          <Badge variant="brand" className="mb-2 bg-indigo-500/20 text-indigo-200 ring-indigo-400/30">
            1-on-1 Bespoke Mentorship Hub
          </Badge>
          <h2 className="text-2xl font-black tracking-tight">My Case Hub · Action Plan, Private Vault &amp; Sessions</h2>
          <p className="mt-1 text-xs text-slate-300">
            Track custom next steps from your Guide &amp; SMEs, exchange confidential DPR/statutory documents safely, and manage 1-on-1 call wrap-ups in one place.
          </p>
        </div>
      </div>
      <CaseWorkflowHub aspirantId={session.user.id} mode="aspirant" />
    </div>
  );
}
