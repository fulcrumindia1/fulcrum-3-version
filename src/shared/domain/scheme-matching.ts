// =============================================================================
// FULCRUM-INDIA 3.0 — Rigorous 3-Stage Deterministic Scheme Matching Engine
// Exact TypeScript port of legacy services/scheme_matching_engine.py
// Verified against Python golden test fixtures (5 founder profiles × 179 schemes)
// =============================================================================

import type {
  AssistanceNeedData,
  EvidenceChecklistItem,
  ProfileData,
  ProfileRow,
  RecommendationStatus,
  SchemeMatchResult,
  SchemeRow,
  SchemeStructuredRules,
} from "../types/database";
import { getSchemeStructuredRules, parseJsonStringList } from "./scheme-rules";

export const FOOD_AGRI_KEYWORDS = new Set([
  "food", "millet", "agri", "agriculture", "farmer", "processing",
  "fmcg", "dairy", "nutrition", "harvest", "crop", "horticulture",
  "organic", "grain", "bakery", "beverage", "spices",
]);

export const TECH_EXCLUSIVE_KEYWORDS = new Set([
  "semiconductor", "chip design", "deeptech", "ai/ml", "artificial intelligence",
  "gpu", "defence", "defense", "aerospace", "satellite", "space", "biotech",
  "clinical", "pharma", "medical devices", "quantum",
]);

export const DOMAIN_NEGATIVE_EXCLUSIONS: Record<string, Set<string>> = {
  isro: new Set(["isro", "space technology", "space tech", "satellite", "space applications", "in-space", "isac"]),
  semiconductor: new Set(["semiconductor", "chip design", "vlsi", "esdm", "chip manufacturing", "dms", "specs"]),
  aerospace: new Set(["aerospace", "defence", "drdo", "hal", "defense innovation", "idex", "air force", "navy"]),
  pharma_rd: new Set(["pharma r&d", "clinical trial", "drug discovery", "biopharmaceutical", "biotech r&d", "clinical research", "new drug"]),
  biotech: new Set(["biotech", "biotechnology", "birac", "genomics", "bio-incubator", "molecular biology"]),
  nuclear: new Set(["nuclear", "atomic energy", "dae"]),
  ev_automotive: new Set(["ev policy", "electric vehicle", "e-vehicle", "ev manufacturing", "charging infrastructure", "battery pack", "automobile manufacturing"]),
  deeptech_hardware: new Set(["supercomputing", "quantum computing", "c-dac ai", "abdm sandbox"]),
};

export const DOMAIN_CAPABILITY_KEYWORDS: Record<string, Set<string>> = {
  isro: new Set(["space", "satellite", "aerospace", "remote sensing", "propulsion", "rocketry"]),
  semiconductor: new Set(["semiconductor", "chip", "vlsi", "esdm", "integrated circuit", "soc", "foundry"]),
  aerospace: new Set(["aerospace", "defence", "defense", "military", "uav", "drone", "avionics", "missile"]),
  pharma_rd: new Set(["clinical trial", "drug discovery", "biopharmaceutical", "biotech r&d", "clinical research", "formulation r&d", "active pharmaceutical ingredient", "new chemical entity", "molecular"]),
  biotech: new Set(["biotech", "biotechnology", "molecular", "genomics", "bio-pharma", "microbiology", "bio-processing", "bio-incubator", "life sciences"]),
  nuclear: new Set(["nuclear", "atomic", "reactor", "radiation"]),
  ev_automotive: new Set(["ev", "electric vehicle", "automobile", "battery", "charging station", "powertrain", "e-mobility", "automotive"]),
  deeptech_hardware: new Set(["supercomputing", "quantum", "c-dac", "abdm", "healthtech ai"]),
};

const TECH_SELF_KEYWORDS = new Set([
  "tech", "software", "ai", "deeptech", "hardware", "saas", "electronics", "robotics",
]);

const GENERIC_SECTOR_KEYWORDS = new Set([
  "all sectors", "cross-sector", "cross-sector / all sectors", "any", "all",
  "general", "manufacturing", "services", "technology", "tech",
]);

const EXCLUDED_CORE_WORDS = new Set([
  "enterprise", "company", "private", "limited", "startup", "founder", "india",
]);

/** Matches Python str.title() semantics used in reason/disqualification messages. */
function pyTitle(input: string): string {
  return input.replace(/[a-zA-Z]+/g, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
}

/** Matches Python :g formatting for numbers (e.g. 25.0 -> '25', 12.5 -> '12.5'). */
function formatG(num: number): string {
  return Number.isInteger(num) ? String(num) : String(parseFloat(num.toPrecision(6)));
}

function hasIntersection(a: Set<string>, b: Set<string>): boolean {
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

export interface NormalizedAspirantProfile {
  user_id: string | undefined;
  full_name: string;
  state: string;
  is_tn: boolean;
  district: string;
  sector: string;
  subsector: string;
  biz_type: string;
  activity: string;
  stage: string;
  gender: string;
  is_women_led: boolean;
  women_equity_pct: number;
  category: string;
  is_dpiit: boolean;
  is_startuptn: boolean;
  is_udyam: boolean;
  is_gst: boolean;
  is_fssai: boolean;
  is_drug_license: boolean;
  keywords: Set<string>;
  is_food_agri: boolean;
  is_tech: boolean;
}

function parseProfileData(raw: unknown): ProfileData {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as ProfileData;
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as ProfileData;
  return {};
}

export function normalizeAspirantProfile(profile: Partial<ProfileRow> & { profile_data?: ProfileData | string | null }): NormalizedAspirantProfile {
  const pData = parseProfileData(profile.profile_data);
  const biz = pData.business ?? {};
  const demo = pData.demographics ?? {};
  const pers = pData.personal ?? {};

  const stateRaw = profile.state || demo.state;
  const aspState = stateRaw ? String(stateRaw).trim() : "";
  const aspDistrict = String(profile.district || demo.district || "").trim();

  const aspSector = String(biz.sector || "").trim().toLowerCase();
  const aspSubsector = String(biz.subsector || "").trim().toLowerCase();
  const aspBizType = String(biz.business_type || "").trim().toLowerCase();
  const aspActivity = String(biz.activity || "").trim().toLowerCase();
  const aspStage = String(biz.stage || "").trim().toLowerCase();

  const aspGender = String(pers.gender || demo.gender || "").trim().toLowerCase();
  const aspCategory = String(demo.founder_category || demo.category || demo.social_category || "").trim().toUpperCase();

  const womenEquityVal = demo.women_equity_pct;
  let womenEquityNum = 0.0;
  if (womenEquityVal !== null && womenEquityVal !== undefined && String(womenEquityVal).trim() !== "") {
    const parsed = Number(womenEquityVal);
    if (!Number.isNaN(parsed)) womenEquityNum = parsed;
  }

  const declaredWomenLed = Boolean(demo.is_women_led);
  const isWomenLed = Boolean((declaredWomenLed && womenEquityNum >= 51.0) || womenEquityNum >= 51.0);

  const isDpiit = Boolean(demo.is_dpiit_recognized ?? false);
  const isStartuptn = Boolean(demo.is_startuptn_registered ?? false);
  const isUdyam = Boolean(demo.is_udyam_registered ?? false);
  const isGst = Boolean(demo.is_gst_registered ?? false);
  const isFssai = Boolean(demo.is_fssai_registered ?? false);
  const isDrugLicense = Boolean(demo.is_drug_license ?? false);

  const aspDesc = String(biz.description || "").toLowerCase();
  const aspName = String(biz.business_name || "").toLowerCase();

  const corpus = `${aspSector} ${aspSubsector} ${aspBizType} ${aspActivity} ${aspDesc} ${aspName}`;
  const keywords = new Set<string>(corpus.match(/[a-zA-Z]{3,}/g) ?? []);

  return {
    user_id: profile.id,
    full_name: profile.full_name || "Entrepreneur",
    state: aspState,
    is_tn: aspState.toLowerCase().includes("tamil nadu") || aspDistrict.toLowerCase().includes("tamil nadu"),
    district: aspDistrict,
    sector: aspSector,
    subsector: aspSubsector,
    biz_type: aspBizType,
    activity: aspActivity,
    stage: aspStage,
    gender: aspGender,
    is_women_led: isWomenLed,
    women_equity_pct: womenEquityNum,
    category: aspCategory,
    is_dpiit: isDpiit,
    is_startuptn: isStartuptn,
    is_udyam: isUdyam,
    is_gst: isGst,
    is_fssai: isFssai,
    is_drug_license: isDrugLicense,
    keywords,
    is_food_agri: hasIntersection(keywords, FOOD_AGRI_KEYWORDS) || aspSector.includes("food") || aspSector.includes("agri"),
    is_tech: hasIntersection(keywords, TECH_SELF_KEYWORDS),
  };
}

/**
 * STAGE 1: MANDATORY GATEKEEPER ELIGIBILITY
 * Evaluates hard statutory and jurisdiction constraints.
 */
export function evaluateGatekeeperEligibility(
  x: NormalizedAspirantProfile,
  scheme: Partial<SchemeRow>,
  rules: SchemeStructuredRules
): { isEligible: boolean; disqualifications: string[]; warnings: string[] } {
  const disqualifications: string[] = [];
  const warnings: string[] = [];

  // 1. State / Geography Hard Jurisdiction
  if (rules.is_tn_only) {
    if (!x.state) {
      warnings.push("State location not specified in founder profile; Tamil Nadu location verification required.");
    } else if (!x.is_tn) {
      disqualifications.push(
        `State Ineligible: Scheme is strictly restricted to Tamil Nadu registered enterprises. (Your profile state: ${x.state || "Unknown"}).`
      );
    }
  }

  // 2. Gender Exclusivity (Women-Led Schemes)
  if (rules.is_women_only) {
    if (!x.is_women_led) {
      if (x.gender.includes("female") && x.women_equity_pct < 51.0) {
        const pctStr = Number.isInteger(x.women_equity_pct)
          ? `${x.women_equity_pct}.0`
          : String(x.women_equity_pct);
        disqualifications.push(
          `Ownership Equity Ineligible: Scheme requires >=51% women equity ownership. Your declared female equity share is ${pctStr}%.`
        );
      } else {
        disqualifications.push(
          "Gender Ineligible: Scheme is strictly reserved for women-led enterprises (>=51% women ownership). Male primary founders cannot apply."
        );
      }
    }
  }

  // 3. Social Category Exclusivity (SC / ST)
  if (rules.is_sc_st_only) {
    if (x.category !== "SC" && x.category !== "ST") {
      disqualifications.push(
        `Category Ineligible: Scheme is statutory affirmative quota for SC/ST founders. (Your declared category: ${x.category || "General/OBC"}).`
      );
    }
  }

  // 4. Negative Domain Exclusion
  const sText = `${scheme.name ?? ""} ${scheme.brief ?? ""} ${scheme.description ?? ""} ${rules.sectors.join(" ")}`.toLowerCase();
  const aspText = `${x.sector} ${x.biz_type} ${Array.from(x.keywords).join(" ")}`.toLowerCase();

  for (const [domainKey, schemeMarkers] of Object.entries(DOMAIN_NEGATIVE_EXCLUSIONS)) {
    let schemeHasDomain = false;
    for (const marker of schemeMarkers) {
      if (sText.includes(marker)) {
        schemeHasDomain = true;
        break;
      }
    }
    if (schemeHasDomain) {
      const domainCaps = DOMAIN_CAPABILITY_KEYWORDS[domainKey] ?? new Set<string>();
      let aspirantMatchesDomain = false;
      for (const cap of domainCaps) {
        if (aspText.includes(cap)) {
          aspirantMatchesDomain = true;
          break;
        }
      }
      if (!aspirantMatchesDomain) {
        const domainLabel = pyTitle(domainKey.replace(/_/g, "/"));
        disqualifications.push(
          `Domain Exclusion: ${domainLabel} specialized scheme — applicant's enterprise (${x.sector ? pyTitle(x.sector) : "Unknown Sector"}) is outside this domain.`
        );
        break;
      }
    }
  }

  // 4b. Legacy broad tech exclusion (deeptech vs food/agro)
  if (disqualifications.length === 0) {
    let hasDeeptechExclusivity = false;
    for (const k of TECH_EXCLUSIVE_KEYWORDS) {
      if (sText.includes(k)) {
        hasDeeptechExclusivity = true;
        break;
      }
    }
    if (hasDeeptechExclusivity && !x.is_tech && x.is_food_agri) {
      if (["semiconductor", "chip design", "defence innovation", "aerospace", "space tech"].some((k) => sText.includes(k))) {
        disqualifications.push("Domain Conflict: Specialized defence/semiconductor fund outside applicant's agro/food industry.");
      }
    }
  }

  // 5. Registration Pre-conditions
  for (const reg of rules.mandatory_registrations) {
    if (reg === "dpiit" && !x.is_dpiit) {
      warnings.push("DPIIT recognition required for official portal application.");
    } else if (reg === "startuptn" && !x.is_startuptn && x.is_tn) {
      warnings.push("StartupTN portal registration required for state grant disbursement.");
    }
  }

  return {
    isEligible: disqualifications.length === 0,
    disqualifications,
    warnings,
  };
}

/**
 * STAGE 2: RELEVANCE & PURPOSE ALIGNMENT SCORING (0 to 100 points)
 */
export function calculateRelevanceScore(
  x: NormalizedAspirantProfile,
  y: AssistanceNeedData,
  scheme: Partial<SchemeRow>,
  rules: SchemeStructuredRules
): { score: number; reasons: string[]; concerns: string[] } {
  let score = 0;
  const reasons: string[] = [];
  const concerns: string[] = [];

  const sName = (scheme.name ?? "").toLowerCase();
  const sAgency = (scheme.agency ?? "").toLowerCase();
  const sBrief = (scheme.brief ?? "").toLowerCase();
  const sDesc = (scheme.description ?? "").toLowerCase();
  const sText = `${sName} ${sAgency} ${sBrief} ${sDesc}`;

  // ── 1. Sector & Domain Alignment (Up to 38 pts) ──
  const specificRulesSectors = new Set(
    rules.sectors
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s && !GENERIC_SECTOR_KEYWORDS.has(s))
  );

  let foodKeywordInText = false;
  for (const k of FOOD_AGRI_KEYWORDS) {
    if (sText.includes(k)) {
      foodKeywordInText = true;
      break;
    }
  }
  const hasFoodMatch =
    x.is_food_agri &&
    (foodKeywordInText || ["agri", "food", "agriculture", "food processing"].some((k) => specificRulesSectors.has(k)));

  const isNamedFoodScheme = ["food", "pmfme", "millet", "agri", "ceppc", "cefppc", "mofpi"].some((k) => sName.includes(k));

  let hasSpecificSectorMatch = false;
  if (!hasFoodMatch && (x.keywords.size > 0 || Boolean(x.sector))) {
    if (specificRulesSectors.size > 0) {
      hasSpecificSectorMatch =
        hasIntersection(x.keywords, specificRulesSectors) ||
        (Boolean(x.sector) && Array.from(specificRulesSectors).some((sec) => sec.includes(x.sector) || x.sector.includes(sec)));
    }
    if (!hasSpecificSectorMatch && (x.sector || x.subsector)) {
      const candidates = new Set<string>(x.keywords);
      candidates.add(x.sector);
      candidates.add(x.subsector);
      const coreAspWords = Array.from(candidates).filter(
        (w) => w.length >= 3 && !GENERIC_SECTOR_KEYWORDS.has(w) && !EXCLUDED_CORE_WORDS.has(w)
      );
      const schemeNameWords = new Set<string>(sName.match(/[a-zA-Z]{2,}/g) ?? []);
      if (coreAspWords.some((w) => schemeNameWords.has(w))) {
        hasSpecificSectorMatch = true;
      }
    }
  }

  const isBroadMsme = [
    "pmegp", "mudra", "stand up india", "uyegp", "needs",
    "cgtmse", "startup india seed", "tanfund", "angelstn", "credit guarantee",
  ].some((k) => sName.includes(k));

  if (isNamedFoodScheme && x.is_food_agri) {
    score += 38;
    reasons.push("Dedicated sector scheme: Food Processing & Agribusiness");
  } else if (hasFoodMatch) {
    score += 30;
    reasons.push("Sector match: Food Processing & Agribusiness");
  } else if (hasSpecificSectorMatch) {
    score += 35;
    const matchLabel = x.sector ? pyTitle(x.sector) : "Core Domain";
    reasons.push(`Sector alignment: ${matchLabel}`);
  } else if (
    rules.sectors.includes("manufacturing") &&
    (x.sector.includes("manufacturing") || x.biz_type.includes("manufacturing"))
  ) {
    score += 18;
    reasons.push("Manufacturing enterprise funding allocation");
  } else if (isBroadMsme) {
    score += 15;
    reasons.push("Broad-based MSME enterprise support scheme (general eligibility)");
  } else if (rules.is_all_sectors) {
    score += 8;
    reasons.push("Open across all commercial sectors (no sector-specific advantage)");
  } else {
    score += 3;
    concerns.push(`Sector focus: ${rules.sectors.length > 0 ? rules.sectors.slice(0, 3).join(", ") : "Specific Industry"}`);
  }

  // ── 2. Stage Alignment (Up to 25 pts) ──
  const sStage = (scheme.stage || "all").toLowerCase();
  const isStageAgnostic =
    rules.allowed_stages.includes("all") || ["all", "agnostic", "multi"].some((k) => sStage.includes(k));
  const isEarlyFounder =
    Boolean(x.stage) &&
    ["idea", "ideation", "concept", "pre-seed", "seed", "early", "revenue", "prototype", "r&d", "mvp", "pilot"].some((k) =>
      x.stage.includes(k)
    );
  const isEarlyScheme = ["idea", "ideation", "concept", "pre-seed", "seed", "early", "prototype"].some((k) =>
    sStage.includes(k)
  );
  const isGrowthFounder =
    Boolean(x.stage) && ["growth", "series", "scale", "expansion", "debt"].some((k) => x.stage.includes(k));
  const isGrowthScheme = ["growth", "series", "scale", "expansion", "commercial"].some((k) => sStage.includes(k));

  if ((isEarlyFounder && isEarlyScheme) || (isGrowthFounder && isGrowthScheme) || (Boolean(x.stage) && sStage.includes(x.stage))) {
    score += 25;
    reasons.push(`Stage fit: ${scheme.stage ?? "Development Phase"}`);
  } else if (isStageAgnostic) {
    score += 12;
    reasons.push("Open to all venture stages (no stage-specific advantage)");
  } else if (!x.stage) {
    score += 5;
    concerns.push("Venture stage not specified in profile");
  } else if (isEarlyFounder && isGrowthScheme) {
    score += 0;
    concerns.push("Requires later-stage commercial traction (Growth/Scale phase)");
  } else {
    score += 8;
    reasons.push(`Stage acceptable: ${scheme.stage ?? "Flexible"}`);
  }

  // ── 3. Geography & Jurisdiction (Up to 15 pts) ──
  if (rules.is_tn_only) {
    if (x.is_tn) {
      const distLabel = x.district ? pyTitle(x.district) : "Tamil Nadu";
      score += 15;
      reasons.push(`Tamil Nadu jurisdiction match (${distLabel} eligible)`);
    } else {
      score += 0;
      concerns.push("State-restricted funding programme");
    }
  } else {
    score += 7;
    reasons.push("National / Central Government initiative (All states eligible)");
  }

  // ── 4. Assistance Goal & Quantum Fit (Y Match) (Up to 15 pts) ──
  const requestedGoal = y.assistance_goal ?? "ALL";
  const requestedQuantum = y.quantum_range ?? "ANY_AMOUNT";

  if (requestedGoal && requestedGoal !== "ALL") {
    if (rules.primary_goal === requestedGoal || rules.primary_goal.includes(requestedGoal)) {
      score += 10;
      reasons.push(`Assistance need match: ${requestedGoal}`);
    } else if (requestedGoal.toLowerCase().includes("capital grant") && rules.funding_type.includes("grant")) {
      score += 10;
      reasons.push("Direct capital grant alignment");
    } else if (requestedGoal.toLowerCase().includes("loan") && rules.funding_type.includes("debt")) {
      score += 10;
      reasons.push("Term debt / loan alignment");
    } else {
      score += 2;
      concerns.push(`Provides ${rules.primary_goal} (You sought: ${requestedGoal})`);
    }
  } else {
    score += 3;
  }

  if (requestedQuantum && requestedQuantum !== "ANY_AMOUNT") {
    const minL = rules.min_lakhs;
    const maxL = rules.max_lakhs;
    if (maxL !== null) {
      if (requestedQuantum.includes("MICRO") && maxL <= 25) {
        score += 5;
        reasons.push(`Funding quantum fits micro-bracket (Up to ₹${formatG(maxL)}L)`);
      } else if (requestedQuantum.includes("SMALL") && (minL === null || minL <= 25) && maxL >= 5) {
        score += 5;
        reasons.push(`Funding quantum fits ₹5L–₹25L bracket (Up to ₹${formatG(maxL)}L)`);
      } else if (requestedQuantum.includes("MEDIUM") && maxL >= 25) {
        score += 5;
        reasons.push(`Funding quantum fits ₹25L–₹1Cr bracket (Up to ₹${formatG(maxL)}L)`);
      } else {
        score += 2;
      }
    } else {
      score += 3;
    }
  } else {
    score += 5;
  }

  // ── 5. Affirmative Demographic & Registration Priority (Up to 10 pts) ──
  const eligList = parseJsonStringList(scheme.eligibility);
  const eligStr = eligList.join(" ").toLowerCase();

  if (rules.is_women_only && x.is_women_led) {
    score += 10;
    const pctStr = Number.isInteger(x.women_equity_pct)
      ? `${x.women_equity_pct}.0`
      : String(x.women_equity_pct);
    reasons.push(`Eligible for statutory Women Entrepreneur quota (${pctStr}% equity)`);
  } else if (x.is_women_led && (eligStr.includes("women") || sText.includes("women"))) {
    score += 6;
    reasons.push("Women-led enterprise preference concession");
  }

  if ((x.category === "SC" || x.category === "ST") && (eligStr.includes("sc/st") || sText.includes("sc/st") || sText.includes("tribal"))) {
    score += 10;
    reasons.push(`Affirmative subsidy priority for ${x.category} entrepreneurs`);
  } else if (x.category === "OBC" && (eligStr.includes("obc") || sText.includes("backward classes"))) {
    score += 6;
    reasons.push("Affirmative funding preference for Backward Classes (OBC)");
  }

  if (x.is_dpiit && (eligStr.includes("dpiit") || sText.includes("dpiit"))) {
    score += 4;
    reasons.push("DPIIT recognized startup benefit");
  }

  const finalScore = Math.max(0, Math.min(100, score));
  return { score: finalScore, reasons, concerns };
}

/**
 * STAGE 3: REALISTIC ITEM-BY-ITEM EVIDENCE CHECKLIST
 */
export function buildEvidenceChecklist(
  x: NormalizedAspirantProfile,
  scheme: Partial<SchemeRow>,
  _rules: SchemeStructuredRules,
  isDisqualified: boolean
): EvidenceChecklistItem[] {
  const rawElig = parseJsonStringList(scheme.eligibility);
  const checklist: EvidenceChecklistItem[] = [];

  for (const item of rawElig) {
    const itemS = item.trim();
    const itemLower = itemS.toLowerCase();

    let status: string;
    if (isDisqualified) {
      status = "Disqualified";
    } else if (itemLower.includes("tamil nadu") || itemLower.includes("tn")) {
      status = x.is_tn ? "Verified Eligible" : "Needs Clarification";
    } else if (itemLower.includes("women")) {
      if (x.is_women_led) status = "Verified Eligible";
      else if (x.gender.includes("female")) status = "Needs Clarification";
      else status = "Not Applicable / Needs Review";
    } else if (itemLower.includes("sc") || itemLower.includes("st") || itemLower.includes("caste") || itemLower.includes("category")) {
      status = x.category === "SC" || x.category === "ST" ? "Verified Eligible" : "Self-Declared / Pending Evidence";
    } else if (itemLower.includes("dpiit")) {
      status = x.is_dpiit ? "Verified Eligible" : "Action Required: DPIIT Registration";
    } else if (itemLower.includes("udyam") || itemLower.includes("msme")) {
      status = x.is_udyam ? "Verified Eligible" : "Self-Declared / Pending Evidence";
    } else if (itemLower.includes("age") || itemLower.includes("citizen") || itemLower.includes("indian")) {
      status = "Verified Eligible";
    } else if (itemLower.includes("turnover") || itemLower.includes("balance sheet") || itemLower.includes("revenue")) {
      status = "Self-Declared / Pending Evidence";
    } else if (itemLower.includes("dpr") || itemLower.includes("project report")) {
      status = "Action Required: Prepare DPR";
    } else {
      status = "Self-Declared / Pending Evidence";
    }

    checklist.push({ item: itemS, status });
  }

  return checklist;
}

/**
 * Master Deterministic Scheme Matching Engine
 */
export function matchAspirantSchemesIntelligent(
  profile: Partial<ProfileRow> & { profile_data?: ProfileData | string | null },
  schemes: SchemeRow[],
  assistanceNeed?: AssistanceNeedData | null,
  minScore: number | null = 50,
  limit: number | null = null
): SchemeMatchResult[] {
  const x = normalizeAspirantProfile(profile);
  const pData = parseProfileData(profile.profile_data);
  const y: AssistanceNeedData = assistanceNeed ?? pData.assistance_need ?? {};

  const results: SchemeMatchResult[] = [];

  for (const scheme of schemes) {
    if (scheme.is_active === false) continue;

    const rules = getSchemeStructuredRules(scheme);
    const { isEligible, disqualifications, warnings } = evaluateGatekeeperEligibility(x, scheme, rules);

    let finalScore: number;
    let status: RecommendationStatus;
    let reasons: string[];
    let concerns: string[];

    if (!isEligible) {
      finalScore = 0;
      status = "DISQUALIFIED";
      reasons = [];
      concerns = disqualifications;
    } else {
      const scored = calculateRelevanceScore(x, y, scheme, rules);
      finalScore = scored.score;
      reasons = scored.reasons;
      concerns = [...scored.concerns, ...warnings];

      if (finalScore >= 80) status = "HIGHLY RECOMMENDED";
      else if (finalScore >= 65) status = "RECOMMENDED";
      else if (finalScore >= 50) status = "POTENTIALLY ELIGIBLE";
      else status = "LOW FIT";
    }

    const checklist = buildEvidenceChecklist(x, scheme, rules, !isEligible);

    if (minScore === null || finalScore >= minScore) {
      results.push({
        ...scheme,
        match_score: finalScore,
        score: finalScore,
        recommendation_status: status,
        match_reasons: reasons,
        reasons,
        potential_concerns: concerns,
        checklist,
        is_disqualified: !isEligible,
        structured_rules: rules,
      });
    }
  }

  // Stable descending sort by match_score (JS Array.prototype.sort is guaranteed stable since ES2019, matching Python Timsort)
  results.sort((a, b) => b.match_score - a.match_score);
  return limit !== null ? results.slice(0, limit) : results;
}
