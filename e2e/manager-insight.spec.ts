import { test, expect, createBuyerDeal, type Messages } from './fixtures';
import type { Page } from '@playwright/test';

// manager-insight Task 18 (AC-13): the deal board, Табло's period switch, Отчети for a broker and
// the seller report, in each project's locale and viewport. Every board test makes its own deal
// (named after the project and run), so reruns and the parallel projects never share one.

const DRAG_HANDLE_MIN_WIDTH = 768; // the board's handle is `md:block`; below it the card menu moves a deal

/** The board's columns in order: open stages, then the terminal drop targets. */
const columns = (page: Page, m: Messages) => page.getByRole('region', { name: m.Board.boardLabel }).locator('> section');

/** Opens the board filtered to one deal, through the view switch as a user would. */
async function openBoardFor(page: Page, m: Messages, title: string, fromList: boolean) {
  if (fromList) {
    await page.goto('/opportunities');
    await page.getByRole('group', { name: m.Board.view.label }).getByRole('button', { name: m.Board.view.board }).click();
    await expect(page).toHaveURL(/view=board/);
  }
  await page.goto(`/opportunities?view=board&search=${encodeURIComponent(title)}`);
  await expect(page.getByRole('region', { name: m.Board.boardLabel })).toBeVisible();
}

/** Moves the deal's card to the column named `target`: drag on a desktop, the card's menu on a phone. */
async function moveCard(page: Page, m: Messages, title: string, target: string) {
  const card = page.getByRole('link', { name: title, exact: true });
  await expect(card).toBeVisible();
  const column = page.getByRole('region', { name: target, exact: true });
  const viewport = page.viewportSize();
  if (viewport && viewport.width >= DRAG_HANDLE_MIN_WIDTH) {
    const handle = page.getByRole('button', { name: m.Board.dragHandle.replace('{title}', title) });
    const from = (await handle.boundingBox())!;
    const [x0, y0] = [from.x + from.width / 2, from.y + from.height / 2];
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    // Past the drag threshold, then towards the column: the board scrolls sideways by itself when
    // the pointer rests at its edge, as for a user with a far column off screen.
    for (let step = 1; step <= 8; step++) await page.mouse.move(x0 + step * 4, y0 + step * 2);
    const edge = viewport.width - 24;
    let box = (await column.locator('header').boundingBox())!;
    for (let i = 0; i < 60 && !(box.x >= 0 && box.x + box.width <= viewport.width); i++) {
      await page.mouse.move(edge, y0 + 20, { steps: 3 });
      await page.waitForTimeout(100);
      box = (await column.locator('header').boundingBox())!;
    }
    // Leave the edge so the scrolling stops, then aim at where the column settled.
    await page.mouse.move(viewport.width / 2, y0 + 20, { steps: 5 });
    await page.waitForTimeout(300);
    box = (await column.locator('header').boundingBox())!;
    const [x1, y1] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x1, y1, { steps: 8 });
    await page.mouse.up();
  } else {
    await page.getByRole('button', { name: m.Board.moveToLabel.replace('{title}', title) }).click();
    await page.getByRole('menuitem', { name: target, exact: true }).click();
  }
}

test('a broker drags a deal to the next stage on the board and it stays there', async ({ page, m, signInAs }, testInfo) => {
  const title = `E2E board move ${testInfo.project.name}-${Date.now()}`;
  await signInAs('broker@alpha.bg');
  await createBuyerDeal(page, m, title);

  await openBoardFor(page, m, title, true);
  const all = columns(page, m);
  const holding = all.filter({ has: page.getByRole('link', { name: title, exact: true }) });
  await expect(holding).toHaveCount(1);
  const index = (await all.evaluateAll((nodes, el) => nodes.indexOf(el as HTMLElement), await holding.elementHandle())) as number;
  const holder = all.nth(index);
  const next = all.nth(index + 1);
  const nextName = (await next.getAttribute('aria-label'))!;

  await moveCard(page, m, title, nextName);
  await expect(next.getByRole('link', { name: title, exact: true })).toBeVisible();
  await expect(holder.getByRole('link', { name: title, exact: true })).toHaveCount(0);

  await page.reload();
  await expect(columns(page, m).nth(index + 1).getByRole('link', { name: title, exact: true })).toBeVisible();
  await expect(columns(page, m).nth(index).getByRole('link', { name: title, exact: true })).toHaveCount(0);
});

test('dropping a deal on the lost column asks for a reason and closes it', async ({ page, m, signInAs }, testInfo) => {
  const title = `E2E board lost ${testInfo.project.name}-${Date.now()}`;
  await signInAs('broker@alpha.bg');
  await createBuyerDeal(page, m, title);

  await openBoardFor(page, m, title, false);
  const lostName = m.Enums.Stages.Lost;
  await moveCard(page, m, title, lostName);

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(m.CloseOpportunityDialog.lostReasonLabel)).toBeVisible();
  // Nothing moves until it is confirmed, and the reason is required.
  await expect(page.getByRole('region', { name: lostName, exact: true }).getByRole('link', { name: title, exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: m.CloseOpportunityDialog.submitBtn }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(m.CloseOpportunityDialog.lostReasonLabel).fill('Bought elsewhere');
  await dialog.getByRole('button', { name: m.CloseOpportunityDialog.submitBtn }).click();
  await expect(dialog).toBeHidden();

  const lost = page.getByRole('region', { name: lostName, exact: true });
  await expect(lost.getByRole('link', { name: title, exact: true })).toBeVisible();
  await page.reload();
  const all = columns(page, m);
  await expect(page.getByRole('region', { name: lostName, exact: true }).getByRole('link', { name: title, exact: true })).toBeVisible();
  // Gone from every open stage: the title is only in the terminal column.
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(1);
  expect(await all.count()).toBeGreaterThan(3);
});

test('the Табло period switch changes the period and the figures label', async ({ page, m, signInAs }) => {
  await signInAs('owner@alpha.bg');
  await page.goto('/dashboard');

  const report = page.locator('section[aria-labelledby="dashboard-report"]');
  const nav = report.getByRole('navigation', { name: m.Dashboard.report.period.label });
  const subtitle = report.locator('h2#dashboard-report + p');
  await expect(nav.getByRole('link', { name: m.Dashboard.report.period.month })).toHaveAttribute('aria-current', 'page');
  const monthLabel = await subtitle.textContent();

  await nav.getByRole('link', { name: m.Dashboard.report.period.week }).click();
  await expect(page).toHaveURL(/period=week/);
  await expect(nav.getByRole('link', { name: m.Dashboard.report.period.week })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: m.Dashboard.report.period.month })).not.toHaveAttribute('aria-current', 'page');
  await expect(subtitle).not.toHaveText(monthLabel!);

  await nav.getByRole('link', { name: m.Dashboard.report.period.year }).click();
  await expect(page).toHaveURL(/period=year/);
  await expect(nav.getByRole('link', { name: m.Dashboard.report.period.year })).toHaveAttribute('aria-current', 'page');
});

test('a broker on Отчети sees the agency total and their own row, no other names', async ({ page, m, signInAs }) => {
  await signInAs('broker@alpha.bg');
  await page.goto('/reports');

  const rows = page.locator('section[aria-labelledby="reports-table"] tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(m.Reports.total);
  await expect(rows.nth(1)).toContainText('Charlie AlphaBroker');
  const main = page.getByRole('main');
  for (const other of ['AlphaOwner', 'AlphaManager', 'AlphaBroker2']) await expect(main).not.toContainText(other);
});

test('a seller report opens from the property page and shows no buyer contact data', async ({ page, m, signInAs }) => {
  await signInAs('broker@alpha.bg');
  await page.goto('/properties');
  await page.getByRole('main').locator('a[href^="/properties/"]:not([href$="/new"])').filter({ visible: true }).first().click();
  await page.waitForURL(/\/properties\/[0-9a-f-]{36}$/);

  await page.getByRole('link', { name: m.SellerReport.button }).click();
  await page.waitForURL(/\/properties\/[0-9a-f-]{36}\/report/);

  await expect(page.getByRole('heading', { level: 1 })).toContainText('#');
  const article = page.locator('article[data-print-area]');
  await expect(article.getByText(m.SellerReport.title, { exact: true })).toBeVisible();
  await expect(article.getByText(m.SellerReport.daysOnMarket, { exact: true })).toBeVisible();
  await expect(article.getByText(m.SellerReport.viewingsDone, { exact: true })).toBeVisible();
  await expect(article.getByText(m.SellerReport.privacy)).toBeVisible();
  // Only the responsible broker's email is shown: no buyer phone, no other mail link.
  await expect(article.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(article).not.toContainText(/\+359\s?\d/);
});
