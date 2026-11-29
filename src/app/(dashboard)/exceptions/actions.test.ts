import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';
import { DomainError } from '@/lib/errors';

let fake: FakeSupabase;
const reassignDeal = vi.fn();
const reassignProperty = vi.fn();
const snooze = vi.fn();
const endSnooze = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/domain/opportunities/service', () => ({
  OpportunityService: class {
    reassign = reassignDeal;
  },
}));
vi.mock('@/domain/properties/service', () => ({
  PropertyService: class {
    reassign = reassignProperty;
  },
}));

vi.mock('@/domain/exceptions/snooze-service', () => ({
  ExceptionSnoozeService: class {
    snooze = snooze;
    end = endSnooze;
  },
}));
vi.mock('@/domain/agencies/settings', () => ({
  getAgencySettings: async () => ({ timezone: 'Europe/Sofia' }),
}));

const { endSnoozeAction, reassignDealAction, reassignPropertyAction, snoozeExceptionAction } = await import('./actions');

const ID = '11111111-1111-4111-8111-111111111111';
const TO = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  fake = createFakeSupabase({ role: 'manager', userId: 'user-me', agencyId: 'agency-1' });
  reassignDeal.mockReset().mockResolvedValue({});
  reassignProperty.mockReset().mockResolvedValue({});
  snooze.mockReset().mockResolvedValue('snooze-1');
  endSnooze.mockReset().mockResolvedValue(undefined);
  vi.useRealTimers();
});

describe('Owner deactivated reassign actions (rule 12)', () => {
  it('reassigns a deal and a property in the agency', async () => {
    expect(await reassignDealAction(ID, TO)).toEqual({ success: true, data: undefined });
    expect(reassignDeal).toHaveBeenCalledWith(ID, 'agency-1', TO);

    expect(await reassignPropertyAction(ID, TO)).toEqual({ success: true, data: undefined });
    expect(reassignProperty).toHaveBeenCalledWith(ID, 'agency-1', TO);
  });

  it('refuses a broker, as the Exceptions page does', async () => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', agencyId: 'agency-1' });

    expect(await reassignDealAction(ID, TO)).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(reassignDeal).not.toHaveBeenCalled();
  });

  it('refuses ids that are not uuids', async () => {
    expect((await reassignPropertyAction(ID, 'someone')).success).toBe(false);
    expect(reassignProperty).not.toHaveBeenCalled();
  });

  it('returns a service refusal as an error result', async () => {
    reassignDeal.mockRejectedValue(new DomainError('errors.assignee_not_member'));

    expect(await reassignDealAction(ID, TO)).toMatchObject({ success: false, error: 'errors.assignee_not_member' });
  });
});

describe('Snooze actions (spec rule 17, AD-071)', () => {
  // 2026-11-29 12:00 in Sofia.
  const at = () => vi.useFakeTimers({ now: new Date('2026-11-29T10:00:00Z'), toFake: ['Date'] });

  it('snoozes a deal item until the chosen agency date, with the trimmed reason', async () => {
    at();
    const result = await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-12-01', reason: ' Чака банката ' });

    expect(result).toEqual({ success: true, data: 'snooze-1' });
    expect(snooze).toHaveBeenCalledWith({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-12-01', reason: 'Чака банката' }, 'Europe/Sofia');
  });

  it('refuses a broker, as the Exceptions page does', async () => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', agencyId: 'agency-1' });

    expect(await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-12-01' })).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(await endSnoozeAction(ID)).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(snooze).not.toHaveBeenCalled();
    expect(endSnooze).not.toHaveBeenCalled();
  });

  it('refuses today and a date more than 31 agency days ahead before calling the database', async () => {
    at();
    expect(await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-11-29' })).toMatchObject({
      success: false,
      error: 'ExceptionsPage.snooze.errors.until',
    });
    expect(await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-12-31' })).toMatchObject({ success: false });
    expect(snooze).not.toHaveBeenCalled();
  });

  it('refuses a non-deal rule', async () => {
    expect((await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'unassigned_inquiry', date: '2026-12-01' })).success).toBe(false);
    expect(snooze).not.toHaveBeenCalled();
  });

  it('returns an RPC refusal as an error result', async () => {
    at();
    snooze.mockRejectedValue(new DomainError('ExceptionsPage.snooze.errors.critical'));

    expect(await snoozeExceptionAction({ opportunityId: ID, ruleKey: 'deal_stale', date: '2026-12-01' })).toMatchObject({
      success: false,
      error: 'ExceptionsPage.snooze.errors.critical',
    });
  });

  it('ends a snooze ("Върни сега")', async () => {
    expect(await endSnoozeAction(ID)).toEqual({ success: true, data: undefined });
    expect(endSnooze).toHaveBeenCalledWith(ID);
    expect((await endSnoozeAction('not-a-uuid')).success).toBe(false);
  });
});
