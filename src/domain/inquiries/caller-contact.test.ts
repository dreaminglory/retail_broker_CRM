import { describe, expect, it } from 'vitest';
import { callerSource, pickOneContact, priceVsBudget } from './caller-contact';

const base = {
  status: 'new' as const,
  contact_id: null,
  opportunity_id: null,
  caller_phone: '+359888111222',
  caller_email: null,
};

describe('callerSource', () => {
  it('looks the caller up by phone or email when the inquiry has no contact', () => {
    expect(callerSource(base)).toEqual({ kind: 'lookup' });
    expect(callerSource({ ...base, caller_phone: null, caller_email: 'a@b.bg' })).toEqual({ kind: 'lookup' });
  });

  it('uses the inquiry contact when it has one', () => {
    expect(callerSource({ ...base, contact_id: 'c1' })).toEqual({ kind: 'contact', contactId: 'c1' });
  });

  it('uses the deal a converted inquiry went to (rule 3)', () => {
    expect(callerSource({ ...base, status: 'converted', contact_id: 'c1', opportunity_id: 'o1' })).toEqual({
      kind: 'deal',
      opportunityId: 'o1',
    });
    expect(callerSource({ ...base, status: 'converted' })).toEqual({ kind: 'none' });
  });

  it('shows nothing for a dismissed inquiry or one with no phone or email', () => {
    expect(callerSource({ ...base, status: 'dismissed', contact_id: 'c1' })).toEqual({ kind: 'none' });
    expect(callerSource({ ...base, caller_phone: null })).toEqual({ kind: 'none' });
  });

  it('treats contacted like new', () => {
    expect(callerSource({ ...base, status: 'contacted' })).toEqual({ kind: 'lookup' });
  });
});

describe('pickOneContact', () => {
  it('returns the one contact, also when several of its methods matched', () => {
    expect(pickOneContact(['c1'])).toBe('c1');
    expect(pickOneContact(['c1', 'c1'])).toBe('c1');
  });

  it('returns none for no contact or two contacts (rule 2)', () => {
    expect(pickOneContact([])).toBeNull();
    expect(pickOneContact(['c1', 'c2'])).toBeNull();
  });
});

describe('priceVsBudget', () => {
  it('states how far over the top of the budget the price is', () => {
    expect(priceVsBudget(206_000, 150_000, 200_000)).toEqual({ kind: 'over', percent: 3 });
    expect(priceVsBudget(200_100, null, 200_000)).toEqual({ kind: 'over', percent: 1 });
  });

  it('states how far under the bottom of the budget the price is', () => {
    expect(priceVsBudget(135_000, 150_000, 200_000)).toEqual({ kind: 'under', percent: 10 });
  });

  it('says within when the price is in the range, bounds included', () => {
    expect(priceVsBudget(185_000, 150_000, 200_000)).toEqual({ kind: 'within' });
    expect(priceVsBudget(200_000, 150_000, 200_000)).toEqual({ kind: 'within' });
    expect(priceVsBudget(150_000, 150_000, null)).toEqual({ kind: 'within' });
  });

  it('has nothing to say without a budget', () => {
    expect(priceVsBudget(185_000, null, null)).toBeNull();
  });
});
