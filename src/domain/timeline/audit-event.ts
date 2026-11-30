import type { AuditLogEntry } from '@/domain/audit/types';

/**
 * What an audit row means for a timeline, read from the columns and metadata its trigger
 * writes. Kept apart from the UI so each kind is tested once and both timelines agree.
 */
export type AuditEvent =
  | { kind: 'created'; importFile: string | null; imported: boolean }
  | { kind: 'stage'; from: string; to: string }
  | {
      kind: 'assignment';
      /** The member's name when the row was written, else their email (rows before AD-068). */
      from: string | null;
      to: string | null;
      /** Why it moved when not by hand, e.g. `member_deactivated` for a handover. */
      reason: string | null;
    }
  | { kind: 'opportunityStatus'; from: string | null; to: string | null }
  | { kind: 'propertyCreated'; code: number | null; imported: boolean; importFile: string | null }
  | { kind: 'propertyStatus'; from: string | null; to: string | null }
  | { kind: 'listingCreated'; offerType: string | null; price: number | null }
  | { kind: 'listingPrice'; offerType: string | null; from: number | null; to: number | null }
  | { kind: 'listingStatus'; offerType: string | null; from: string | null; to: string | null }
  | {
      kind: 'propertyLink';
      propertyId: string | null;
      code: number | null;
      /** null when the link was added */
      from: string | null;
      /** null when the link was removed */
      to: string | null;
      reason: string | null;
    }
  | { kind: 'requirement'; event: RequirementAuditEvent; changes: RequirementChange[] }
  | { kind: 'contactDetails'; changes: ContactDetailChange[] }
  | { kind: 'contactMethod'; event: ContactMethodAuditEvent; type: string; value: string; label: string | null }
  | { kind: 'inquiryDetails'; changes: InquiryDetailChange[] }
  | { kind: 'inquiryStatus'; from: string | null; to: string | null; dismissedReason: string | null }
  | {
      kind: 'viewing';
      event: ViewingAuditEvent;
      propertyId: string | null;
      code: number | null;
      /** The viewing's time: when scheduled, or the new time when moved. */
      at: string | null;
      interest: string | null;
      /** The buyer's words, quoted on a done viewing (AC-3). */
      feedback: string | null;
      reason: string | null;
      /** The new broker of a reassigned viewing. */
      to: string | null;
    }
  | {
      kind: 'offer';
      event: OfferAuditEvent;
      propertyId: string | null;
      code: number | null;
      /** `sale` or `rent` (the amount is then the monthly rent). */
      offerType: string | null;
      /** `client` or `owner`: who made the offer. */
      side: string | null;
      amount: number | null;
    }
  | {
      kind: 'offerDeposit';
      /** The first save, or a later one (the contract date added, or a correction). */
      event: 'recorded' | 'changed';
      propertyId: string | null;
      code: number | null;
      depositAmount: number | null;
      paidOn: string | null;
      contractOn: string | null;
    }
  | {
      kind: 'mandate';
      event: MandateAuditEvent;
      /** `exclusive` or `non_exclusive`. */
      mandateKind: string | null;
      /** The listing it covers: `sale` or `rent`. */
      offerType: string | null;
      startsOn: string | null;
      expiresOn: string | null;
    }
  | { kind: 'other' };

/** What happened to a mandate (AD-075). A renewal is the new mandate's `created` row. */
export type MandateAuditEvent = 'added' | 'renewed' | 'expiryMoved' | 'changed' | 'ended' | 'listingClosed';

/** What happened to an offer (AD-074). A counter-offer is the new offer's `created` row. */
export type OfferAuditEvent = 'made' | 'countered' | 'accepted' | 'rejected' | 'withdrawn';

/** What happened to a viewing (AD-073). */
export type ViewingAuditEvent = 'scheduled' | 'rescheduled' | 'reassigned' | 'done' | 'noShow' | 'cancelled';

/** The fields `audit_inquiry_changes` diffs, in its order (AD-067). `source` is stored by name. */
export const INQUIRY_DETAIL_FIELDS = ['caller_name', 'caller_phone', 'caller_email', 'source', 'subject', 'description'] as const;

export type InquiryDetailField = (typeof INQUIRY_DETAIL_FIELDS)[number];

/** One changed inquiry field. The description carries no text: `changed` is set and from/to stay null. */
export type InquiryDetailChange = { field: InquiryDetailField; from: string | null; to: string | null; changed: boolean };

/** What `audit_contact_methods` records for a phone, email or messenger (FR-AUD-06). */
export type ContactMethodAuditEvent = 'added' | 'removed' | 'primary';

const CONTACT_METHOD_EVENTS: readonly string[] = ['added', 'removed', 'primary'];

export type RequirementAuditEvent = 'created' | 'changed' | 'removed';

/** The fields `audit_contact_details` diffs, in its order (AD-067). */
export const CONTACT_DETAIL_FIELDS = ['type', 'first_name', 'last_name', 'company_name', 'notes'] as const;

export type ContactDetailField = (typeof CONTACT_DETAIL_FIELDS)[number];

/** One changed contact field. Notes carry no text: `changed` is set and from/to stay null. */
export type ContactDetailChange = { field: ContactDetailField; from: string | null; to: string | null; changed: boolean };

/** A location as the audit trigger saved it: names in both languages at the time (AD-059). */
export type RequirementAuditLocation = { settlementBg: string; settlementEn: string; area: string | null };

export type RequirementChangeValue = number | string | boolean | string[] | RequirementAuditLocation[] | null;

export type RequirementChange = { field: RequirementField; from: RequirementChangeValue; to: RequirementChangeValue };

/** The fields `audit_requirement_changes` diffs, in its order. */
export const REQUIREMENT_FIELDS = [
  'budget_min', 'budget_max', 'property_types', 'rooms_min', 'rooms_max', 'area_m2_min', 'area_m2_max',
  'floor_min', 'floor_max', 'not_top_floor', 'construction', 'financing', 'wishes',
  'budget_must', 'location_must', 'type_must', 'rooms_must', 'area_m2_must', 'floor_must', 'construction_must',
  'locations',
] as const;

export type RequirementField = (typeof REQUIREMENT_FIELDS)[number];

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const isField = (value: unknown): value is RequirementField =>
  typeof value === 'string' && (REQUIREMENT_FIELDS as readonly string[]).includes(value);

function requirementValue(field: RequirementField, value: unknown): RequirementChangeValue {
  if (field === 'locations') {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) =>
      item && typeof item === 'object'
        ? [{
            settlementBg: String((item as Record<string, unknown>).settlement_bg ?? ''),
            settlementEn: String((item as Record<string, unknown>).settlement_en ?? ''),
            area: text((item as Record<string, unknown>).area),
          }]
        : [],
    );
  }
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  return null;
}

/** One save of a requirement: what changed, with the old and new value of each (Q8). */
function describeRequirement(meta: Record<string, unknown>): AuditEvent {
  const event: RequirementAuditEvent = meta.event === 'created' || meta.event === 'removed' ? meta.event : 'changed';
  const changes = (Array.isArray(meta.changes) ? meta.changes : []).flatMap((change): RequirementChange[] => {
    if (!change || typeof change !== 'object') return [];
    const { field, from, to } = change as Record<string, unknown>;
    if (!isField(field)) return [];
    return [{ field, from: requirementValue(field, from), to: requirementValue(field, to) }];
  });
  return { kind: 'requirement', event, changes };
}

const isContactDetailField = (value: unknown): value is ContactDetailField =>
  typeof value === 'string' && (CONTACT_DETAIL_FIELDS as readonly string[]).includes(value);

/** One save of a contact's details: each changed field as old → new (FR-AUD-05). */
function describeContactDetails(meta: Record<string, unknown>): AuditEvent {
  const changes = (Array.isArray(meta.changes) ? meta.changes : []).flatMap((change): ContactDetailChange[] => {
    if (!change || typeof change !== 'object') return [];
    const { field, from, to, changed } = change as Record<string, unknown>;
    if (!isContactDetailField(field)) return [];
    if (changed === true) return [{ field, from: null, to: null, changed: true }];
    return [{ field, from: text(from), to: text(to), changed: false }];
  });
  return { kind: 'contactDetails', changes };
}

const isInquiryDetailField = (value: unknown): value is InquiryDetailField =>
  typeof value === 'string' && (INQUIRY_DETAIL_FIELDS as readonly string[]).includes(value);

/** One save of an inquiry's caller details, source or subject (FR-AUD-07). */
function describeInquiryDetails(meta: Record<string, unknown>): AuditEvent {
  const changes = (Array.isArray(meta.changes) ? meta.changes : []).flatMap((change): InquiryDetailChange[] => {
    if (!change || typeof change !== 'object') return [];
    const { field, from, to, changed } = change as Record<string, unknown>;
    if (!isInquiryDetailField(field)) return [];
    if (changed === true) return [{ field, from: null, to: null, changed: true }];
    return [{ field, from: text(from), to: text(to), changed: false }];
  });
  return { kind: 'inquiryDetails', changes };
}

/**
 * Audit rows the timelines leave out: the backfill's `created` row of a migrated viewing (AD-073,
 * Task 5), since its task is already in the history; and an offer's `countered` row, since the
 * counter-offer's own `created` row tells it (AD-074), so each offer event shows once.
 */
export function hiddenOnTimeline(row: Pick<AuditLogEntry, 'entity_type' | 'action' | 'metadata' | 'new_value'>): boolean {
  if (row.entity_type === 'offer') return row.action === 'status_change' && row.new_value === 'countered';
  // A renewed mandate's end: the renewal's `created` row (metadata.renews) tells it (AD-075).
  if (row.entity_type === 'mandate') return row.action === 'status_change' && row.metadata?.reason === 'renewed';
  return row.entity_type === 'viewing' && row.action === 'created' && row.metadata?.migrated === true;
}

const OFFER_DECISIONS: readonly string[] = ['accepted', 'rejected', 'withdrawn'];

function describeOffer(row: AuditLogEntry, meta: Record<string, unknown>): AuditEvent {
  const base = {
    kind: 'offer' as const,
    propertyId: text(meta.property_id),
    code: num(meta.property_code),
    offerType: text(meta.offer_type),
    side: text(meta.side),
    amount: num(meta.amount),
  };
  if (row.field_name === 'deposit') {
    return {
      kind: 'offerDeposit',
      event: meta.first === true ? 'recorded' : 'changed',
      propertyId: base.propertyId,
      code: base.code,
      depositAmount: num(meta.deposit_amount),
      paidOn: text(meta.deposit_paid_on),
      contractOn: text(meta.preliminary_contract_on),
    };
  }
  if (row.action === 'created') return { ...base, event: text(meta.parent_id) ? 'countered' : 'made' };
  if (row.action === 'status_change' && row.new_value && OFFER_DECISIONS.includes(row.new_value)) {
    return { ...base, event: row.new_value as OfferAuditEvent };
  }
  return { kind: 'other' };
}

function describeMandate(row: AuditLogEntry, meta: Record<string, unknown>): AuditEvent {
  const base = {
    kind: 'mandate' as const,
    mandateKind: text(meta.kind),
    offerType: text(meta.offer_type),
    startsOn: text(meta.starts_on),
    expiresOn: text(meta.expires_on),
  };
  if (row.action === 'created') return { ...base, event: text(meta.renews) ? 'renewed' : 'added' };
  if (row.action === 'field_change') return { ...base, event: row.field_name === 'expires_on' ? 'expiryMoved' : 'changed' };
  if (row.action === 'status_change' && row.new_value === 'ended') {
    return { ...base, event: meta.reason === 'listing_closed' ? 'listingClosed' : 'ended' };
  }
  return { kind: 'other' };
}

function describeViewing(row: AuditLogEntry, meta: Record<string, unknown>): AuditEvent {
  const base = {
    kind: 'viewing' as const,
    propertyId: text(meta.property_id),
    code: num(meta.property_code),
    at: null as string | null,
    interest: null as string | null,
    feedback: null as string | null,
    reason: null as string | null,
    to: null as string | null,
  };
  if (row.action === 'created') return { ...base, event: 'scheduled', at: text(meta.scheduled_at) };
  if (row.field_name === 'scheduled_at') return { ...base, event: 'rescheduled', at: row.new_value };
  if (row.action === 'assignment_change') {
    return { ...base, event: 'reassigned', to: text(meta.new_name) ?? text(meta.new_email) };
  }
  if (row.action === 'status_change') {
    if (row.new_value === 'done') return { ...base, event: 'done', interest: text(meta.interest), feedback: text(meta.feedback) };
    if (row.new_value === 'no_show') return { ...base, event: 'noShow', feedback: text(meta.feedback) };
    if (row.new_value === 'cancelled') return { ...base, event: 'cancelled', reason: text(meta.cancel_reason) };
  }
  return { kind: 'other' };
}

type EmbeddedViewing = { id: string; migrated: boolean };

/**
 * A task the timelines leave out: one its (non-migrated) viewing stands for, whose own rows say
 * when it was scheduled and how it went (AD-073). A migrated viewing's rows are hidden instead,
 * so its old task stays. `viewing` is the reverse embed, a list or one row.
 */
export function taskHiddenOnTimeline(task: { viewing?: EmbeddedViewing | EmbeddedViewing[] | null }): boolean {
  const viewing = Array.isArray(task.viewing) ? task.viewing[0] : task.viewing;
  return !!viewing && !viewing.migrated;
}

export function describeAudit(row: AuditLogEntry): AuditEvent {
  const meta = row.metadata ?? {};

  if (row.entity_type === 'viewing') return describeViewing(row, meta);

  if (row.entity_type === 'offer') return describeOffer(row, meta);

  if (row.entity_type === 'mandate') return describeMandate(row, meta);

  if (row.entity_type === 'inquiry' && row.field_name === 'details') return describeInquiryDetails(meta);

  if (row.entity_type === 'inquiry' && row.action === 'status_change') {
    return { kind: 'inquiryStatus', from: row.old_value, to: row.new_value, dismissedReason: text(meta.dismissed_reason) };
  }

  if (row.entity_type === 'contact' && row.field_name === 'details') return describeContactDetails(meta);

  if (row.entity_type === 'contact' && row.field_name === 'contact_method') {
    const event = meta.event;
    const value = text(meta.value);
    if (typeof event !== 'string' || !CONTACT_METHOD_EVENTS.includes(event) || value === null) return { kind: 'other' };
    return { kind: 'contactMethod', event: event as ContactMethodAuditEvent, type: text(meta.type) ?? 'phone', value, label: text(meta.label) };
  }

  if (row.field_name === 'requirement') return describeRequirement(meta);

  if (row.field_name === 'property_link') {
    return {
      kind: 'propertyLink',
      propertyId: text(meta.property_id),
      code: num(meta.property_code),
      from: row.old_value,
      to: row.new_value,
      reason: text(meta.rejected_reason),
    };
  }

  if (row.entity_type === 'listing') {
    const offerType = text(meta.offer_type);
    if (row.action === 'created') return { kind: 'listingCreated', offerType, price: num(row.new_value) };
    if (row.field_name === 'price') return { kind: 'listingPrice', offerType, from: num(row.old_value), to: num(row.new_value) };
    if (row.field_name === 'status') return { kind: 'listingStatus', offerType, from: row.old_value, to: row.new_value };
    return { kind: 'other' };
  }

  if (row.action === 'assignment_change') {
    return {
      kind: 'assignment',
      from: text(meta.old_name) ?? text(meta.old_email),
      to: text(meta.new_name) ?? text(meta.new_email),
      reason: text(meta.reason),
    };
  }

  if (row.entity_type === 'property') {
    if (row.action === 'created') {
      return { kind: 'propertyCreated', code: num(meta.code), imported: Boolean(meta.import_job_id), importFile: text(meta.file_name) };
    }
    if (row.field_name === 'status') return { kind: 'propertyStatus', from: row.old_value, to: row.new_value };
    return { kind: 'other' };
  }

  switch (row.action) {
    case 'created':
      return { kind: 'created', importFile: text(meta.file_name), imported: Boolean(meta.import_job_id) };
    case 'stage_change':
      return {
        kind: 'stage',
        from: String(meta.old_stage_name || row.old_value || ''),
        to: String(meta.new_stage_name || row.new_value || ''),
      };
    case 'status_change':
      return { kind: 'opportunityStatus', from: row.old_value, to: row.new_value };
    default:
      return { kind: 'other' };
  }
}
