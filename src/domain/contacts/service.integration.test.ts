import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  adminClient,
  createRowCleanup,
  createScratchAgency,
  describeServices,
  signInAs,
  type ScratchMember,
  type TestSession,
} from '@/test/supabase-test-client';
import { ContactService } from './service';

describeServices('ContactService lists against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let contacts: ContactService;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    contacts = new ContactService(broker.db);
  });

  afterAll(() => cleanup.run());

  async function createContact(firstName: string) {
    const contact = await contacts.create(broker.agencyId, broker.userId, { type: 'person', first_name: firstName });
    cleanup.track('contacts', contact.id);
    return contact;
  }

  it('pages through the rows with the total that match (AC-6)', async () => {
    const name = `Paged${crypto.randomUUID().slice(0, 8)}`;
    await createContact(name);
    await createContact(name);
    await createContact(name);

    const first = await contacts.listPage(broker.agencyId, { search: name, limit: 2, offset: 0 });
    const second = await contacts.listPage(broker.agencyId, { search: name, limit: 2, offset: 2 });

    expect(first.total).toBe(3);
    expect(first.rows).toHaveLength(2);
    expect(second.rows).toHaveLength(1);
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(3);
  });

  it('finds a contact for the picker, leaving out archived ones (AC-5)', async () => {
    const name = `Picked${crypto.randomUUID().slice(0, 8)}`;
    const active = await createContact(name);
    const archived = await createContact(name);
    await contacts.archive(archived.id, broker.agencyId);

    const options = await contacts.searchForPicker(broker.agencyId, name);

    expect(options.map((option) => option.id)).toEqual([active.id]);
  });

  it('treats % in a picker search as text', async () => {
    const name = `Percent${crypto.randomUUID().slice(0, 8)}`;
    await createContact(name);

    expect(await contacts.searchForPicker(broker.agencyId, 'Percent%')).toEqual([]);
  });

  it('keeps another agency out of the picker and of lookups by id', async () => {
    const name = `Foreign${crypto.randomUUID().slice(0, 8)}`;
    const contact = await createContact(name);
    const outsider = await signInAs('broker@beta.bg');
    const outsiderContacts = new ContactService(outsider.db);

    expect(await outsiderContacts.searchForPicker(outsider.agencyId, name)).toEqual([]);
    expect(await outsiderContacts.getByIds([contact.id], outsider.agencyId)).toEqual([]);
    expect(await contacts.getByIds([contact.id], outsider.agencyId)).toEqual([]);
    expect((await contacts.getByIds([contact.id], broker.agencyId)).map((row) => row.id)).toEqual([contact.id]);
  });
});

describeServices('ContactService history against the local stack (data-history)', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let contacts: ContactService;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    contacts = new ContactService(broker.db);
  });

  afterAll(() => cleanup.run());

  /** A contact created a day ago, so methods added now are past the creation window (A2). */
  async function olderContact(firstName: string, phone: string) {
    const contact = await contacts.create(broker.agencyId, broker.userId, {
      type: 'person',
      first_name: firstName,
      contact_methods: [{ type: 'phone', value: phone, label: null, is_primary: true }],
    });
    cleanup.track('contacts', contact.id);
    const { error } = await adminClient()
      .from('contacts')
      .update({ created_at: new Date(Date.now() - 86_400_000).toISOString() })
      .eq('id', contact.id);
    if (error) throw new Error(error.message);
    return contact;
  }

  async function history(contactId: string) {
    const { data, error } = await broker.db
      .from('audit_log')
      .select('field_name, metadata, performed_by')
      .eq('agency_id', broker.agencyId)
      .eq('entity_type', 'contact')
      .eq('entity_id', contactId)
      .in('field_name', ['details', 'contact_method']);
    if (error) throw new Error(error.message);
    return data;
  }

  it('creating a contact with a method leaves no history entry (AC-2)', async () => {
    const contact = await contacts.create(broker.agencyId, broker.userId, {
      type: 'person',
      first_name: `Fresh${crypto.randomUUID().slice(0, 8)}`,
      contact_methods: [
        { type: 'phone', value: '0888 107 201', label: null, is_primary: true },
        { type: 'email', value: 'fresh@dh.example', label: null, is_primary: false },
      ],
    });
    cleanup.track('contacts', contact.id);

    expect(await history(contact.id)).toEqual([]);
  });

  it('an edit, a new phone made primary and the old phone removed are each on the history (AC-1, AC-2)', async () => {
    const contact = await olderContact(`Hist${crypto.randomUUID().slice(0, 8)}`, '0888 107 202');
    const oldPhone = contact.contact_methods[0];

    await contacts.update(contact.id, broker.agencyId, { last_name: 'Petrov' });
    const added = await contacts.addContactMethod(contact.id, broker.agencyId, { type: 'phone', value: '0888 107 203' });
    await contacts.setPrimaryContactMethod(added.id, contact.id, broker.agencyId);
    await contacts.removeContactMethod(oldPhone.id, broker.agencyId);

    const rows = await history(contact.id);
    expect(rows.every((row) => row.performed_by === broker.userId)).toBe(true);
    expect(rows.filter((row) => row.field_name === 'details').map((row) => row.metadata)).toEqual([
      { changes: [{ field: 'last_name', from: null, to: 'Petrov' }] },
    ]);
    expect(
      rows
        .filter((row) => row.field_name === 'contact_method')
        .map((row) => [row.metadata.event, row.metadata.value])
        .sort()
    ).toEqual([
      ['added', '+359888107203'],
      ['primary', '+359888107203'],
      ['removed', '+359888107202'],
    ]);
  });

  it('a type change is saved, renames the contact and is on the history (rule 1)', async () => {
    const contact = await olderContact(`Type${crypto.randomUUID().slice(0, 8)}`, '0888 107 204');

    const updated = await contacts.update(contact.id, broker.agencyId, { type: 'organization', company_name: 'Type OOD' });

    expect(updated.type).toBe('organization');
    expect(updated.display_name).toBe('Type OOD');
    const details = (await history(contact.id)).filter((row) => row.field_name === 'details');
    expect(details.map((row) => row.metadata)).toEqual([
      {
        changes: [
          { field: 'type', from: 'person', to: 'organization' },
          { field: 'company_name', from: null, to: 'Type OOD' },
        ],
      },
    ]);
  });

  it('a method added as primary is on the history as added and as the new primary (rule 2)', async () => {
    const contact = await olderContact(`Prim${crypto.randomUUID().slice(0, 8)}`, '0888 107 205');

    await contacts.addContactMethod(contact.id, broker.agencyId, { type: 'phone', value: '0888 107 206', is_primary: true });

    const events = (await history(contact.id)).map((row) => [row.metadata.event, row.metadata.value]).sort();
    expect(events).toEqual([
      ['added', '+359888107206'],
      ['primary', '+359888107206'],
    ]);
  });

  it('making the current primary primary again writes nothing and keeps it primary (rule 5)', async () => {
    const contact = await olderContact(`Same${crypto.randomUUID().slice(0, 8)}`, '0888 107 207');

    await contacts.setPrimaryContactMethod(contact.contact_methods[0].id, contact.id, broker.agencyId);

    expect(await history(contact.id)).toEqual([]);
    const reloaded = await contacts.getById(contact.id, broker.agencyId);
    expect(reloaded?.contact_methods.map((m) => m.is_primary)).toEqual([true]);
  });

  it('a member cannot move a contact created_at, so the creation window cannot hide a method (A2)', async () => {
    const contact = await contacts.create(broker.agencyId, broker.userId, {
      type: 'person',
      first_name: `Clock${crypto.randomUUID().slice(0, 8)}`,
      contact_methods: [],
    });
    cleanup.track('contacts', contact.id);

    await broker.db
      .from('contacts')
      .update({ created_at: new Date(Date.now() + 86_400_000).toISOString() })
      .eq('id', contact.id);

    const { data } = await adminClient().from('contacts').select('created_at').eq('id', contact.id).single();
    expect(data?.created_at).toBe(contact.created_at);
  });
});

describeServices('ContactService list tabs against the local stack (app-polish)', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let contacts: ContactService;

  beforeAll(async () => {
    broker = await signInAs('broker@alpha.bg');
    contacts = new ContactService(broker.db);
  });

  afterAll(() => cleanup.run());

  async function contactWithDeal(name: string, deal: { type: string; temperature: string; assigned_to: string | null }) {
    const contact = await contacts.create(broker.agencyId, broker.userId, { type: 'person', first_name: name });
    cleanup.track('contacts', contact.id);
    const { data: stage } = await broker.db
      .from('stages').select('id').eq('agency_id', broker.agencyId).eq('is_terminal', false).limit(1).single();
    const { data: opp, error } = await broker.db
      .from('opportunities')
      .insert({ agency_id: broker.agencyId, title: name, stage_id: stage!.id, primary_contact_id: contact.id, ...deal })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    cleanup.track('opportunities', opp.id);
    return contact;
  }

  it('filters by tab, temperature and broker and gives each row its figures (AC-1, AC-2)', async () => {
    const name = `Tabs${crypto.randomUUID().slice(0, 8)}`;
    const buyer = await contactWithDeal(name, { type: 'buyer', temperature: 'hot', assigned_to: broker.userId });
    const seller = await contactWithDeal(name, { type: 'seller', temperature: 'cold', assigned_to: null });
    // In no role (no open deal, no property): never "без отговорник" (spec A2).
    const loose = await contacts.create(broker.agencyId, broker.userId, { type: 'person', first_name: name });
    cleanup.track('contacts', loose.id);

    const buyers = await contacts.listPage(broker.agencyId, { search: name, role: 'buyer' });
    expect(buyers.total).toBe(1);
    expect(buyers.rows[0]).toMatchObject({
      id: buyer.id,
      roles: ['buyer'],
      temperature: 'hot',
      responsible_id: broker.userId,
      has_active_owner: true,
    });

    const owners = await contacts.listPage(broker.agencyId, { search: name, role: 'owner' });
    expect(owners.rows.map((row) => row.id)).toEqual([seller.id]);

    const cold = await contacts.listPage(broker.agencyId, { search: name, temperature: 'cold' });
    expect(cold.rows.map((row) => row.id)).toEqual([seller.id]);

    const mine = await contacts.listPage(broker.agencyId, { search: name, responsible: broker.userId });
    expect(mine.rows.map((row) => row.id)).toEqual([buyer.id]);

    const nobody = await contacts.listPage(broker.agencyId, { search: name, responsible: 'none' });
    expect(nobody.rows.map((row) => row.id)).toEqual([seller.id]);

    const all = await contacts.listPage(broker.agencyId, { search: name });
    expect(all.rows.map((row) => row.id).sort()).toEqual([buyer.id, seller.id, loose.id].sort());
  });

});

describeServices('ContactService tab counts against the local stack (app-polish)', () => {
  // The counts cover the whole agency, and the other suites add and delete Alpha's contacts in
  // parallel (their cleanups too), so this suite counts in an agency of its own, exactly.
  let scratch: Awaited<ReturnType<typeof createScratchAgency>> | undefined;
  let broker: ScratchMember;
  let contacts: ContactService;
  let stageId: string;

  beforeAll(async () => {
    scratch = await createScratchAgency('contact-counts');
    broker = await scratch.addMember('broker');
    stageId = await scratch.addOpenStage();
    contacts = new ContactService(broker.db);
  });

  afterAll(() => scratch?.remove());

  it('counts the tabs for the agency and moves with a new buyer (AC-1, AC-3)', async () => {
    const none = { all: 0, buyer: 0, owner: 0, tenant: 0, noResponsible: 0 };
    expect(await contacts.listCounts()).toEqual(none);

    const name = `Count${crypto.randomUUID().slice(0, 8)}`;
    const contact = await contacts.create(broker.agencyId, broker.userId, { type: 'person', first_name: name });
    const { error } = await broker.db.from('opportunities').insert({
      agency_id: broker.agencyId,
      title: name,
      stage_id: stageId,
      primary_contact_id: contact.id,
      type: 'buyer',
      temperature: 'warm',
      assigned_to: null,
    });
    if (error) throw new Error(error.message);

    expect(await contacts.listCounts()).toEqual({ ...none, all: 1, buyer: 1, noResponsible: 1 });
  });
});
