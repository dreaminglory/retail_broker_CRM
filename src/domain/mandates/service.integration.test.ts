import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { DomainError } from '@/lib/errors';
import { ListingService } from '@/domain/listings/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { MandateService } from './service';

/** Mandates through the service (FR-MAN-01…03, AC-7), with the agency filter in code. */
describeServices('MandateService against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let beta: TestSession;
  let mandates: MandateService;
  let sofiaId: string;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    beta = await signInAs('broker@beta.bg');
    mandates = new MandateService(broker.db);
    [{ id: sofiaId }] = await new SettlementService(broker.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  /** A property with an active sale listing; the mandates and reminders are tracked after it, so they go first. */
  async function listedProperty() {
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, { type: 'garage', settlement_id: sofiaId });
    cleanup.track('properties', property.id);
    const listing = await new ListingService(broker.db).create(broker.agencyId, broker.userId, {
      property_id: property.id,
      offer_type: 'sale',
      price: 30000,
    });
    cleanup.track('listings', listing.id);
    return { property, listing };
  }

  async function trackWithReminders(id: string) {
    cleanup.track('mandates', id);
    const { data } = await broker.db.from('tasks').select('id').eq('mandate_id', id);
    for (const task of data ?? []) cleanup.track('tasks', task.id);
  }

  async function reminders(mandateId: string) {
    const { data } = await broker.db.from('tasks').select('title, status, due_at').eq('mandate_id', mandateId);
    return data ?? [];
  }

  it('adds an exclusive mandate with its reminder, moves the reminder, renews and keeps the history (AC-7)', async () => {
    const { property, listing } = await listedProperty();

    const first = await mandates.save(
      broker.agencyId,
      { listing_id: listing.id, kind: 'exclusive', starts_on: '2026-09-01', expires_on: '2099-02-20' },
      (code) => `Подновяване на договор #${code}`,
    );
    await trackWithReminders(first.id);
    expect(first).toMatchObject({ kind: 'exclusive', expires_on: '2099-02-20', property_id: property.id, offer_type: 'sale', ended_on: null });
    expect(await reminders(first.id)).toEqual([
      { title: `Подновяване на договор #${property.code}`, status: 'pending', due_at: '2099-02-06T08:00:00+00:00' },
    ]);

    const edited = await mandates.save(
      broker.agencyId,
      { listing_id: listing.id, mandate_id: first.id, kind: 'exclusive', starts_on: '2026-09-01', expires_on: '2099-03-31' },
      () => 'unused',
    );
    expect(edited.expires_on).toBe('2099-03-31');
    // 17 March 2099 is before the DST change, so 10:00 Sofia is 08:00 UTC.
    expect(await reminders(first.id)).toEqual([
      { title: `Подновяване на договор #${property.code}`, status: 'pending', due_at: '2099-03-17T08:00:00+00:00' },
    ]);

    const renewed = await mandates.save(
      broker.agencyId,
      { listing_id: listing.id, mandate_id: first.id, renew: true, kind: 'non_exclusive', starts_on: '2099-03-31' },
      (code) => `Подновяване на договор #${code}`,
    );
    await trackWithReminders(renewed.id);
    expect(renewed.id).not.toBe(first.id);
    expect((await reminders(first.id)).map((task) => task.status)).toEqual(['cancelled']);

    const listed = await mandates.listForProperty(property.id, broker.agencyId);
    expect(listed.map((mandate) => [mandate.id, mandate.ended_on === null])).toEqual([
      [renewed.id, true],
      [first.id, false],
    ]);
  });

  it('ends a mandate and cancels its reminder', async () => {
    const { listing } = await listedProperty();
    const mandate = await mandates.save(
      broker.agencyId,
      { listing_id: listing.id, kind: 'exclusive', starts_on: '2026-09-01', expires_on: '2099-02-20' },
      () => 'Подновяване',
    );
    await trackWithReminders(mandate.id);

    const ended = await mandates.end(broker.agencyId, { mandate_id: mandate.id });
    expect(ended.ended_on).not.toBeNull();
    expect((await reminders(mandate.id)).map((task) => task.status)).toEqual(['cancelled']);
  });

  it('turns an RPC refusal into its i18n key', async () => {
    const { listing } = await listedProperty();
    const mandate = await mandates.save(broker.agencyId, { listing_id: listing.id, kind: 'non_exclusive', starts_on: '2026-09-01' }, () => 'x');
    await trackWithReminders(mandate.id);

    await expect(
      mandates.save(broker.agencyId, { listing_id: listing.id, kind: 'non_exclusive', starts_on: '2026-10-01' }, () => 'x'),
    ).rejects.toEqual(new DomainError('errors.mandate.open_exists'));
  });

  it("filters by agency in code: another agency's listing and mandate are not found", async () => {
    const { property, listing } = await listedProperty();
    const mandate = await mandates.save(broker.agencyId, { listing_id: listing.id, kind: 'non_exclusive', starts_on: '2026-09-01' }, () => 'x');
    await trackWithReminders(mandate.id);

    const betaMandates = new MandateService(beta.db);
    await expect(betaMandates.end(beta.agencyId, { mandate_id: mandate.id })).rejects.toEqual(new DomainError('errors.not_found'));
    await expect(
      betaMandates.save(beta.agencyId, { listing_id: listing.id, kind: 'non_exclusive', starts_on: '2026-09-01' }, () => 'x'),
    ).rejects.toEqual(new DomainError('errors.not_found'));
    // Beta's session asking for Alpha's agency still reads nothing (RLS).
    expect(await betaMandates.listForProperty(property.id, broker.agencyId)).toEqual([]);
  });
});
