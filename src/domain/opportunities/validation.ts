import { z } from 'zod';
import { nullableUuid } from '@/lib/validation';
import { agencyDateTimeSchema, TASK_TYPES } from '@/domain/tasks/validation';

// ── Sub-schemas ────────────────────────────────────────────────────────────

export const opportunityTypeSchema = z.enum([
  'buyer',
  'seller',
  'landlord',
  'tenant',
]);

export const opportunityStatusSchema = z.enum([
  'active',
  'won',
  'lost',
  'nurture',
  'archived',
]);

export const temperatureSchema = z.enum(['hot', 'warm', 'cold']);

/** Where a deal's next action falls: the list filter and the smart list filter read the same states. */
export const nextActionStateSchema = z.enum(['none', 'overdue', 'today', 'upcoming']);
export type NextActionState = z.infer<typeof nextActionStateSchema>;

export const participantRoleSchema = z.enum([
  'buyer',
  'seller',
  'landlord',
  'tenant',
  'co_owner',
  'representative',
  'broker',
  'other',
]);

// ── Opportunity schemas ────────────────────────────────────────────────────

export const createOpportunitySchema = z.object({
  title: z
    .string()
    .min(1, 'validation.title_required')
    .max(300, 'validation.title_too_long'),
  type: opportunityTypeSchema,
  stage_id: z.string().uuid('validation.stage_required'),
  source_id: nullableUuid(),
  inquiry_id: nullableUuid(),
  primary_contact_id: nullableUuid(),
  assigned_to: nullableUuid(),
  temperature: temperatureSchema.optional().default('warm'),
  expected_value: z.number().positive().nullable().optional(),
  currency: z.string().length(3, 'validation.invalid_currency').optional().default('EUR'),
  notes: z.string().max(10000).nullable().optional(),
});

export const updateOpportunitySchema = z.object({
  title: z
    .string()
    .min(1, 'validation.title_required')
    .max(300, 'validation.title_too_long')
    .optional(),
  type: opportunityTypeSchema.optional(),
  stage_id: z.string().uuid().optional(),
  source_id: nullableUuid(),
  primary_contact_id: nullableUuid(),
  assigned_to: nullableUuid(),
  temperature: temperatureSchema.nullable().optional(),
  expected_value: z.number().positive().nullable().optional(),
  currency: z.string().length(3, 'validation.invalid_currency').optional(),
  notes: z.string().max(10000).nullable().optional(),
});

export const closeOpportunitySchema = z
  .object({
    outcome: z.enum(['won', 'lost', 'nurture']),
    lost_reason: z.string().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    // lost_reason is required when outcome is 'lost'
    if (data.outcome === 'lost' && !data.lost_reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'validation.lost_reason_required',
        path: ['lost_reason'],
      });
    }
  });

/**
 * A board move (AD-084): to an open stage with no `close`, or to a terminal stage with the close
 * the stage's type asks for. move_opportunity_stage re-checks the outcome against the stage.
 */
export const moveOpportunityStageSchema = z
  .object({
    opportunity_id: z.string().uuid(),
    stage_id: z.string().uuid(),
    close: z
      .object({
        outcome: z.enum(['won', 'lost', 'nurture']),
        lost_reason: z.string().max(1000).nullable().optional(),
      })
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.close?.outcome === 'lost' && !data.close.lost_reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'validation.lost_reason_required',
        path: [],
      });
    }
  });

export type MoveOpportunityStageInput = z.infer<typeof moveOpportunityStageSchema>;

// ── Participant schemas ────────────────────────────────────────────────────

export const addParticipantSchema = z
  .object({
    contact_id: z.string().uuid().nullable().optional(),
    user_id: z.string().uuid().nullable().optional(),
    role: participantRoleSchema,
    notes: z.string().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.contact_id && !data.user_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'validation.participant_required',
        path: ['contact_id'],
      });
    }
  });

export type CreateOpportunitySchema = z.infer<typeof createOpportunitySchema>;
export type UpdateOpportunitySchema = z.infer<typeof updateOpportunitySchema>;
export type CloseOpportunitySchema = z.infer<typeof closeOpportunitySchema>;
export type AddParticipantSchema = z.infer<typeof addParticipantSchema>;

// ── Bulk actions on the deal list (FR-OPP-17, AD-068) ─────────────────────

/** The most deals one bulk change takes; bulk_update_opportunities enforces it too. */
export const BULK_MAX_IDS = 200;

/**
 * One bulk change: exactly one of a new owner, a new stage or a task per deal. The task's due
 * date is a `datetime-local` value read in agency time. bulk_update_opportunities re-checks all
 * of it (role, agency, active owner, agency stage).
 */
export function bulkUpdateSchema(timezone: string) {
  const task = z
    .object({
      title: z.string().trim().min(1, 'validation.title_required').max(300, 'validation.title_too_long'),
      task_type: z.enum(TASK_TYPES),
      due_at: agencyDateTimeSchema(timezone),
    })
    .strict();

  return z.object({
    ids: z
      .array(z.string().uuid())
      .min(1, 'errors.bulk.empty')
      .max(BULK_MAX_IDS, 'errors.bulk.too_many'),
    change: z.union(
      [
        z.object({ assigned_to: z.string().uuid() }).strict(),
        z.object({ stage_id: z.string().uuid() }).strict(),
        z.object({ task }).strict(),
      ],
      { errorMap: () => ({ message: 'errors.bulk.invalid_change' }) }
    ),
  });
}

export type BulkUpdateInput = z.infer<ReturnType<typeof bulkUpdateSchema>>;
export type BulkChange = BulkUpdateInput['change'];

/**
 * What a bulk change did: deals written, active deals that already had that owner or stage, and
 * closed deals skipped.
 */
export type BulkUpdateResult = { updated: number; unchanged: number; skipped: number };

// ── List filters ───────────────────────────────────────────────────────────

/** Whole days as typed in the URL: digits only, 1–3650 (as the smart list filter allows). */
const untouchedDaysParamSchema = z
  .string()
  .regex(/^\d{1,4}$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(3650));

/**
 * The opportunity list's URL filters: `?broker=`, `?temperature=`, and the smart-list ones
 * (spec: smart-lists, rule 3) `?source=<id>`, `?next=none|overdue|today|upcoming`,
 * `?untouched=<days>`, `?matches=new`. A value that doesn't parse (a stale link, a typo) means
 * "no filter" rather than an error or an empty list.
 */
export function parseOpportunityListFilters(params: {
  broker?: string;
  temperature?: string;
  source?: string;
  next?: string;
  untouched?: string;
  matches?: string;
  viewings?: string;
  offers?: string;
}) {
  const broker = z.string().uuid().safeParse(params.broker);
  const temperature = temperatureSchema.safeParse(params.temperature);
  const source = z.string().uuid().safeParse(params.source);
  const next = nextActionStateSchema.safeParse(params.next);
  const untouched = untouchedDaysParamSchema.safeParse(params.untouched);
  return {
    assignedTo: broker.success ? broker.data : undefined,
    temperature: temperature.success ? temperature.data : undefined,
    sourceId: source.success ? source.data : undefined,
    nextAction: next.success ? next.data : undefined,
    noTouchDays: untouched.success ? untouched.data : undefined,
    hasNewMatches: params.matches === 'new',
    viewingFeedbackDue: params.viewings === 'feedback',
    offerPending: params.offers === 'pending',
  };
}
