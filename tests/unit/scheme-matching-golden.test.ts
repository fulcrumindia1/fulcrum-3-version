// =============================================================================
// FULCRUM-INDIA 3.0 — Golden Parity Verification: Python vs TypeScript Scheme Engine
// Tests 5 diverse founder profiles × all 179 canonical schemes (895 evaluations)
// =============================================================================

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  evaluateGatekeeperEligibility,
  matchAspirantSchemesIntelligent,
  normalizeAspirantProfile,
} from "@shared/domain/scheme-matching";
import { getSchemeStructuredRules, parseQuantumLimits } from "@shared/domain/scheme-rules";
import type { ProfileRow, SchemeRow } from "@shared/types/database";

interface GoldenFixtureFile {
  scheme_count: number;
  cases: Array<{
    profile: Partial<ProfileRow>;
    normalized: Record<string, unknown>;
    results: Array<{
      id: string;
      match_score: number;
      recommendation_status: string;
      is_disqualified: boolean;
      match_reasons: string[];
      potential_concerns: string[];
      checklist: Array<{ item: string; status: string }>;
    }>;
  }>;
}

const canonicalSchemesPath = path.resolve(process.cwd(), "../seed/canonical_179_schemes.json");
const goldenFixturePath = path.resolve(process.cwd(), "tests/fixtures/scheme_golden.json");

const schemes = JSON.parse(fs.readFileSync(canonicalSchemesPath, "utf-8")) as SchemeRow[];
const golden = JSON.parse(fs.readFileSync(goldenFixturePath, "utf-8")) as GoldenFixtureFile;

describe("Scheme Rules & Quantum Parsing Parity", () => {
  it("parses lakhs and crores identically to Python scheme_rules.py", () => {
    expect(parseQuantumLimits("Up to ₹25 Lakhs")).toEqual([null, 25]);
    expect(parseQuantumLimits("₹50 Lakhs to ₹5 Crores")).toEqual([50, 500]);
    expect(parseQuantumLimits("")).toEqual([null, null]);
  });

  it("enforces hard disqualifications for women-only, SC/ST-only, TN-only, and domain exclusions", () => {
    const maleGeneralKar = normalizeAspirantProfile({
      id: "male-kar",
      full_name: "Male Founder",
      state: "Karnataka",
      district: "Bengaluru",
      profile_data: {
        personal: { gender: "Male" },
        business: { sector: "Food Processing & Agribusiness", stage: "Seed" },
        demographics: { is_women_led: false, women_equity_pct: 0, founder_category: "General" },
      },
    });

    const womenScheme: SchemeRow = {
      id: "twees",
      name: "TWEES Women Entrepreneurship Scheme",
      state_scope: "Tamil Nadu",
      eligibility: ["Must have at least 51% women equity"],
    };
    const res1 = evaluateGatekeeperEligibility(maleGeneralKar, womenScheme, getSchemeStructuredRules(womenScheme));
    expect(res1.isEligible).toBe(false);
    expect(res1.disqualifications.some((d) => d.toLowerCase().includes("tamil nadu"))).toBe(true);
    expect(res1.disqualifications.some((d) => d.toLowerCase().includes("women"))).toBe(true);

    const scstScheme: SchemeRow = {
      id: "scst-1",
      name: "Special SC/ST Entrepreneur Subsidy",
      state_scope: "All India",
      brief: "Affirmative subsidy for SC/ST founders",
    };
    const res2 = evaluateGatekeeperEligibility(maleGeneralKar, scstScheme, getSchemeStructuredRules(scstScheme));
    expect(res2.isEligible).toBe(false);
    expect(res2.disqualifications.some((d) => d.toLowerCase().includes("category"))).toBe(true);

    const isroScheme: SchemeRow = {
      id: "isro-1",
      name: "IN-SPACe Space Technology Seed Fund",
      brief: "Satellite and space applications grant",
    };
    const res3 = evaluateGatekeeperEligibility(maleGeneralKar, isroScheme, getSchemeStructuredRules(isroScheme));
    expect(res3.isEligible).toBe(false);
    expect(res3.disqualifications.some((d) => d.toLowerCase().includes("domain exclusion"))).toBe(true);
  });

  it("automatically extracts saved assistance_need from profile_data when omitted", () => {
    const prof: Partial<ProfileRow> = {
      id: "asp-need-01",
      full_name: "Agri Founder",
      state: "Tamil Nadu",
      district: "Madurai",
      profile_data: {
        personal: { gender: "Male" },
        business: { sector: "Food Processing & Agribusiness", stage: "Pre-Seed / Seed" },
        demographics: { state: "Tamil Nadu", district: "Madurai", founder_category: "General" },
        assistance_need: {
          assistance_goal: "Capital Grant / Seed Subsidy",
          quantum_range: "MICRO (< ₹5 Lakhs)",
        },
      },
    };
    const pmfme: SchemeRow[] = [
      {
        id: "sch-pmfme",
        name: "PM Formalisation of Micro Food Processing Enterprises (PM FME)",
        agency: "Ministry of Food Processing Industries",
        funding_type: "Grant / Capital Subsidy",
        sectors: ["Food Processing & Agribusiness"],
        stage: "Seed",
        amount: "Up to ₹10 Lakhs",
        state_scope: "National",
        is_active: true,
      },
    ];
    const matches = matchAspirantSchemesIntelligent(prof, pmfme, null, 50);
    expect(matches).toHaveLength(1);
    expect(matches[0].match_score).toBeGreaterThanOrEqual(80);
    expect(matches[0].match_reasons.some((r) => r.toLowerCase().includes("assistance need match"))).toBe(true);
  });
});

describe("Golden Parity vs Python Implementation (5 profiles × 179 schemes = 895 evaluations)", () => {
  it("loads all 179 canonical schemes", () => {
    expect(schemes).toHaveLength(179);
    expect(golden.scheme_count).toBe(179);
    expect(golden.cases).toHaveLength(5);
  });

  for (const [idx, testCase] of golden.cases.entries()) {
    it(`matches Python output 100% identically for profile #${idx + 1} (${testCase.profile.id})`, () => {
      const tsResults = matchAspirantSchemesIntelligent(testCase.profile, schemes, null, null);
      expect(tsResults).toHaveLength(testCase.results.length);

      const pyById = new Map(testCase.results.map((r) => [r.id, r]));
      for (const ts of tsResults) {
        const py = pyById.get(ts.id);
        expect(py, `Missing scheme ${ts.id}`).toBeDefined();
        expect(ts.match_score, `Score mismatch on ${ts.id} (${ts.name})`).toBe(py!.match_score);
        expect(ts.recommendation_status, `Status mismatch on ${ts.id}`).toBe(py!.recommendation_status);
        expect(ts.is_disqualified, `Disqualification mismatch on ${ts.id}`).toBe(py!.is_disqualified);
        expect(ts.match_reasons, `Reasons mismatch on ${ts.id}`).toEqual(py!.match_reasons);
        expect(ts.potential_concerns, `Concerns mismatch on ${ts.id}`).toEqual(py!.potential_concerns);
        expect(ts.checklist, `Checklist mismatch on ${ts.id}`).toEqual(py!.checklist);
      }
    });
  }
});
