import { test, expect, serviceRest, formatMessage, type AppLocale } from './fixtures';

// data-history (AC-13): contact and inquiry history, the member handover and the bulk owner
// change, end to end. Each run sets up its own rows through the service role (the four projects
// share one seed) and puts broker2 back to active, so the specs can run in any order.

const ALPHA = '11111111-1111-1111-1111-111111111111';
const MAILPIT = 'http://localhost:54324/api/v1/messages?limit=1';

type Row = { id: string };

async function userId(email: string): Promise<string> {
  const [profile] = await serviceRest<Row[]>(`profiles?select=id&email=eq.${encodeURIComponent(email)}`);
  return profile.id;
}

async function firstStageId(): Promise<string> {
  const [stage] = await serviceRest<Row[]>(`stages?select=id&agency_id=eq.${ALPHA}&is_terminal=eq.false&order=sort_order&limit=1`);
  return stage.id;
}

async function createDeal(title: string, ownerId: string): Promise<string> {
  const [deal] = await serviceRest<Row[]>('opportunities', {
    method: 'POST',
    body: { agency_id: ALPHA, title, type: 'buyer', stage_id: await firstStageId(), assigned_to: ownerId },
  });
  return deal.id;
}

/** Emails Mailpit has received so far: a handover and a bulk change must not add any (rule 14). */
async function mailCount(): Promise<number> {
  const response = await fetch(MAILPIT);
  if (!response.ok) throw new Error(`Mailpit: ${response.status}`);
  return ((await response.json()) as { total: number }).total;
}

/**
 * No email arrived since `before`. Assignment emails go out after the response (`after()`), so
 * it waits a moment for a late one before counting.
 */
async function expectNoNewMail(before: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect(await mailCount()).toBe(before);
}

function unique(prefix: string, project: string): string {
  return `${prefix} ${project} ${Date.now()}`;
}

test('a contact edit and a removed phone show on the contact timeline (AC-1, AC-2)', async ({ page, m, signInAs }, testInfo) => {
  const lastName = unique('Hist', testInfo.project.name);
  const [contact] = await serviceRest<Row[]>('contacts', {
    method: 'POST',
    body: { agency_id: ALPHA, type: 'person', first_name: 'Ivan', last_name: 'Before', display_name: 'Ivan Before' },
  });
  // Saved with the contact (inside the 60-second window): no method entries of their own.
  await serviceRest('contact_methods', {
    method: 'POST',
    body: [
      { agency_id: ALPHA, contact_id: contact.id, type: 'phone', value: '+359881234567', is_primary: true },
      { agency_id: ALPHA, contact_id: contact.id, type: 'phone', value: '+359887654321', is_primary: false },
    ],
  });

  await signInAs('broker@alpha.bg');
  await page.goto(`/contacts/${contact.id}`);

  await page.getByRole('button', { name: m.ContactDetailClient.editBtn }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.ContactForm.fields.lastName.label).fill(lastName);
  await dialog.getByRole('button', { name: m.ContactForm.saveChanges }).click();
  await expect(dialog).toBeHidden();

  const removed = page.locator('div.rounded-md.border').filter({ hasText: '+359887654321' });
  await removed.getByRole('button', { name: m.ContactMethodList.removeMethod }).click();
  await expect(removed).toHaveCount(0);

  await page.reload();
  await page.getByRole('tab', { name: m.ContactDetailPage.activityHistory }).click();
  await expect(page.getByText(m.Timeline.events.contactDetailsChanged).first()).toBeVisible();
  await expect(page.getByRole('main').getByText(lastName).first()).toBeVisible();
  await expect(page.getByText(m.Timeline.events.contactMethodRemoved).first()).toBeVisible();
  // The removed number stays readable on the timeline, formatted.
  await expect(page.getByText('+359 88 765 4321')).toBeVisible();
});

test('a reassigned inquiry shows it under History on its panel (AC-5)', async ({ page, m, signInAs }, testInfo) => {
  const caller = unique('Caller', testInfo.project.name);
  const [inquiry] = await serviceRest<Row[]>('inquiries', {
    method: 'POST',
    body: { agency_id: ALPHA, caller_name: caller, status: 'new', assigned_to: await userId('broker@alpha.bg') },
  });

  await signInAs('manager@alpha.bg');
  await page.goto(`/inquiries?id=${inquiry.id}`);
  const panel = page.getByTestId('inquiry-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('inquiry-history')).toHaveCount(0);

  await panel.locator(`[id="inquiry-actions-${inquiry.id}"]`).click();
  await page.locator(`[id="inquiry-edit-${inquiry.id}"]`).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').nth(1).click();
  await page.getByRole('option', { name: 'Bob AlphaManager', exact: true }).click(); // seeded manager
  await dialog.getByRole('button', { name: m.InquiryForm.saveChanges }).click();
  await expect(dialog).toBeHidden();

  const history = panel.getByTestId('inquiry-history');
  await expect(history).toBeVisible();
  await history.locator('summary').click();
  const entry = history.getByTestId('inquiry-history-entry').first();
  await expect(entry).toContainText(m.Timeline.events.assignmentChanged);
  await expect(entry).toContainText('Charlie AlphaBroker');
  await expect(entry).toContainText('Bob AlphaManager');
});

test('an owner deactivates broker2 and hands their work to the manager, with no email (AC-9, AC-11)', async ({ page, m, signInAs, appLocale }, testInfo) => {
  const broker2 = await userId('broker2@alpha.bg');
  const manager = await userId('manager@alpha.bg');
  await serviceRest(`agency_memberships?agency_id=eq.${ALPHA}&user_id=eq.${broker2}`, { method: 'PATCH', body: { status: 'active' } });
  const dealTitle = unique('Handover', testInfo.project.name);
  const dealId = await createDeal(dealTitle, broker2);
  const [task] = await serviceRest<Row[]>('tasks', {
    method: 'POST',
    body: { agency_id: ALPHA, opportunity_id: dealId, title: `${dealTitle} call`, task_type: 'call', due_at: new Date(Date.now() + 3_600_000).toISOString(), assigned_to: broker2, status: 'pending' },
  });
  const mailBefore = await mailCount();

  try {
    await signInAs('owner@alpha.bg');
    await page.goto('/settings/team');
    const row = page.getByRole('row').filter({ hasText: 'broker2@alpha.bg' });
    await row.getByRole('button', { name: m.SettingsTeam.actions.openMenu }).click();
    await page.getByRole('menuitem', { name: m.SettingsTeam.actions.deactivateMember }).click();

    const dialog = page.getByTestId('deactivate-member-dialog');
    await expect(dialog.getByTestId('open-work')).toBeVisible();
    await dialog.getByRole('combobox', { name: m.SettingsTeam.deactivate.giveToLabel }).click();
    await page.getByRole('option', { name: 'Bob AlphaManager', exact: true }).click();
    await dialog.getByRole('button', { name: m.SettingsTeam.deactivate.confirm }).click();
    await expect(dialog).toBeHidden();

    // The deal and its pending task went to the manager; the deal's timeline says why.
    const [deal] = await serviceRest<{ assigned_to: string }[]>(`opportunities?select=assigned_to&id=eq.${dealId}`);
    expect(deal.assigned_to).toBe(manager);
    const [moved] = await serviceRest<{ assigned_to: string }[]>(`tasks?select=assigned_to&id=eq.${task.id}`);
    expect(moved.assigned_to).toBe(manager);

    await page.goto(`/opportunities/${dealId}?tab=history`);
    await expect(page.getByTestId('assignment-reason').first()).toContainText(
      formatMessage(appLocale as AppLocale, m.Timeline.assignmentReason.member_deactivated, {}),
    );

    await expectNoNewMail(mailBefore);
  } finally {
    await serviceRest(`agency_memberships?agency_id=eq.${ALPHA}&user_id=eq.${broker2}`, { method: 'PATCH', body: { status: 'active' } });
  }
});

test('a manager changes the owner of two deals at once, with no email (AC-12)', async ({ page, m, signInAs, appLocale }, testInfo) => {
  const broker = await userId('broker@alpha.bg');
  const manager = await userId('manager@alpha.bg');
  const tag = unique('Bulk', testInfo.project.name);
  const ids = [await createDeal(`${tag} A`, broker), await createDeal(`${tag} B`, broker)];
  const mailBefore = await mailCount();

  await signInAs('manager@alpha.bg');
  await page.goto(`/opportunities?search=${encodeURIComponent(tag)}`);
  await expect(page.getByTestId('select-deal')).toHaveCount(2);

  await page.getByTestId('select-all-deals').check();
  const bar = page.getByTestId('bulk-action-bar');
  await expect(bar).toContainText(formatMessage(appLocale, m.OpportunitiesPage.bulk.selected, { count: 2 }));

  await bar.getByRole('button', { name: m.OpportunitiesPage.bulk.changeOwner }).click();
  const dialog = page.getByTestId('bulk-dialog');
  await expect(dialog).toContainText(formatMessage(appLocale, m.OpportunitiesPage.bulk.confirmOwner, { count: 2 }));
  await dialog.getByRole('combobox', { name: m.OpportunitiesPage.bulk.ownerLabel }).click();
  await page.getByRole('option', { name: 'Bob AlphaManager', exact: true }).click();
  await dialog.getByRole('button', { name: m.OpportunitiesPage.bulk.apply }).click();

  await expect(page.getByText(formatMessage(appLocale, m.OpportunitiesPage.bulk.result, { updated: 2 }))).toBeVisible();
  await expect(bar).toHaveCount(0);

  const deals = await serviceRest<{ assigned_to: string }[]>(`opportunities?select=assigned_to&id=in.(${ids.join(',')})`);
  expect(deals.map((d) => d.assigned_to)).toEqual([manager, manager]);

  // Each deal has its own entry (rule 17).
  await page.goto(`/opportunities/${ids[0]}?tab=history`);
  await expect(page.getByText(m.Timeline.events.assignmentChanged).first()).toBeVisible();

  await expectNoNewMail(mailBefore);
});

test('a broker sees no bulk selection on the deal list (rule 15)', async ({ page, signInAs }) => {
  await signInAs('broker@alpha.bg');
  await page.goto('/opportunities');
  await expect(page.getByRole('main').locator('a[href^="/opportunities/"]').first()).toBeVisible();
  await expect(page.getByTestId('select-deal')).toHaveCount(0);
  await expect(page.getByTestId('select-all-deals')).toHaveCount(0);
});
