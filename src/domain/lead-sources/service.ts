/**
 * Lead Source service.
 * Business logic on top of the repository.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { LeadSourceRepository } from './repository';
import type { LeadSource, CreateLeadSourceInput, UpdateLeadSourceInput } from './types';
import { DomainError } from '@/lib/errors';
import {
  createLeadSourceSchema,
  reorderLeadSourcesSchema,
  updateLeadSourceSchema,
  type ReorderLeadSourcesInput,
} from './validation';

export class LeadSourceService {
  private readonly repo: LeadSourceRepository;

  constructor(db: SupabaseClient) {
    this.repo = new LeadSourceRepository(db);
  }

  /** Returns all lead sources for the agency (active + inactive), ordered. */
  async listAll(agencyId: string): Promise<LeadSource[]> {
    return this.repo.findAll(agencyId);
  }

  /** Returns only active lead sources — for use in dropdowns. */
  async listActive(agencyId: string): Promise<LeadSource[]> {
    return this.repo.findActive(agencyId);
  }

  /** Returns a single lead source, or null if not found. */
  async getById(id: string, agencyId: string): Promise<LeadSource | null> {
    return this.repo.findById(id, agencyId);
  }

  /** Creates a new lead source after validation. */
  async create(agencyId: string, input: CreateLeadSourceInput): Promise<LeadSource> {
    const parsed = createLeadSourceSchema.parse(input);
    return this.repo.create(agencyId, parsed as CreateLeadSourceInput);
  }

  /** Updates an existing lead source after validation. */
  async update(
    id: string,
    agencyId: string,
    input: UpdateLeadSourceInput
  ): Promise<LeadSource> {
    const parsed = updateLeadSourceSchema.parse(input);
    return this.repo.update(id, agencyId, parsed as UpdateLeadSourceInput);
  }

  /**
   * Saves a new order (FR-SRC-03). Every id must be one of the agency's sources:
   * an unknown or foreign id refuses the whole reorder before any write.
   */
  async reorder(agencyId: string, input: ReorderLeadSourcesInput): Promise<void> {
    const { sources } = reorderLeadSourcesSchema.parse(input);
    const own = new Set((await this.repo.findAll(agencyId)).map((s) => s.id));
    if (sources.some((s) => !own.has(s.id))) throw new DomainError('errors.not_found');
    await this.repo.reorder(agencyId, sources);
  }

  /**
   * Deactivates a lead source instead of deleting it.
   * Preferred over delete because existing inquiries/opportunities reference it.
   */
  async deactivate(id: string, agencyId: string): Promise<LeadSource> {
    return this.repo.update(id, agencyId, { is_active: false });
  }

  /**
   * Hard-deletes a lead source.
   * Only safe if the source is not referenced by any inquiry or opportunity.
   * Prefer deactivate() in most cases.
   */
  async delete(id: string, agencyId: string): Promise<void> {
    return this.repo.delete(id, agencyId);
  }
}
