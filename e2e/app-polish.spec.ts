import type { Page } from '@playwright/test';
import { test, expect, formatMessage, pickDateTime, type Messages } from './fixtures';

// app-polish AC-13: the module's screens end to end, in each project's locale and viewport.

const ALPHA_OPP_1 = '/opportunities/11111111-6666-6666-6666-666666666661'; // seeded "Alpha Opp 1", owned by broker@
const BETA_OPP_1 = '/opportunities/22222222-6666-6666-6666-666666666661'; // seeded, in the Beta agency
const isMobile =(page: Page) => (page.viewportSize()?.width ?? 1280) < 768;

/** On a phone the sidebar lives in the menu sheet. */
async function openSidebar(page: Page, m: Messages) {
  if (isMobile(page)) await page.getByRole('button', { name: m.nav.toggleMenu }).click();
}

test('contacts and properties lists: role tab, hot pill, reserved tab, price chip and the grid', async ({ page, m, signInAs }) => {
  await signInAs('broker@alpha.bg');

  // Купувачи: the seeded hot buyer shows its Горещ pill.
  await page.goto('/contacts');
  await page.getByRole('navigation', { name: m.ContactsPage.tabs.label }).getByRole('link', { name: new RegExp(`^${m.ContactsPage.tabs.buyer}`) }).click();
  await page.waitForURL(/role=buyer/);
  await expect(page.getByText('AP Hot buyer').first()).toBeVisible();
  await expect(page.getByRole('main').getByText(m.ContactListTable.temperature.hot, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // Активни has the seeded price drop; С капаро lists the reserved properties.
  await page.goto('/properties');
  await expect(page.getByText(m.PropertiesPage.priceChip.dropped).first()).toBeAttached();
  const tabs = page.getByRole('navigation', { name: m.PropertiesPage.tabs.label });
  const reservedTab = tabs.getByRole('link', { name: new RegExp(`^${m.PropertiesPage.tabs.reserved}`) });
  await reservedTab.click();
  await page.waitForURL(/status=reserved/);
  // The tab's own count is the number of reserved properties (one page at this volume).
  const reservedCount = Number((await reservedTab.innerText()).match(/\d+/)?.[0]);
  expect(reservedCount).toBeGreaterThan(0);

  // The grid shows the same properties of the tab, as cards.
  await page.getByRole('button', { name: m.PropertiesPage.view.grid }).click();
  await page.waitForURL(/view=grid/);
  await expect(page).toHaveURL(/status=reserved/);
  await expect(page.getByRole('main').locator('li a[href^="/properties/"]:not([href*="?"])')).toHaveCount(reservedCount);
});

test('+ Ново creates a contact, and an opened deal shows in Последно отворени', async ({ page, m, signInAs }, testInfo) => {
  const first = `E2E ${testInfo.project.name} ${Date.now()}`;
  await signInAs('broker@alpha.bg');

  await page.goto('/today');
  await page.getByRole('button', { name: m.NewMenu.open }).click();
  await page.getByRole('menuitem', { name: m.NewMenu.items.contact }).click();
  await page.waitForURL(/\/contacts\?new=1/);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.ContactForm.fields.firstName.label).fill(first);
  await dialog.getByRole('button', { name: m.ContactForm.createContact }).click();
  await page.waitForURL(/\/contacts\/[0-9a-f-]{36}/);
  await expect(page.getByText(first).first()).toBeVisible();

  await page.goto(ALPHA_OPP_1);
  await expect(page.getByRole('heading', { name: 'Alpha Opp 1' }).first()).toBeVisible();
  // Recorded after paint; the sidebar takes the fresh list from the action.
  await page.waitForTimeout(1500);
  await page.reload();
  await openSidebar(page, m);
  const recent = page.getByRole('region', { name: m.RecentItems.title });
  await expect(recent.getByRole('link', { name: /Alpha Opp 1/ }).first()).toBeVisible();
});

/**
 * Who assigns to whom, per project. The bell groups one actor's assignments of one kind within a
 * minute (rule 14), so projects running in parallel each need their own recipient or their tasks
 * become one grouped line. broker2@alpha is left out: its open work is counted elsewhere.
 */
const BELL_PAIRS: Record<string, { actor: string; deal: string; recipient: string; recipientName: string }> = {
  'bg-desktop': { actor: 'manager@alpha.bg', deal: ALPHA_OPP_1, recipient: 'broker@alpha.bg', recipientName: 'Charlie AlphaBroker' },
  'bg-mobile': { actor: 'manager@alpha.bg', deal: ALPHA_OPP_1, recipient: 'owner@alpha.bg', recipientName: 'Alice AlphaOwner' },
  'en-desktop': { actor: 'manager@beta.bg', deal: BETA_OPP_1, recipient: 'broker@beta.bg', recipientName: 'Fiona BetaBroker' },
  'en-mobile': { actor: 'manager@beta.bg', deal: BETA_OPP_1, recipient: 'broker2@beta.bg', recipientName: 'Hristo BetaBroker2' },
};

test('a manager assigns a task, and the assignee sees it in the bell and opens it', async ({ page, m, signInAs }, testInfo) => {
  const title = `E2E bell ${testInfo.project.name} ${Date.now()}`;
  const pair = BELL_PAIRS[testInfo.project.name];

  await signInAs(pair.actor);
  await page.goto(pair.deal);
  await page.getByRole('button', { name: m.OpportunityTaskList.addBtn }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(m.OpportunityTaskList.taskTitleLabel).fill(title);
  await pickDateTime(page, m, dialog.getByLabel(m.OpportunityTaskList.dueAtLabel), 2, 10);
  await dialog.getByLabel(m.OpportunityTaskList.assignedToLabel).click();
  await page.getByRole('option', { name: pair.recipientName, exact: true }).click();
  await dialog.getByRole('button', { name: m.OpportunityTaskList.submitAdd }).click();
  await expect(dialog).toBeHidden();

  await page.context().clearCookies();
  await signInAs(pair.recipient);
  await page.goto('/today');
  const bell = page.getByRole('button', { name: new RegExp(`^${m.Notifications.open}`) });
  // The seed may leave the assignee other unread rows, so the count is at least this one.
  await expect(bell).not.toHaveAccessibleName(m.Notifications.open);
  await bell.click();
  const row = page.getByRole('link', { name: new RegExp(title) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(m.Notifications.unread);
  await row.click();
  await page.waitForURL((url) => url.pathname === pair.deal);
  // Read: opening the bell again shows the row without the unread marker.
  await page.getByRole('button', { name: new RegExp(`^${m.Notifications.open}`) }).click();
  await expect(page.getByRole('link', { name: new RegExp(title) })).not.toContainText(m.Notifications.unread);
});

test('the owner renames the agency', async ({ page, m, signInAs }, testInfo) => {
  await signInAs('owner@alpha.bg');
  await page.goto('/settings/agency');
  const name = page.getByLabel(m.SettingsAgency.name);
  const original = await name.inputValue();
  const renamed = `Alpha E2E ${testInfo.project.name}`;

  try {
    await name.fill(renamed);
    await page.getByRole('button', { name: m.SettingsAgency.save }).click();
    await expect(page.getByText(m.SettingsAgency.saved)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(m.SettingsAgency.name)).toHaveValue(renamed);
    await openSidebar(page, m);
    await expect(page.getByText(renamed).filter({ visible: true }).first()).toBeVisible();
  } finally {
    await page.goto('/settings/agency');
    await page.getByLabel(m.SettingsAgency.name).fill(original);
    await page.getByRole('button', { name: m.SettingsAgency.save }).click();
    await expect(page.getByText(m.SettingsAgency.saved)).toBeVisible();
  }
});

test('dark mode survives a reload', async ({ page, m, signInAs, appLocale }) => {
  await signInAs('broker@alpha.bg');
  await page.goto('/today');
  await openSidebar(page, m);
  const label = formatMessage(appLocale, m.theme.switch, { current: m.theme.light, next: m.theme.dark });
  await page.getByRole('button', { name: label }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  // The cookie is written by the action; wait for it before reloading.
  await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === 'theme')?.value).toBe('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
});

// The server re-render after the theme action must not drop the `dark` the browser set for system.
test('system on a dark OS stays dark after switching from dark', async ({ page, m, signInAs, appLocale }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await signInAs('broker@alpha.bg');
  await page.context().addCookies([{ name: 'theme', value: 'dark', url: page.url() }]);
  await page.goto('/today');
  await openSidebar(page, m);
  const label = formatMessage(appLocale, m.theme.switch, { current: m.theme.dark, next: m.theme.system });
  await page.getByRole('button', { name: label }).click();
  // Enabled again once the action and its re-render have landed.
  const after = formatMessage(appLocale, m.theme.switch, { current: m.theme.system, next: m.theme.light });
  await expect(page.getByRole('button', { name: after })).toBeEnabled();
  await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === 'theme')?.value).toBe('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  // The OS turning light is followed without a reload.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
});
