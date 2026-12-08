"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  listNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationGroupReadAction,
  markNotificationsReadAction,
} from "@/app/(dashboard)/notifications/actions";
import type { BellItem } from "@/domain/notifications/in-app/types";
import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import { cn } from "@/lib/utils";

/** "9+" above nine (spec app-polish rule 13). */
function badge(count: number): string {
  return count > 9 ? "9+" : String(count);
}

/**
 * The header bell (FR-NTF-05): the unread count from the layout, the list loaded when it opens
 * (rule 15, no live updates), a row opens its record and marks its rows read.
 */
export function NotificationBell({ unread }: { unread: number }) {
  const t = useTranslations("Notifications");
  const ago = useRelativeTime();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BellItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  // The count follows the layout's on each page load, and the server's answers in between.
  const [seenUnread, setSeenUnread] = useState(unread);
  const [count, setCount] = useState(unread);
  if (unread !== seenUnread) {
    setSeenUnread(unread);
    setCount(unread);
  }

  function load() {
    startTransition(async () => {
      const result = await listNotificationsAction();
      if (result.success) {
        setItems(result.data.items);
        setCount(result.data.unread);
        setFailed(false);
      } else {
        setFailed(true);
      }
    });
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) load();
  }

  function read(item: BellItem) {
    setOpen(false);
    if (!item.unread) return;
    setItems((current) => current?.map((candidate) => (candidate === item ? { ...candidate, unread: false } : candidate)) ?? null);
    setCount((current) => Math.max(0, current - (item.group ? item.count : item.ids.length)));
    const marked = item.group ? markNotificationGroupReadAction(item.group) : markNotificationsReadAction(item.ids);
    void marked.then((result) => {
      if (result.success) setCount(result.data);
    });
  }

  function readAll() {
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (!result.success) {
        toast.error(t("markFailed"));
        return;
      }
      setCount(0);
      setItems((current) => current?.map((item) => ({ ...item, unread: false })) ?? null);
    });
  }

  function text(item: BellItem): string {
    const actor = item.actorName || t("someone");
    if (item.title === null) return t(`groups.${item.kind}`, { actor, count: item.count });
    return t(`kinds.${item.kind}`, { actor, title: item.title || t("unknownCaller") });
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={count > 0 ? t("openWithCount", { count }) : t("open")}
        className="relative flex size-9 items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Bell className="size-4" aria-hidden />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none tabular-nums text-destructive-foreground"
          >
            {badge(count)}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-body-strong text-ink">{t("title")}</h2>
          {count > 0 && (
            <button
              type="button"
              onClick={readAll}
              disabled={pending}
              className="text-small font-medium text-primary hover:underline disabled:opacity-60"
            >
              {t("markAll")}
            </button>
          )}
        </div>
        {items === null ? (
          <p className="px-4 py-6 text-center text-small text-muted-foreground">{failed ? t("loadFailed") : t("loading")}</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-body text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className={cn("max-h-[28rem] divide-y divide-border overflow-y-auto", pending && "opacity-70")}>
            {items.map((item) => (
              <li key={item.ids[0]}>
                <Link
                  href={item.href}
                  onClick={() => read(item)}
                  className={cn("flex gap-3 px-4 py-3 hover:bg-muted", item.unread && "bg-info-soft")}
                >
                  <span className="mt-1.5 flex size-2 shrink-0 items-center justify-center">
                    {item.unread && (
                      <span className="size-2 rounded-full bg-primary">
                        <span className="sr-only">{t("unread")}</span>
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-body text-ink", item.unread && "font-medium")}>{text(item)}</span>
                    <span className="block text-small text-muted-foreground">{ago(item.createdAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
