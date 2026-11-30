"use server";

/** Viewings (spec: property-deals, AD-073). Shown on the deal, the property and Today. */

import { revalidatePath } from 'next/cache';
import { ViewingService } from '@/domain/viewings/service';
import { viewingSchemas } from '@/domain/viewings/validation';
import { getAgencySettings } from '@/domain/agencies/settings';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';

function revalidateViewing(viewing: { opportunity_id: string; property_id: string }) {
  revalidatePath('/today');
  revalidatePath(`/opportunities/${viewing.opportunity_id}`);
  revalidatePath(`/properties/${viewing.property_id}`);
}

/** Parses the attendees the dialog posts as JSON; anything else is no attendees (the RPC adds the client). */
function attendeesFrom(value: FormDataEntryValue | null): unknown {
  if (typeof value !== 'string' || value === '') return [];
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Schedules a viewing: the link, the task, the viewing and its attendees in one RPC (FR-VIE-01). */
export async function scheduleViewingAction(_prevState: ActionResult<{ id: string }>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getAuthContext();
    const { timezone } = await getAgencySettings(ctx.agencyId);

    const parsed = viewingSchemas(timezone).schedule.safeParse({
      opportunity_id: formData.get('opportunity_id'),
      property_id: formData.get('property_id') || undefined,
      title: formData.get('title') ?? '',
      scheduled_at: formData.get('scheduled_at') ?? '',
      duration_minutes: formData.get('duration_minutes') || undefined,
      assigned_to: formData.get('assigned_to') || ctx.userId,
      attendees: attendeesFrom(formData.get('attendees')),
    });
    if (!parsed.success) return toActionError(parsed.error);

    const { viewingId } = await new ViewingService(ctx.supabase, { timezone }).scheduleParsed(ctx.agencyId, parsed.data);
    revalidateViewing(parsed.data);
    return { success: true, data: { id: viewingId } };
  } catch (error) {
    return toActionError(error);
  }
}
