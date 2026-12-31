// =============================================================================
// FULCRUM-INDIA 3.0 — Cloudflare Cron Scheduled Trigger
// Executes daily mentor inactivity scanning (03:00 UTC Cron Trigger) directly
// without unnecessary Queue boilerplate.
// =============================================================================

import type { WorkerEnv } from "../lib/env";
import { logAudit } from "../lib/errors";
import { createAdminClient } from "../lib/supabase";
import { runCaseloadInactivityScan } from "../services/inactivity.service";

export async function handleScheduledTrigger(
  controller: ScheduledController,
  env: WorkerEnv
): Promise<void> {
  const runKey = `cron:inactivity:${new Date(controller.scheduledTime).toISOString().slice(0, 13)}`;
  logAudit("info", "cron", "inactivity_trigger_started", {
    cron: controller.cron,
    idempotencyKey: runKey,
  });

  const adminClient = createAdminClient(env);
  const alerts = await runCaseloadInactivityScan(adminClient);
  logAudit("info", "cron", "inactivity_scan_completed", {
    idempotencyKey: runKey,
    alertsCreated: alerts.length,
  });
}
