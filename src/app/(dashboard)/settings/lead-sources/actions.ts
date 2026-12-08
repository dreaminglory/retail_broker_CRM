"use server";

import { revalidatePath } from 'next/cache';
import { LeadSourceService } from '@/domain/lead-sources/service';
import {
  createLeadSourceSchema,
  reorderLeadSourcesSchema,
  updateLeadSourceSchema,
  type ReorderLeadSourcesInput,
} from '@/domain/lead-sources/validation';
import { CONFIG_ROLES, getAuthContext, requireRole, toActionError, type ActionResult } from '@/lib/actions';

export type { ActionResult };

// ── Actions ───────────────────────────────────────────────────────────────────

export async function createLeadSourceAction(
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const { supabase, agencyId } = ctx;

    const raw = {
      name: formData.get('name'),
      channel: formData.get('channel'),
      sort_order: formData.get('sort_order') ? Number(formData.get('sort_order')) : undefined,
    };

    const parsed = createLeadSourceSchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new LeadSourceService(supabase);
    await service.create(agencyId, parsed.data);

    revalidatePath('/settings/lead-sources');
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function updateLeadSourceAction(
  id: string,
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const { supabase, agencyId } = ctx;

    const raw = {
      name: formData.get('name') ?? undefined,
      channel: formData.get('channel') ?? undefined,
      sort_order: formData.get('sort_order') ? Number(formData.get('sort_order')) : undefined,
      is_active: formData.get('is_active') === 'true' ? true : formData.get('is_active') === 'false' ? false : undefined,
    };

    const parsed = updateLeadSourceSchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new LeadSourceService(supabase);
    await service.update(id, agencyId, parsed.data);

    revalidatePath('/settings/lead-sources');
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function deactivateLeadSourceAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const { supabase, agencyId } = ctx;
    const service = new LeadSourceService(supabase);
    await service.deactivate(id, agencyId);
    revalidatePath('/settings/lead-sources');
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/** FR-SRC-03: saves the whole order at once; called with plain data, not FormData. */
export async function reorderLeadSourcesAction(
  sources: ReorderLeadSourcesInput['sources']
): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const { supabase, agencyId } = ctx;

    const parsed = reorderLeadSourcesSchema.safeParse({ sources });
    if (!parsed.success) return toActionError(parsed.error);

    await new LeadSourceService(supabase).reorder(agencyId, parsed.data);

    revalidatePath('/settings/lead-sources');
    revalidatePath('/inquiries');
    revalidatePath('/opportunities');
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}
