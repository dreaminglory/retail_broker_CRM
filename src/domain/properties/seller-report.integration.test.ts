import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { ListingService } from '@/domain/listings/service';
import { SettlementService } from '@/domain/settlements/service';
import { PropertyService } from './service';
import { SellerReportService } from './seller-report';

/** The seller report against the seeded #1001 (a done viewing and an offer chain) and a property of its own. */
describeServices('SellerReportService against the local stack', () => {
  const cleanup = createRowCleanup();
  const SEEDED_ALPHA = '11111111-9999-0000-0000-000000000001';
  const SEEDED_BETA = '22222222-9999-0000-0000-000000000001';
  const today = new Date().toISOString().slice(0, 10);
  const wide = { from: '2020-01-01', to: today, timezone: 'Europe/Sofia', today };
  let broker: TestSession;
  let beta: TestSession;
  let reports: SellerReportService;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    beta = await signInAs('broker@beta.bg');
    reports = new SellerReportService(broker.db);
  });

  afterAll(() => cleanup.run());

  it('lists the seeded property viewings and offers in range, hides feedback until asked', async () => {
    const hidden = await reports.build(SEEDED_ALPHA, broker.agencyId, { ...wide, feedback: false, assignedTo: broker.userId });
    expect(hidden.viewings.done).toBeGreaterThanOrEqual(1);
    expect(hidden.viewings.byInterest.high).toBeGreaterThanOrEqual(1);
    expect(hidden.viewings.feedback).toBeNull();
    expect(hidden.offers.map((offer) => offer.amount)).toEqual(expect.arrayContaining([170000, 180000]));
    expect(JSON.stringify(hidden)).not.toContain('паркомясто');
    expect(hidden.broker?.email).toBe('broker@alpha.bg');
    expect(hidden.agency.name).not.toBe('');

    const shown = await reports.build(SEEDED_ALPHA, broker.agencyId, { ...wide, feedback: true, assignedTo: broker.userId });
    expect(shown.viewings.feedback?.map((item) => item.text)).toContain('Харесва му, иска паркомясто.');
  });

  it('shows no buyer name, phone or email, even with feedback', async () => {
    const report = await reports.build(SEEDED_ALPHA, broker.agencyId, { ...wide, feedback: true, assignedTo: broker.userId });
    const json = JSON.stringify(report);

    const { data: contacts } = await broker.db.from('contacts').select('display_name').eq('agency_id', broker.agencyId);
    const { data: methods } = await broker.db.from('contact_methods').select('value').eq('agency_id', broker.agencyId);
    expect(contacts?.length).toBeGreaterThan(0);
    expect(methods?.length).toBeGreaterThan(0);
    for (const { display_name } of contacts ?? []) if (display_name && display_name.length > 2) expect(json).not.toContain(display_name);
    for (const { value } of methods ?? []) if (value) expect(json).not.toContain(value);
    expect(json).not.toMatch(/\+?\d{9,}/);
  });

  it('leaves out what falls outside the range', async () => {
    const past = await reports.build(SEEDED_ALPHA, broker.agencyId, {
      ...wide,
      from: '2020-01-01',
      to: '2020-12-31',
      feedback: true,
      assignedTo: broker.userId,
    });
    expect(past.viewings.done).toBe(0);
    expect(past.viewings.feedback).toEqual([]);
    expect(past.offers).toEqual([]);
    expect(past.priceChanges).toEqual([]);
  });

  it('reports a price change from the audit, only in its range, and days on market', async () => {
    const [sofia] = await new SettlementService(broker.db).search('София', 'bg');
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, { type: 'garage', settlement_id: sofia.id });
    cleanup.track('properties', property.id);
    const listings = new ListingService(broker.db);
    const listing = await listings.create(broker.agencyId, broker.userId, { property_id: property.id, offer_type: 'sale', price: 30000 });
    cleanup.track('listings', listing.id);
    await listings.changePrice(listing.id, broker.agencyId, { price: 28500 });

    const report = await reports.build(property.id, broker.agencyId, { ...wide, from: today, feedback: false, assignedTo: null });
    expect(report.priceChanges).toMatchObject([{ from: 30000, to: 28500, offerType: 'sale' }]);
    expect(report.daysOnMarket).toBe(0);
    expect(report.broker).toBeNull();
    expect(report.matchingBuyers).toBeGreaterThanOrEqual(0);

    const before = await reports.build(property.id, broker.agencyId, { ...wide, from: '2020-01-01', to: '2020-12-31', feedback: false, assignedTo: null });
    expect(before.priceChanges).toEqual([]);
  });

  it('reads nothing of another agency', async () => {
    const report = await reports.build(SEEDED_BETA, broker.agencyId, { ...wide, feedback: true, assignedTo: null });
    expect(report.viewings.done).toBe(0);
    expect(report.offers).toEqual([]);
    expect(report.listedAt).toBeNull();

    const own = await new SellerReportService(beta.db).build(SEEDED_BETA, beta.agencyId, { ...wide, feedback: false, assignedTo: null });
    expect(own.viewings.done).toBeGreaterThanOrEqual(1);
  });
});
