import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { captureBrowserErrors } from './lib/browser-error-gate.mjs';

const donor = { email: 'history@example.test', donorName: 'History Member', defaultParishId: 'test-parish' };
const orders = [
  {
    itemCategory: 'book',
    itemDescription: 'Prayer book <special>',
    status: 'completed',
    totalChargedCents: 1250,
    quantity: 1,
    createdAt: '2026-09-11T12:00:00Z',
  },
];
const offerings = [
  {
    fund: 'Parish support',
    parishId: 'test-parish',
    amountCents: 2500,
    paymentStatus: 'paid',
    frequency: 'once',
    createdAt: '2025-08-01T12:00:00Z',
  },
];
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block' });
  let offline = false;
  const edits = [];
  const renewal = '2027-01-10T12:00:00Z';
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'agapay.test') return route.fulfill({ status: 204, body: '' });
    if (url.pathname.startsWith('/api/')) {
      if (offline) return route.abort();
      let payload = {};
      if (url.pathname === '/api/donor/dashboard')
        payload = { donor, parish: { id: 'test-parish', name: 'Test Parish' } };
      if (url.pathname === '/api/donor/offerings')
        payload = {
          offerings,
          summary: {
            ytdCents: offerings
              .filter((gift) => new Date(gift.createdAt).getFullYear() === new Date().getFullYear())
              .reduce((cents, gift) => cents + gift.amountCents, 0),
          },
        };
      if (url.pathname === '/api/donor/bookstore') payload = { orders };
      if (url.pathname === '/api/donor/subscription-portal') {
        const body = route.request().postDataJSON();
        assert.equal(body.subscriptionId, 'sub_fixture');
        edits.push(body);
        payload = {
          amount: 25,
          frequency: 'monthly',
          fundId: 'general',
          effectiveAt: renewal,
          coverStripeFees: body.coverStripeFees === true,
          canOptInToStripeFees: true,
          ...(body.recurringGiftAction === 'preview' ? { chargeCents: 36338 } : {}),
          funds: [
            { id: 'general', name: 'General Operating Fund' },
            { id: 'building', name: 'Building Fund' },
          ],
        };
      }
      return route.fulfill({ json: payload });
    }
    let filename = url.pathname;
    if (!filename.split('/').at(-1).includes('.')) filename += '.html';
    try {
      return route.fulfill({
        body: await readFile(new URL(`../public${filename}`, import.meta.url)),
        contentType: filename.endsWith('.js')
          ? 'text/javascript'
          : filename.endsWith('.css')
            ? 'text/css'
            : 'text/html',
      });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const page = await context.newPage();
  const errors = captureBrowserErrors(page);
  await page.addInitScript(
    ({ donor }) => {
      localStorage.setItem('agapayDonorEmail', donor.email);
      localStorage.setItem('agapayDonorToken', 'test-session');
      if (!localStorage.getItem('agapayDonorProfile'))
        localStorage.setItem('agapayDonorProfile', JSON.stringify(donor));
    },
    { donor }
  );
  await page.goto('https://agapay.test/myagapay/giving/history');
  await page.waitForFunction(() =>
    ['Live data', 'Unavailable'].includes(document.getElementById('offeringsStatus')?.textContent)
  );
  assert.equal(
    await page.locator('#offeringsStatus').textContent(),
    'Live data',
    await page.locator('#agapayHistoryTimeline').textContent()
  );
  assert.equal(await page.locator('.history-activity-row').count(), 2);
  const book = page.locator('.history-product-bookstore');
  assert.match(await book.textContent(), /Prayer book <special>/);
  assert.match(await book.textContent(), /\$12\.50/);
  assert.match(await book.textContent(), /Paid/);
  assert.equal(await book.locator('special').count(), 0, 'Order titles remain escaped');
  await page.locator('[data-history-filter="bookstore"]').click();
  assert.equal(await page.locator('.history-activity-row').count(), 1);
  await page.locator('#historyPeriodFilter').selectOption('2025');
  assert.equal(await page.locator('.history-activity-row').count(), 0);
  await page.locator('[data-history-filter="all"]').click();
  assert.equal(await page.locator('.history-activity-row').count(), 1);
  assert.match(await page.locator('#agapayHistoryTimeline').textContent(), /Parish support/);
  assert.equal(errors.errors.length, 0, JSON.stringify(errors.errors));
  offline = true;
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.history-activity-row').length === 2);
  assert.match(await page.locator('#agapayHistoryTimeline').textContent(), /Prayer book <special>/);
  // Simulate changing parish after visiting its Bookstore, while history's old
  // unscoped cache still contains a purchase from the previous parish.
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('agapayDonorProfile'));
    profile.defaultParishId = 'second-parish';
    localStorage.setItem('agapayDonorProfile', JSON.stringify(profile));
    writeDonorCache('bookstore', {
      orders: [{ itemDescription: 'Legacy wrong parish purchase', createdAt: '2026-09-10' }],
    });
    writeDonorCache('bookstore:second-parish', {
      orders: [{ itemDescription: 'Second parish purchase', createdAt: '2026-09-12' }],
    });
  });
  await page.reload();
  await page.waitForFunction(() =>
    document.querySelector('#agapayHistoryTimeline')?.textContent.includes('Second parish purchase')
  );
  assert.doesNotMatch(await page.locator('#agapayHistoryTimeline').textContent(), /Legacy wrong parish|Prayer book/);
  await page.evaluate(() => {
    const profile = JSON.parse(localStorage.getItem('agapayDonorProfile'));
    profile.defaultParishId = '';
    localStorage.setItem('agapayDonorProfile', JSON.stringify(profile));
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#offeringsStatus')?.textContent === 'Live data');
  assert.equal(
    await page.locator('.history-product-bookstore').count(),
    0,
    'No parish must not reuse another parish cache'
  );
  offline = false;
  const now = new Date();
  for (const [offset, amountCents] of [
    [0, 17500],
    [1, 13250],
    [2, 21500],
    [3, 8000],
    [4, 12600],
    [5, 9200],
  ]) {
    const month = new Date(now.getFullYear(), now.getMonth() - offset, 1, 12);
    offerings.push({ ...offerings[0], id: 'gift-month-' + offset, amountCents, createdAt: month.toISOString() });
  }
  offerings.push({
    ...offerings[0],
    frequency: 'monthly',
    stripeCustomerId: 'cus_fixture',
    stripeSubscriptionId: 'sub_fixture',
  });
  await page.reload();
  await page.getByRole('heading', { name: 'Manage giving', exact: true }).waitFor();
  assert.ok(await page.getByRole('heading', { name: 'Giving over time', exact: true }).isVisible());
  const recurring = page.locator('#recurring-gifts');
  const sectionNav = page.getByRole('navigation', { name: 'On this page' });
  assert.equal(
    await sectionNav.getByRole('link', { name: 'Recurring gifts' }).getAttribute('href'),
    '#recurring-gifts'
  );
  await sectionNav.getByRole('link', { name: 'Statements' }).click();
  assert.equal(new URL(page.url()).hash, '#giving-statements');
  assert.ok(await page.locator('#myHistoryTrend').isVisible());
  assert.equal(await page.locator('#myHistoryTrend .manage-giving-month-total').count(), 6);
  assert.match(await page.locator('#myHistoryTrend .manage-giving-month-total').last().textContent(), /175/);
  await page.getByText('Giving overview', { exact: true }).click();
  assert.ok(await page.locator('#historyGiftCount').isVisible());
  await page.getByText('Giving overview', { exact: true }).click();
  await sectionNav.getByRole('link', { name: 'Recurring gifts' }).click();
  assert.ok(await recurring.getByRole('link', { name: 'Start a recurring gift' }).isVisible());
  await recurring.getByRole('button', { name: 'Edit gift' }).click();
  await recurring.getByLabel('Gift amount').fill('35');
  await recurring.getByLabel('Frequency').selectOption('weekly');
  await recurring.getByLabel('Fund').selectOption('building');
  await recurring.getByRole('button', { name: 'Save changes' }).click();
  await recurring.getByRole('status').filter({ hasText: 'Changes scheduled' }).waitFor();
  assert.deepEqual(edits.at(-1), {
    subscriptionId: 'sub_fixture',
    recurringGiftAction: 'save',
    amount: '35',
    frequency: 'weekly',
    fundId: 'building',
    coverStripeFees: false,
  });
  const cover = recurring.getByRole('checkbox', { name: 'Cover both Stripe fees' });
  assert.equal(await cover.isChecked(), false);
  assert.match(
    await recurring.locator('.recurring-gift-fee-option p').textContent(),
    /Stripe charges.*0\.7% Billing fee.*AGAPAY charges \$0/
  );
  await recurring.getByLabel('Gift amount').fill('350');
  await recurring.getByLabel('Frequency').selectOption('monthly');
  await recurring.getByLabel('Fund').selectOption('general');
  await cover.check();
  const save = recurring.getByRole('button', { name: 'Save changes' });
  let reviewText = '';
  page.once('dialog', async (dialog) => {
    reviewText = dialog.message();
    await dialog.dismiss();
  });
  await save.click();
  await recurring.getByRole('status').filter({ hasText: 'Review your gift' }).waitFor();
  assert.match(reviewText, /\$363\.38.*\$350\.00.*next payment date stays the same/);
  assert.equal(edits.at(-1).recurringGiftAction, 'preview');
  page.once('dialog', (dialog) => dialog.accept());
  await save.click();
  await recurring.getByRole('status').filter({ hasText: 'Changes scheduled' }).waitFor();
  assert.deepEqual(edits.at(-1), {
    subscriptionId: 'sub_fixture',
    recurringGiftAction: 'save',
    amount: '350',
    frequency: 'monthly',
    fundId: 'general',
    coverStripeFees: true,
    confirmedChargeCents: 36338,
    confirmedEffectiveAt: renewal,
  });
  for (const width of [412, 1280]) {
    await page.setViewportSize({ width, height: 915 });
    assert.ok(
      await page
        .locator('.manage-giving-page .page')
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
    );
    assert.ok(await recurring.evaluate((section) => section.scrollWidth <= section.clientWidth + 1));
    assert.ok(await cover.isVisible());
    assert.ok(await recurring.getByRole('button', { name: 'Change payment method' }).isVisible());
    assert.ok(await recurring.getByRole('button', { name: 'Cancel gift' }).isVisible());
  }
  errors.assertClean();
  console.log(
    'PASS - History renders Bookstore purchases, escapes titles, filters by product/year, and restores cached activity'
  );
} finally {
  await browser.close();
}
