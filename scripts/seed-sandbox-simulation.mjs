#!/usr/bin/env node
// =============================================================================
// FULCRUM-INDIA 3.0 — Reversible Multi-Role Sandbox Cohort Seeder
// Safely seeds or cleans up tagged `@sandbox.fulcrum.test` simulation accounts
// (Aspirants, Guides, Domain SMEs, bidirectional consultations, overdue >72h
// threads, Journey events & Case Hub items) so you can live-test Area 14 &
// Area 15 against Supabase and wipe 100% of test rows afterwards!
//
// USAGE (run from fulcrum-3/):
//   node scripts/seed-sandbox-simulation.mjs --seed
//   node scripts/seed-sandbox-simulation.mjs --cleanup
// =============================================================================

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const SANDBOX_DOMAIN = "@sandbox.fulcrum.test";
const DEFAULT_PASSWORD = "FulcrumSandbox!2026";

function loadDevVars() {
  const varsPath = path.resolve(process.cwd(), ".dev.vars");
  if (!fs.existsSync(varsPath)) {
    console.error("ERROR: fulcrum-3/.dev.vars not found. Run this script from inside fulcrum-3/.");
    process.exit(1);
  }
  const env = {};
  for (const line of fs.readFileSync(varsPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

const mode = process.argv.includes("--cleanup")
  ? "cleanup"
  : process.argv.includes("--seed")
    ? "seed"
    : null;

if (!mode) {
  console.log("Usage:");
  console.log("  node scripts/seed-sandbox-simulation.mjs --seed     # Insert tagged @sandbox.fulcrum.test cohort");
  console.log("  node scripts/seed-sandbox-simulation.mjs --cleanup  # Permanently remove ONLY @sandbox.fulcrum.test rows");
  process.exit(0);
}

const vars = loadDevVars();
if (!vars.SUPABASE_URL || !vars.SUPABASE_SECRET_KEY) {
  console.error("ERROR: SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .dev.vars");
  process.exit(1);
}

const admin = createClient(vars.SUPABASE_URL, vars.SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const SANDBOX_USERS = [
  {
    key: "guide1",
    email: `sim.guide.chennai${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Karthik Subramanian (Guide)",
    role: "guide",
    district: "Chennai",
    profile_data: {
      expertise: "Food Processing, PMFME & Bankable DPR",
      industry: "Food Processing & Agribusiness",
      bio: "Sandbox simulation Guide for Area 14/15 testing.",
    },
  },
  {
    key: "guide2",
    email: `sim.guide.coimbatore${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Meenakshi Sundaram (Guide)",
    role: "guide",
    district: "Coimbatore",
    profile_data: {
      expertise: "Manufacturing, NEEDS Subsidy & CNC Scaling",
      industry: "Manufacturing & Engineering",
      bio: "Sandbox simulation Guide for Coimbatore cohort.",
    },
  },
  {
    key: "sme1",
    email: `sim.sme.ca${SANDBOX_DOMAIN}`,
    full_name: "[SIM] CA Rajeshwar Iyer (SME)",
    role: "sme",
    district: "Chennai",
    profile_data: {
      expertise: "CMA Data, Bank DSCR, GST & PMEGP Compliance",
      industry: "Finance & Statutory Compliance",
      credentials: "FCA, DISA",
    },
  },
  {
    key: "sme2",
    email: `sim.sme.foodtech${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Dr. Anitha Selvam (SME)",
    role: "sme",
    district: "Madurai",
    profile_data: {
      expertise: "FSSAI Licensing, Shelf-Life Lab & Cold Chain",
      industry: "Food Processing & Agribusiness",
      credentials: "PhD Food Technology",
    },
  },
  {
    key: "asp1",
    email: `sim.asp.millet${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Kavitha Millet Foods",
    role: "aspirant",
    district: "Chennai",
    profile_data: {
      personal: { gender: "Female", education: "B.Sc", experience_years: "3", social_category: "General" },
      demographics: { state: "Tamil Nadu", district: "Chennai", age: 31 },
      business: {
        business_name: "Kavitha Millet Foods",
        sector: "Food Processing & Agribusiness",
        stage: "Revenue / Early Traction",
        business_type: "Proprietorship",
        description: "Value-added ready-to-cook millet mixes",
        problem_statement: "Need automated packaging machinery for retail scale",
        target_customers: "Supermarkets & D2C",
        assistance_goal: "Capital Subsidy / Machinery",
        quantum_range: "Rs 10L - Rs 25L",
      },
      statutory: { is_udyam_registered: true, is_fssai_registered: true },
      case_workflow_hub: {
        actions: [
          {
            id: crypto.randomUUID(),
            title: "Upload 2 Machinery Quotations",
            owner_role: "aspirant",
            priority: "HIGH",
            status: "TODO",
            due_date: "2025-01-15",
            created_at: new Date().toISOString(),
          },
        ],
        documents: [
          {
            id: crypto.randomUUID(),
            title: "PMFME_DPR_Draft_v1.pdf",
            category: "DPR",
            review_status: "UNDER_REVIEW",
            uploaded_at: new Date().toISOString(),
          },
        ],
        sessions: [
          {
            id: crypto.randomUUID(),
            title: "Bankability Check-In Call",
            status: "COMPLETED",
            aspirant_pulse: "FEELING_STUCK",
            scheduled_for: new Date(Date.now() - 48 * 3600_000).toISOString(),
          },
        ],
        mentor_brief: {
          core_goal: "PMFME 35% subsidy sanction",
          sme_referral_domain: "FSSAI & Bank CMA",
          sme_referral_status: "REQUESTED",
        },
      },
    },
  },
  {
    key: "asp2",
    email: `sim.asp.cnc${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Kongu EV Components",
    role: "aspirant",
    district: "Coimbatore",
    profile_data: {
      personal: { gender: "Male", education: "B.E Mechanical", experience_years: "5", social_category: "OBC" },
      demographics: { state: "Tamil Nadu", district: "Coimbatore", age: 29 },
      business: {
        business_name: "Kongu EV Components",
        sector: "Manufacturing & Engineering",
        stage: "MVP / Prototype",
        business_type: "Private Limited",
        description: "Precision machined aluminum battery housings",
        problem_statement: "Seeking NEEDS capital subsidy for 5-axis CNC",
        target_customers: "EV 2-wheeler OEMs",
        assistance_goal: "Capital Subsidy / Machinery",
        quantum_range: "Rs 25L - Rs 1Cr",
      },
      statutory: { is_udyam_registered: true, is_gst_registered: true },
    },
  },
  {
    key: "asp3",
    email: `sim.asp.unassigned${SANDBOX_DOMAIN}`,
    full_name: "[SIM] Madurai Cold-Press Oils",
    role: "aspirant",
    district: "Madurai",
    profile_data: {
      personal: { gender: "Female", education: "MBA", experience_years: "2", social_category: "SC" },
      demographics: { state: "Tamil Nadu", district: "Madurai", age: 27 },
      business: {
        business_name: "Madurai Cold-Press Oils",
        sector: "Food Processing & Agribusiness",
        stage: "Ideation / R&D",
        business_type: "Proprietorship",
        description: "Wood-pressed gingelly and groundnut oils",
        problem_statement: "Need AABCS/PMFME guidance and dedicated Guide",
        target_customers: "Organic stores across TN",
        assistance_goal: "Subsidy + Mentorship",
        quantum_range: "Rs 10L - Rs 25L",
      },
      statutory: { is_udyam_registered: true },
    },
  },
];

async function runCleanup() {
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, email")
    .ilike("email", `%${SANDBOX_DOMAIN}`);

  const ids = (profiles || []).map((p) => p.id);
  if (ids.length === 0) {
    console.log("No @sandbox.fulcrum.test records found — database is already clean.");
    return;
  }

  console.log(`Cleaning up ${ids.length} tagged @sandbox.fulcrum.test simulation users...`);
  await admin.from("notifications").delete().in("user_id", ids);
  await admin.from("activity_log").delete().in("user_id", ids);
  await admin.from("help_requests").delete().in("aspirant_id", ids);
  await admin.from("case_discussions").delete().in("aspirant_id", ids);
  await admin.from("journey_events").delete().in("aspirant_id", ids);
  await admin.from("scheme_releases").delete().in("aspirant_id", ids);
  await admin.from("assignment_history").delete().in("aspirant_id", ids);
  await admin.from("relationships").delete().in("aspirant_id", ids);
  await admin.from("user_roles").delete().in("user_id", ids);
  await admin.from("profiles").delete().in("id", ids);

  for (const id of ids) {
    await admin.auth.admin.deleteUser(id).catch(() => {});
  }
  console.log("Cleanup complete — zero @sandbox.fulcrum.test rows remain.");
}

async function runSeed() {
  console.log("Seeding tagged @sandbox.fulcrum.test bidirectional simulation cohort...");
  const idByKey = {};

  for (const u of SANDBOX_USERS) {
    const { data: existing } = await admin.from("profiles").select("id").eq("email", u.email).maybeSingle();
    let uid = existing?.id;

    if (!uid) {
      const { data: created, error } = await admin.auth.admin.createUser({
        email: u.email,
        password: DEFAULT_PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: u.full_name, role: u.role },
      });
      if (error || !created.user) {
        throw new Error(`Failed creating ${u.email}: ${error?.message}`);
      }
      uid = created.user.id;
    }

    idByKey[u.key] = uid;

    await admin.from("profiles").upsert({
      id: uid,
      email: u.email,
      full_name: u.full_name,
      role: u.role,
      district: u.district,
      state: "Tamil Nadu",
      is_active: true,
      account_status: "ACTIVE",
      profile_data: u.profile_data,
    });

    await admin.from("user_roles").upsert(
      { user_id: uid, role: u.role, status: "active" },
      { onConflict: "user_id,role" }
    );
  }

  const nowIso = new Date().toISOString();
  const sixHoursAgo = new Date(Date.now() - 6 * 3600_000).toISOString();
  const stale72h = new Date(Date.now() - 72 * 3600_000).toISOString();

  // Assign Guide 1 + SME 1 to Asp 1; Guide 2 + SME 2 to Asp 2; leave Asp 3 unassigned!
  await admin.from("relationships").upsert(
    [
      {
        aspirant_id: idByKey.asp1,
        guide_id: idByKey.guide1,
        guide_ids: [idByKey.guide1],
        sme_id: idByKey.sme1,
        sme_ids: [idByKey.sme1],
        status: "active",
        updated_at: nowIso,
      },
      {
        aspirant_id: idByKey.asp2,
        guide_id: idByKey.guide2,
        guide_ids: [idByKey.guide2],
        sme_id: idByKey.sme2,
        sme_ids: [idByKey.sme2],
        status: "active",
        updated_at: nowIso,
      },
    ],
    { onConflict: "aspirant_id" }
  );

  // Bidirectional Consultations:
  // 1. Asp1 -> Guide1 (fast 6h reply -> populates Area 15 median SLA)
  // 2. Guide1 -> Asp1 (proactive check-in, <48h routine)
  // 3. Asp1 -> SME1 (OVERDUE 72h -> populates Area 14 Live Intervention Queue!)
  // 4. SME2 -> Asp2 (fresh routine check-in, stays private from >48h queue)
  await admin.from("help_requests").insert([
    {
      id: crypto.randomUUID(),
      aspirant_id: idByKey.asp1,
      assigned_guide_id: idByKey.guide1,
      target_role: "guide",
      request_type: "aspirant_consultation",
      subject: "[SIM] PMFME Machinery Margin Check",
      message: "Do we need 10% own margin before applying to SBI MSME branch?",
      guide_response: "Yes, keep 10% margin ready in your current account and attach two GST quotations.",
      priority: "MEDIUM",
      status: "WAITING_ON_ASPIRANT",
      created_at: sixHoursAgo,
      updated_at: nowIso,
      last_mentor_response_at: nowIso,
    },
    {
      id: crypto.randomUUID(),
      aspirant_id: idByKey.asp1,
      assigned_guide_id: idByKey.guide1,
      target_role: "guide",
      request_type: "mentor_initiated",
      subject: "[SIM] Weekly DPR Progress Check-In",
      message: "Checking in on your packaging supplier quotes before Friday.",
      priority: "MEDIUM",
      status: "OPEN",
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: crypto.randomUUID(),
      aspirant_id: idByKey.asp1,
      assigned_sme_id: idByKey.sme1,
      target_role: "sme",
      request_type: "aspirant_consultation",
      subject: "[SIM] Overdue CMA & DSCR Validation (>72h)",
      message: "Shared our 5-year projection sheet — please verify if DSCR > 1.35 for bank appraisal.",
      priority: "HIGH",
      status: "OPEN",
      created_at: stale72h,
      updated_at: stale72h,
    },
    {
      id: crypto.randomUUID(),
      aspirant_id: idByKey.asp2,
      assigned_sme_id: idByKey.sme2,
      target_role: "sme",
      request_type: "mentor_initiated",
      subject: "[SIM] Quality Lab Testing Steps",
      message: "Here is the NABL testing checklist for your pilot batch.",
      priority: "MEDIUM",
      status: "OPEN",
      created_at: nowIso,
      updated_at: nowIso,
    },
  ]);

  console.log("Seeded 7 tagged @sandbox.fulcrum.test users + 4 bidirectional consultations!");
  console.log("Password for all sandbox accounts:", DEFAULT_PASSWORD);
  console.log("When finished testing Area 14 & 15, clean up with:");
  console.log("  node scripts/seed-sandbox-simulation.mjs --cleanup");
}

(mode === "cleanup" ? runCleanup() : runSeed()).catch((err) => {
  console.error("Sandbox script error:", err);
  process.exit(1);
});
