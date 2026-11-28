import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/lib/actions';
import { MemberService } from './service';

const inviteUserByEmail = vi.fn();
const createInvitation = vi.fn();
const getMembership = vi.fn();
const countOpenWork = vi.fn();

vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdmin: () => ({ auth: { admin: { inviteUserByEmail } } }),
}));
vi.mock('./repository', () => ({
  MemberRepository: class {
    getAgencyMembers = async () => [];
    createInvitation = createInvitation;
    getMembership = getMembership;
    countOpenWork = countOpenWork;
  },
}));

const CTX = { agencyId: 'agency-1', userId: 'user-1', role: 'owner' } as AuthContext;

const invite = () => new MemberService({} as SupabaseClient).inviteMember(CTX, 'new@alpha.bg', 'broker');

describe('MemberService.inviteMember', () => {
  beforeEach(() => {
    inviteUserByEmail.mockReset().mockResolvedValue({ data: { user: { id: 'invited-1' } }, error: null });
    createInvitation.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends the invite link to the configured app URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://crm.example.bg');
    vi.stubEnv('NODE_ENV', 'production');

    await invite();

    expect(inviteUserByEmail.mock.calls[0][1].redirectTo).toBe('https://crm.example.bg/auth/callback?next=/update-password');
  });

  it('falls back to localhost outside production', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('NODE_ENV', 'development');

    await invite();

    expect(inviteUserByEmail.mock.calls[0][1].redirectTo).toBe('http://localhost:3000/auth/callback?next=/update-password');
  });

  it('refuses to invite in production without an app URL, so no broken link goes out', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('NODE_ENV', 'production');

    await expect(invite()).rejects.toMatchObject({ code: 'errors.members.invite_failed' });

    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(createInvitation).not.toHaveBeenCalled();
  });
});

describe('MemberService.resendInvitation', () => {
  const rpc = vi.fn();
  const membershipId = '11111111-1111-4111-8111-111111111111';
  const resend = (timeZone?: string) =>
    new MemberService({ rpc } as unknown as SupabaseClient).resendInvitation(CTX, membershipId, timeZone);
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://crm.example.bg');
    vi.stubEnv('NODE_ENV', 'production');
    rpc.mockReset().mockImplementation(async () => {
      calls.push('claim');
      return { data: { email: 'pending@alpha.bg', role: 'broker', user_id: 'u1' }, error: null };
    });
    inviteUserByEmail.mockReset().mockImplementation(async () => {
      calls.push('send');
      return { data: { user: { id: 'u1' } }, error: null };
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('claims first, then sends the same invitation again', async () => {
    await resend();

    expect(calls).toEqual(['claim', 'send']);
    expect(rpc).toHaveBeenCalledWith('claim_invitation_resend', { p_membership_id: membershipId });
    expect(inviteUserByEmail).toHaveBeenCalledWith('pending@alpha.bg', {
      data: { invited_by: 'user-1', agency_id: 'agency-1' },
      redirectTo: 'https://crm.example.bg/auth/callback?next=/update-password',
    });
  });

  it('sends nothing when the claim is refused', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'errors.forbidden' } });

    await expect(resend()).rejects.toMatchObject({ code: 'errors.forbidden' });

    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it('says when it can be resent after a repeat within 5 minutes', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'errors.members.resend_too_soon', details: '2026-11-06T14:10:00+00:00' },
    });

    await expect(resend('Europe/Sofia')).rejects.toMatchObject({
      code: 'errors.members.resend_too_soon',
      params: { time: '16:10' },
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it('reports a failed send and does not hide it', async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: 'smtp down' } });

    await expect(resend()).rejects.toMatchObject({ code: 'errors.members.invite_failed' });
  });

  it('does not claim when the app URL is missing, so the cooldown is not used up', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');

    await expect(resend()).rejects.toMatchObject({ code: 'errors.members.invite_failed' });

    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('MemberService.deactivateMember (AD-068)', () => {
  const rpc = vi.fn();
  const membershipId = '22222222-2222-4222-8222-222222222222';
  const handTo = '33333333-3333-4333-8333-333333333333';
  const service = () => new MemberService({ rpc } as unknown as SupabaseClient);

  beforeEach(() => rpc.mockReset());

  it('hands the work over and deactivates in one RPC, returning what moved', async () => {
    rpc.mockResolvedValue({ data: { deals: 2, inquiries: 1, properties: 0, tasks: 5 }, error: null });

    const moved = await service().deactivateMember(membershipId, handTo);

    expect(rpc).toHaveBeenCalledWith('deactivate_member', { p_membership_id: membershipId, p_hand_to_user_id: handTo });
    expect(moved).toEqual({ deals: 2, inquiries: 1, properties: 0, tasks: 5 });
  });

  it('keeps the work where it is when no one is chosen', async () => {
    rpc.mockResolvedValue({ data: { deals: 0, inquiries: 0, properties: 0, tasks: 0 }, error: null });

    await service().deactivateMember(membershipId, null);

    expect(rpc).toHaveBeenCalledWith('deactivate_member', { p_membership_id: membershipId, p_hand_to_user_id: null });
  });

  it('turns a refused handover into its error key', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'errors.members.hand_to_invalid' } });

    await expect(service().deactivateMember(membershipId, handTo)).rejects.toMatchObject({
      code: 'errors.members.hand_to_invalid',
    });
  });
});

describe('MemberService.getOpenWorkForMembership (AD-068)', () => {
  const service = () => new MemberService({} as SupabaseClient);

  beforeEach(() => {
    getMembership.mockReset();
    countOpenWork.mockReset().mockResolvedValue({ deals: 1, inquiries: 2, properties: 3, tasks: 4 });
  });

  it('counts the open work of the membership user in the agency', async () => {
    getMembership.mockResolvedValue({ id: 'm-1', user_id: 'leaver', agency_id: 'agency-1' });

    expect(await service().getOpenWorkForMembership('agency-1', 'm-1')).toEqual({ deals: 1, inquiries: 2, properties: 3, tasks: 4 });
    expect(countOpenWork).toHaveBeenCalledWith('agency-1', 'leaver');
  });

  it('does not find a membership of another agency', async () => {
    getMembership.mockResolvedValue({ id: 'm-1', user_id: 'leaver', agency_id: 'agency-2' });

    await expect(service().getOpenWorkForMembership('agency-1', 'm-1')).rejects.toMatchObject({ code: 'errors.not_found' });
    expect(countOpenWork).not.toHaveBeenCalled();
  });
});
