import type { Listing } from '@/domain/listings/types';
import type { MandateWithListing } from './types';

type ListingRef = Pick<Listing, 'id' | 'offer_type' | 'status'>;

const isOpenListing = (status: string) => status === 'active' || status === 'reserved';

/** Sale before rent, as the listing section orders them. */
const byOfferType = <T extends { offer_type: string }>(a: T, b: T) => (a.offer_type === b.offer_type ? 0 : a.offer_type === 'sale' ? -1 : 1);

/** The open mandates of the property's open listings, sale first: the header chip (FR-MAN-04). */
export function openMandates(mandates: MandateWithListing[]): MandateWithListing[] {
  return mandates.filter((m) => m.ended_on === null && isOpenListing(m.listing_status)).sort(byOfferType);
}

export type ListingMandates = {
  listing: ListingRef;
  /** The open mandate (at most one per listing, D1). */
  current: MandateWithListing | null;
  /** Ended mandates, in the order given (newest start first from the repository). */
  past: MandateWithListing[];
};

/** Each open listing with its current mandate and its history, sale first: the Договор section. */
export function mandatesByListing<L extends ListingRef>(listings: L[], mandates: MandateWithListing[]): (ListingMandates & { listing: L })[] {
  return listings
    .filter((listing) => isOpenListing(listing.status))
    .sort(byOfferType)
    .map((listing) => {
      const own = mandates.filter((m) => m.listing_id === listing.id);
      return { listing, current: own.find((m) => m.ended_on === null) ?? null, past: own.filter((m) => m.ended_on !== null) };
    });
}
