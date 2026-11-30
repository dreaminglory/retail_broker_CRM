"use server";

/** Offers (spec: property-deals, AD-074). Made on the buyer or tenant deal; shown on the property and the seller deal. */

import { revalidatePath } from 'next/cache';
import { OfferService } from '@/domain/offers/service';
import { decideOfferSchema, makeOfferSchema, recordDepositSchema, type DecideOfferInput } from '@/domain/offers/validation';
import { getAuthContext, toActionError, type ActionResult } from '@/lib/actions';

/** The buyer deal, the property and every seller deal whose subject the property is. */
async function revalidateOffer(service: OfferService, agencyId: string, offer: { opportunity_id: string; property_id: string }) {
  revalidatePath(`/opportunities/${offer.opportunity_id}`);
  revalidatePath(`/properties/${offer.property_id}`);
  for (const dealId of await service.subjectDealIds(offer.property_id, agencyId)) revalidatePath(`/opportunities/${dealId}`);
}

/** A first offer or a counter-offer (`parent_id`) from the offer dialog (FR-OFF-01, FR-OFF-02). */
export async function makeOfferAction(_prevState: ActionResult<{ id: string }>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getAuthContext();
    const parsed = makeOfferSchema.safeParse({
      opportunity_id: formData.get('opportunity_id'),
      property_id: formData.get('property_id'),
      amount: formData.get('amount') ?? '',
      valid_until: formData.get('valid_until') || null,
      conditions: formData.get('conditions') || null,
      parent_id: formData.get('parent_id') || null,
    });
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OfferService(ctx.supabase);
    const offer = await service.make(ctx.agencyId, parsed.data);
    await revalidateOffer(service, ctx.agencyId, offer);
    return { success: true, data: { id: offer.id } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Accept, reject or withdraw the pending offer (FR-OFF-03). */
export async function decideOfferAction(input: DecideOfferInput): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    const parsed = decideOfferSchema.safeParse(input);
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OfferService(ctx.supabase);
    const offer = await service.decide(ctx.agencyId, parsed.data);
    await revalidateOffer(service, ctx.agencyId, offer);
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

/** The deposit and the preliminary contract date on an accepted sale offer (FR-OFF-04). */
export async function recordDepositAction(_prevState: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await getAuthContext();
    const parsed = recordDepositSchema.safeParse({
      offer_id: formData.get('offer_id'),
      deposit_amount: formData.get('deposit_amount') ?? '',
      deposit_paid_on: formData.get('deposit_paid_on') ?? '',
      preliminary_contract_on: formData.get('preliminary_contract_on') || null,
    });
    if (!parsed.success) return toActionError(parsed.error);

    const service = new OfferService(ctx.supabase);
    const offer = await service.recordDeposit(ctx.agencyId, parsed.data);
    // The listing may now be reserved: the property page and the lists that show it.
    await revalidateOffer(service, ctx.agencyId, offer);
    revalidatePath('/properties');
    return { success: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
