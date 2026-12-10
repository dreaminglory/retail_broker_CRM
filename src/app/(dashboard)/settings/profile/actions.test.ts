import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: () => {} }) }));

const { updateDigestEnabledAction, updateNotificationPrefAction, updateWeeklyReportEnabledAction } = await import('./actions');

describe('updateDigestEnabledAction', () => {
  beforeEach(() => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', tables: { profiles: { id: 'user-me' } } });
  });

  it("changes only the signed-in user's own profile", async () => {
    const result = await updateDigestEnabledAction(false);

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.writes).toEqual([{ table: 'profiles', op: 'update', values: { digest_enabled: false } }]);
    expect(fake.filters).toEqual([{ table: 'profiles', column: 'id', value: 'user-me' }]);
  });

  it('refuses a caller with no session, without touching profiles', async () => {
    fake = createFakeSupabase({ role: 'broker', signedOut: true });

    const result = await updateDigestEnabledAction(false);

    expect(result).toEqual({ success: false, error: 'errors.unauthorized' });
    expect(fake.touchedTables).not.toContain('profiles');
  });

  it('refuses a value that is not a boolean, without touching profiles', async () => {
    const result = await updateDigestEnabledAction('false' as unknown as boolean);

    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('profiles');
  });

  it('returns an error instead of throwing when the save fails', async () => {
    fake = createFakeSupabase({ role: 'broker', failingTables: ['profiles'] });

    const result = await updateDigestEnabledAction(true);

    expect(result).toEqual({ success: false, error: 'errors.saveFailed' });
  });
});

describe('updateNotificationPrefAction (FR-NTF-06)', () => {
  beforeEach(() => {
    fake = createFakeSupabase({
      role: 'broker',
      userId: 'user-me',
      tables: { profiles: { id: 'user-me', notification_prefs: { deal_assigned: false } } },
    });
  });

  it("turns one kind off in one statement, without reading or rewriting the user's other kinds", async () => {
    const result = await updateNotificationPrefAction('task_assigned', false);

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.rpcCalls).toEqual([{ fn: 'set_notification_pref', args: { p_kind: 'task_assigned', p_enabled: false } }]);
    expect(fake.touchedTables).not.toContain('profiles');
    expect(fake.writes).toEqual([]);
  });

  it('shows a save error when the database refuses', async () => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', rpcErrors: { set_notification_pref: { message: 'boom' } } });
    const result = await updateNotificationPrefAction('task_assigned', false);
    expect(result).toEqual({ success: false, error: 'errors.saveFailed' });
  });

  it('refuses an unknown kind without touching profiles', async () => {
    const result = await updateNotificationPrefAction('mentions', false);
    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('profiles');
  });

  it('refuses a caller with no session', async () => {
    fake = createFakeSupabase({ role: 'broker', signedOut: true });
    const result = await updateNotificationPrefAction('task_assigned', false);
    expect(result).toEqual({ success: false, error: 'errors.unauthorized' });
    expect(fake.touchedTables).not.toContain('profiles');
  });
});

describe('updateWeeklyReportEnabledAction (manager-insight weekly owner report)', () => {
  it.each(['owner', 'manager'])('lets a %s turn the report off, on their own profile only', async (role) => {
    fake = createFakeSupabase({ role, userId: 'user-me', tables: { profiles: { id: 'user-me' } } });

    const result = await updateWeeklyReportEnabledAction(false);

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.writes).toEqual([{ table: 'profiles', op: 'update', values: { weekly_report_enabled: false } }]);
    expect(fake.filters).toContainEqual({ table: 'profiles', column: 'id', value: 'user-me' });
  });

  it('refuses a broker without touching profiles', async () => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', tables: { profiles: { id: 'user-me' } } });

    const result = await updateWeeklyReportEnabledAction(false);

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('profiles');
    expect(fake.writes).toEqual([]);
  });

  it('refuses a caller with no session, without touching profiles', async () => {
    fake = createFakeSupabase({ role: 'owner', signedOut: true });

    const result = await updateWeeklyReportEnabledAction(false);

    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('profiles');
  });

  it('refuses a value that is not a boolean, without touching profiles', async () => {
    fake = createFakeSupabase({ role: 'owner', userId: 'user-me' });

    const result = await updateWeeklyReportEnabledAction('false' as unknown as boolean);

    expect(result.success).toBe(false);
    expect(fake.touchedTables).not.toContain('profiles');
  });

  it('returns an error instead of throwing when the save fails', async () => {
    fake = createFakeSupabase({ role: 'owner', failingTables: ['profiles'] });

    expect(await updateWeeklyReportEnabledAction(true)).toEqual({ success: false, error: 'errors.saveFailed' });
  });
});
