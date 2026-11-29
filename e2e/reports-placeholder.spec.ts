import { test, expect } from './fixtures';

// ui-bright T26, success criterion 11: /reports is a Скоро placeholder. The banner is shown, the
// sidebar entry carries the Скоро badge and every control on the page is disabled. Read-only.

// Reports is visible to every role (founder, 2026-11-26).
for (const email of ['owner@alpha.bg', 'manager@alpha.bg', 'broker@alpha.bg']) {
test(`reports shows the Скоро banner and disabled controls to ${email.split('@')[0]}`, async ({ page, m, signInAs }) => {
  await signInAs(email);
  await page.goto('/reports');

  await expect(page.getByRole('note').filter({ hasText: m.ComingSoon.banner })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: m.Reports.title })).toBeVisible();

  const main = page.locator('main');
  const buttons = main.getByRole('button');
  expect(await buttons.count()).toBeGreaterThan(5);
  for (const button of await buttons.all()) await expect(button).toBeDisabled();
});
}

// ui-bright T27: /settings/portals is a Скоро placeholder, owner/manager only. /settings/rules is
// real since work-views; a broker is still sent back to Settings from both.
for (const [path, titleKey] of [['/settings/portals', 'SettingsPortals']] as const) {
  test(`${path} shows the Скоро banner and disabled controls`, async ({ page, m, signInAs }) => {
    await signInAs('manager@alpha.bg');
    await page.goto(path);

    await expect(page.getByRole('note').filter({ hasText: m.ComingSoon.banner })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: m[titleKey].title })).toBeVisible();
    const controls = page.locator('main').locator('button, input');
    expect(await controls.count()).toBeGreaterThan(3);
    for (const control of await controls.all()) await expect(control).toBeDisabled();
  });
}

for (const path of ['/settings/rules', '/settings/portals']) {
  test(`${path} sends a broker back to Settings`, async ({ page, signInAs }) => {
    await signInAs('broker@alpha.bg');
    await page.goto(path);
    await expect(page).toHaveURL(/\/settings$/);
  });
}

// ui-bright T28: Табло keeps its real tiles and adds one Скоро section below them, with no control.
for (const email of ['owner@alpha.bg', 'broker@alpha.bg']) {
  test(`dashboard shows the Скоро section as ${email.split('@')[0]}`, async ({ page, m, signInAs }) => {
    await signInAs(email);
    await page.goto('/dashboard');

    const soon = page.locator('section[aria-labelledby="dashboard-soon"]');
    await expect(soon.getByRole('heading', { level: 2, name: m.DashboardSoon.title })).toBeVisible();
    await expect(soon.getByRole('note').filter({ hasText: m.ComingSoon.banner })).toBeVisible();
    await expect(soon.locator('button, a, input')).toHaveCount(0);
    // The real tiles are still there, above it.
    await expect(page.getByRole('heading', { level: 2, name: m.Dashboard.todayWorkTitle })).toBeVisible();
  });
}
