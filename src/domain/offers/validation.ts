import { z } from 'zod';
import { moneySchema, type MoneyMessages } from '@/domain/listings/validation';
import { addDaysToKey } from '@/lib/time/agency-day';
import type { OfferDecision, OfferSide, OfferStatus } from './types';

/** Mirrors `offers.status` (AD-074). */
export const OFFER_STATUSES = ['pending', 'accepted', 'rejected', 'withdrawn', 'countered'] as const satisfies readonly OfferStatus[];

/** Mirrors `offers.side`. */
export const OFFER_SIDES = ['client', 'owner'] as const satisfies readonly OfferSide[];

/** What `decide_offer` takes. */
export const OFFER_DECISIONS = ['accepted', 'rejected', 'withdrawn'] as const satisfies readonly OfferDecision[];

/** `offers.amount` is `numeric(12,2)`. */
export const OFFER_MAX_AMOUNT = 9_999_999_999.99;

export const OFFER_CONDITIONS_MAX = 1000;

const OFFER_AMOUNT_MESSAGES = {
  required: 'validation.offer_amount_required',
  positive: 'validation.offer_amount_positive',
  cents: 'validation.offer_amount_cents',
} satisfies MoneyMessages;

const DEPOSIT_AMOUNT_MESSAGES = {
  required: 'validation.deposit_amount_required',
  positive: 'validation.deposit_amount_positive',
  cents: 'validation.deposit_amount_cents',
} satisfies MoneyMessages;

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

const isDateKey = (value: string) => DATE_KEY.test(value) && addDaysToKey(value, 0) === value;

/** A real calendar date or none: addDaysToKey round-trips only valid ones. */
const validUntil = z
  .string()
  .nullish()
  .transform((value) => (value ? value : null))
  .refine((value) => value === null || isDateKey(value), { message: 'validation.offer_valid_until' });

/** A first offer (`parent_id` null) or a counter to the pending `parent_id` (FR-OFF-01, FR-OFF-02). */
export const makeOfferSchema = z.object({
  opportunity_id: z.string().uuid(),
  property_id: z.string().uuid(),
  amount: moneySchema(OFFER_MAX_AMOUNT, OFFER_AMOUNT_MESSAGES),
  valid_until: validUntil,
  conditions: z
    .string()
    .trim()
    .max(OFFER_CONDITIONS_MAX, 'validation.offer_conditions_too_long')
    .nullish()
    .transform((value) => (value ? value : null)),
  parent_id: z.string().uuid().nullish().transform((value) => value ?? null),
});

export type MakeOfferInput = z.input<typeof makeOfferSchema>;
export type MakeOffer = z.output<typeof makeOfferSchema>;

export const decideOfferSchema = z.object({
  offer_id: z.string().uuid(),
  decision: z.enum(OFFER_DECISIONS),
});

export type DecideOfferInput = z.input<typeof decideOfferSchema>;

/** The deposit on an accepted sale offer (FR-OFF-04): amount and paid date; the contract date can follow. */
export const recordDepositSchema = z.object({
  offer_id: z.string().uuid(),
  deposit_amount: moneySchema(OFFER_MAX_AMOUNT, DEPOSIT_AMOUNT_MESSAGES),
  deposit_paid_on: z.string({ required_error: 'validation.deposit_paid_on' }).refine(isDateKey, { message: 'validation.deposit_paid_on' }),
  preliminary_contract_on: z
    .string()
    .nullish()
    .transform((value) => (value ? value : null))
    .refine((value) => value === null || isDateKey(value), { message: 'validation.offer_valid_until' }),
});

export type RecordDepositInput = z.input<typeof recordDepositSchema>;
