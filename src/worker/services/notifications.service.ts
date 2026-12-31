// =============================================================================
// FULCRUM-INDIA 3.0 — Notifications Service (Workspace-Aware & Relationship-Gated)
// Behavioral parity with services/notifications.py
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { filterNotificationsByWorkspace, inferNotificationWorkspace } from "@shared/domain/profile-completion";
import type { NotificationRow } from "@shared/types/database";
import { AppError, logAudit } from "../lib/errors";
import { SOLE_ADMIN_EMAIL } from "@shared/constants/taxonomy";

function parseIdArray(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Verifies relationship-based notification authorization.
 * Blocks arbitrary cross-user notification injection.
 */
export async function isNotificationAllowed(
  adminClient: SupabaseClient,
  actorId: string | null | undefined,
  targetUserId: string,
  soleAdminEmail = SOLE_ADMIN_EMAIL
): Promise<boolean> {
  if (!actorId || actorId === targetUserId) return true;

  const { data: profiles } = await adminClient
    .from("profiles")
    .select("id, email, role")
    .in("id", [actorId, targetUserId]);

  const actorProf = profiles?.find((p) => p.id === actorId);
  const targetProf = profiles?.find((p) => p.id === targetUserId);
  if (!actorProf || !targetProf) return false;

  const soleEmail = soleAdminEmail.toLowerCase();
  if (String(actorProf.email || "").toLowerCase() === soleEmail && actorProf.role === "admin") return true;
  if (String(targetProf.email || "").toLowerCase() === soleEmail && targetProf.role === "admin") return true;

  // Check relationships in both directions (aspirant -> mentor, mentor -> aspirant)
  const { data: rels } = await adminClient
    .from("relationships")
    .select("aspirant_id, guide_id, guide_ids, sme_id, sme_ids, status")
    .in("aspirant_id", [actorId, targetUserId])
    .eq("status", "active");

  for (const r of rels || []) {
    const gIds = new Set<string>(parseIdArray(r.guide_ids));
    if (r.guide_id) gIds.add(String(r.guide_id));
    const sIds = new Set<string>(parseIdArray(r.sme_ids));
    if (r.sme_id) sIds.add(String(r.sme_id));

    if (r.aspirant_id === actorId && (gIds.has(targetUserId) || sIds.has(targetUserId))) return true;
    if (r.aspirant_id === targetUserId && (gIds.has(actorId) || sIds.has(actorId))) return true;
  }

  return false;
}

export async function createNotification(
  adminClient: SupabaseClient,
  params: {
    userId: string;
    title: string;
    message: string;
    notificationType: string;
    actorId?: string | null;
    link?: string | null;
    skipAuthCheck?: boolean;
  }
): Promise<NotificationRow | null> {
  if (!params.userId || !params.title) return null;

  if (!params.skipAuthCheck) {
    const allowed = await isNotificationAllowed(adminClient, params.actorId, params.userId);
    if (!allowed) {
      logAudit("warn", "notifications", "blocked_unauthorized_notification", {
        actorId: params.actorId ?? null,
        targetUserId: params.userId,
        type: params.notificationType,
      });
      throw new AppError(403, "NOTIFICATION_UNAUTHORIZED", "Notification recipient is not in an authorized relationship with the sender.");
    }
  }

  const record = {
    id: crypto.randomUUID(),
    user_id: params.userId,
    actor_id: params.actorId ?? null,
    title: params.title.trim(),
    message: (params.message || "").trim(),
    notification_type: params.notificationType,
    link: params.link ?? null,
    is_read: false,
    created_at: new Date().toISOString(),
  };

  const { data, error } = await adminClient.from("notifications").insert(record).select("*").single();
  if (error) {
    logAudit("error", "notifications", "insert_failed", { error: error.message, userId: params.userId });
    return null;
  }
  return data as NotificationRow;
}

export async function listNotifications(
  client: SupabaseClient,
  userId: string,
  options: { unreadOnly?: boolean; workspace?: string | null; limit?: number } = {}
): Promise<NotificationRow[]> {
  let q = client
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 100);

  if (options.unreadOnly) q = q.eq("is_read", false);
  const { data } = await q;
  const rows = ((data || []) as NotificationRow[]).map((n) => ({
    ...n,
    workspace: inferNotificationWorkspace(n),
  }));
  return options.workspace ? filterNotificationsByWorkspace(rows, options.workspace) : rows;
}

export async function markNotificationRead(
  client: SupabaseClient,
  userId: string,
  notificationId: string
): Promise<boolean> {
  const { data, error } = await client
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId)
    .eq("user_id", userId)
    .select("id");
  return !error && Boolean(data && data.length > 0);
}

export async function markAllNotificationsRead(
  client: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { error } = await client
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  return !error;
}
