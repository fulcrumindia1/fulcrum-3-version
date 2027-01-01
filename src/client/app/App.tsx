// =============================================================================
// FULCRUM-INDIA 3.0 — Application Router, Integrated Landing & Role Guards
// =============================================================================

import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "../context/ThemeContext";
import { AuthProvider, useAuth } from "../hooks/useAuth";
import { ToastProvider } from "../components/ui/toast";
import { AppShell } from "../layouts/AppShell";
import { Skeleton } from "../components/ui/primitives";
import { RouteSeoManager } from "../lib/useRouteSeo";
import { LoginPage, ResetPasswordPage, SignupPage } from "../features/auth/AuthPages";

// Lazy-loaded Landing & Legal pages
const LandingPage = lazy(() =>
  import("../features/landing/LandingPage").then((m) => ({ default: m.LandingPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import("../features/landing/PrivacyPolicyPage").then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsOfServicePage = lazy(() =>
  import("../features/landing/TermsOfServicePage").then((m) => ({ default: m.TermsOfServicePage }))
);

// Lazy-loaded feature screens for fast edge delivery & small initial bundles
const AspirantDashboardPage = lazy(() =>
  import("../features/aspirant/AspirantDashboardPage").then((m) => ({ default: m.AspirantDashboardPage }))
);
const ProfilePage = lazy(() =>
  import("../features/aspirant/AspirantProfilePage").then((m) => ({ default: m.ProfilePage }))
);
const AspirantMentorsPage = lazy(() =>
  import("../features/aspirant/AspirantMentorsPage").then((m) => ({ default: m.AspirantMentorsPage }))
);
const JourneySpinePage = lazy(() =>
  import("../features/journey/JourneySpinePage").then((m) => ({ default: m.JourneySpinePage }))
);
const AspirantCaseHubPage = lazy(() =>
  import("../features/workflows/CaseWorkflowHub").then((m) => ({ default: m.AspirantCaseHubPage }))
);
const SchemesDiscoveryPage = lazy(() =>
  import("../features/schemes/SchemesDiscoveryPage").then((m) => ({ default: m.SchemesDiscoveryPage }))
);
const ConsultationsPage = lazy(() =>
  import("../features/consultations/ConsultationsPage").then((m) => ({ default: m.ConsultationsPage }))
);
const NotificationsPage = lazy(() =>
  import("../features/notifications/NotificationsPage").then((m) => ({ default: m.NotificationsPage }))
);
const GuideDashboardPage = lazy(() =>
  import("../features/guide/GuideWorkspacePage").then((m) => ({ default: m.GuideDashboardPage }))
);
const GuideAspirantsPage = lazy(() =>
  import("../features/guide/GuideWorkspacePage").then((m) => ({ default: m.GuideAspirantsPage }))
);
const SmeDashboardPage = lazy(() =>
  import("../features/sme/SmeWorkspacePage").then((m) => ({ default: m.SmeDashboardPage }))
);
const SmeCasesPage = lazy(() =>
  import("../features/sme/SmeWorkspacePage").then((m) => ({ default: m.SmeCasesPage }))
);
const AdminOverviewPage = lazy(() =>
  import("../features/admin/AdminOverviewPage").then((m) => ({ default: m.AdminOverviewPage }))
);
const AdminAspirantsPage = lazy(() =>
  import("../features/admin/AdminDirectoriesPages").then((m) => ({ default: m.AdminAspirantsPage }))
);
const AdminMentorsPage = lazy(() =>
  import("../features/admin/AdminDirectoriesPages").then((m) => ({ default: m.AdminMentorsPage }))
);
const AdminAssignmentsPage = lazy(() =>
  import("../features/admin/AdminDirectoriesPages").then((m) => ({ default: m.AdminAssignmentsPage }))
);
const AdminDirectivesPage = lazy(() =>
  import("../features/admin/AdminDirectoriesPages").then((m) => ({ default: m.AdminDirectivesPage }))
);
const AdminSchemesPage = lazy(() =>
  import("../features/admin/AdminSchemesPage").then((m) => ({ default: m.AdminSchemesPage }))
);
const AdminRolesPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminRolesPage }))
);
const AdminLegalPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminLegalPage }))
);
const AdminComplaintsPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminComplaintsPage }))
);
const AdminInactivityPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminInactivityPage }))
);
const AdminContactsPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminContactsPage }))
);
const AdminConflictsPage = lazy(() =>
  import("../features/admin/AdminGovernanceSuitePages").then((m) => ({ default: m.AdminConflictsPage }))
);
const AdminAccountsPage = lazy(() =>
  import("../features/admin/AdminAccountsPage").then((m) => ({ default: m.AdminAccountsPage }))
);
const AdminHermesPage = lazy(() =>
  import("../features/admin/AdminHermesPage").then((m) => ({ default: m.AdminHermesPage }))
);
const AdminAnalyticsPage = lazy(() =>
  import("../features/admin/AdminAnalyticsPage").then((m) => ({ default: m.AdminAnalyticsPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function PageLoader() {
  return (
    <div className="space-y-4 p-4">
      <Skeleton className="h-32 w-full" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <div className="flex min-h-screen items-center justify-center"><PageLoader /></div>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function AdminOnlyRoute({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  if (!session?.is_sole_admin) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function FallbackRedirect() {
  const { session, isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/" replace />;
  if (session?.is_sole_admin) return <Navigate to="/admin" replace />;
  if (session?.active_roles.includes("guide") && !session.active_roles.includes("aspirant")) return <Navigate to="/guide" replace />;
  if (session?.active_roles.includes("sme") && !session.active_roles.includes("aspirant")) return <Navigate to="/sme" replace />;
  return <Navigate to="/dashboard" replace />;
}

function ScrollToTopOnRouteChange() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <ScrollToTopOnRouteChange />
              <RouteSeoManager />
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  {/* Integrated Public Landing & Legal Routes */}
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/privacy" element={<PrivacyPolicyPage />} />
                  <Route path="/terms" element={<TermsOfServicePage />} />

                  {/* Public Authentication Routes */}
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/signup" element={<SignupPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />

                  {/* Authenticated App Shell */}
                  <Route
                    element={
                      <ProtectedRoute>
                        <AppShell />
                      </ProtectedRoute>
                    }
                  >
                    {/* Aspirant Workspace */}
                    <Route path="/dashboard" element={<AspirantDashboardPage />} />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="/journey" element={<JourneySpinePage />} />
                    <Route path="/case-hub" element={<AspirantCaseHubPage />} />
                    <Route path="/mentors" element={<AspirantMentorsPage />} />
                    <Route path="/schemes" element={<SchemesDiscoveryPage />} />
                    <Route path="/consultations" element={<ConsultationsPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />

                    {/* Guide Workspace */}
                    <Route path="/guide" element={<GuideDashboardPage />} />
                    <Route path="/guide/aspirants" element={<GuideAspirantsPage />} />
                    <Route path="/guide/consultations" element={<ConsultationsPage />} />

                    {/* SME Workspace */}
                    <Route path="/sme" element={<SmeDashboardPage />} />
                    <Route path="/sme/cases" element={<SmeCasesPage />} />
                    <Route path="/sme/consultations" element={<ConsultationsPage />} />

                    {/* Admin Institutional Control Centre (All 15 Areas) */}
                    <Route path="/admin" element={<AdminOnlyRoute><AdminOverviewPage /></AdminOnlyRoute>} />
                    <Route path="/admin/aspirants" element={<AdminOnlyRoute><AdminAspirantsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/guides" element={<AdminOnlyRoute><AdminMentorsPage role="guide" /></AdminOnlyRoute>} />
                    <Route path="/admin/smes" element={<AdminOnlyRoute><AdminMentorsPage role="sme" /></AdminOnlyRoute>} />
                    <Route path="/admin/assignments" element={<AdminOnlyRoute><AdminAssignmentsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/governance" element={<AdminOnlyRoute><AdminDirectivesPage /></AdminOnlyRoute>} />
                    <Route path="/admin/schemes" element={<AdminOnlyRoute><AdminSchemesPage /></AdminOnlyRoute>} />
                    <Route path="/admin/roles" element={<AdminOnlyRoute><AdminRolesPage /></AdminOnlyRoute>} />
                    <Route path="/admin/legal" element={<AdminOnlyRoute><AdminLegalPage /></AdminOnlyRoute>} />
                    <Route path="/admin/complaints" element={<AdminOnlyRoute><AdminComplaintsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/inactivity" element={<AdminOnlyRoute><AdminInactivityPage /></AdminOnlyRoute>} />
                    <Route path="/admin/contacts" element={<AdminOnlyRoute><AdminContactsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/conflicts" element={<AdminOnlyRoute><AdminConflictsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/accounts" element={<AdminOnlyRoute><AdminAccountsPage /></AdminOnlyRoute>} />
                    <Route path="/admin/hermes" element={<AdminOnlyRoute><AdminHermesPage /></AdminOnlyRoute>} />
                    <Route path="/admin/analytics" element={<AdminOnlyRoute><AdminAnalyticsPage /></AdminOnlyRoute>} />
                  </Route>

                  <Route path="*" element={<FallbackRedirect />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
