// =============================================================================
// FULCRUM-INDIA 3.0 — Actionable Deep-Linked Notifications Center
// Groups Today vs Earlier, supports mark-read on click with direct navigation.
// =============================================================================

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Bell, Check, CheckCheck } from "lucide-react";
import { formatDateSeparator, formatRelativeTime, resolveNotificationLink } from "@shared/domain/consultation-thread";
import type { NotificationRow } from "@shared/types/database";
import { api } from "../../lib/api";
import { useAuth } from "../../hooks/useAuth";
import { Badge, Button, Card, CardContent, EmptyState, Skeleton } from "../../components/ui/primitives";
import { useToast } from "../../components/ui/toast";

export function NotificationsPage() {
  const { activeWorkspace } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data: items = [], isLoading } = useQuery<NotificationRow[]>({
    queryKey: ["notifications", activeWorkspace, unreadOnly],
    queryFn: () => api.get(`/notifications?workspace=${activeWorkspace}&unreadOnly=${unreadOnly}`),
  });

  const unreadCount = useMemo(() => items.filter((n) => !n.is_read).length, [items]);

  const grouped = useMemo(() => {
    const map = new Map<string, NotificationRow[]>();
    for (const item of items) {
      const label = formatDateSeparator(item.created_at);
      const list = map.get(label) || [];
      list.push(item);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [items]);

  const handleMarkRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`);
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const handleOpenNotification = async (n: NotificationRow) => {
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

  const handleMarkAll = async () => {
    await api.post("/notifications/read-all");
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    toast({ type: "success", title: "All notifications marked read" });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button size="sm" variant={!unreadOnly ? "primary" : "outline"} onClick={() => setUnreadOnly(false)}>
            All ({activeWorkspace.toUpperCase()})
          </Button>
          <Button size="sm" variant={unreadOnly ? "primary" : "outline"} onClick={() => setUnreadOnly(true)}>
            Unread {unreadCount > 0 ? `(${unreadCount})` : ""}
          </Button>
        </div>
        {unreadCount > 0 && (
          <Button size="sm" variant="outline" onClick={() => void handleMarkAll()}>
            <CheckCheck className="h-4 w-4" /> Mark All Read
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title="All Caught Up"
          description={`No ${unreadOnly ? "unread " : ""}notifications in your ${activeWorkspace} workspace.`}
        />
      ) : (
        <div className="space-y-5">
          {grouped.map(([dateLabel, groupItems]) => (
            <div key={dateLabel} className="space-y-2">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {dateLabel}
              </div>
              {groupItems.map((n) => (
                <Card
                  key={n.id}
                  className={
                    n.is_read
                      ? "opacity-80 hover:opacity-100 transition-opacity"
                      : "border-primary/35 bg-primary/[0.03]"
                  }
                >
                  <CardContent className="flex items-start justify-between gap-4 p-4">
                    <button
                      type="button"
                      onClick={() => void handleOpenNotification(n)}
                      className="min-w-0 flex-1 text-left group cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {!n.is_read && <span className="h-2 w-2 rounded-full bg-primary shrink-0" />}
                        <h4 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                          {n.title}
                        </h4>
                        <Badge variant="default">{n.notification_type.replace(/_/g, " ")}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{n.message}</p>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{formatRelativeTime(n.created_at)}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-primary">
                          Open <ArrowRight className="h-3 w-3" />
                        </span>
                      </div>
                    </button>
                    {!n.is_read && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Mark read"
                        aria-label="Mark notification read"
                        onClick={() => void handleMarkRead(n.id)}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
