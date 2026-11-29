import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { TaskService } from '@/domain/tasks/service';
import { ExceptionsRepository } from './repository';
import { resolveRules } from './rules';

/**
 * "Owner deactivated" on Exceptions (spec data-history rule 12, FR-TEM-10). The suite makes its
 * own deactivated Alpha member with a deal, an inquiry, a property and pending tasks, so the
 * seeded members stay as they are.
 */
describeServices('Exceptions: owner deactivated against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let manager: TestSession;
  let leaverId: string;
  let dealId: string;
  let propertyId: string;
  let aloneTaskId: string;

  beforeAll(async () => {
    admin = adminClient();
    manager = await signInAs('manager@alpha.bg');
    const stamp = Date.now();

    const { data: created, error } = await admin.auth.admin.createUser({
      email: `leaver-${stamp}@alpha.test`,
      password: `pw-${stamp}-x`,
      email_confirm: true,
      user_metadata: { display_name: 'Lea Leaver' },
    });
    if (error) throw error;
    leaverId = created.user.id;

    const insert = async (table: string, row: Record<string, unknown>) => {
      const { data, error: insertError } = await admin.from(table).insert(row).select('id').single();
      if (insertError) throw new Error(`${table}: ${insertError.message}`);
      cleanup.track(table, data.id as string);
      return data.id as string;
    };

    await insert('agency_memberships', { agency_id: manager.agencyId, user_id: leaverId, role: 'broker', status: 'deactivated' });
    const { data: stage } = await admin.from('stages').select('id').eq('agency_id', manager.agencyId).order('sort_order').limit(1).single();
    const { data: settlement } = await admin.from('settlements').select('id').limit(1).single();

    dealId = await insert('opportunities', {
      agency_id: manager.agencyId, title: `Left deal ${stamp}`, type: 'buyer', stage_id: stage!.id, assigned_to: leaverId, status: 'active',
    });
    await insert('opportunities', {
      agency_id: manager.agencyId, title: `Left won deal ${stamp}`, type: 'buyer', stage_id: stage!.id, assigned_to: leaverId, status: 'won',
    });
    await insert('inquiries', { agency_id: manager.agencyId, assigned_to: leaverId, status: 'new', caller_name: `Left caller ${stamp}` });
    propertyId = await insert('properties', { agency_id: manager.agencyId, code: 1, type: 'garage', settlement_id: settlement!.id, assigned_to: leaverId });
    for (const title of ['Left task on deal', 'Second left task']) {
      await insert('tasks', {
        agency_id: manager.agencyId, opportunity_id: dealId, title, task_type: 'call',
        due_at: new Date(Date.now() + 86_400_000).toISOString(), assigned_to: leaverId,
      });
    }
    // On nothing: no listed row takes it along, so it is a row of its own.
    aloneTaskId = await insert('tasks', {
      agency_id: manager.agencyId, title: `Left alone task ${stamp}`, task_type: 'other',
      due_at: new Date(Date.now() + 86_400_000).toISOString(), assigned_to: leaverId,
    });
  });

  afterAll(async () => {
    await cleanup.run();
    if (leaverId) await admin.auth.admin.deleteUser(leaverId);
  });

  it('lists their open deal, inquiry, property and a task on nothing, with their name, and counts their pending tasks', async () => {
    const data = await new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, 'Europe/Sofia', resolveRules([]));
    const section = data.ownerDeactivated!;
    const mine = section.items.filter((item) => item.owner_id === leaverId);

    expect(mine.map((item) => item.kind).sort()).toEqual(['deal', 'inquiry', 'property', 'task']);
    expect(mine.every((item) => item.owner_name === 'Lea Leaver')).toBe(true);
    expect(mine.find((item) => item.kind === 'deal')?.id).toBe(dealId);
    expect(mine.find((item) => item.kind === 'task')).toMatchObject({ id: aloneTaskId, task_link: null });
    expect(section.pendingTasks).toBeGreaterThanOrEqual(3);
  });

  it('skips the section in an agency with no deactivated member', async () => {
    const beta = await signInAs('manager@beta.bg');

    expect((await new ExceptionsRepository(beta.db).getDashboardData(beta.agencyId, 'Europe/Sofia', resolveRules([]))).ownerDeactivated).toBeNull();
  });

  it('refuses to reassign to someone who is not an active member', async () => {
    await expect(new OpportunityService(manager.db).reassign(dealId, manager.agencyId, crypto.randomUUID())).rejects.toMatchObject({
      code: 'errors.assignee_not_member',
    });
    await expect(new PropertyService(manager.db).reassign(propertyId, manager.agencyId, crypto.randomUUID())).rejects.toMatchObject({
      code: 'properties.errors.assigneeNotMember',
    });
  });

  it('reassigns a left-behind task from the section', async () => {
    const task = await new TaskService(manager.db).reassign(aloneTaskId, manager.agencyId, manager.userId);

    expect(task.assigned_to).toBe(manager.userId);
    await expect(new TaskService(manager.db).reassign(aloneTaskId, manager.agencyId, crypto.randomUUID())).rejects.toMatchObject({
      code: 'errors.assignee_not_member',
    });
  });

  it('reassigns the property from the section', async () => {
    const property = await new PropertyService(manager.db).reassign(propertyId, manager.agencyId, manager.userId);

    expect(property.assigned_to).toBe(manager.userId);
  });

  it('reassigning the deal from the section takes its pending tasks along', async () => {
    await new OpportunityService(manager.db).reassign(dealId, manager.agencyId, manager.userId);

    const { data: tasks } = await manager.db
      .from('tasks')
      .select('assigned_to')
      .eq('agency_id', manager.agencyId)
      .eq('opportunity_id', dealId);
    expect(tasks!.map((task) => task.assigned_to)).toEqual([manager.userId, manager.userId]);

    const data = await new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, 'Europe/Sofia', resolveRules([]));
    expect(data.ownerDeactivated!.items.some((item) => item.id === dealId)).toBe(false);
  });
});
