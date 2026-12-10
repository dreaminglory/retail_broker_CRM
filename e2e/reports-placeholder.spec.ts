import { test, expect } from './fixtures';

// manager-insight: Отчети is the real per-broker table, no Скоро banner. An owner sees every
// member and can sort; a broker sees the agency total and their own row only (AC-8, AC-9).
for (const [email, isManager] of [['owner@alpha.bg', true], ['manager@alpha.bg', true], ['broker@alpha.bg', false]] as const) {
  test(`reports shows the team table, no Скоро banner, as ${email.split('@')[0]}`, async ({ page, m, signInAs }) => {
    await signInAs(email);
    await page.goto('/reports');

    await expect(page.getByRole('heading', { level: 1, name: m.Reports.title })).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: m.ComingSoon.banner })).toHaveCount(0);
    const rows = page.locator('section[aria-labelledby="reports-table"] tbody tr');
    await expect(rows.first()).toContainText(m.Reports.total);
    if (isManager) {
      expect(await rows.count()).toBeGreaterThan(2);
      await page.getByRole('link', { name: m.Reports.columns.calls }).click();
      await expect(page).toHaveURL(/sort=calls&dir=desc/);
      await expect(page.getByRole('columnheader', { name: m.Reports.columns.calls })).toHaveAttribute('aria-sort', 'descending');
    } else {
      await expect(rows).toHaveCount(2);
    }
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

// manager-insight: Табло has real figures, no Скоро banner; only owner/manager get the broker select.
for (const [email, isManager] of [['owner@alpha.bg', true], ['broker@alpha.bg', false]] as const) {
  test(`dashboard shows real figures and no Скоро banner as ${email.split('@')[0]}`, async ({ page, m, signInAs }) => {
    await signInAs(email);
    await page.goto('/dashboard');

    const report = page.locator('section[aria-labelledby="dashboard-report"]');
    await expect(report.getByRole('heading', { level: 2, name: isManager ? m.Dashboard.report.titleAgency : m.Dashboard.report.titleMine })).toBeVisible();
    await expect(report.getByRole('heading', { level: 3, name: m.Dashboard.report.wonByMonth.title })).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: m.ComingSoon.banner })).toHaveCount(0);
    await expect(report.getByRole('combobox', { name: m.Dashboard.report.broker.label })).toHaveCount(isManager ? 1 : 0);
    await expect(page.getByRole('heading', { level: 2, name: m.Dashboard.todayWorkTitle })).toBeVisible();
    // Здраве на портфолиото and Натовареност днес; a broker has no "Без отговорник" row.
    await expect(report.getByRole('heading', { level: 3, name: m.Dashboard.report.health.title })).toBeVisible();
    await expect(report.getByRole('heading', { level: 3, name: m.Dashboard.report.workload.title })).toBeVisible();
    await expect(report.getByText(m.Dashboard.report.health.unowned.title)).toHaveCount(isManager ? 1 : 0);
  });
}
