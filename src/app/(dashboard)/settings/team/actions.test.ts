import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';
import { DomainError } from '@/lib/errors';

let fake: FakeSupabase;
const resendInvitation = vi.fn();
const deactivateMember = vi.fn();
const getOpenWorkForMembership = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/domain/agencies/settings', () => ({
  getAgencySettings: async () => ({ timezone: 'Europe/Sofia' }),
}));
vi.mock('@/domain/members/service', () => ({
  MemberService: class {
    resendInvitation = resendInvitation;
    deactivateMember = deactivateMember;
    getOpenWorkForMembership = getOpenWorkForMembership;
  },
}));

const { resendInvitation: resendInvitationAction, deactivateMember: deactivateMemberAction, getMemberOpenWork } = await import('./actions');

const MEMBERSHIP = '11111111-1111-4111-8111-111111111111';

function form(membershipId: string | null): FormData {
  const data = new FormData();
  if (membershipId) data.set('membershipId', membershipId);
  return data;
}

beforeEach(() => {
  fake = createFakeSupabase({ role: 'owner', userId: 'user-me', agencyId: 'agency-1' });
  resendInvitation.mockReset().mockResolvedValue(undefined);
  getOpenWorkForMembership.mockReset().mockResolvedValue({ deals: 1, inquiries: 0, properties: 0, tasks: 2 });
  deactivateMember.mockReset().mockResolvedValue({ deals: 2, inquiries: 0, properties: 1, tasks: 3 });
});

describe('resendInvitation action', () => {
  it('resends with the agency timezone and returns success', async () => {
    const result = await resendInvitationAction(form(MEMBERSHIP));

    expect(result).toEqual({ success: true, data: undefined });
    expect(resendInvitation).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 'agency-1' }), MEMBERSHIP, 'Europe/Sofia');
  });

  it('returns a validation error without calling the service for a missing id', async () => {
    const result = await resendInvitationAction(form(null));

    expect(result.success).toBe(false);
    expect(resendInvitation).not.toHaveBeenCalled();
  });

  it('returns the service refusal as an error result', async () => {
    resendInvitation.mockRejectedValue(new DomainError('errors.members.resend_too_soon', undefined, { time: '16:10' }));

    const result = await resendInvitationAction(form(MEMBERSHIP));

    expect(result).toMatchObject({ success: false, error: 'errors.members.resend_too_soon' });
  });
});

describe('deactivateMember action (AD-068)', () => {
  const HAND_TO = '22222222-2222-4222-8222-222222222222';
  const deactivateForm = (handTo: string) => {
    const data = form(MEMBERSHIP);
    data.set('handToUserId', handTo);
    return data;
  };

  it('hands the work to the chosen member and returns what moved', async () => {
    const result = await deactivateMemberAction(deactivateForm(HAND_TO));

    expect(result).toEqual({ success: true, data: { deals: 2, inquiries: 0, properties: 1, tasks: 3 } });
    expect(deactivateMember).toHaveBeenCalledWith(MEMBERSHIP, HAND_TO);
  });

  it('keeps the work with them when no one is chosen', async () => {
    await deactivateMemberAction(deactivateForm(''));

    expect(deactivateMember).toHaveBeenCalledWith(MEMBERSHIP, null);
  });

  it('refuses a manager before calling the service', async () => {
    fake = createFakeSupabase({ role: 'manager', userId: 'user-me', agencyId: 'agency-1' });

    const result = await deactivateMemberAction(deactivateForm(HAND_TO));

    expect(result).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(deactivateMember).not.toHaveBeenCalled();
  });

  it('refuses a hand-to that is not an id', async () => {
    const result = await deactivateMemberAction(deactivateForm('someone'));

    expect(result.success).toBe(false);
    expect(deactivateMember).not.toHaveBeenCalled();
  });
});

describe('getMemberOpenWork action', () => {
  it('returns the open work counts for an owner', async () => {
    expect(await getMemberOpenWork(MEMBERSHIP)).toEqual({ success: true, data: { deals: 1, inquiries: 0, properties: 0, tasks: 2 } });
    expect(getOpenWorkForMembership).toHaveBeenCalledWith('agency-1', MEMBERSHIP);
  });

  it('refuses anyone but an owner', async () => {
    fake = createFakeSupabase({ role: 'manager', userId: 'user-me', agencyId: 'agency-1' });

    expect(await getMemberOpenWork(MEMBERSHIP)).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(getOpenWorkForMembership).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a uuid', async () => {
    expect((await getMemberOpenWork('nope')).success).toBe(false);
  });
});
