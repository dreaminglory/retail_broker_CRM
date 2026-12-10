"use server";

import { revalidatePath } from 'next/cache';
import { OpportunityService } from '@/domain/opportunities/service';
import {
  createOpportunitySchema,
  updateOpportunitySchema,
  closeOpportunitySchema,
  moveOpportunityStageSchema,
  addParticipantSchema,
  bulkUpdateSchema,
  type BulkUpdateResult,
} from '@/domain/opportunities/validation';
import {
  CONFIG_ROLES,
  getAuthContext,
  requireRole,
  toActionError,
  type ActionResult,
  type AuthContext,
} from '@/lib/actions';
import { DomainError } from '@/lib/errors';
import { hasRole } from '@/lib/roles';
import { getAgencySettings } from '@/domain/agencies/settings';

export type { ActionResult };

// ── Opportunity actions ───────────────────────────────────────────────────────

export async function createOpportunityAction(
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const { supabase, userId, agencyId } = await getAuthContext();

    const settings = await getAgencySettings(agencyId);

    const raw = {
      title: formData.get('title'),
      type: formData.get('type'),
      stage_id: formData.get('stage_id'),
      source_id: formData.get('source_id') || null,
      inquiry_id: formData.get('inquiry_id') || null,
      primary_contact_id: formData.get('primary_contact_id') || null,
      assigned_to: formData.get('assigned_to') || null,
      temperature: formData.get('temperature') || undefined,
      expected_value: formData.get('expected_value') ? Number(formData.get('expected_value')) : null,
      currency: formData.get('currency') || settings.default_currency,
      notes: formData.get('notes') || null,
    };

    const parsed = createOpportunitySchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OpportunityService(supabase);
    const opportunity = await service.create(agencyId, userId, parsed.data);

    revalidatePath('/opportunities');
    return { success: true, data: { id: opportunity.id } };
  } catch (error) { return toActionError(error); }
}

export async function updateOpportunityAction(
  id: string,
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult> {
  try {
    const { supabase, agencyId } = await getAuthContext();

    const settings = await getAgencySettings(agencyId);

    const raw = {
      title: formData.get('title'),
      type: formData.get('type'),
      stage_id: formData.get('stage_id'),
      source_id: formData.get('source_id') || null,
      inquiry_id: formData.get('inquiry_id') || null,
      primary_contact_id: formData.get('primary_contact_id') || null,
      assigned_to: formData.get('assigned_to') || null,
      temperature: formData.get('temperature') || undefined,
      expected_value: formData.get('expected_value') ? Number(formData.get('expected_value')) : null,
      currency: formData.get('currency') || settings.default_currency,
      notes: formData.get('notes') || null,
    };

    const parsed = updateOpportunitySchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OpportunityService(supabase);
    await service.update(id, agencyId, parsed.data);

    revalidatePath('/opportunities');
    revalidatePath(`/opportunities/${id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/** Changes only the stage — thin wrapper used by stage-select dropdowns. */
export async function changeOpportunityStageAction(
  id: string,
  stageId: string
): Promise<ActionResult> {
  try {
    const { supabase, agencyId } = await getAuthContext();
    const service = new OpportunityService(supabase);
    await service.update(id, agencyId, { stage_id: stageId });
    revalidatePath('/opportunities');
    revalidatePath(`/opportunities/${id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

/**
 * The board's rights rule, also the deal page's Close (O7, founder 2026-12-10): the deal's owner or
 * an owner/manager. move_opportunity_stage checks it again; this refuses before any write.
 */
async function requireCanMove(ctx: AuthContext, opportunityId: string): Promise<void> {
  if (hasRole(ctx.role, CONFIG_ROLES)) return;
  const deal = await new OpportunityService(ctx.supabase).getById(opportunityId, ctx.agencyId);
  if (!deal) throw new DomainError('errors.not_found');
  if (deal.assigned_to !== ctx.userId) throw new DomainError('errors.board.not_owner');
}

/**
 * Moves a deal to another stage on the board. A terminal stage needs `close` with the outcome of
 * the stage's type (and a reason for lost); the deal then closes in the same step (AD-084).
 */
export async function moveOpportunityStageAction(
  input: unknown
): Promise<ActionResult<{ id: string; stage_id: string; status: string }>> {
  try {
    const ctx = await getAuthContext();
    const parsed = moveOpportunityStageSchema.safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);
    const { opportunity_id, stage_id, close } = parsed.data;

    await requireCanMove(ctx, opportunity_id);
    const moved = await new OpportunityService(ctx.supabase).moveStage(
      opportunity_id,
      ctx.agencyId,
      stage_id,
      close ?? null
    );

    revalidatePath('/opportunities');
    revalidatePath(`/opportunities/${opportunity_id}`);
    return { success: true, data: { id: moved.id, stage_id: moved.stage_id, status: moved.status } };
  } catch (error) { return toActionError(error); }
}

export async function closeOpportunityAction(
  id: string,
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    const { supabase, agencyId } = ctx;

    const raw = {
      outcome: formData.get('outcome'),
      lost_reason: formData.get('lost_reason') || null,
    };

    const parsed = closeOpportunitySchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    await requireCanMove(ctx, id);
    const service = new OpportunityService(supabase);
    await service.close(id, agencyId, parsed.data);

    revalidatePath('/opportunities');
    revalidatePath(`/opportunities/${id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function reactivateOpportunityAction(id: string): Promise<ActionResult> {
  try {
    const { supabase, agencyId } = await getAuthContext();
    const service = new OpportunityService(supabase);
    await service.reactivate(id, agencyId);
    revalidatePath('/opportunities');
    revalidatePath(`/opportunities/${id}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

// ── Participant actions ───────────────────────────────────────────────────────

export async function addParticipantAction(
  opportunityId: string,
  _prevState: ActionResult,
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const { supabase, agencyId } = await getAuthContext();

    const raw = {
      contact_id: formData.get('contact_id') || null,
      user_id: formData.get('user_id') || null,
      role: formData.get('role'),
      notes: formData.get('notes') || null,
    };

    const parsed = addParticipantSchema.safeParse(raw);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OpportunityService(supabase);
    const participant = await service.addParticipant(opportunityId, agencyId, parsed.data);

    revalidatePath(`/opportunities/${opportunityId}`);
    return { success: true, data: { id: participant.id } };
  } catch (error) { return toActionError(error); }
}

export async function removeParticipantAction(
  id: string,
  opportunityId: string
): Promise<ActionResult> {
  try {
    const { supabase, agencyId } = await getAuthContext();
    const service = new OpportunityService(supabase);
    await service.removeParticipant(id, agencyId);
    revalidatePath(`/opportunities/${opportunityId}`);
    return { success: true, data: undefined };
  } catch (error) { return toActionError(error); }
}

export async function searchOpportunitiesQuickAction(search: string) {
  if (!search || search.length < 2) return [];
  const { supabase, agencyId } = await getAuthContext();
  // The same read as the list, so a suggestion is always a deal the list then finds.
  const { rows } = await new OpportunityService(supabase).listPage(agencyId, { search, limit: 5 });
  return rows;
}

/**
 * One change on the selected deals (FR-OPP-17): `{ assigned_to }`, `{ stage_id }` or
 * `{ task: { title, task_type, due_at } }`, the due date in agency time. Owners and managers only.
 * Sends no assignment email (spec rule 14): the new owner's daily digest carries the work.
 */
export async function bulkUpdateOpportunitiesAction(
  input: unknown
): Promise<ActionResult<BulkUpdateResult>> {
  try {
    const ctx = await getAuthContext();
    requireRole(ctx, CONFIG_ROLES);
    const { timezone } = await getAgencySettings(ctx.agencyId);
    const parsed = bulkUpdateSchema(timezone).safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);

    const result = await new OpportunityService(ctx.supabase).bulkUpdate(
      ctx.agencyId,
      parsed.data.ids,
      parsed.data.change
    );

    revalidatePath('/opportunities');
    revalidatePath('/today');
    return { success: true, data: result };
  } catch (error) { return toActionError(error); }
}
