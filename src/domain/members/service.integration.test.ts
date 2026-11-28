import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { MemberRepository } from './repository';
import { MemberService } from './service';

// The service also sends invitations with the service-role client (server-only); not used here.
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdmin: () => { throw new Error('not in this suite'); } }));

/**
 * Open work as the deactivate dialog reads it (AD-068). Read-only: the seeded broker2 keeps
 * their work, which the handover E2E moves; the move itself is covered by 108-member-handover.sql.
 */
describeServices('MemberService.getOpenWork against the local stack', () => {
  let owner: TestSession;
  let broker2: TestSession;

  beforeAll(async () => {
    owner = await signInAs('owner@alpha.bg');
    broker2 = await signInAs('broker2@alpha.bg');
  });

  it("counts broker2's seeded open work, not their closed deals or completed tasks", async () => {
    const work = await new MemberService(owner.db).getOpenWork(owner.agencyId, broker2.userId);

    expect(work).toEqual({ deals: 2, inquiries: 1, properties: 1, tasks: 2 });
  });

  it('counts nothing through another agency', async () => {
    const outsider = await signInAs('owner@beta.bg');

    expect(await new MemberService(outsider.db).getOpenWork(outsider.agencyId, broker2.userId)).toEqual({
      deals: 0,
      inquiries: 0,
      properties: 0,
      tasks: 0,
    });
    expect(await new MemberService(owner.db).getOpenWork(outsider.agencyId, broker2.userId)).toEqual({
      deals: 0,
      inquiries: 0,
      properties: 0,
      tasks: 0,
    });
  });
});

describeServices('MemberRepository.getDeactivatedNames against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let owner: TestSession;
  let goneId: string;

  beforeAll(async () => {
    admin = adminClient();
    owner = await signInAs('owner@alpha.bg');
    const stamp = Date.now();
    const { data, error } = await admin.auth.admin.createUser({
      email: `gone-${stamp}@alpha.test`,
      password: `pw-${stamp}-x`,
      email_confirm: true,
      user_metadata: { display_name: 'Dora Gone' },
    });
    if (error) throw error;
    goneId = data.user.id;
    const { data: membership, error: insertError } = await admin
      .from('agency_memberships')
      .insert({ agency_id: owner.agencyId, user_id: goneId, role: 'broker', status: 'deactivated' })
      .select('id')
      .single();
    if (insertError) throw insertError;
    cleanup.track('agency_memberships', membership.id as string);
  });

  afterAll(async () => {
    await cleanup.run();
    if (goneId) await admin.auth.admin.deleteUser(goneId);
  });

  it('names only members deactivated in the agency (rule 13)', async () => {
    const broker2 = await signInAs('broker2@alpha.bg');

    expect(await new MemberRepository(owner.db).getDeactivatedNames(owner.agencyId, [goneId, broker2.userId, crypto.randomUUID()])).toEqual({
      [goneId]: 'Dora Gone',
    });
  });

  it('names nobody through another agency', async () => {
    const beta = await signInAs('owner@beta.bg');

    expect(await new MemberRepository(beta.db).getDeactivatedNames(beta.agencyId, [goneId])).toEqual({});
  });
});
