import type { OfferType } from '@/domain/listings/types';

/**
 * Offers (spec: property-deals, AD-074). An offer sits on a buyer or tenant deal's candidate link,
 * on the property's open listing that fits the deal. A counter-offer is a new row answering its
 * parent from the other side. Written only through the `make_offer` and `decide_offer` RPCs.
 */

export type OfferStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn' | 'countered';

/** Who makes it: the deal's client offers, the owner counters. Sides alternate. */
export type OfferSide = 'client' | 'owner';

/** What `decide_offer` takes; `countered` comes from making a counter-offer. */
export type OfferDecision = 'accepted' | 'rejected' | 'withdrawn';

export type Offer = {
  id: string;
  agency_id: string;
  opportunity_id: string;
  property_id: string;
  listing_id: string;
  /** The offer this one counters. */
  parent_id: string | null;
  side: OfferSide;
  /** EUR; for a rent listing the monthly rent. */
  amount: number;
  /** A date (`YYYY-MM-DD`); past it the offer reads "Изтекла", computed on read. */
  valid_until: string | null;
  conditions: string | null;
  status: OfferStatus;
  decided_at: string | null;
  /** The deposit (капаро) on an accepted sale offer, EUR; set with `deposit_paid_on` (AD-074). */
  deposit_amount: number | null;
  deposit_paid_on: string | null;
  /** The предварителен договор; can be added after the deposit. */
  preliminary_contract_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** An offer with its listing's type and asking price, for the difference shown beside it. */
export type OfferWithListing = Offer & {
  offer_type: OfferType;
  listing_price: number;
};

/** An offer on the property page or a seller deal, with the title of the buyer or tenant deal it is on. */
export type OfferOnProperty = OfferWithListing & { deal_title: string };
