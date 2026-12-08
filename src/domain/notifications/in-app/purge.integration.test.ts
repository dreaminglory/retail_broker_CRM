import { afterAll, expect, it } from 'vitest';
import { adminClient, describeServices, signInAs } from '@/test/supabase-test-client';
import { purgeReadNotifications } from './purge';

describeServices('purgeReadNotifications against the local stack (FR-NTF-06)', () => {
  const ids: string[] = [];

  afterAll(async () => {
    await adminClient().from('notifications').delete().in('id', ids);
  });

  it('deletes only read rows older than 90 days', async () => {
    const broker = await signInAs('broker2@alpha.bg');
    const admin = adminClient();
    // A fixed instant at the run's start, so the purge touches no other suite's recent rows.
    const now = new Date();
    const daysBefore = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    const row = (created: number, read: number | null) => ({
      agency_id: broker.agencyId,
      user_id: broker.userId,
      kind: 'task_assigned',
      entity_type: 'task',
      entity_id: crypto.randomUUID(),
      created_at: daysBefore(created),
      read_at: read === null ? null : daysBefore(read),
    });
    const { data, error } = await admin
      .from('notifications')
      .insert([row(91, 90), row(91, null), row(89, 80)])
      .select('id');
    expect(error).toBeNull();
    ids.push(...(data ?? []).map((r) => r.id as string));
    const [oldRead, oldUnread, recentRead] = ids;

    const deleted = await purgeReadNotifications(admin, now);

    expect(deleted).toBeGreaterThanOrEqual(1);
    const { data: left } = await admin.from('notifications').select('id').in('id', ids);
    expect((left ?? []).map((r) => r.id).sort()).toEqual([oldUnread, recentRead].sort());
    expect(oldRead).toBeDefined();
  });
});
