import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';
import { ListingService } from '@/domain/listings/service';
import { MandateService } from '@/domain/mandates/service';
import { OfferService } from '@/domain/offers/service';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { ExceptionsRepository } from './repository';
import { resolveRules, type ExceptionRuleRow } from './rules';
import { buildExceptionsView } from './view';

const TZ = 'Europe/Sofia';

const off = (rule_key: string, threshold: number): ExceptionRuleRow => ({
  rule_key, enabled: false, threshold, severity: 'attention', updated_by: null, updated_at: null,
});

/**
 * "Изтичащ ексклузивен договор" and "Капаро без договор" on the local stack (property-deals AC-6,
 * AC-8). Other suites write Alpha's rows meanwhile, so every check looks for this suite's own ids.
 */
describeServices('Exceptions: the property-deal rules against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let manager: TestSession;
  let stageId: string;
  let sofiaId: string;
  const today = agencyDateKey(TZ);

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    manager = await signInAs('manager@alpha.bg');
    const { data: stage } = await broker.db.from('stages').select('id').eq('agency_id', broker.agencyId).eq('name', 'New').single();
    stageId = stage!.id;
    [{ id: sofiaId }] = await new SettlementService(broker.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  async function listedProperty() {
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, {
      type: 'garage', settlement_id: sofiaId, assigned_to: broker.userId,
    });
    cleanup.track('properties', property.id);
    const listing = await new ListingService(broker.db).create(broker.agencyId, broker.userId, { property_id: property.id, offer_type: 'sale', price: 30000 });
    cleanup.track('listings', listing.id);
    return { property, listing };
  }

  async function mandate(listingId: string, kind: 'exclusive' | 'non_exclusive', expiresOn: string) {
    const saved = await new MandateService(broker.db).save(
      broker.agencyId,
      { listing_id: listingId, kind, starts_on: addDaysToKey(today, -60), expires_on: expiresOn },
      (code) => `Подновяване на договор #${code}`,
    );
    cleanup.track('mandates', saved.id);
    const { data } = await broker.db.from('tasks').select('id').eq('mandate_id', saved.id);
    for (const task of data ?? []) cleanup.track('tasks', task.id);
    return saved;
  }

  const load = (rows: ExceptionRuleRow[] = []) =>
    new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, TZ, resolveRules(rows));

  it('lists an exclusive mandate expiring in 10 days on the property\'s broker, never a non-exclusive one; off hides it (AC-8)', async () => {
    const exclusive = await listedProperty();
    const nonExclusive = await listedProperty();
    const inTen = addDaysToKey(today, 10);
    const m1 = await mandate(exclusive.listing.id, 'exclusive', inTen);
    const m2 = await mandate(nonExclusive.listing.id, 'non_exclusive', inTen);

    const data = await load();
    const row = data.expiringMandates.find((m) => m.id === m1.id);
    expect(row).toMatchObject({ property_id: exclusive.property.id, property_code: String(exclusive.property.code), expires_on: inTen, assigned_to: broker.userId });
    expect(row!.assigned_to_name).toBeTruthy();
    expect(data.expiringMandates.map((m) => m.id)).not.toContain(m2.id);
    expect(buildExceptionsView(data, resolveRules([])).sections.find((s) => s.rule === 'mandate_expiring')).toMatchObject({ severity: 'attention' });

    const hidden = await load([off('mandate_expiring', 14)]);
    expect(hidden.expiringMandates).toEqual([]);
    expect(buildExceptionsView(hidden, resolveRules([off('mandate_expiring', 14)])).sections.map((s) => s.rule)).not.toContain('mandate_expiring');
  });

  it('does not list an exclusive mandate expiring after the threshold', async () => {
    const { listing } = await listedProperty();
    const later = await mandate(listing.id, 'exclusive', addDaysToKey(today, 20));
    expect((await load()).expiringMandates.map((m) => m.id)).not.toContain(later.id);
  });

  it('lists a deposit paid 8 days ago with no contract as critical; the contract date clears it (AC-6)', async () => {
    const deal = await new OpportunityService(broker.db).create(broker.agencyId, broker.userId, {
      title: `Deposit rule ${Date.now()}`, type: 'buyer', stage_id: stageId, assigned_to: broker.userId,
    });
    cleanup.track('opportunities', deal.id);
    const { property } = await listedProperty();
    const { data: link } = await broker.db
      .from('opportunity_properties')
      .insert({ agency_id: broker.agencyId, opportunity_id: deal.id, property_id: property.id, relation: 'candidate', status: 'candidate' })
      .select('id')
      .single();
    cleanup.track('opportunity_properties', link!.id);
    const offers = new OfferService(broker.db);
    const offer = await offers.make(broker.agencyId, { opportunity_id: deal.id, property_id: property.id, amount: 29000 });
    cleanup.track('offers', offer.id);
    await offers.decide(broker.agencyId, { offer_id: offer.id, decision: 'accepted' });
    const paidOn = addDaysToKey(today, -8);
    await offers.recordDeposit(broker.agencyId, { offer_id: offer.id, deposit_amount: 5000, deposit_paid_on: paidOn });

    const data = await load();
    expect(data.depositsWithoutContract.find((d) => d.offer_id === offer.id)).toMatchObject({
      opportunity_id: deal.id, title: deal.title, deposit_amount: 5000, deposit_paid_on: paidOn, assigned_to: broker.userId,
    });
    expect(buildExceptionsView(data, resolveRules([])).sections.find((s) => s.rule === 'deposit_no_contract')).toMatchObject({ severity: 'critical' });
    expect((await load([off('deposit_no_contract', 7)])).depositsWithoutContract).toEqual([]);

    await offers.recordDeposit(broker.agencyId, { offer_id: offer.id, deposit_amount: 5000, deposit_paid_on: paidOn, preliminary_contract_on: today });
    expect((await load()).depositsWithoutContract.map((d) => d.offer_id)).not.toContain(offer.id);
  });
});
