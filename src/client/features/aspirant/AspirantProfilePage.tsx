// =============================================================================
// FULCRUM-INDIA 3.0 — Enterprise Profile, Mentor Profile & Private Photo Manager
// Supports:
// - Aspirant: Personal, Professional, Business & Statutory Registrations,
//   Demographics & Assistance Need + Private Aspirant Photo + Account Closure
// - Guide / SME: Professional Credentials & Private Headshot Management
// =============================================================================

import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, CheckCircle2, Save, Shield, Trash2, Upload } from "lucide-react";
import {
  ASSISTANCE_GOALS,
  FUNDING_QUANTUM_RANGES,
  MASTER_BUSINESS_TYPES,
  MASTER_DISTRICTS_TN,
  MASTER_GENDERS,
  MASTER_SECTORS,
  MASTER_SOCIAL_CATEGORIES,
  MASTER_STAGES,
  TIMEFRAME_OPTIONS,
} from "@shared/constants/taxonomy";
import { api, ApiClientError, compressPhotoToWebP } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
  ModalDialog,
  Select,
  Textarea,
  UserAvatar,
} from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

export function ProfilePage() {
  const { session, activeWorkspace, refreshSession } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const user = session?.user;
  const userId = user?.id || "";
  const isMentorWs = activeWorkspace === "guide" || activeWorkspace === "sme";
  const photoKind = isMentorWs ? "professional" : "aspirant";

  const { data: photoRes } = useQuery<{ signedUrl: string | null }>({
    queryKey: ["photo", photoKind, userId],
    queryFn: () => api.get(`/profiles/${userId}/photo/${photoKind}`),
    enabled: Boolean(userId) && !session?.is_sole_admin,
  });

  const [photoUploading, setPhotoUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closureOpen, setClosureOpen] = useState(false);
  const [closureReason, setClosureReason] = useState("");
  const [closureLoading, setClosureLoading] = useState(false);

  // Common fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [district, setDistrict] = useState("Madurai");
  const [state, setState] = useState("Tamil Nadu");

  // Aspirant fields
  const [gender, setGender] = useState("Male");
  const [dob, setDob] = useState("");
  const [address, setAddress] = useState("");
  const [education, setEducation] = useState("");
  const [skills, setSkills] = useState("");
  const [experience, setExperience] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [sector, setSector] = useState<string>(MASTER_SECTORS[0]);
  const [subsector, setSubsector] = useState("");
  const [businessType, setBusinessType] = useState<string>(MASTER_BUSINESS_TYPES[0]);
  const [stage, setStage] = useState<string>(MASTER_STAGES[0]);
  const [description, setDescription] = useState("");
  const [revenue, setRevenue] = useState("");
  const [founderCategory, setFounderCategory] = useState("General");
  const [isWomenLed, setIsWomenLed] = useState(false);
  const [womenEquityPct, setWomenEquityPct] = useState(0);
  const [isDpiit, setIsDpiit] = useState(false);
  const [isStartupTn, setIsStartupTn] = useState(false);
  const [isUdyam, setIsUdyam] = useState(false);
  const [isGst, setIsGst] = useState(false);
  const [isFssai, setIsFssai] = useState(false);
  const [udyamNumber, setUdyamNumber] = useState("");
  const [gstNumber, setGstNumber] = useState("");
  const [assistanceGoal, setAssistanceGoal] = useState<string>("ALL");
  const [quantumRange, setQuantumRange] = useState<string>("ANY_AMOUNT");
  const [timeframe, setTimeframe] = useState<string>("ANY_TIMEFRAME");

  // Mentor fields
  const [expertise, setExpertise] = useState("");
  const [industry, setIndustry] = useState("");
  const [bio, setBio] = useState("");
  const [credentials, setCredentials] = useState("");

  useEffect(() => {
    if (!user) return;
    const pd = user.profile_data || {};
    setFullName(user.full_name || "");
    setPhone(user.phone || "");
    setDistrict(user.district || "Madurai");
    setState(user.state || "Tamil Nadu");

    setGender(pd.personal?.gender || pd.demographics?.gender || "Male");
    setDob(pd.personal?.dob || "");
    setAddress(pd.personal?.address || "");
    setEducation(pd.professional?.education || "");
    setSkills(pd.professional?.skills || "");
    setExperience(String(pd.professional?.experience || pd.professional?.experience_years || ""));

    setBusinessName(pd.business?.business_name || "");
    setSector(pd.business?.sector || MASTER_SECTORS[0]);
    setSubsector(pd.business?.subsector || "");
    setBusinessType(pd.business?.business_type || MASTER_BUSINESS_TYPES[0]);
    setStage(pd.business?.stage || MASTER_STAGES[0]);
    setDescription(pd.business?.description || "");
    setRevenue(pd.business?.revenue || "");
    setUdyamNumber(pd.business?.udyam_number || "");
    setGstNumber(pd.business?.gst_number || "");

    setFounderCategory(pd.demographics?.founder_category || pd.demographics?.category || "General");
    setIsWomenLed(Boolean(pd.demographics?.is_women_led));
    setWomenEquityPct(Number(pd.demographics?.women_equity_pct || 0));
    setIsDpiit(Boolean(pd.demographics?.is_dpiit_recognized));
    setIsStartupTn(Boolean(pd.demographics?.is_startuptn_registered));
    setIsUdyam(Boolean(pd.demographics?.is_udyam_registered));
    setIsGst(Boolean(pd.demographics?.is_gst_registered));
    setIsFssai(Boolean(pd.demographics?.is_fssai_registered));

    setAssistanceGoal(pd.assistance_need?.assistance_goal || "ALL");
    setQuantumRange(pd.assistance_need?.quantum_range || "ANY_AMOUNT");
    setTimeframe(pd.assistance_need?.timeframe || "ANY_TIMEFRAME");

    setExpertise(pd.expertise || pd.professional?.expertise || "");
    setIndustry(pd.industry || pd.professional?.industry || "");
    setBio(pd.bio || pd.professional?.bio || "");
    setCredentials(pd.professional?.credentials || "");
  }, [user]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || !userId) return;
    setPhotoUploading(true);
    try {
      const compressed = await compressPhotoToWebP(rawFile);
      await api.upload(`/profiles/${userId}/photo/${photoKind}`, compressed);
      await queryClient.invalidateQueries({ queryKey: ["photo", photoKind, userId] });
      toast({ type: "success", title: "Private photograph updated", description: "Stored in isolated private bucket with signed URLs." });
    } catch (err) {
      toast({ type: "error", title: "Photo upload failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setPhotoUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePhotoDelete = async () => {
    if (!userId) return;
    setPhotoUploading(true);
    try {
      await api.delete(`/profiles/${userId}/photo/${photoKind}`);
      await queryClient.invalidateQueries({ queryKey: ["photo", photoKind, userId] });
      toast({ type: "info", title: "Photograph removed" });
    } catch (err) {
      toast({ type: "error", title: "Could not delete photo", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSaveAspirant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch("/profiles/me/aspirant", {
        full_name: fullName,
        phone,
        district,
        state,
        personal: { gender, dob, address },
        professional: { education, skills, experience },
        business: {
          business_name: businessName,
          sector,
          subsector,
          business_type: businessType,
          stage,
          description,
          revenue,
          udyam_number: udyamNumber,
          gst_number: gstNumber,
        },
        demographics: {
          state,
          district,
          gender,
          founder_category: founderCategory,
          social_category: founderCategory,
          is_women_led: isWomenLed,
          women_equity_pct: Number(womenEquityPct),
          is_dpiit_recognized: isDpiit,
          is_startuptn_registered: isStartupTn,
          is_udyam_registered: isUdyam,
          is_gst_registered: isGst,
          is_fssai_registered: isFssai,
        },
        assistance_need: {
          assistance_goal: assistanceGoal,
          quantum_range: quantumRange,
          timeframe,
        },
      });
      await refreshSession();
      void queryClient.invalidateQueries({ queryKey: ["schemes", "matches"] });
      toast({ type: "success", title: "Enterprise profile saved", description: "Scheme matching scores have been recalculated." });
    } catch (err) {
      toast({ type: "error", title: "Save failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch("/profiles/me/mentor", {
        full_name: fullName,
        phone,
        district,
        state,
        expertise,
        industry,
        bio,
        credentials,
      });
      await refreshSession();
      toast({ type: "success", title: "Mentor profile updated" });
    } catch (err) {
      toast({ type: "error", title: "Save failed", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  };

  const handleRequestClosure = async () => {
    if (!userId) return;
    setClosureLoading(true);
    try {
      await api.post(`/accounts/${userId}/request-deletion`, {
        reason: closureReason.trim() || "Self-service account closure request",
        grace_days: 30,
      });
      setClosureOpen(false);
      await refreshSession();
      toast({ type: "info", title: "Closure scheduled with 30-day review window" });
    } catch (err) {
      toast({ type: "error", title: "Closure blocked", description: err instanceof ApiClientError ? err.message : "Error" });
    } finally {
      setClosureLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Private Photograph Management Banner ── */}
      {!session?.is_sole_admin && (
        <Card>
          <CardContent className="flex flex-col gap-4 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <UserAvatar name={user?.full_name} src={photoRes?.signedUrl} size="xl" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-foreground">
                    {isMentorWs ? "Private Professional Headshot" : "Entrepreneur Profile Photograph"}
                  </h3>
                  <Badge variant="brand">
                    <Shield className="h-3 w-3" /> Private Signed URL
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {isMentorWs
                    ? "Visible exclusively to you and Platform Administration. Strictly isolated from Aspirants and peer mentors."
                    : "Visible only to you, your assigned NDA-certified mentors, and Platform Administration. Automatically cropped & compressed to ≤150 KB WebP."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handlePhotoUpload}
              />
              <Button variant="outline" size="sm" loading={photoUploading} onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> {photoRes?.signedUrl ? "Replace Photo" : "Upload Photo"}
              </Button>
              {photoRes?.signedUrl && (
                <Button variant="ghost" size="sm" loading={photoUploading} onClick={handlePhotoDelete}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Mentor Profile Form ── */}
      {isMentorWs ? (
        <form onSubmit={handleSaveMentor} className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>{activeWorkspace === "guide" ? "Guide Credentials & Mentorship Bio" : "Domain SME Specialization & Credentials"}</CardTitle>
              <CardDescription>Displayed to assigned entrepreneurs and Fulcrum Administration.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel required>Full Name</FieldLabel>
                <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div>
                <FieldLabel>Phone Number</FieldLabel>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div>
                <FieldLabel>District</FieldLabel>
                <Select value={district} onChange={(e) => setDistrict(e.target.value)}>
                  {MASTER_DISTRICTS_TN.map((d) => <option key={d} value={d}>{d}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Primary Domain / Expertise</FieldLabel>
                <Input value={expertise} onChange={(e) => setExpertise(e.target.value)} placeholder="e.g. MSME Finance, GST & Export Compliance" />
              </div>
              <div>
                <FieldLabel>Industry Focus</FieldLabel>
                <Input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. Agri-Processing, Manufacturing" />
              </div>
              <div>
                <FieldLabel>Institutional Credentials</FieldLabel>
                <Input value={credentials} onChange={(e) => setCredentials(e.target.value)} placeholder="e.g. Chartered Accountant, Ex-SIDBI Officer" />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel>Advisory Biography</FieldLabel>
                <Textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Describe your mentoring experience and focus areas..." />
              </div>
            </CardContent>
          </Card>
          <div className="flex justify-end">
            <Button type="submit" size="lg" loading={saving}>
              <Save className="h-4 w-4" /> Save Mentor Profile
            </Button>
          </div>
        </form>
      ) : (
        /* ── Aspirant 3-Section Enterprise Profile Form with Quick-Jump Nav ── */
        <form onSubmit={handleSaveAspirant} className="space-y-5">
          {/* Quick-Jump Section Navigation Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { href: "#profile-personal", label: "1. Personal & Background" },
                { href: "#profile-venture", label: "2. Venture & Statutory" },
                { href: "#profile-eligibility", label: "3. Eligibility & Funding Need" },
              ].map((sec) => (
                <a
                  key={sec.href}
                  href={sec.href}
                  className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors"
                >
                  {sec.label}
                </a>
              ))}
            </div>
            <Badge variant="success">
              <CheckCircle2 className="h-3 w-3" /> {user?.completion_pct ?? 0}% Complete
            </Badge>
          </div>

          {/* 1. Personal & Professional */}
          <Card id="profile-personal" className="scroll-mt-20">
            <CardHeader>
              <div>
                <CardTitle>1. Personal &amp; Professional Identity</CardTitle>
                <CardDescription>Founder contact and background details</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <FieldLabel required>Full Name</FieldLabel>
                <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div>
                <FieldLabel required>Mobile Number</FieldLabel>
                <Input required value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div>
                <FieldLabel>Gender</FieldLabel>
                <Select value={gender} onChange={(e) => setGender(e.target.value)}>
                  {MASTER_GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>District</FieldLabel>
                <Select value={district} onChange={(e) => setDistrict(e.target.value)}>
                  {MASTER_DISTRICTS_TN.map((d) => <option key={d} value={d}>{d}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>State</FieldLabel>
                <Input value={state} onChange={(e) => setState(e.target.value)} />
              </div>
              <div>
                <FieldLabel>Date of Birth</FieldLabel>
                <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
              </div>
              <div>
                <FieldLabel>Education</FieldLabel>
                <Input value={education} onChange={(e) => setEducation(e.target.value)} placeholder="e.g. B.Tech / MBA / Diploma" />
              </div>
              <div>
                <FieldLabel>Experience (Years / Summary)</FieldLabel>
                <Input value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="e.g. 5 years in food processing" />
              </div>
              <div>
                <FieldLabel>Key Skills</FieldLabel>
                <Input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Operations, Packaging, Retail" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <FieldLabel>Address</FieldLabel>
                <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Enterprise or founder address" />
              </div>
            </CardContent>
          </Card>

          {/* 2. Business & Venture Details */}
          <Card id="profile-venture" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>2. Venture Profile &amp; Statutory Registrations</CardTitle>
              <CardDescription>Drives deterministic eligibility matching across 179+ central and state schemes</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <FieldLabel required>Business / Venture Name</FieldLabel>
                  <Input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
                </div>
                <div>
                  <FieldLabel required>Industry Sector</FieldLabel>
                  <Select value={sector} onChange={(e) => setSector(e.target.value)}>
                    {MASTER_SECTORS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </div>
                <div>
                  <FieldLabel>Subsector / Niche</FieldLabel>
                  <Input value={subsector} onChange={(e) => setSubsector(e.target.value)} placeholder="e.g. Organic Millet Snacks" />
                </div>
                <div>
                  <FieldLabel>Business Structure</FieldLabel>
                  <Select value={businessType} onChange={(e) => setBusinessType(e.target.value)}>
                    {MASTER_BUSINESS_TYPES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </Select>
                </div>
                <div>
                  <FieldLabel required>Venture Stage</FieldLabel>
                  <Select value={stage} onChange={(e) => setStage(e.target.value)}>
                    {MASTER_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </Select>
                </div>
                <div>
                  <FieldLabel>Annual Revenue (Indicative)</FieldLabel>
                  <Input value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="e.g. ₹12 Lakhs / Pre-revenue" />
                </div>
                <div>
                  <FieldLabel>Udyam Registration Number</FieldLabel>
                  <Input value={udyamNumber} onChange={(e) => setUdyamNumber(e.target.value)} placeholder="UDYAM-TN-..." />
                </div>
                <div>
                  <FieldLabel>GSTIN</FieldLabel>
                  <Input value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} placeholder="33AAAAA0000A1Z5" />
                </div>
              </div>

              <div>
                <FieldLabel>Venture Description</FieldLabel>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe products, target customers, and commercial traction..." />
              </div>

              {/* Statutory Checkboxes */}
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <div className="mb-2.5 text-xs font-bold text-foreground">Verified Statutory Registrations</div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 text-xs">
                  {[
                    { label: "DPIIT Recognized", val: isDpiit, set: setIsDpiit },
                    { label: "StartupTN Registered", val: isStartupTn, set: setIsStartupTn },
                    { label: "Udyam MSME", val: isUdyam, set: setIsUdyam },
                    { label: "GST Registered", val: isGst, set: setIsGst },
                    { label: "FSSAI Licensed", val: isFssai, set: setIsFssai },
                  ].map((item) => (
                    <label key={item.label} className="flex items-center gap-2 font-medium text-foreground/90 cursor-pointer">
                      <input type="checkbox" checked={item.val} onChange={(e) => item.set(e.target.checked)} className="h-4 w-4 rounded border-input text-primary" />
                      {item.label}
                    </label>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 3. Demographics & Assistance Requirements (Y) */}
          <Card id="profile-eligibility" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>3. Funding Eligibility Quotas &amp; Assistance Need</CardTitle>
              <CardDescription>Used strictly for statutory gatekeeper verification (e.g., ≥51% women equity, SC/ST priority)</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <FieldLabel>Social / Affirmative Category</FieldLabel>
                <Select value={founderCategory} onChange={(e) => setFounderCategory(e.target.value)}>
                  {MASTER_SOCIAL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Women Equity Ownership (%)</FieldLabel>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={womenEquityPct}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setWomenEquityPct(n);
                    setIsWomenLed(n >= 51);
                  }}
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-foreground/90 cursor-pointer">
                  <input type="checkbox" checked={isWomenLed} onChange={(e) => setIsWomenLed(e.target.checked)} className="h-4 w-4 rounded border-input text-primary" />
                  Women-Led Enterprise (requires ≥51% equity)
                </label>
              </div>

              <div>
                <FieldLabel>Primary Assistance Goal</FieldLabel>
                <Select value={assistanceGoal} onChange={(e) => setAssistanceGoal(e.target.value)}>
                  {ASSISTANCE_GOALS.map((g) => <option key={g} value={g}>{g}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Funding Quantum Needed</FieldLabel>
                <Select value={quantumRange} onChange={(e) => setQuantumRange(e.target.value)}>
                  {FUNDING_QUANTUM_RANGES.map((q) => <option key={q} value={q}>{q}</option>)}
                </Select>
              </div>
              <div>
                <FieldLabel>Target Timeframe</FieldLabel>
                <Select value={timeframe} onChange={(e) => setTimeframe(e.target.value)}>
                  {TIMEFRAME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                </Select>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!session?.is_sole_admin && (
              <Button type="button" variant="outline" size="sm" onClick={() => setClosureOpen(true)}>
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Request Account Closure
              </Button>
            )}
            <Button type="submit" size="lg" loading={saving}>
              <Save className="h-4 w-4" /> Save Enterprise Profile
            </Button>
          </div>
        </form>
      )}

      {/* Self-service Account Closure Dialog */}
      <ModalDialog
        open={closureOpen}
        onOpenChange={setClosureOpen}
        title="Schedule Account Closure (30-Day Review Window)"
        description="Your historical journey and records are preserved during the 30-day review window. You may cancel anytime."
      >
        <div className="space-y-4">
          <div>
            <FieldLabel>Reason for Closure Request</FieldLabel>
            <Textarea
              value={closureReason}
              onChange={(e) => setClosureReason(e.target.value)}
              placeholder="Optional note for Fulcrum Administration..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setClosureOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={closureLoading} onClick={handleRequestClosure}>
              Confirm 30-Day Closure Request
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
