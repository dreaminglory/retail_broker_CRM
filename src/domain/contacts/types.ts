/**
 * Contact domain types.
 * AD-008: Person + Organization types supported from Sprint 1.
 * AD-010: Phone stored as free text — no E.164 enforcement.
 */

import type { Temperature } from '@/domain/opportunities/types';

export type ContactType = 'person' | 'organization';
export type ContactStatus = 'active' | 'archived';
export type ContactMethodType = 'phone' | 'email' | 'viber' | 'whatsapp' | 'other';

export interface ContactMethod {
  id: string;
  contact_id: string;
  agency_id: string;
  type: ContactMethodType;
  /** Free text — no format enforcement (AD-010). */
  value: string;
  label: string | null;
  is_primary: boolean;
  created_at: string;
}

export interface Contact {
  id: string;
  agency_id: string;
  type: ContactType;
  /** Required for persons. */
  first_name: string | null;
  /** Required for persons. */
  last_name: string | null;
  /** Required for organizations; optional affiliation for persons. */
  company_name: string | null;
  /**
   * Computed display name:
   *  - person → first_name + last_name (whichever parts are set)
   *  - organization → company_name
   */
  display_name: string;
  notes: string | null;
  status: ContactStatus;
  external_ref: string | null;
  import_job_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * A contact's role tab (spec app-polish, "What is read, not stored"): from its open deals and
 * open owner parties. `owner` folds in sellers, landlords and property owners.
 */
export const CONTACT_ROLES = ['buyer', 'owner', 'tenant'] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];


/** A row of `contact_list_v`: the contact plus its read-time list figures. */
export interface ContactListRow extends Contact {
  roles: ContactRole[];
  /** The hottest open deal; null without one. */
  temperature: Temperature | null;
  /** Owner of the latest-updated open deal; null without one. */
  responsible_id: string | null;
  /** Some open deal is owned by an active member. */
  has_active_owner: boolean;
}

/** The `/contacts` list filters, as `parseContactListFilters` reads them from the URL. */
export type ContactListFilters = {
  status: 'active' | 'archived' | 'all';
  role?: ContactRole;
  /** A member id, or `none`: in a role, with no open deal owned by an active member. */
  responsible?: string;
  temperature?: Temperature;
  search?: string;
};

/** The tab counts and the summary line, over the agency's active contacts. */
export type ContactListCounts = {
  all: number;
  buyer: number;
  owner: number;
  tenant: number;
  noResponsible: number;
};

/** What a contact picker needs to show and submit one contact. */
export type ContactOption = Pick<Contact, 'id' | 'display_name' | 'company_name' | 'type'>;

/** Contact with its associated contact methods. */
export interface ContactWithMethods extends Contact {
  contact_methods: ContactMethod[];
}

/** Input for creating a new contact. */
export interface CreateContactInput {
  type: ContactType;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  notes?: string | null;
  /** At least one method is recommended but not enforced at DB level. */
  contact_methods?: Omit<ContactMethod, 'id' | 'contact_id' | 'agency_id' | 'created_at'>[];
}

/** Input for updating a contact. */
export interface UpdateContactInput {
  type?: ContactType;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  notes?: string | null;
  status?: ContactStatus;
}

/** Input for adding a contact method. */
export interface AddContactMethodInput {
  type: ContactMethodType;
  value: string;
  label?: string | null;
  is_primary?: boolean;
}
