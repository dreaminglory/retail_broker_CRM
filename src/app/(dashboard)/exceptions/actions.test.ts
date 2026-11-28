import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';
import { DomainError } from '@/lib/errors';

let fake: FakeSupabase;
const reassignDeal = vi.fn();
const reassignProperty = vi.fn();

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

const { reassignDealAction, reassignPropertyAction } = await import('./actions');

const ID = '11111111-1111-4111-8111-111111111111';
const TO = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  fake = createFakeSupabase({ role: 'manager', userId: 'user-me', agencyId: 'agency-1' });
  reassignDeal.mockReset().mockResolvedValue({});
  reassignProperty.mockReset().mockResolvedValue({});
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
