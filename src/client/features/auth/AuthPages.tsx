// =============================================================================
// FULCRUM-INDIA 3.0 — Authentication Pages (Official Brand System + Dark/Light)
// =============================================================================

import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
  User,
} from "lucide-react";
import { MASTER_DISTRICTS_TN } from "@shared/constants/taxonomy";
import { api, ApiClientError, apiRequest } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import { useTheme } from "../../context/ThemeContext";
import { Button, Card, CardContent, FieldLabel, Input, PasswordInput, Select } from "../../components/ui/primitives";
import { TurnstileWidget } from "../../components/TurnstileWidget";
import { useToast } from "../../components/ui/toast";

function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Left Brand Story Panel (Desktop) — Official Fulcrum Deep Space Navy #0B0F19 */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-[#0B0F19] p-12 text-[#F8FAFC] lg:flex border-r border-white/10">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 80% 50% at 50% -15%, rgba(99,102,241,0.28), transparent), radial-gradient(ellipse 60% 45% at 85% 55%, rgba(139,92,246,0.18), transparent), radial-gradient(ellipse 55% 40% at 15% 85%, rgba(245,158,11,0.12), transparent)",
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
            backgroundSize: "60px 60px",
          }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <img
              src="/brand-symbol.svg"
              alt="Fulcrum-India Brand Symbol"
              className="h-10 w-10 rounded-xl shadow-md shadow-indigo-500/20"
              width="40"
              height="40"
            />
            <div>
              <div className="text-lg font-black tracking-tight text-white">
                Fulcrum<span className="text-[#818CF8]">-India</span>
              </div>
              <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                Operating System for Indian MSMEs
              </div>
            </div>
          </Link>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-indigo-300">
            Platform 3.0 · Institutional Governance
          </div>
          <h1 className="text-4xl font-black leading-[1.12] tracking-tight text-white">
            Every Entrepreneur{" "}
            <span className="animate-shimmer">Deserves Guidance.</span>
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Build your structured venture profile, connect with dedicated Guides and Domain SMEs, evaluate 179+ central and state government schemes deterministically, and preserve every milestone in your chronological Journey Spine.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              "179+ Curated Funding Schemes",
              "Dedicated Guide & SME Panels",
              "Immutable Venture Journey Spine",
              "Row-Level Institutional Security",
            ].map((feat) => (
              <div
                key={feat}
                className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-slate-200 ring-1 ring-white/10"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Protected by Supabase Auth &amp; PostgreSQL RLS</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
          </div>
        </div>
      </div>

      {/* Right Interactive Auth Form */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
        {/* Top Utility Bar */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-4 sm:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
            aria-label="Toggle light/dark theme"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="w-full max-w-md pt-8">
          <div className="mb-6 text-center lg:text-left">
            <Link to="/" className="mb-4 inline-flex items-center gap-2 lg:hidden">
              <img src="/brand-symbol.svg" alt="Fulcrum-India Logo" className="h-8 w-8 rounded-lg shadow-xs" width="32" height="32" />
              <span className="text-lg font-black tracking-tight">
                Fulcrum<span className="text-primary">-India</span>
              </span>
            </Link>
            <h2 className="text-2xl font-black tracking-tight text-foreground">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <Card className="shadow-md">
            <CardContent className="p-6">{children}</CardContent>
          </Card>
          <div className="mt-5 flex items-center justify-center gap-4 text-[11px] text-muted-foreground lg:hidden">
            <Link to="/privacy" className="hover:text-primary hover:underline">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link to="/terms" className="hover:text-primary hover:underline">
              Terms of Service
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const session = await login(email.trim(), password, turnstileToken || undefined);
      toast({ type: "success", title: `Welcome back, ${session.user.full_name}` });
      if (session.is_sole_admin) navigate("/admin", { replace: true });
      else if (session.active_roles.includes("guide") && !session.active_roles.includes("aspirant"))
        navigate("/guide", { replace: true });
      else if (session.active_roles.includes("sme") && !session.active_roles.includes("aspirant"))
        navigate("/sme", { replace: true });
      else navigate("/dashboard", { replace: true });
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      setErrorMsg(err instanceof ApiClientError ? err.message : "Unable to sign in. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>("/auth/password-recovery", {
        email: email.trim(),
        turnstileToken: turnstileToken || undefined,
      });
      setInfoMsg(res.message);
      setTurnstileReset((n) => n + 1);
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      setErrorMsg(err instanceof ApiClientError ? err.message : "Could not send password reset email.");
    } finally {
      setLoading(false);
    }
  };

  if (recoveryMode) {
    return (
      <AuthLayout title="Recover Account Access" subtitle="Enter your registered email to receive a secure password reset link.">
        <form onSubmit={handleRecovery} className="space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {infoMsg}
            </div>
          )}
          <div>
            <FieldLabel required htmlFor="rec-email">
              Registered Email
            </FieldLabel>
            <Input
              id="rec-email"
              type="email"
              required
              placeholder="founder@enterprise.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />
          <Button type="submit" className="w-full" loading={loading}>
            <KeyRound className="h-4 w-4" /> Send Reset Link
          </Button>
          <button
            type="button"
            onClick={() => {
              setRecoveryMode(false);
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className="w-full text-center text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            Back to Sign In
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Sign in to Fulcrum-India"
      subtitle="Access your Entrepreneur, Guide, SME, or Directorate workspace."
    >
      <form onSubmit={handleLogin} className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
            {errorMsg}
          </div>
        )}
        <div>
          <FieldLabel required htmlFor="login-email">
            Email Address
          </FieldLabel>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@enterprise.in"
              className="pl-9"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="login-pwd" className="text-xs font-semibold text-foreground/90">
              Password <span className="text-destructive">*</span>
            </label>
            <button
              type="button"
              onClick={() => setRecoveryMode(true)}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
          <PasswordInput
            id="login-pwd"
            required
            autoComplete="current-password"
            placeholder="Enter your password"
            leftIcon={<Lock className="h-4 w-4" />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />
        <Button type="submit" size="lg" className="w-full shadow-md shadow-primary/20" loading={loading}>
          Sign In <ArrowRight className="h-4 w-4" />
        </Button>

        <div className="border-t border-border pt-4 text-center text-xs text-muted-foreground">
          New grassroots entrepreneur?{" "}
          <Link to="/signup" className="font-bold text-primary hover:underline">
            Register as Aspirant
          </Link>
        </div>
        <p className="text-center text-[11px] text-muted-foreground/80">
          Guide and Domain SME accounts are provisioned exclusively by Fulcrum Administration.
        </p>
      </form>
    </AuthLayout>
  );
}

export function SignupPage() {
  const { refreshSession } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [district, setDistrict] = useState("Madurai");
  const [state, setState] = useState("Tamil Nadu");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<string | null>(null);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await api.post<{
        email_confirmation_required?: boolean;
        message?: string;
      }>("/auth/signup", {
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        district,
        state,
        password,
        turnstileToken: turnstileToken || undefined,
      });

      if (res.email_confirmation_required) {
        setPendingConfirm(res.message || "Please check your email inbox to confirm your account.");
        return;
      }
      await refreshSession();
      toast({ type: "success", title: "Welcome to Fulcrum-India!" });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      setErrorMsg(err instanceof ApiClientError ? err.message : "Registration failed. Please check all fields.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Register Your Venture"
      subtitle="Create your Entrepreneur (Aspirant) account to start your Journey Spine."
    >
      {pendingConfirm ? (
        <div className="space-y-4 text-center py-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-foreground">Verify Your Email</h3>
          <p className="text-xs text-muted-foreground">{pendingConfirm}</p>
          <Link to="/login">
            <Button className="w-full">Proceed to Sign In</Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSignup} className="space-y-3.5">
          {errorMsg && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
              {errorMsg}
            </div>
          )}
          <div>
            <FieldLabel required htmlFor="su-name">
              Founder Full Name
            </FieldLabel>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="su-name"
                required
                className="pl-9"
                placeholder="e.g. Lakshmi Devi"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel required htmlFor="su-email">
              Email Address
            </FieldLabel>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="su-email"
                type="email"
                required
                className="pl-9"
                placeholder="founder@venture.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required htmlFor="su-phone">
                Mobile Number
              </FieldLabel>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="su-phone"
                  required
                  className="pl-9"
                  placeholder="9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>
            <div>
              <FieldLabel required htmlFor="su-district">
                District
              </FieldLabel>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Select
                  id="su-district"
                  className="pl-9"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                >
                  {MASTER_DISTRICTS_TN.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="su-state">State</FieldLabel>
            <Input id="su-state" value={state} onChange={(e) => setState(e.target.value)} placeholder="Tamil Nadu" />
          </div>
          <div>
            <FieldLabel required htmlFor="su-pwd">
              Create Password (min 8 chars)
            </FieldLabel>
            <PasswordInput
              id="su-pwd"
              required
              minLength={8}
              showStrength
              autoComplete="new-password"
              leftIcon={<Lock className="h-4 w-4" />}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
            />
          </div>
          <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />
          <Button type="submit" size="lg" className="w-full shadow-md shadow-primary/20" loading={loading}>
            Create Entrepreneur Account <ArrowRight className="h-4 w-4" />
          </Button>
          <div className="pt-2 text-center text-xs text-muted-foreground">
            Already registered?{" "}
            <Link to="/login" className="font-bold text-primary hover:underline">
              Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Extract one-time recovery token strictly into in-memory state (NEVER localStorage)
  // and scrub the URL hash/query immediately so the token never lingers in browser history.
  React.useEffect(() => {
    const hashParams = window.location.hash ? new URLSearchParams(window.location.hash.slice(1)) : null;
    const queryParams = window.location.search ? new URLSearchParams(window.location.search) : null;

    const accessToken = hashParams?.get("access_token");
    const linkError =
      hashParams?.get("error_description") ||
      queryParams?.get("error_description") ||
      hashParams?.get("error") ||
      queryParams?.get("error");

    if (accessToken) {
      setRecoveryToken(accessToken);
      window.history.replaceState(null, "", window.location.pathname);
    } else if (linkError) {
      setErrorMsg(
        linkError.toLowerCase().includes("expired") || linkError.toLowerCase().includes("invalid")
          ? "This password reset link is invalid or has expired. Please request a fresh link from the Sign In page."
          : decodeURIComponent(linkError.replace(/\+/g, " "))
      );
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await apiRequest("/auth/change-password", {
        method: "POST",
        body: {
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
        bearerToken: recoveryToken || undefined,
      });
      setRecoveryToken(null);
      toast({ type: "success", title: "Password updated successfully" });
      navigate("/login", { replace: true });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Failed to update password. Recovery link may have expired."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Set New Password" subtitle="Choose a strong new password for your Fulcrum-India account.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
            {errorMsg}
          </div>
        )}
        <div>
          <FieldLabel required htmlFor="rp-new">
            New Password
          </FieldLabel>
          <PasswordInput
            id="rp-new"
            required
            minLength={8}
            showStrength
            autoComplete="new-password"
            leftIcon={<Lock className="h-4 w-4" />}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 8 characters"
          />
        </div>
        <div>
          <FieldLabel required htmlFor="rp-conf">
            Confirm New Password
          </FieldLabel>
          <PasswordInput
            id="rp-conf"
            required
            minLength={8}
            autoComplete="new-password"
            leftIcon={<Lock className="h-4 w-4" />}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
          />
          {confirmPassword.length > 0 && (
            <p className={`mt-1 text-[11px] font-semibold ${newPassword === confirmPassword ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
              {newPassword === confirmPassword ? "Passwords match ✓" : "Passwords do not match"}
            </p>
          )}
        </div>
        <Button type="submit" className="w-full" loading={loading}>
          Update Password
        </Button>
        <div className="pt-1 text-center text-xs text-muted-foreground">
          Link expired?{" "}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Return to Sign In &amp; request a fresh link
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
