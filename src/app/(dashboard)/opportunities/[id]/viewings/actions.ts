"use server";

/** Viewings (spec: property-deals, AD-073). Shown on the deal, the property and Today. */

import { revalidatePath } from 'next/cache';
import { ViewingService } from '@/domain/viewings/service';
import { viewingSchemas, type CompleteViewingInput } from '@/domain/viewings/validation';
import { TaskService } from '@/domain/tasks/service';
import { getAgencySettings } from '@/domain/agencies/settings';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';

function revalidateViewing(viewing: { opportunity_id: string; property_id: string }) {
  revalidatePath('/today');
  revalidatePath(`/opportunities/${viewing.opportunity_id}`);
  revalidatePath(`/properties/${viewing.property_id}`);
}

/**
 * The attendees the dialog posts as JSON. No field is null (the RPC adds the client); `[]` is
 * nobody; text that isn't JSON is passed on as it is, for validation to refuse.
 */
function attendeesFrom(value: FormDataEntryValue | null): unknown {
  if (typeof value !== 'string' || value === '') return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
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

export type CompleteViewingActionInput = CompleteViewingInput & {
  /** The proposed follow-up (AD-073), or null when the broker unticked it. */
  follow_up?: { title: string; due_at: string; assigned_to?: string | null } | null;
};

/**
 * Completes the viewing of a task (FR-VIE-02, FR-VIE-03), then creates the optional follow-up.
 * The follow-up is soft (AD-014): when it fails the viewing stays completed and the result says
 * so, for a warning toast.
 */
export async function completeViewingAction(
  taskId: string,
  input: CompleteViewingActionInput,
): Promise<ActionResult<{ followUpFailed: boolean }>> {
  try {
    const ctx = await getAuthContext();
    const { timezone } = await getAgencySettings(ctx.agencyId);
    const { follow_up, ...completion } = input;

    const viewing = await new ViewingService(ctx.supabase, { timezone }).completeTask(ctx.agencyId, taskId, completion);

    let followUpFailed = false;
    if (follow_up) {
      try {
        await new TaskService(ctx.supabase, { timezone }).create(ctx.agencyId, ctx.userId, {
          title: follow_up.title,
          task_type: 'follow_up',
          due_at: follow_up.due_at,
          opportunity_id: viewing.opportunity_id,
          assigned_to: follow_up.assigned_to ?? viewing.assigned_to,
        });
      } catch {
        followUpFailed = true;
      }
    }

    revalidateViewing(viewing);
    return { success: true, data: { followUpFailed } };
  } catch (error) {
    return toActionError(error);
  }
}
