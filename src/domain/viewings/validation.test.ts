import { describe, expect, it } from 'vitest';
import { cancelViewingSchema, completeViewingSchema, viewingSchemas, VIEWING_DEFAULT_DURATION } from './validation';

const DEAL = '11111111-6666-6666-6666-666666666661';
const PROPERTY = '11111111-9999-0000-0000-000000000011';
const CONTACT = '11111111-5555-5555-5555-555555555551';
const MEMBER = '11111111-4444-4444-4444-444444444444';

const { schedule } = viewingSchemas('Europe/Sofia');

const valid = {
  opportunity_id: DEAL,
  property_id: PROPERTY,
  title: 'Оглед #1042',
  scheduled_at: '2026-12-01T11:00',
  assigned_to: MEMBER,
};

describe('viewingSchemas.schedule', () => {
  it('reads the time as agency time and defaults the duration to 45', () => {
    const parsed = schedule.parse(valid);
    expect(parsed.scheduled_at).toBe('2026-12-01T09:00:00.000Z');
    expect(parsed.duration_minutes).toBe(VIEWING_DEFAULT_DURATION);
    expect(parsed.attendees).toBeNull();
  });

  it('keeps no attendees (null: the RPC adds the client) apart from an empty list (nobody attends)', () => {
    expect(schedule.parse({ ...valid, attendees: null }).attendees).toBeNull();
    expect(schedule.parse({ ...valid, attendees: [] }).attendees).toEqual([]);
    expect(schedule.safeParse({ ...valid, attendees: 'not json' }).success).toBe(false);
  });

  it('keeps 15 and 240 minutes and refuses outside them', () => {
    expect(schedule.parse({ ...valid, duration_minutes: 15 }).duration_minutes).toBe(15);
    expect(schedule.parse({ ...valid, duration_minutes: '240' }).duration_minutes).toBe(240);
    expect(schedule.safeParse({ ...valid, duration_minutes: 10 }).success).toBe(false);
    expect(schedule.safeParse({ ...valid, duration_minutes: 241 }).success).toBe(false);
  });

  it('needs a time and a property', () => {
    const noTime = schedule.safeParse({ ...valid, scheduled_at: '' });
    expect(noTime.success).toBe(false);
    expect(noTime.error?.flatten().fieldErrors.scheduled_at).toEqual(['validation.invalid_date']);
    const noProperty = schedule.safeParse({ ...valid, property_id: '' });
    expect(noProperty.error?.flatten().fieldErrors.property_id).toEqual(['validation.property_required']);
  });

  it('trims the title and refuses an empty one', () => {
    expect(schedule.parse({ ...valid, title: '  Оглед  ' }).title).toBe('Оглед');
    expect(schedule.safeParse({ ...valid, title: '   ' }).success).toBe(false);
  });

  it('accepts attendees that are a contact or a member, and refuses both or neither', () => {
    const parsed = schedule.parse({
      ...valid,
      attendees: [
        { contact_id: CONTACT, role: 'client' },
        { user_id: MEMBER, role: 'co_broker' },
      ],
    });
    expect(parsed.attendees).toHaveLength(2);
    expect(schedule.safeParse({ ...valid, attendees: [{ contact_id: CONTACT, user_id: MEMBER, role: 'client' }] }).success).toBe(false);
    expect(schedule.safeParse({ ...valid, attendees: [{ role: 'client' }] }).success).toBe(false);
    expect(schedule.safeParse({ ...valid, attendees: [{ contact_id: CONTACT, role: 'buyer' }] }).success).toBe(false);
  });

  it('drops duplicate attendees', () => {
    const parsed = schedule.parse({
      ...valid,
      attendees: [
        { contact_id: CONTACT, role: 'client' },
        { contact_id: CONTACT, role: 'owner' },
      ],
    });
    expect(parsed.attendees).toEqual([{ contact_id: CONTACT, role: 'client' }]);
  });
});

describe('completeViewingSchema', () => {
  it('needs an interest on done, with the key on the field', () => {
    const missing = completeViewingSchema.safeParse({ status: 'done' });
    expect(missing.error?.flatten().fieldErrors.interest).toEqual(['errors.viewing.interest_required']);
    expect(completeViewingSchema.parse({ status: 'done', interest: 'high', feedback: '  Харесва му  ' })).toEqual({
      status: 'done',
      interest: 'high',
      feedback: 'Харесва му',
    });
  });

  it('drops the interest on a no-show and empties blank feedback', () => {
    expect(completeViewingSchema.parse({ status: 'no_show', interest: 'high', feedback: '   ' })).toEqual({
      status: 'no_show',
      interest: null,
      feedback: null,
    });
  });

  it('refuses another status and feedback over 2,000 characters', () => {
    expect(completeViewingSchema.safeParse({ status: 'cancelled' }).success).toBe(false);
    expect(completeViewingSchema.safeParse({ status: 'no_show', feedback: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('cancelViewingSchema', () => {
  it('keeps an optional reason up to 500 characters', () => {
    expect(cancelViewingSchema.parse({ reason: '  Болен  ' })).toEqual({ reason: 'Болен' });
    expect(cancelViewingSchema.parse({})).toEqual({ reason: null });
    expect(cancelViewingSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });
});
