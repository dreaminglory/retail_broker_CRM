import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { PropertyService } from '@/domain/properties/service';
import { SettlementService } from '@/domain/settlements/service';
import { NotificationService } from './service';

// The owner gives broker2 properties: other suites assign as the manager, so these rows don't
// group with theirs (rule 14 groups by actor and kind).
describeServices('NotificationService against the local stack (FR-NTF-04, FR-NTF-05)', () => {
  const cleanup = createRowCleanup();
  let owner: TestSession;
  let broker: TestSession;
  let settlementId: string;

  beforeAll(async () => {
    owner = await signInAs('owner@alpha.bg');
    broker = await signInAs('broker2@alpha.bg');
    [{ id: settlementId }] = await new SettlementService(owner.db).search('София', 'bg');
  });

  afterAll(() => cleanup.run());

  async function giveProperty() {
    const property = await new PropertyService(owner.db).create(owner.agencyId, owner.userId, {
      type: 'garage',
      settlement_id: settlementId,
      assigned_to: broker.userId,
    });
    cleanup.track('properties', property.id);
    return property;
  }

  it('counts an assignment, lists it with the record and clears it when read (AC-9)', async () => {
    const service = new NotificationService(broker.db);
    const before = await service.unreadCount(broker.userId, broker.agencyId);
    const property = await giveProperty();

    expect(await service.unreadCount(broker.userId, broker.agencyId)).toBe(before + 1);
    const items = await service.listForUser(broker.userId, broker.agencyId);
    const item = items.find((candidate) => candidate.href === `/properties/${property.id}`);
    expect(item).toMatchObject({ kind: 'property_assigned', title: `#${property.code}`, unread: true, count: 1 });

    await service.markRead(broker.userId, broker.agencyId, item!.ids);
    expect(await service.unreadCount(broker.userId, broker.agencyId)).toBe(before);
  });

  it('groups rows of one actor and kind within a minute; reading the line marks them all (AC-9)', async () => {
    const service = new NotificationService(broker.db);
    const before = await service.unreadCount(broker.userId, broker.agencyId);
    await giveProperty();
    await giveProperty();
    await giveProperty();

    const [line] = await service.listForUser(broker.userId, broker.agencyId);
    expect(line).toMatchObject({ kind: 'property_assigned', title: null, href: `/properties?broker=${broker.userId}` });
    expect(line.count).toBeGreaterThanOrEqual(3);

    await service.markRead(broker.userId, broker.agencyId, line.ids);
    expect(await service.unreadCount(broker.userId, broker.agencyId)).toBe(before);
  });

  it('skips a row whose record was deleted and stops counting it', async () => {
    const service = new NotificationService(broker.db);
    await service.markAllRead(broker.userId, broker.agencyId);
    const property = await giveProperty();
    await new PropertyService(owner.db).delete(property.id, owner.agencyId);

    const items = await service.listForUser(broker.userId, broker.agencyId);
    expect(items.some((item) => item.href === `/properties/${property.id}`)).toBe(false);
    expect(await service.unreadCount(broker.userId, broker.agencyId)).toBe(0);
  });

  it("shows nothing of another user's or another agency's", async () => {
    const outsider = await signInAs('broker@beta.bg');
    const items = await new NotificationService(outsider.db).listForUser(outsider.userId, outsider.agencyId);
    expect(items.every((item) => !item.href.includes(broker.userId))).toBe(true);
    const manager = await signInAs('manager@alpha.bg');
    // The manager's own client can't read broker2's rows even when asking for them.
    expect(await new NotificationService(manager.db).unreadCount(broker.userId, broker.agencyId)).toBe(0);
  });
});
