import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { normalizeContactMethodValue } from '@/domain/contacts/validation';
import type { Inquiry } from './types';

/**
 * Who an inquiry's caller is, for the matches in the inquiry panel (spec work-views rules 1–3,
 * AD-069, plan answer 2). Only a sure answer counts: one known contact, or the deal a converted
 * inquiry went to. Anything else shows no matches.
 */
export type CallerSource =
  | { kind: 'none' }
  | { kind: 'deal'; opportunityId: string }
  | { kind: 'contact'; contactId: string }
  | { kind: 'lookup' };

/** What the inquiry itself says; `lookup` means: find the contact by the caller's phone or email. */
export function callerSource(inquiry: Pick<Inquiry, 'status' | 'contact_id' | 'opportunity_id' | 'caller_phone' | 'caller_email'>): CallerSource {
  if (inquiry.status === 'dismissed') return { kind: 'none' };
  if (inquiry.status === 'converted') {
    return inquiry.opportunity_id ? { kind: 'deal', opportunityId: inquiry.opportunity_id } : { kind: 'none' };
  }
  if (inquiry.contact_id) return { kind: 'contact', contactId: inquiry.contact_id };
  if (!inquiry.caller_phone && !inquiry.caller_email) return { kind: 'none' };
  return { kind: 'lookup' };
}

/** The one contact the matched methods belong to; none when nothing or two or more contacts matched. */
export function pickOneContact(contactIds: readonly string[]): string | null {
  const distinct = new Set(contactIds);
  return distinct.size === 1 ? [...distinct][0] : null;
}

const PHONE_TYPES = ['phone', 'viber', 'whatsapp'];

/**
 * The one active contact whose phone or email equals the caller's (exact, normalised; no name
 * search, unlike the duplicate check). One query on `contact_methods`, joined to active contacts.
 */
export async function findCallerContact(
  db: SupabaseClient,
  agencyId: string,
  caller: { phone: string | null; email: string | null },
): Promise<string | null> {
  const phone = caller.phone ? normalizeContactMethodValue('phone', caller.phone) : null;
  const email = caller.email ? normalizeContactMethodValue('email', caller.email) : null;
  const filters = [
    phone && `and(type.in.(${PHONE_TYPES.join(',')}),value.eq.${quote(phone)})`,
    email && `and(type.eq.email,value.eq.${quote(email)})`,
  ].filter(Boolean);
  if (filters.length === 0) return null;

  const { data, error } = await db
    .from('contact_methods')
    .select('contact_id, contacts!inner(status)')
    .eq('agency_id', agencyId)
    .eq('contacts.status', 'active')
    .or(filters.join(','))
    .limit(20);
  if (error) throw new DomainError('errors.loadFailed', `Failed to find the caller's contact: ${error.message}`);

  return pickOneContact((data ?? []).map((row) => row.contact_id as string));
}

/** PostgREST filter value in double quotes, so `+`, `@` and `.` stay literal. */
function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** How a property's price sits against the deal's budget ("3% над бюджета"). */
export type PriceVsBudget = { kind: 'over' | 'under'; percent: number } | { kind: 'within' };

export function priceVsBudget(price: number, budgetMin: number | null, budgetMax: number | null): PriceVsBudget | null {
  if (budgetMax != null && price > budgetMax) {
    return { kind: 'over', percent: Math.max(1, Math.round(((price - budgetMax) / budgetMax) * 100)) };
  }
  if (budgetMin != null && price < budgetMin) {
    return { kind: 'under', percent: Math.max(1, Math.round(((budgetMin - price) / budgetMin) * 100)) };
  }
  if (budgetMin == null && budgetMax == null) return null;
  return { kind: 'within' };
}
