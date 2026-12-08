import { z } from 'zod';
import type { ContactListFilters } from './types';
import { CONTACT_ROLES } from './types';
import { temperatureSchema } from '@/domain/opportunities/validation';
import { firstParam as first, pickParam as pick, type SearchParamValue as Param } from '@/lib/url-state';


/**
 * The `/contacts` filters, kept in the URL (spec app-polish, rules 1–4): `?role=` for the tab,
 * `?broker=` (an id or `none`), `?temperature=`, `?status=`, `?search=`. A value that isn't valid is
 * ignored, so a stale or edited link still shows a list.
 */
export function parseContactListFilters(params: Record<string, Param>): ContactListFilters {
  const search = first(params.search)?.trim();
  const filters: ContactListFilters = {
    status: pick(z.enum(['active', 'archived', 'all']), params.status) ?? 'active',
    role: pick(z.enum(CONTACT_ROLES), params.role),
    responsible: pick(z.union([z.literal('none'), z.string().uuid()]), params.broker),
    temperature: pick(temperatureSchema, params.temperature),
    search: search || undefined,
  };
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)) as ContactListFilters;
}

/**
 * Whether the list is narrowed by a tab, a filter, a search or a status other than active: an
 * empty list then says nothing matches, not that the agency has no contacts yet.
 */
export function isFilteredContactList(filters: ContactListFilters): boolean {
  return Object.keys(filters).some((key) => key !== 'status') || filters.status !== 'active';
}
