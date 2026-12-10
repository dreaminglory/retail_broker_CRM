import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createScratchAgency, describeServices, type ScratchMember } from '@/test/supabase-test-client';
import { ContactService } from '@/domain/contacts/service';
import { ListingService } from '@/domain/listings/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { agencyDateKey, getStaleThreshold } from '@/lib/time/agency-day';
import { ReportService } from './service';

const TZ = 'Europe/Sofia';

/**
 * AC-7 against the local stack: each Табло health count equals the list its link opens, and the
 * workload rows equal Today's counts. The figures cover a whole agency, and the other suites
 * write Alpha's data in parallel, so this suite works in an agency of its own: an owner, a broker
 * and the rows made here, on both sides of the 60-day line. Every figure is then exact.
 */
describeServices('Табло health and workload against the local stack', () => {
  let scratch: Awaited<ReturnType<typeof createScratchAgency>> | undefined;
  let owner: ScratchMember;
  let broker: ScratchMember;
  let properties: PropertyService;
  const ids = { old: '', young: '', unowned: '', unownedContact: '' };

  beforeAll(async () => {
    scratch = await createScratchAgency('health');
    owner = await scratch.addMember('owner');
    broker = await scratch.addMember('broker');
    properties = new PropertyService(owner.db);
    const listings = new ListingService(owner.db);
    const admin = adminClient();
    const [sofia] = await new SettlementService(owner.db).search('София', 'bg');

    // The cutoff is the first instant of "59 days ago": a listing before it was listed 60+ days ago.
    const cutoff = new Date(getStaleThreshold(TZ, 59)).getTime();
    async function make(key: 'old' | 'young' | 'unowned', listedAt: number | null, assignedTo: string | null) {
      const property = await properties.create(owner.agencyId, owner.userId, { type: 'apartment', rooms: 2, area_m2: 60, settlement_id: sofia.id });
      ids[key] = property.id;
      if (listedAt !== null) {
        const listing = await listings.create(owner.agencyId, owner.userId, { property_id: property.id, offer_type: 'sale', price: 100000 });
        await admin.from('listings').update({ listed_at: new Date(listedAt).toISOString() }).eq('id', listing.id);
      }
      if (assignedTo !== owner.userId) await admin.from('properties').update({ assigned_to: assignedTo }).eq('id', property.id);
    }
    // One minute either side of the line, and a property nobody owns.
    await make('old', cutoff - 60_000, broker.userId);
    await make('young', cutoff + 60_000, broker.userId);
    await make('unowned', null, null);

    // A buyer whose open deal nobody is on: the one contact "без отговорник".
    const stageId = await scratch.addOpenStage();
    const contact = await new ContactService(owner.db).create(owner.agencyId, owner.userId, { type: 'person', first_name: 'Health' });
    ids.unownedContact = contact.id;
    const { error } = await owner.db.from('opportunities').insert({
      agency_id: owner.agencyId,
      title: 'Health',
      stage_id: stageId,
      primary_contact_id: contact.id,
      type: 'buyer',
      assigned_to: null,
    });
    if (error) throw new Error(error.message);
  });

  // The agency's rows go with it.
  afterAll(() => scratch?.remove());

  const today = () => agencyDateKey(TZ);
  const idsOf = async (filters: Parameters<PropertyService['listPage']>[1]) => {
    const page = await properties.listPage(owner.agencyId, filters, 'bg', { limit: 200, offset: 0, timezone: TZ });
    return { total: page.total, ids: page.rows.map((row) => row.id) };
  };

  it('Над 60 дни на пазара equals the list ?market=60 opens, to the minute at the line', async () => {
    const health = await new ReportService(owner.db).portfolioHealth(today());
    const list = await idsOf({ status: 'active', marketDays: 60 });
    expect(health.onMarket60).toBe(1);
    expect(list.total).toBe(health.onMarket60);
    expect(list.ids).toEqual([ids.old]);
  });

  it('Без отговорник equals the lists ?broker=none opens, for properties and contacts', async () => {
    const health = await new ReportService(owner.db).portfolioHealth(today());
    const list = await idsOf({ status: 'active', unowned: true });
    const contactList = await new ContactService(owner.db).listPage(owner.agencyId, { status: 'active', responsible: 'none' });
    expect(health.unownedProperties).toBe(1);
    expect(list.total).toBe(health.unownedProperties);
    expect(list.ids).toEqual([ids.unowned]);
    expect(health.unownedContacts).toBe(1);
    expect(contactList.total).toBe(health.unownedContacts);
    expect(contactList.rows.map((row) => row.id)).toEqual([ids.unownedContact]);
  });

  it("a broker's health is their own 60+ count, and the list with their id shows the same", async () => {
    const health = await new ReportService(broker.db).portfolioHealth(today());
    const page = await new PropertyService(broker.db).listPage(
      broker.agencyId,
      { status: 'active', marketDays: 60, assignedTo: broker.userId },
      'bg',
      { limit: 200, offset: 0, timezone: TZ }
    );
    expect(health.onMarket60).toBe(1);
    expect(page.total).toBe(health.onMarket60);
    expect(page.rows.map((row) => row.id)).toEqual([ids.old]);
    expect(health.unownedProperties).toBeNull();
    expect(health.unownedContacts).toBeNull();
  });

  it('the workload has one row per active member for an owner, and only their own for a broker', async () => {
    const all = await new ReportService(owner.db).workloadToday();
    expect(all.map((row) => row.memberId).sort()).toEqual([owner.userId, broker.userId].sort());
    for (const row of all) expect([row.dueToday, row.overdue, row.noNextAction].every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    const own = await new ReportService(broker.db).workloadToday();
    expect(own.map((row) => row.memberId)).toEqual([broker.userId]);
  });
});
