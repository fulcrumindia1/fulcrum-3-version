// =============================================================================
// FULCRUM-INDIA 3.0 — Aspirant Mentors Directory & Confidential Guide Complaints
// =============================================================================

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Handshake, History, Lock, MessageSquare, ShieldAlert } from "lucide-react";
import { COMPLAINT_REASONS } from "@shared/constants/taxonomy";
import type { AssignmentHistoryRow, EnrichedMentors, GuideComplaintRow } from "@shared/types/database";
import { api, ApiClientError } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  FieldLabel,
  ModalDialog,
  Select,
  Textarea,
  UserAvatar,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

export function AspirantMentorsPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const userId = session?.user.id || "";

  const [complaintOpen, setComplaintOpen] = useState(false);
  const [selectedGuideId, setSelectedGuideId] = useState("");
  const [reason, setReason] = useState<string>("inactivity");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { data: mentors } = useQuery<EnrichedMentors>({
    queryKey: ["mentors", userId],
    queryFn: () => api.get(`/relationships/mentors/${userId}`),
    enabled: Boolean(userId),
  });

  const { data: history = [] } = useQuery<AssignmentHistoryRow[]>({
    queryKey: ["assignment-history", userId],
    queryFn: () => api.get(`/relationships/history?aspirantId=${userId}`),
    enabled: Boolean(userId),
  });

  const { data: myComplaints = [] } = useQuery<GuideComplaintRow[]>({
    queryKey: ["complaints", "mine"],
    queryFn: () => api.get("/complaints/mine"),
    enabled: Boolean(userId),
  });

  const handleFileComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/complaints", {
        guide_id: selectedGuideId || mentors?.guide?.id || null,
        reason,
        details,
      });
      setComplaintOpen(false);
      setDetails("");
      await queryClient.invalidateQueries({ queryKey: ["complaints", "mine"] });
      toast({
        type: "success",
        title: "Confidential report submitted",
        description: "Only Fulcrum Directorate Support can view your report. Your Guide is never notified.",
      });
    } catch (err) {
      toast({ type: "error", title: "Submission failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Assigned Guides & SMEs */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Dedicated Guides</CardTitle>
            <CardDescription>Institutional mentors coordinating your venture roadmap &amp; scheme releases</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!mentors?.guides?.length ? (
              <EmptyState
                icon={<Handshake className="h-5 w-5" />}
                title="Guide Assignment Pending"
                description="Administration assigns a certified Guide tailored to your district and sector."
              />
            ) : (
              mentors.guides.map((g, idx) => (
                <div key={g.id} className="rounded-xl border border-border bg-muted/30 p-4">
                  <div className="flex items-start gap-3">
                    <UserAvatar name={g.full_name} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-foreground">{g.full_name}</span>
                        <Badge variant="success">{idx === 0 ? "Primary Guide" : `Co-Guide ${idx + 1}`}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{g.profile_data?.expertise || "Enterprise Mentorship"}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{g.district || "Tamil Nadu"}</p>
                      {g.profile_data?.bio && <p className="mt-2 text-xs text-foreground/85">{g.profile_data.bio}</p>}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link to={`/consultations?mentorId=${g.id}&role=guide&compose=1`}>
                      <Button size="sm" variant="primary"><MessageSquare className="h-3.5 w-3.5" /> Consult Guide</Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { setSelectedGuideId(g.id); setComplaintOpen(true); }}
                    >
                      <Lock className="h-3.5 w-3.5 text-rose-500" /> Confidential Support Report
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Domain SME Advisory Panel</CardTitle>
            <CardDescription>Subject Matter Experts for technical, regulatory, finance, and IP guidance</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!mentors?.smes?.length ? (
              <EmptyState
                icon={<Handshake className="h-5 w-5" />}
                title="No Domain SME Assigned Yet"
                description="Ask your Guide to request a specialized SME whenever your venture faces a technical or compliance need."
              />
            ) : (
              mentors.smes.map((s) => (
                <div key={s.id} className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
                  <div className="flex items-start gap-3">
                    <UserAvatar name={s.full_name} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-foreground">{s.full_name}</span>
                        <Badge variant="warning">Domain SME</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {s.profile_data?.expertise || s.profile_data?.industry || "Domain Specialist"}
                      </p>
                      {s.profile_data?.bio && <p className="mt-2 text-xs text-foreground/85">{s.profile_data.bio}</p>}
                    </div>
                  </div>
                  <div className="mt-3">
                    <Link to={`/consultations?mentorId=${s.id}&role=sme&compose=1`}>
                      <Button size="sm" variant="secondary"><MessageSquare className="h-3.5 w-3.5" /> Consult SME</Button>
                    </Link>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Confidential Complaints Tracker */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600" /> Confidential Support &amp; Reassignment Requests
            </CardTitle>
            <CardDescription>Strictly private between you and Fulcrum Support — invisible to assigned mentors</CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => setComplaintOpen(true)}>
            <Lock className="h-3.5 w-3.5" /> File Confidential Report
          </Button>
        </CardHeader>
        <CardContent>
          {myComplaints.length === 0 ? (
            <p className="text-xs text-muted-foreground">You have not filed any confidential support reports.</p>
          ) : (
            <div className="space-y-3">
              {myComplaints.map((c) => (
                <div key={c.id} className="rounded-xl border border-border bg-muted/20 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground capitalize">{c.reason.replace(/_/g, " ")}</span>
                    <Badge variant={c.status === "RESOLVED" ? "success" : c.status === "PENDING" ? "warning" : "info"}>
                      {c.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{c.details}</p>
                  {c.resolution_notes && (
                    <p className="mt-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-xs text-emerald-800 dark:text-emerald-200">
                      <strong>Fulcrum Support Response:</strong> {c.resolution_notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assignment & Handover History */}
      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-600" /> Mentorship Assignment History
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-bold text-foreground">{h.mentor_name}</span>{" "}
                  <Badge variant="default">{h.mentor_role.toUpperCase()}</Badge>{" "}
                  <Badge variant={h.action === "ASSIGNED" ? "success" : h.action === "REPLACED" ? "warning" : "danger"}>
                    {h.action}
                  </Badge>
                  {h.notes && <span className="ml-2 text-muted-foreground">{h.notes}</span>}
                </div>
                <span className="text-muted-foreground">{String(h.created_at).slice(0, 10)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Confidential Complaint Modal */}
      <ModalDialog
        open={complaintOpen}
        onOpenChange={setComplaintOpen}
        title="Submit Confidential Support Report"
        description="This report is visible ONLY to Fulcrum Platform Administration. Your Guide will never see it."
      >
        <form onSubmit={handleFileComplaint} className="space-y-4">
          {mentors?.guides && mentors.guides.length > 0 && (
            <div>
              <FieldLabel>Concerning Guide (Optional)</FieldLabel>
              <Select value={selectedGuideId} onChange={(e) => setSelectedGuideId(e.target.value)}>
                {mentors.guides.map((g) => (
                  <option key={g.id} value={g.id}>{g.full_name}</option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <FieldLabel required>Reason Category</FieldLabel>
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              {COMPLAINT_REASONS.map((r) => (
                <option key={r} value={r}>{r.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}</option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel required>Confidential Details (min 10 characters)</FieldLabel>
            <Textarea
              required
              minLength={10}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Explain your concern or reassignment request clearly..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setComplaintOpen(false)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={submitting}>Submit Confidential Report</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
