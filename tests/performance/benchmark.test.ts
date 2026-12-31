// =============================================================================
// FULCRUM-INDIA 3.0 — Performance & Concurrency Benchmark Suite
// Benchmarks real execution latency for:
// 1. 3-Stage Deterministic Scheme Matching across all 179 canonical schemes
// 2. Concurrent Worker HTTP API requests (50 concurrent requests)
// =============================================================================

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { matchAspirantSchemesIntelligent } from "@shared/domain/scheme-matching";
import { app } from "@worker/index";
import type { ProfileRow, SchemeRow } from "@shared/types/database";

const schemes = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "../seed/canonical_179_schemes.json"), "utf-8")
) as SchemeRow[];

describe("Performance & Concurrency Benchmarks", () => {
  it("evaluates 179 schemes deterministically under 50ms p95 per founder profile", () => {
    const profile: Partial<ProfileRow> = {
      id: "bench-asp-1",
      full_name: "Benchmark Founder",
      state: "Tamil Nadu",
      district: "Madurai",
      profile_data: {
        personal: { gender: "Female" },
        business: {
          business_name: "Madurai Organics",
          sector: "Food Processing & Agribusiness",
          stage: "Pre-Seed / Seed",
          business_type: "Manufacturing",
          description: "Organic millet snacks and grain processing",
        },
        demographics: {
          state: "Tamil Nadu",
          district: "Madurai",
          is_women_led: true,
          women_equity_pct: 60,
          founder_category: "OBC",
          is_udyam_registered: true,
        },
        assistance_need: {
          assistance_goal: "Capital Grant / Seed Subsidy",
          quantum_range: "SMALL (₹5 Lakhs – ₹25 Lakhs)",
        },
      },
    };

    // Warmup
    matchAspirantSchemesIntelligent(profile, schemes, null, 50);

    const iterations = 50;
    const durations: number[] = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      const res = matchAspirantSchemesIntelligent(profile, schemes, null, 50);
      durations.push(performance.now() - t0);
      expect(res.length).toBeGreaterThan(0);
    }

    durations.sort((a, b) => a - b);
    const p50 = durations[Math.floor(iterations * 0.5)];
    const p95 = durations[Math.floor(iterations * 0.95)];
    console.log(`[Benchmark] Scheme matching (179 schemes × ${iterations} runs): p50=${p50.toFixed(2)}ms, p95=${p95.toFixed(2)}ms`);
    expect(p95).toBeLessThan(50);
  });

  it("handles 50 concurrent stateless Worker API requests with zero errors", async () => {
    const t0 = performance.now();
    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, idx) =>
        app.request(idx % 2 === 0 ? "/api/v1/health" : "/api/v1/auth/me")
      )
    );
    const elapsed = performance.now() - t0;
    console.log(`[Benchmark] 50 concurrent Hono Worker API requests completed in ${elapsed.toFixed(2)}ms`);

    responses.forEach((r, idx) => {
      expect(r.status).toBe(idx % 2 === 0 ? 200 : 401);
    });
    expect(elapsed).toBeLessThan(1500);
  });
});
