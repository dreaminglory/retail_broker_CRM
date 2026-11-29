import { beforeAll, expect, it } from 'vitest';
import { adminClient, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { deskWindowStart } from './desk-kpis';
import { InquiryRepository } from './repository';
import { InquiryService } from './service';

const TZ = 'Europe/Sofia';

describeServices('InquiryService.getDeskKpis against the local stack (FR-INQ-18, FR-INQ-19)', () => {
  let alpha: TestSession;
  let beta: TestSession;

  beforeAll(async () => {
    [alpha, beta] = await Promise.all([signInAs('broker@alpha.bg'), signInAs('broker@beta.bg')]);
  });

  async function deskRows(session: TestSession) {
    const now = new Date();
    return new InquiryRepository(session.db).findDeskKpiRows(session.agencyId, deskWindowStart(now, TZ).toISOString());
  }

  it('reads the agency\'s own inquiries only, imports and old closed ones left out (rule 5)', async () => {
    const rows = await deskRows(alpha);
    const callers = rows.map((row) => row.caller_name);

    for (const seeded of ['WV Replied 8 min', 'WV Replied 3 h', 'WV Dismissed', 'WV Known buyer']) {
      expect(callers).toContain(seeded);
    }
    expect(callers).not.toContain('WV Imported');
    expect(callers).not.toContain('WV Old 40 days');

    // No row of another agency. (Asked this way round: other suites delete their own Alpha
    // inquiries meanwhile, so re-reading the rows by id can come back shorter.)
    const { data: foreign } = await adminClient().from('inquiries').select('id').neq('agency_id', alpha.agencyId).in('id', rows.map((row) => row.id));
    expect(foreign).toEqual([]);

    const betaIds = new Set((await deskRows(beta)).map((row) => row.id));
    expect(rows.some((row) => betaIds.has(row.id))).toBe(false);
  });

  it('computes the figures from those rows', async () => {
    const kpis = await new InquiryService(alpha.db).getDeskKpis(alpha.agencyId, TZ);

    // The seed's replies (8, 12, 25, 40, 180 min) are measured; other suites only add near-instant ones.
    expect(kpis.replies).toBeGreaterThanOrEqual(5);
    expect(kpis.medianReplyMinutes).not.toBeNull();
    expect(kpis.medianReplyMinutes!).toBeLessThanOrEqual(40);
    // The seed has new inquiries hours and a day old (other suites may take some of them).
    expect(kpis.waiting).toBeGreaterThan(0);
    expect(kpis.longestWaiter).not.toBeNull();
    expect(kpis.conversionPercent).not.toBeNull();
  });
});
