import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runDueAgencies = vi.fn();
const purgeReadNotifications = vi.fn();
const snapshotDueAgencies = vi.fn();

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdmin: () => ({}) }));
vi.mock('@/domain/notifications/mailer', () => ({ createMailer: () => ({ send: vi.fn() }) }));
vi.mock('@/domain/notifications/in-app/purge', () => ({ purgeReadNotifications: (...args: unknown[]) => purgeReadNotifications(...args) }));
vi.mock('@/domain/exceptions/snapshots', () => ({
  ExceptionSnapshotService: class {
    runDueAgencies = snapshotDueAgencies;
  },
}));
vi.mock('@/domain/notifications/service', () => ({
  NotificationService: class {
    runDueAgencies = runDueAgencies;
  },
}));

import { GET } from './route';

const RESULT = {
  agencies: 2, due: 2, agenciesFailed: 0, sent: 3, failed: 0, skipped: 1, alreadyDone: 0,
  weekly: { sent: 0, failed: 0, skipped: 0, alreadyDone: 0, agenciesFailed: 0 },
};
const URL_BASE = 'http://localhost:3000/api/cron/daily-digest';

function call(query = '', headers: Record<string, string> = { authorization: 'Bearer s3cret' }) {
  return GET(new Request(`${URL_BASE}${query}`, { headers }));
}

describe('GET /api/cron/daily-digest', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 's3cret');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    runDueAgencies.mockReset().mockResolvedValue(RESULT);
    purgeReadNotifications.mockReset().mockResolvedValue(4);
    snapshotDueAgencies.mockReset().mockResolvedValue({ due: 2, written: 9, failed: 0 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses every call while no secret is configured', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await call('', { authorization: 'Bearer ' });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'cron_disabled' });
    expect(runDueAgencies).not.toHaveBeenCalled();
  });

  it('refuses a missing or wrong secret with 401', async () => {
    const attempts: Record<string, string>[] = [{}, { authorization: 'Bearer wrong' }, { authorization: 's3cret' }, { authorization: 'Bearer s3cre' }];
    for (const headers of attempts) {
      expect((await call('', headers)).status).toBe(401);
    }
    expect(runDueAgencies).not.toHaveBeenCalled();
  });

  it('runs the due agencies and returns the counts', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject(RESULT);
    expect(runDueAgencies).toHaveBeenCalledTimes(1);
  });

  it('purges read notifications older than 90 days with the same clock (FR-NTF-06)', async () => {
    const response = await call('?now=2026-11-02T06:10:00Z');

    expect(await response.json()).toMatchObject({ purged: 4 });
    expect(purgeReadNotifications).toHaveBeenCalledWith(expect.anything(), new Date('2026-11-02T06:10:00Z'));
  });

  it('still answers with the digest counts when the purge fails', async () => {
    purgeReadNotifications.mockRejectedValue(new Error('database is down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ...RESULT, purged: null });
  });

  it('takes the clock from ?now= outside production', async () => {
    await call('?now=2026-11-02T06:10:00Z');

    expect(runDueAgencies).toHaveBeenCalledWith(new Date('2026-11-02T06:10:00Z'));
  });

  it('rejects an unreadable ?now=', async () => {
    const response = await call('?now=yesterday');

    expect(response.status).toBe(400);
    expect(runDueAgencies).not.toHaveBeenCalled();
  });

  it('takes the exception snapshot with the same clock, before the digest (AD-086)', async () => {
    const response = await call('?now=2026-11-07T06:10:00Z');

    expect(await response.json()).toMatchObject({ snapshots: { due: 2, written: 9, failed: 0 } });
    expect(snapshotDueAgencies).toHaveBeenCalledWith(new Date('2026-11-07T06:10:00Z'));
    expect(snapshotDueAgencies.mock.invocationCallOrder[0]).toBeLessThan(runDueAgencies.mock.invocationCallOrder[0]);
  });

  it('still sends the digest when the snapshot fails', async () => {
    snapshotDueAgencies.mockRejectedValue(new Error('snapshot broke'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ...RESULT, snapshots: null });
    expect(runDueAgencies).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('Exception snapshot run failed:', expect.any(Error));
    error.mockRestore();
  });

  it('ignores ?now= in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const before = Date.now();

    // A past instant, so honouring it would put the clock before `before`.
    await call('?now=2026-01-05T06:10:00Z');

    const used = runDueAgencies.mock.calls[0][0] as Date;
    expect(used.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('reports a failed run as 500 without sending a partial 200', async () => {
    runDueAgencies.mockRejectedValue(new Error('database is down'));

    const response = await call();

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: 'run_failed' });
  });

  it('needs the app URL in production, where there is no localhost to fall back to', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');

    expect((await call()).status).toBe(500);
    expect(runDueAgencies).not.toHaveBeenCalled();
  });
});
