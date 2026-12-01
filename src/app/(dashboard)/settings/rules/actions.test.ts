import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';
import { DomainError } from '@/lib/errors';

let fake: FakeSupabase;
const saveAll = vi.fn();
const revalidated: string[] = [];

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => revalidated.push(path) }));
vi.mock('@/domain/exceptions/rules-repository', () => ({
  ExceptionRulesRepository: class {
    saveAll = saveAll;
  },
}));

const { saveExceptionRulesAction } = await import('./actions');

const defaults = () => [
  { key: 'owner_deactivated', enabled: true, threshold: 0, severity: 'critical' },
  { key: 'unassigned_inquiry', enabled: true, threshold: 15, severity: 'critical' },
  { key: 'deal_no_next_action', enabled: false, threshold: 0, severity: 'attention' },
  { key: 'deal_stale', enabled: true, threshold: 3, severity: 'attention' },
  { key: 'overdue_tasks', enabled: true, threshold: 0, severity: 'attention' },
  { key: 'deposit_no_contract', enabled: true, threshold: 7, severity: 'critical' },
  { key: 'mandate_expiring', enabled: true, threshold: 14, severity: 'attention' },
];

beforeEach(() => {
  fake = createFakeSupabase({ role: 'manager', userId: 'user-me', agencyId: 'agency-1' });
  saveAll.mockReset().mockResolvedValue(undefined);
  revalidated.length = 0;
});

describe('saveExceptionRulesAction (spec rules 19, 20, AD-070)', () => {
  it('saves all the rules in the table\'s order, in the caller\'s name, and refreshes the pages that read them', async () => {
    expect(await saveExceptionRulesAction(defaults())).toEqual({ success: true, data: undefined });

    const [agencyId, userId, rules] = saveAll.mock.calls[0];
    expect([agencyId, userId]).toEqual(['agency-1', 'user-me']);
    expect(rules.map((r: { key: string }) => r.key)).toEqual([
      'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated',
      'mandate_expiring', 'deposit_no_contract',
    ]);
    expect(revalidated).toEqual(expect.arrayContaining(['/exceptions', '/inquiries', '/settings/rules', '/today']));
  });

  it('refuses a broker before any write (AC-7)', async () => {
    fake = createFakeSupabase({ role: 'broker', userId: 'user-me', agencyId: 'agency-1' });

    expect(await saveExceptionRulesAction(defaults())).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(saveAll).not.toHaveBeenCalled();
  });

  it('refuses an out-of-range threshold and "Owner deactivated" off (AC-7)', async () => {
    const outOfRange = defaults().map((r) => (r.key === 'deal_stale' ? { ...r, threshold: 0 } : r));
    expect(await saveExceptionRulesAction(outOfRange)).toMatchObject({ success: false, error: 'SettingsRules.errors.threshold' });

    const off = defaults().map((r) => (r.key === 'owner_deactivated' ? { ...r, enabled: false } : r));
    expect(await saveExceptionRulesAction(off)).toMatchObject({ success: false, error: 'SettingsRules.errors.alwaysOn' });
    expect(saveAll).not.toHaveBeenCalled();
  });

  it('returns a save failure as an error result', async () => {
    saveAll.mockRejectedValue(new DomainError('errors.saveFailed'));
    expect(await saveExceptionRulesAction(defaults())).toMatchObject({ success: false, error: 'errors.saveFailed' });
  });
});
