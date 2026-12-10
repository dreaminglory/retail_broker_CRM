import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { DomainError } from '@/lib/errors';
import { agencyDateKey, addDaysToKey, agencyDayRange } from '@/lib/time/agency-day';
import { firstParam, type SearchParamValue } from '@/lib/url-state';
import { OPEN_LISTING_STATUSES } from '@/domain/listings/validation';
import type { OfferType } from '@/domain/listings/types';
import { MatchingRepository } from '@/domain/matching/repository';
import type { OfferStatus } from '@/domain/offers/types';
import type { ViewingInterest } from '@/domain/viewings/types';

/**
 * The seller activity report (spec: manager-insight, rules 21 and 22, FR-PRP-16): what the agency
 * did for one property over a date range, to hand to its owner. It never carries a buyer's name,
 * phone or email: `mapReportRows` copies only the whitelisted columns of each row, so a field a
 * query adds later cannot reach the page (invariant in docs/domain-model.md, test in
 * seller-report.test.ts).
 */

const DAY_KEY = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  });

export type ReportParams = { from: string; to: string; feedback: boolean };

/** `?from=&to=&feedback=1` as a page gets it; a bad or missing date takes its default, `from` never passes `to`. */
export function parseReportParams(
  query: Record<string, SearchParamValue>,
  defaults: { from: string; today: string },
): ReportParams {
  const pick = (value: SearchParamValue) => {
    const parsed = DAY_KEY.safeParse(firstParam(value));
    return parsed.success ? parsed.data : undefined;
  };
  const to = pick(query.to) ?? defaults.today;
  let from = pick(query.from) ?? defaults.from;
  if (from > to) from = to;
  return { from, to, feedback: firstParam(query.feedback) === '1' };
}

/** Where the range starts by default: the day the listing started, else 30 days ago (never after today). */
export function defaultReportFrom(listedAt: string | null, today: string, timezone: string): string {
  const start = listedAt ? agencyDateKey(timezone, new Date(listedAt)) : addDaysToKey(today, -30);
  return start > today ? today : start;
}

/** Whole agency-local days since the listing started; null without one, 0 on the first day. */
export function daysOnMarket(listedAt: string | null, today: string, timezone: string): number | null {
  if (!listedAt) return null;
  const start = agencyDateKey(timezone, new Date(listedAt));
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000));
}

export type ReportInterest = ViewingInterest;
export const REPORT_INTERESTS: readonly ReportInterest[] = ['high', 'medium', 'low', 'none'];

type Row = Record<string, unknown>;
type RawViewing = Row & { status: string; interest: string | null; feedback: string | null; scheduled_at: string };
type RawOffer = Row & { created_at: string; amount: number | string; status: string };
type RawPriceAudit = Row & { performed_at: string; old_value: string | null; new_value: string | null; metadata?: Row | null };

export type SellerReportData = {
  viewings: {
    done: number;
    byInterest: Record<ReportInterest, number>;
    /** Null unless the broker ticked "Покажи отзивите"; text only, never who said it. */
    feedback: { at: string; interest: ReportInterest; text: string }[] | null;
  };
  offers: { at: string; amount: number; status: OfferStatus }[];
  priceChanges: { at: string; from: number; to: number; offerType: OfferType | null }[];
};

const inRange = (at: string, range: { from: string; before: string }) => at >= range.from && at < range.before;
const interestOf = (value: string | null): ReportInterest => (REPORT_INTERESTS.includes(value as ReportInterest) ? (value as ReportInterest) : 'none');

/**
 * Raw rows to the report, keeping only dates, amounts, statuses, interest and (when asked) feedback
 * text. Pure: the range is half-open UTC bounds.
 */
export function mapReportRows(input: {
  viewings: RawViewing[];
  offers: RawOffer[];
  priceAudits: RawPriceAudit[];
  range: { from: string; before: string };
  showFeedback: boolean;
}): SellerReportData {
  const { range } = input;
  const done = input.viewings
    .filter((row) => row.status === 'done' && inRange(row.scheduled_at, range))
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const byInterest: Record<ReportInterest, number> = { high: 0, medium: 0, low: 0, none: 0 };
  for (const row of done) byInterest[interestOf(row.interest)] += 1;

  const feedback = input.showFeedback
    ? done
        .filter((row) => row.feedback?.trim())
        .map((row) => ({ at: row.scheduled_at, interest: interestOf(row.interest), text: row.feedback!.trim() }))
    : null;

  const offers = input.offers
    .filter((row) => inRange(row.created_at, range))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((row) => ({ at: row.created_at, amount: Number(row.amount), status: row.status as OfferStatus }));

  const priceChanges = input.priceAudits
    .filter((row) => inRange(row.performed_at, range))
    .sort((a, b) => a.performed_at.localeCompare(b.performed_at))
    .flatMap((row) => {
      const from = row.old_value === null ? NaN : Number(row.old_value);
      const to = row.new_value === null ? NaN : Number(row.new_value);
      if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
      const type = row.metadata?.offer_type;
      return [{ at: row.performed_at, from, to, offerType: type === 'sale' || type === 'rent' ? (type as OfferType) : null }];
    });

  return { viewings: { done: done.length, byInterest, feedback }, offers, priceChanges };
}

export type SellerReport = SellerReportData & {
  agency: { name: string; logoPath: string | null };
  broker: { name: string; email: string } | null;
  listedAt: string | null;
  daysOnMarket: number | null;
  matchingBuyers: number;
  range: { from: string; to: string };
  feedbackShown: boolean;
};

/** Builds the report with the caller's client (RLS) and an explicit agency filter on every read. */
export class SellerReportService {
  constructor(private readonly db: SupabaseClient) {}

  /** The listing start the default range uses: the earliest open listing's, if any. */
  async listingStart(propertyId: string, agencyId: string): Promise<string | null> {
    const { data, error } = await this.db
      .from('listings')
      .select('listed_at')
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .in('status', [...OPEN_LISTING_STATUSES])
      .order('listed_at', { ascending: true })
      .limit(1);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch listing: ${error.message}`);
    return (data?.[0]?.listed_at as string | undefined) ?? null;
  }

  /**
   * `listedAt` is the listing start when the caller already has it (the page reads it for the
   * default range); left out, it is read here.
   */
  async build(
    propertyId: string,
    agencyId: string,
    options: {
      from: string;
      to: string;
      feedback: boolean;
      timezone: string;
      today: string;
      assignedTo: string | null;
      listedAt?: string | null;
    },
  ): Promise<SellerReport> {
    const { timezone } = options;
    const range = { from: agencyDayRange(options.from, timezone).from, before: agencyDayRange(options.to, timezone).before };

    const [listedAt, viewings, offers, audits, matches, agency, broker] = await Promise.all([
      options.listedAt !== undefined ? options.listedAt : this.listingStart(propertyId, agencyId),
      // Columns only: no attendees, so no buyer name is ever read.
      this.db
        .from('viewings')
        .select('id, scheduled_at, status, interest, feedback')
        .eq('agency_id', agencyId)
        .eq('property_id', propertyId)
        .eq('status', 'done')
        .gte('scheduled_at', range.from)
        .lt('scheduled_at', range.before),
      this.db
        .from('offers')
        .select('id, created_at, amount, status')
        .eq('agency_id', agencyId)
        .eq('property_id', propertyId)
        .gte('created_at', range.from)
        .lt('created_at', range.before),
      this.db
        .from('audit_log')
        .select('id, performed_at, old_value, new_value, metadata')
        .eq('agency_id', agencyId)
        .eq('entity_type', 'listing')
        .eq('field_name', 'price')
        .eq('metadata->>property_id', propertyId)
        .gte('performed_at', range.from)
        .lt('performed_at', range.before),
      new MatchingRepository(this.db).countsForProperties([propertyId]),
      this.db.from('agencies').select('name, logo_path').eq('id', agencyId).single(),
      options.assignedTo
        ? this.db.from('profiles').select('display_name, email').eq('id', options.assignedTo).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    for (const { error } of [viewings, offers, audits, agency, broker]) {
      if (error) throw new DomainError('errors.loadFailed', `Failed to build the seller report: ${error.message}`);
    }

    const mapped = mapReportRows({
      viewings: (viewings.data ?? []) as RawViewing[],
      offers: (offers.data ?? []) as RawOffer[],
      priceAudits: (audits.data ?? []) as RawPriceAudit[],
      range,
      showFeedback: options.feedback,
    });
    const brokerRow = broker.data as { display_name: string; email: string } | null;
    const agencyRow = agency.data as { name: string; logo_path: string | null } | null;

    return {
      ...mapped,
      agency: { name: agencyRow?.name ?? '', logoPath: agencyRow?.logo_path ?? null },
      broker: brokerRow ? { name: brokerRow.display_name, email: brokerRow.email } : null,
      listedAt,
      daysOnMarket: daysOnMarket(listedAt, options.today, timezone),
      matchingBuyers: matches.find((row) => row.property_id === propertyId)?.buyers ?? 0,
      range: { from: options.from, to: options.to },
      feedbackShown: options.feedback,
    };
  }
}
