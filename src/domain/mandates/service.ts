import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { MandateRepository } from './repository';
import type { MandateWithListing } from './types';
import { endMandateSchema, saveMandateSchema, type EndMandateInput, type SaveMandateInput } from './validation';

/** A key the mandate RPCs raise (`errors.mandate.open_exists`, `errors.not_found`). */
const I18N_KEY = /^[a-z]+(\.[a-z_]+)+$/i;

/** A failed mandate RPC as a DomainError: the i18n key it raised, else `errors.saveFailed`. */
export function mandateWriteFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && I18N_KEY.test(error.message)) return new DomainError(error.message);
  return new DomainError('errors.saveFailed', `Failed to save mandate: ${error.message}`);
}

/**
 * Mandates (AD-075). Adding, editing and renewing go through `save_mandate`, ending through
 * `end_mandate`: the RPCs and their triggers hold every rule (D1–D5) and keep the reminder task.
 * The service validates, checks the listing or mandate is the agency's, and reads the result back.
 */
export class MandateService {
  private readonly repo: MandateRepository;

  constructor(private readonly db: SupabaseClient) {
    this.repo = new MandateRepository(db);
  }

  listForProperty(propertyId: string, agencyId: string): Promise<MandateWithListing[]> {
    return this.repo.listForProperty(propertyId, agencyId);
  }

  /**
   * A new mandate, an edit of the open one, or a renewal (FR-MAN-01, FR-MAN-02). `reminderTitle`
   * builds the expiry reminder's title in the caller's language from the property's code
   * ("Подновяване на договор #1042"); the database uses it only when it creates a reminder (FR-MAN-03).
   */
  async save(agencyId: string, input: SaveMandateInput, reminderTitle: (code: number) => string): Promise<MandateWithListing> {
    const parsed = saveMandateSchema.parse(input);
    const code = await this.listingPropertyCode(parsed.listing_id, agencyId);
    if (parsed.mandate_id) await this.require(parsed.mandate_id, agencyId);
    const { data, error } = await this.db.rpc('save_mandate', {
      p_listing_id: parsed.listing_id,
      p_mandate_id: parsed.mandate_id,
      p_renew: parsed.renew,
      p_kind: parsed.kind,
      p_starts_on: parsed.starts_on,
      p_expires_on: parsed.expires_on,
      p_signed_with: parsed.signed_with,
      p_notes: parsed.notes,
      p_reminder_title: reminderTitle(code),
    });
    if (error) throw mandateWriteFailure(error);
    return this.require(data as string, agencyId);
  }

  /** Ends the open mandate today; its pending reminder is cancelled. */
  async end(agencyId: string, input: EndMandateInput): Promise<MandateWithListing> {
    const parsed = endMandateSchema.parse(input);
    await this.require(parsed.mandate_id, agencyId);
    const { error } = await this.db.rpc('end_mandate', { p_mandate_id: parsed.mandate_id });
    if (error) throw mandateWriteFailure(error);
    return this.require(parsed.mandate_id, agencyId);
  }

  /** The agency's listing's property code, for the reminder title; not found outside the agency. */
  private async listingPropertyCode(listingId: string, agencyId: string): Promise<number> {
    const { data, error } = await this.db
      .from('listings')
      .select('property:properties!fk_listings_property(code)')
      .eq('agency_id', agencyId)
      .eq('id', listingId)
      .maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch listing: ${error.message}`);
    const property = (data as { property: { code: number } | null } | null)?.property;
    if (!property) throw new DomainError('errors.not_found');
    return property.code;
  }

  private async require(id: string, agencyId: string): Promise<MandateWithListing> {
    const mandate = await this.repo.findById(id, agencyId);
    if (!mandate) throw new DomainError('errors.not_found');
    return mandate;
  }
}
