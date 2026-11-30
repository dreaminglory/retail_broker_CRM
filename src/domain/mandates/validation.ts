import { z } from 'zod';
import { addDaysToKey } from '@/lib/time/agency-day';
import type { MandateKind } from './types';

/** Mirrors `mandates.kind` (AD-075). */
export const MANDATE_KINDS = ['exclusive', 'non_exclusive'] as const satisfies readonly MandateKind[];

/** Mirrors the `mandates.notes` CHECK. */
export const MANDATE_NOTES_MAX = 500;

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date: addDaysToKey round-trips only valid ones. */
const isDateKey = (value: string) => DATE_KEY.test(value) && addDaysToKey(value, 0) === value;

const emptyToNull = (value: string | null | undefined) => (value ? value : null);

/**
 * A new mandate (`mandate_id` null), an edit of the open one, or a renewal that ends it and adds
 * a new one (FR-MAN-01, FR-MAN-02). The same rules as `save_mandate`: an exclusive mandate needs
 * an expiry, and the expiry is after the start (D5).
 */
export const saveMandateSchema = z
  .object({
    listing_id: z.string().uuid(),
    mandate_id: z.string().uuid().nullish().transform((value) => value ?? null),
    renew: z.boolean().default(false),
    kind: z.enum(MANDATE_KINDS),
    starts_on: z.string({ required_error: 'validation.mandate_starts_on' }).refine(isDateKey, { message: 'validation.mandate_starts_on' }),
    expires_on: z
      .string()
      .nullish()
      .transform(emptyToNull)
      .refine((value) => value === null || isDateKey(value), { message: 'validation.mandate_expires_on' }),
    signed_with: z
      .union([z.string().uuid(), z.literal('')])
      .nullish()
      .transform(emptyToNull),
    notes: z
      .string()
      .trim()
      .max(MANDATE_NOTES_MAX, 'validation.mandate_notes_too_long')
      .nullish()
      .transform(emptyToNull),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'exclusive' && value.expires_on === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expires_on'], message: 'validation.mandate_expiry_required' });
    }
    // Date keys compare as strings.
    if (value.expires_on !== null && value.expires_on <= value.starts_on) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expires_on'], message: 'validation.mandate_expiry_order' });
    }
    if (value.renew && value.mandate_id === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mandate_id'], message: 'validation.mandate_renew_without_mandate' });
    }
  });

export type SaveMandateInput = z.input<typeof saveMandateSchema>;
export type SaveMandate = z.output<typeof saveMandateSchema>;

export const endMandateSchema = z.object({
  mandate_id: z.string().uuid(),
});

export type EndMandateInput = z.input<typeof endMandateSchema>;
