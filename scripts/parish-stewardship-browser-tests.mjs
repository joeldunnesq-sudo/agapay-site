import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import { openParishFixture, parish, origin } from './lib/parish-browser-fixture.mjs';
import { entitlementsSummary } from '../src/lib/entitlements.js';
import { accountingCouncilReport, councilReportPeriod } from '../src/stewardship/council-reports.js';

/* global loadDashboard, loadGivingMetricsPanel,
  stewardshipMonthlyReportUrl, stewardshipMonthlyFinancialReportUrl */

const year = new Date().getFullYear();
const entitled = {
  ...parish,
  subscriptionTier: 'parish',
  entitlements: {
    ...entitlementsSummary({ ...parish, subscriptionTier: 'parish' }),
    modules: { stewardshipHealth: { included: true }, annualMeetingPackets: { included: true } },
  },
  jurisdiction: 'Synthetic jurisdiction',
  addressLine1: '123 Test Street',
  city: 'Test City',
  state: 'IL',
  postalCode: '60000',
  onboarding: { enabled: true, state: 'LIVE' },
};
const activeStatus = { status: 'active', active: true, includedInParishTier: true };
const financialData = {
  snapshot: null,
  automaticCostsIncluded: true,
  platformCosts: { processing: { annual: { actualStripeFeeCents: 330 } }, service: { totalCents: 7900 } },
  contributionTotals: { agapayContributionsCents: 20000, outsideContributionsCents: 5000 },
  agapayRestrictedFunds: [
    {
      id: 'building',
      name: 'Building <fund>',
      receivedCents: 25000,
      agapayReceivedCents: 20000,
      outsideReceivedCents: 5000,
      openingBalanceCents: 10000,
      deductionsCents: 0,
      endingBalanceCents: 35000,
    },
  ],
  externalAssets: [],
};
async function monthlyFinancialFixture(request) {
  const period = councilReportPeriod(new URL(request.url()));
  const totals = { totalIncomeCents: 10000, totalExpenseCents: 2500, netCents: 7500, restrictedFunds: [] };
  return { raw: await accountingCouncilReport('Synthetic Test Parish', period, totals, totals).text() };
}

const defaults = {
  '/stewardship/report/monthly-financial': monthlyFinancialFixture,
  '/library/settings': { body: {} },
  '/api/tax-exemption/state-guidance': { body: {} },
  '/stewardship': { body: { stewardship: activeStatus, meetings: [] } },
  '/stewardship/giving/summary': {
    body: { total_actual_cents: 25000, manual_income_cents: 5000, total_pledged_cents: 100000, run_rate_cents: 50000 },
  },
  '/stewardship/giving/funds': { body: { funds: [{ fund_name: 'Building <fund>', total_cents: 25000 }] } },
  '/stewardship/giving/health-score': { body: { score: 75, components: [] } },
  '/stewardship/giving/distribution': { body: { total_donors: 0, tiers: [] } },
  '/stewardship/giving/retention': { body: { retained: 0, lapsed: 0, new_donors: 0, retention_rate_pct: null } },
  '/stewardship/giving/concentration': { body: { total_donors: 0 } },
  '/stewardship/giving/recurring': { body: { recurring_donor_count: 2 } },
  '/stewardship/attendance': {
    body: {
      range: { weeks: 52, startWeekOf: '2025-09-07', endWeekOf: '2026-08-30' },
      points: [{ weekOf: '2026-08-30', headcount: null }],
      summary: {
        latestHeadcount: null,
        latestWeekOf: null,
        eightWeekAverage: null,
        priorEightWeekAverage: null,
        eightWeekChangePct: null,
        weeksReported: 0,
        expectedWeeks: 52,
        reportingCoveragePct: 0,
      },
      delegate: null,
      delegateOptions: [],
    },
  },
  '/reports/diocesan-statistics': {
    body: {
      report: {
        year,
        attendance: {
          status: 'not_reported',
          message: 'No attendance reported',
          averageWeeklyAttendance: null,
          weeksReported: 0,
        },
        membership: { people: 284, households: 126, catechumensMade: 6 },
        sacraments: { baptism: 2, chrismation: 1, wedding: 1, funeral: 3, total: 7 },
        giving: { totalActualCents: 2500000, activeDonors: 42 },
      },
    },
  },
  '/stewardship/financials': { body: financialData },
  '/stewardship/financials/accounting-summary': { body: { available: false, reason: 'not_provisioned' } },
  '/stewardship/income/manual': { body: { entries: [] } },
};

const attendanceMissingWeeks = new Set([4, 11, 12, 23, 31, 38, 45]);
let attendancePoints = Array.from({ length: 52 }, (_, index) => {
  const date = new Date('2025-09-07T12:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + index * 7);
  return {
    weekOf: date.toISOString().slice(0, 10),
    headcount: attendanceMissingWeeks.has(index) ? null : Math.round(142 + index * 0.7 + Math.sin(index / 3) * 8),
  };
});
let attendanceDelegate = null;

function attendanceTrend(weeks = 52) {
  const points = attendancePoints.slice(-weeks);
  const measured = points.filter(({ headcount }) => typeof headcount === 'number');
  const latest = measured.at(-1) || null;
  const recent = points.slice(-8).filter(({ headcount }) => typeof headcount === 'number');
  const prior = points.slice(-16, -8).filter(({ headcount }) => typeof headcount === 'number');
  const average = (rows) => (rows.length ? rows.reduce((sum, row) => sum + row.headcount, 0) / rows.length : null);
  const recentAverage = average(recent);
  const priorAverage = average(prior);
  return {
    range: { weeks, startWeekOf: points[0].weekOf, endWeekOf: points.at(-1).weekOf },
    points,
    summary: {
      latestHeadcount: latest?.headcount ?? null,
      latestWeekOf: latest?.weekOf ?? null,
      eightWeekAverage: recentAverage,
      priorEightWeekAverage: priorAverage,
      eightWeekChangePct:
        recentAverage !== null && priorAverage
          ? Math.round(((recentAverage - priorAverage) / priorAverage) * 1000) / 10
          : null,
      weeksReported: measured.length,
      expectedWeeks: points.length,
      reportingCoveragePct: Math.round((measured.length / points.length) * 100),
    },
    delegate: attendanceDelegate,
    delegateOptions: [
      { id: 'council', name: 'Parish Council' },
      { id: 'choir', name: 'Choir' },
    ],
  };
}
const browser = await chromium.launch({ headless: true });

async function scenario(name, run, overrides = {}, dashboardResponse = () => ({ parish: entitled })) {
  const fixture = await openParishFixture(browser, dashboardResponse, { ...defaults, ...overrides });
  try {
    const { page } = fixture;
    const deferredScripts = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path === '/parish/features/stewardship.js' || path === '/parish/stewardship-sections.js')
        deferredScripts.push(path);
    });
    await fixture.open();
    await page.waitForFunction(() => document.body.classList.contains('dashboard-ready'));
    assert.deepEqual(deferredScripts, [], 'The Giving overview does not download the Stewardship workspace');
    const planTools = page.getByRole('button', { name: 'Explore plan options' });
    if (await planTools.isVisible()) await planTools.click();
    await page.locator('#nav-stewardship').click();
    await page.locator('#tab-stewardship.active').waitFor();
    assert.equal(deferredScripts.length, 2);
    await run(page);
    fixture.assertClean();
    console.log(`PASS - ${name}`);
  } finally {
    await fixture.close();
  }
}

async function settled(page) {
  await page.locator('#stewardshipRecurringPane .sw-recurring-kpi-grid').waitFor({ state: 'attached' });
  await page.locator('#givingMetricsPane .sw-kpi-grid').waitFor({ state: 'attached' });
  await page.locator('#stewardshipFinancialsPane .sw-fin-kpi-grid').waitFor({ state: 'attached' });
  await page.locator('#swOutsideTitle').waitFor({ state: 'attached' });
}

async function openParishReport(page, tool) {
  if (!(await page.locator('#tab-accounting-reports').isVisible()))
    await page.locator('#nav-accounting-reports').click();
  const panelId = `parish-report-${tool}`;
  const control = page.locator(`[aria-controls="${panelId}"]`);
  if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click();
  await page.locator(`#${panelId}`).waitFor();
}

function body(request, method = 'POST') {
  assert.equal(request.method(), method);
  assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
  assert.equal(request.headers()['content-type'], 'application/json');
  return request.postDataJSON();
}

try {
  const savedAnnualTotals = new Map([[String(year), { baptism: 3, chrismation: 4 }]]);
  await scenario(
    'annual statistical totals save, reload, clear, and stay scoped to the year',
    async (page) => {
      await settled(page);
      await openParishReport(page, 'diocesan');
      const card = page.locator('#diocesanStatisticsCard');
      const combined = card.getByLabel('Baptisms/Chrismations', { exact: true });
      await card.getByText('Parish statistics', { exact: true }).waitFor();
      assert.equal(await combined.inputValue(), '7');
      assert.equal(await card.getByLabel('Baptisms', { exact: true }).count(), 0);
      assert.equal(await card.getByLabel('Chrismations', { exact: true }).count(), 0);
      await card.getByLabel('Weddings', { exact: true }).fill('1');
      await card.getByRole('button', { name: 'Save additional counts', exact: true }).click();
      await card
        .getByText('Additional counts saved. The PDF will include the combined totals.', { exact: true })
        .waitFor();
      assert.deepEqual(savedAnnualTotals.get(String(year)), { baptism: 3, chrismation: 4, wedding: 1 });
      await combined.fill('12');
      await card.getByLabel('Funerals', { exact: true }).fill('0');
      await card.getByLabel('Catechumens made', { exact: true }).fill('8');
      await card.getByRole('button', { name: 'Save additional counts', exact: true }).click();
      await card
        .getByText('Additional counts saved. The PDF will include the combined totals.', { exact: true })
        .waitFor();
      assert.equal(savedAnnualTotals.get(String(year)).baptismChrismation, 12);
      assert.equal(savedAnnualTotals.get(String(year)).funeral, 0);
      assert.ok((await card.textContent()).includes('14 catechumens made'));
      await card.locator('#diocesanStatisticsYear').selectOption(String(year - 1));
      await card.getByRole('heading', { name: `Additional counts for ${year - 1}`, exact: true }).waitFor();
      assert.equal(await card.getByLabel('Baptisms/Chrismations', { exact: true }).inputValue(), '');
      await card.locator('#diocesanStatisticsYear').selectOption(String(year));
      await card.getByRole('heading', { name: `Additional counts for ${year}`, exact: true }).waitFor();
      assert.equal(await card.getByLabel('Baptisms/Chrismations', { exact: true }).inputValue(), '12');
      await card.getByLabel('Baptisms/Chrismations', { exact: true }).fill('');
      await card.getByRole('button', { name: 'Save additional counts', exact: true }).click();
      await card
        .getByText('Additional counts saved. The PDF will include the combined totals.', { exact: true })
        .waitFor();
      assert.equal(savedAnnualTotals.get(String(year)).baptismChrismation, undefined);
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    },
    {
      '/reports/diocesan-statistics': (request) => {
        const selectedYear = new URL(request.url()).searchParams.get('year');
        if (request.method() === 'PUT') {
          const { totals } = body(request, 'PUT');
          savedAnnualTotals.set(
            selectedYear,
            Object.fromEntries(Object.entries(totals).filter(([, value]) => value !== null))
          );
        }
        const manualAdditions = savedAnnualTotals.get(selectedYear) || {};
        const report = structuredClone(defaults['/reports/diocesan-statistics'].body.report);
        report.year = Number(selectedYear);
        report.manualAdditions = manualAdditions;
        report.sacraments.baptismChrismation = report.sacraments.baptism + report.sacraments.chrismation;
        report.automaticTotals = { ...report.sacraments, ...report.membership };
        for (const [field, value] of Object.entries(manualAdditions)) {
          (Object.hasOwn(report.sacraments, field) ? report.sacraments : report.membership)[field] += value;
        }
        report.sacraments.baptismChrismation =
          report.sacraments.baptism + report.sacraments.chrismation + (manualAdditions.baptismChrismation || 0);
        report.sacraments.total =
          report.sacraments.baptismChrismation + report.sacraments.wedding + report.sacraments.funeral;
        return { body: { report } };
      },
    }
  );

  {
    let fundsUnavailable = true;
    await scenario(
      'Giving & Pledges generates annual and monthly reports and downloads a dated PDF',
      async (page) => {
        await openParishReport(page, 'giving');
        const panel = page.locator('#parish-report-giving');
        const yearPicker = panel.getByLabel('Report year');
        const charts = panel.locator('.giving-pledge-charts');
        await panel.getByText('$162,000', { exact: true }).waitFor();
        await charts.getByText('80%', { exact: true }).waitFor();
        await charts.getByText('Expected by now', { exact: true }).waitFor();
        assert.equal(
          await charts
            .locator('.sw-report-bar-track i')
            .first()
            .evaluate((bar) => getComputedStyle(bar).backgroundColor !== 'rgba(0, 0, 0, 0)'),
          true
        );
        assert.equal(await yearPicker.inputValue(), String(year));
        await yearPicker.selectOption(String(year - 1));
        await panel.getByText('$118,000', { exact: true }).waitFor();
        await charts.getByText('Fund breakdown is temporarily unavailable.', { exact: false }).waitFor();
        assert.equal(await charts.getByText('Expected by now', { exact: true }).count(), 0);
        fundsUnavailable = false;
        await charts.getByRole('button', { name: 'Try again', exact: true }).click();
        await charts.getByText('General Operating Fund', { exact: true }).waitFor();
        assert.equal(await yearPicker.inputValue(), String(year - 1));
        await panel.getByLabel('Report period').selectOption('monthly');
        const month = `${year - 1}-07`;
        await panel.getByLabel('Report month').fill(month);
        await panel.getByText('$12,300', { exact: true }).waitFor();
        await panel.getByText(`Giving in July ${year - 1}`, { exact: true }).waitFor();
        await panel.getByText('$3,100', { exact: true }).first().waitFor();
        await panel.getByText('74%', { exact: true }).waitFor();
        const pending = page.waitForEvent('download');
        await panel.getByRole('button', { name: 'Download PDF', exact: true }).click();
        const pdf = await pending;
        assert.equal(pdf.suggestedFilename(), `agapay-giving-pledges-${month}.pdf`);
        assert.equal((await readFile(await pdf.path())).subarray(0, 5).toString(), '%PDF-');
        await page.setViewportSize({ width: 390, height: 900 });
        assert.ok(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
        await page.emulateMedia({ media: 'print' });
        assert.ok(await panel.isVisible());
        assert.equal(await yearPicker.isVisible(), false);
        assert.equal(await page.getByRole('list', { name: 'Parish reporting tools' }).isVisible(), false);
        await page.emulateMedia({ media: 'screen' });
      },
      {
        '/stewardship/giving/summary': (request) => {
          assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
          const query = new URL(request.url()).searchParams;
          const current = Number(query.get('year')) === year;
          const month = query.get('month');
          return {
            body: {
              total_actual_cents: current ? 16_200_000 : 11_800_000,
              total_pledged_cents: 10_000_000,
              pledge_actual_cents: month ? 7_400_000 : 8_000_000,
              ...(month
                ? {
                    month_actual_cents: 1_230_000,
                    month_label: councilReportPeriod(new URL(request.url())).monthLabel,
                    through_date: councilReportPeriod(new URL(request.url())).monthEnd,
                  }
                : {}),
              day_of_year: month ? 212 : 343,
              days_in_year: 365,
            },
          };
        },
        '/stewardship/giving/funds': (request) =>
          fundsUnavailable && Number(new URL(request.url()).searchParams.get('year')) === year - 1
            ? { status: 500, body: { error: 'Unavailable' } }
            : {
                body: {
                  funds: [
                    {
                      fund_name: 'General Operating Fund',
                      total_cents: new URL(request.url()).searchParams.has('month') ? 310_000 : 420_000,
                    },
                  ],
                },
              },
      }
    );
  }

  await scenario('financial report Back preserves the open Reports & Stats tab', async (page) => {
    await settled(page);
    const month = `${year - 1}-07`;
    let failNextPreview = false;
    await page.context().route('**/stewardship/report/monthly-financial?**', async (route) => {
      const request = route.request();
      if (request.resourceType() === 'fetch') {
        assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
        assert.equal(new URL(request.url()).searchParams.has('t'), false);
        if (failNextPreview) {
          failNextPreview = false;
          return route.fulfill({ status: 500, json: { error: 'Monthly report is temporarily unavailable.' } });
        }
      }
      const { raw } = await monthlyFinancialFixture(request);
      await route.fulfill({ contentType: 'text/html', body: raw });
    });
    await openParishReport(page, 'monthly');
    const preview = page.frameLocator('iframe[title="Monthly Financial Report"]');
    const reportHeading = preview.getByRole('heading', { name: 'Monthly Financial Report', exact: true });
    await reportHeading.waitFor();
    assert.equal(await preview.getByRole('link', { name: '← Back' }).count(), 0);
    failNextPreview = true;
    await page.locator('#financialReportMonth').evaluate((input, value) => {
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, month);
    await page.getByText('Monthly report is temporarily unavailable.', { exact: true }).waitFor();
    await page.locator('#monthlyFinancialReportRetry').click();
    await reportHeading.waitFor();
    await preview
      .getByText(new RegExp('July ' + (year - 1)))
      .first()
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.ok((await page.locator('iframe.parish-monthly-report-preview').boundingBox()).height > 400);
    await page.setViewportSize({ width: 1280, height: 720 });
    const dashboardUrl = page.url();
    let dashboardNavigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) dashboardNavigations++;
    });
    const opened = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Open printable report', exact: true }).click();
    const report = await opened;
    await report.getByRole('heading', { name: 'Monthly Financial Report', exact: true }).waitFor();
    const closed = report.waitForEvent('close', { timeout: 5000 });
    await report
      .getByRole('link', { name: '← Back', exact: true })
      .click()
      .catch((error) => {
        // The handler intentionally closes this popup before Playwright's click acknowledgement.
        if (!report.isClosed() || !/Target page, context or browser has been closed/.test(error.message)) throw error;
      });
    await closed;
    assert.equal(page.url(), dashboardUrl);
    assert.equal(dashboardNavigations, 0, 'Back must not reload the original dashboard');
    assert.equal(await page.locator('#financialReportMonth').inputValue(), month);
    assert.equal(await page.locator('#stewardshipReportMonth').inputValue(), month);
    assert.equal(await page.locator('#parish-report-monthly').isVisible(), true);
  });

  await scenario(
    'weekly attendance trend, missing Sundays, staff correction, delegation, and responsive layout',
    async (page) => {
      await settled(page);
      await openParishReport(page, 'diocesan');
      const diocesanCard = page.locator('#diocesanStatisticsCard');
      await diocesanCard.locator('.sw-report-overview').waitFor();
      assert.ok((await diocesanCard.textContent()).includes('No attendance reported'));
      assert.ok((await diocesanCard.textContent()).includes('6 catechumens made'));
      assert.ok((await diocesanCard.textContent()).includes('7'));
      await openParishReport(page, 'attendance');
      const card = page.locator('.sw-attendance-card');
      await card.locator('.sw-attendance-chart').waitFor();
      assert.ok(
        (await card.locator('[role="img"]').getAttribute('aria-label')).includes('Gaps indicate weeks with no report')
      );
      assert.ok((await card.locator('.sw-attendance-line').count()) > 1, 'missing Sundays must split the weekly line');
      assert.ok(
        (await card.locator('.sw-attendance-average-line').count()) > 1,
        'missing Sundays must split the rolling average'
      );
      assert.equal(await card.locator('.sw-attendance-latest').count(), 1);
      assert.ok((await card.textContent()).includes('45 of 52 Sundays'));
      assert.equal(await page.locator('#parish-report-diocesan').isHidden(), true);
      assert.equal(
        await card.evaluate((element) => element.closest('#parish-report-attendance') === document.activeElement),
        true
      );
      const attendance = await card.boundingBox();
      assert.ok(attendance.y >= 0 && attendance.y < page.viewportSize().height);

      await card.locator('#attendanceWeekOf').fill('2026-08-30');
      await card.locator('#attendanceHeadcount').fill('184');
      await card.getByRole('button', { name: 'Save attendance', exact: true }).click();
      await card.getByText('Saved 184 for August 30, 2026.', { exact: true }).waitFor();
      assert.equal(await card.locator('.sw-attendance-kpi strong').first().textContent(), '184');

      await card.locator('.sw-attendance-delegation select').selectOption('choir');
      await card.getByRole('button', { name: 'Save delegation', exact: true }).click();
      await card.getByText('Choir can now submit weekly attendance.', { exact: true }).waitFor();
      assert.equal(await card.locator('.sw-attendance-delegation select').inputValue(), 'choir');

      await card.getByRole('button', { name: '13 weeks', exact: true }).click();
      await card.locator('.sw-attendance-kpi small').filter({ hasText: 'of 13 Sundays' }).waitFor();
      assert.equal(await card.locator('[data-attendance-weeks="13"]').getAttribute('class'), 'is-active');

      await mkdir('artifacts/stewardship-attendance', { recursive: true });
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1100 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          true,
          `attendance page must not overflow at ${width}px`
        );
        if (width > 460)
          assert.equal(
            await card.locator('.sw-attendance-chart-wrap').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            true
          );
        else
          assert.ok(
            await card.locator('.sw-attendance-chart-wrap').evaluate((el) => el.scrollWidth > el.clientWidth),
            'mobile chart should scroll inside its own frame'
          );
        await card.screenshot({ path: `artifacts/stewardship-attendance/attendance-${width}.png` });
      }
    },
    {
      '/stewardship/attendance': (request) => {
        const url = new URL(request.url());
        if (request.method() === 'GET') return { body: attendanceTrend(Number(url.searchParams.get('weeks') || 52)) };
        const payload = body(request, 'PATCH');
        const point = attendancePoints.find(({ weekOf }) => weekOf === payload.weekOf);
        assert.ok(point, 'staff correction must target a Sunday in the visible range');
        point.headcount = payload.headcount;
        return { body: payload };
      },
      '/stewardship/attendance/delegation': (request) => {
        const payload = body(request, 'PATCH');
        attendanceDelegate = payload.ministryId
          ? {
              ministryId: payload.ministryId,
              ministryName: payload.ministryId === 'choir' ? 'Choir' : 'Parish Council',
            }
          : null;
        return { body: { delegate: attendanceDelegate } };
      },
    }
  );

  await scenario(
    'visual reports show budget pace, fund shares, and responsive charts',
    async (page) => {
      await settled(page);
      await page.locator('.sw-section-nav [data-sw-view="reports"]').click();
      const reports = page.locator('#tab-stewardship .sw-reports-intelligence');
      assert.equal(await reports.locator('.sw-report-collected > strong').textContent(), '$162,000');
      assert.ok((await reports.locator('.sw-report-pace-note').textContent()).includes('$18,000'));
      assert.equal(await reports.locator('.sw-report-chart-metric > strong').first().textContent(), '54%');
      assert.equal(await reports.locator('.sw-report-budget-chart [aria-hidden="true"]').count(), 3);
      assert.equal(await reports.locator('.sw-report-fund').count(), 3);
      assert.equal(await reports.locator('.sw-report-fund-label > span').nth(1).textContent(), 'Building <fund>');
      assert.ok((await reports.locator('.sw-report-prior').textContent()).includes('Prior full-year giving'));
      assert.ok(!/undefined|NaN/.test(await reports.textContent()));
      await mkdir('artifacts/stewardship-reports', { recursive: true });
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1100 });
        assert.equal(await reports.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
        const charts = await reports.locator('.sw-report-chart-card').all();
        const first = await charts[0].boundingBox();
        const second = await charts[1].boundingBox();
        if (width === 1440) assert.equal(first.y, second.y);
        if (width === 390) assert.ok(second.y > first.y);
        await reports.screenshot({ path: `artifacts/stewardship-reports/reports-${width}.png` });
      }
    },
    {
      '/stewardship/giving/summary': {
        body: {
          total_actual_cents: 16200000,
          total_pledged_cents: 30000000,
          run_rate_cents: 24300000,
          active_donors: 180,
          pledging_donors: 120,
          avg_per_donor_cents: 90000,
          day_of_year: 219,
          days_in_year: 365,
          prior_year_actual_cents: 28500000,
        },
      },
      '/stewardship/giving/funds': {
        body: {
          funds: [
            { fund_name: 'General Operating', total_cents: 8500000 },
            { fund_name: 'Building <fund>', total_cents: 3800000 },
            { fund_name: 'Outreach & Alms', total_cents: 1400000 },
          ],
        },
      },
    }
  );

  await scenario(
    'missing goals and fund failures stay distinct from measured zero',
    async (page) => {
      await settled(page);
      await page.locator('.sw-section-nav [data-sw-view="reports"]').click();
      const reports = page.locator('#tab-stewardship .sw-reports-intelligence');
      assert.ok((await reports.textContent()).includes('No annual pledge goal yet'));
      assert.ok((await reports.textContent()).includes('Fund breakdown is temporarily unavailable'));
      assert.equal(await reports.locator('.sw-report-collected > strong').textContent(), '$0');
      assert.equal(await reports.locator('.sw-report-kpis .sw-kpi-value').last().textContent(), '—');
      assert.ok(!/undefined|NaN/.test(await reports.textContent()));
    },
    {
      '/stewardship/giving/summary': {
        body: {
          total_actual_cents: 0,
          total_pledged_cents: 0,
          run_rate_cents: 0,
          active_donors: 0,
          pledging_donors: 0,
        },
      },
      '/stewardship/giving/funds': { status: 503, body: { error: 'Synthetic fund failure' } },
    }
  );

  await scenario(
    'Giving intelligence charts, accessible values, health disclosure, and responsive layout',
    async (page) => {
      await settled(page);
      await page.getByRole('heading', { name: 'Stewardship Health', exact: true }).waitFor();
      assert.equal(
        await page
          .locator('#stewardshipDistributionPane .sw-distribution-bar strong')
          .allTextContents()
          .then((v) => v.join(',')),
        '48,72,36,18,6'
      );
      assert.ok((await page.locator('#stewardshipRetentionPane').textContent()).includes('80%'));
      assert.ok((await page.locator('#stewardshipRetentionPane').textContent()).includes('144 of 180'));
      assert.ok(
        (await page.locator('#stewardshipRetentionPane [role="img"]').getAttribute('aria-label')).includes(
          '144 retained, 36 new, 36 lapsed'
        )
      );
      assert.ok(
        (await page.locator('#stewardshipConcentrationPane [role="img"]').getAttribute('aria-label')).includes('42%')
      );
      assert.ok(
        (await page.locator('#stewardshipRecurringPane [role="img"]').getAttribute('aria-label')).includes('62%')
      );
      await page
        .locator('#stewardshipRecurringPane')
        .getByRole('heading', { name: 'Recent recurring gift changes' })
        .waitFor();
      await page.locator('#stewardshipRecurringPane').getByText('Cancellation scheduled', { exact: false }).waitFor();
      await page.locator('.sw-health-details summary').click();
      assert.equal(await page.locator('.sw-health-chips').isVisible(), true);
      await page.locator('.sw-health-details summary').click();
      await page.locator('.sw-section-nav [data-sw-view="giving"]').click();
      await mkdir('artifacts/giving-intelligence', { recursive: true });
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1100 });
        const distribution = await page.locator('.sw-tool-distribution').boundingBox();
        const retention = await page.locator('.sw-tool-retention').boundingBox();
        const concentration = await page.locator('.sw-tool-concentration').boundingBox();
        const recurring = await page.locator('.sw-tool-recurring').boundingBox();
        if (width === 1440) {
          assert.equal(distribution.y, retention.y, 'desktop charts should be side by side');
          assert.equal(concentration.y, recurring.y, 'desktop giving risk and stability should share a row');
          assert.ok(recurring.x > concentration.x);
        }
        if (width === 390) {
          assert.ok(retention.y > distribution.y, 'mobile charts should stack');
          assert.ok(recurring.y > concentration.y, 'mobile giving risk and stability should stack');
        }
        assert.equal(
          await page
            .locator('[data-sw-panel="giving"] .sw-suite-tool-grid--health')
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
          true,
          'chart grid must not overflow'
        );
        await page
          .locator('[data-sw-panel="giving"] .sw-suite-tool-grid--health')
          .screenshot({ path: `artifacts/giving-intelligence/charts-${width}.png` });
        if (width === 1440) {
          await page.locator('.sw-intelligence-hero').scrollIntoViewIfNeeded();
          const hero = await page.locator('.sw-intelligence-hero').boundingBox();
          const grid = await page.locator('[data-sw-panel="giving"] .sw-suite-tool-grid--health').boundingBox();
          await page.screenshot({
            path: 'artifacts/giving-intelligence/preview.png',
            fullPage: true,
            clip: { x: hero.x, y: hero.y, width: hero.width, height: grid.y + grid.height - hero.y },
          });
        }
      }
    },
    {
      '/stewardship/giving/health-score': {
        body: {
          score: 82,
          status: 'On Track',
          components: [
            { key: 'pledge_fulfillment', label: 'Pledge fulfillment', score: 90 },
            { key: 'donor_retention', label: 'Donor retention', score: 80 },
            { key: 'concentration_risk', label: 'Concentration risk', score: 65 },
          ],
        },
      },
      '/stewardship/giving/distribution': {
        body: {
          fiscal_year: year,
          total_donors: 180,
          tiers: [48, 72, 36, 18, 6].map((count, i) => ({ label: `Band ${i}`, count })),
        },
      },
      '/stewardship/giving/retention': {
        body: {
          fiscal_year: year,
          prior_year: year - 1,
          prior_donors: 180,
          current_donors: 180,
          retained: 144,
          new_donors: 36,
          lapsed: 36,
          retention_rate_pct: 80,
        },
      },
      '/stewardship/giving/concentration': {
        body: { total_donors: 180, top5_pct: 28, top10_pct: 42, risk_level: 'moderate' },
      },
      '/stewardship/giving/recurring': {
        body: {
          recurring_donor_count: 96,
          monthly_recurring_revenue_cents: 1240000,
          avg_recurring_gift_cents: 12917,
          pct_of_total_giving_recurring: 62,
          failed_payments_90d: 2,
          canceled_gifts_90d: 1,
          recent_changes: [
            {
              donor_name: 'Test Donor',
              summary: 'Cancellation scheduled',
              effective_at: `${year}-12-29T12:00:00Z`,
              created_at: `${year}-12-01T12:00:00Z`,
            },
          ],
        },
      },
    }
  );

  let failInsights = true;
  await scenario(
    'Giving intelligence failure retry and empty history do not imply zero retention',
    async (page) => {
      await settled(page);
      await page.locator('.sw-section-nav [data-sw-view="giving"]').click();
      await page.locator('#stewardshipDistributionPane').getByRole('button', { name: 'Try again' }).waitFor();
      failInsights = false;
      await page.locator('.sw-section-nav [data-sw-view="giving"]').click();
      await page.locator('#stewardshipDistributionPane').getByRole('button', { name: 'Try again' }).click();
      await page
        .locator('#stewardshipDistributionPane')
        .getByText(/No giving recorded yet/)
        .waitFor();
      const retention = await page.locator('#stewardshipRetentionPane').textContent();
      assert.ok(retention.includes('No prior-year donors to compare yet.'));
      assert.ok(!retention.includes('0%'));
      assert.equal(await page.locator('#stewardshipRecurringPane .sw-stacked-chart').count(), 0);
    },
    {
      '/stewardship/giving/distribution': () =>
        failInsights
          ? { status: 503, body: { error: 'Synthetic unavailable' } }
          : defaults['/stewardship/giving/distribution'],
    }
  );

  let statusRequests = 0;
  let latest = { ...parish, onboarding: { enabled: true, state: 'LIVE' } };
  await scenario(
    'tier lock, live entitlement refresh, status cache, and dashboard invalidation',
    async (page) => {
      assert.equal(await page.locator('#tab-stewardship > .starter-tier-paywall').count(), 1);
      assert.equal(statusRequests, 0);
      assert.equal(await page.locator('#nav-accounting-reports').isHidden(), true);
      latest = entitled;
      await page.evaluate(() => loadDashboard());
      await settled(page);
      assert.equal(await page.locator('#tab-stewardship > .starter-tier-paywall').count(), 0);
      assert.equal(await page.locator('#stewardshipStatusLabel').textContent(), 'Included in your plan');
      const loaded = statusRequests;
      await page.locator('#nav-giving').click();
      await page.locator('#nav-stewardship').click();
      await settled(page);
      assert.equal(statusRequests, loaded, 'tab revisits should reuse the plan status');
      const refreshedStatus = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/stewardship'));
      await page.evaluate(() => loadDashboard());
      await refreshedStatus;
      assert.ok(statusRequests > loaded, 'dashboard refresh must invalidate Stewardship status');
      await page.locator('#stewardshipPlanPane').getByRole('button', { name: 'Plan & billing' }).click();
      assert.equal(await page.locator('#settings-billing').isVisible(), true);
      await page.goto(origin + '/parish/dashboard?tab=settings&settings=billing');
      await page.locator('#settings-billing').getByRole('heading', { name: 'Plan & billing' }).waitFor();
    },
    {
      '/stewardship': () => {
        statusRequests++;
        return defaults['/stewardship'];
      },
    },
    () => ({ parish: latest })
  );

  await scenario(
    'Give + reporting is available while Annual Meeting Packets and Accounting keep their own access rules',
    async (page) => {
      await openParishReport(page, 'planning');
      const pane = page.locator('#parish-report-planning');
      assert.equal(await pane.getByRole('button', { name: 'New packet' }).count(), 0);
      assert.equal(await pane.getByRole('button', { name: 'Upgrade to Parish' }).isVisible(), true);
      assert.equal(await page.locator('#parishReportsAccounting').isHidden(), true);
      await page.locator('#nav-giving').click();
      await page.locator('#nav-accounting-reports').click();
      await page.locator('#parish-report-attendance').getByRole('heading', { name: 'Weekly attendance' }).waitFor();
      assert.equal(await pane.isHidden(), true);
    },
    {},
    () => ({
      parish: {
        ...entitled,
        subscriptionTier: 'giving',
        entitlements: { parishPlusActive: false, modules: { stewardshipHealth: { included: true } } },
      },
    })
  );

  let financialAttempts = [];
  await scenario(
    'financial snapshot year, restricted balances, assets, failed save, and retry',
    async (page) => {
      await settled(page);
      assert.ok(
        (await page.locator('#stewardshipFinancialsPane').textContent()).includes(
          'Manual financial snapshots remain available'
        )
      );
      await page.locator('.sw-section-nav [data-sw-view="reports"]').click();
      await page.locator('#financialsYearSelect').selectOption(String(year - 1));
      await page
        .locator('#stewardshipFinancialsPane')
        .getByRole('button', { name: `Complete ${year - 1} snapshot` })
        .click();
      const form = page.locator('#financialsEditorForm');
      await form.locator('[name="title"]').fill('Synthetic snapshot');
      await form.locator('[name="otherRevenueDollars"]').fill('123.45');
      await form.locator('[name="totalExpenseDollars"]').fill('678.90');
      assert.equal(await form.locator('[name="automaticCostsExcluded"]').isChecked(), true);
      const fund = form.locator('.sw-fin-restricted-adjustment-row');
      await fund.locator('[data-field="openingBalance"]').fill('10.25');
      await fund.locator('[data-field="deductions"]').fill('300.50');
      assert.ok((await fund.locator('[data-field="endingBalance"]').textContent()).includes('-'));
      await fund.locator('[data-field="notes"]').fill(' Restricted expenses ');
      const asset = form.locator('.sw-fin-asset-row-edit').first();
      await asset.locator('[data-field="name"]').fill(' Synthetic endowment ');
      await asset.locator('[data-field="assetType"]').selectOption('endowment');
      await asset.locator('[data-field="value"]').fill('1234.56');
      await asset.locator('[data-field="asOfDate"]').fill(`${year - 1}-12-31`);
      await page.locator('#financialsSaveBtn').click();
      await page.getByText('Error: Synthetic snapshot unavailable', { exact: true }).waitFor();
      assert.equal(await form.locator('[name="title"]').inputValue(), 'Synthetic snapshot');
      assert.equal(await page.locator('#financialsSaveBtn').isEnabled(), true);
      await page.locator('#financialsSaveBtn').click();
      await page.locator('#stewardshipFinancialsEditorCard').waitFor({ state: 'hidden' });
      assert.deepEqual(financialAttempts[0], financialAttempts[1]);
      assert.equal(financialAttempts[1].fiscalYear, year - 1);
      assert.equal(financialAttempts[1].otherRevenueCents, 12345);
      assert.equal(financialAttempts[1].totalExpenseCents, 67890);
      assert.equal(financialAttempts[1].automaticCostsExcluded, true);
      assert.deepEqual(financialAttempts[1].restrictedFundAdjustments, [
        { fundId: 'building', openingBalanceCents: 1025, deductionsCents: 30050, notes: 'Restricted expenses' },
      ]);
      assert.deepEqual(financialAttempts[1].externalAssets, [
        {
          assetType: 'endowment',
          name: 'Synthetic endowment',
          valueCents: 123456,
          asOfDate: `${year - 1}-12-31`,
          notes: '',
        },
      ]);
      await openParishReport(page, 'monthly');
      await page.locator('#financialReportMonth').fill(`${year - 1}-12`);
      await page.locator('#financialReportMonth').dispatchEvent('change');
      assert.equal(await page.locator('#stewardshipReportMonth').inputValue(), `${year - 1}-12`);
      const report = new URL(await page.evaluate(() => stewardshipMonthlyFinancialReportUrl()), origin);
      assert.equal(report.searchParams.get('year'), String(year - 1));
      assert.equal(report.searchParams.get('t'), 'synthetic-session-token');
    },
    {
      '/stewardship/financials': (request) => {
        if (request.method() === 'GET') return { body: financialData };
        financialAttempts.push(body(request));
        return financialAttempts.length === 1
          ? { status: 503, body: { error: 'Synthetic snapshot unavailable' } }
          : { body: {} };
      },
    }
  );

  let entries = [],
    incomeAttempts = [],
    deleted = 0;
  await scenario(
    'outside giving validation, retry, refreshed listing, and deletion',
    async (page) => {
      await settled(page);
      await page.locator('.sw-section-nav [data-sw-view="outside"]').click();
      await page.getByRole('button', { name: /Record a collection total/i }).click();
      const form = page.locator('.sw-income-form');
      assert.equal(await form.locator('[name="fundId"]').inputValue(), '');
      assert.equal(await form.locator('details').getAttribute('open'), null);
      await form.getByRole('button', { name: 'Record contribution' }).click();
      assert.equal(incomeAttempts.length, 0);
      await form.locator('[name="source"]').selectOption('other_giving_platform');
      await form.locator('[name="sourceLabel"]').fill('Synthetic platform');
      await form.locator('[name="amountCents"]').fill('12.34');
      await form.locator('[name="fundId"]').selectOption('general');
      await form.locator('[name="confirmedNotDuplicate"]').check();
      await form.getByRole('button', { name: 'Record contribution' }).click();
      await page.getByText('Synthetic contribution unavailable', { exact: true }).waitFor();
      assert.equal(await form.locator('[name="amountCents"]').inputValue(), '12.34');
      await form.getByRole('button', { name: 'Record contribution' }).click();
      await page.locator('.sw-income-row').waitFor();
      assert.match(await page.locator('.sw-income-row').textContent(), /12\.34/);
      assert.match(await page.locator('.sw-income-form-status').textContent(), /Contribution recorded/);
      assert.deepEqual(incomeAttempts[0], incomeAttempts[1]);
      assert.equal(incomeAttempts[1].amountCents, 1234);
      assert.equal(incomeAttempts[1].sourceLabel, 'Synthetic platform');
      assert.equal(incomeAttempts[1].fundId, 'general');
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByTitle('Delete entry', { exact: true }).click();
      await page.locator('.sw-income-row').waitFor({ state: 'detached' });
      assert.equal(deleted, 1);
    },
    {
      '/stewardship/income/manual': (request) => {
        assert.equal(request.method(), 'GET');
        return { body: { entries } };
      },
      '/outside-gifts': (request) => {
        if (request.method() === 'GET') return { body: { gifts: [] } };
        const payload = body(request);
        incomeAttempts.push(payload);
        if (incomeAttempts.length === 1) return { status: 503, body: { error: 'Synthetic contribution unavailable' } };
        entries = [{ ...payload, id: 'synthetic-entry' }];
        return { body: {} };
      },
      '/stewardship/income/manual/synthetic-entry': (request) => {
        assert.equal(request.method(), 'DELETE');
        assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
        deleted++;
        entries = [];
        return { body: {} };
      },
    }
  );

  let meeting = null,
    meetingAttempts = [],
    patched = null;
  await scenario(
    'meeting defaults, repeaters, failed draft save, retry, edit, ready status, and preview links',
    async (page) => {
      await settled(page);
      await openParishReport(page, 'planning');
      await page.getByRole('button', { name: 'New packet', exact: true }).click();
      const form = page.locator('#stewardshipMeetingForm');
      assert.equal(await form.locator('[name="jurisdiction"]').inputValue(), entitled.jurisdiction);
      assert.equal(await form.locator('[name="address"]').inputValue(), '123 Test Street, Test City IL 60000');
      assert.equal(await form.locator('#stewardshipReportRows .stewardship-repeat-row').count(), 4);
      await form.locator('[name="title"]').fill('Synthetic <packet>');
      await form.locator('[name="totalIncome"]').fill('123.45');
      await form.getByRole('button', { name: 'Add nominee' }).click();
      const nominees = form.locator('#stewardshipNomineeRows .stewardship-repeat-row');
      assert.equal(await nominees.count(), 2);
      await nominees.last().getByRole('button', { name: 'Remove' }).click();
      await nominees.first().locator('[data-field="fullName"]').fill('Test Nominee');
      await form.getByRole('button', { name: 'Save draft', exact: true }).click();
      await page.getByText(/Synthetic packet unavailable \[POST/).waitFor();
      assert.equal(await form.locator('[name="title"]').inputValue(), 'Synthetic <packet>');
      await form.getByRole('button', { name: 'Save draft', exact: true }).click();
      await page.getByText('Edit Annual Meeting Packet', { exact: true }).waitFor();
      assert.deepEqual(meetingAttempts[0], meetingAttempts[1]);
      assert.equal(meetingAttempts[1].financialSummary.totalIncome, 123.45);
      assert.equal(meetingAttempts[1].nominees[0].fullName, 'Test Nominee');
      const preview = new URL(
        await form.getByRole('link', { name: 'Preview', exact: true }).getAttribute('href'),
        origin
      );
      assert.equal(preview.pathname, '/parish/stewardship/annual-meetings/synthetic-meeting/preview');
      assert.equal(preview.searchParams.get('parishId'), parish.parishId);
      assert.equal(preview.searchParams.get('t'), 'synthetic-session-token');
      await page.locator('#parishPlusMeetingsPane').getByRole('button', { name: 'Edit', exact: true }).click();
      await form.locator('[name="title"]').waitFor();
      await form.getByRole('button', { name: 'Mark ready', exact: true }).click();
      await page.locator('#parishPlusPacketsState').filter({ hasText: 'Ready' }).waitFor();
      assert.equal(patched.status, 'ready');
      assert.equal(await page.locator('.pdx-pp-meeting-title').textContent(), 'Synthetic <packet>');
    },
    {
      '/stewardship': () => ({ body: { stewardship: activeStatus, meetings: meeting ? [meeting] : [] } }),
      '/stewardship/meetings': (request) => {
        const payload = body(request);
        meetingAttempts.push(payload);
        if (meetingAttempts.length === 1) return { status: 503, body: { error: 'Synthetic packet unavailable' } };
        meeting = { ...payload, id: 'synthetic-meeting', financialSummary: { totalIncomeCents: 12345 } };
        return { body: { meeting } };
      },
      '/stewardship/meetings/synthetic-meeting': (request) => {
        if (request.method() === 'PATCH') {
          patched = body(request, 'PATCH');
          meeting = { ...meeting, ...patched };
        }
        return { body: { meeting } };
      },
    }
  );

  let failMetrics = false,
    nudges = 0;
  await scenario(
    'metrics failure and recovery, report year, and synthetic donor nudge preview/retry',
    async (page) => {
      await settled(page);
      failMetrics = true;
      await page.evaluate((y) => loadGivingMetricsPanel(y), year - 1);
      assert.ok((await page.locator('#givingMetricsPane').textContent()).includes('Synthetic metrics unavailable'));
      failMetrics = false;
      await page.evaluate((y) => loadGivingMetricsPanel(y), year - 1);
      assert.equal(await page.locator('#givingMetricsPane .sw-kpi-grid').count(), 1);
      await page.locator('.sw-section-nav [data-sw-view="reports"]').click();
      await page.locator('#stewardshipReportMonth').fill(`${year - 1}-07`);
      await page.locator('#stewardshipReportMonth').dispatchEvent('change');
      await openParishReport(page, 'monthly');
      assert.equal(await page.locator('#financialReportMonth').inputValue(), `${year - 1}-07`);
      const report = new URL(await page.evaluate(() => stewardshipMonthlyReportUrl()), origin);
      assert.equal(report.searchParams.get('year'), String(year - 1));
      assert.equal(report.searchParams.get('month'), `${year - 1}-07`);
      const financialReport = new URL(await page.evaluate(() => stewardshipMonthlyFinancialReportUrl()), origin);
      assert.equal(financialReport.searchParams.get('month'), `${year - 1}-07`);
      assert.equal(financialReport.searchParams.get('year'), String(year - 1));
      await page.locator('#nav-givers').click();
      await page.locator('#nudgeBtn').click();
      await page.locator('.sw-nudge-email').waitFor();
      assert.equal(await page.locator('.sw-nudge-email').textContent(), 'donor@example.test');
      await page.locator('#nudgeSendBtn').click();
      await page.getByText('Synthetic nudge unavailable', { exact: true }).waitFor();
      assert.equal(await page.locator('#nudgeSendBtn').isEnabled(), true);
      await page.locator('#nudgeSendBtn').click();
      await page
        .locator('#nudgeAdminBody')
        .getByText(/1 nudge sent/)
        .waitFor();
      assert.equal(nudges, 2);
    },
    {
      '/stewardship/giving/summary': () =>
        failMetrics
          ? { status: 503, body: { error: 'Synthetic metrics unavailable' } }
          : defaults['/stewardship/giving/summary'],
      '/stewardship/nudge': (request) => {
        if (request.method() === 'POST') {
          assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
          nudges++;
          return nudges === 1 ? { status: 503, body: { error: 'Synthetic nudge unavailable' } } : { body: { sent: 1 } };
        }
        return {
          body: {
            year,
            thresholdActive: true,
            behind: [{ donorEmail: 'donor@example.test', pledgeCents: 100000, givenCents: 1000, expectedCents: 50000 }],
          },
        };
      },
    }
  );
} finally {
  await browser.close();
}
