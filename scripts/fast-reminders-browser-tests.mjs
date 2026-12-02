import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { openParishFixture, parish } from './lib/parish-browser-fixture.mjs';

const browser = await chromium.launch({ headless: true, executablePath: process.env.AGAPAY_TEST_CHROMIUM });
try {
  for (const width of [1360, 390]) {
    const rule = {
      id: 'clean-monday',
      name: 'Great Lent',
      hour: 18,
      enabled: false,
      note: '',
      fundId: 'benevolence-fund',
      showSignups: false,
      fastDate: '2027-03-15',
    };
    const fixture = await openParishFixture(browser, () => ({ parish }), {
      '/settlement-profiles': { body: { profiles: [] } },
      '/fast-reminders': (request) => {
        if (request.method() === 'PUT') {
          const { fastId, ...update } = request.postDataJSON();
          assert.equal(fastId, rule.id);
          Object.assign(rule, update);
          return { body: { ok: true } };
        }
        return {
          body: {
            funds: [{ id: rule.fundId, name: 'Benevolence Fund' }],
            fasts: [rule],
            timezone: 'America/Chicago',
            timezoneSet: true,
            signups: true,
            subscribers: 35,
            notificationBody: 'See this week’s services and ways to help.',
            runs: [
              {
                id: 'run-one',
                fast_id: rule.id,
                scheduled_at: Date.parse('2026-02-22T23:00Z'),
                fund_name: 'Benevolence Fund',
                elapsed: 7 * 86_400_000,
                delivery: { eligible: 35, sent: 33, failed: 2, skipped: 0, attempting: 0 },
                responses: { opens: 18, give_clicks: 8, serve_clicks: 3 },
                alms: {
                  before_cents: 5000,
                  after_cents: 12500,
                  after_gifts: 10,
                  matched_cents: 7500,
                  matched_gifts: 6,
                },
              },
            ],
          },
        };
      },
    });
    const { page } = fixture;
    try {
      await page.setViewportSize({ width, height: 820 });
      await fixture.open();
      await page.locator('body.dashboard-ready').waitFor();
      const scope = width < 760 ? '#parishSectionsDialog' : '.sidebar';
      if (width < 760) await page.getByRole('button', { name: 'Sections' }).click();
      await page.locator(scope).getByRole('button', { name: 'Parish feature guide' }).click();
      const guide = page.getByRole('dialog', { name: 'Parish feature guide' });
      await guide.getByRole('heading', { name: 'Giving Overview' }).waitFor();
      const firstNav = page.locator(width < 760 ? '#parishSectionsDialog [data-nav-tab="giving"]' : '#nav-giving');
      assert.notEqual(await firstNav.getAttribute('data-feature-guide-highlight'), null);
      await guide.getByRole('button', { name: 'Next' }).click();
      await guide.getByRole('heading', { name: 'Funds & Alms' }).waitFor();
      assert.equal(await firstNav.getAttribute('data-feature-guide-highlight'), null);
      await guide.getByLabel('Jump to a tool').selectOption({ label: 'Fast reminders' });
      const target = page.locator(width < 760 ? '#parishSectionsDialog [data-nav-tab="options"]' : '#nav-options');
      assert.notEqual(await target.getAttribute('data-feature-guide-highlight'), null);
      const box = await guide.boundingBox();
      assert.ok(box.width <= 400 && box.x >= 0 && box.x + box.width <= width);
      if (width < 760) {
        const tab = await target.boundingBox();
        assert.ok(
          tab && tab.y >= box.y + box.height && tab.y + tab.height <= 820,
          'the actual highlighted tab stays visible below the guide on mobile'
        );
      }
      if (process.env.AGAPAY_TEST_SCREENSHOT_DIR) {
        await page.screenshot({ path: process.env.AGAPAY_TEST_SCREENSHOT_DIR + '/feature-guide-' + width + '.png' });
      }
      await guide.getByRole('button', { name: 'Open Fast reminders' }).click();
      await guide.waitFor({ state: 'hidden' });
      const panel = page.locator('#parishFastReminders');
      await panel.getByText('35 devices opted in', { exact: false }).waitFor();
      await panel.getByText('$75.00 · 6 gifts', { exact: true }).waitFor();
      await panel.getByLabel('Parish note').fill('Help the local food pantry.');
      await panel.getByLabel('Enable reminder').check();
      await panel.getByRole('button', { name: 'Save reminder' }).click();
      await panel.getByText('Reminder saved.', { exact: false }).waitFor();
      assert.equal(rule.enabled, true);
      assert.equal(rule.note, 'Help the local food pantry.');
      assert.equal(await target.getAttribute('data-feature-guide-highlight'), null);
      assert.equal(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), true);
      fixture.assertClean();
    } finally {
      await fixture.close();
    }
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 820 }, serviceWorkers: 'block' });
  try {
    const parish = { id: 'sample', name: 'Sample Parish', liturgicalCalendar: 'gregorian' };
    let clicked = false;
    await context.addInitScript(() => {
      localStorage.setItem('agapayDonorEmail', 'donor@example.test');
      localStorage.setItem('agapayDonorToken', 'test-session');
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'donor.test') return route.fulfill({ status: 204, body: '' });
      if (url.pathname === '/api/donor/fast-reminder') {
        clicked ||= route.request().postDataJSON().action === 'give';
        return route.fulfill({
          json: {
            name: 'Great Lent',
            note: 'Help the parish food pantry.',
            fund: 'Benevolence Fund',
            give: '/myagapay/giving/give?parish=sample&giftType=fund&fund=benevolence-fund',
            serve: '/myagapay/signups',
          },
        });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { parish, events: [] } });
      if (url.pathname === '/myagapay/giving/give')
        return route.fulfill({ body: 'Giving checkout link', contentType: 'text/html' });
      const filename = url.pathname === '/myagapay/parish-life' ? '/myagapay/parish-life.html' : url.pathname;
      try {
        const types = { js: 'text/javascript', css: 'text/css', html: 'text/html' };
        return route.fulfill({
          body: await readFile(new URL('../public' + filename, import.meta.url)),
          contentType: types[filename.split('.').pop()] || 'application/octet-stream',
        });
      } catch {
        return route.fulfill({ status: 404, body: '' });
      }
    });
    const page = await context.newPage();
    await page.goto('https://donor.test/myagapay/parish-life?fastReminder=sample');
    const card = page.getByRole('region', { name: 'Great Lent' });
    await card.getByText('Help the parish food pantry.').waitFor();
    await card.getByRole('link', { name: 'This week’s services' }).waitFor();
    await card.getByRole('link', { name: 'Ways to serve' }).waitFor();
    const [open] = await Promise.all([
      page.waitForRequest(
        (request) => request.url().endsWith('/api/donor/fast-reminder') && request.postDataJSON().action === 'give'
      ),
      card.getByRole('link', { name: 'Give to Benevolence Fund' }).click(),
    ]);
    assert.match(open.headers().authorization, /test-session/);
    await page.getByText('Giving checkout link').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('fund'), 'benevolence-fund');
    assert.equal(clicked, true);
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(
  'PASS - fast-reminder dashboard and feature-guide spotlight at desktop and mobile widths, and donor almsgiving link'
);
