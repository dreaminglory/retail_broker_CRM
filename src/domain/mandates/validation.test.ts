import { describe, expect, it } from 'vitest';
import { endMandateSchema, MANDATE_NOTES_MAX, saveMandateSchema } from './validation';

const LISTING = '11111111-9999-0000-0000-000000000011';
const MANDATE = '11111111-7777-0000-0000-000000000021';
const OWNER = '11111111-5555-5555-5555-555555555552';

const exclusive = { listing_id: LISTING, kind: 'exclusive', starts_on: '2026-09-01', expires_on: '2027-02-20' };

function issues(input: unknown) {
  const result = saveMandateSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => [i.path.join('.'), i.message]);
}

describe('saveMandateSchema', () => {
  it('defaults to a new mandate with no party or notes (AC-7: 1 Sep – 20 Feb)', () => {
    expect(saveMandateSchema.parse(exclusive)).toEqual({
      listing_id: LISTING,
      mandate_id: null,
      renew: false,
      kind: 'exclusive',
      starts_on: '2026-09-01',
      expires_on: '2027-02-20',
      signed_with: null,
      notes: null,
    });
  });

  it('keeps an edit or a renewal, the party and trimmed notes', () => {
    const parsed = saveMandateSchema.parse({
      ...exclusive,
      mandate_id: MANDATE,
      renew: true,
      signed_with: OWNER,
      notes: '  Ключ в офиса  ',
    });
    expect(parsed).toMatchObject({ mandate_id: MANDATE, renew: true, signed_with: OWNER, notes: 'Ключ в офиса' });
  });

  it('reads an empty expiry, party and notes as none on a non-exclusive mandate', () => {
    const parsed = saveMandateSchema.parse({
      listing_id: LISTING,
      kind: 'non_exclusive',
      starts_on: '2026-09-01',
      expires_on: '',
      signed_with: '',
      notes: '   ',
    });
    expect(parsed).toMatchObject({ expires_on: null, signed_with: null, notes: null });
  });

  it('needs an expiry on an exclusive mandate (D5)', () => {
    expect(issues({ ...exclusive, expires_on: '' })).toEqual([['expires_on', 'validation.mandate_expiry_required']]);
  });

  it('needs the expiry after the start', () => {
    expect(issues({ ...exclusive, expires_on: '2026-09-01' })).toEqual([['expires_on', 'validation.mandate_expiry_order']]);
    expect(issues({ ...exclusive, expires_on: '2026-08-31' })).toEqual([['expires_on', 'validation.mandate_expiry_order']]);
  });

  it('refuses an unknown kind, a missing start and impossible dates', () => {
    expect(issues({ ...exclusive, kind: 'premium' }).map(([path]) => path)).toEqual(['kind']);
    expect(issues({ ...exclusive, starts_on: '' })).toEqual([['starts_on', 'validation.mandate_starts_on']]);
    expect(issues({ ...exclusive, expires_on: '2027-02-30' })).toEqual([['expires_on', 'validation.mandate_expires_on']]);
  });

  it(`caps the notes at ${MANDATE_NOTES_MAX} characters`, () => {
    expect(issues({ ...exclusive, notes: 'a'.repeat(MANDATE_NOTES_MAX) })).toEqual([]);
    expect(issues({ ...exclusive, notes: 'a'.repeat(MANDATE_NOTES_MAX + 1) })).toEqual([['notes', 'validation.mandate_notes_too_long']]);
  });

  it('renews only an existing mandate', () => {
    expect(issues({ ...exclusive, renew: true })).toEqual([['mandate_id', 'validation.mandate_renew_without_mandate']]);
  });
});

describe('endMandateSchema', () => {
  it('takes a mandate id', () => {
    expect(endMandateSchema.parse({ mandate_id: MANDATE })).toEqual({ mandate_id: MANDATE });
    expect(endMandateSchema.safeParse({ mandate_id: 'x' }).success).toBe(false);
  });
});
