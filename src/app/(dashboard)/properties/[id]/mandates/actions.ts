"use server";

/** Mandates (spec: property-deals, AD-075): the agency's contract on a listing, from the property page. */

import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { MandateService } from '@/domain/mandates/service';
import { OfferService } from '@/domain/offers/service';
import { endMandateSchema, saveMandateSchema } from '@/domain/mandates/validation';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';
import type { SupabaseClient } from '@supabase/supabase-js';

/** The property, Today (the reminder) and the seller deals whose subject the property is (the reminder sits on one). */
async function revalidateMandate(db: SupabaseClient, agencyId: string, propertyId: string) {
  revalidatePath(`/properties/${propertyId}`);
  revalidatePath('/today');
  for (const dealId of await new OfferService(db).subjectDealIds(propertyId, agencyId)) revalidatePath(`/opportunities/${dealId}`);
}

/** Add, edit or renew (`renew`) a listing's mandate from the mandate dialog (FR-MAN-01, FR-MAN-02). */
export async function saveMandateAction(_prevState: ActionResult<{ id: string }>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getAuthContext();
    const parsed = saveMandateSchema.safeParse({
      listing_id: formData.get('listing_id'),
      mandate_id: formData.get('mandate_id') || null,
      renew: formData.get('renew') === 'true',
      kind: formData.get('kind'),
      starts_on: formData.get('starts_on') ?? '',
      expires_on: formData.get('expires_on') || null,
      signed_with: formData.get('signed_with') || null,
      notes: formData.get('notes') || null,
    });
    if (!parsed.success) return toActionError(parsed.error);

    const t = await getTranslations('Mandates');
    const mandate = await new MandateService(ctx.supabase).save(ctx.agencyId, parsed.data, (code) => t('reminderTitle', { code }));
    await revalidateMandate(ctx.supabase, ctx.agencyId, mandate.property_id);
    return { success: true, data: { id: mandate.id } };
  } catch (error) {
    return toActionError(error);
  }
}

/** End the open mandate today; its reminder is cancelled. */
export async function endMandateAction(mandateId: string): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    const parsed = endMandateSchema.safeParse({ mandate_id: mandateId });
    if (!parsed.success) return toActionError(parsed.error);

    const mandate = await new MandateService(ctx.supabase).end(ctx.agencyId, parsed.data);
    await revalidateMandate(ctx.supabase, ctx.agencyId, mandate.property_id);
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
