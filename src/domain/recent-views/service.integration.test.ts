import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { ContactService } from '@/domain/contacts/service';
import { ContactMergeService } from '@/domain/contacts/merge';
import { RecentViewService } from './service';

describeServices('RecentViewService against the local stack (FR-SHL-02, AC-8)', () => {
  const cleanup = createRowCleanup();
  let manager: TestSession;
  let beta: TestSession;
  let recent: RecentViewService;

  beforeAll(async () => {
    manager = await signInAs('manager@alpha.bg');
    beta = await signInAs('manager@beta.bg');
    recent = new RecentViewService(manager.db);
    await adminClient().from('recent_views').delete().eq('user_id', manager.userId);
  });

  afterAll(async () => {
    await adminClient().from('recent_views').delete().eq('user_id', manager.userId);
    await cleanup.run();
  });

  async function contact(db: TestSession, name: string) {
    const created = await new ContactService(db.db).create(db.agencyId, db.userId, { type: 'person', first_name: name });
    cleanup.track('contacts', created.id);
    return created;
  }

  it('lists the record opened last first, with its title', async () => {
    const first = await contact(manager, `Recent${crypto.randomUUID().slice(0, 6)}`);
    const second = await contact(manager, `Recent${crypto.randomUUID().slice(0, 6)}`);
    await recent.record('contact', first.id);
    await recent.record('contact', second.id);

    const items = await recent.list(manager.userId, manager.agencyId);
    expect(items.slice(0, 2).map((item) => item.id)).toEqual([second.id, first.id]);
    expect(items[0].title).toBe(second.display_name);
  });

  it('drops a contact that lost a merge', async () => {
    const winner = await contact(manager, `Winner${crypto.randomUUID().slice(0, 6)}`);
    const loser = await contact(manager, `Loser${crypto.randomUUID().slice(0, 6)}`);
    await recent.record('contact', loser.id);
    await new ContactMergeService(manager.db).merge(manager.agencyId, winner.id, loser.id);

    const items = await recent.list(manager.userId, manager.agencyId, 20);
    expect(items.map((item) => item.id)).not.toContain(loser.id);
  });

  it("refuses another agency's record", async () => {
    const foreign = await contact(beta, `Foreign${crypto.randomUUID().slice(0, 6)}`);
    await expect(recent.record('contact', foreign.id)).rejects.toThrow();
  });
});
