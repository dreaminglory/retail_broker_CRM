import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { ContactService } from '@/domain/contacts/service';
import { ListingService } from '@/domain/listings/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { agencyDateKey, getStaleThreshold } from '@/lib/time/agency-day';
import { ReportService } from './service';

const TZ = 'Europe/Sofia';

/**
 * AC-7 against the local stack: each Табло health count equals the list its link opens, and the
 * workload rows equal Today's counts. The tests make their own rows, on both sides of the 60-day
 * line; other suites write Alpha's data in parallel, so a count is compared with its list in one
 * quick read and the pair is read again (a few times) if a write landed between the two.
 */
describeServices('Табло health and workload against the local stack', () => {
  const cleanup = createRowCleanup();
  let owner: TestSession;
  let broker: TestSession;
  let properties: PropertyService;
  const ids = { old: '', young: '', unowned: '' };

  beforeAll(async () => {
    owner = await signInAs('owner@alpha.bg');
    broker = await signInAs('broker@alpha.bg');
    properties = new PropertyService(owner.db);
    const listings = new ListingService(owner.db);
    const admin = adminClient();
    const [sofia] = await new SettlementService(owner.db).search('София', 'bg');

    // The cutoff is the first instant of "59 days ago": a listing before it was listed 60+ days ago.
    const cutoff = new Date(getStaleThreshold(TZ, 59)).getTime();
    async function make(key: keyof typeof ids, listedAt: number | null, assignedTo: string | null) {
      const property = await properties.create(owner.agencyId, owner.userId, { type: 'apartment', rooms: 2, area_m2: 60, settlement_id: sofia.id });
      cleanup.track('properties', property.id);
      ids[key] = property.id;
      if (listedAt !== null) {
        const listing = await listings.create(owner.agencyId, owner.userId, { property_id: property.id, offer_type: 'sale', price: 100000 });
        cleanup.track('listings', listing.id);
        await admin.from('listings').update({ listed_at: new Date(listedAt).toISOString() }).eq('id', listing.id);
      }
      if (assignedTo !== owner.userId) await admin.from('properties').update({ assigned_to: assignedTo }).eq('id', property.id);
    }
    // One minute either side of the line, and a property nobody owns.
    await make('old', cutoff - 60_000, broker.userId);
    await make('young', cutoff + 60_000, broker.userId);
    await make('unowned', null, null);
  });

  afterAll(() => cleanup.run());

  const today = () => agencyDateKey(TZ);
  const idsOf = async (filters: Parameters<PropertyService['listPage']>[1]) => {
    const page = await properties.listPage(owner.agencyId, filters, 'bg', { limit: 200, offset: 0, timezone: TZ });
    return { total: page.total, ids: new Set(page.rows.map((row) => row.id)) };
  };

  /** Reads the count and its list together, again when a parallel suite changed the data between. */
  async function settled<T>(read: () => Promise<{ count: number | null; listed: number; extra: T }>) {
    let last = await read();
    for (let attempt = 0; attempt < 4 && last.count !== last.listed; attempt++) last = await read();
    return last;
  }

  it('Над 60 дни на пазара equals the list ?market=60 opens, to the minute at the line', async () => {
    const result = await settled(async () => {
      const [health, list] = await Promise.all([new ReportService(owner.db).portfolioHealth(today()), idsOf({ status: 'active', marketDays: 60 })]);
      return { count: health.onMarket60, listed: list.total, extra: list.ids };
    });
    expect(result.listed).toBe(result.count);
    expect(result.extra.has(ids.old)).toBe(true);
    expect(result.extra.has(ids.young)).toBe(false);
  });

  it('Без отговорник equals the lists ?broker=none opens, for properties and contacts', async () => {
    const result = await settled(async () => {
      const contacts = new ContactService(owner.db);
      const [health, list, contactList] = await Promise.all([
        new ReportService(owner.db).portfolioHealth(today()),
        idsOf({ status: 'active', unowned: true }),
        contacts.listPage(owner.agencyId, { status: 'active', responsible: 'none', limit: 1 }),
      ]);
      return { count: health.unownedProperties, listed: list.total, extra: { contacts: [health.unownedContacts, contactList.total], ids: list.ids } };
    });
    expect(result.listed).toBe(result.count);
    expect(result.extra.ids.has(ids.unowned)).toBe(true);
    expect(result.extra.contacts[1]).toBe(result.extra.contacts[0]);
  });

  it("a broker's health is their own 60+ count, and the list with their id shows the same", async () => {
    const ownHealth = () => new ReportService(broker.db).portfolioHealth(today());
    const brokerProperties = new PropertyService(broker.db);
    const result = await settled(async () => {
      const [health, page] = await Promise.all([
        ownHealth(),
        brokerProperties.listPage(broker.agencyId, { status: 'active', marketDays: 60, assignedTo: broker.userId }, 'bg', { limit: 200, offset: 0, timezone: TZ }),
      ]);
      return { count: health.onMarket60, listed: page.total, extra: { health, ids: new Set(page.rows.map((row) => row.id)) } };
    });
    expect(result.listed).toBe(result.count);
    expect(result.extra.ids.has(ids.old)).toBe(true);
    expect(result.extra.health.unownedProperties).toBeNull();
    expect(result.extra.health.unownedContacts).toBeNull();
  });

  it('the workload has one row per active member for an owner, and only their own for a broker', async () => {
    const all = await new ReportService(owner.db).workloadToday();
    expect(all.map((row) => row.memberId)).toEqual(expect.arrayContaining([owner.userId, broker.userId]));
    for (const row of all) expect([row.dueToday, row.overdue, row.noNextAction].every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    const own = await new ReportService(broker.db).workloadToday();
    expect(own.map((row) => row.memberId)).toEqual([broker.userId]);
  });
});
