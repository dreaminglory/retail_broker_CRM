import { DomainError, rpcFailure } from "@/lib/errors";
/**
 * Inquiry service.
 * Enforces status transition rules and the convert-to-opportunity flow.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { InquiryRepository } from './repository';
import type { Inquiry, CreateInquiryInput, UpdateInquiryInput } from './types';
import {
  createInquirySchema,
  updateInquirySchema,
  dismissInquirySchema,
  convertInquirySchema,
  joinInquirySchema,
  editInquirySchemaFor,
  callerContactMethods,
  INQUIRY_STATUS_TRANSITIONS,
} from './validation';
import type { ConvertInquirySchema, JoinInquirySchema } from './validation';
import type { JoinableOpportunity } from './types';
import { generateDisplayName } from '../contacts/validation';
import { findPotentialDuplicates, type PotentialDuplicate } from '../contacts/duplicate-detection';
import { MemberRepository } from '../members/repository';
import { ProfileRepository } from '../profiles/repository';
import { fallbackAuthor, profileToAuthor } from '../timeline/service';
import type { TimelineAudit } from '../timeline/types';
import type { InquiryListOptions } from './repository';
import type { CallerMatchGroup } from './types';
import type { Locale } from '@/i18n/config';
import { MatchingService } from '../matching/service';
import { callerSource, findCallerContact } from './caller-contact';
import { deskKpis, deskWindowStart, type DeskKpis } from './desk-kpis';

/** Most of a caller's deals the inquiry panel shows matches for, and matches per deal (rule 1). */
export const CALLER_MATCH_DEALS = 2;
export const CALLER_MATCHES_PER_DEAL = 3;

/** An inquiry after a change, and who had it before, so a caller can tell if the assignee moved. */
export type InquiryChange = { inquiry: Inquiry; previousAssignee: string | null };

export class InquiryService {
  private readonly db: SupabaseClient;
  private readonly repo: InquiryRepository;

  constructor(db: SupabaseClient) {
    this.db = db;
    this.repo = new InquiryRepository(db);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  async list(agencyId: string, opts?: InquiryListOptions): Promise<Inquiry[]> {
    return this.repo.findAll(agencyId, opts);
  }

  async listPage(
    agencyId: string,
    opts?: InquiryListOptions
  ): Promise<{ rows: Inquiry[]; total: number }> {
    return this.repo.findPage(agencyId, opts);
  }

  async getById(id: string, agencyId: string): Promise<Inquiry | null> {
    return this.repo.findById(id, agencyId);
  }

  /**
   * The inquiry's history for its panel (spec data-history rule 3): newest first, each row with
   * the member who made it; a row with no performer ("System") has no author.
   */
  async getHistory(id: string, agencyId: string): Promise<TimelineAudit[]> {
    const rows = await this.repo.findHistory(id, agencyId);
    const ids = rows.flatMap((row) => (row.performed_by ? [row.performed_by] : []));
    const profiles = await new ProfileRepository(this.db).getProfilesByIds(ids);
    return rows.map((row) => {
      const profile = row.performed_by ? profiles.get(row.performed_by) : undefined;
      const author = profile ? profileToAuthor(profile) : row.performed_by ? fallbackAuthor(row.performed_by) : null;
      return { ...row, author };
    });
  }

  /**
   * The inquiry desk's four figures (FR-INQ-18, FR-INQ-19, AD-069): agency-wide, imports left
   * out, never following the list's filters (rule 4).
   */
  async getDeskKpis(agencyId: string, timezone: string, now: Date = new Date()): Promise<DeskKpis> {
    const rows = await this.repo.findDeskKpiRows(agencyId, deskWindowStart(now, timezone).toISOString());
    return deskKpis(rows, now, timezone);
  }

  /**
   * The top matching properties for the caller's open buyer or tenant deals (FR-INQ-20, spec
   * work-views rules 1–3, AD-069): only for one known contact, or the deal a converted inquiry
   * went to. Deals with no matches are left out; an empty list means the panel shows nothing.
   */
  async findCallerMatches(inquiry: Inquiry, agencyId: string, locale: Locale): Promise<CallerMatchGroup[]> {
    const source = callerSource(inquiry);
    if (source.kind === 'none') return [];

    let by: { contactId: string } | { opportunityId: string };
    if (source.kind === 'deal') by = { opportunityId: source.opportunityId };
    else if (source.kind === 'contact') by = { contactId: source.contactId };
    else {
      const contactId = await findCallerContact(this.db, agencyId, { phone: inquiry.caller_phone, email: inquiry.caller_email });
      if (!contactId) return [];
      by = { contactId };
    }

    const deals = await this.repo.findCallerDeals(agencyId, by, CALLER_MATCH_DEALS);
    const matching = new MatchingService(this.db);
    const groups = await Promise.all(
      deals.map(async (deal) => {
        const page = await matching.forOpportunity(deal.id, agencyId, locale, { pageSize: CALLER_MATCHES_PER_DEAL });
        return {
          opportunityId: deal.id,
          title: deal.title,
          type: deal.type,
          budgetMin: deal.budget_min,
          budgetMax: deal.budget_max,
          total: page.total,
          matches: page.rows,
        };
      }),
    );
    return groups.filter((group) => group.matches.length > 0);
  }

  // ── Mutations ─────────────────────────────────────────────────────────────

  /** Creates a new inquiry (manual entry). Status defaults to 'new'. */
  async create(
    agencyId: string,
    userId: string,
    input: CreateInquiryInput
  ): Promise<Inquiry> {
    const parsed = createInquirySchema.parse(input);
    await this.assertAssignable(agencyId, parsed.assigned_to);
    return this.repo.create(agencyId, userId, parsed as CreateInquiryInput);
  }

  /** Updates mutable fields on an inquiry. Does NOT advance status. */
  async update(
    id: string,
    agencyId: string,
    input: UpdateInquiryInput
  ): Promise<InquiryChange> {
    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');

    return this.applyUpdate(current, agencyId, input);
  }

  /** Applies a person's edit. A stored phone the edit leaves unchanged isn't validated or rewritten. */
  async edit(id: string, agencyId: string, input: unknown): Promise<InquiryChange> {
    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');

    const { caller_phone: callerPhone, ...rest } = editInquirySchemaFor(current.caller_phone).parse(input);
    return this.applyUpdate(current, agencyId, {
      ...rest,
      ...(callerPhone !== current.caller_phone && { caller_phone: callerPhone }),
    });
  }

  /** Marks the inquiry as 'contacted'. */
  async markContacted(id: string, agencyId: string): Promise<Inquiry> {
    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');
    this.assertValidTransition(current.status, 'contacted');
    return this.repo.update(id, agencyId, { status: 'contacted' });
  }

  /** Dismisses an inquiry with an optional reason. Terminal — cannot revert. */
  async dismiss(
    id: string,
    agencyId: string,
    input: { dismissed_reason?: string | null }
  ): Promise<Inquiry> {
    const parsed = dismissInquirySchema.parse(input);
    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');
    this.assertValidTransition(current.status, 'dismissed');
    return this.repo.update(id, agencyId, {
      status: 'dismissed',
      dismissed_reason: parsed.dismissed_reason ?? null,
    });
  }

  /**
   * Finds contacts that a conversion would duplicate, matching the new contact's name
   * and the caller's phone and email (FR-INQ-14).
   */
  async findConversionDuplicates(
    id: string,
    agencyId: string,
    newContact: NonNullable<ConvertInquirySchema['create_contact']>
  ): Promise<PotentialDuplicate[]> {
    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');

    return findPotentialDuplicates(this.db, agencyId, {
      ...newContact,
      contact_methods: callerContactMethods(current),
    });
  }

  /**
   * Converts an inquiry to an opportunity (FR-INQ-07).
   * Optionally creates a new contact or links an existing one.
   * Sets inquiry status to 'converted' — terminal.
   * All of it happens in the `convert_inquiry` RPC, or none of it does (AD-050).
   */
  async convert(
    id: string,
    agencyId: string,
    input: ConvertInquirySchema
  ): Promise<{
    inquiryId: string;
    opportunityId: string;
    contactId: string | null;
    ownerId: string | null;
    previousAssignee: string | null;
    callerName: string | null;
  }> {
    const parsed = convertInquirySchema.parse(input);

    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');
    this.assertValidTransition(current.status, 'converted');
    await this.assertAssignable(agencyId, parsed.assigned_to, current.assigned_to);

    // A new contact takes its name from the form, then from the caller, and its methods from the caller
    const newContact = parsed.create_contact && {
      type: parsed.create_contact.type,
      first_name: parsed.create_contact.first_name ?? current.caller_name?.split(' ')[0] ?? null,
      last_name: parsed.create_contact.last_name ?? (current.caller_name?.split(' ').slice(1).join(' ') || null),
      company_name: parsed.create_contact.company_name ?? null,
      display_name: generateDisplayName(parsed.create_contact.type, {
        first_name: parsed.create_contact.first_name ?? current.caller_name?.split(' ')[0],
        last_name: parsed.create_contact.last_name ?? current.caller_name?.split(' ').slice(1).join(' '),
        company_name: parsed.create_contact.company_name,
      }),
    };

    const ownerId = parsed.assigned_to ?? current.assigned_to ?? null;

    const { data, error } = await this.db.rpc('convert_inquiry', {
      p_agency_id: agencyId,
      p_inquiry_id: id,
      p_title: parsed.opportunity_title,
      p_type: parsed.opportunity_type,
      p_stage_id: parsed.stage_id,
      p_assigned_to: ownerId,
      p_contact_id: parsed.contact_id ?? null,
      p_new_contact: newContact ?? null,
      p_contact_methods: newContact ? callerContactMethods(current) : [],
    });
    if (error) throw rpcFailure(error);

    const { opportunity_id: opportunityId, contact_id: contactId } = data as {
      opportunity_id: string;
      contact_id: string | null;
    };
    return {
      inquiryId: id,
      opportunityId,
      contactId,
      ownerId,
      previousAssignee: current.assigned_to,
      callerName: current.caller_name,
    };
  }

  /** The contact's open deals an inquiry could join (AD-061). */
  async listJoinable(agencyId: string, contactId: string): Promise<JoinableOpportunity[]> {
    return this.repo.findJoinableOpportunities(agencyId, contactId);
  }

  /**
   * Closes an inquiry into an existing open deal of the contact instead of creating a new one
   * (FR-INQ-15). A nurture deal is reactivated; an optional call back is scheduled for the
   * deal's owner. All of it happens in the `join_inquiry` RPC, or none of it does (AD-061).
   */
  async join(
    id: string,
    agencyId: string,
    input: JoinInquirySchema
  ): Promise<{
    inquiryId: string;
    opportunityId: string;
    ownerId: string | null;
    previousAssignee: string | null;
    callerName: string | null;
    reactivated: boolean;
  }> {
    const parsed = joinInquirySchema.parse(input);

    const current = await this.repo.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found');
    this.assertValidTransition(current.status, 'converted');

    const { data, error } = await this.db.rpc('join_inquiry', {
      p_agency_id: agencyId,
      p_inquiry_id: id,
      p_contact_id: parsed.contact_id,
      p_opportunity_id: parsed.opportunity_id,
      p_task: parsed.task,
    });
    if (error) throw rpcFailure(error);

    const result = data as { opportunity_id: string; owner_id: string | null; reactivated: boolean };
    return {
      inquiryId: id,
      opportunityId: result.opportunity_id,
      ownerId: result.owner_id,
      previousAssignee: current.assigned_to,
      callerName: current.caller_name,
      reactivated: result.reactivated,
    };
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async applyUpdate(current: Inquiry, agencyId: string, input: UpdateInquiryInput): Promise<InquiryChange> {
    const parsed = updateInquirySchema.parse(input);

    // Converted and dismissed inquiries are closed: nothing on them changes from here (I3).
    if (INQUIRY_STATUS_TRANSITIONS[current.status].length === 0) {
      throw new DomainError('errors.inquiries.final_state');
    }

    // Enforce status transition rules if status is being changed
    if (parsed.status) this.assertValidTransition(current.status, parsed.status);

    await this.assertAssignable(agencyId, parsed.assigned_to, current.assigned_to);

    const inquiry = await this.repo.update(current.id, agencyId, parsed as UpdateInquiryInput);
    return { inquiry, previousAssignee: current.assigned_to };
  }

  private assertValidTransition(from: string, to: string): void {
    const allowed = INQUIRY_STATUS_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      throw new DomainError(
        'errors.inquiries.invalid_transition',
        `Invalid status transition: '${from}' → '${to}'. ` +
        `Allowed: [${allowed.join(', ') || 'none'}]`
      );
    }
  }

  /**
   * A new assignee must be an active member of the agency (AD-049). Leaving a deactivated
   * assignee in place is allowed, so editing other fields doesn't force a reassign.
   */
  private async assertAssignable(
    agencyId: string,
    assignedTo: string | null | undefined,
    currentAssignee: string | null = null
  ): Promise<void> {
    if (!assignedTo || assignedTo === currentAssignee) return;
    if (!(await new MemberRepository(this.db).isActiveMember(agencyId, assignedTo))) {
      throw new DomainError('errors.inquiries.assignee_not_member');
    }
  }
}
