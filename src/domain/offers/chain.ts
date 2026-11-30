import type { Offer, OfferWithListing } from './types';

type Expirable = Pick<Offer, 'status' | 'valid_until'>;

/**
 * "Изтекла" (AD-074): a pending offer whose `valid_until` is before the agency's today. Computed
 * on read, never stored; the last valid day still counts, and a decided offer keeps its status.
 */
export function isExpired(offer: Expirable, today: string): boolean {
  return offer.status === 'pending' && offer.valid_until !== null && offer.valid_until < today;
}

export type OfferRow = {
  offer: OfferWithListing;
  /** The amount minus the asking price, EUR; null without an asking price. */
  difference: number | null;
  /** The difference as a percentage of the asking price, one decimal. */
  differencePercent: number | null;
  expired: boolean;
  /** The pending offer: the one the counter, accept, reject and withdraw actions act on. */
  actionable: boolean;
};

/** One link's offers as the chain shows them, in the order given (newest first from the repository). */
export function offerRows(offers: OfferWithListing[], today: string): OfferRow[] {
  return offers.map((offer) => {
    const difference = offer.listing_price > 0 ? offer.amount - offer.listing_price : null;
    return {
      offer,
      difference,
      differencePercent: difference === null ? null : Math.round((difference / offer.listing_price) * 1000) / 10,
      expired: isExpired(offer, today),
      actionable: offer.status === 'pending',
    };
  });
}

/** The link's one pending offer (F1), or null: then "Нова оферта" starts a chain. */
export function pendingOffer<T extends Pick<Offer, 'status'>>(offers: T[]): T | null {
  return offers.find((offer) => offer.status === 'pending') ?? null;
}

type Ordered = Pick<Offer, 'id' | 'property_id' | 'parent_id' | 'created_at'>;

/** How many offers of the list this one answers, through its parents. */
function depth(offer: Ordered, byId: Map<string, Ordered>): number {
  let n = 0;
  for (let at = offer.parent_id ? byId.get(offer.parent_id) : undefined; at && n < byId.size; at = at.parent_id ? byId.get(at.parent_id) : undefined) n++;
  return n;
}

/**
 * A deal's offers per property, newest first. A counter made in the same transaction as its
 * parent (the seed) has the same time: it still comes before the offer it answers.
 */
export function offersByProperty<T extends Ordered>(offers: T[]): Map<string, T[]> {
  const byId = new Map<string, Ordered>(offers.map((offer) => [offer.id, offer]));
  const grouped = new Map<string, T[]>();
  for (const offer of offers) grouped.set(offer.property_id, [...(grouped.get(offer.property_id) ?? []), offer]);
  for (const list of grouped.values()) {
    list.sort((a, b) => (a.created_at === b.created_at ? depth(b, byId) - depth(a, byId) : a.created_at < b.created_at ? 1 : -1));
  }
  return grouped;
}

/**
 * The offer a property's chip shows ("Оферта € 228 000", deal.png and property-detail.png): the
 * latest pending or accepted one of a list ordered newest first.
 */
export function chipOffer<T extends Pick<Offer, 'status'>>(offers: T[]): T | null {
  return offers.find((offer) => offer.status === 'pending' || offer.status === 'accepted') ?? null;
}
