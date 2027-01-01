// =============================================================================
// FULCRUM-INDIA 3.0 — Dynamic Route-Level SEO, AEO & Crawl-Privacy Manager
// Keeps public pages indexable with clean canonical URLs while strictly
// marking private workspaces (/admin, /dashboard, /guide, /sme) noindex.
// =============================================================================

import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE_ORIGIN = "https://dev.fulcrumindia.online";

interface RouteMeta {
  title: string;
  description: string;
  canonicalPath: string;
  robots: string;
}

const PUBLIC_ROUTE_META: Record<string, RouteMeta> = {
  "/": {
    title: "Fulcrum-India — Entrepreneur Mentorship, Venture Journey & 179+ Govt Schemes",
    description:
      "Institutional operating system for Indian and Tamil Nadu grassroots entrepreneurs: 1-on-1 NDA-verified Guides & Domain SMEs, deterministic matching across 179+ Central & State MSME schemes (NEEDS, UYEGP, PMFME, PMEGP, StartupTN), and structured Journey Spine tracking.",
    canonicalPath: "/",
    robots: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
  },
  "/signup": {
    title: "Register Your Venture — Fulcrum-India Entrepreneur Onboarding",
    description:
      "Create your free Fulcrum-India Entrepreneur (Aspirant) account to build your venture profile, track your Journey Spine, connect with verified Guides & SMEs, and unlock relevant Indian MSME government schemes.",
    canonicalPath: "/signup",
    robots: "index, follow",
  },
  "/login": {
    title: "Sign In — Fulcrum-India 3.0 Platform",
    description:
      "Sign in securely to your Fulcrum-India Entrepreneur, Dedicated Guide, Domain SME, or Directorate workspace.",
    canonicalPath: "/login",
    robots: "index, follow",
  },
  "/privacy": {
    title: "Privacy Policy & Data Protection — Fulcrum-India",
    description:
      "How Fulcrum-India protects entrepreneur business plans, NDA-governed mentorship records, private storage vaults, and personal data under strict institutional privacy standards.",
    canonicalPath: "/privacy",
    robots: "index, follow",
  },
  "/terms": {
    title: "Terms of Service & Institutional Governance — Fulcrum-India",
    description:
      "Terms of Service, mentorship conduct expectations, NDA confidentiality obligations, and indicative government scheme disclaimers for Fulcrum-India.",
    canonicalPath: "/terms",
    robots: "index, follow",
  },
};

function upsertMeta(selector: string, attrName: "name" | "property", attrValue: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

export function RouteSeoManager() {
  const { pathname } = useLocation();

  useEffect(() => {
    const cleanPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
    const pub = PUBLIC_ROUTE_META[cleanPath];

    const title = pub
      ? pub.title
      : cleanPath.startsWith("/admin")
        ? "Directorate Control Centre — Fulcrum-India 3.0"
        : cleanPath.startsWith("/guide")
          ? "Guide Workspace — Fulcrum-India 3.0"
          : cleanPath.startsWith("/sme")
            ? "Domain SME Workspace — Fulcrum-India 3.0"
            : cleanPath === "/reset-password"
              ? "Reset Password — Fulcrum-India"
              : "Entrepreneur Workspace — Fulcrum-India 3.0";

    const description =
      pub?.description ||
      "Authenticated Fulcrum-India 3.0 workspace for venture journey tracking, NDA-governed mentorship, and curated scheme intelligence.";

    const robots = pub ? pub.robots : "noindex, nofollow, noarchive";
    const canonicalHref = `${SITE_ORIGIN}${pub ? pub.canonicalPath : cleanPath}`;

    document.title = title;
    upsertMeta('meta[name="description"]', "name", "description", description);
    upsertMeta('meta[name="robots"]', "name", "robots", robots);
    upsertMeta('meta[property="og:title"]', "property", "og:title", title);
    upsertMeta('meta[property="og:description"]', "property", "og:description", description);
    upsertMeta('meta[property="og:url"]', "property", "og:url", canonicalHref);
    upsertMeta('meta[name="twitter:title"]', "name", "twitter:title", title);
    upsertMeta('meta[name="twitter:description"]', "name", "twitter:description", description);

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalHref;
  }, [pathname]);

  return null;
}
