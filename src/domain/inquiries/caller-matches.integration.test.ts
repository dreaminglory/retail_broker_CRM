import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ContactService } from '@/domain/contacts/service';
import { ListingService } from '@/domain/listings/service';
import { MatchingService } from '@/domain/matching/service';
import { OpportunityService } from '@/domain/opportunities/service';
import { PropertyService } from '@/domain/properties/service';
import { RequirementService } from '@/domain/requirements/service';
import { SettlementService } from '@/domain/settlements/service';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { InquiryService } from './service';

/** Seeded (supabase/seed.sql, work-views): the known buyers' deals. */
const ALPHA_OPP_1 = '11111111-6666-6666-6666-666666666661';
const BETA_OPP_2 = '22222222-6666-6666-6666-666666666662';

/** A BG mobile no other suite or run has stored. */
function uniqueMobile(): string {
  return `+359887${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}`;
}

describeServices('InquiryService.findCallerMatches against the local stack (FR-INQ-20)', () => {
  const cleanup = createRowCleanup();
  let alpha: TestSession;
  let beta: TestSession;
  let stageId: string;
  let sofiaId: string;

  beforeAll(async () => {
    [alpha, beta] = await Promise.all([signInAs('broker@alpha.bg'), signInAs('broker@beta.bg')]);
    const { data: stage } = await alpha.db.from('stages').select('id').eq('agency_id', alpha.agencyId).eq('name', 'New').single();
    stageId = stage!.id;
    [{ id: sofiaId }] = await new SettlementService(alpha.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  async function seededInquiry(session: TestSession) {
    const { data } = await session.db
      .from('inquiries')
      .select('*')
      .eq('agency_id', session.agencyId)
      .eq('caller_name', 'WV Known buyer')
      .single();
    return data!;
  }

  async function createContact(phone: string) {
    const contact = await new ContactService(alpha.db).create(alpha.agencyId, alpha.userId, {
      type: 'person',
      first_name: 'WV Caller',
      contact_methods: [{ type: 'phone', value: phone, label: null, is_primary: true }],
    });
    cleanup.track('contacts', contact.id);
    return contact.id;
  }

  /**
   * A buyer deal for the contact whose requirement fits the seeded Sofia inventory, or, with
   * `budget`, only the properties listed at that price (budget_must).
   */
  async function createBuyerDeal(contactId: string, withRequirement = true, budget?: number) {
    const deal = await new OpportunityService(alpha.db).create(alpha.agencyId, alpha.userId, {
      title: 'WV caller deal',
      type: 'buyer',
      stage_id: stageId,
      assigned_to: alpha.userId,
      primary_contact_id: contactId,
    });
    cleanup.track('opportunities', deal.id);
    if (withRequirement) {
      await new RequirementService(alpha.db).save(alpha.agencyId, deal.id, {
        budget_min: budget ? budget - 5_000 : null,
        budget_max: budget ? budget + 5_000 : 190_000,
        property_types: [],
        rooms_min: null,
        rooms_max: null,
        not_top_floor: false,
        construction: [],
        financing: 'unknown',
        wishes: null,
        budget_must: budget !== undefined,
        location_must: false,
        type_must: false,
        locations: [{ settlement_id: sofiaId, area_id: null }],
      });
    }
    return deal.id;
  }

  async function createInquiry(phone: string) {
    const inquiry = await new InquiryService(alpha.db).create(alpha.agencyId, alpha.userId, {
      caller_name: 'WV test caller',
      caller_phone: phone,
    });
    cleanup.track('inquiries', inquiry.id);
    return inquiry;
  }

  it('shows the seeded known buyer the top matches of their deal, Alpha properties only (AC-1)', async () => {
    const groups = await new InquiryService(alpha.db).findCallerMatches(await seededInquiry(alpha), alpha.agencyId, 'bg');

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ opportunityId: ALPHA_OPP_1, type: 'buyer', budgetMin: 150_000, budgetMax: 200_000 });
    expect(groups[0].matches.length).toBeGreaterThan(0);
    expect(groups[0].matches.length).toBeLessThanOrEqual(3);

    const ids = groups[0].matches.map((match) => match.property_id);
    const { data: own } = await alpha.db.from('properties').select('id').eq('agency_id', alpha.agencyId).in('id', ids);
    expect(own).toHaveLength(ids.length);
  });

  it('shows Beta its own known buyer and deal', async () => {
    const groups = await new InquiryService(beta.db).findCallerMatches(await seededInquiry(beta), beta.agencyId, 'bg');
    expect(groups.map((group) => group.opportunityId)).toEqual([BETA_OPP_2]);
  });

  describe('a caller of its own', () => {
    let phone: string;
    let dealId: string;

    // A price no other suite lists at: the deal matches its own four properties only, so suites that
    // add and remove Alpha's Sofia properties during a full run cannot change its matches.
    const PRICE = 653_000;

    beforeAll(async () => {
      phone = uniqueMobile();
      dealId = await createBuyerDeal(await createContact(phone), true, PRICE);
      for (let i = 0; i < 4; i++) {
        const property = await new PropertyService(alpha.db).create(alpha.agencyId, alpha.userId, {
          type: 'apartment',
          rooms: 2,
          settlement_id: sofiaId,
          address: `ул. Обаждане ${i + 1}`,
        });
        cleanup.track('properties', property.id);
        await new ListingService(alpha.db).create(alpha.agencyId, alpha.userId, { property_id: property.id, offer_type: 'sale', price: PRICE });
      }
    }, 30_000);

    it('lists the same top properties, in the same order, as the deal (AC-1)', async () => {
      const inquiry = await createInquiry(phone);
      const deal = await new MatchingService(alpha.db).forOpportunity(dealId, alpha.agencyId, 'bg');
      const groups = await new InquiryService(alpha.db).findCallerMatches(inquiry, alpha.agencyId, 'bg');

      expect(deal.total).toBe(4);
      expect(groups).toHaveLength(1);
      expect(groups[0].opportunityId).toBe(dealId);
      expect(groups[0].total).toBe(deal.total);
      expect(groups[0].matches.map((m) => m.property_id)).toEqual(deal.rows.slice(0, 3).map((m) => m.property_id));
    });

    it('shows nothing once a second contact has the same phone (rule 2)', async () => {
      const shared = uniqueMobile();
      await createBuyerDeal(await createContact(shared));
      const inquiry = await createInquiry(shared);
      expect(await new InquiryService(alpha.db).findCallerMatches(inquiry, alpha.agencyId, 'bg')).toHaveLength(1);

      await createContact(shared);
      expect(await new InquiryService(alpha.db).findCallerMatches(inquiry, alpha.agencyId, 'bg')).toEqual([]);
    });

    it('shows nothing for a dismissed inquiry (rule 3)', async () => {
      const inquiry = await createInquiry(phone);
      const dismissed = await new InquiryService(alpha.db).dismiss(inquiry.id, alpha.agencyId, {});
      expect(await new InquiryService(alpha.db).findCallerMatches(dismissed, alpha.agencyId, 'bg')).toEqual([]);
    });
  });

  it('shows nothing for an unknown caller or a contact with no requirement deal (rule 2)', async () => {
    const service = new InquiryService(alpha.db);
    expect(await service.findCallerMatches(await createInquiry(uniqueMobile()), alpha.agencyId, 'bg')).toEqual([]);

    const noRequirement = uniqueMobile();
    await createBuyerDeal(await createContact(noRequirement), false);
    expect(await service.findCallerMatches(await createInquiry(noRequirement), alpha.agencyId, 'bg')).toEqual([]);
  });

  it('never reads another agency: the Alpha inquiry looked up as Beta finds nothing', async () => {
    const groups = await new InquiryService(beta.db).findCallerMatches(await seededInquiry(alpha), beta.agencyId, 'bg');
    expect(groups).toEqual([]);
  });
});
