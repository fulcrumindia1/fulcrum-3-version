// =============================================================================
// FULCRUM-INDIA 3.0 — Admin Areas 1–5
// 1. Aspirants & Journeys  2. Guides Management  3. SMEs Management
// 4. Mentor Assignments    5. Mentor Inquiries, Directives & Scheme Reviews
// =============================================================================

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  Handshake,
  History,
  Plus,
  Search,
  Send,
  UserMinus,
  UserPlus,
  XCircle,
} from "lucide-react";
import { MASTER_DISTRICTS_TN } from "@shared/constants/taxonomy";
import type {
  AssignmentHistoryRow,
  EnrichedMentors,
  HelpRequestRow,
  ProfileRow,
  SchemeSupportReviewRow,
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
  EmptyState,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Skeleton,
  Textarea,
  UserAvatar,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";
import { JourneySpineView } from "../journey/JourneySpinePage";
import { CaseWorkflowHub } from "../workflows/CaseWorkflowHub";

// ── AREA 1: ASPIRANTS & JOURNEYS ──
export function AdminAspirantsPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("q") || "");
  const [district, setDistrict] = useState("ALL");
  const [caseTab, setCaseTab] = useState<"journey" | "workflow">("journey");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string>("");
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  const { data: res, isLoading } = useQuery({
    queryKey: ["admin", "profiles", "aspirant", search, district, page],
    queryFn: () =>
      api.getWithMeta<ProfileRow[]>(
        `/profiles?role=aspirant&search=${encodeURIComponent(search)}&district=${encodeURIComponent(district)}&page=${page}&pageSize=25`
      ),
  });

  const aspirants = res?.data || [];
  const total = res?.meta?.total ?? aspirants.length;
  const selected = aspirants.find((a) => a.id === selectedId) || aspirants[0] || null;

  const handleDownloadDossier = async (aspId: string) => {
    const resp = await fetch(`/api/v1/journeys/${aspId}/dossier`, {
      credentials: "include",
    });
    if (!resp.ok) {
      toast({ type: "error", title: "Failed to generate dossier" });
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 md:grid-cols-3">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search entrepreneurs by name, email, phone, or venture..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <Select value={district} onChange={(e) => { setDistrict(e.target.value); setPage(1); }}>
            <option value="ALL">All Districts</option>
            {MASTER_DISTRICTS_TN.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        </CardContent>
      </Card>

      {isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Left Directory List (Mobile/Tablet master view; always docked on lg+) */}
          <Card className={`lg:col-span-1 ${mobileShowDetail ? "hidden lg:block" : "block"}`}>
            <CardHeader>
              <CardTitle>Entrepreneurs ({total})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[640px] overflow-y-auto">
              {aspirants.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(a.id);
                    setMobileShowDetail(true);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    selected?.id === a.id
                      ? "border-primary bg-primary/10"
                      : "border-border hover:bg-muted/50"
                  }`}
                >
                  <UserAvatar name={a.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-foreground">{a.full_name}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {a.profile_data?.business?.business_name || a.email}
                    </div>
                  </div>
                  <Badge variant={a.completion_pct && a.completion_pct >= 60 ? "success" : "warning"}>
                    {a.completion_pct ?? 0}%
                  </Badge>
                </button>
              ))}
              {total > 25 && (
                <div className="flex items-center justify-between pt-2">
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                  <span className="text-xs text-muted-foreground">Page {page}</span>
                  <Button size="sm" variant="outline" disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right Detailed Record + Journey Spine (Slides cleanly into view on mobile/tablet!) */}
          <div className={`space-y-5 lg:col-span-2 ${mobileShowDetail ? "block" : "hidden lg:block"}`}>
            <div className="lg:hidden">
              <Button size="sm" variant="outline" onClick={() => setMobileShowDetail(false)} className="min-h-[38px]">
                <ArrowLeft className="h-4 w-4" /> Back to Entrepreneurs ({total})
              </Button>
            </div>
            {selected ? (
              <>
                <Card>
                  <CardContent className="space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={selected.full_name} size="lg" />
                        <div>
                          <h3 className="text-base font-black text-foreground">{selected.full_name}</h3>
                          <p className="text-xs text-muted-foreground">
                            {selected.email} · {selected.phone || "No phone"} · {selected.district || "Tamil Nadu"}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <Badge variant="brand">{selected.profile_data?.business?.sector || "Sector pending"}</Badge>
                            <Badge variant="default">{selected.profile_data?.business?.stage || "Stage pending"}</Badge>
                            <Badge variant={(selected.completion_pct ?? 0) >= 60 ? "success" : "warning"}>
                              Profile {selected.completion_pct ?? 0}%
                            </Badge>
                            {selected.profile_data?.demographics?.is_dpiit_recognized && <Badge variant="success">DPIIT</Badge>}
                            {selected.profile_data?.demographics?.is_startuptn_registered && <Badge variant="success">StartupTN</Badge>}
                            {selected.profile_data?.demographics?.is_udyam_registered && <Badge variant="info">Udyam</Badge>}
                            {selected.profile_data?.demographics?.is_gst_registered && <Badge variant="default">GST</Badge>}
                            {selected.profile_data?.demographics?.is_fssai_registered && <Badge variant="default">FSSAI</Badge>}
                          </div>
                        </div>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => void handleDownloadDossier(selected.id)}>
                        <Download className="h-3.5 w-3.5" /> Official Dossier
                      </Button>
                    </div>
                    {(selected.profile_data?.business?.business_name || selected.profile_data?.business?.description || selected.profile_data?.assistance_need?.assistance_goal) && (
                      <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1">
                        {selected.profile_data?.business?.business_name && (
                          <div className="font-bold text-foreground">
                            Venture: {selected.profile_data.business.business_name}
                            {selected.profile_data.business.revenue ? ` · Revenue: ${selected.profile_data.business.revenue}` : ""}
                          </div>
                        )}
                        {selected.profile_data?.business?.description && (
                          <p className="text-muted-foreground leading-relaxed">{selected.profile_data.business.description}</p>
                        )}
                        {selected.profile_data?.assistance_need?.assistance_goal && selected.profile_data.assistance_need.assistance_goal !== "ALL" && (
                          <div className="text-primary font-semibold">
                            Assistance Goal: {selected.profile_data.assistance_need.assistance_goal}
                            {selected.profile_data.assistance_need.quantum_range && selected.profile_data.assistance_need.quantum_range !== "ANY_AMOUNT"
                              ? ` (${selected.profile_data.assistance_need.quantum_range})`
                              : ""}
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCaseTab("journey")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
                      caseTab === "journey" ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Journey Spine
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaseTab("workflow")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
                      caseTab === "workflow" ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Case Hub (Tasks · Vault · Calls · Brief)
                  </button>
                </div>

                {caseTab === "journey" ? (
                  <JourneySpineView aspirantId={selected.id} actorRole="admin" canDownloadDossier={false} />
                ) : (
                  <CaseWorkflowHub aspirantId={selected.id} mode="admin" />
                )}
              </>
            ) : (
              <EmptyState icon={<Search className="h-6 w-6" />} title="No Entrepreneurs Found" description="Adjust your search or district filter." />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── AREAS 2 & 3: GUIDES MANAGEMENT & SMES MANAGEMENT ──
export function AdminMentorsPage({ role }: { role: "guide" | "sme" }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const label = role === "guide" ? "Guide" : "Domain SME";

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("Chennai");
  const [expertise, setExpertise] = useState("");
  const [industry, setIndustry] = useState("");
  const [bio, setBio] = useState("");
  const [createdPwd, setCreatedPwd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<ProfileRow | null>(null);
  const [editExpertise, setEditExpertise] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editLocation, setEditLocation] = useState("");

  const { data: res, isLoading } = useQuery({
    queryKey: ["admin", "profiles", role, search],
    queryFn: () =>
      api.getWithMeta<ProfileRow[]>(`/profiles?role=${role}&search=${encodeURIComponent(search)}&pageSize=100`),
  });
  const mentors = res?.data || [];

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const out = await api.post<{ profile: ProfileRow; temporary_password: string }>("/auth/provision-mentor", {
        role,
        full_name: fullName,
        email,
        phone,
        location,
        expertise,
        industry,
        bio,
      });
      setCreatedPwd(out.temporary_password);
      setFullName("");
      setEmail("");
      setPhone("");
      setExpertise("");
      setBio("");
      await queryClient.invalidateQueries({ queryKey: ["admin", "profiles", role] });
      toast({ type: "success", title: `${label} provisioned with Pending NDA status` });
    } catch (err) {
      toast({ type: "error", title: "Provisioning failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await api.patch(`/profiles/${editing.id}/mentor`, {
        expertise: editExpertise,
        bio: editBio,
        district: editLocation,
      });
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "profiles", role] });
      toast({ type: "success", title: `${label} details updated` });
    } catch (err) {
      toast({ type: "error", title: "Update failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={`Search ${label}s...`} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button onClick={() => { setCreatedPwd(null); setCreateOpen(true); }}>
          <UserPlus className="h-4 w-4" /> Provision New {label}
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : mentors.length === 0 ? (
        <EmptyState icon={<UserPlus className="h-6 w-6" />} title={`No ${label}s Found`} description={`Provision a certified ${label} account using the button above.`} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {mentors.map((m) => {
            const grant = m.role_grants?.find((g) => g.role === role);
            return (
              <Card key={m.id}>
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <UserAvatar name={m.full_name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="truncate text-sm font-bold text-slate-900">{m.full_name}</h4>
                        <Badge variant={grant?.status === "active" ? "success" : grant?.status === "pending_nda" ? "warning" : "danger"}>
                          {grant?.status || "active"}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-slate-500">{m.email}</p>
                      <p className="text-xs text-slate-500">{m.phone || "No phone"} · {m.district || "Tamil Nadu"}</p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1">
                    <div className="font-bold text-foreground">{m.profile_data?.expertise || "General Advisory"}</div>
                    {(m.profile_data?.industry || m.profile_data?.professional?.credentials) && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {m.profile_data?.industry && <Badge variant="info">{m.profile_data.industry}</Badge>}
                        {m.profile_data?.professional?.credentials && <Badge variant="default">{m.profile_data.professional.credentials}</Badge>}
                      </div>
                    )}
                    {m.profile_data?.bio && <p className="mt-1 text-muted-foreground leading-relaxed">{m.profile_data.bio}</p>}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setEditing(m);
                      setEditExpertise(m.profile_data?.expertise || "");
                      setEditBio(m.profile_data?.bio || "");
                      setEditLocation(m.district || "Chennai");
                    }}
                  >
                    Edit Credentials
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Provision Modal */}
      <ModalDialog open={createOpen} onOpenChange={setCreateOpen} title={`Provision New ${label} Account`}>
        {createdPwd ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div className="font-bold">Account Created — Pending First-Login Password Change &amp; NDA</div>
              <p className="mt-1">Share this one-time temporary password securely with the {label}:</p>
              <div className="mt-2 flex items-center justify-between rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900">
                <span>{createdPwd}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard.writeText(createdPwd);
                    toast({ type: "info", title: "Temporary password copied" });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <Button className="w-full" onClick={() => setCreateOpen(false)}>Done</Button>
          </div>
        ) : (
          <form onSubmit={handleProvision} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div><FieldLabel required>Full Name</FieldLabel><Input required value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
              <div><FieldLabel required>Email Address</FieldLabel><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div><FieldLabel>Phone</FieldLabel><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div>
                <FieldLabel>District / Location</FieldLabel>
                <Select value={location} onChange={(e) => setLocation(e.target.value)}>
                  {MASTER_DISTRICTS_TN.map((d) => <option key={d} value={d}>{d}</option>)}
                </Select>
              </div>
            </div>
            <div><FieldLabel required>Core Expertise / Domain</FieldLabel><Input required value={expertise} onChange={(e) => setExpertise(e.target.value)} placeholder="e.g. Startup Finance & Subsidies" /></div>
            <div><FieldLabel>Industry Focus</FieldLabel><Input value={industry} onChange={(e) => setIndustry(e.target.value)} /></div>
            <div><FieldLabel>Bio</FieldLabel><Textarea value={bio} onChange={(e) => setBio(e.target.value)} /></div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" loading={busy}>Create {label}</Button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Edit Modal */}
      <ModalDialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title={`Edit ${label}: ${editing?.full_name || ""}`}>
        <form onSubmit={handleEditSave} className="space-y-3.5">
          <div><FieldLabel>District</FieldLabel><Input value={editLocation} onChange={(e) => setEditLocation(e.target.value)} /></div>
          <div><FieldLabel>Expertise</FieldLabel><Input value={editExpertise} onChange={(e) => setEditExpertise(e.target.value)} /></div>
          <div><FieldLabel>Bio</FieldLabel><Textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} /></div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save Changes</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

// ── AREA 4: MENTOR ASSIGNMENTS & SELECTIVE REPLACEMENT ──
export function AdminAssignmentsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: aspRes } = useQuery({ queryKey: ["admin", "profiles", "aspirant", "", "ALL", 1], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=aspirant&pageSize=100") });
  const { data: guideRes } = useQuery({ queryKey: ["admin", "profiles", "guide", ""], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=guide&pageSize=100") });
  const { data: smeRes } = useQuery({ queryKey: ["admin", "profiles", "sme", ""], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=sme&pageSize=100") });
  const { data: history = [] } = useQuery<AssignmentHistoryRow[]>({ queryKey: ["assignment-history", "admin"], queryFn: () => api.get("/relationships/history") });

  const aspirants = aspRes?.data || [];
  const guides = guideRes?.data || [];
  const smes = smeRes?.data || [];

  const [selectedAspId, setSelectedAspId] = useState("");
  const effectiveAspId = selectedAspId || aspirants[0]?.id || "";

  const { data: currentMentors } = useQuery<EnrichedMentors>({
    queryKey: ["mentors", effectiveAspId],
    queryFn: () => api.get(`/relationships/mentors/${effectiveAspId}`),
    enabled: Boolean(effectiveAspId),
  });

  const [guideId, setGuideId] = useState("");
  const [guideMode, setGuideMode] = useState<"replace" | "add">("replace");
  const [replaceGuideTarget, setReplaceGuideTarget] = useState("");
  const [smeId, setSmeId] = useState("");
  const [smeMode, setSmeMode] = useState<"add" | "replace">("add");
  const [replaceSmeTarget, setReplaceSmeTarget] = useState("");
  const [notes, setNotes] = useState("");
  const [unassignTarget, setUnassignTarget] = useState<{ role: "guide" | "sme"; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mentors", effectiveAspId] }),
      queryClient.invalidateQueries({ queryKey: ["assignment-history"] }),
    ]);
  };

  const handleAssignGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveAspId || !guideId) return;
    setBusy(true);
    try {
      await api.post("/relationships/assign-guide", {
        aspirant_id: effectiveAspId,
        mentor_id: guideId,
        mode: guideMode,
        replace_target_id: guideMode === "replace" && replaceGuideTarget ? replaceGuideTarget : null,
        notes,
      });
      setNotes("");
      await refreshAll();
      toast({ type: "success", title: "Guide assignment updated", description: "Co-mentors preserved where applicable and open tickets handed over." });
    } catch (err) {
      toast({ type: "error", title: "Assignment rejected", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveAspId || !smeId) return;
    setBusy(true);
    try {
      await api.post("/relationships/assign-sme", {
        aspirant_id: effectiveAspId,
        mentor_id: smeId,
        mode: smeMode,
        replace_target_id: smeMode === "replace" && replaceSmeTarget ? replaceSmeTarget : null,
        notes,
      });
      setNotes("");
      await refreshAll();
      toast({ type: "success", title: "SME assignment updated" });
    } catch (err) {
      toast({ type: "error", title: "Assignment rejected", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const confirmUnassign = async (reason: string) => {
    if (!unassignTarget) return;
    setBusy(true);
    try {
      await api.post(`/relationships/unassign-${unassignTarget.role}`, {
        aspirant_id: effectiveAspId,
        mentor_id: unassignTarget.id,
        reason,
      });
      const removedName = unassignTarget.name;
      setUnassignTarget(null);
      await refreshAll();
      toast({ type: "info", title: `Unassigned ${removedName}` });
    } catch (err) {
      toast({ type: "error", title: "Unassign failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="max-w-lg">
            <FieldLabel>Select Entrepreneur for Mentorship Assignment</FieldLabel>
            <Select value={effectiveAspId} onChange={(e) => setSelectedAspId(e.target.value)}>
              {aspirants.map((a) => (
                <option key={a.id} value={a.id}>{a.full_name} ({a.email}) — {a.district || "TN"}</option>
              ))}
            </Select>
          </div>

          {currentMentors && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-emerald-50/50 border border-emerald-100 p-4 space-y-2">
                <div className="text-xs font-bold text-emerald-900">Currently Assigned Guides ({currentMentors.guides.length})</div>
                {currentMentors.guides.length === 0 ? (
                  <p className="text-xs text-slate-500">No Guide assigned.</p>
                ) : (
                  currentMentors.guides.map((g, i) => (
                    <div key={g.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs">
                      <span><strong>{g.full_name}</strong> ({i === 0 ? "Primary" : "Co-Guide"})</span>
                      <Button size="sm" variant="ghost" onClick={() => setUnassignTarget({ role: "guide", id: g.id, name: g.full_name })}>
                        <UserMinus className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-xl bg-amber-50/50 border border-amber-100 p-4 space-y-2">
                <div className="text-xs font-bold text-amber-900">Currently Assigned SME Panel ({currentMentors.smes.length})</div>
                {currentMentors.smes.length === 0 ? (
                  <p className="text-xs text-slate-500">No SME assigned.</p>
                ) : (
                  currentMentors.smes.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs">
                      <span><strong>{s.full_name}</strong> ({s.profile_data?.expertise || "SME"})</span>
                      <Button size="sm" variant="ghost" onClick={() => setUnassignTarget({ role: "sme", id: s.id, name: s.full_name })}>
                        <UserMinus className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Guide Assignment Form */}
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Handshake className="h-4 w-4 text-emerald-600" /> Assign / Co-Assign / Replace Guide</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleAssignGuide} className="space-y-3">
              <div>
                <FieldLabel required>Select Active NDA-Signed Guide</FieldLabel>
                <Select required value={guideId} onChange={(e) => setGuideId(e.target.value)}>
                  <option value="">Choose Guide...</option>
                  {guides.map((g) => <option key={g.id} value={g.id}>{g.full_name} ({g.district || "TN"})</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Assignment Mode</FieldLabel>
                <Select value={guideMode} onChange={(e) => setGuideMode(e.target.value as "replace" | "add")}>
                  <option value="replace">Replace Primary / Selected Guide (Preserves Co-Mentors)</option>
                  <option value="add">Add as Co-Guide (Guide B)</option>
                </Select>
              </div>
              {guideMode === "replace" && (currentMentors?.guides.length || 0) > 1 && (
                <div>
                  <FieldLabel>Target Guide to Replace</FieldLabel>
                  <Select value={replaceGuideTarget} onChange={(e) => setReplaceGuideTarget(e.target.value)}>
                    <option value="">Primary Guide</option>
                    {currentMentors?.guides.map((g) => <option key={g.id} value={g.id}>{g.full_name}</option>)}
                  </Select>
                </div>
              )}
              <div><FieldLabel>Handover Notes</FieldLabel><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Assignment rationale" /></div>
              <Button type="submit" loading={busy} className="w-full">Save Guide Assignment</Button>
            </form>
          </CardContent>
        </Card>

        {/* SME Assignment Form */}
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Handshake className="h-4 w-4 text-amber-600" /> Assign / Replace Domain SME</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleAssignSme} className="space-y-3">
              <div>
                <FieldLabel required>Select Active NDA-Signed SME</FieldLabel>
                <Select required value={smeId} onChange={(e) => setSmeId(e.target.value)}>
                  <option value="">Choose SME...</option>
                  {smes.map((s) => <option key={s.id} value={s.id}>{s.full_name} — {s.profile_data?.expertise || "Specialist"}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Assignment Mode</FieldLabel>
                <Select value={smeMode} onChange={(e) => setSmeMode(e.target.value as "add" | "replace")}>
                  <option value="add">Add to Advisory Panel</option>
                  <option value="replace">Selectively Replace Specific SME</option>
                </Select>
              </div>
              {smeMode === "replace" && (currentMentors?.smes.length || 0) > 0 && (
                <div>
                  <FieldLabel>Target SME to Replace</FieldLabel>
                  <Select value={replaceSmeTarget} onChange={(e) => setReplaceSmeTarget(e.target.value)}>
                    {currentMentors?.smes.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                  </Select>
                </div>
              )}
              <div><FieldLabel>Advisory Scope Notes</FieldLabel><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Domain scope" /></div>
              <Button type="submit" variant="secondary" loading={busy} className="w-full">Save SME Assignment</Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Audit History */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="h-4 w-4" /> Assignment &amp; Handover Audit Trail</CardTitle></CardHeader>
        <CardContent className="space-y-2 max-h-80 overflow-y-auto text-xs">
          {history.map((h) => (
            <div key={h.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5">
              <span>
                <strong>{h.aspirant_name}</strong> ← <strong>{h.mentor_name}</strong>{" "}
                <Badge variant="default">{h.mentor_role.toUpperCase()}</Badge>{" "}
                <Badge variant={h.action === "ASSIGNED" ? "success" : h.action === "REPLACED" ? "warning" : "danger"}>{h.action}</Badge>
                {h.notes && <span className="ml-2 text-slate-500">{h.notes}</span>}
              </span>
              <span className="text-slate-400">{new Date(h.created_at).toLocaleString()}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <ConfirmActionModal
        open={Boolean(unassignTarget)}
        onOpenChange={(o) => !o && setUnassignTarget(null)}
        title={`Unassign ${unassignTarget?.name || "Mentor"}?`}
        description="Removes this mentor from the active case and hands over open tickets safely."
        confirmLabel="Confirm Unassign"
        confirmVariant="danger"
        requireReason
        defaultReason="Administrative rebalance"
        loading={busy}
        onConfirm={confirmUnassign}
      />
    </div>
  );
}

// ── AREA 5: MENTOR INQUIRIES, DIRECTIVES & SCHEME SUPPORT REVIEWS ──
export function AdminDirectivesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: directives = [] } = useQuery<HelpRequestRow[]>({
    queryKey: ["admin", "directives"],
    queryFn: () => api.get("/consultations/directives"),
  });
  const { data: reviews = [] } = useQuery<SchemeSupportReviewRow[]>({
    queryKey: ["admin", "scheme-reviews"],
    queryFn: () => api.get("/schemes/reviews"),
  });
  const { data: guideRes } = useQuery({ queryKey: ["admin", "profiles", "guide", ""], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=guide&pageSize=100") });
  const { data: smeRes } = useQuery({ queryKey: ["admin", "profiles", "sme", ""], queryFn: () => api.getWithMeta<ProfileRow[]>("/profiles?role=sme&pageSize=100") });

  const [replyId, setReplyId] = useState<string | null>(null);
  const [directiveText, setDirectiveText] = useState("");
  const [coGuideId, setCoGuideId] = useState("");
  const [assignSmeId, setAssignSmeId] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const handleIssueDirective = async (queryId: string) => {
    setBusy(true);
    try {
      await api.post(`/consultations/directives/${queryId}/respond`, {
        directive: directiveText,
        new_status: "DIRECTIVE_ISSUED",
        assign_co_guide_id: coGuideId || null,
        assign_sme_id: assignSmeId || null,
      });
      setReplyId(null);
      setDirectiveText("");
      setCoGuideId("");
      setAssignSmeId("");
      await queryClient.invalidateQueries({ queryKey: ["admin", "directives"] });
      toast({ type: "success", title: "Official Administrative Directive issued to mentor" });
    } catch (err) {
      toast({ type: "error", title: "Failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  const handleDecideReview = async (reviewId: string, decision: "APPROVED" | "REJECTED") => {
    const notes = reviewNotes[reviewId] || (decision === "APPROVED" ? "Approved by Fulcrum Directorate for release." : "Rejected based on eligibility criteria.");
    setBusy(true);
    try {
      await api.post(`/schemes/reviews/${reviewId}/decide`, { decision, admin_notes: notes });
      await queryClient.invalidateQueries({ queryKey: ["admin", "scheme-reviews"] });
      toast({ type: "success", title: decision === "APPROVED" ? "Review approved & scheme auto-released" : "Review rejected" });
    } catch (err) {
      toast({ type: "error", title: "Decision failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Mentor Inquiries & Official Directives */}
      <Card>
        <CardHeader><CardTitle>Mentor Inquiries &amp; Official Directives ({directives.length})</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {directives.length === 0 ? (
            <p className="text-xs text-slate-500">No mentor inquiries currently queued.</p>
          ) : (
            directives.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900">{d.subject}</span>
                    <span className="ml-2 text-slate-500">
                      Mentor: {d.requester_name} ({d.requester_role}) · Case: {d.aspirant_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={d.status === "PENDING_ADMIN" ? "danger" : "success"}>{d.status}</Badge>
                    <Button size="sm" variant="outline" onClick={() => setReplyId(replyId === d.id ? null : d.id)}>
                      <Send className="h-3.5 w-3.5" /> Issue Directive
                    </Button>
                  </div>
                </div>
                <p className="rounded-lg bg-slate-50 p-3 text-slate-700">{d.message}</p>
                {d.admin_directive && (
                  <p className="rounded-lg bg-indigo-50 p-3 text-indigo-950"><strong>Issued Directive:</strong> {d.admin_directive}</p>
                )}

                {replyId === d.id && (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <Textarea value={directiveText} onChange={(e) => setDirectiveText(e.target.value)} placeholder="Write official institutional directive (sent ONLY to requesting mentor)..." />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Select value={coGuideId} onChange={(e) => setCoGuideId(e.target.value)}>
                        <option value="">Optional: Add Co-Guide...</option>
                        {(guideRes?.data || []).map((g) => <option key={g.id} value={g.id}>{g.full_name}</option>)}
                      </Select>
                      <Select value={assignSmeId} onChange={(e) => setAssignSmeId(e.target.value)}>
                        <option value="">Optional: Add Domain SME...</option>
                        {(smeRes?.data || []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                      </Select>
                    </div>
                    <Button size="sm" loading={busy} onClick={() => void handleIssueDirective(d.id)}>Publish Directive</Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Scheme Support Review Queue */}
      <Card>
        <CardHeader><CardTitle>Scheme Support Reviews ({reviews.length})</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {reviews.length === 0 ? (
            <p className="text-xs text-slate-500">No scheme support review escalations.</p>
          ) : (
            reviews.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900">{r.scheme_name}</span>
                    <span className="ml-2 text-slate-500">Aspirant: {r.aspirant_name} · Guide: {r.guide_name} · Match {r.match_score}%</span>
                  </div>
                  <Badge variant={r.status === "PENDING" ? "warning" : r.status === "APPROVED" ? "success" : "danger"}>{r.status}</Badge>
                </div>
                <p className="rounded-lg border border-border bg-muted/30 p-2.5 text-foreground"><strong>Guide Justification:</strong> {r.guide_justification}</p>
                {(r.failed_criteria?.length > 0 || r.missing_criteria?.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {r.failed_criteria?.length > 0 && (
                      <div className="rounded-lg border border-rose-500/25 bg-rose-500/[0.06] p-2.5">
                        <div className="font-bold text-rose-700 dark:text-rose-400">Failed Criteria</div>
                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {r.failed_criteria.map((fc, i) => <li key={i}>{fc}</li>)}
                        </ul>
                      </div>
                    )}
                    {r.missing_criteria?.length > 0 && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2.5">
                        <div className="font-bold text-amber-800 dark:text-amber-400">Missing Evidence</div>
                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {r.missing_criteria.map((mc, i) => <li key={i}>{mc}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {r.status === "PENDING" && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      className="flex-1"
                      placeholder="Administrative decision notes..."
                      value={reviewNotes[r.id] || ""}
                      onChange={(e) => setReviewNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    />
                    <Button size="sm" variant="success" loading={busy} onClick={() => void handleDecideReview(r.id, "APPROVED")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Release
                    </Button>
                    <Button size="sm" variant="danger" loading={busy} onClick={() => void handleDecideReview(r.id, "REJECTED")}>
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
