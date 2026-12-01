import type { ListingStatus, OfferType } from '@/domain/listings/types';

/**
 * Mandates (spec: property-deals, AD-075): the agency's contract on a listing. One open mandate
 * per listing; a renewal ends the current one and adds a new row, so the history stays. Written
 * only through the `save_mandate` and `end_mandate` RPCs; the `mandate_reminder` trigger keeps
 * its expiry reminder task.
 */

export type MandateKind = 'exclusive' | 'non_exclusive';

/** Why a mandate ended, from its audit row's `metadata.reason`. */
export type MandateEndReason = 'ended' | 'renewed' | 'listing_closed';

export type Mandate = {
  id: string;
  agency_id: string;
  listing_id: string;
  property_id: string;
  kind: MandateKind;
  /** Dates (`YYYY-MM-DD`). */
  starts_on: string;
  /** Required for `exclusive`, after `starts_on`. */
  expires_on: string | null;
  /** A contact who was an open party of the property when signed. */
  signed_with: string | null;
  notes: string | null;
  /** Set when ended early, renewed or the listing closed; NULL while open. */
  ended_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** A mandate with its listing's type and status and the signer's name, for the property page. */
export type MandateWithListing = Mandate & {
  offer_type: OfferType;
  listing_status: ListingStatus;
  signed_with_name: string | null;
};
