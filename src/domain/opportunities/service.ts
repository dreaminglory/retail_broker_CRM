/**
 * Opportunity service.
 * Validates inputs and enforces business rules (e.g. lost_reason required for lost).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError, rpcFailure } from '@/lib/errors';
import { OpportunityRepository } from './repository';
import { MemberRepository } from '@/domain/members/repository';
import { StageRepository } from '@/domain/stages/repository';
import type { Stage } from '@/domain/stages/types';
import {
  BOARD_CLOSED_DAYS,
  BOARD_PAGE_SIZE,
  buildStageColumn,
  nextActionState,
  type BoardCard,
  type BoardData,
  type BoardTerminalColumn,
} from './board';
import type {
  Opportunity,
  OpportunityParticipant,
  OpportunityWithDetails,
  CreateOpportunityInput,
  UpdateOpportunityInput,
  CloseOpportunityInput,
  AddParticipantInput,
  OpportunityListOptions,
} from './types';
import {
  createOpportunitySchema,
  updateOpportunitySchema,
  closeOpportunitySchema,
  addParticipantSchema,
  type BulkChange,
  type BulkUpdateResult,
} from './validation';

import { SmartListRepository } from '../smart-lists/repository';
import { toListFilter } from './list-filter';

/** smart_list_opportunities returns at most 100 rows a call. */
const BOARD_FETCH_PAGE = 100;

export class OpportunityService {
  private readonly repo: OpportunityRepository;
  private readonly lists: SmartListRepository;
  private readonly members: MemberRepository;
  private readonly stages: StageRepository;

  constructor(private readonly db: SupabaseClient) {
    this.repo = new OpportunityRepository(db);
    this.lists = new SmartListRepository(db);
    this.members = new MemberRepository(db);
    this.stages = new StageRepository(db);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /**
   * One page of the opportunity list plus the total that match. Reads through
   * smart_list_opportunities (AD-062), so the list and a list saved from it always agree. The
   * function filters by the caller's agency; the rows are checked against `agencyId` here too.
   */
  async listPage(
    agencyId: string,
    opts: OpportunityListOptions = {}
  ): Promise<{ rows: Opportunity[]; total: number }> {
    const { limit = 50, offset = 0 } = opts;
    const list = { entity: 'opportunity' as const, filter: toListFilter(opts) };
    const page = await this.lists.listRows(list, { limit, offset });
    if (page.rows.some((row) => row.agency_id !== agencyId)) {
      throw new DomainError('errors.loadFailed', 'smart_list_opportunities returned rows of another agency');
    }
    if (page.rows.length === 0 && offset > 0) {
      // Past the last row the function returns no rows, so no total: ask for it, so loadPage can
      // fall back to the last page.
      const first = await this.lists.listRows(list, { limit: 1, offset: 0 });
      return { rows: [], total: first.total };
    }
    return { rows: page.rows, total: page.total };
  }

  async getById(id: string, agencyId: string): Promise<OpportunityWithDetails | null> {
    return this.repo.findById(id, agencyId);
  }

  async getByContactId(contactId: string, agencyId: string): Promise<Opportunity[]> {
    return this.repo.findByContactId(contactId, agencyId);
  }

  // ── Mutations ─────────────────────────────────────────────────────────────

  /** Creates a new opportunity after validation. */
  async create(
    agencyId: string,
    userId: string,
    input: CreateOpportunityInput
  ): Promise<Opportunity> {
    const parsed = createOpportunitySchema.parse(input);
    return this.repo.create(agencyId, userId, parsed as CreateOpportunityInput);
  }

  /** Updates mutable fields on an opportunity. */
  async update(
    id: string,
    agencyId: string,
    input: UpdateOpportunityInput
  ): Promise<Opportunity> {
    const parsed = updateOpportunitySchema.parse(input);
    return this.repo.update(id, agencyId, parsed as UpdateOpportunityInput);
  }

  /**
   * Gives the deal to another active member (Exceptions "Owner deactivated", rule 12). When the
   * previous owner is deactivated, the trigger moves their pending tasks on it too (AD-068).
   */
  async reassign(id: string, agencyId: string, assignedTo: string): Promise<Opportunity> {
    if (!(await this.members.isActiveMember(agencyId, assignedTo))) {
      throw new DomainError('errors.assignee_not_member');
    }
    return this.repo.update(id, agencyId, { assigned_to: assignedTo });
  }

  /**
   * One change on many deals in one transaction (FR-OPP-17): a new owner, a new stage or a task
   * per deal. Closed deals are skipped and counted. The ids are checked against the agency here
   * too; bulk_update_opportunities checks role, agency, owner and stage again (AD-068).
   */
  async bulkUpdate(
    agencyId: string,
    ids: string[],
    change: BulkChange
  ): Promise<BulkUpdateResult> {
    const unique = [...new Set(ids)];
    const found = await this.repo.findIdsInAgency(unique, agencyId);
    if (found.length !== unique.length) throw new DomainError('errors.not_found');

    const { data, error } = await this.db.rpc('bulk_update_opportunities', { p_ids: unique, p_change: change });
    if (error) throw rpcFailure(error);
    return data as BulkUpdateResult;
  }

  /**
   * Closes an opportunity with outcome won/lost/nurture, into the agency's first terminal stage
   * of that type (lowest sort_order; AD-084). lost_reason is required for lost (Zod). The RPC
   * checks the rights: the deal's owner or an owner/manager (O7).
   */
  async close(
    id: string,
    agencyId: string,
    input: CloseOpportunityInput
  ): Promise<Opportunity> {
    const parsed = closeOpportunitySchema.parse(input) as CloseOpportunityInput;
    const candidates = await this.stages.findByTerminalType(agencyId, parsed.outcome);
    const stage = [...candidates].sort((a, b) => a.sort_order - b.sort_order)[0];
    if (!stage) throw new DomainError('errors.board.no_terminal_stage');
    return this.repo.moveStage(id, agencyId, stage.id, parsed);
  }

  /**
   * Moves a deal on the board (AD-084). `close` is needed for a terminal stage and must match
   * its type. The RPC checks rights, state and agency; its keys come back as DomainErrors.
   */
  async moveStage(
    id: string,
    agencyId: string,
    stageId: string,
    close: CloseOpportunityInput | null = null
  ): Promise<Opportunity> {
    return this.repo.moveStage(id, agencyId, stageId, close);
  }

  /**
   * The deal board (FR-OPP-18). Each open stage's column holds the list's active deals for the
   * same filters (read through smart_list_opportunities, so board and list agree, AC-1), in card
   * order with count and sum. Each terminal stage lists the deals closed into it in the last 30
   * days, filtered by owner, type, temperature, source and title only.
   */
  async boardPage(
    agencyId: string,
    opts: OpportunityListOptions,
    timezone: string,
    now: Date = new Date()
  ): Promise<BoardData> {
    const stages = await this.stages.findAll(agencyId);
    const open = stages.filter((stage) => !stage.is_terminal);
    const terminal = stages.filter((stage) => stage.is_terminal);
    const since = new Date(now.getTime() - BOARD_CLOSED_DAYS * 86_400_000).toISOString();

    const [perStage, closed] = await Promise.all([
      Promise.all(open.map((stage) => this.openStageDeals(agencyId, stage, opts))),
      Promise.all(
        terminal.map((stage) => this.repo.terminalStageDeals(agencyId, stage.id, since, opts, BOARD_PAGE_SIZE))
      ),
    ]);

    const listed = perStage.flat();
    const [values, contacts] = await Promise.all([
      this.repo.dealValues(agencyId, listed.map((row) => row.id)),
      this.repo.contactNames(
        agencyId,
        [...listed, ...closed.flatMap((c) => c.rows)]
          .map((row) => row.primary_contact_id)
          .filter((id): id is string => !!id)
      ),
    ]);

    const toCard = (row: Opportunity, value: number | null): BoardCard => ({
      id: row.id,
      title: row.title,
      type: row.type,
      stageId: row.stage_id,
      assignedTo: row.assigned_to,
      contactName: row.primary_contact_id ? (contacts.get(row.primary_contact_id) ?? null) : null,
      value,
      currency: row.currency || 'EUR',
      nextActionAt: row.next_action_at,
      state: nextActionState(row.next_action_at, timezone, now),
      closedAt: row.closed_at,
    });

    return {
      columns: open.map((stage, i) =>
        buildStageColumn(stage.id, perStage[i].map((row) => toCard(row, values.get(row.id) ?? null)))
      ),
      terminals: terminal.map((stage, i): BoardTerminalColumn => ({
        stageId: stage.id,
        terminalType: stage.terminal_type!,
        cards: closed[i].rows.map((row) => toCard(row, row.deal_value === null ? null : Number(row.deal_value))),
        count: closed[i].total,
      })),
    };
  }

  /** Every active deal of an open stage that the list's filters match (pages of 100, the SQL's cap). */
  private async openStageDeals(
    agencyId: string,
    stage: Stage,
    opts: OpportunityListOptions
  ): Promise<Opportunity[]> {
    if (opts.stageId && opts.stageId !== 'all' && opts.stageId !== stage.id) return [];
    const list = { entity: 'opportunity' as const, filter: toListFilter({ ...opts, status: 'active', stageId: stage.id }) };
    const first = await this.lists.listRows(list, { limit: BOARD_FETCH_PAGE, offset: 0 });
    const pages = Math.ceil(first.total / BOARD_FETCH_PAGE);
    const rest = await Promise.all(
      Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
        this.lists.listRows(list, { limit: BOARD_FETCH_PAGE, offset: (i + 1) * BOARD_FETCH_PAGE })
      )
    );
    const rows = [first, ...rest].flatMap((page) => page.rows);
    if (rows.some((row) => row.agency_id !== agencyId)) {
      throw new DomainError('errors.loadFailed', 'smart_list_opportunities returned rows of another agency');
    }
    return rows;
  }

  /**
   * Reactivates a closed opportunity — sets status back to 'active'.
   */
  async reactivate(id: string, agencyId: string): Promise<Opportunity> {
    return this.repo.reactivate(id, agencyId);
  }

  // ── Participants ──────────────────────────────────────────────────────────

  /** Adds a participant (contact or user) to an opportunity. */
  async addParticipant(
    opportunityId: string,
    agencyId: string,
    input: AddParticipantInput
  ): Promise<OpportunityParticipant> {
    const parsed = addParticipantSchema.parse(input);
    return this.repo.addParticipant(opportunityId, agencyId, parsed as AddParticipantInput);
  }

  /** Removes a participant from an opportunity. */
  async removeParticipant(id: string, agencyId: string): Promise<void> {
    return this.repo.removeParticipant(id, agencyId);
  }
}
