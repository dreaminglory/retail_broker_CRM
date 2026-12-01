import { test, expect, createBuyerDeal, formatMessage, pickDateTime, type AppLocale } from './fixtures';

// property-deals Task 16 (AC-12): the property-side chain end to end, in each project's locale and
// viewport. As a broker: a listed property proposed to a fresh buyer deal (a deal takes one accepted offer) → viewing scheduled
// from the property → completed with feedback and the follow-up → an offer, the owner's counter,
// accepted → the deposit, paid 8 days ago with no preliminary contract → an exclusive mandate and
// its header chip. As the manager: the deposit on Exceptions (FR-MGR-10, default threshold 7 days).

const eur = (locale: AppLocale, value: number) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);

/** A day `days` from today as the chips write it ("20 февруари"), read as that calendar day. */
function chipDay(locale: AppLocale, days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)),
  );
}

test('a broker takes a property from viewing to deposit and mandate; the manager sees the deposit', async ({ page, m, signInAs, appLocale }, testInfo) => {
  const run = `${testInfo.project.name}-${Date.now()}`;
  const address = `ул. Сделка ${run}`;
  const viewing = `E2E deal viewing ${run}`;
  const followUp = `E2E deal follow-up ${run}`;
  const dealTitle = `E2E deal ${run}`;
  // Any amount; the row is found by the deal's title.
  const deposit = 5_000 + (Date.now() % 900);

  await signInAs('broker@alpha.bg');
  const dealUrl = await createBuyerDeal(page, m, dealTitle);

  // 1. A listed property with an owner, proposed on the buyer deal.
  await page.goto('/properties/new');
  await page.getByLabel(m.PropertyForm.rooms).fill('3');
  await page.getByRole('combobox', { name: m.PropertyForm.settlement }).fill('Соф');
  await page.getByRole('option').first().click();
  await page.getByLabel(m.PropertyForm.address).fill(address);
  await page.getByRole('button', { name: m.PropertyForm.create }).click();
  await page.waitForURL(/\/properties\/[0-9a-f-]{36}$/);
  const propertyUrl = page.url();
  const code = (await page.getByText(/^#\d+$/).first().textContent())!.trim();

  await page.getByRole('button', { name: m.ListingSection.addListing }).first().click();
  const listingDialog = page.getByRole('dialog');
  await listingDialog.getByLabel(m.ListingSection.priceEur).fill('210000');
  await listingDialog.getByRole('button', { name: m.ListingSection.addListing }).click();
  await expect(listingDialog).toBeHidden();

  await page.getByRole('button', { name: m.PartySection.addParty }).first().click();
  const partyDialog = page.getByRole('dialog');
  await partyDialog.getByRole('combobox', { name: m.PartySection.contact }).fill('Alpha');
  await page.getByRole('option').first().click();
  await partyDialog.getByRole('button', { name: m.PartySection.addParty }).click();
  await expect(partyDialog).toBeHidden();

  await page.goto(`${dealUrl}?tab=properties`);
  await page.getByRole('button', { name: m.PropertyLinks.addCandidate }).first().click();
  const candidateDialog = page.getByRole('dialog');
  await candidateDialog.getByRole('combobox', { name: m.PropertyLinks.property }).fill(address);
  await page.getByRole('option', { name: new RegExp(code) }).click();
  await candidateDialog.getByRole('button', { name: m.PropertyLinks.add }).click();
  await expect(candidateDialog).toBeHidden();

  // 2. Schedule the viewing from the property page.
  await page.goto(`${propertyUrl}?tab=deals`);
  await page.getByRole('button', { name: m.ScheduleViewing.scheduleFor.replace('{code}', code) }).click();
  const viewingDialog = page.getByRole('dialog');
  await viewingDialog.getByLabel(m.ScheduleViewing.titleLabel).fill(viewing);
  await pickDateTime(page, m, viewingDialog.getByLabel(m.ScheduleViewing.scheduledAt), 1, 11);
  await viewingDialog.getByRole('button', { name: m.ScheduleViewing.submit }).click();
  await expect(viewingDialog).toBeHidden();

  // 3. Complete it on the deal with feedback and the follow-up.
  await page.goto(dealUrl);
  await page.getByRole('button', { name: m.OpportunityTaskList.completeTask.replace('{title}', viewing) }).click();
  const completeDialog = page.getByRole('dialog');
  await completeDialog.getByRole('button', { name: m.Enums.viewingInterest.high }).click();
  await completeDialog.getByLabel(m.CompleteViewing.feedback).fill('Wants to make an offer.');
  await completeDialog.getByLabel(m.CompleteViewing.followUpTitleLabel).fill(followUp);
  await completeDialog.getByRole('button', { name: m.CompleteViewing.submit }).click();
  await expect(completeDialog).toBeHidden();
  await expect(page.getByText(followUp)).toBeVisible();

  // 4. The client's offer, the owner's counter, accepted.
  await page.goto(`${dealUrl}?tab=properties`);
  await page.getByRole('button', { name: m.Offers.newFor.replace('{code}', code) }).click();
  const offerDialog = page.getByRole('dialog');
  await offerDialog.getByLabel(m.Offers.amount).fill('195000');
  await offerDialog.getByLabel(m.Offers.conditions).fill('Mortgage approval within 30 days');
  await offerDialog.getByRole('button', { name: m.Offers.submitNew }).click();
  await expect(offerDialog).toBeHidden();

  const offers = page.getByRole('list', { name: m.Offers.listLabel.replace('{code}', code) });
  await expect(offers.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: m.Offers.counterFor.replace('{code}', code) }).click();
  const counterDialog = page.getByRole('dialog');
  await counterDialog.getByLabel(m.Offers.amount).fill('203000');
  await counterDialog.getByRole('button', { name: m.Offers.submitCounter }).click();
  await expect(counterDialog).toBeHidden();
  await expect(offers.getByRole('listitem')).toHaveCount(2);
  await expect(offers.getByText(m.Enums.offerStatus.countered, { exact: true })).toBeVisible();

  await offers.getByRole('button', { name: m.Offers.accept }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: m.Offers.confirm.accepted.action }).click();
  await expect(offers.getByText(m.Enums.offerStatus.accepted, { exact: true })).toBeVisible();

  // 5. The deposit, paid 8 days ago; no preliminary contract yet.
  await offers.getByRole('button', { name: m.Offers.deposit.record, exact: true }).click();
  const depositDialog = page.getByRole('dialog', { name: m.Offers.deposit.title });
  await depositDialog.getByLabel(m.Offers.deposit.amount).fill(String(deposit));
  await pickDateTime(page, m, depositDialog.getByLabel(m.Offers.deposit.paidOn), -8);
  await depositDialog.getByRole('button', { name: m.Offers.deposit.submit }).click();
  await expect(depositDialog).toBeHidden();
  await expect(offers.getByText(formatMessage(appLocale, m.Offers.deposit.chip, { amount: eur(appLocale, deposit) }))).toBeVisible();
  await expect(offers.getByText(m.Offers.deposit.noContract)).toBeVisible();

  // 6. An exclusive mandate on the sale listing, 30 days, and its chip in the header.
  await page.goto(propertyUrl);
  const mandates = page.locator('section[aria-labelledby="property-mandates"]');
  await mandates.getByRole('button', { name: m.Mandates.add }).click();
  const mandateDialog = page.getByRole('dialog', { name: m.Mandates.dialog.addTitle });
  await mandateDialog.getByRole('button', { name: m.Mandates.kinds.exclusive, exact: true }).click();
  await pickDateTime(page, m, mandateDialog.getByLabel(m.Mandates.dialog.expiresOn), 30);
  await mandateDialog.getByRole('button', { name: m.Mandates.dialog.save }).click();
  await expect(mandateDialog).toBeHidden();
  await expect(page.getByTestId('mandate-chip')).toHaveText(
    formatMessage(appLocale, m.Mandates.chipUntil, { kind: 'exclusive', date: chipDay(appLocale, 30) }),
  );

  // 7. The manager sees the deposit without a contract on Exceptions.
  await page.context().clearCookies();
  await signInAs('manager@alpha.bg');
  await page.goto('/exceptions');
  // The outer row: the link sits in an inner div, the paid amount beside it.
  const depositRow = page.getByTestId('deposits-without-contract').locator('div', { has: page.getByRole('link', { name: dealTitle }) }).first();
  await expect(depositRow).toBeVisible();
  await expect(depositRow).toContainText(eur(appLocale, deposit));
});
