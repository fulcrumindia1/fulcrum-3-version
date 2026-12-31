// =============================================================================
// FULCRUM-INDIA 3.0 — Structured Scheme Eligibility & Assistance Rules Layer
// Exact TypeScript port of legacy services/scheme_rules.py
// =============================================================================

import type { SchemeRow, SchemeStructuredRules } from "../types/database";

/**
 * Extracts min and max funding limits in INR (in Lakhs) from text.
 * e.g. 'Up to ₹25 Lakhs' -> [null, 25.0]
 *      '₹50 Lakhs to ₹5 Crores' -> [50.0, 500.0]
 */
export function parseQuantumLimits(amountStr: string | null | undefined): [number | null, number | null] {
  if (!amountStr) return [null, null];

  const text = amountStr.toLowerCase();
  const allValues: number[] = [];

  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:cr|crore)/g)) {
    allValues.push(parseFloat(m[1]) * 100.0);
  }

  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:lakh|lac)/g)) {
    allValues.push(parseFloat(m[1]));
  }

  if (allValues.length === 0) return [null, null];

  const maxAmt = Math.max(...allValues);
  const minAmt = allValues.length > 1 ? Math.min(...allValues) : null;
  return [minAmt, maxAmt];
}

export function parseJsonStringList(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((x) => String(x));
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x));
      return [String(parsed)];
    } catch {
      return [val];
    }
  }
  return [String(val)];
}

/**
 * Extracts structured rule metadata from a scheme record.
 * Mirrors Python get_scheme_structured_rules(scheme) line-for-line.
 */
export function getSchemeStructuredRules(scheme: Partial<SchemeRow>): SchemeStructuredRules {
  const sName = (scheme.name ?? "").toLowerCase();
  const sAgency = (scheme.agency ?? "").toLowerCase();
  const sBrief = (scheme.brief ?? "").toLowerCase();
  const sDesc = (scheme.description ?? "").toLowerCase();
  const scope = (scheme.state_scope || scheme.geography || "All India").toLowerCase();
  const fundType = (scheme.funding_type || scheme.scheme_type || "Grant").toLowerCase();
  const amtStr = scheme.amount ?? "";

  // 1. Geographic Jurisdiction
  const isTnOnly =
    ["tamil nadu", "tn"].some((x) => scope.includes(x)) ||
    ["startuptn", "tamil nadu", "tiic", "msme tn", "editn"].some((x) => sAgency.includes(x)) ||
    sName.startsWith("tn ") ||
    sName.includes("tamil nadu") ||
    sName.includes("(tn)");

  const allowedStates = isTnOnly ? ["Tamil Nadu"] : ["ALL"];

  // 2. Gender / Women Quota
  const isWomenOnly =
    ["women", "mahila", "nari", "twees", "tread"].some((w) => sName.includes(w)) ||
    sName.includes("women entrepreneur") ||
    sName.includes("for women") ||
    (sBrief.includes("women") && sBrief.includes("only"));
  const mandatoryWomenEquityPct = isWomenOnly ? 51.0 : 0.0;

  // 3. Social Category Quota (SC / ST / OBC)
  const isScStOnly =
    ["sc/st", "sc-st", "tribal", "stand up india", "annasaheb"].some((x) => sName.includes(x)) ||
    sBrief.includes("sc/st");
  const targetCategories = isScStOnly ? ["SC", "ST"] : [];

  // 4. Sector Applicability
  const sectors = parseJsonStringList(scheme.sectors);
  const sectorsLower = sectors.map((x) => x.toLowerCase());

  const isAllSectors =
    sectorsLower.some((x) =>
      ["all sectors", "cross-sector", "cross-sector / all sectors", "any"].includes(x)
    ) || sectorsLower.length === 0;

  // 5. Development Stage Applicability
  const sStage = (scheme.stage || "all").toLowerCase();
  const allowedStages = ["all", "agnostic", "multi"].some((x) => sStage.includes(x))
    ? ["ALL"]
    : sStage
        .split("/")
        .map((x) => x.trim())
        .filter(Boolean);

  // 6. Registrations Mandatory
  const mandatoryRegistrations: string[] = [];
  if (sDesc.includes("dpiit") || sName.includes("dpiit") || sAgency.includes("startup india")) {
    mandatoryRegistrations.push("dpiit");
  }
  if (sAgency.includes("startuptn") || sName.includes("tanseed")) {
    mandatoryRegistrations.push("startuptn");
  }
  if (sDesc.includes("udyam") || sAgency.includes("msme")) {
    mandatoryRegistrations.push("udyam");
  }

  // 7. Quantum Limits
  const [minLakhs, maxLakhs] = parseQuantumLimits(amtStr);

  // 8. Primary Support Goal Tagging
  let primaryGoal = "Capital Grant / Seed Subsidy";
  if (
    fundType.includes("grant") ||
    fundType.includes("subsidy") ||
    sName.includes("tanseed") ||
    sName.includes("pmfme") ||
    sName.includes("uyegp")
  ) {
    primaryGoal = "Capital Grant / Seed Subsidy";
  } else if (
    fundType.includes("loan") ||
    fundType.includes("debt") ||
    sName.includes("mudra") ||
    sName.includes("cgtmse") ||
    sName.includes("tiic")
  ) {
    primaryGoal = "Subsidized Debt / Term Loan / Working Capital";
  } else if (
    fundType.includes("equity") ||
    fundType.includes("angel") ||
    fundType.includes("venture") ||
    fundType.includes("seed fund")
  ) {
    primaryGoal = "Equity Investment / Angel / Seed Fund";
  } else if (fundType.includes("r&d") || sName.includes("ivp") || sName.includes("innovation")) {
    primaryGoal = "R&D / Prototype / Product Development";
  } else if (fundType.includes("export") || fundType.includes("market") || sName.includes("gem")) {
    primaryGoal = "Market Access / Export / Trade Promotion";
  }

  return {
    scheme_id: scheme.id ?? scheme.source_id ?? null,
    allowed_states: allowedStates,
    is_tn_only: isTnOnly,
    is_women_only: isWomenOnly,
    mandatory_women_equity_pct: mandatoryWomenEquityPct,
    is_sc_st_only: isScStOnly,
    target_categories: targetCategories,
    is_all_sectors: isAllSectors,
    sectors: sectorsLower,
    allowed_stages: allowedStages,
    mandatory_registrations: mandatoryRegistrations,
    min_lakhs: minLakhs,
    max_lakhs: maxLakhs,
    primary_goal: primaryGoal,
    funding_type: fundType,
  };
}
