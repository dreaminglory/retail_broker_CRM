import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { ListingStatus, OfferType } from '@/domain/listings/types';
import type { Mandate, MandateWithListing } from './types';

type MandateRow = Mandate & {
  listing: { offer_type: OfferType; status: ListingStatus } | null;
  signer: { display_name: string } | null;
};

const SELECT = '*, listing:listings!fk_mandates_listing(offer_type, status), signer:contacts!fk_mandates_signed_with(display_name)';

function toMandate({ listing, signer, ...row }: MandateRow): MandateWithListing {
  return {
    ...row,
    offer_type: listing?.offer_type ?? 'sale',
    listing_status: listing?.status ?? 'active',
    signed_with_name: signer?.display_name ?? null,
  };
}

/**
 * Mandate reads (AD-075). Writes go through the `save_mandate` and `end_mandate` RPCs
 * (MandateService), never through this class. Every read filters by agency as well as RLS.
 */
export class MandateRepository {
  constructor(private readonly db: SupabaseClient) {}

  /** A property's mandates on all its listings, open and past, newest start first: one query. */
  async listForProperty(propertyId: string, agencyId: string): Promise<MandateWithListing[]> {
    const { data, error } = await this.db
      .from('mandates')
      .select(SELECT)
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .order('starts_on', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch mandates: ${error.message}`);
    return ((data ?? []) as MandateRow[]).map(toMandate);
  }

  async findById(id: string, agencyId: string): Promise<MandateWithListing | null> {
    const { data, error } = await this.db.from('mandates').select(SELECT).eq('agency_id', agencyId).eq('id', id).maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch mandate: ${error.message}`);
    return data ? toMandate(data as MandateRow) : null;
  }
}
