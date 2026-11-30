import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { DomainError } from '@/lib/errors';
import { ListingService } from '@/domain/listings/service';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { TaskService } from '@/domain/tasks/service';
import { ViewingService } from './service';

/** Scheduling a viewing through the service (FR-VIE-01, AC-1, AC-2). */
describeServices('ViewingService against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let beta: TestSession;
  let viewings: ViewingService;
  let tasks: TaskService;
  let stageId: string;
  let sofiaId: string;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    beta = await signInAs('broker@beta.bg');
    viewings = new ViewingService(broker.db, { timezone: 'Europe/Sofia' });
    tasks = new TaskService(broker.db, { timezone: 'Europe/Sofia' });
    const { data: stage } = await broker.db.from('stages').select('id').eq('agency_id', broker.agencyId).eq('name', 'New').single();
    stageId = stage!.id;
    [{ id: sofiaId }] = await new SettlementService(broker.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  async function createDeal(type: 'buyer' | 'seller') {
    const deal = await new OpportunityService(broker.db).create(broker.agencyId, broker.userId, {
      title: `Viewing service ${type}`,
      type,
      stage_id: stageId,
      assigned_to: broker.userId,
    });
    cleanup.track('opportunities', deal.id);
    return deal;
  }

  async function createListedProperty() {
    const property = await new PropertyService(broker.db).create(broker.agencyId, broker.userId, { type: 'garage', settlement_id: sofiaId });
    cleanup.track('properties', property.id);
    const listing = await new ListingService(broker.db).create(broker.agencyId, broker.userId, {
      property_id: property.id,
      offer_type: 'sale',
      price: 30000,
    });
    cleanup.track('listings', listing.id);
    return property;
  }

  /** Tracks the task (its viewing and attendees go with it) and the link the RPC may add. */
  async function track(result: { task: { id: string }; viewingId: string }, dealId: string) {
    cleanup.track('tasks', result.task.id);
    const { data } = await broker.db.from('opportunity_properties').select('id').eq('opportunity_id', dealId);
    (data ?? []).forEach((row) => cleanup.track('opportunity_properties', row.id));
  }

  it('schedules one viewing with one task and moves the next action (AC-1)', async () => {
    const deal = await createDeal('buyer');
    const property = await createListedProperty();

    const result = await viewings.schedule(broker.agencyId, {
      opportunity_id: deal.id,
      property_id: property.id,
      title: 'Оглед',
      scheduled_at: '2030-03-04T11:00',
      assigned_to: broker.userId,
    });
    await track(result, deal.id);

    expect(result.task).toMatchObject({ task_type: 'viewing', property_id: property.id, due_at: '2030-03-04T09:00:00+00:00' });
    const listed = await viewings.listForDeal(deal.id, broker.agencyId);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: result.viewingId, status: 'scheduled', duration_minutes: 45 });
    const { data: opp } = await broker.db.from('opportunities').select('next_action_at').eq('id', deal.id).single();
    expect(opp!.next_action_at).toBe('2030-03-04T09:00:00+00:00');
  });

  it('refuses a seller deal with a translated key (AC-2)', async () => {
    const deal = await createDeal('seller');
    const property = await createListedProperty();

    await expect(
      viewings.schedule(broker.agencyId, {
        opportunity_id: deal.id,
        property_id: property.id,
        title: 'Оглед',
        scheduled_at: '2030-03-04T11:00',
        assigned_to: broker.userId,
      }),
    ).rejects.toEqual(new DomainError('errors.viewing.deal_type'));
  });

  it('routes a viewing task with a property through the viewing, from the task form and the next task', async () => {
    const deal = await createDeal('buyer');
    const property = await createListedProperty();

    const task = await tasks.create(broker.agencyId, broker.userId, {
      title: 'Оглед от задача',
      task_type: 'viewing',
      opportunity_id: deal.id,
      property_id: property.id,
      due_at: '2030-03-05T10:00',
    });
    cleanup.track('tasks', task.id);
    expect(await viewings.findByTask(task.id, broker.agencyId)).toMatchObject({ property_id: property.id, status: 'scheduled' });

    const call = await tasks.create(broker.agencyId, broker.userId, { title: 'Call', task_type: 'call', opportunity_id: deal.id });
    cleanup.track('tasks', call.id);
    const { nextTask } = await tasks.completeWithNext(call.id, broker.agencyId, broker.userId, {
      outcome: 'Wants another look',
      next_task: { title: 'Втори оглед', task_type: 'viewing', opportunity_id: deal.id, property_id: property.id, due_at: '2030-03-06T10:00' },
    });
    cleanup.track('tasks', nextTask?.id);
    expect(await viewings.findByTask(nextTask!.id, broker.agencyId)).toMatchObject({ property_id: property.id });
    await track({ task: task, viewingId: '' }, deal.id);
  });

  it('refuses a viewing task with a property but no time', async () => {
    const deal = await createDeal('buyer');
    const property = await createListedProperty();
    await expect(
      tasks.create(broker.agencyId, broker.userId, {
        title: 'No time',
        task_type: 'viewing',
        opportunity_id: deal.id,
        property_id: property.id,
      }),
    ).rejects.toEqual(new DomainError('errors.viewing.needs_time'));
  });

  it("offers the deal's contacts as clients and the property's owner, from the seed", async () => {
    const deal = '11111111-6666-6666-6666-666666666661';
    const property = '11111111-9999-0000-0000-000000000001';
    const { clients, owners } = await viewings.attendeeOptions(broker.agencyId, [deal], [property]);
    expect(clients[deal][0]).toMatchObject({ contact_id: '11111111-5555-5555-5555-555555555551' });
    expect(new Set(clients[deal].map((c) => c.contact_id)).size).toBe(clients[deal].length);
    expect(owners[property]).toEqual([{ contact_id: '11111111-5555-5555-5555-555555555552', name: expect.any(String) }]);

    const other = await new ViewingService(beta.db).attendeeOptions(beta.agencyId, [deal], [property]);
    expect(other).toEqual({ clients: {}, owners: {} });
  });

  describe('agency filter', () => {
    it('lists nothing for another agency, even with the deal id', async () => {
      const [first] = await new ViewingService(broker.db).listForProperty('11111111-9999-0000-0000-000000000004', broker.agencyId);
      expect(first).toBeDefined();
      expect(await new ViewingService(beta.db).listForDeal(first.opportunity_id, beta.agencyId)).toEqual([]);
      expect(await new ViewingService(broker.db).listForDeal(first.opportunity_id, beta.agencyId)).toEqual([]);
      expect(first.attendees[0]).toMatchObject({ role: 'client', name: expect.any(String) });
    });
  });
});
