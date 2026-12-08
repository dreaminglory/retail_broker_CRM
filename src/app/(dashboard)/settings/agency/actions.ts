"use server";

import { revalidatePath } from 'next/cache';
import { AgencyProfileService, agencyProfileSchema } from '@/domain/agencies/profile';
import { getAuthContext, requireRole, toActionError, type ActionResult } from '@/lib/actions';

/**
 * Saves the agency's name, timezone and logo (FR-SET-07, AD-078). Owner only: the role is checked
 * here and again by `update_agency_profile`. The logo was uploaded by the browser first; this
 * saves its path and removes the file it replaces.
 */
export async function updateAgencyProfileAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, ['owner']);
    const parsed = agencyProfileSchema(ctx.agencyId).safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);

    await new AgencyProfileService(ctx.supabase).update(ctx.agencyId, parsed.data);

    // The sidebar's name and logo come from the dashboard layout; the timezone moves "today".
    revalidatePath('/', 'layout');
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
