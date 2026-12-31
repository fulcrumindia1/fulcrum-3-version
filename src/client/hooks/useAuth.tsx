// =============================================================================
// FULCRUM-INDIA 3.0 — Auth, Multi-Role Workspace Switcher & Realtime Context
// =============================================================================

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthSessionContext, UserRole } from "@shared/types/database";
import { api, clearStoredTokens } from "../lib/api";

const WORKSPACE_STORAGE_KEY = "fulcrum_v3_active_workspace";
// Hardened institutional policy: automatically lock & sign out idle Sole Admin tabs after 30 minutes
const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

interface AuthContextValue {
  session: AuthSessionContext | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  activeWorkspace: UserRole;
  setActiveWorkspace: (role: UserRole) => void;
  availableWorkspaces: UserRole[];
  login: (email: string, password: string, turnstileToken?: string) => Promise<AuthSessionContext>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  const { data: session = null, isLoading, refetch } = useQuery<AuthSessionContext | null>({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try {
        return await api.get<AuthSessionContext>("/auth/me");
      } catch {
        clearStoredTokens();
        localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        return null;
      }
    },
    staleTime: 30_000,
    retry: false,
  });

  // Compute authorized workspaces (active + pending_nda so user can enter NDA gate)
  const availableWorkspaces = useMemo<UserRole[]>(() => {
    if (!session) return [];
    if (session.is_sole_admin) return ["admin"];
    const set = new Set<UserRole>([...session.active_roles, ...session.pending_nda_roles]);
    return (["aspirant", "guide", "sme"] as UserRole[]).filter((r) => set.has(r));
  }, [session]);

  const [activeWorkspace, setActiveWorkspaceState] = useState<UserRole>(() => {
    const saved = localStorage.getItem(WORKSPACE_STORAGE_KEY) as UserRole | null;
    return saved || "aspirant";
  });

  useEffect(() => {
    if (!session) return;
    if (session.is_sole_admin) {
      setActiveWorkspaceState("admin");
      return;
    }
    if (!availableWorkspaces.includes(activeWorkspace)) {
      const next = session.active_roles[0] || availableWorkspaces[0] || "aspirant";
      setActiveWorkspaceState(next);
      localStorage.setItem(WORKSPACE_STORAGE_KEY, next);
    }
  }, [session, availableWorkspaces, activeWorkspace]);

  const setActiveWorkspace = useCallback(
    (role: UserRole) => {
      if (session?.is_sole_admin && role !== "admin") return;
      if (!session?.is_sole_admin && !availableWorkspaces.includes(role)) return;
      setActiveWorkspaceState(role);
      localStorage.setItem(WORKSPACE_STORAGE_KEY, role);
    },
    [session, availableWorkspaces]
  );

  const login = useCallback(
    async (email: string, password: string, turnstileToken?: string) => {
      const res = await api.post<{
        expires_at?: number;
        session: AuthSessionContext;
      }>("/auth/login", { email, password, turnstileToken });
      clearStoredTokens();
      queryClient.setQueryData(["auth", "me"], res.session);
      const initialWs: UserRole = res.session.is_sole_admin
        ? "admin"
        : (res.session.active_roles[0] || res.session.pending_nda_roles[0] || "aspirant");
      setActiveWorkspaceState(initialWs);
      localStorage.setItem(WORKSPACE_STORAGE_KEY, initialWs);
      return res.session;
    },
    [queryClient]
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Clear local state regardless
    }
    clearStoredTokens();
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    queryClient.setQueryData(["auth", "me"], null);
    queryClient.clear();
  }, [queryClient]);

  // Automatic 30-minute idle auto-logout strictly for Sole Administrator sessions
  useEffect(() => {
    if (!session?.is_sole_admin || typeof window === "undefined") return;
    let timerId: ReturnType<typeof setTimeout>;
    const resetIdleTimer = () => {
      clearTimeout(timerId);
      timerId = setTimeout(() => {
        void logout().finally(() => {
          if (window.location.pathname !== "/login") {
            window.location.assign("/login");
          }
        });
      }, ADMIN_IDLE_TIMEOUT_MS);
    };
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart", "scroll"];
    resetIdleTimer();
    for (const ev of events) window.addEventListener(ev, resetIdleTimer, { passive: true });
    return () => {
      clearTimeout(timerId);
      for (const ev of events) window.removeEventListener(ev, resetIdleTimer);
    };
  }, [session?.is_sole_admin, logout]);

  const refreshSession = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoading,
      isAuthenticated: Boolean(session),
      activeWorkspace,
      setActiveWorkspace,
      availableWorkspaces,
      login,
      logout,
      refreshSession,
    }),
    [session, isLoading, activeWorkspace, setActiveWorkspace, availableWorkspaces, login, logout, refreshSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
