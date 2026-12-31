// =============================================================================
// FULCRUM-INDIA 3.0 — Chronological Venture Journey Spine
// Supports Aspirant milestones, Guide/SME contributions, Admin directives,
// Aspirant-only Roadmap inclusion toggle, Edit with revision history, Soft Delete,
// and Official Executive PDF/HTML Dossier generation.
// =============================================================================

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  History,
  Plus,
  Trash2,
} from "lucide-react";
import type { JourneyEventRevisionRow, JourneyEventRow, JourneyRow } from "@shared/types/database";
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
import { VoiceDictateButton } from "../../components/ui/VoiceDictateButton";
import { useToast } from "../../components/ui/toast";

interface JourneySpineViewProps {
  aspirantId: string;
  actorRole: "aspirant" | "guide" | "sme" | "admin";
  canDownloadDossier?: boolean;
}

export function JourneySpineView({ aspirantId, actorRole, canDownloadDossier = false }: JourneySpineViewProps) {
  const { session } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [roadmapOnly, setRoadmapOnly] = useState(false);

  // Composer modal
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventType, setEventType] = useState(
    actorRole === "aspirant"
      ? "manual_milestone"
      : actorRole === "guide"
        ? "guide_contribution"
        : actorRole === "sme"
          ? "sme_contribution"
          : "admin_directive"
  );
  const [link, setLink] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<JourneyEventRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editLink, setEditLink] = useState("");
  const [editReason, setEditReason] = useState("");

  // Revisions drawer & clean delete confirmation
  const [revEventId, setRevEventId] = useState<string | null>(null);
  const [deleteEventId, setDeleteEventId] = useState<string | null>(null);

  const { data, isLoading } = useQuery<{ journey: JourneyRow; events: JourneyEventRow[] }>({
    queryKey: ["journey", aspirantId],
    queryFn: () => api.get(`/journeys/${aspirantId}`),
    enabled: Boolean(aspirantId),
  });

  const { data: revisions = [] } = useQuery<JourneyEventRevisionRow[]>({
    queryKey: ["journey-revisions", revEventId],
    queryFn: () => api.get(`/journeys/events/${revEventId}/revisions`),
    enabled: Boolean(revEventId),
  });

  const filteredEvents = useMemo(() => {
    let list = data?.events || [];
    if (roleFilter !== "ALL") list = list.filter((e) => e.actor_role === roleFilter);
    if (roadmapOnly) list = list.filter((e) => e.included_in_roadmap !== false);
    return list;
  }, [data?.events, roleFilter, roadmapOnly]);

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/journeys/events", {
        aspirant_id: aspirantId,
        actor_role: actorRole,
        event_type: eventType,
        title,
        description,
        link: link || null,
      });
      setAddOpen(false);
      setTitle("");
      setDescription("");
      setLink("");
      await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
      toast({ type: "success", title: "Journey entry recorded" });
    } catch (err) {
      toast({ type: "error", title: "Failed to record entry", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleRoadmap = async (ev: JourneyEventRow) => {
    try {
      await api.patch(`/journeys/events/${ev.id}/roadmap`, { included: !ev.included_in_roadmap });
      await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
      toast({ type: "info", title: !ev.included_in_roadmap ? "Included in personal roadmap" : "Hidden from roadmap view" });
    } catch (err) {
      toast({ type: "error", title: "Toggle denied", description: err instanceof ApiClientError ? err.message : "Error" });
    }
  };

  const openEdit = (ev: JourneyEventRow) => {
    setEditing(ev);
    setEditTitle(ev.title || "");
    setEditDesc(ev.description || "");
    setEditLink(ev.link || "");
    setEditReason("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    try {
      await api.patch(`/journeys/events/${editing.id}`, {
        title: editTitle,
        description: editDesc,
        link: editLink || null,
        expected_updated_at: editing.updated_at,
        change_reason: editReason || "Updated details",
        active_role: actorRole,
      });
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
      toast({ type: "success", title: "Entry updated with revision log" });
    } catch (err) {
      toast({ type: "error", title: "Update failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteEventId) return;
    setSubmitting(true);
    try {
      await api.delete(`/journeys/events/${deleteEventId}`);
      setDeleteEventId(null);
      await queryClient.invalidateQueries({ queryKey: ["journey", aspirantId] });
      toast({ type: "info", title: "Journey entry removed" });
    } catch (err) {
      toast({ type: "error", title: "Delete failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadDossier = async () => {
    const res = await fetch(`/api/v1/journeys/${aspirantId}/dossier`, {
      credentials: "include",
    });
    if (!res.ok) {
      toast({ type: "error", title: "Dossier export failed" });
      return;
    }
    const contentType = res.headers.get("Content-Type") || "";
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (contentType.includes("application/pdf")) {
      const a = document.createElement("a");
      a.href = url;
      a.download = `FULCRUM_Dossier_${aspirantId.slice(0, 8)}.pdf`;
      a.click();
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast({ type: "success", title: "Executive Dossier generated" });
  };

  const canEditOrDelete = (ev: JourneyEventRow) => {
    if (actorRole === "admin") return true;
    return ev.actor_id === session?.user.id && ev.actor_role === actorRole;
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900">{data?.journey?.title || "Enterprise Journey Spine"}</h3>
              <Badge variant={data?.journey?.status === "completed" ? "success" : "brand"}>
                {data?.journey?.status || "active"}
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Chronological institutional story with immutable attribution and revision history
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canDownloadDossier && (
              <Button variant="outline" size="sm" onClick={() => void handleDownloadDossier()}>
                <Download className="h-3.5 w-3.5" /> Official Dossier
              </Button>
            )}
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />{" "}
              {actorRole === "aspirant"
                ? "Add Milestone"
                : actorRole === "admin"
                  ? "Record Admin Entry"
                  : "Add Mentor Contribution"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Swiggy-style Filter Pills (touch-friendly + zero awkward cut-off on phones) */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5 sm:flex-nowrap sm:overflow-x-auto sm:no-scrollbar">
          {[
            { id: "ALL", label: "All Events" },
            { id: "aspirant", label: "Founder Milestones" },
            { id: "guide", label: "Guide Notes" },
            { id: "sme", label: "SME Advisory" },
            { id: "admin", label: "Directorate" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                roleFilter === tab.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-card text-muted-foreground border border-border hover:bg-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <label className="inline-flex min-h-[36px] items-center gap-2 text-xs font-semibold text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={roadmapOnly}
            onChange={(e) => setRoadmapOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary"
          />
          Roadmap Included Only
        </label>
      </div>

      {/* Chronological Timeline Spine */}
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : filteredEvents.length === 0 ? (
        <EmptyState
          icon={<GitBranch className="h-6 w-6" />}
          title="No Journey Entries Yet"
          description="Milestones, scheme releases, mentor assignments, and advisory notes will build a verified timeline here."
          action={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Record First Milestone</Button>}
        />
      ) : (
        <div className="relative space-y-4 pl-6 before:absolute before:inset-y-2 before:left-2.5 before:w-0.5 before:bg-slate-200">
          {filteredEvents.map((ev) => {
            const dotColor =
              ev.actor_role === "aspirant"
                ? "bg-indigo-600"
                : ev.actor_role === "guide"
                  ? "bg-emerald-600"
                  : ev.actor_role === "sme"
                    ? "bg-amber-500"
                    : "bg-slate-900";

            return (
              <Card key={ev.id} className={ev.included_in_roadmap ? "" : "opacity-75 border-dashed"}>
                <span className={`absolute -left-0.5 mt-5 h-3.5 w-3.5 rounded-full border-2 border-white shadow-sm ${dotColor}`} style={{ left: "4px" }} />
                <CardContent className="p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            ev.actor_role === "aspirant"
                              ? "brand"
                              : ev.actor_role === "guide"
                                ? "success"
                                : ev.actor_role === "sme"
                                  ? "warning"
                                  : "default"
                          }
                        >
                          {ev.actor_role_label ||
                            (ev.actor_role === "guide"
                              ? "Dedicated Guide"
                              : ev.actor_role === "sme"
                                ? "Domain SME"
                                : ev.actor_role === "admin"
                                  ? "Directorate"
                                  : "Entrepreneur")}
                        </Badge>
                        {ev.actor_name && <span className="text-xs font-semibold text-muted-foreground">{ev.actor_name}</span>}
                        <span className="text-[11px] text-muted-foreground">
                          · {String(ev.event_date || ev.created_at).slice(0, 10)}
                        </span>
                        {!ev.included_in_roadmap && <Badge variant="default">Excluded from Roadmap</Badge>}
                      </div>
                      <h4 className="mt-1.5 text-sm font-bold leading-snug text-foreground">{ev.title}</h4>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {actorRole === "aspirant" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title={ev.included_in_roadmap ? "Exclude from personal roadmap" : "Include in personal roadmap"}
                          onClick={() => void handleToggleRoadmap(ev)}
                        >
                          {ev.included_in_roadmap ? <Eye className="h-3.5 w-3.5 text-emerald-600" /> : <EyeOff className="h-3.5 w-3.5 text-slate-400" />}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" title="Revision history" onClick={() => setRevEventId(ev.id)}>
                        <History className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                      {canEditOrDelete(ev) && (
                        <>
                          <Button size="sm" variant="ghost" title="Edit" onClick={() => openEdit(ev)}>
                            <Edit3 className="h-3.5 w-3.5 text-slate-500" />
                          </Button>
                          <Button size="sm" variant="ghost" title="Delete" onClick={() => setDeleteEventId(ev.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">{ev.description}</p>

                  {ev.link && (
                    <a
                      href={ev.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      Supporting Document / Link <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Event Dialog */}
      <ModalDialog open={addOpen} onOpenChange={setAddOpen} title="Add Venture Journey Entry">
        <form onSubmit={handleAddEvent} className="space-y-4">
          <div>
            <FieldLabel>Category</FieldLabel>
            <Select value={eventType} onChange={(e) => setEventType(e.target.value)}>
              <option value="manual_milestone">Venture Milestone</option>
              <option value="guide_contribution">Guide Mentorship Note</option>
              <option value="sme_contribution">SME Technical Advisory</option>
              <option value="registration_update">Statutory Registration / Compliance</option>
              <option value="revenue_traction">Customer Traction / Revenue</option>
              {actorRole === "admin" && <option value="admin_directive">Institutional Directive</option>}
            </Select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel required>Headline</FieldLabel>
              <VoiceDictateButton onTranscript={(t) => setTitle((p) => (p ? `${p} ${t}` : t))} />
            </div>
            <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Completed FSSAI registration & pilot batch" />
          </div>
          <div>
            <FieldLabel required>Detailed Notes</FieldLabel>
            <Textarea required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Document key outcomes, metrics, or action items..." />
          </div>
          <div>
            <FieldLabel>Reference URL (Optional)</FieldLabel>
            <Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" loading={submitting}><CheckCircle2 className="h-4 w-4" /> Save Entry</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Event Dialog */}
      <ModalDialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title="Edit Journey Entry">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <FieldLabel required>Headline</FieldLabel>
            <Input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </div>
          <div>
            <FieldLabel required>Description</FieldLabel>
            <Textarea required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          </div>
          <div>
            <FieldLabel>Reference URL</FieldLabel>
            <Input type="url" value={editLink} onChange={(e) => setEditLink(e.target.value)} />
          </div>
          <div>
            <FieldLabel>Audit Reason for Edit</FieldLabel>
            <Input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="Brief reason recorded in revision history" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" loading={submitting}>Save Revision</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Revision History Modal */}
      <ModalDialog open={Boolean(revEventId)} onOpenChange={(o) => !o && setRevEventId(null)} title="Immutable Revision Audit Trail">
        {revisions.length === 0 ? (
          <p className="text-xs text-muted-foreground">No edits have been recorded on this entry since creation.</p>
        ) : (
          <div className="space-y-3">
            {revisions.map((r) => (
              <div key={r.id} className="rounded-xl border border-border bg-muted/30 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <Badge variant="brand">Revision #{r.revision_number}</Badge>
                  <span className="text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                </div>
                <p className="mt-1 font-semibold text-foreground">Reason: {r.change_reason || "—"}</p>
                <p className="mt-1 text-muted-foreground">Previous Title: {String(r.previous_data?.title || "—")}</p>
              </div>
            ))}
          </div>
        )}
      </ModalDialog>

      <ConfirmActionModal
        open={Boolean(deleteEventId)}
        onOpenChange={(o) => !o && setDeleteEventId(null)}
        title="Remove Journey Entry?"
        description="Soft-deletes this entry from active timeline views while preserving historical audit records."
        confirmLabel="Remove Entry"
        confirmVariant="danger"
        loading={submitting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

export function JourneySpinePage() {
  const { session, activeWorkspace } = useAuth();
  if (!session?.user.id) return null;
  return (
    <JourneySpineView
      aspirantId={session.user.id}
      actorRole={activeWorkspace}
      canDownloadDossier={session.is_sole_admin}
    />
  );
}
