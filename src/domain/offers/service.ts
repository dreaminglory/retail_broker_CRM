import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { OfferRepository } from './repository';
import type { OfferOnProperty, OfferWithListing } from './types';
import {
  decideOfferSchema,
  makeOfferSchema,
  recordDepositSchema,
  type DecideOfferInput,
  type MakeOfferInput,
  type RecordDepositInput,
} from './validation';

/** A key the offer RPCs raise (`errors.offer.pending_exists`, `errors.not_found`). */
const I18N_KEY = /^[a-z]+(\.[a-z_]+)+$/i;

/** A failed offer RPC as a DomainError: the i18n key it raised, else `errors.saveFailed`. */
export function offerWriteFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && I18N_KEY.test(error.message)) return new DomainError(error.message);
  return new DomainError('errors.saveFailed', `Failed to save offer: ${error.message}`);
}

/**
 * Offers (AD-074). Making and countering go through `make_offer`, decisions through
 * `decide_offer`: the RPCs hold every rule (F1–F4). The service validates, filters by agency and
 * reads the offer back for the caller to revalidate its pages.
 */
export class OfferService {
  private readonly repo: OfferRepository;

  constructor(private readonly db: SupabaseClient) {
    this.repo = new OfferRepository(db);
  }

  listForDeal(opportunityId: string, agencyId: string): Promise<OfferWithListing[]> {
    return this.repo.listForDeal(opportunityId, agencyId);
  }

  listForProperty(propertyId: string, agencyId: string): Promise<OfferOnProperty[]> {
    return this.repo.listForProperty(propertyId, agencyId);
  }

  /** A first offer, or a counter to `parent_id` (FR-OFF-01, FR-OFF-02). */
  async make(agencyId: string, input: MakeOfferInput): Promise<OfferWithListing> {
    const parsed = makeOfferSchema.parse(input);
    const { data, error } = await this.db.rpc('make_offer', {
      p_opportunity_id: parsed.opportunity_id,
      p_property_id: parsed.property_id,
      p_amount: parsed.amount,
      p_valid_until: parsed.valid_until,
      p_conditions: parsed.conditions,
      p_parent_id: parsed.parent_id,
    });
    if (error) throw offerWriteFailure(error);
    return this.require(data as string, agencyId);
  }

  /** Accepts, rejects or withdraws a pending offer of the agency (FR-OFF-03). */
  async decide(agencyId: string, input: DecideOfferInput): Promise<OfferWithListing> {
    const parsed = decideOfferSchema.parse(input);
    await this.require(parsed.offer_id, agencyId);
    const { error } = await this.db.rpc('decide_offer', { p_offer_id: parsed.offer_id, p_decision: parsed.decision });
    if (error) throw offerWriteFailure(error);
    return this.require(parsed.offer_id, agencyId);
  }

  /**
   * Records or corrects the deposit of an accepted sale offer (FR-OFF-04): `record_deposit` sets it
   * and reserves an active listing. A member sets each field once; an owner or manager corrects it.
   */
  async recordDeposit(agencyId: string, input: RecordDepositInput): Promise<OfferWithListing> {
    const parsed = recordDepositSchema.parse(input);
    await this.require(parsed.offer_id, agencyId);
    const { error } = await this.db.rpc('record_deposit', {
      p_offer_id: parsed.offer_id,
      p_amount: parsed.deposit_amount,
      p_paid_on: parsed.deposit_paid_on,
      p_contract_on: parsed.preliminary_contract_on,
    });
    if (error) throw offerWriteFailure(error);
    return this.require(parsed.offer_id, agencyId);
  }

  /** The seller or landlord deals whose subject is the property: they show its offers read-only. */
  async subjectDealIds(propertyId: string, agencyId: string): Promise<string[]> {
    const { data, error } = await this.db
      .from('opportunity_properties')
      .select('opportunity_id')
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .eq('relation', 'subject');
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch subject deals: ${error.message}`);
    return (data ?? []).map((row) => row.opportunity_id as string);
  }

  private async require(id: string, agencyId: string): Promise<OfferWithListing> {
    const offer = await this.repo.findById(id, agencyId);
    if (!offer) throw new DomainError('errors.not_found');
    return offer;
  }
}
