import type { Viewing } from './types';

type Summarised = Pick<Viewing, 'id' | 'property_id' | 'scheduled_at' | 'status'>;

/**
 * The viewing a property's chip shows ("Оглед 20 ное", deal.png and property-detail.png): the
 * latest one by time that wasn't cancelled, scheduled or past.
 */
export function chipViewing<T extends Summarised>(viewings: T[]): T | null {
  return viewings
    .filter((viewing) => viewing.status !== 'cancelled')
    .reduce<T | null>((latest, viewing) => (!latest || viewing.scheduled_at > latest.scheduled_at ? viewing : latest), null);
}

/** A deal's viewings per property, in the order given (newest first from the repository). */
export function byProperty<T extends Summarised>(viewings: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const viewing of viewings) {
    const list = grouped.get(viewing.property_id) ?? [];
    list.push(viewing);
    grouped.set(viewing.property_id, list);
  }
  return grouped;
}

/** Viewings that took place: the "Огледи N" count on the property. */
export function doneCount(viewings: Summarised[]): number {
  return viewings.filter((viewing) => viewing.status === 'done').length;
}

/** Each deal's chip viewing time on a property's Купувачи tab, from the property's viewings. */
export function chipByDeal<T extends Summarised & Pick<Viewing, 'opportunity_id'>>(viewings: T[]): Record<string, string> {
  const perDeal = new Map<string, T[]>();
  for (const viewing of viewings) perDeal.set(viewing.opportunity_id, [...(perDeal.get(viewing.opportunity_id) ?? []), viewing]);
  const chips: Record<string, string> = {};
  for (const [deal, list] of perDeal) {
    const chip = chipViewing(list);
    if (chip) chips[deal] = chip.scheduled_at;
  }
  return chips;
}
