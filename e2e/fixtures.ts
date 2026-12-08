import { readFileSync } from 'node:fs';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { createTranslator } from 'next-intl';
import bg from '../messages/bg.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };

export type AppLocale = 'bg' | 'en';
export type Messages = typeof en;

const MESSAGES: Record<AppLocale, Messages> = { bg: bg as Messages, en };

/** Seeded logins (supabase/seed.sql). */
export const SEEDED_PASSWORD = 'password123';

type Fixtures = {
  appLocale: AppLocale;
  /** The UI strings for this project's locale, so selectors work in bg and en. */
  m: Messages;
  signInAs: (email: string) => Promise<void>;
};

export const test = base.extend<Fixtures>({
  appLocale: ['bg', { option: true }],
  m: async ({ appLocale }, provide) => {
    await provide(MESSAGES[appLocale]);
  },
  signInAs: async ({ page, appLocale }, provide) => {
    // Fixture callback named `provide`, not `use`, so the React hooks lint rule ignores it.
    await provide(async (email: string) => {
      // The login form renders in the cookie's locale (Bulgarian by default).
      await page.context().addCookies([{ name: 'NEXT_LOCALE', value: appLocale, url: 'http://localhost:3000' }]);
      await signIn(page, MESSAGES[appLocale], email);
      // Signing in syncs NEXT_LOCALE from profiles.locale; pin the project's locale again.
      await page.context().addCookies([{ name: 'NEXT_LOCALE', value: appLocale, url: 'http://localhost:3000' }]);
    });
  },
});

async function signIn(page: Page, m: Messages, email: string) {
  await page.goto('/login');
  await page.getByLabel(m.auth.login.email).fill(email);
  await page.getByLabel(m.auth.login.password).fill(SEEDED_PASSWORD);
  await page.getByRole('button', { name: m.auth.login.submit }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

/**
 * Sets an app date picker (`DateTimePicker`) to `days` from now at `hour`:00, as a user would: it
 * opens the field, moves to the next month when the day is there, clicks the day by its
 * accessible name (formatted in the browser, as the picker formats it) and types the exact time.
 * A negative `days` is in the past, paging back instead.
 * Without `hour` the field is a date-only picker, which closes on the day's click.
 */
export async function pickDateTime(page: Page, m: Messages, field: Locator, days: number, hour?: number): Promise<void> {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const [year, month, day] = [d.getFullYear(), d.getMonth(), d.getDate()];

  await field.click();
  const popup = page.locator('[data-slot="popover-content"]').last();
  await expect(popup).toBeVisible();

  const name = await page.evaluate(
    ([y, mo, da]) =>
      new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(y, mo, da, 12))),
    [year, month, day] as const,
  );
  const dayButton = popup.getByRole('button', { name, exact: true });
  // Pages towards the day's month: forward for a future day, back for a past one (a deposit date).
  const towards = popup.getByRole('button', { name: days < 0 ? m.DatePicker.previousMonth : m.DatePicker.nextMonth });
  for (let i = 0; i < 12 && !(await dayButton.isVisible()); i++) await towards.click();
  await dayButton.click();

  if (hour === undefined) return;
  const exact = popup.getByLabel(m.DatePicker.exactTime);
  await exact.fill(`${String(hour).padStart(2, '0')}:00`);
  await exact.press('Enter');
  await expect(popup).toBeHidden();
}

/**
 * A fresh buyer deal for the signed-in broker, as the core loop makes one: an inquiry they take,
 * converted with a new contact (the dialog's default type is buyer). Returns the deal's URL. For
 * specs that change a deal in a way a seeded one can only take once (an accepted offer).
 */
export async function createBuyerDeal(page: Page, m: Messages, title: string): Promise<string> {
  const caller = `${title} caller`;
  await page.goto('/inquiries');
  await page.getByRole('button', { name: m.InquiriesPage.logInquiryBtn }).click();
  const inquiryDialog = page.getByRole('dialog');
  await inquiryDialog.getByRole('combobox', { name: m.InquiryForm.source }).click();
  await page.getByRole('option', { name: 'Imot.bg' }).click(); // seeded lead source
  await inquiryDialog.getByRole('combobox').nth(1).click();
  await page.getByRole('option', { name: 'Charlie AlphaBroker', exact: true }).click(); // seeded broker@alpha.bg
  await inquiryDialog.getByLabel(m.InquiryForm.callerName).fill(caller);
  // Unique per run: a phone already on a contact opens the duplicate warning at conversion.
  await inquiryDialog.getByLabel(m.InquiryForm.phone).fill(`+359887${String(Date.now()).slice(-6)}`);
  await inquiryDialog.getByRole('button', { name: m.InquiryForm.submit }).click();
  await expect(inquiryDialog).toBeHidden();

  await page.getByTestId('inquiry-row').filter({ hasText: caller }).click();
  await expect(page.getByTestId('inquiry-panel').getByText(caller, { exact: true }).first()).toBeVisible();
  const card = page.locator('div').filter({ has: page.getByText(caller, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: m.InquiryCard.actions }) }).last();
  await card.getByRole('button', { name: m.InquiryCard.actions }).click();
  await page.getByRole('menuitem', { name: m.InquiryCard.convertToOpportunity }).click();
  const convertDialog = page.getByRole('dialog');
  await convertDialog.getByLabel(m.ConvertInquiryDialog.oppTitle).fill(title);
  await convertDialog.getByRole('button', { name: m.ConvertInquiryDialog.convert, exact: true }).click();
  await expect(convertDialog).toBeHidden();

  await page.goto('/opportunities');
  await page.getByRole('main').getByRole('link', { name: title }).click();
  await page.waitForURL(/\/opportunities\/[0-9a-f-]+$/);
  return page.url();
}

/**
 * Keeps Call, Viber and WhatsApp taps in the page (spec phone-loop): the browser has no dialer, so
 * the link's default is cancelled and its href kept on `window.__lastOutbound`. The app's own
 * click handler still runs, so the call intent is registered as on a phone.
 */
export async function interceptOutboundLinks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener(
      'click',
      (event) => {
        const link = (event.target as Element | null)?.closest?.('a[href^="tel:"], a[href^="viber:"], a[href^="https://wa.me/"]');
        if (!link) return;
        event.preventDefault();
        (window as unknown as { __lastOutbound?: string }).__lastOutbound = link.getAttribute('href') ?? undefined;
      },
      true,
    );
  });
}

/** The href of the last intercepted Call, Viber or WhatsApp tap. */
export function lastOutbound(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as unknown as { __lastOutbound?: string }).__lastOutbound);
}

/** The broker switches to the dialer for `ms` and comes back: the page hides, then shows. */
export async function leaveAndReturn(page: Page, ms: number): Promise<void> {
  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  await page.waitForTimeout(ms);
  await setVisibility('visible');
}

/** A UI string with ICU values (plurals), formatted by next-intl as the app does in this locale. */
export function formatMessage(locale: AppLocale, message: string, values: Record<string, string | number>): string {
  return createTranslator({ locale, messages: { message } })('message', values);
}

/**
 * The local stack's REST API as the service role, for test setup and cleanup that has no UI path.
 * Local stack only: it uses the service role key from .env.local.
 */
export async function serviceRest<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const env = localEnv();
  const response = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed: ${response.status} ${await response.text()}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * Makes a pending invitation look sent a day ago, so it can be resent now. The 5-minute cooldown
 * has no other way around it, and a fresh invitation always starts inside it. Local stack only:
 * it uses the service role key from .env.local.
 */
export async function backdateInvitation(email: string): Promise<void> {
  await serviceRest(`agency_memberships?invitation_email=eq.${encodeURIComponent(email)}`, {
    method: "PATCH",
    body: { invitation_sent_at: new Date(Date.now() - 24 * 3_600_000).toISOString() },
  });
}

function localEnv(): Record<string, string> {
  return Object.fromEntries(
    readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
  );
}

export { expect };
