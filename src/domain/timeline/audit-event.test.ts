import { describe, expect, it } from 'vitest';
import type { AuditLogEntry } from '@/domain/audit/types';
import { describeAudit, hiddenOnTimeline, taskHiddenOnTimeline } from './audit-event';

function row(values: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: 'audit-1',
    agency_id: 'agency-1',
    entity_type: 'opportunity',
    entity_id: 'entity-1',
    action: 'field_change',
    field_name: null,
    old_value: null,
    new_value: null,
    metadata: null,
    performed_by: null,
    performed_at: '2026-11-04T10:00:00Z',
    ...values,
  };
}

describe('describeAudit', () => {
  it('reads a listing price change as both prices in numbers (AC-5)', () => {
    const event = describeAudit(
      row({
        entity_type: 'listing',
        action: 'field_change',
        field_name: 'price',
        old_value: '185000.00',
        new_value: '179000.00',
        metadata: { property_id: 'p-1', offer_type: 'sale' },
      })
    );

    expect(event).toEqual({ kind: 'listingPrice', offerType: 'sale', from: 185000, to: 179000 });
  });

  it('reads a new listing with its offer type and price', () => {
    const event = describeAudit(
      row({ entity_type: 'listing', action: 'created', new_value: '300.00', metadata: { offer_type: 'rent' } })
    );

    expect(event).toEqual({ kind: 'listingCreated', offerType: 'rent', price: 300 });
  });

  it('reads a listing status change', () => {
    const event = describeAudit(
      row({ entity_type: 'listing', action: 'status_change', field_name: 'status', old_value: 'active', new_value: 'reserved', metadata: { offer_type: 'sale' } })
    );

    expect(event).toEqual({ kind: 'listingStatus', offerType: 'sale', from: 'active', to: 'reserved' });
  });

  it('reads a property link change with the property code, on either timeline', () => {
    const event = describeAudit(
      row({
        action: 'status_change',
        field_name: 'property_link',
        old_value: 'candidate',
        new_value: 'rejected',
        metadata: { property_id: 'p-1', property_code: 1042, relation: 'candidate', rejected_reason: 'Too dark' },
      })
    );

    expect(event).toEqual({
      kind: 'propertyLink',
      propertyId: 'p-1',
      code: 1042,
      from: 'candidate',
      to: 'rejected',
      reason: 'Too dark',
    });
  });

  it('reads adding and removing a link as a missing side', () => {
    const added = describeAudit(row({ action: 'status_change', field_name: 'property_link', new_value: 'subject', metadata: { property_id: 'p-1', property_code: 7 } }));
    const removed = describeAudit(row({ action: 'status_change', field_name: 'property_link', old_value: 'viewed', metadata: { property_id: 'p-1', property_code: 7 } }));

    expect(added).toMatchObject({ kind: 'propertyLink', from: null, to: 'subject' });
    expect(removed).toMatchObject({ kind: 'propertyLink', from: 'viewed', to: null });
  });

  it('reads property creation, status and archiving', () => {
    expect(describeAudit(row({ entity_type: 'property', action: 'created', metadata: { code: 1042 } }))).toEqual({ kind: 'propertyCreated', code: 1042, imported: false, importFile: null });
    expect(describeAudit(row({ entity_type: 'property', action: 'archived', field_name: 'status', old_value: 'active', new_value: 'archived' }))).toEqual({
      kind: 'propertyStatus',
      from: 'active',
      to: 'archived',
    });
  });

  it('reads an imported property with its file, or without it when the trigger had none', () => {
    expect(describeAudit(row({ entity_type: 'property', action: 'created', metadata: { code: 7, import_job_id: 'job-1', file_name: 'properties-basic.csv' } })))
      .toEqual({ kind: 'propertyCreated', code: 7, imported: true, importFile: 'properties-basic.csv' });
    expect(describeAudit(row({ entity_type: 'property', action: 'created', metadata: { code: 8, import_job_id: 'job-1' } })))
      .toEqual({ kind: 'propertyCreated', code: 8, imported: true, importFile: null });
  });

  it('reads an assignment change from the e-mails the trigger stores', () => {
    const event = describeAudit(
      row({ action: 'assignment_change', field_name: 'assigned_to', metadata: { old_email: 'a@alpha.bg', new_email: 'b@alpha.bg' } })
    );

    expect(event).toEqual({ kind: 'assignment', from: 'a@alpha.bg', to: 'b@alpha.bg', reason: null });
  });

  it('keeps the opportunity events as they were', () => {
    expect(describeAudit(row({ action: 'stage_change', old_value: 'x', new_value: 'y', metadata: { old_stage_name: 'New', new_stage_name: 'Viewing' } }))).toEqual({
      kind: 'stage',
      from: 'New',
      to: 'Viewing',
    });
    expect(describeAudit(row({ action: 'status_change', field_name: 'status', old_value: 'active', new_value: 'won' }))).toEqual({
      kind: 'opportunityStatus',
      from: 'active',
      to: 'won',
    });
    expect(describeAudit(row({ action: 'created', metadata: { import_job_id: 'job-1', file_name: 'leads.csv' } }))).toEqual({
      kind: 'created',
      importFile: 'leads.csv',
      imported: true,
    });
    expect(describeAudit(row({ action: 'merged' }))).toEqual({ kind: 'other' });
  });
});

describe('describeAudit: requirement saves (AD-059)', () => {
  const lozenets = { settlement_id: 's-1', settlement_bg: 'София', settlement_en: 'Sofia', area_id: 'a-1', area: 'Лозенец' };
  const mladost = { settlement_id: 's-1', settlement_bg: 'София', settlement_en: 'Sofia', area_id: 'a-2', area: 'Младост 1' };

  it('reads AC-2 as one changed entry with both old values', () => {
    const event = describeAudit(
      row({
        field_name: 'requirement',
        metadata: {
          event: 'changed',
          changes: [
            { field: 'budget_max', from: 200000, to: 220000 },
            { field: 'locations', from: [lozenets], to: [lozenets, mladost] },
          ],
        },
      })
    );

    expect(event).toEqual({
      kind: 'requirement',
      event: 'changed',
      changes: [
        { field: 'budget_max', from: 200000, to: 220000 },
        {
          field: 'locations',
          from: [{ settlementBg: 'София', settlementEn: 'Sofia', area: 'Лозенец' }],
          to: [
            { settlementBg: 'София', settlementEn: 'Sofia', area: 'Лозенец' },
            { settlementBg: 'София', settlementEn: 'Sofia', area: 'Младост 1' },
          ],
        },
      ],
    });
  });

  it('reads a created entry with lists, flags and a whole settlement', () => {
    const event = describeAudit(
      row({
        field_name: 'requirement',
        metadata: {
          event: 'created',
          changes: [
            { field: 'property_types', from: [], to: ['apartment'] },
            { field: 'budget_must', from: false, to: true },
            { field: 'financing', from: 'unknown', to: 'cash' },
            { field: 'locations', from: [], to: [{ settlement_bg: 'Варна', settlement_en: 'Varna', area_id: null, area: null }] },
          ],
        },
      })
    );

    expect(event).toEqual({
      kind: 'requirement',
      event: 'created',
      changes: [
        { field: 'property_types', from: [], to: ['apartment'] },
        { field: 'budget_must', from: false, to: true },
        { field: 'financing', from: 'unknown', to: 'cash' },
        { field: 'locations', from: [], to: [{ settlementBg: 'Варна', settlementEn: 'Varna', area: null }] },
      ],
    });
  });

  it('reads a removed entry, and drops a change it does not know or a malformed one', () => {
    const event = describeAudit(
      row({
        field_name: 'requirement',
        metadata: {
          event: 'removed',
          changes: [{ field: 'rooms_min', from: 2, to: null }, { field: 'colour', from: 'red', to: null }, 'nonsense'],
        },
      })
    );

    expect(event).toEqual({ kind: 'requirement', event: 'removed', changes: [{ field: 'rooms_min', from: 2, to: null }] });
  });

  it('falls back to changed for an unknown event', () => {
    expect(describeAudit(row({ field_name: 'requirement', metadata: { event: 'x', changes: [] } }))).toEqual({
      kind: 'requirement',
      event: 'changed',
      changes: [],
    });
  });
});

describe('describeAudit: contact details (FR-AUD-05)', () => {
  it('reads each changed field with its old and new value', () => {
    const event = describeAudit(
      row({
        entity_type: 'contact',
        action: 'field_change',
        field_name: 'details',
        metadata: {
          changes: [
            { field: 'last_name', from: 'Ivanov', to: 'Petrov' },
            { field: 'company_name', from: null, to: 'Petrov OOD' },
          ],
        },
      })
    );

    expect(event).toEqual({
      kind: 'contactDetails',
      changes: [
        { field: 'last_name', from: 'Ivanov', to: 'Petrov', changed: false },
        { field: 'company_name', from: null, to: 'Petrov OOD', changed: false },
      ],
    });
  });

  it('reads a notes edit as changed, with no text', () => {
    const event = describeAudit(
      row({ entity_type: 'contact', field_name: 'details', metadata: { changes: [{ field: 'notes', changed: true }] } })
    );

    expect(event).toEqual({ kind: 'contactDetails', changes: [{ field: 'notes', from: null, to: null, changed: true }] });
  });

  it('drops fields it does not know and keeps the rest', () => {
    const event = describeAudit(
      row({
        entity_type: 'contact',
        field_name: 'details',
        metadata: { changes: [{ field: 'search_vector', from: 'a', to: 'b' }, { field: 'type', from: 'person', to: 'organization' }] },
      })
    );

    expect(event).toEqual({
      kind: 'contactDetails',
      changes: [{ field: 'type', from: 'person', to: 'organization', changed: false }],
    });
  });

  it('leaves a contact archive row as it was', () => {
    const event = describeAudit(row({ entity_type: 'contact', action: 'archived', field_name: 'status', old_value: 'active', new_value: 'archived' }));
    expect(event.kind).not.toBe('contactDetails');
  });
});

describe('describeAudit: contact methods (FR-AUD-06)', () => {
  const method = (metadata: Record<string, unknown>) =>
    describeAudit(row({ entity_type: 'contact', action: 'field_change', field_name: 'contact_method', metadata }));

  it('reads an added phone with its value and label', () => {
    expect(method({ event: 'added', type: 'phone', value: '+359888123456', label: 'Work' })).toEqual({
      kind: 'contactMethod', event: 'added', type: 'phone', value: '+359888123456', label: 'Work',
    });
  });

  it('keeps a removed number readable', () => {
    expect(method({ event: 'removed', type: 'email', value: 'ivan@abv.bg', label: null })).toEqual({
      kind: 'contactMethod', event: 'removed', type: 'email', value: 'ivan@abv.bg', label: null,
    });
  });

  it('reads the primary event', () => {
    expect(method({ event: 'primary', type: 'viber', value: '+359888123456', label: null })).toMatchObject({
      kind: 'contactMethod', event: 'primary', type: 'viber',
    });
  });

  it('falls back to other for an event it does not know', () => {
    expect(method({ event: 'renamed', type: 'phone', value: '+359888123456' }).kind).toBe('other');
  });
});

describe('describeAudit: inquiries (FR-AUD-07)', () => {
  it('reads caller, source and subject changes, the description as edited only', () => {
    const event = describeAudit(
      row({
        entity_type: 'inquiry',
        field_name: 'details',
        metadata: {
          changes: [
            { field: 'caller_phone', from: '+359888107101', to: '+359888107199' },
            { field: 'source', from: 'Imot.bg', to: null },
            { field: 'description', changed: true },
            { field: 'raw_payload', from: 'x', to: 'y' },
          ],
        },
      })
    );

    expect(event).toEqual({
      kind: 'inquiryDetails',
      changes: [
        { field: 'caller_phone', from: '+359888107101', to: '+359888107199', changed: false },
        { field: 'source', from: 'Imot.bg', to: null, changed: false },
        { field: 'description', from: null, to: null, changed: true },
      ],
    });
  });

  it('reads a dismissal with its reason', () => {
    const event = describeAudit(
      row({
        entity_type: 'inquiry',
        action: 'status_change',
        field_name: 'status',
        old_value: 'new',
        new_value: 'dismissed',
        metadata: { dismissed_reason: 'duplicate' },
      })
    );

    expect(event).toEqual({ kind: 'inquiryStatus', from: 'new', to: 'dismissed', dismissedReason: 'duplicate' });
  });

  it('reads a status change without a reason', () => {
    const event = describeAudit(
      row({ entity_type: 'inquiry', action: 'status_change', field_name: 'status', old_value: 'new', new_value: 'converted' })
    );

    expect(event).toEqual({ kind: 'inquiryStatus', from: 'new', to: 'converted', dismissedReason: null });
  });

  it('reads an inquiry reassignment like any other', () => {
    const event = describeAudit(
      row({
        entity_type: 'inquiry',
        action: 'assignment_change',
        field_name: 'assigned_to',
        metadata: { old_email: 'ana@alpha.bg', new_email: 'boris@alpha.bg' },
      })
    );

    expect(event).toEqual({ kind: 'assignment', from: 'ana@alpha.bg', to: 'boris@alpha.bg', reason: null });
  });
});

describe('describeAudit: assignment names and reason (AD-068)', () => {
  it('prefers the names saved with the row', () => {
    const event = describeAudit(
      row({
        action: 'assignment_change',
        field_name: 'assigned_to',
        metadata: { old_email: 'ana@alpha.bg', new_email: 'boris@alpha.bg', old_name: 'Ana Petrova', new_name: 'Boris Ivanov' },
      })
    );

    expect(event).toEqual({ kind: 'assignment', from: 'Ana Petrova', to: 'Boris Ivanov', reason: null });
  });

  it('falls back to the emails on an old row, and keeps an unassigned side empty', () => {
    const event = describeAudit(
      row({ entity_type: 'property', action: 'assignment_change', metadata: { old_email: 'ana@alpha.bg', new_email: null, old_name: null, new_name: null } })
    );

    expect(event).toEqual({ kind: 'assignment', from: 'ana@alpha.bg', to: null, reason: null });
  });

  it('carries the handover reason', () => {
    const event = describeAudit(
      row({
        entity_type: 'inquiry',
        action: 'assignment_change',
        metadata: { old_name: 'Ana Petrova', new_name: 'Boris Ivanov', reason: 'member_deactivated' },
      })
    );

    expect(event).toEqual({ kind: 'assignment', from: 'Ana Petrova', to: 'Boris Ivanov', reason: 'member_deactivated' });
  });
});

describe('hiddenOnTimeline (property-deals, AD-073)', () => {
  it("hides the backfill's created row of a migrated viewing: the task is already in the history", () => {
    expect(hiddenOnTimeline(row({ entity_type: 'viewing', action: 'created', metadata: { migrated: true } }))).toBe(true);
  });

  it('keeps a scheduled viewing and every other row', () => {
    expect(hiddenOnTimeline(row({ entity_type: 'viewing', action: 'created', metadata: { migrated: false } }))).toBe(false);
    expect(hiddenOnTimeline(row({ entity_type: 'viewing', action: 'status_change', metadata: { migrated: true } }))).toBe(false);
    expect(hiddenOnTimeline(row({ entity_type: 'opportunity', action: 'created' }))).toBe(false);
  });
});

describe('describeAudit on viewing rows (property-deals, AD-073)', () => {
  const meta = { opportunity_id: 'o1', property_id: 'p1', property_code: 1042, scheduled_at: '2026-12-01T09:00:00+00:00', migrated: false };

  it('reads a new viewing as scheduled, with the property and the time', () => {
    expect(describeAudit(row({ entity_type: 'viewing', action: 'created', new_value: 'scheduled', metadata: meta }))).toEqual({
      kind: 'viewing',
      event: 'scheduled',
      propertyId: 'p1',
      code: 1042,
      at: '2026-12-01T09:00:00+00:00',
      interest: null,
      feedback: null,
      reason: null,
      to: null,
    });
  });

  it('reads a moved viewing with its new time', () => {
    const event = describeAudit(
      row({ entity_type: 'viewing', action: 'field_change', field_name: 'scheduled_at', new_value: '2026-12-01 12:00:00+00', metadata: meta }),
    );
    expect(event).toMatchObject({ kind: 'viewing', event: 'rescheduled', at: '2026-12-01 12:00:00+00' });
  });

  it('reads a done viewing with its interest and the quote', () => {
    const event = describeAudit(
      row({
        entity_type: 'viewing',
        action: 'status_change',
        field_name: 'status',
        old_value: 'scheduled',
        new_value: 'done',
        metadata: { ...meta, interest: 'high', feedback: 'Харесва му, иска паркомясто' },
      }),
    );
    expect(event).toMatchObject({ kind: 'viewing', event: 'done', interest: 'high', feedback: 'Харесва му, иска паркомясто' });
  });

  it('reads a no-show and a cancellation with its reason', () => {
    const status = (to: string, extra = {}) =>
      describeAudit(row({ entity_type: 'viewing', action: 'status_change', field_name: 'status', old_value: 'scheduled', new_value: to, metadata: { ...meta, ...extra } }));
    expect(status('no_show')).toMatchObject({ kind: 'viewing', event: 'noShow' });
    expect(status('cancelled', { cancel_reason: 'Болен' })).toMatchObject({ kind: 'viewing', event: 'cancelled', reason: 'Болен' });
  });

  it('reads a reassigned viewing with the new broker, not as a deal assignment', () => {
    const event = describeAudit(
      row({ entity_type: 'viewing', action: 'assignment_change', field_name: 'assigned_to', metadata: { ...meta, new_name: 'Мария', new_email: 'm@x.bg' } }),
    );
    expect(event).toMatchObject({ kind: 'viewing', event: 'reassigned', to: 'Мария' });
  });
});

describe('taskHiddenOnTimeline (property-deals, AD-073)', () => {
  it("hides a task its viewing stands for: the viewing's rows tell the story", () => {
    expect(taskHiddenOnTimeline({ viewing: { id: 'v', migrated: false } })).toBe(true);
    expect(taskHiddenOnTimeline({ viewing: [{ id: 'v', migrated: false }] })).toBe(true);
  });

  it('keeps a task without a viewing, and the task of a migrated one (its viewing rows are hidden)', () => {
    expect(taskHiddenOnTimeline({ viewing: null })).toBe(false);
    expect(taskHiddenOnTimeline({ viewing: [] })).toBe(false);
    expect(taskHiddenOnTimeline({})).toBe(false);
    expect(taskHiddenOnTimeline({ viewing: [{ id: 'v', migrated: true }] })).toBe(false);
  });
});

describe('describeAudit on offer rows (property-deals, AD-074)', () => {
  const meta = {
    opportunity_id: 'deal-1',
    property_id: 'prop-1',
    property_code: 1042,
    offer_type: 'sale',
    side: 'client',
    amount: 228000,
  };
  const offer = { kind: 'offer', propertyId: 'prop-1', code: 1042, offerType: 'sale', side: 'client', amount: 228000 };

  it('reads a first offer as made, with the side and the amount', () => {
    expect(describeAudit(row({ entity_type: 'offer', action: 'created', new_value: 'pending', metadata: meta }))).toEqual({
      ...offer,
      event: 'made',
    });
  });

  it('reads an offer that answers another as a counter-offer', () => {
    expect(
      describeAudit(row({ entity_type: 'offer', action: 'created', new_value: 'pending', metadata: { ...meta, side: 'owner', parent_id: 'o1' } })),
    ).toEqual({ ...offer, side: 'owner', event: 'countered' });
  });

  it('reads the decisions, keeping the amount of the decided offer', () => {
    for (const [status, event] of [
      ['accepted', 'accepted'],
      ['rejected', 'rejected'],
      ['withdrawn', 'withdrawn'],
    ]) {
      expect(
        describeAudit(row({ entity_type: 'offer', action: 'status_change', field_name: 'status', old_value: 'pending', new_value: status, metadata: meta })),
      ).toEqual({ ...offer, event });
    }
  });

  it('reads a numeric amount stored as text', () => {
    expect(describeAudit(row({ entity_type: 'offer', action: 'created', metadata: { ...meta, amount: '650.50' } }))).toMatchObject({ amount: 650.5 });
  });

  it("hides the parent's countered row: the counter's own row tells it, so the event shows once", () => {
    expect(
      hiddenOnTimeline(row({ entity_type: 'offer', action: 'status_change', field_name: 'status', new_value: 'countered', metadata: meta })),
    ).toBe(true);
    expect(hiddenOnTimeline(row({ entity_type: 'offer', action: 'created', metadata: { ...meta, parent_id: 'o1' } }))).toBe(false);
    expect(hiddenOnTimeline(row({ entity_type: 'offer', action: 'status_change', new_value: 'accepted', metadata: meta }))).toBe(false);
  });
});

describe('describeAudit on deposit rows (property-deals, AD-074)', () => {
  const meta = { opportunity_id: 'deal-1', property_id: 'prop-1', property_code: 1042, offer_type: 'sale', side: 'client', amount: 228000 };

  it('reads a first deposit with its amount, paid date and contract date', () => {
    expect(
      describeAudit(
        row({
          entity_type: 'offer',
          action: 'field_change',
          field_name: 'deposit',
          new_value: '5000.00',
          metadata: { ...meta, deposit_amount: 5000, deposit_paid_on: '2026-11-28', first: true },
        }),
      ),
    ).toEqual({
      kind: 'offerDeposit',
      event: 'recorded',
      propertyId: 'prop-1',
      code: 1042,
      depositAmount: 5000,
      paidOn: '2026-11-28',
      contractOn: null,
    });
  });

  it('reads a later save as a change (the contract date added, or a correction)', () => {
    expect(
      describeAudit(
        row({
          entity_type: 'offer',
          action: 'field_change',
          field_name: 'deposit',
          metadata: { ...meta, deposit_amount: '5000.00', deposit_paid_on: '2026-11-28', preliminary_contract_on: '2026-12-15', first: false },
        }),
      ),
    ).toMatchObject({ kind: 'offerDeposit', event: 'changed', depositAmount: 5000, contractOn: '2026-12-15' });
  });
});

describe('describeAudit on mandate rows (property-deals, AD-075)', () => {
  const meta = {
    listing_id: 'l-1',
    property_id: 'prop-1',
    property_code: 1042,
    offer_type: 'sale',
    kind: 'exclusive',
    starts_on: '2026-09-01',
    expires_on: '2027-02-20',
  };
  const mandate = { kind: 'mandate', mandateKind: 'exclusive', offerType: 'sale', startsOn: '2026-09-01', expiresOn: '2027-02-20' };

  it('reads a new mandate as added, and one that renews another as renewed', () => {
    expect(describeAudit(row({ entity_type: 'mandate', action: 'created', new_value: 'exclusive', metadata: meta }))).toEqual({
      ...mandate,
      event: 'added',
    });
    expect(
      describeAudit(row({ entity_type: 'mandate', action: 'created', new_value: 'exclusive', metadata: { ...meta, renews: 'm-0' } })),
    ).toEqual({ ...mandate, event: 'renewed' });
  });

  it('reads a moved expiry with the new date, and other term changes as changed', () => {
    expect(
      describeAudit(
        row({ entity_type: 'mandate', action: 'field_change', field_name: 'expires_on', old_value: '2027-02-20', new_value: '2027-03-31', metadata: { ...meta, expires_on: '2027-03-31' } }),
      ),
    ).toEqual({ ...mandate, expiresOn: '2027-03-31', event: 'expiryMoved' });
    expect(
      describeAudit(
        row({ entity_type: 'mandate', action: 'field_change', field_name: 'terms', metadata: { ...meta, changes: { notes: { old: null, new: 'Ключ' } } } }),
      ),
    ).toEqual({ ...mandate, event: 'changed' });
    // One edit of several terms that include the expiry is one row named for the expiry.
    expect(
      describeAudit(
        row({
          entity_type: 'mandate',
          action: 'field_change',
          field_name: 'expires_on',
          old_value: '2027-02-20',
          new_value: '2027-03-31',
          metadata: { ...meta, expires_on: '2027-03-31', changes: { expires_on: { old: '2027-02-20', new: '2027-03-31' }, notes: { old: null, new: 'Ключ' } } },
        }),
      ),
    ).toEqual({ ...mandate, expiresOn: '2027-03-31', event: 'expiryMoved' });
  });

  it('reads an end by hand and by the listing closing', () => {
    const ended = (reason: string) =>
      describeAudit(row({ entity_type: 'mandate', action: 'status_change', field_name: 'status', old_value: 'open', new_value: 'ended', metadata: { ...meta, reason } }));
    expect(ended('ended')).toEqual({ ...mandate, event: 'ended' });
    expect(ended('listing_closed')).toEqual({ ...mandate, event: 'listingClosed' });
  });

  it("hides a renewed mandate's end: the renewal's own row tells it", () => {
    const end = (reason: string) =>
      row({ entity_type: 'mandate', action: 'status_change', field_name: 'status', new_value: 'ended', metadata: { ...meta, reason } });
    expect(hiddenOnTimeline(end('renewed'))).toBe(true);
    expect(hiddenOnTimeline(end('ended'))).toBe(false);
    expect(hiddenOnTimeline(row({ entity_type: 'mandate', action: 'created', metadata: meta }))).toBe(false);
  });
});
