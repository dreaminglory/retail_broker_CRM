import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { DomainError } from '@/lib/errors';
import { ListingService } from '@/domain/listings/service';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { OfferService } from './service';

/** Offers through the service (FR-OFF-01…03, AC-5), with the agency filter in code. */
describeServices('OfferService against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let beta: TestSession;
  let offers: OfferService;
  let stageId: string;
  let sofiaId: string;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    beta = await signInAs('broker@beta.bg');
    offers = new OfferService(broker.db);
    const { data: stage } = await broker.db.from('stages').select('id').eq('agency_id', broker.agencyId).eq('name', 'New').single();
    stageId = stage!.id;
    [{ id: sofiaId }] = await new SettlementService(broker.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  /** A buyer deal with one listed candidate property; the offers are tracked after it, so they go first. */
  async function dealWithCandidate(type: 'buyer' | 'seller' = 'buyer') {
    const deal = await new OpportunityService(broker.db).create(broker.agencyId, broker.userId, {
      title: `Offer service ${type}`,
      type,
      stage_id: stageId,
      assigned_to: broker.userId,
    });
    cleanup.track('opportunities', deal.id);
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, { type: 'garage', settlement_id: sofiaId });
    cleanup.track('properties', property.id);
    const listing = await new ListingService(broker.db).create(broker.agencyId, broker.userId, {
      property_id: property.id,
      offer_type: 'sale',
      price: 30000,
    });
    cleanup.track('listings', listing.id);
    const { data: link } = await broker.db
      .from('opportunity_properties')
      .insert({
        agency_id: broker.agencyId,
        opportunity_id: deal.id,
        property_id: property.id,
        relation: type === 'buyer' ? 'candidate' : 'subject',
        status: type === 'buyer' ? 'candidate' : null,
      })
      .select('id')
      .single();
    cleanup.track('opportunity_properties', link!.id);
    return { deal, property };
  }

  it('makes an offer, a counter, and accepts it (AC-5)', async () => {
    const { deal, property } = await dealWithCandidate();

    const first = await offers.make(broker.agencyId, { opportunity_id: deal.id, property_id: property.id, amount: '27 000' });
    cleanup.track('offers', first.id);
    const counter = await offers.make(broker.agencyId, {
      opportunity_id: deal.id,
      property_id: property.id,
      amount: '29000',
      parent_id: first.id,
    });
    cleanup.track('offers', counter.id);
    expect(counter).toMatchObject({ side: 'owner', amount: 29000, status: 'pending', listing_price: 30000, offer_type: 'sale' });

    const accepted = await offers.decide(broker.agencyId, { offer_id: counter.id, decision: 'accepted' });
    expect(accepted).toMatchObject({ id: counter.id, status: 'accepted', opportunity_id: deal.id, property_id: property.id });

    const listed = await offers.listForDeal(deal.id, broker.agencyId);
    expect(listed.map((o) => [o.id, o.status])).toEqual([
      [counter.id, 'accepted'],
      [first.id, 'countered'],
    ]);
    const { data: link } = await broker.db.from('opportunity_properties').select('status').eq('opportunity_id', deal.id).single();
    expect(link!.status).toBe('selected');
  });

  it("records a deposit that reserves the listing; a broker then can't change it (AC-6, part)", async () => {
    const { deal, property } = await dealWithCandidate();
    const offer = await offers.make(broker.agencyId, { opportunity_id: deal.id, property_id: property.id, amount: 29000 });
    cleanup.track('offers', offer.id);
    await offers.decide(broker.agencyId, { offer_id: offer.id, decision: 'accepted' });

    const withDeposit = await offers.recordDeposit(broker.agencyId, {
      offer_id: offer.id,
      deposit_amount: '5 000',
      deposit_paid_on: '2026-11-28',
    });
    expect(withDeposit).toMatchObject({ deposit_amount: 5000, deposit_paid_on: '2026-11-28', preliminary_contract_on: null });
    const { data: listing } = await broker.db.from('listings').select('status').eq('id', offer.listing_id).single();
    expect(listing!.status).toBe('reserved');

    await expect(
      offers.recordDeposit(broker.agencyId, { offer_id: offer.id, deposit_amount: 6000, deposit_paid_on: '2026-11-28' }),
    ).rejects.toEqual(new DomainError('errors.offer.deposit_locked'));
    const later = await offers.recordDeposit(broker.agencyId, {
      offer_id: offer.id,
      deposit_amount: 5000,
      deposit_paid_on: '2026-11-28',
      preliminary_contract_on: '2026-12-15',
    });
    expect(later.preliminary_contract_on).toBe('2026-12-15');
  });

  it('turns an RPC refusal into its i18n key', async () => {
    const { deal, property } = await dealWithCandidate('seller');
    await expect(offers.make(broker.agencyId, { opportunity_id: deal.id, property_id: property.id, amount: 1000 })).rejects.toEqual(
      new DomainError('errors.offer.deal_type'),
    );
  });

  it("filters by agency in code: another agency's offer is not found", async () => {
    const { deal, property } = await dealWithCandidate();
    const offer = await offers.make(broker.agencyId, { opportunity_id: deal.id, property_id: property.id, amount: 28000 });
    cleanup.track('offers', offer.id);

    const betaOffers = new OfferService(beta.db);
    await expect(betaOffers.decide(beta.agencyId, { offer_id: offer.id, decision: 'rejected' })).rejects.toEqual(
      new DomainError('errors.not_found'),
    );
    // Beta's session asking for Alpha's agency still reads nothing (RLS).
    expect(await betaOffers.listForDeal(deal.id, broker.agencyId)).toEqual([]);
  });

  it("names the seller deals whose subject is the property, to refresh their pages", async () => {
    const { property } = await dealWithCandidate();
    const seller = await new OpportunityService(broker.db).create(broker.agencyId, broker.userId, {
      title: 'Offer service subject',
      type: 'seller',
      stage_id: stageId,
      assigned_to: broker.userId,
    });
    cleanup.track('opportunities', seller.id);
    const { data: link } = await broker.db
      .from('opportunity_properties')
      .insert({ agency_id: broker.agencyId, opportunity_id: seller.id, property_id: property.id, relation: 'subject' })
      .select('id')
      .single();
    cleanup.track('opportunity_properties', link!.id);

    expect(await offers.subjectDealIds(property.id, broker.agencyId)).toEqual([seller.id]);
  });
});
