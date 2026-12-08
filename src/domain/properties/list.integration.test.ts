import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { AreaService } from '@/domain/areas/service';
import { ContactService } from '@/domain/contacts/service';
import { PropertyPartyService } from '@/domain/property-parties/service';
import { ListingService } from '@/domain/listings/service';
import { SettlementService } from '@/domain/settlements/service';
import type { PropertyListFilters } from './list-filters';
import { PropertyService } from './service';

describeServices('PropertyService list filters and tabs against the local stack', () => {
  const cleanup = createRowCleanup();
  const contactCleanup = createRowCleanup();
  let broker: TestSession;
  let properties: PropertyService;
  let areaId: string;
  const ids: Record<'saleAndRent' | 'noListing' | 'expensive' | 'archived' | 'studio' | 'reserved', string> = {
    saleAndRent: '',
    noListing: '',
    expensive: '',
    archived: '',
    studio: '',
    reserved: '',
  };
  let expensiveListingId = '';

  beforeAll(async () => {
    // Every case filters by an area of its own, so the seed and other suites don't count.
    const owner = await signInAs('owner@alpha.bg');
    const [sofia] = await new SettlementService(owner.db).search('София', 'bg');
    const area = await new AreaService(owner.db).create(owner.agencyId, {
      settlement_id: sofia.id,
      name: `Списък ${crypto.randomUUID().slice(0, 8)}`,
    });
    cleanup.track('areas', area.id);
    areaId = area.id;

    broker = await signInAs('broker@alpha.bg');
    properties = new PropertyService(broker.db);
    const listings = new ListingService(broker.db);

    async function create(key: keyof typeof ids, type: 'apartment' | 'studio', rooms: number | null) {
      const property = await properties.create(broker.agencyId, broker.userId, {
        type,
        rooms,
        area_m2: 68,
        settlement_id: sofia.id,
        area_id: areaId,
      });
      cleanup.track('properties', property.id);
      ids[key] = property.id;
      return property;
    }

    const saleAndRent = await create('saleAndRent', 'apartment', 2);
    await listings.create(broker.agencyId, broker.userId, { property_id: saleAndRent.id, offer_type: 'sale', price: 185000 });
    await listings.create(broker.agencyId, broker.userId, { property_id: saleAndRent.id, offer_type: 'rent', price: 900 });
    await create('noListing', 'apartment', 3);
    const expensive = await create('expensive', 'apartment', 3);
    const expensiveListing = await listings.create(broker.agencyId, broker.userId, { property_id: expensive.id, offer_type: 'sale', price: 250000 });
    expensiveListingId = expensiveListing.id;
    // A drop: the audit trigger records it, the view reads it.
    await listings.changePrice(expensiveListing.id, broker.agencyId, { price: 240000 });
    const archived = await create('archived', 'apartment', 2);
    await broker.db.from('properties').update({ status: 'archived' }).eq('id', archived.id);
    const studio = await create('studio', 'studio', null);
    const closed = await listings.create(broker.agencyId, broker.userId, { property_id: studio.id, offer_type: 'sale', price: 160000 });
    await listings.setStatus(closed.id, broker.agencyId, { status: 'closed' });
    const reserved = await create('reserved', 'apartment', 1);
    const reservedListing = await listings.create(broker.agencyId, broker.userId, { property_id: reserved.id, offer_type: 'sale', price: 99000 });
    await listings.setStatus(reservedListing.id, broker.agencyId, { status: 'reserved' });
  });

  afterAll(async () => {
    await cleanup.run();
    await contactCleanup.run();
  });

  async function list(filters: Partial<PropertyListFilters>) {
    const page = await properties.listPage(broker.agencyId, { status: 'active', areaId, ...filters }, 'bg', { limit: 50, offset: 0 });
    return { ids: page.rows.map((row) => row.id).sort(), total: page.total, rows: page.rows };
  }

  it('lists active properties with and without listings by default, not reserved, closed or archived ones', async () => {
    const result = await list({});
    expect(result.ids).toEqual([ids.saleAndRent, ids.noListing, ids.expensive].sort());
    expect(result.total).toBe(3);
  });

  it('puts every property in exactly one tab (AC-4)', async () => {
    expect((await list({ status: 'reserved' })).ids).toEqual([ids.reserved]);
    expect((await list({ status: 'closed' })).ids).toEqual([ids.studio]);
    expect((await list({ status: 'archived' })).ids).toEqual([ids.archived]);
  });

  it('gives each open listing its latest price change (AC-5)', async () => {
    const rows = (await list({})).rows;
    const row = rows.find((candidate) => candidate.id === ids.expensive);
    expect(row?.price_changes).toEqual([{ listing_id: expensiveListingId, delta: -10000, changed_at: expect.any(String) }]);
    expect(row?.last_drop_at).toBeTruthy();
    const unchanged = rows.find((candidate) => candidate.id === ids.noListing);
    expect(unchanged).toMatchObject({ price_changes: null, last_drop_at: null });
  });

  it("counts the tabs and this week's drops for the agency", async () => {
    // Exact counts against the tab rows are in pgTAP (115): other suites add properties in
    // parallel here, so this checks the mapping and that this suite's rows are counted.
    const counts = await properties.listCounts();
    expect(counts).toEqual({
      active: expect.any(Number),
      reserved: expect.any(Number),
      closed: expect.any(Number),
      archived: expect.any(Number),
      droppedThisWeek: expect.any(Number),
    });
    expect(counts.active).toBeGreaterThanOrEqual(3);
    expect(counts.reserved).toBeGreaterThanOrEqual(1);
    expect(counts.closed).toBeGreaterThanOrEqual(1);
    expect(counts.archived).toBeGreaterThanOrEqual(1);
    expect(counts.droppedThisWeek).toBeGreaterThanOrEqual(1);
  });

  it('finds the AC-1 property by area and price range, once (AC-1)', async () => {
    const result = await list({ priceMin: 150000, priceMax: 200000 });
    expect(result.ids).toEqual([ids.saleAndRent]);
    expect(result.total).toBe(1);
    // The row still shows both of its open listings.
    expect(result.rows[0].open_listings.map((listing) => listing.offer_type).sort()).toEqual(['rent', 'sale']);
  });

  it('shows a property with two listings once under an offer type filter', async () => {
    expect((await list({ offerType: 'sale' })).ids).toEqual([ids.saleAndRent, ids.expensive].sort());
    expect((await list({ offerType: 'rent' })).ids).toEqual([ids.saleAndRent]);
  });

  it('matches closed listings only when that status is asked for', async () => {
    expect((await list({ priceMax: 170000, offerType: 'sale' })).ids).toEqual([]);
    expect((await list({ status: 'closed', listingStatus: 'closed' })).ids).toEqual([ids.studio]);
  });

  it('filters by type and rooms within a tab', async () => {
    expect((await list({ type: 'studio' })).ids).toEqual([]);
    expect((await list({ status: 'closed', type: 'studio' })).ids).toEqual([ids.studio]);
    expect((await list({ rooms: 3 })).ids).toEqual([ids.noListing, ids.expensive].sort());
  });

  it('names the current owners only, for the grid card (FR-PRP-15)', async () => {
    const contacts = new ContactService(broker.db);
    const parties = new PropertyPartyService(broker.db);
    async function contact(name: string) {
      const created = await contacts.create(broker.agencyId, broker.userId, {
        type: 'person',
        first_name: `${name}${crypto.randomUUID().slice(0, 6)}`,
      });
      contactCleanup.track('contacts', created.id);
      return created;
    }
    const current = await contact('Owner');
    const past = await contact('Past');
    const agent = await contact('Agent');
    await parties.add(broker.agencyId, broker.userId, { property_id: ids.noListing, contact_id: current.id, role: 'owner' });
    const ended = await parties.add(broker.agencyId, broker.userId, { property_id: ids.noListing, contact_id: past.id, role: 'owner' });
    await parties.end(ended.id, broker.agencyId);
    await parties.add(broker.agencyId, broker.userId, { property_id: ids.noListing, contact_id: agent.id, role: 'representative' });

    const rows = (await list({})).rows;
    expect(rows.find((row) => row.id === ids.noListing)?.owner_names).toEqual([current.display_name]);
    expect(rows.find((row) => row.id === ids.expensive)?.owner_names).toEqual([]);
  });

  it('pages without losing or repeating rows', async () => {
    const first = await properties.listPage(broker.agencyId, { status: 'active', areaId }, 'bg', { limit: 2, offset: 0 });
    const second = await properties.listPage(broker.agencyId, { status: 'active', areaId }, 'bg', { limit: 2, offset: 2 });
    expect(first.total).toBe(3);
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(3);
  });

  it("returns nothing of another agency's", async () => {
    const outsider = await signInAs('broker@beta.bg');
    const theirs = await new PropertyService(outsider.db).listPage(outsider.agencyId, { status: 'active', areaId }, 'bg', {
      limit: 50,
      offset: 0,
    });
    expect(theirs).toMatchObject({ rows: [], total: 0 });
  });
});
