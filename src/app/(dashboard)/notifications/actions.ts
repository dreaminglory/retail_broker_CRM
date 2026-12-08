"use server";

import { NotificationService } from '@/domain/notifications/in-app/service';
import type { BellItem } from '@/domain/notifications/in-app/types';
import { markGroupReadSchema, markReadSchema } from '@/domain/notifications/in-app/validation';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';

type Bell = { items: BellItem[]; unread: number };

/** The bell's lines and fresh count, read when it opens (spec app-polish rule 15). */
export async function listNotificationsAction(): Promise<ActionResult<Bell>> {
  try {
    const ctx = await getAuthContext();
    const service = new NotificationService(ctx.supabase);
    // List first: it marks rows of deleted records read, so the count after it is right.
    const items = await service.listForUser(ctx.userId, ctx.agencyId);
    return { success: true, data: { items, unread: await service.unreadCount(ctx.userId, ctx.agencyId) } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Marks the caller's rows read (RLS: own rows, `read_at` only) and returns the new count. */
export async function markNotificationsReadAction(ids: string[]): Promise<ActionResult<number>> {
  try {
    const parsed = markReadSchema.safeParse(ids);
    if (!parsed.success) return toActionError(parsed.error);
    const ctx = await getAuthContext();
    const service = new NotificationService(ctx.supabase);
    await service.markRead(ctx.userId, ctx.agencyId, parsed.data);
    return { success: true, data: await service.unreadCount(ctx.userId, ctx.agencyId) };
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Marks a grouped line read by its span (kind, actor, time), so rows past the ones the bell read
 * are cleared too. RLS and the user filter keep it to the caller's own rows.
 */
export async function markNotificationGroupReadAction(span: unknown): Promise<ActionResult<number>> {
  try {
    const parsed = markGroupReadSchema.safeParse(span);
    if (!parsed.success) return toActionError(parsed.error);
    const ctx = await getAuthContext();
    const service = new NotificationService(ctx.supabase);
    await service.markGroupRead(ctx.userId, ctx.agencyId, parsed.data);
    return { success: true, data: await service.unreadCount(ctx.userId, ctx.agencyId) };
  } catch (error) {
    return toActionError(error);
  }
}

/** Marks every unread row of the caller read ("Маркирай всички като прочетени"). */
export async function markAllNotificationsReadAction(): Promise<ActionResult<number>> {
  try {
    const ctx = await getAuthContext();
    await new NotificationService(ctx.supabase).markAllRead(ctx.userId, ctx.agencyId);
    return { success: true, data: 0 };
  } catch (error) {
    return toActionError(error);
  }
}
