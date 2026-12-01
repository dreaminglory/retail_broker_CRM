import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { OfferType } from '@/domain/listings/types';
import type { Offer, OfferOnProperty, OfferWithListing } from './types';

type OfferRow = Omit<Offer, 'amount' | 'deposit_amount'> & {
  amount: number | string;
  deposit_amount: number | string | null;
  listing: { offer_type: OfferType; price: number | string } | null;
};

const SELECT = '*, listing:listings!fk_offers_listing(offer_type, price)';
const SELECT_WITH_DEAL = `${SELECT}, deal:opportunities!fk_offers_opportunity(id, title)`;

/** numeric comes back as a string from PostgREST. */
function toOffer({ listing, ...row }: OfferRow): OfferWithListing {
  return {
    ...row,
    amount: Number(row.amount),
    deposit_amount: row.deposit_amount === null || row.deposit_amount === undefined ? null : Number(row.deposit_amount),
    offer_type: listing?.offer_type ?? 'sale',
    listing_price: Number(listing?.price ?? 0),
  };
}

/**
 * Offer reads (AD-074). Writes go through the `make_offer` and `decide_offer` RPCs
 * (OfferService), never through this class. Every read filters by agency as well as RLS.
 */
export class OfferRepository {
  constructor(private readonly db: SupabaseClient) {}

  /** A deal's offers on all its links, newest first: one query (FR-LST-08 budget). */
  async listForDeal(opportunityId: string, agencyId: string): Promise<OfferWithListing[]> {
    const { data, error } = await this.db
      .from('offers')
      .select(SELECT)
      .eq('agency_id', agencyId)
      .eq('opportunity_id', opportunityId)
      .order('created_at', { ascending: false });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch offers: ${error.message}`);
    return ((data ?? []) as OfferRow[]).map(toOffer);
  }

  async findById(id: string, agencyId: string): Promise<OfferWithListing | null> {
    const { data, error } = await this.db.from('offers').select(SELECT).eq('agency_id', agencyId).eq('id', id).maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch offer: ${error.message}`);
    return data ? toOffer(data as OfferRow) : null;
  }

  /** A property's offers across deals, newest first, with each deal's title (one query). */
  async listForProperty(propertyId: string, agencyId: string): Promise<OfferOnProperty[]> {
    const { data, error } = await this.db
      .from('offers')
      .select(SELECT_WITH_DEAL)
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch offers: ${error.message}`);
    return ((data ?? []) as (OfferRow & { deal: { title: string } | null })[]).map(({ deal, ...row }) => ({
      ...toOffer(row),
      deal_title: deal?.title ?? '',
    }));
  }
}
