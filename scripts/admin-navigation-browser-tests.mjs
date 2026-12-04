import ts from 'typescript';
import { readAdminAppSource } from './lib/admin-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const html = readFileSync('public/admin.html', 'utf8');
const app = readAdminAppSource();
const userActivity = {
  totalAccounts: 32,
  newSignups: 7,
  firstTimeGivers: 5,
  priorSignups: 4,
  priorFirstTimeGivers: 6,
  activeRecurringGivers: 12,
  recurringPaymentIssues: 1,
  stoppedRecurringGivers: 1,
  signupGrowth: Array.from({ length: 12 }, (_, month) => ({
    month: `2026-${String(month + 1).padStart(2, '0')}`,
    signups: month + 3,
    verified: month + 1,
  })),
  signupAttribution: [
    { kind: 'campaign', name: 'Advent email', signups: 4, verified: 3, firstGifts: 2 },
    { kind: 'organic', name: '', signups: 3, verified: 2, firstGifts: 1 },
  ],
  parishSignups: [{ parishId: 'saint-a', name: 'Saint A', signups: 6 }],
  pledgeCoverage: { accounts: 8, pledged: 3 },
  recentlyStopped: [
    {
      name: '<Test Giver>',
      email: 'giver-with-a-very-long-address-to-check-mobile-wrapping@example.test',
      reason: 'canceled',
      stoppedOn: '2026-11-29',
    },
  ],
};
// Exercise the real tab navigation without making authenticated API requests.
const ast = ts.createSourceFile('admin-app.js', app, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const navigationFunctions = ast.statements.filter(
  (node) => ts.isFunctionDeclaration(node) && ['toggleMobileMore', 'switchTab'].includes(node.name?.text)
);
assert.deepEqual(navigationFunctions.map((node) => node.name.text).sort(), ['switchTab', 'toggleMobileMore']);
const navigation = navigationFunctions.map((node) => node.getText(ast)).join('\n');
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    let paymentQueueStatus = 200;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'admin.test') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname === '/admin/app.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: `let activeTab = 'overview'; function loadParishSupportTickets() {}
            function authHeaders() { return { Authorization: 'Bearer admin-test' }; }
            ${navigation}`,
        });
      if (url.pathname === '/api/admin/accounting/payment-exceptions') {
        assert.equal(route.request().headers().authorization, 'Bearer admin-test');
        return route.fulfill({
          status: paymentQueueStatus,
          json: {
            events: [
              {
                id: 'evt_veryLongReferenceUsedToExerciseWrappingOnNarrowScreens123456789',
                type: 'refund.updated',
                status: 'failed',
                receivedAt: '2026-11-27T20:00:00.000Z',
              },
            ],
            hasMore: false,
          },
        });
      }
      if (
        url.pathname.endsWith('.js') &&
        !['/admin/navigation.js', '/admin/metrics.js', '/admin/controllers/payment-exceptions.js'].includes(
          url.pathname
        )
      )
        return route.fulfill({ contentType: 'text/javascript', body: '' });
      try {
        return route.fulfill({
          contentType: url.pathname.endsWith('.css')
            ? 'text/css'
            : url.pathname.endsWith('.js')
              ? 'text/javascript'
              : 'image/png',
          body: readFileSync(`public${url.pathname}`),
        });
      } catch {
        return route.fulfill({ status: 404, body: '' });
      }
    });
    await page.goto('https://admin.test');
    await page.evaluate((activity) => renderAdminUserActivity(activity, false), userActivity);
    assert.equal(await page.locator('#userNewSignups').textContent(), '7');
    assert.equal(await page.locator('#userActiveRecurring').textContent(), '12');
    assert.equal(await page.locator('#userStoppedRecurring').textContent(), '1');
    assert.equal(await page.locator('#userNewSignupsTrend').textContent(), '+3 vs prior 30 days');
    assert.match(await page.locator('#userFirstTimeGiversTrend').textContent(), /-1 vs prior 30 days/);
    assert.equal(await page.locator('#parishPledgePercent').textContent(), '37.5%');
    assert.equal(await page.locator('#adminMetricsCard + #adminUserActivityCard').count(), 1);
    assert.equal(
      await page.locator('.admin-metrics-board').evaluate((board) => getComputedStyle(board).gridTemplateColumns.split(' ').length),
      2
    );
    if (width === 1440) {
      const sizes = await page.locator('.admin-metrics-board > .admin-metrics-card').evaluateAll(
        (cards) => cards.map((card) => [card.getBoundingClientRect().width, card.getBoundingClientRect().height])
      );
      assert.ok(sizes.every(([w, h]) => Math.abs(w - sizes[0][0]) < 1 && Math.abs(h - sizes[0][1]) < 1));
    }
    assert.equal(await page.locator('#adminSignupGrowth').isVisible(), false);
    await page.locator('#adminUserActivityDetails > summary').click();
    assert.equal(await page.locator('#adminSignupGrowth').isVisible(), true);
    assert.match(await page.locator('#adminParishSignups').textContent(), /Saint A6/);
    assert.equal(await page.locator('#adminSignupGrowth button').count(), 12);
    await page.getByRole('button', { name: /November 2026/ }).focus();
    assert.match(
      await page.locator('#adminSignupGrowthReadout').textContent(),
      /November 2026 · 13 signups · 11 verified/
    );
    assert.match(
      await page.locator('#adminSignupSources').textContent(),
      /Advent email.*4 signups · 3 verified · 2 first gifts/
    );
    await page.locator('#adminStoppedGiversSummary').click();
    assert.match(await page.locator('#adminStoppedGiversList').textContent(), /<Test Giver>.*Canceled · Nov 29, 2026/);
    assert.equal(
      await page.locator('#adminStoppedGiversList li').evaluate((row) => row.scrollWidth <= row.clientWidth),
      true
    );
    assert.equal(await page.locator('#adminWorkspaceLinks').count(), 0);
    assert.equal(await page.locator('.sidebar-toolbox').evaluate((el) => el.open), false);
    await page.evaluate(() =>
      renderAdminOverviewMetrics({
        complete: true,
        weekStart: '2026-09-28T00:00:00Z',
        generatedAt: '2026-09-30T12:00:00Z',
        newRegistrations: 3,
        cancellations: 1,
        undatedCancellations: 0,
        unknownPriceSubscriptions: 0,
        monthlyRecurringCents: 23800,
        annualRecurringCents: 285600,
        activePaidSubscriptions: 2,
        totalRegistered: 4,
        tierBreakdown: [
          { id: 'starter', label: 'Give', count: 0 },
          { id: 'giving', label: 'Give +', count: 1 },
          { id: 'parish', label: 'Parish', count: 2 },
          { id: 'diocese', label: 'Cathedral / Diocese', count: 0 },
          { id: 'monastery_free', label: 'Monastery / Skete', count: 0 },
          { id: 'unassigned', label: 'Not assigned', count: 1 },
        ],
      })
    );
    assert.equal(await page.locator('#weeklySignups').textContent(), '3');
    assert.equal(await page.locator('#monthlyRecurringRevenue').textContent(), '$238.00');
    assert.equal(await page.locator('#totalParishesSignedUp').textContent(), '4');
    assert.equal(await page.locator('#adminTierChart circle').count(), 4, 'One track and three nonempty tier slices');
    assert.match(await page.locator('#adminTierLegend').textContent(), /Parish250.0%/);
    assert.match(await page.locator('#adminTierLegend').textContent(), /Not assigned125.0%/);
    assert.equal(await page.locator('#nav-overview').getAttribute('aria-current'), 'page');
    const trigger = page.locator('.admin-find-button');
    await trigger.click();
    await page.locator('#adminToolSearch').fill('billing');
    assert.equal(await page.locator('#adminFinderResults button').count(), 1);
    await page.locator('#adminToolSearch').press('Enter');
    assert.equal(await page.locator('#tab-giving').getAttribute('class'), 'tab-panel active');
    assert.equal(await page.locator('#nav-giving').getAttribute('aria-current'), 'page');
    await page.keyboard.press('Control+k');
    await page.locator('#adminToolSearch').fill('nothing-matches');
    assert.match(await page.locator('#adminFinderCount').textContent(), /No tools found/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#adminToolFinder').evaluate((el) => el.open), false);
    await trigger.click();
    await page.locator('#adminToolSearch').fill('giving impact');
    await page.locator('#adminToolSearch').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'givingImpactCard');
    assert.equal(await page.getByRole('heading', { name: 'AGAPAY Giving Impact' }).isVisible(), true);
    await trigger.click();
    await page.locator('#adminToolSearch').fill('users');
    await page.locator('#adminToolSearch').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'adminUserActivityCard');
    assert.equal(await page.locator('.admin-secondary-workspace').evaluate((el) => el.open), false);
    await trigger.click();
    await page.locator('#adminToolSearch').fill('contacts');
    await page.locator('#adminToolSearch').press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.admin-secondary-workspace').evaluate((el) => el.open), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'contactLeadsCard');
    await trigger.click();
    await page.locator('#adminToolSearch').fill('payment exceptions');
    await page.locator('#adminToolSearch').press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'paymentExceptionsCard');
    const exceptions = page.locator('#paymentExceptionsCard');
    await exceptions.getByRole('button', { name: 'Refresh' }).click();
    await exceptions.getByText('refund.updated', { exact: true }).waitFor();
    assert.equal(
      await exceptions.locator('#paymentExceptionList').getByText('Failed', { exact: true }).isVisible(),
      true
    );
    assert.equal(
      await exceptions.locator('li').evaluate((entry) => entry.scrollWidth <= entry.clientWidth),
      true,
      'Long payment references must fit the queue at the current viewport'
    );
    paymentQueueStatus = 503;
    await exceptions.getByRole('button', { name: 'Refresh' }).click();
    await exceptions.getByRole('status').filter({ hasText: 'Could not refresh' }).waitFor();
    assert.equal(await exceptions.getByText('refund.updated', { exact: true }).isVisible(), true);
    await trigger.click();
    await page.locator('#adminToolSearch').fill('support');
    await page.locator('#adminFinderResults button').click();
    assert.equal(await page.locator('#tab-support').getAttribute('class'), 'tab-panel active');
    await trigger.click();
    await page.locator('#adminFinderClose').click();
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
    await page.evaluate(() => switchTab('overview'));
    await page.locator('.admin-secondary-workspace').evaluate((el) => {
      el.open = false;
    });
    await page.locator('#diagVersion').evaluate((el) => {
      el.textContent = 'ebcf7db6fdab943ddd786bdf411eba5f3a14e6be';
    });
    assert.equal(await page.locator('#diagVersion').evaluate((el) => el.scrollWidth <= el.clientWidth), true);
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      'page must fit the viewport'
    );
    await page.screenshot({ path: `artifacts/admin-navigation-${width}.png`, fullPage: true, animations: 'disabled' });
    await page.evaluate(() => renderAdminOverviewMetrics(null));
    assert.equal(await page.locator('#weeklySignups').textContent(), '—');
    assert.match(await page.locator('#adminMetricsNote').textContent(), /unavailable/);
    assert.equal(await page.locator('#adminMetricsCard').getAttribute('aria-busy'), 'false');
    assert.equal(await page.locator('#totalParishesSignedUp').textContent(), '—');
    assert.equal(await page.locator('#adminTierLegend li').count(), 0, 'Failed refresh clears stale tier counts');
    await page.evaluate(() =>
      renderAdminTierBreakdown({ totalRegistered: 0, tierBreakdown: [{ id: 'starter', label: 'Give', count: 0 }] })
    );
    assert.equal(await page.locator('#totalParishesSignedUp').textContent(), '0');
    assert.match(await page.locator('#adminTierStatus').textContent(), /No parish registrations/);
    assert.equal(await page.locator('#adminTierChart circle').count(), 1, 'Zero registrations draw an empty track');
    assert.deepEqual(errors, []);
    await page.close();
  }
  const fullContext = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await fullContext.addInitScript(() => {
    if (!sessionStorage.getItem('adminFixtureInitialized')) {
      sessionStorage.setItem('agapay_admin_token', 'browser-admin-fixture');
      sessionStorage.setItem('adminFixtureInitialized', 'yes');
    }
  });
  const fullPage = await fullContext.newPage();
  const fullErrors = [],
    apiRequests = [],
    helperRequests = [];
  let expired = false;
  let activityUnavailable = false;
  let searchUnavailable = false;
  fullPage.on('pageerror', (error) => fullErrors.push(error.message));
  await fullPage.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.hostname !== 'admin.test') return route.abort();
    if (url.pathname.startsWith('/api/')) {
      apiRequests.push({
        path: url.pathname,
        method: request.method(),
        authorization: request.headers().authorization,
      });
      if (expired && url.pathname === '/api/admin/registrations')
        return route.fulfill({ status: 401, json: { error: 'Session expired' } });
      if (url.pathname === '/api/admin/relationships')
        return route.fulfill({ json: { parishes: [], baselineDay: '2026-10-01' } });
      if (url.searchParams.get('view') === 'search-console') {
        return route.fulfill(
          searchUnavailable
            ? { status: 503, json: { status: 'unavailable' } }
            : {
                json: {
                  status: 'ready',
                  syncedAt: '2026-12-04T18:00:00Z',
                  report: {
                    startDate: '2026-11-04',
                    endDate: '2026-12-01',
                    current: { clicks: 23, impressions: 556, ctr: 0.041, position: 6.2 },
                    previous: { clicks: 17, impressions: 489, ctr: 0.034, position: 7.2 },
                    daily: [
                      { date: '2026-11-04', clicks: 4, impressions: 28 },
                      { date: '2026-11-05', clicks: 1, impressions: 21 },
                    ],
                    pages: [{ url: 'https://agapay.app/give', clicks: 8, impressions: 92 }],
                  },
                },
              }
        );
      }
      if (url.pathname === '/api/admin/platform-summary')
        return route.fulfill({
          json: { summary: { year: 2026, monthly: [], userActivity: activityUnavailable ? null : userActivity } },
        });
      if (url.pathname === '/api/health') return route.fulfill({ json: { ok: true, version: 'fixture', checks: {} } });
      return route.fulfill({
        json: {
          ok: true,
          registrations: [],
          targets: [],
          events: [],
          summary: { year: 2026, monthly: [], totalRegistered: 0, totalVerified: 0 },
          claimed: 0,
          remaining: 20,
          limit: 20,
        },
      });
    }
    let file =
      url.pathname === '/admin'
        ? 'public/admin.html'
        : url.pathname === '/admin/login'
          ? 'public/admin/login.html'
          : 'public' + url.pathname;
    if (url.pathname === '/admin/app-accounting-and-audit.js') helperRequests.push(url.search);
    try {
      return route.fulfill({
        contentType: file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.css')
            ? 'text/css'
            : file.endsWith('.html')
              ? 'text/html'
              : 'image/png',
        body: readFileSync(file),
      });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await fullPage.goto('https://admin.test/admin');
  await fullPage.waitForFunction(() => typeof lastDataLoadedAt !== 'undefined' && lastDataLoadedAt instanceof Date);
  await fullPage.locator('#adminUserActivityDetails > summary').click();
  await fullPage.locator('#userTotalAccounts').getByText('32').waitFor();
  await fullPage.locator('[data-search-metric="impressions"] dd', { hasText: '556' }).waitFor();
  assert.match(await fullPage.locator('#adminSearchPages').textContent(), /\/give.*8 clicks/);
  searchUnavailable = true;
  await fullPage.locator('#adminSearchData > details > summary').click();
  await fullPage.getByRole('button', { name: 'Refresh reach' }).click();
  await fullPage.locator('#adminSearchStatus', { hasText: 'Showing the last loaded' }).waitFor();
  assert.equal(await fullPage.locator('[data-search-metric="impressions"] dd').textContent(), '556');
  activityUnavailable = true;
  await fullPage.getByRole('button', { name: 'Refresh activity' }).click();
  await fullPage
    .locator('#adminUserActivityStatus')
    .getByText(/unavailable/)
    .waitFor();
  assert.equal(await fullPage.locator('#userTotalAccounts').textContent(), '—');
  assert.equal(await fullPage.locator('#adminStoppedGivers').isVisible(), false);
  assert.equal(await fullPage.locator('#adminSignupCharts').isVisible(), false);
  assert.equal(helperRequests.length, 1, 'The owned Admin helper loads once on the real dashboard');
  assert.equal(
    await fullPage.evaluate(() => typeof runAdminIntegrityScan),
    'function',
    'Accounting operations are defined before startup'
  );
  assert.ok(apiRequests.some((request) => request.path === '/api/admin/registrations'));
  assert.ok(
    apiRequests
      .filter((request) => request.path.startsWith('/api/admin/'))
      .every((request) => request.authorization === 'Bearer browser-admin-fixture')
  );
  assert.ok(
    apiRequests.every((request) => request.method === 'GET'),
    'The startup regression makes no administrative writes'
  );
  assert.deepEqual(fullErrors, []);
  expired = true;
  await fullPage.evaluate(() => loadRegistrations());
  await fullPage.waitForURL('**/admin/login');
  assert.equal(
    await fullPage.evaluate(() => sessionStorage.getItem('agapay_admin_token')),
    null,
    'Expired sessions are cleared before the normal login redirect'
  );
  assert.deepEqual(fullErrors, []);
  await fullContext.close();

  console.log('PASS - Admin finder, keyboard navigation, section shortcuts, focus, and responsive layout');
} finally {
  await browser.close();
}
