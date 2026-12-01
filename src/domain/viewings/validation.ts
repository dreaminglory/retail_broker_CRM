import { z } from 'zod';
import { agencyDateTimeSchema } from '@/domain/tasks/validation';
import type { ViewingAttendeeRole, ViewingInterest, ViewingStatus } from './types';

/** Mirrors `viewings.status` (AD-073). */
export const VIEWING_STATUSES = ['scheduled', 'done', 'cancelled', 'no_show'] as const satisfies readonly ViewingStatus[];

/** Mirrors `viewings.interest`, strongest first. */
export const VIEWING_INTERESTS = ['high', 'medium', 'low', 'none'] as const satisfies readonly ViewingInterest[];

/** Mirrors `viewing_attendees.role`. */
export const VIEWING_ATTENDEE_ROLES = ['client', 'owner', 'co_broker', 'other'] as const satisfies readonly ViewingAttendeeRole[];

/** Founder-changeable default (AD-073); the `CHECK` allows 15–240. */
export const VIEWING_DEFAULT_DURATION = 45;
export const VIEWING_MIN_DURATION = 15;
export const VIEWING_MAX_DURATION = 240;

const attendeeSchema = z
  .object({
    contact_id: z.string().uuid().optional(),
    user_id: z.string().uuid().optional(),
    role: z.enum(VIEWING_ATTENDEE_ROLES),
  })
  .refine((a) => (a.contact_id === undefined) !== (a.user_id === undefined), { message: 'errors.viewing.attendee' });

export type ViewingAttendeeInput = z.output<typeof attendeeSchema>;

/** Keeps the first row per contact or member, as the unique indexes would. */
function uniqueAttendees(attendees: ViewingAttendeeInput[]): ViewingAttendeeInput[] {
  const seen = new Set<string>();
  return attendees.filter((a) => {
    const key = a.contact_id ? `c:${a.contact_id}` : `u:${a.user_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Viewing schemas bound to the agency's timezone, which the time is read in. */
export function viewingSchemas(timezone: string) {
  const schedule = z.object({
    opportunity_id: z.string().uuid(),
    property_id: z.string({ required_error: 'validation.property_required' }).uuid('validation.property_required'),
    title: z.string().trim().min(1, 'validation.title_required').max(300, 'validation.title_too_long'),
    scheduled_at: agencyDateTimeSchema(timezone),
    duration_minutes: z.coerce
      .number()
      .int()
      .min(VIEWING_MIN_DURATION, 'validation.viewing_duration')
      .max(VIEWING_MAX_DURATION, 'validation.viewing_duration')
      .default(VIEWING_DEFAULT_DURATION),
    assigned_to: z.string().uuid('errors.assignee_not_member'),
    // null: the deal's primary contact attends as client; []: nobody (schedule_viewing).
    attendees: z.array(attendeeSchema).max(20).transform(uniqueAttendees).nullable().default(null),
  });

  return { schedule };
}

export type ScheduleViewingInput = z.input<ReturnType<typeof viewingSchemas>['schedule']>;
export type ScheduleViewing = z.output<ReturnType<typeof viewingSchemas>['schedule']>;

/** The outcomes `complete_viewing` takes. */
export const VIEWING_COMPLETION_STATUSES = ['done', 'no_show'] as const satisfies readonly ViewingStatus[];

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .nullish()
    .transform((value) => (value ? value : null));

/** Completing a viewing (FR-VIE-02): `done` needs an interest; a no-show has none. */
export const completeViewingSchema = z
  .object({
    status: z.enum(VIEWING_COMPLETION_STATUSES),
    interest: z.enum(VIEWING_INTERESTS).nullish(),
    feedback: optionalText(2000, 'validation.viewing_feedback_too_long'),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'done' && !value.interest) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['interest'], message: 'errors.viewing.interest_required' });
    }
  })
  .transform((value) => ({ ...value, interest: value.status === 'done' ? (value.interest ?? null) : null }));

export const cancelViewingSchema = z.object({
  reason: optionalText(500, 'validation.viewing_reason_too_long'),
});

export type CompleteViewingInput = z.input<typeof completeViewingSchema>;
export type CancelViewingInput = z.input<typeof cancelViewingSchema>;
