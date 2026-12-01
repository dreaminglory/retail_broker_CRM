import type { ContactOption } from '@/domain/viewings/repository';
import type { ViewingAttendeeRole } from '@/domain/viewings/types';

export type AttendeeChoice = { contact_id: string; role: ViewingAttendeeRole };

/** The owners to offer: an owner who is also the deal's contact is listed once, as a client. */
export function ownerChoices(clients: ContactOption[], owners: ContactOption[]): ContactOption[] {
  const clientIds = new Set(clients.map((c) => c.contact_id));
  return owners.filter((o) => !clientIds.has(o.contact_id));
}

/** Who attends: every client not unticked, then every owner ticked. */
export function chosenAttendees(
  clients: ContactOption[],
  owners: ContactOption[],
  skippedClients: ReadonlySet<string>,
  chosenOwners: ReadonlySet<string>,
): AttendeeChoice[] {
  return [
    ...clients.filter((c) => !skippedClients.has(c.contact_id)).map((c) => ({ contact_id: c.contact_id, role: 'client' as const })),
    ...ownerChoices(clients, owners)
      .filter((o) => chosenOwners.has(o.contact_id))
      .map((o) => ({ contact_id: o.contact_id, role: 'owner' as const })),
  ];
}
