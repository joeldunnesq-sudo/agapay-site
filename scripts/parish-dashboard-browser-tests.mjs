import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { openParishFixture, origin, parish } from './lib/parish-browser-fixture.mjs';
import { captureBrowserErrors } from './lib/browser-error-gate.mjs';

// Globals read inside page.evaluate callbacks, provided by the actual dashboard.
/* global currentParish, dashboardLoadPromise, loadDashboard, renderDashboard:writable,
  loadGivingSummary, loadRecurringHealth, renderQrCode, loadCommemorations,
  loadGivingHistory, renderSetupWizard, openDirectoryHousehold, loadSacramentsPanel, loadSacramentsAvailability, loadSacramentsGoogleStatus, setSacramentsDashboardTab */

const browser = await chromium.launch({ headless: true });
async function ready(page) {
  await page.waitForFunction(() => document.body.classList.contains('dashboard-ready'));
  assert.equal(await page.locator('.app').getAttribute('aria-busy'), 'false');
}
async function failed(page) {
  await page.waitForFunction(() => document.body.classList.contains('dashboard-load-failed'));
  assert.equal(await page.evaluate(() => document.body.classList.contains('dashboard-ready')), false);
  assert.equal(await page.locator('.app').getAttribute('aria-busy'), 'false');
  assert.equal(await page.locator('#dashboardBootRetry').isEnabled(), true);
  assert.equal(await page.locator('#dashboardBootRecovery').isVisible(), true);
  assert.equal(await page.evaluate(() => currentParish), null);
  await page.waitForFunction(() => dashboardLoadPromise === null);
}
async function scenario(name, response, run, apiResponses) {
  const fixture = await openParishFixture(browser, response, apiResponses);
  try {
    await run(fixture);
    fixture.assertClean();
    console.log(`PASS - ${name}`);
  } finally {
    await fixture.close();
  }
}

try {
  await scenario(
    'initial parish request starts before the app script and is consumed once',
    () => ({ parish }),
    async ({ page, open, requests }) => {
      const releaseApp = Promise.withResolvers();
      await page.route('**/parish/app.js?*', async (route) => {
        await releaseApp.promise;
        await route.fallback();
      });
      const earlyRequest = page.waitForRequest(
        (request) => new URL(request.url()).pathname === '/api/parish/dashboard/synthetic-parish'
      );
      const loading = open();
      try {
        assert.equal((await earlyRequest).headers().authorization, 'Bearer synthetic-session-token');
      } finally {
        releaseApp.resolve();
        await loading;
      }
      await ready(page);
      assert.equal(requests(), 1);
    }
  );

  await scenario(
    'an early challenge goes through the normal authenticated request path',
    (count) => (count === 1 ? { status: 428, body: { code: 'mfa_step_up_required' } } : { parish }),
    async ({ page, open, requests }) => {
      await open();
      await ready(page);
      assert.equal(requests(), 2);
    }
  );

  for (const width of [1440, 393]) {
    let importPosts = 0;
    const row = { rowNumber: 1, name: 'Alex Example', status: 'imported', emailStatus: 'not_requested' };
    const batch = {
      id: 'fixture-batch',
      filename: 'directory.csv',
      hasPending: false,
      rows: [row],
      summary: { imported: 1, ready: 0, skipped: 0, invalid: 0, sent: 0, failed: 0, uncertain: 0 },
    };
    await scenario(
      `Directory Import loads on demand, retries once, and completes a CSV import at ${width}px`,
      () => ({
        parish: {
          ...parish,
          subscriptionTier: 'parish',
          entitlements: { modules: { directory: { included: true, enabled: true } } },
        },
      }),
      async ({ page, open }) => {
        await page.setViewportSize({ width, height: 900 });
        const requests = [];
        let scriptAttempts = 0;
        let stylesheetAttempts = 0;
        page.on('request', (request) => requests.push(new URL(request.url()).pathname));
        await page.route('**/parish/directory-import.js?*', (route) =>
          ++scriptAttempts === 1 ? route.abort('failed') : route.fallback()
        );
        await page.route('**/parish/directory.css?*', (route) =>
          ++stylesheetAttempts === 1 ? route.abort('failed') : route.fallback()
        );
        await open();
        await ready(page);
        assert.ok(
          !requests.some((path) => path.startsWith('/parish/features/accounting/') && !path.endsWith('/activation.js'))
        );
        assert.equal(stylesheetAttempts, 0, 'Giving does not download the Directory stylesheet');
        assert.ok(!requests.includes('/parish/features/directory.js'), 'Giving skips the Directory controller');
        const queue = page.locator('#directoryReviewReminder button');
        await page.locator('#parishAttentionBanner summary').click();
        await queue.click();
        await page.getByText('This section could not load. Select it again to retry.').waitFor();
        assert.ok(await page.locator('#tab-giving').evaluate((panel) => panel.classList.contains('active')));
        await queue.click();
        const reviews = page.locator('#directoryTabReviews');
        await reviews.waitFor();
        assert.equal(await reviews.getAttribute('aria-selected'), 'true');
        assert.equal(await reviews.evaluate((tab) => document.activeElement === tab), true);
        assert.equal(stylesheetAttempts, 2);
        assert.equal(requests.filter((path) => path === '/parish/features/directory.js').length, 1);
        await page.locator('#directoryTabHouseholds').click();
        const button = page.getByRole('button', { name: 'Import directory', exact: true }).first();
        await button.waitFor();
        assert.ok(!requests.some((path) => path.startsWith('/parish/directory-import')));

        await button.click();
        await page.getByText('Directory Import could not open. Select Import directory to try again.').waitFor();
        await button.evaluate((element) => {
          element.click();
          element.click();
        });
        const dialog = page.getByRole('dialog', { name: 'Import your directory' });
        await dialog.getByText('Choose a file or open a recent import.').waitFor();
        assert.equal(scriptAttempts, 2, 'rapid double click must share one retry');
        assert.equal(requests.filter((path) => path === '/parish/directory-import.css').length, 1);

        await dialog.locator('#dirImportFile').setInputFiles({
          name: 'directory.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from('Full name,Household\nAlex Example,Example Household\n'),
        });
        await dialog.getByRole('button', { name: 'Review import', exact: true }).click();
        await dialog.locator('#dirImportConfirm').check();
        await dialog.getByRole('button', { name: 'Import reviewed contacts' }).click();
        await dialog.getByText(/Processing finished/).waitFor();
        assert.equal(importPosts, 1);
        await dialog.getByRole('button', { name: 'Close directory import' }).click();
        await page.getByRole('button', { name: 'Import directory', exact: true }).first().click();
        await dialog.waitFor();
        assert.equal(scriptAttempts, 2, 'reopening must reuse loaded assets');
        await dialog.getByRole('button', { name: 'Close directory import' }).click();
        const stylesheetAllowed = Promise.withResolvers();
        await page.route('**/parish/koinonia.css?*', async (route) => {
          await stylesheetAllowed.promise;
          return route.fallback();
        });
        const stylesheetStarted = page.waitForRequest('**/parish/koinonia.css?*');
        const pendingTab = page.evaluate(() => window.switchTab('communications'));
        try {
          await stylesheetStarted;
          await page.evaluate(() => window.switchTab('giving'));
        } finally {
          stylesheetAllowed.resolve();
          await pendingTab;
        }
        assert.ok(await page.locator('#tab-giving').evaluate((panel) => panel.classList.contains('active')));
      },
      {
        '/directory/admin/settings': { body: { settings: {} } },
        '/directory/admin/dashboard': { body: { dashboard: {} } },
        '/directory/admin/queue': { body: { awaitingReview: 1, items: [] } },
        '/directory/admin/people': { body: { items: [] } },
        '/directory/admin/households': { body: { items: [] } },
        '/directory/admin/skills/listings': { body: { skills: { listings: [] } } },
        '/directory/admin/maintenance': { body: { maintenance: {} } },
        '/directory/admin/print/directory': { body: {} },
        '/directory/admin/imports': (request) => {
          if (request.method() === 'GET') return { body: { imports: [] } };
          importPosts++;
          assert.equal(request.postDataJSON().rows[0].name, 'Alex Example');
          assert.equal(request.postDataJSON().sendInvitations, false);
          return { body: { batch } };
        },
        '/directory/admin/imports/preview': {
          body: {
            preview: {
              hash: 'fixture-preview',
              summary: { ready: 1, skipped: 0, invalid: 0, invitations: 0 },
              rows: [{ rowNumber: 1, data: { name: 'Alex Example', household: 'Example Household' } }],
            },
          },
        },
        '/directory/admin/imports/fixture-batch/process': { body: { batch } },
      }
    );
  }

  for (const width of [1440, 393]) {
    const requests = [];
    await scenario(
      'Commerce selects products and refreshes ranges through its own controls at ' + width + 'px',
      () => ({
        parish: {
          ...parish,
          subscriptionTier: 'parish',
          bookstoreEnabled: true,
          entitlements: { modules: { bookstore: { included: true }, commerceSuite: { included: true } } },
        },
      }),
      async ({ page, open }) => {
        await page.setViewportSize({ width, height: 900 });
        page.on('request', (request) => requests.push(new URL(request.url()).pathname));
        await open();
        await ready(page);
        await page.locator('#parishAttentionBanner summary').click();
        await page.getByRole('button', { name: /Inventory exceptions/ }).waitFor();
        assert.equal(await page.locator('#parishAttentionCount').textContent(), '1');
        assert.equal(await page.getByText('Orders ready to fulfill').count(), 0);
        assert.ok(!requests.includes('/parish/commerce-refresh.css'));
        assert.ok(!requests.some((path) => path.includes('/parish/features/commerce')));
        let attempts = 0;
        await page.route('**/parish/features/commerce.js?*', (route) =>
          ++attempts === 1 ? route.abort('failed') : route.fallback()
        );
        await page.evaluate(() => window.switchTab('commerce'));
        await page.getByText('This section could not load. Select it again to retry.').waitFor();
        assert.ok(await page.locator('#tab-giving.active').isVisible());
        await page.evaluate(() => window.switchTab('commerce'));
        await page.getByText('No Commerce sales yet').waitFor();
        assert.equal(attempts, 2);
        assert.equal(requests.filter((path) => path === '/parish/commerce-refresh.css').length, 1);
        assert.equal(
          await page.evaluate(() =>
            ['switchCommerceProduct', 'setCommerceOverviewRange', 'refreshCommerceOverview'].some(
              (name) => name in window
            )
          ),
          false
        );
        const rangeRequest = page.waitForRequest((request) => request.url().includes('/bookstore/sales?range=30d'));
        await page.locator('[data-commerce-range="30d"]').click();
        await rangeRequest;
        await page.getByRole('button', { name: 'View events' }).click();
        await page.locator('[data-commerce-panel="events"]').waitFor();
        await page.getByText('Payment QR code', { exact: true }).click();
        await page.locator('[data-offering-qr] svg[aria-label="Payment QR code"]').waitFor();
        assert.equal(requests.filter((path) => path === '/vendor/qrcode.js').length, 1);
        await page.getByRole('tab', { name: 'Meals' }).click();
        await page.locator('[data-commerce-panel="meals"]').waitFor();
        await page.getByRole('tab', { name: 'Overview' }).click();
        const refresh = page.waitForRequest((request) => request.url().includes('/bookstore/products'));
        await page.getByRole('button', { name: 'Refresh Commerce overview' }).click();
        await refresh;
      },
      {
        '/bookstore/products': { body: { products: [] } },
        '/bookstore/products/low-stock': { body: { products: [] } },
        '/bookstore/count-sessions': { body: { sessions: [] } },
        '/bookstore/starter-catalog': { body: { catalog: [] } },
        '/bookstore/sales': (request) => ({
          body: new URL(request.url()).searchParams.has('summary')
            ? { ready: 7, inventory: 1 }
            : { kpis: {}, orders: [] },
        }),
        '/events': {
          body: {
            items: [
              {
                id: 'fixture-event',
                variantId: 'synthetic-event',
                name: 'Synthetic parish event',
                status: 'active',
                priceCents: 1200,
              },
            ],
          },
        },
        '/events/sales': { body: { kpis: {}, orders: [] } },
      }
    );
  }

  await scenario(
    'Give parishes see the Parish Life plan requirement and have no week view',
    () => ({ parish: { ...parish, parishLifeAvailable: true } }),
    async ({ page, open }) => {
      await open();
      await ready(page);
      assert.ok(await page.locator('#tab-giving').isVisible());
      assert.ok(await page.locator('#nav-home').isHidden());
      await page.locator('#sidebarPlanTools').click();
      await page.locator('#nav-communications').click();
      await page.locator('#communicationsPaywall').waitFor({ state: 'visible' });
      assert.equal(await page.getByRole('button', { name: 'This Week', exact: true }).count(), 0);
    }
  );

  for (const width of [1440, 390]) {
    let videoRequests = 0;
    let announcementRequests = 0;
    await scenario(
      `Giving Overview opens first for live parishes with tasks, and Parish Life retries its failed feed at ${width}px`,
      () => ({
        parish: {
          ...parish,
          subscriptionTier: 'giving',
          subscriptionTierLabel: 'Give +',
          givingStatus: 'active',
          onboarding: { enabled: true, state: 'LIVE', blockers: [] },
          parishLifeAvailable: true,
          communicationsEnabled: true,
          entitlements: { modules: { communications: { included: true } } },
        },
      }),
      async ({ page, open }) => {
        await page.setViewportSize({ width, height: 900 });
        await open();
        await ready(page);
        await page.locator('#tab-giving.active').waitFor();
        const mobile = width === 390;
        const overview = page.locator(mobile ? '[data-section-shortcut="giving"]' : '#nav-giving');
        assert.equal(await overview.getAttribute('aria-current'), 'page');
        assert.equal(
          await page.locator('#nav-home, #tab-home, [data-nav-tab="home"], [data-section-shortcut="home"]').count(),
          0
        );
        await page.goto(origin + '/parish/dashboard?tab=home');
        await ready(page);
        await page.locator('#tab-giving.active').waitFor();
        const tasks = page.locator('#tab-giving #parishAttentionBanner');
        await tasks.locator('summary').click();
        await tasks.getByRole('button', { name: /Prayer requests to review/ }).waitFor();
        if (mobile) await page.locator('#openParishSections').click();
        await page
          .locator(mobile ? '#parishSectionsDialog [data-nav-tab="communications"]' : '#nav-communications')
          .click();
        await page.getByRole('button', { name: 'Ministries', exact: true }).click();
        await page.locator('#parishWeekPanel').getByText('Divine Liturgy').waitFor();
        await page
          .getByRole('navigation', { name: 'Parish Life workspace' })
          .getByRole('button', { name: 'Overview', exact: true })
          .click();
        const announcement = page.locator('#koinoniaRecentContent').getByText('Coffee hour reminder', { exact: true });
        await announcement.waitFor();
        const retry = page.getByRole('button', { name: 'Retry video', exact: true });
        await retry.click();
        await retry.waitFor({ state: 'hidden' });
        assert.equal(videoRequests, 2);
        assert.equal(announcementRequests, 1);
        assert.ok(await announcement.isVisible());
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      },
      {
        '/communications': () => {
          announcementRequests++;
          return { body: { announcements: [{ id: 'reminder', title: 'Coffee hour reminder', status: 'published' }] } };
        },
        '/communications/teaching': { body: { posts: [] } },
        '/communications/video': () =>
          ++videoRequests === 1 ? { status: 503, body: { error: 'Unavailable' } } : { body: { videos: [] } },
        '/communications/blog': { body: {} },
        '/prayer-requests': { body: { awaitingReview: 2 } },
        '/this-week': {
          body: {
            today: '2026-11-27',
            weekStart: '2026-11-23',
            weekEnd: '2026-11-29',
            timeZone: 'America/Chicago',
            calendarState: 'connected',
            signupsEnabled: false,
            serving: [],
            events: [
              {
                id: 'liturgy',
                title: 'Divine Liturgy',
                kind: 'calendar',
                day: '2026-11-29',
                startsAt: '2026-11-29T15:00:00Z',
              },
            ],
          },
        },
      }
    );
  }

  await scenario(
    'parish week dashboard filters dates and navigates weeks on desktop and mobile',
    () => ({
      parish: {
        ...parish,
        subscriptionTier: 'giving',
        subscriptionTierLabel: 'Give +',
        parishLifeAvailable: true,
        communicationsEnabled: true,
        signupsEnabled: true,
        entitlements: { modules: { communications: { included: true } } },
      },
    }),
    async ({ page, open }) => {
      await open();
      await ready(page);
      await page.locator('#nav-communications').click();
      const weekTab = page.getByRole('button', { name: 'This Week', exact: true });
      await page.getByRole('button', { name: 'Ministries', exact: true }).click();
      const agenda = page.locator('.parish-week-agenda');
      const serving = page.locator('.parish-week-serving');
      await agenda.getByText('Choir rehearsal').waitFor();
      assert.equal(await weekTab.getAttribute('aria-pressed'), 'true');
      assert.equal(await agenda.getByText('Divine Liturgy').isVisible(), true);
      assert.equal(await serving.getByText('1 coverage request').isVisible(), true);
      assert.equal(
        await serving.getByRole('link', { name: 'Signup', exact: true }).getAttribute('href'),
        '/myagapay/signups?sheet=liturgy'
      );
      assert.equal(
        await serving.getByRole('link', { name: 'Manage signup' }).getAttribute('href'),
        '/myagapay/groups?group=readers&signup=liturgy'
      );
      await page.getByRole('button', { name: /Sunday, November 29/ }).click();
      assert.equal(await agenda.getByText('Choir rehearsal').count(), 0);
      assert.equal(await agenda.getByRole('heading', { name: 'Sunday agenda' }).isVisible(), true);
      await page.reload();
      await ready(page);
      await agenda.getByRole('heading', { name: 'Sunday agenda' }).waitFor();
      assert.match(page.url(), /day=2026-11-29/);
      await page.getByRole('button', { name: 'Full week' }).click();
      assert.equal(await agenda.getByText('Choir rehearsal').isVisible(), true);
      const previous = page.getByRole('button', { name: 'Previous week' });
      await previous.click();
      await agenda.getByText('There are no scheduled events in this view.').waitFor();
      assert.equal(await previous.evaluate((element) => element === document.activeElement), true);
      await page.getByRole('button', { name: 'Current week' }).click();
      await agenda.getByText('Choir rehearsal').waitFor();
      await page.getByRole('button', { name: 'Teams', exact: true }).click();
      await page.getByRole('heading', { name: 'Ministry teams' }).waitFor();
      assert.equal(await agenda.isVisible(), false);
      await weekTab.click();
      await agenda.getByText('Choir rehearsal').waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('#openParishSections').click();
      const mobileNav = page.locator('.mobile-tabbar [data-nav-tab="communications"]');
      assert.equal(await mobileNav.locator('svg[aria-hidden="true"]').count(), 1);
      await mobileNav.click();
      await agenda.getByText('Divine Liturgy').waitFor();
      assert.equal(await weekTab.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.topbar').isVisible(), false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const coverageBox = await serving.boundingBox();
      const agendaBox = await agenda.boundingBox();
      assert.ok(coverageBox && agendaBox && coverageBox.y < agendaBox.y, 'Coverage precedes the agenda on mobile');
      const bounds = await page.locator('#parishWeekPanel').boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    },
    {
      '/communications': { body: { announcements: [] } },
      '/communications/teaching': { body: { posts: [] } },
      '/communications/video': { body: { videos: [] } },
      '/communications/blog': { body: {} },
      '/directory/admin/ministries': { body: { ministries: [] } },
      '/this-week': (request) => {
        assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
        const week = new URL(request.url()).searchParams.get('week');
        const body = {
          today: '2026-11-27',
          timeZone: 'America/Chicago',
          calendarState: 'connected',
          signupsEnabled: true,
        };
        if (week && week !== '2026-11-23') {
          assert.equal(week, '2026-11-16');
          return { body: { ...body, weekStart: week, weekEnd: '2026-11-22', events: [], serving: [] } };
        }
        return {
          body: {
            ...body,
            weekStart: '2026-11-23',
            weekEnd: '2026-11-29',
            events: [
              {
                id: '1',
                title: 'Choir rehearsal',
                startsAt: '2026-11-27T23:00:00Z',
                day: '2026-11-27',
                kind: 'ministry',
                ministry: 'Choir',
                href: '/myagapay/groups?group=choir',
              },
              {
                id: '2',
                title: 'Divine Liturgy',
                startsAt: '2026-11-29T15:00:00Z',
                day: '2026-11-29',
                kind: 'calendar',
              },
            ],
            serving: [
              {
                id: '1',
                title: 'Liturgy',
                label: 'Epistle reader',
                ministry: 'Readers',
                day: '2026-11-29',
                startsAt: '2026-11-29T15:00:00Z',
                needed: 2,
                confirmed: 1,
                open: 1,
                coverage: 1,
                href: '/myagapay/signups?sheet=liturgy',
                manageHref: '/myagapay/groups?group=readers&signup=liturgy',
              },
            ],
          },
        };
      },
    }
  );

  let demoStatus = 'not_started';
  const simulatedCheckoutUrl = origin + '/synthetic-stripe-checkout';
  await scenario(
    'Settings logo upgrade selects Give +, church-calendar dates convert, and the demo returns to refreshed setup',
    () => ({
      parish: {
        ...parish,
        subscriptionTiers: [
          { id: 'starter', label: 'Give', monthlyCents: 0 },
          { id: 'giving', label: 'Give +', monthlyCents: 1900 },
        ],
        subscriptionStatus: demoStatus,
        subscriptionIntroDemoEligible: demoStatus !== 'trialing',
        liturgicalCalendar: 'julian',
        setup: { billingActive: demoStatus === 'trialing', stripeConnected: false },
        onboarding: {
          ...parish.onboarding,
          blockers: [{ key: demoStatus === 'trialing' ? 'stripeConnected' : 'subscription' }],
        },
      },
    }),
    async (fixture) => {
      await fixture.open();
      await fixture.page.locator('#nav-settings').click();
      assert.equal(await fixture.page.locator('#settings-profile').isVisible(), true);
      await fixture.page.getByRole('button', { name: 'Upgrade to Give +', exact: true }).click();
      assert.equal(await fixture.page.locator('#settings-billing').isVisible(), true);
      assert.equal(await fixture.page.locator('#subscriptionTierUpgrade').inputValue(), 'giving');
      assert.equal(
        await fixture.page.locator('#subscriptionTierUpgrade').evaluate((el) => el === document.activeElement),
        true
      );
      await fixture.page.locator('[data-settings-section="profile"]').click();
      await fixture.page.locator('#patronalFeastName').fill('St. Catherine');
      await fixture.page.locator('#patronalFeastMonth').selectOption('11');
      await fixture.page.locator('#patronalFeastDay').selectOption('25');
      assert.match(await fixture.page.locator('#patronalFeastPreview').textContent(), /December 8/);
      const payload = await fixture.page.evaluate(() => window.payload());
      assert.equal(payload.patronalFeastDate, '12-08');
      assert.equal(payload.patronalFeastChurchDate, '11-25');
      await fixture.page.locator('#settingsLiturgicalCalendar').selectOption('gregorian');
      assert.match(await fixture.page.locator('#patronalFeastPreview').textContent(), /November 25/);
      assert.equal(await fixture.page.evaluate(() => window.payload().patronalFeastDate), '11-25');
      await fixture.page.route(simulatedCheckoutUrl, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<a href="/parish/dashboard?subscription_return=synthetic">Return from Stripe</a>',
        })
      );
      await fixture.page.locator('[data-settings-section="billing"]').click();
      await fixture.page.getByRole('button', { name: 'Start free 30-day demo', exact: true }).click();
      await fixture.page.waitForURL(simulatedCheckoutUrl);
      await fixture.page.getByRole('link', { name: 'Return from Stripe' }).click();
      await fixture.page.waitForURL(origin + '/parish/dashboard');
      await ready(fixture.page);
      await fixture.page
        .locator('#setupWizardPane')
        .getByRole('button', { name: 'Connect Stripe', exact: true })
        .waitFor();
      assert.equal(demoStatus, 'trialing');
      assert.equal(fixture.context.pages().length, 1);
    },
    {
      '/subscription-checkout': (request) => {
        assert.equal(request.postDataJSON().subscriptionTier, 'giving');
        demoStatus = 'trial_checkout_created';
        return { body: { checkoutUrl: simulatedCheckoutUrl } };
      },
      '/subscription-refresh': () => {
        assert.equal(demoStatus, 'trial_checkout_created');
        demoStatus = 'trialing';
        return { body: { subscriptionStatus: 'trialing' } };
      },
    }
  );
  // Prove the gate fails on both thrown callbacks and unhandled rejections.
  for (const rejection of [false, true]) {
    const probe = await browser.newPage();
    try {
      const gate = captureBrowserErrors(probe);
      const observed = probe.waitForEvent('pageerror');
      await probe.evaluate((reject) => {
        if (reject) void Promise.reject(new Error('Synthetic unhandled rejection'));
        else
          setTimeout(() => {
            throw new Error('Synthetic callback failure');
          }, 0);
      }, rejection);
      await observed;
      assert.throws(() => gate.assertClean(), /Uncaught browser errors/);
    } finally {
      await probe.close();
    }
  }
  console.log('PASS - browser gate fails on uncaught exceptions and unhandled rejections');

  await scenario(
    'real dashboard boot, delayed background work, and rendered onboarding states',
    undefined,
    async (fixture) => {
      const { page } = fixture;
      const subscriptionHelperRequests = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/parish/app-subscriptions-and-settlement.js')
          subscriptionHelperRequests.push(request.url());
      });
      const historyLoaded = page.waitForResponse((response) => response.url().endsWith('/giving-history'));
      await fixture.open();
      await ready(page);
      await historyLoaded;
      await page.evaluate(async () => {
        await Promise.all([
          loadGivingSummary(),
          loadRecurringHealth(),
          renderQrCode(),
          loadCommemorations(),
          loadGivingHistory(),
        ]);
      });
      assert.equal(
        subscriptionHelperRequests.length,
        1,
        'The declaration-only subscription helper loads once on the Parish dashboard'
      );
      assert.equal(
        await page.evaluate(() => typeof window.parishTierDefinition),
        'function',
        'Classic subscription handlers must be ready at dashboard startup'
      );
      assert.equal(await page.locator('#sidebarParishName').textContent(), parish.parishName);
      assert.equal(fixture.diagnostics.length, 0, 'healthy loading should produce no diagnostic errors');
      const pane = page.locator('#setupWizardPane');
      const cases = [
        [{ blockers: [{ key: 'subscription' }] }, 'Choose your AGAPAY plan', 'Choose plan'],
        [
          { blockers: [{ key: 'stripeConnected' }], stripe: { connected: false } },
          'Connect the parish Stripe account',
          'Connect Stripe',
        ],
        [
          { blockers: [{ key: 'stripeReady' }], stripe: { connected: true } },
          'Finish connecting Stripe',
          'Check Stripe status',
        ],
        [
          { blockers: [{ key: 'stripeReady' }], stripe: { connected: true, verificationPending: true } },
          'Stripe setup is complete',
          'Check Stripe status',
        ],
        [{ blockers: [{ key: 'givingConfiguration' }] }, 'Review the giving setup', 'Review giving setup'],
        [{ blockers: [{ key: 'internal' }] }, 'Next step: AGAPAY review', 'Check for updates'],
        [{ blockers: [], canGoLive: true }, 'Review and launch', 'Go Live'],
      ];
      for (const [changes, text, button] of cases) {
        await page.evaluate((workflow) => {
          currentParish.onboarding = { enabled: true, state: 'SETUP', ...workflow };
          renderSetupWizard();
        }, changes);
        assert.ok((await pane.textContent()).includes(text));
        assert.equal(await pane.locator('.parish-setup-stage').count(), 3);
        if (button) assert.equal(await pane.getByRole('button', { name: button, exact: true }).count(), 1);
        assert.equal(await pane.locator('#treasurerSignoff').count(), changes.canGoLive ? 1 : 0);
        if (changes.stripe?.verificationPending) {
          assert.ok((await pane.textContent()).includes('Verification is pending'));
          assert.equal(await pane.getByRole('button', { name: 'Continue Stripe setup', exact: true }).count(), 0);
          assert.ok(!(await pane.textContent()).includes('Finish connecting Stripe'));
          assert.equal(await pane.getByRole('button', { name: 'Go Live', exact: true }).count(), 0);
        }
      }
      assert.equal(await pane.locator('.treasurer-affirmation').count(), 8);
      await page.evaluate(() => {
        currentParish.onboarding.summary = { organization: { publicName: '<img src=x onerror=alert(1)>' } };
        renderSetupWizard();
      });
      assert.equal(await pane.locator('img').count(), 0, 'signoff text must not become executable markup');
      assert.ok((await pane.textContent()).includes('<img src=x onerror=alert(1)>'));
      await page.evaluate(() => {
        currentParish.onboarding = { enabled: true, state: 'LIVE' };
        renderSetupWizard();
      });
      const sharing = pane.getByRole('region', { name: 'Giving is live' });
      await sharing.getByRole('button', { name: 'Copy giving link', exact: true }).waitFor();
      assert.equal(await pane.locator('.parish-setup-stages, #treasurerSignoff').count(), 0);
      await page.evaluate(() => {
        currentParish.onboarding.steps = [{ key: 'credential', passed: false }];
        renderSetupWizard();
      });
      assert.ok((await pane.textContent()).includes('Treasurer access needs one final step'));
      assert.equal(await sharing.isVisible(), true);
    }
  );

  for (const [name, response] of [
    ['HTTP failure', { status: 503, body: { error: 'donor@example.test Bearer secret-token' } }],
    ['expired session with an HTML response', { status: 401, raw: 'secret-token' }],
    ['network interruption', { abort: true }],
    ['malformed JSON', { raw: 'secret-token invalid JSON' }],
    ['missing parish data', { body: {} }],
  ]) {
    await scenario(
      `${name}: safe error, released controls, successful retry`,
      (count) => (count === 1 ? response : { parish }),
      async (fixture) => {
        const { page } = fixture;
        await fixture.open();
        await failed(page);
        const message = await page.locator('#dashboardBootMessage').textContent();
        assert.match(message, response.status === 401 ? /Please sign in again/ : /Please try again/);
        assert.doesNotMatch(message + fixture.diagnostics.join(''), /donor@example\.test|secret-token/);
        assert.equal(fixture.diagnostics.length, 1);
        assert.ok(fixture.diagnostics[0].includes('/parish/dashboard-runtime.js:'));
        await page.locator('#dashboardBootRetry').click();
        await ready(page);
        assert.equal(await page.locator('#dashboardBootRetry').isHidden(), true);
        assert.equal(fixture.requests(), 2);
      }
    );
  }

  await scenario(
    'refresh failures preserve the existing parish and unsaved form before a successful retry',
    (count, request) =>
      request.method() === 'PATCH'
        ? { body: { ok: true, parish: { ...parish, ...request.postDataJSON() } } }
        : count === 2
          ? { status: 503, body: {} }
          : { parish },
    async (fixture) => {
      const { page } = fixture;
      await fixture.open();
      await ready(page);
      await page.locator('#nav-settings').click();
      await page.locator('#parishName').fill('Unsaved draft');
      await page.evaluate(() => loadDashboard(document.getElementById('loadBtn')));
      assert.equal(await page.locator('#parishName').inputValue(), 'Unsaved draft');
      assert.equal(await page.evaluate(() => document.body.classList.contains('dashboard-refreshing')), false);
      await ready(page);
      await page.evaluate(() => loadDashboard());
      assert.equal(await page.locator('#parishName').inputValue(), 'Unsaved draft');
      await page.waitForFunction(() => document.getElementById('settingsAutosaveText').textContent === 'Saved');
      assert.equal(fixture.requests(), 3);
    }
  );

  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await scenario(
    'concurrent loads share one request; a render failure cannot strand the next boot',
    (count) => (count === 1 ? held : { parish }),
    async (fixture) => {
      const { page } = fixture;
      await fixture.open();
      await page.waitForFunction(() => dashboardLoadPromise !== null);
      assert.equal(await page.locator('.app').getAttribute('aria-busy'), 'true');
      assert.equal(await page.evaluate(() => document.body.classList.contains('dashboard-ready')), false);
      await page.evaluate(() => {
        void loadDashboard();
        void loadDashboard();
        window.originalRenderDashboard = renderDashboard;
        renderDashboard = () => {
          throw new TypeError('Synthetic render failure');
        };
      });
      assert.equal(fixture.requests(), 1);
      release({ parish });
      await failed(page);
      await page.evaluate(() => {
        renderDashboard = window.originalRenderDashboard;
      });
      await page.locator('#dashboardBootRetry').click();
      await ready(page);
      assert.equal(fixture.requests(), 2);
    }
  );

  await scenario(
    'quiet billing and Stripe refresh failures retain diagnostics without exposing server text',
    () => ({ parish: { ...parish, subscriptionStatus: 'checkout_created', stripeAccountStatus: 'not_started' } }),
    async (fixture) => {
      const billing = fixture.page.waitForEvent('console', (message) => message.text().includes('billing.refresh'));
      const stripe = fixture.page.waitForEvent('console', (message) => message.text().includes('stripe.refresh'));
      await fixture.open();
      await ready(fixture.page);
      await Promise.all([billing, stripe]);
      assert.equal(fixture.diagnostics.length, 2);
      assert.ok(fixture.diagnostics.some((entry) => entry.includes('billing.refresh')));
      assert.ok(fixture.diagnostics.some((entry) => entry.includes('stripe.refresh')));
      assert.doesNotMatch(
        fixture.diagnostics.join('') + (await fixture.page.locator('body').textContent()),
        /secret-token/
      );
    },
    {
      '/subscription-refresh': { status: 503, body: { error: 'secret-token' } },
      '/stripe-refresh': { status: 503, body: { error: 'secret-token' } },
    }
  );
  {
    const status = Promise.withResolvers();
    await scenario(
      'ordinary startup renders before billing and Library status and applies their later results',
      () => ({
        parish: {
          ...parish,
          subscriptionStatus: 'checkout_created',
          entitlements: { modules: { library: { included: true } } },
        },
      }),
      async ({ page, open }) => {
        try {
          await open();
          await ready(page);
          assert.equal(await page.evaluate(() => currentParish.subscriptionStatus), 'checkout_created');
          assert.equal(await page.locator('#sidebarParishName').textContent(), parish.parishName);
        } finally {
          status.resolve();
        }
        await page.waitForFunction(() => currentParish.subscriptionStatus === 'active' && currentParish.libraryEnabled);
      },
      {
        '/subscription-refresh': async () => {
          await status.promise;
          return { body: { subscriptionStatus: 'active' } };
        },
        '/library/settings': async () => {
          await status.promise;
          return { body: { settings: { enabled: true } } };
        },
      }
    );
  }
  await scenario(
    'a Bookstore request opens Commerce from the parish dashboard',
    () => ({ parish, featureRequests: [{ featureId: 'bookstore', count: 1 }] }),
    async ({ page, open }) => {
      await open();
      await ready(page);
      const notice = page.locator('#parishFeatureRequestDialog');
      await notice.getByText('One parishioner asked you to enable Bookstore checkout.').waitFor();
      await notice.getByRole('button', { name: 'Open Commerce' }).click();
      await notice.waitFor({ state: 'hidden' });
      await page.locator('#tab-bookstore.active').waitFor();
    }
  );
  await scenario(
    'typed Directory retains escaped household browsing, staff privacy labels and household access details',
    () => ({
      parish: {
        ...parish,
        subscriptionTier: 'parish',
        directoryEnabled: false,
        entitlements: { modules: { directory: { included: true } } },
      },
      featureRequests: [{ featureId: 'directory', count: 1 }],
    }),
    async (fixture) => {
      await fixture.open();
      await ready(fixture.page);
      const notice = fixture.page.locator('#parishFeatureRequestDialog');
      await notice.waitFor({ state: 'visible' });
      assert.match(await notice.innerText(), /One parishioner asked you to enable the parish Directory/);
      await notice.getByRole('button', { name: 'Open Parish Directory' }).click();
      await notice.waitFor({ state: 'hidden' });
      await fixture.page.locator('#tab-directory.active').waitFor();
      const rows = fixture.page.locator('#directoryBrowseList');
      await rows.getByText('<Fixture Family>', { exact: true }).waitFor();
      assert.ok((await rows.innerText()).includes('<Fixture Family>'));
      assert.equal(await rows.locator('script').count(), 0);
      assert.ok((await rows.innerText()).includes('staff@example.test'));
      assert.equal(await rows.locator('[title="Private from parishioners"]').count(), 2);
      await fixture.page.evaluate(() => openDirectoryHousehold('fixture-household'));
      const detail = fixture.page.locator('#directoryRecordDetail');
      assert.ok((await detail.innerText()).includes('Account connected'));
      assert.ok((await detail.innerText()).includes('Parish Life allowed'));
      await detail.getByText('Family directory information', { exact: true }).click();
      assert.ok((await detail.innerText()).includes('Street private'));
    },
    {
      '/directory/admin/settings': {
        body: { settings: { directoryEnabled: true, ordinaryMemberAccessEnabled: true } },
      },
      '/directory/admin/dashboard': { body: { dashboard: { metrics: {} } } },
      '/directory/admin/queue': { body: { items: [] } },
      '/directory/admin/people': { body: { people: [] } },
      '/directory/admin/households': {
        body: {
          households: [
            {
              id: 'fixture-household',
              displayName: '<Fixture Family>',
              staffContact: {
                email: { value: 'staff@example.test', visibility: 'private' },
                phone: { value: '555-0100', visibility: 'private' },
                address: { city: 'Town', visibility: 'directory_members' },
              },
            },
          ],
        },
      },
      '/directory/admin/skills/listings': { body: { skills: { listings: [] } } },
      '/directory/admin/maintenance': { body: { maintenance: {} } },
      '/directory/admin/print/directory': { body: { print: { households: [] } } },
      '/directory/admin/households/fixture-household': {
        body: {
          household: {
            household: { id: 'fixture-household', displayName: '<Fixture Family>' },
            verification: { status: 'current' },
            members: [{ id: 'adult', preferredName: 'Fixture Adult', accountLinked: true, parishConnected: true }],
            contacts: [],
            addresses: [{ line1: 'Street private', visibility: 'private' }],
            administrators: [],
            notes: [],
          },
        },
      },
    }
  );
  await scenario(
    'typed Sacraments retains requests, private preparation links, availability and Google Calendar display',
    () => ({
      parish: {
        ...parish,
        subscriptionTier: 'parish',
        sacramentsEnabled: true,
        sacramentPriests: [
          { name: 'Fixture Priest', email: 'priest@example.test', serviceTypes: ['baptism'], customServices: [] },
        ],
      },
    }),
    async (fixture) => {
      await fixture.page.goto(`${origin}/parish/dashboard?googleCalendar=connected`);
      await ready(fixture.page);
      await fixture.page.waitForURL('**/parish/dashboard?tab=sacraments');
      assert.ok(await fixture.page.locator('#tab-sacraments.active').isVisible());
      await fixture.page.evaluate(async () => {
        await loadSacramentsPanel(true);
        await loadSacramentsAvailability(true);
        await loadSacramentsGoogleStatus(true);
        setSacramentsDashboardTab('requests');
      });
      const pane = fixture.page.locator('#sacramentsPane');
      assert.ok((await pane.innerText()).includes('<Fixture Participant>'));
      assert.ok((await pane.innerText()).includes('Needs a response'));
      assert.equal(await pane.locator('script').count(), 0);
      assert.equal(await pane.locator('a[href$="/fixture-request/preparation/documents/fixture-document"]').count(), 1);
      await fixture.page.evaluate(() => setSacramentsDashboardTab('calendar'));
      assert.ok((await pane.innerText()).includes('Calendar connected'));
      await fixture.page.evaluate(() => setSacramentsDashboardTab('availability'));
      assert.ok((await pane.innerText()).includes('Open booking windows'));
    },
    {
      '/sacraments': {
        body: {
          requests: [
            {
              id: 'fixture-request',
              sacramentType: 'baptism',
              status: 'requested',
              createdAt: '2020-01-01',
              participantNames: '<Fixture Participant>',
              donorEmail: 'member@example.test',
              preparation: {
                items: [
                  {
                    id: 'step',
                    status: 'pending',
                    title: 'Preparation',
                    documents: [{ id: 'fixture-document', displayName: 'Private guide', reviewStatus: 'pending' }],
                  },
                ],
              },
            },
          ],
        },
      },
      '/sacraments/availability': {
        body: {
          timezone: 'America/Chicago',
          rules: [
            {
              id: 'rule',
              sacramentType: 'baptism',
              priestName: 'Fixture Priest',
              dayOfWeek: 1,
              startTime: '10:00',
              endTime: '12:00',
              slotMinutes: 30,
            },
          ],
          blackouts: [],
        },
      },
      '/sacraments/google-calendar/status': {
        body: {
          configured: true,
          connections: [{ email: 'priest@example.test', connected: true, calendarName: 'Fixture Calendar' }],
        },
      },
    }
  );
} finally {
  await browser.close();
}
