import { describe, expect, it } from 'vitest';
import {
  bulkUpdateSchema,
  createOpportunitySchema,
  moveOpportunityStageSchema,
  parseOpportunityListFilters,
  updateOpportunitySchema,
} from './validation';

const STAGE_ID = '22222222-2222-4222-8222-222222222222';

describe('opportunity schemas: optional references', () => {
  it('createOpportunitySchema parses "none" selects to null', () => {
    const parsed = createOpportunitySchema.parse({
      title: 'Flat in Lozenets',
      type: 'buyer',
      stage_id: STAGE_ID,
      source_id: 'none',
      inquiry_id: 'none',
      primary_contact_id: 'none',
      assigned_to: 'none',
    });
    expect(parsed).toMatchObject({
      source_id: null,
      inquiry_id: null,
      primary_contact_id: null,
      assigned_to: null,
    });
  });

  it('updateOpportunitySchema parses "none" selects to null', () => {
    const parsed = updateOpportunitySchema.parse({
      source_id: 'none',
      primary_contact_id: 'none',
      assigned_to: 'none',
    });
    expect(parsed).toMatchObject({ source_id: null, primary_contact_id: null, assigned_to: null });
  });
});

describe('parseOpportunityListFilters', () => {
  const BROKER_ID = '11111111-4444-4444-8444-444444444444';

  const SOURCE_ID = '33333333-4444-4444-8444-444444444444';

  it('reads a broker id and a temperature', () => {
    expect(parseOpportunityListFilters({ broker: BROKER_ID, temperature: 'hot' })).toMatchObject({
      assignedTo: BROKER_ID,
      temperature: 'hot',
    });
  });

  it('reads the smart-list filters: source, next action, untouched days, new matches', () => {
    expect(
      parseOpportunityListFilters({ source: SOURCE_ID, next: 'overdue', untouched: '14', matches: 'new' })
    ).toEqual({
      assignedTo: undefined,
      temperature: undefined,
      sourceId: SOURCE_ID,
      nextAction: 'overdue',
      noTouchDays: 14,
      hasNewMatches: true,
      viewingFeedbackDue: false,
      offerPending: false,
    });
  });

  it('treats missing params as no filter', () => {
    expect(parseOpportunityListFilters({})).toEqual({
      assignedTo: undefined,
      temperature: undefined,
      sourceId: undefined,
      nextAction: undefined,
      noTouchDays: undefined,
      hasNewMatches: false,
      viewingFeedbackDue: false,
      offerPending: false,
    });
  });

  it('reads the property-deal filters: viewings=feedback, offers=pending; other values are no filter', () => {
    expect(parseOpportunityListFilters({ viewings: 'feedback', offers: 'pending' })).toMatchObject({ viewingFeedbackDue: true, offerPending: true });
    expect(parseOpportunityListFilters({ viewings: 'all', offers: 'yes' })).toMatchObject({ viewingFeedbackDue: false, offerPending: false });
  });

  it.each(['all', '', 'not-a-uuid'])('ignores source %j', (source) => {
    expect(parseOpportunityListFilters({ source }).sourceId).toBeUndefined();
  });

  it.each(['all', '', 'tomorrow'])('ignores next action %j', (next) => {
    expect(parseOpportunityListFilters({ next }).nextAction).toBeUndefined();
  });

  it.each(['', '0', '-3', '2.5', 'ten', '1e1', '3651'])('ignores untouched days %j', (untouched) => {
    expect(parseOpportunityListFilters({ untouched }).noTouchDays).toBeUndefined();
  });

  it.each(['', 'all', 'yes'])('reads matches %j as no new-matches filter', (matches) => {
    expect(parseOpportunityListFilters({ matches }).hasNewMatches).toBe(false);
  });

  it.each(['all', '', 'not-a-uuid'])('ignores broker %j', (broker) => {
    expect(parseOpportunityListFilters({ broker }).assignedTo).toBeUndefined();
  });

  it.each(['all', '', 'boiling'])('ignores temperature %j', (temperature) => {
    expect(parseOpportunityListFilters({ temperature }).temperature).toBeUndefined();
  });
});

describe('bulkUpdateSchema (FR-OPP-17)', () => {
  const TZ = 'Europe/Sofia';
  const ID = '33333333-3333-4333-8333-333333333333';
  const USER = '44444444-4444-4444-8444-444444444444';
  const schema = bulkUpdateSchema(TZ);

  it('takes one owner change', () => {
    expect(schema.parse({ ids: [ID], change: { assigned_to: USER } })).toEqual({ ids: [ID], change: { assigned_to: USER } });
  });

  it('takes one stage change', () => {
    expect(schema.parse({ ids: [ID], change: { stage_id: STAGE_ID } }).change).toEqual({ stage_id: STAGE_ID });
  });

  it('reads a task due date as agency time', () => {
    const parsed = schema.parse({
      ids: [ID],
      change: { task: { title: ' Call back ', task_type: 'call', due_at: '2026-12-01T10:00' } },
    });
    expect(parsed.change).toEqual({ task: { title: 'Call back', task_type: 'call', due_at: '2026-12-01T08:00:00.000Z' } });
  });

  it('refuses two changes at once', () => {
    expect(schema.safeParse({ ids: [ID], change: { assigned_to: USER, stage_id: STAGE_ID } }).success).toBe(false);
  });

  it('refuses no change', () => {
    expect(schema.safeParse({ ids: [ID], change: {} }).success).toBe(false);
  });

  it('refuses an empty selection and more than 200 ids', () => {
    const empty = schema.safeParse({ ids: [], change: { assigned_to: USER } });
    expect(empty.success).toBe(false);
    expect(empty.error?.issues[0].message).toBe('errors.bulk.empty');

    const many = schema.safeParse({ ids: Array.from({ length: 201 }, () => ID), change: { assigned_to: USER } });
    expect(many.success).toBe(false);
    expect(many.error?.issues[0].message).toBe('errors.bulk.too_many');
  });

  it('refuses a task without a title, a type or a valid due date', () => {
    const task = { title: 'Call', task_type: 'call', due_at: '2026-12-01T10:00' };
    expect(schema.safeParse({ ids: [ID], change: { task: { ...task, title: '  ' } } }).success).toBe(false);
    expect(schema.safeParse({ ids: [ID], change: { task: { ...task, task_type: undefined } } }).success).toBe(false);
    expect(schema.safeParse({ ids: [ID], change: { task: { ...task, due_at: '' } } }).success).toBe(false);
    expect(schema.safeParse({ ids: [ID], change: { task: { ...task, due_at: 'tomorrow' } } }).success).toBe(false);
  });

  it('refuses ids that are not uuids', () => {
    expect(schema.safeParse({ ids: ['nope'], change: { assigned_to: USER } }).success).toBe(false);
  });
});

describe('moveOpportunityStageSchema', () => {
  const ids = { opportunity_id: '11111111-1111-4111-8111-111111111111', stage_id: '22222222-2222-4222-8222-222222222222' };

  it('takes an open-stage move without a close', () => {
    expect(moveOpportunityStageSchema.safeParse(ids).success).toBe(true);
  });

  it('takes a won or nurture close without a reason', () => {
    expect(moveOpportunityStageSchema.safeParse({ ...ids, close: { outcome: 'won' } }).success).toBe(true);
    expect(moveOpportunityStageSchema.safeParse({ ...ids, close: { outcome: 'nurture' } }).success).toBe(true);
  });

  it('needs a non-blank reason for a lost close', () => {
    for (const lost_reason of [undefined, null, '', '   ']) {
      const result = moveOpportunityStageSchema.safeParse({ ...ids, close: { outcome: 'lost', lost_reason } });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].message).toBe('validation.lost_reason_required');
    }
    expect(moveOpportunityStageSchema.safeParse({ ...ids, close: { outcome: 'lost', lost_reason: 'Sold elsewhere' } }).success).toBe(true);
  });

  it('refuses ids that are not uuids and unknown outcomes', () => {
    expect(moveOpportunityStageSchema.safeParse({ ...ids, stage_id: 'x' }).success).toBe(false);
    expect(moveOpportunityStageSchema.safeParse({ ...ids, close: { outcome: 'archived' } }).success).toBe(false);
  });
});
