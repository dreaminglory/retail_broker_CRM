import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));

const { markNotificationsReadAction, markNotificationGroupReadAction, listNotificationsAction } = await import('./actions');

describe('notification actions (FR-NTF-05)', () => {
  beforeEach(() => {
    fake = createFakeSupabase({ role: 'broker', agencyId: 'agency-1' });
  });

  it('refuses ids that are not uuids before touching the database', async () => {
    const result = await markNotificationsReadAction(['not-a-uuid']);
    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('notifications');
  });

  it('refuses more than 200 ids at once', async () => {
    const ids = Array.from({ length: 201 }, () => crypto.randomUUID());
    const result = await markNotificationsReadAction(ids);
    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('notifications');
  });

  it('refuses a group span with a bad kind, actor or reversed times before touching the database', async () => {
    const span = { kind: 'deal_assigned', actorId: crypto.randomUUID(), from: '2026-12-08T10:00:00Z', to: '2026-12-08T10:01:00Z' };
    for (const bad of [
      { ...span, kind: 'contact_assigned' },
      { ...span, actorId: 'nobody' },
      { ...span, from: span.to, to: span.from },
      { ...span, from: 'yesterday' },
    ]) {
      expect((await markNotificationGroupReadAction(bad)).success).toBe(false);
    }
    expect(fake.touchedTables).not.toContain('notifications');
  });

  it('refuses a signed-out caller', async () => {
    fake = createFakeSupabase({ role: 'broker', signedOut: true });
    const result = await listNotificationsAction();
    expect(result.success).toBe(false);
  });
});
