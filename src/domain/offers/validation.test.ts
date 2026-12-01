import { describe, expect, it } from 'vitest';
import { decideOfferSchema, makeOfferSchema, OFFER_MAX_AMOUNT, recordDepositSchema } from './validation';

const DEAL = '11111111-6666-6666-6666-666666666661';
const PROPERTY = '11111111-9999-0000-0000-000000000001';
const PARENT = '11111111-7777-0000-0000-000000000001';

const valid = { opportunity_id: DEAL, property_id: PROPERTY, amount: '228 000' };

describe('makeOfferSchema', () => {
  it('reads "228 000" and "650,50" as euros', () => {
    expect(makeOfferSchema.parse(valid).amount).toBe(228000);
    expect(makeOfferSchema.parse({ ...valid, amount: '650,50' }).amount).toBe(650.5);
  });

  it('defaults to a first offer with no validity or conditions', () => {
    expect(makeOfferSchema.parse(valid)).toEqual({
      opportunity_id: DEAL,
      property_id: PROPERTY,
      amount: 228000,
      valid_until: null,
      conditions: null,
      parent_id: null,
    });
  });

  it("keeps a counter's parent, a real date and trimmed conditions", () => {
    const parsed = makeOfferSchema.parse({
      ...valid,
      parent_id: PARENT,
      valid_until: '2026-12-07',
      conditions: '  С кредит  ',
    });
    expect(parsed.parent_id).toBe(PARENT);
    expect(parsed.valid_until).toBe('2026-12-07');
    expect(parsed.conditions).toBe('С кредит');
  });

  it('reads an empty date and blank conditions as none', () => {
    const parsed = makeOfferSchema.parse({ ...valid, valid_until: '', conditions: '   ' });
    expect(parsed.valid_until).toBeNull();
    expect(parsed.conditions).toBeNull();
  });

  it('refuses a missing, zero, negative or too large amount, and fractions of a cent', () => {
    expect(makeOfferSchema.safeParse({ ...valid, amount: '' }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, amount: -5 }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, amount: OFFER_MAX_AMOUNT + 1 }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, amount: 1.005 }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, amount: OFFER_MAX_AMOUNT }).success).toBe(true);
  });

  it('refuses an impossible date and conditions over 1,000 characters', () => {
    expect(makeOfferSchema.safeParse({ ...valid, valid_until: '2026-02-30' }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, valid_until: '07.12.2026' }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, conditions: 'x'.repeat(1001) }).success).toBe(false);
    expect(makeOfferSchema.safeParse({ ...valid, conditions: 'x'.repeat(1000) }).success).toBe(true);
  });
});

describe('decideOfferSchema', () => {
  it('takes accepted, rejected and withdrawn only: a counter is a new offer', () => {
    for (const decision of ['accepted', 'rejected', 'withdrawn']) {
      expect(decideOfferSchema.safeParse({ offer_id: PARENT, decision }).success).toBe(true);
    }
    expect(decideOfferSchema.safeParse({ offer_id: PARENT, decision: 'countered' }).success).toBe(false);
    expect(decideOfferSchema.safeParse({ offer_id: PARENT, decision: 'pending' }).success).toBe(false);
  });
});

describe('recordDepositSchema (FR-OFF-04)', () => {
  const base = { offer_id: PARENT, deposit_amount: '5 000', deposit_paid_on: '2026-11-28' };

  it('reads the amount as euros and keeps the contract date optional', () => {
    expect(recordDepositSchema.parse(base)).toEqual({
      offer_id: PARENT,
      deposit_amount: 5000,
      deposit_paid_on: '2026-11-28',
      preliminary_contract_on: null,
    });
    expect(recordDepositSchema.parse({ ...base, preliminary_contract_on: '2026-12-15' }).preliminary_contract_on).toBe('2026-12-15');
  });

  it('needs an amount above zero and a real paid date', () => {
    expect(recordDepositSchema.safeParse({ ...base, deposit_amount: '0' }).success).toBe(false);
    expect(recordDepositSchema.safeParse({ ...base, deposit_paid_on: '' }).success).toBe(false);
    expect(recordDepositSchema.safeParse({ ...base, deposit_paid_on: '2026-02-30' }).success).toBe(false);
    expect(recordDepositSchema.safeParse({ ...base, preliminary_contract_on: '2026-13-01' }).success).toBe(false);
  });
});

describe('amount messages', () => {
  const messageFor = (result: { success: boolean; error?: { issues: { path: (string | number)[]; message: string }[] } }, field: string) =>
    result.error?.issues.find((issue) => issue.path[0] === field)?.message;

  it("speaks of the offer's amount, not a listing's price", () => {
    expect(messageFor(makeOfferSchema.safeParse({ ...valid, amount: '' }), 'amount')).toBe('validation.offer_amount_required');
    expect(messageFor(makeOfferSchema.safeParse({ ...valid, amount: '0' }), 'amount')).toBe('validation.offer_amount_positive');
    expect(messageFor(makeOfferSchema.safeParse({ ...valid, amount: '1,005' }), 'amount')).toBe('validation.offer_amount_cents');
  });

  it("speaks of the deposit's amount", () => {
    const base = { offer_id: PARENT, deposit_paid_on: '2026-11-28' };
    expect(messageFor(recordDepositSchema.safeParse({ ...base, deposit_amount: '' }), 'deposit_amount')).toBe('validation.deposit_amount_required');
    expect(messageFor(recordDepositSchema.safeParse({ ...base, deposit_amount: '-1' }), 'deposit_amount')).toBe('validation.deposit_amount_positive');
    expect(messageFor(recordDepositSchema.safeParse({ ...base, deposit_amount: '1,005' }), 'deposit_amount')).toBe('validation.deposit_amount_cents');
  });
});
