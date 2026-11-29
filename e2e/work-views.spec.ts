import { test, expect, serviceRest } from './fixtures';

// work-views (Task 13): the module end to end. Each run sets up its own rows through the service
// role, so it does not depend on the day the seed was loaded, and removes them (and any saved
// rule) at the end, so the four projects and the other suites see the seed as it was.

const ALPHA = '11111111-1111-1111-1111-111111111111';
const ALPHA_BROKER = '11111111-4444-4444-4444-444444444444';
/** Ivan Ivanov's phone: the buyer on Alpha Opp 1, which has a requirement and matches (seed). */
const KNOWN_BUYER_PHONE = '+359888111222';
const DAY = 86_400_000;

type Row = { id: string };

/** The agency's (Europe/Sofia) date `days` from today, as `YYYY-MM-DD`. */
function agencyDate(days: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date(Date.now() + days * DAY));
}

function unique(prefix: string, project: string): string {
  return `${prefix} ${project} ${Date.now()}`;
}

test('Today: the week strip, the Calls tab and "Най-важно сега" (AC-3, AC-4, AC-5)', async ({ page, m, signInAs }, testInfo) => {
  const title = unique('WV E2E call', testInfo.project.name);
  const tomorrow = agencyDate(1);
  // 10:00 UTC is midday in Sofia, so the task sits on tomorrow's agency date whatever the season.
  const [task] = await serviceRest<Row[]>('tasks', {
    method: 'POST',
    body: {
      agency_id: ALPHA, assigned_to: ALPHA_BROKER, created_by: ALPHA_BROKER, title, task_type: 'call',
      due_at: `${tomorrow}T10:00:00Z`, status: 'pending',
    },
  });

  try {
    await signInAs('broker@alpha.bg');
    await page.goto('/today');

    // The seeded broker always has overdue work: the card is there on today.
    const card = page.getByRole('region', { name: m.Today.mostImportant.label });
    await expect(card).toBeVisible();

    // Tomorrow on the strip: its tasks replace Днес, the card goes, Закъсняло stays.
    const strip = page.getByRole('navigation', { name: m.Today.week.label });
    await strip.locator(`a[href*="day=${tomorrow}"]`).click();
    await expect(page).toHaveURL(new RegExp(`[?&]day=${tomorrow}`));
    // The selected day's card comes first; the task is also under Предстоящи further down.
    await expect(page.getByText(title).first()).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(page.getByRole('region', { name: m.Today.sections.overdue, exact: true })).toBeVisible();

    // The Calls tab keeps the day and filters the task cards to calls.
    const tabs = page.getByRole('navigation', { name: m.Today.typeTabs.label });
    await tabs.getByRole('link', { name: new RegExp(`^${m.Today.typeTabs.call}`) }).click();
    await expect(page).toHaveURL(/[?&]type=call/);
    await expect(page).toHaveURL(new RegExp(`[?&]day=${tomorrow}`));
    await expect(page.getByText(title).first()).toBeVisible();
  } finally {
    await serviceRest(`tasks?id=eq.${task.id}`, { method: 'DELETE' });
  }
});

test('Inquiries: a known buyer\'s inquiry shows matching properties, above the desk tiles (AC-1, AC-2)', async ({ page, m, signInAs }, testInfo) => {
  const [inquiry] = await serviceRest<Row[]>('inquiries', {
    method: 'POST',
    body: {
      agency_id: ALPHA, assigned_to: ALPHA_BROKER, status: 'new', caller_name: unique('WV E2E caller', testInfo.project.name),
      caller_phone: KNOWN_BUYER_PHONE, received_at: new Date().toISOString(), raw_payload: { message: 'WV E2E' },
    },
  });

  try {
    await signInAs('broker@alpha.bg');
    await page.goto(`/inquiries?id=${inquiry.id}`);

    await expect(page.getByTestId('desk-kpis').getByTestId('desk-kpi')).toHaveCount(4);
    const matches = page.getByTestId('caller-matches');
    await expect(matches).toBeVisible();
    await expect(matches.getByTestId('caller-match-row').first()).toBeVisible();
  } finally {
    await serviceRest(`inquiries?id=eq.${inquiry.id}`, { method: 'DELETE' });
  }
});

test('Exceptions: a rule change, a snooze and "Върни сега" (AC-6, AC-8, AC-9)', async ({ page, m, signInAs }, testInfo) => {
  const title = unique('WV E2E stale', testInfo.project.name);
  const [stage] = await serviceRest<Row[]>(`stages?select=id&agency_id=eq.${ALPHA}&is_terminal=eq.false&order=sort_order&limit=1`);
  const fiveDaysAgo = new Date(Date.now() - 5 * DAY).toISOString();
  // No task: no next action. Five days old: "without next step" at the default 7, "stale" at 3.
  const [deal] = await serviceRest<Row[]>('opportunities', {
    method: 'POST',
    body: {
      agency_id: ALPHA, title, type: 'buyer', stage_id: stage.id, assigned_to: ALPHA_BROKER, status: 'active',
      created_at: fiveDaysAgo, updated_at: fiveDaysAgo,
    },
  });
  const staleSection = page.locator('section[data-rule="deal_stale"]');

  try {
    await signInAs('manager@alpha.bg');

    // Rule settings: "Stale deal" from 7 to 3 days.
    await page.goto('/settings/rules');
    const threshold = page.getByLabel(`${m.SettingsRules.threshold}: ${m.SettingsRules.rules.deal_stale.name}`);
    await threshold.fill('3');
    await page.getByRole('button', { name: m.SettingsRules.save }).click();
    await expect(page.getByTestId('rules-last-change')).not.toHaveText(m.SettingsRules.neverChanged);

    // Exceptions follows at once (rule 20): the deal is stale now.
    await page.goto('/exceptions?kind=deal');
    await expect(staleSection.getByRole('link', { name: title })).toBeVisible();
    // By broker: the broker's row narrows the page to their items, the deal among them.
    await page.getByTestId('by-broker').getByRole('link').first().click();
    await expect(page).toHaveURL(/[?&]broker=/);

    // Snooze it until tomorrow (the default choice).
    await page.goto('/exceptions');
    await staleSection.getByRole('button', { name: `${m.ExceptionsPage.snooze.button}: ${title}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: m.ExceptionsPage.snooze.save, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const snoozed = staleSection.getByTestId('snoozed-list');
    await expect(staleSection.getByRole('button', { name: `${m.ExceptionsPage.snooze.button}: ${title}` })).toHaveCount(0);
    await snoozed.locator('summary').click();
    await expect(snoozed.getByRole('link', { name: title })).toBeVisible();

    // A snooze doesn't hide neglect (rule 18): it is still on the broker's Today.
    await page.context().clearCookies();
    await signInAs('broker@alpha.bg');
    await page.goto('/today');
    await expect(page.getByText(title).first()).toBeVisible();

    // "Върни сега": back among the section's rows.
    await page.context().clearCookies();
    await signInAs('manager@alpha.bg');
    await page.goto('/exceptions');
    await snoozed.locator('summary').click();
    await snoozed.locator('li').filter({ hasText: title }).getByRole('button', { name: m.ExceptionsPage.snooze.restore }).click();
    await expect(staleSection.getByRole('button', { name: `${m.ExceptionsPage.snooze.button}: ${title}` })).toBeVisible();
  } finally {
    // The deal takes its snoozes with it (CASCADE); the rules go back to their defaults.
    await serviceRest(`opportunities?id=eq.${deal.id}`, { method: 'DELETE' });
    await serviceRest(`exception_rules?agency_id=eq.${ALPHA}`, { method: 'DELETE' });
  }
});
