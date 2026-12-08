"use server";

import { RecentViewService } from '@/domain/recent-views/service';
import { recordViewSchema } from '@/domain/recent-views/validation';
import type { RecentItem } from '@/domain/recent-views/types';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';

/**
 * Records that the user opened a contact, deal, property or inquiry and returns the sidebar's
 * fresh "Последно отворени" (FR-SHL-02, AD-077). Called after paint from the detail pages and
 * never awaited by them; it never throws, so a failed write leaves the page alone.
 */
export async function recordViewAction(type: string, id: string): Promise<ActionResult<RecentItem[]>> {
  try {
    const parsed = recordViewSchema.safeParse({ type, id });
    if (!parsed.success) return toActionError(parsed.error);
    const ctx = await getAuthContext();
    const service = new RecentViewService(ctx.supabase);
    await service.record(parsed.data.type, parsed.data.id);
    return { success: true, data: await service.list(ctx.userId, ctx.agencyId) };
  } catch (error) {
    return toActionError(error);
  }
}
