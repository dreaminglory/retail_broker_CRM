import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { ListingService } from '@/domain/listings/service';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { nextChangeAt, onViewingUntil } from './current';
import { ViewingRepository } from './repository';
import { ViewingService } from './service';

/**
 * "На оглед" on the local stack (property-deals Task 15, AC-11): the member's own scheduled
 * viewing, read in one query at a fixed `now` years ahead so no other suite's viewing is in it.
 */
describeServices('ViewingRepository.aroundNowFor against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let broker2: TestSession;
  let repo: ViewingRepository;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    broker2 = await signInAs('broker2@alpha.bg');
    repo = new ViewingRepository(broker.db);
    const { data: stage } = await broker.db.from('stages').select('id').eq('agency_id', broker.agencyId).eq('name', 'New').single();
    const [{ id: sofiaId }] = await new SettlementService(broker.db).search('София', 'bg');
    const deal = await new OpportunityService(broker.db).create(broker.agencyId, broker.userId, {
      title: 'На оглед', type: 'buyer', stage_id: stage!.id, assigned_to: broker.userId,
    });
    cleanup.track('opportunities', deal.id);
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, { type: 'garage', settlement_id: sofiaId });
    cleanup.track('properties', property.id);
    const listing = await new ListingService(broker.db).create(broker.agencyId, broker.userId, { property_id: property.id, offer_type: 'sale', price: 30000 });
    cleanup.track('listings', listing.id);
    // 5 May 2031 10:00-10:45 Sofia (UTC+3): 07:00-07:45 UTC.
    const result = await new ViewingService(broker.db, { timezone: 'Europe/Sofia' }).schedule(broker.agencyId, {
      opportunity_id: deal.id, property_id: property.id, title: 'Оглед', scheduled_at: '2031-05-05T10:00', assigned_to: broker.userId,
    });
    cleanup.track('tasks', result.task.id);
    const { data } = await broker.db.from('opportunity_properties').select('id').eq('opportunity_id', deal.id);
    (data ?? []).forEach((row) => cleanup.track('opportunity_properties', row.id));
  });

  afterAll(() => cleanup.run());

  // What the chip shows from a layout loaded at `now`: on now, or when it next changes.
  const loadedAt = async (iso: string, db = repo, session = broker) => {
    const now = new Date(iso);
    const rows = await db.aroundNowFor(session.userId, session.agencyId, now);
    return { until: onViewingUntil(rows, now), next: nextChangeAt(rows, now) };
  };

  it('is the end of the member\'s viewing inside its window, null outside it (AC-11)', async () => {
    expect((await loadedAt('2031-05-05T07:10:00Z')).until).toBe('2031-05-05T07:45:00.000Z');
    expect((await loadedAt('2031-05-05T07:00:00Z')).until).toBe('2031-05-05T07:45:00.000Z');
    expect((await loadedAt('2031-05-05T06:59:59Z')).until).toBeNull();
    expect(await loadedAt('2031-05-05T07:45:00Z')).toEqual({ until: null, next: null });
  });

  it('loaded hours before the viewing, turns on at its start', async () => {
    expect(await loadedAt('2031-05-05T04:00:00Z')).toEqual({ until: null, next: Date.parse('2031-05-05T07:00:00Z') });
  });

  it('does not load a viewing beyond the lookahead', async () => {
    expect(await repo.aroundNowFor(broker.userId, broker.agencyId, new Date('2031-05-04T06:59:00Z'))).toEqual([]);
  });

  it('is only the member\'s own viewing', async () => {
    expect(await loadedAt('2031-05-05T07:10:00Z', new ViewingRepository(broker2.db), broker2)).toEqual({ until: null, next: null });
  });
});
