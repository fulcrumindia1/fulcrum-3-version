// =============================================================================
// FULCRUM-INDIA 3.0 — Responsive Institutional App Shell
// - P0-B Fixed: Collapsible Desktop Sidebar (Expanded w-64 <-> Icon Rail w-[72px],
//   persisted in localStorage, Ctrl+B shortcut) + Accessible Mobile Overlay Drawer
//   (Escape, backdrop click, route auto-close, breakpoint resize auto-close,
//   strict body scroll lock & restore, focus management).
// - Facebook-style Actionable Notification Dropdown Popover with deep links.
// - Unified Fulcrum-India Brand SVG + Light (#F4F6F9) / Dark (#0B0F19) Toggle.
// =============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Archive,
  Bell,
  Briefcase,
  Building2,
  CheckCheck,
  ChevronDown,
  Clock,
  Compass,
  FileCheck2,
  FolderLock,
  GitBranch,
  Handshake,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  UserCircle,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { formatRelativeTime, resolveNotificationLink } from "@shared/domain/consultation-thread";
import type { NotificationRow, UserRole } from "@shared/types/database";
import { api } from "../lib/api";
import { useAuth } from "../hooks/useAuth";
import { useTheme } from "../context/ThemeContext";
import { Badge, Button, cn, UserAvatar } from "../components/ui/primitives";
import { LegalAndLifecycleGate } from "../features/auth/LegalGateModal";

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: React.ReactNode;
  section?: string;
}

const SIDEBAR_STORAGE_KEY = "fulcrum_sidebar_collapsed_v3";

const WORKSPACE_META: Record<UserRole, { label: string; shortLabel: string; color: string; home: string }> = {
  aspirant: { label: "Entrepreneur", shortLabel: "E", color: "bg-primary", home: "/dashboard" },
  guide: { label: "Dedicated Guide", shortLabel: "G", color: "bg-emerald-500", home: "/guide" },
  sme: { label: "Domain SME", shortLabel: "S", color: "bg-amber-500", home: "/sme" },
  admin: { label: "Directorate Admin", shortLabel: "A", color: "bg-secondary", home: "/admin" },
};

export function AppShell() {
  const { session, activeWorkspace, setActiveWorkspace, availableWorkspaces, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  // Desktop persistent collapse state
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  });

  // Mobile overlay drawer state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Header popovers (Notifications & Account Menu)
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  // Instant zero-delay floating tooltip for collapsed icon-rail items
  const [railTooltip, setRailTooltip] = useState<{ label: string; top: number } | null>(null);

  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const accountContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);

  const toggleDesktopSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      }
      return next;
    });
  }, []);

  const closeMobileDrawer = useCallback(() => {
    setMobileMenuOpen(false);
    // Restore focus to menu trigger for keyboard accessibility
    requestAnimationFrame(() => mobileTriggerRef.current?.focus());
  }, []);

  // Lock body scroll ONLY while mobile drawer is open, and always clean up
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileCloseRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobileDrawer();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen, closeMobileDrawer]);

  // Auto-close mobile drawer & popovers on route transition; keep active rail icon smoothly scrolled into view
  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setAccountMenuOpen(false);
    setRailTooltip(null);
    requestAnimationFrame(() => {
      const activeEl = desktopNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      activeEl?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }, [location.pathname, location.search]);

  // Auto-close mobile drawer when resizing from mobile to desktop (>= 1024px)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileMenuOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Global keyboard shortcuts: Ctrl/Cmd+B toggles desktop sidebar; Escape closes notification popover
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        if (window.innerWidth >= 1024) {
          toggleDesktopSidebar();
        } else {
          setMobileMenuOpen((prev) => !prev);
        }
      } else if (e.key === "Escape" && (notifOpen || accountMenuOpen)) {
        setNotifOpen(false);
        setAccountMenuOpen(false);
      } else if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleDesktopSidebar, notifOpen, accountMenuOpen]);

  // Click-outside to close notification & account popovers
  useEffect(() => {
    if (!notifOpen && !accountMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (notifOpen && notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (accountMenuOpen && accountContainerRef.current && !accountContainerRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [notifOpen, accountMenuOpen]);

  const { data: notifications = [] } = useQuery<NotificationRow[]>({
    queryKey: ["notifications", activeWorkspace],
    queryFn: () => api.get<NotificationRow[]>(`/notifications?workspace=${activeWorkspace}`),
    enabled: Boolean(session),
    staleTime: 25_000,
  });

  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  const handleNotificationClick = async (n: NotificationRow) => {
    setNotifOpen(false);
    if (!n.is_read) {
      try {
        await api.post(`/notifications/${n.id}/read`);
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } catch {
        // Non-blocking
      }
    }
    navigate(resolveNotificationLink(n, activeWorkspace));
  };

  const handleMarkAllRead = async () => {
    try {
      await api.post("/notifications/read-all");
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch {
      // Non-blocking
    }
  };

  const navItems = useMemo<NavItem[]>(() => {
    if (activeWorkspace === "admin") {
      return [
        { to: "/admin", label: "Executive Overview", shortLabel: "Overview", icon: <LayoutDashboard className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/aspirants", label: "1. Aspirants & Journeys", shortLabel: "Aspirants", icon: <Users className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/guides", label: "2. Guides Management", shortLabel: "Guides", icon: <Compass className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/smes", label: "3. SMEs Management", shortLabel: "SMEs", icon: <Briefcase className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/assignments", label: "4. Mentor Assignments", shortLabel: "Assign", icon: <Handshake className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/governance", label: "5. Inquiries & Directives", shortLabel: "Directives", icon: <Building2 className="h-4 w-4 shrink-0" />, section: "Operations" },
        { to: "/admin/schemes", label: "6. Scheme Catalogue", shortLabel: "Schemes", icon: <Landmark className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/roles", label: "7. Multi-Role Grants", shortLabel: "Roles", icon: <UserCog className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/legal", label: "8. Legal & NDA Records", shortLabel: "Legal", icon: <FileCheck2 className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/complaints", label: "9. Confidential Complaints", shortLabel: "Complaints", icon: <ShieldAlert className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/inactivity", label: "10. Inactivity Monitor", shortLabel: "Inactivity", icon: <Clock className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/contacts", label: "11. Contact Aspirants", shortLabel: "Contacts", icon: <PhoneCall className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/conflicts", label: "12. SME Conflicts", shortLabel: "Conflicts", icon: <Scale className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/accounts", label: "13. Account Lifecycle", shortLabel: "Lifecycle", icon: <Archive className="h-4 w-4 shrink-0" />, section: "Schemes & Governance" },
        { to: "/admin/hermes", label: "14. Hermes AI Intelligence", shortLabel: "Hermes", icon: <Sparkles className="h-4 w-4 shrink-0" />, section: "Intelligence" },
        { to: "/admin/analytics", label: "15. Analytics & Telemetry", shortLabel: "Telemetry", icon: <Activity className="h-4 w-4 shrink-0" />, section: "Intelligence" },
      ];
    }
    if (activeWorkspace === "guide") {
      return [
        { to: "/guide", label: "Guide Dashboard", shortLabel: "Home", icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
        { to: "/guide/aspirants", label: "Assigned Entrepreneurs", shortLabel: "Caseload", icon: <Users className="h-4 w-4 shrink-0" /> },
        { to: "/guide/consultations", label: "Messages & Consultations", shortLabel: "Messages", icon: <MessageSquare className="h-4 w-4 shrink-0" /> },
        { to: "/profile", label: "Guide Profile", shortLabel: "Profile", icon: <UserCircle className="h-4 w-4 shrink-0" /> },
      ];
    }
    if (activeWorkspace === "sme") {
      return [
        { to: "/sme", label: "Specialist Dashboard", shortLabel: "Home", icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
        { to: "/sme/cases", label: "Assigned Cases & COI", shortLabel: "Cases", icon: <Briefcase className="h-4 w-4 shrink-0" /> },
        { to: "/sme/consultations", label: "Domain Messages", shortLabel: "Messages", icon: <MessageSquare className="h-4 w-4 shrink-0" /> },
        { to: "/profile", label: "SME Credentials", shortLabel: "Profile", icon: <UserCircle className="h-4 w-4 shrink-0" /> },
      ];
    }
    return [
      { to: "/dashboard", label: "Venture Home", shortLabel: "Home", icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
      { to: "/case-hub", label: "Case Hub (Tasks & Vault)", shortLabel: "Case Hub", icon: <FolderLock className="h-4 w-4 shrink-0" /> },
      { to: "/journey", label: "Journey Spine", shortLabel: "Journey", icon: <GitBranch className="h-4 w-4 shrink-0" /> },
      { to: "/schemes", label: "Released Schemes", shortLabel: "Schemes", icon: <Landmark className="h-4 w-4 shrink-0" /> },
      { to: "/consultations", label: "Messages & Consultations", shortLabel: "Messages", icon: <MessageSquare className="h-4 w-4 shrink-0" /> },
      { to: "/mentors", label: "My Mentors", shortLabel: "Mentors", icon: <Handshake className="h-4 w-4 shrink-0" /> },
      { to: "/profile", label: "Enterprise Profile", shortLabel: "Profile", icon: <UserCircle className="h-4 w-4 shrink-0" /> },
    ];
  }, [activeWorkspace]);

  const mobileBottomNav = useMemo<NavItem[]>(() => {
    if (activeWorkspace === "admin") {
      // Pin the 5 daily solo-admin essentials (Overview, Aspirants, Assign, Hermes AI, Telemetry)
      const priorityRoutes = ["/admin", "/admin/aspirants", "/admin/assignments", "/admin/hermes", "/admin/analytics"];
      return priorityRoutes
        .map((r) => navItems.find((i) => i.to === r))
        .filter((i): i is NavItem => Boolean(i));
    }
    return navItems.slice(0, 5);
  }, [activeWorkspace, navItems]);

  const activeNavItem = navItems.find((i) => location.pathname === i.to);
  const currentTitle = activeNavItem?.label || "Fulcrum-India";
  const currentMobileTitle = activeNavItem?.shortLabel || currentTitle;
  const isMessengerPage =
    location.pathname === "/consultations" ||
    location.pathname === "/guide/consultations" ||
    location.pathname === "/sme/consultations";

  const handleWorkspaceSwitch = (role: UserRole) => {
    setActiveWorkspace(role);
    navigate(WORKSPACE_META[role].home);
    setMobileMenuOpen(false);
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalQuery.trim()) return;
    const q = encodeURIComponent(globalQuery.trim());
    if (activeWorkspace === "admin") navigate(`/admin/aspirants?q=${q}`);
    else if (activeWorkspace === "guide") navigate(`/guide/aspirants?q=${q}`);
    else if (activeWorkspace === "sme") navigate(`/sme/cases?q=${q}`);
    else navigate(`/consultations?q=${q}`);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <LegalAndLifecycleGate />

      {/* ── Desktop Collapsible Sidebar (Expanded w-64 <-> Collapsed Icon Rail w-[72px]) ── */}
      <aside
        aria-label="Primary Workspace Sidebar"
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out lg:flex",
          sidebarCollapsed ? "w-[72px]" : "w-64"
        )}
      >
        {/* Sidebar Header + Collapse Toggle */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-border",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            to="/"
            title="Fulcrum-India Home"
            className="flex items-center gap-2.5 min-w-0"
          >
            <img
              src="/brand-symbol.svg"
              alt="Fulcrum-India Logo"
              className="h-8 w-8 shrink-0 rounded-lg shadow-xs"
              width="32"
              height="32"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-black tracking-tight text-foreground">
                  Fulcrum<span className="text-primary">-India</span>
                </div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  Platform 3.0
                </div>
              </div>
            )}
          </Link>

          {!sidebarCollapsed && (
            <span className="sr-only">Sidebar expanded</span>
          )}
        </div>

        {/* Multi-Role Workspace Switcher */}
        {availableWorkspaces.length > 1 && (
          <div className={cn("shrink-0 border-b border-border", sidebarCollapsed ? "p-2" : "p-3")}>
            {!sidebarCollapsed && (
              <div className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Authorized Workspaces
              </div>
            )}
            <div className="grid grid-cols-1 gap-1">
              {availableWorkspaces.map((ws) => {
                const isPending = session?.pending_nda_roles.includes(ws);
                const active = activeWorkspace === ws;
                return (
                  <button
                    key={ws}
                    type="button"
                    title={WORKSPACE_META[ws].label}
                    onClick={() => handleWorkspaceSwitch(ws)}
                    className={cn(
                      "flex items-center rounded-xl text-xs font-semibold transition-all cursor-pointer",
                      sidebarCollapsed ? "justify-center px-0 py-2" : "justify-between px-3 py-2",
                      active
                        ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                        : "bg-muted/50 text-foreground hover:bg-muted"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full shrink-0", active ? "bg-white" : WORKSPACE_META[ws].color)} />
                      {sidebarCollapsed ? WORKSPACE_META[ws].shortLabel : WORKSPACE_META[ws].label}
                    </span>
                    {!sidebarCollapsed && isPending && <Badge variant="warning">NDA</Badge>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Independently Scrollable Navigation List with Instant Tooltips, Section Dividers & Bottom Scroll-Hint */}
        <div className="relative flex-1 min-h-0 flex flex-col">
        <nav
          ref={desktopNavRef}
          onScroll={() => setRailTooltip(null)}
          className={cn("flex-1 min-h-0 space-y-1 overflow-y-auto pb-6", sidebarCollapsed ? "p-2 pb-6" : "p-3 pb-6")}
        >
          {navItems.map((item, idx) => {
            const prevSection = idx > 0 ? navItems[idx - 1].section : undefined;
            const sectionChanged = Boolean(item.section && item.section !== prevSection);
            return (
              <React.Fragment key={item.to}>
                {sectionChanged && !sidebarCollapsed && (
                  <div className={cn("px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80", idx > 0 && "pt-3")}>
                    {item.section}
                  </div>
                )}
                {sectionChanged && sidebarCollapsed && idx > 0 && (
                  <div role="separator" aria-hidden="true" className="my-2 mx-2 h-px bg-border" />
                )}
                <NavLink
                  to={item.to}
                  aria-label={item.label}
                  end={item.to === "/admin" || item.to === "/guide" || item.to === "/sme" || item.to === "/dashboard"}
                  onMouseEnter={(e) => {
                    if (!sidebarCollapsed) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setRailTooltip({ label: item.label, top: rect.top + rect.height / 2 });
                  }}
                  onMouseLeave={() => setRailTooltip(null)}
                  onFocus={(e) => {
                    if (!sidebarCollapsed) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setRailTooltip({ label: item.label, top: rect.top + rect.height / 2 });
                  }}
                  onBlur={() => setRailTooltip(null)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center rounded-xl text-xs font-semibold transition-all",
                      sidebarCollapsed ? "justify-center p-2.5" : "gap-3 px-3 py-2.5",
                      isActive
                        ? "bg-primary/10 text-primary shadow-[inset_0_0_0_1px_rgba(99,102,241,0.22)]"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )
                  }
                >
                  {item.icon}
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              </React.Fragment>
            );
          })}
        </nav>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-sidebar via-sidebar/80 to-transparent"
        />
        </div>

        {/* Zero-Delay Floating Tooltip for Collapsed Icon Rail (Never clipped by overflow-y-auto) */}
        {sidebarCollapsed && railTooltip && (
          <div
            role="tooltip"
            style={{ top: railTooltip.top }}
            className="pointer-events-none fixed left-[78px] z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xl"
          >
            {railTooltip.label}
          </div>
        )}

        {/* Compact Sidebar Footer (No duplicate Expand Toggle — single authoritative toggle lives in Header!) */}
        {!sidebarCollapsed && (
          <div className="shrink-0 border-t border-border p-3">
            <div className="flex items-center gap-2.5 rounded-xl bg-muted/40 p-2.5">
              <UserAvatar name={session?.user.full_name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-foreground">{session?.user.full_name}</div>
                <div className="truncate text-[11px] text-muted-foreground">{WORKSPACE_META[activeWorkspace].label}</div>
              </div>
              <Button variant="ghost" size="icon" title="Sign out" aria-label="Sign out" onClick={() => void logout()}>
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </aside>

      {/* ── Main Viewport (Header + Workspace Canvas) ── */}
      <div
        className={cn(
          "flex min-h-screen flex-col transition-[padding] duration-200 ease-out",
          sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64"
        )}
      >
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 backdrop-blur-xl sm:gap-3 sm:px-6">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            {/* Mobile drawer trigger */}
            <button
              ref={mobileTriggerRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Desktop sidebar toggle (always reachable in header too!) */}
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
              className="hidden h-9 w-9 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors lg:flex cursor-pointer"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="truncate text-[15px] font-black tracking-tight text-foreground sm:hidden">
                {currentMobileTitle}
              </h1>
              <h1 className="hidden sm:block truncate text-base lg:text-lg font-black tracking-tight text-foreground">
                {currentTitle}
              </h1>
              <span className="hidden xl:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                <span className={cn("h-1.5 w-1.5 rounded-full", WORKSPACE_META[activeWorkspace].color)} />
                {WORKSPACE_META[activeWorkspace].label}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {/* Mobile & tablet quick search button (opens drawer with search field visible!) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors lg:hidden cursor-pointer"
              aria-label="Open search and navigation"
              title="Search & Menu"
            >
              <Search className="h-4 w-4" />
            </button>

            <form onSubmit={handleGlobalSearch} className="relative hidden lg:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchInputRef}
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder={
                  activeWorkspace === "admin"
                    ? "Search entrepreneurs... (/)"
                    : activeWorkspace === "guide"
                      ? "Search caseload... (/)"
                      : activeWorkspace === "sme"
                        ? "Search assigned cases... (/)"
                        : "Search messages... (/)"
                }
                className="h-9 w-56 rounded-full border border-border bg-background pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:w-64 focus:border-primary focus:bg-card focus:outline-none transition-all"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => setGlobalQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
              aria-label="Toggle light/dark theme"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Facebook-style Actionable Notification Center Dropdown */}
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className={cn(
                  "relative flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full border transition-colors cursor-pointer",
                  notifOpen
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
                )}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Recent notifications"
                  className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96 rounded-2xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden"
                >
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black">Notifications</span>
                      {unreadCount > 0 && <Badge variant="brand">{unreadCount} new</Badge>}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkAllRead()}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                        You&apos;re all caught up in your {WORKSPACE_META[activeWorkspace].label} workspace.
                      </div>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void handleNotificationClick(n)}
                          className={cn(
                            "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 cursor-pointer",
                            !n.is_read && "bg-primary/[0.04]"
                          )}
                        >
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              n.is_read ? "bg-transparent" : "bg-primary"
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-bold text-foreground">{n.title}</span>
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {formatRelativeTime(n.created_at)}
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground leading-relaxed">
                              {n.message}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="border-t border-border bg-muted/30 px-4 py-2.5 text-center">
                    <Link
                      to="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-bold text-primary hover:underline"
                    >
                      View all notifications →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Standard Top-Right Account Dropdown Menu (Jakob's Law) */}
            <div ref={accountContainerRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                aria-label="Account menu"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className={cn(
                  "flex h-10 w-10 sm:h-auto sm:w-auto items-center justify-center sm:gap-2 rounded-full border bg-card p-0.5 sm:py-1 sm:pl-1 sm:pr-2.5 transition-colors cursor-pointer",
                  accountMenuOpen
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/40 hover:bg-muted/40"
                )}
              >
                <UserAvatar name={session?.user.full_name} size="sm" />
                <span className="hidden sm:inline max-w-[130px] truncate text-xs font-semibold text-foreground">
                  {(session?.user.full_name || "Account").split(" ")[0]}
                </span>
                <ChevronDown className={cn("hidden sm:block h-3.5 w-3.5 text-muted-foreground transition-transform", accountMenuOpen && "rotate-180")} />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account actions"
                  className="absolute right-0 top-11 z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden"
                >
                  <div className="border-b border-border bg-muted/30 px-4 py-3">
                    <div className="text-xs font-black text-foreground">{session?.user.full_name}</div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{session?.user.email}</div>
                    <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-card border border-border px-2 py-0.5 text-[10px] font-bold text-foreground">
                      <span className={cn("h-1.5 w-1.5 rounded-full", WORKSPACE_META[activeWorkspace].color)} />
                      {WORKSPACE_META[activeWorkspace].label}
                    </div>
                  </div>

                  {availableWorkspaces.length > 1 && (
                    <div className="border-b border-border p-2 space-y-1">
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Switch Workspace
                      </div>
                      {availableWorkspaces.map((ws) => (
                        <button
                          key={ws}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            handleWorkspaceSwitch(ws);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer",
                            activeWorkspace === ws
                              ? "bg-primary/10 text-primary"
                              : "text-foreground hover:bg-muted/60"
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <span className={cn("h-2 w-2 rounded-full", WORKSPACE_META[ws].color)} />
                            {WORKSPACE_META[ws].label}
                          </span>
                          {activeWorkspace === ws && <span className="text-[10px] font-bold">Active</span>}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="p-2 space-y-1">
                    {activeWorkspace !== "admin" && (
                      <Link
                        to="/profile"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-foreground hover:bg-muted/60 transition-colors"
                      >
                        <UserCircle className="h-4 w-4 text-muted-foreground" /> Profile &amp; Account Settings
                      </Link>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          className={cn(
            "mx-auto w-full min-w-0 flex-1",
            isMessengerPage
              ? "max-w-[1600px] px-2 py-2 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:px-4 sm:py-3 lg:pb-4"
              : "max-w-7xl px-3 py-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-5 lg:pb-8"
          )}
        >
          <Outlet />
        </main>
      </div>

      {/* ── Mobile & Narrow Tablet Accessible Overlay Drawer ── */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="fixed inset-0 z-50 lg:hidden"
        >
          {/* Backdrop */}
          <div
            data-testid="mobile-sidebar-backdrop"
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={closeMobileDrawer}
            aria-hidden="true"
          />
          {/* Drawer Sheet */}
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-card text-card-foreground shadow-2xl border-r border-border">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-4">
              <Link to="/" onClick={closeMobileDrawer} className="flex items-center gap-2">
                <img src="/brand-symbol.svg" alt="Fulcrum-India Logo" className="h-6 w-6 rounded-md" width="24" height="24" />
                <span className="text-sm font-black">
                  Fulcrum<span className="text-primary">-India</span>
                </span>
              </Link>
              <button
                ref={mobileCloseRef}
                type="button"
                onClick={closeMobileDrawer}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {availableWorkspaces.length > 1 && (
              <div className="shrink-0 border-b border-border p-3">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Switch Workspace
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableWorkspaces.map((ws) => (
                    <button
                      key={ws}
                      type="button"
                      onClick={() => handleWorkspaceSwitch(ws)}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer",
                        activeWorkspace === ws
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground"
                      )}
                    >
                      {WORKSPACE_META[ws].label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Mobile Quick Search inside Drawer */}
            <form
              onSubmit={(e) => {
                handleGlobalSearch(e);
                closeMobileDrawer();
              }}
              className="shrink-0 border-b border-border p-3"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder={
                    activeWorkspace === "admin"
                      ? "Search entrepreneurs..."
                      : activeWorkspace === "guide"
                        ? "Search caseload..."
                        : activeWorkspace === "sme"
                          ? "Search cases..."
                          : "Search messages..."
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-8 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                {globalQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalQuery("")}
                    aria-label="Clear mobile search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </form>

            <nav className="flex-1 min-h-0 space-y-1 overflow-y-auto p-3">
              {navItems.map((item, idx) => {
                const prevSection = idx > 0 ? navItems[idx - 1].section : undefined;
                const showSectionHeader = Boolean(item.section && item.section !== prevSection);
                return (
                  <React.Fragment key={item.to}>
                    {showSectionHeader && (
                      <div className={cn("px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80", idx > 0 && "pt-3")}>
                        {item.section}
                      </div>
                    )}
                    <NavLink
                      to={item.to}
                      onClick={closeMobileDrawer}
                      end={item.to === "/admin" || item.to === "/guide" || item.to === "/sme" || item.to === "/dashboard"}
                      className={({ isActive }) =>
                        cn(
                          "flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold",
                          isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        )
                      }
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </React.Fragment>
                );
              })}
            </nav>
            <div className="shrink-0 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
              <Button variant="outline" className="w-full" onClick={() => void logout()}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Mobile First Bottom Navigation Bar (Equal-width 44px touch targets + iOS safe-area) ── */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-flow-col auto-cols-fr border-t border-border bg-card/95 px-1 pt-1 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] backdrop-blur-md lg:hidden"
      >
        {mobileBottomNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/admin" || item.to === "/guide" || item.to === "/sme" || item.to === "/dashboard"}
            className={({ isActive }) =>
              cn(
                "flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors",
                isActive ? "text-primary bg-primary/[0.06]" : "text-muted-foreground"
              )
            }
          >
            {item.icon}
            <span className="max-w-full truncate">{item.shortLabel || item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
