import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { openParishFixture, parish } from './lib/parish-browser-fixture.mjs';

const bank = { id: 'checking', name: 'Operating checking', ledgerAccountId: 'bank-ledger' };
const savings = { id: 'savings', name: 'Savings', ledgerAccountId: 'savings-ledger' };
const fund = {
  id: 'general',
  code: 'GEN',
  name: 'General Operating Fund',
  isDefault: true,
  isActive: true,
  restrictionType: 'unrestricted',
};
const { promise: releaseBills, resolve: finishBills } = Promise.withResolvers();
const recentDeposits = [
  { id: 'recent', entryNumber: 'JE-1052', description: 'Foundation check · Building purchase and repairs', status: 'posted', totalDebits: 100000, entryDate: '2026-11-23', bankMatch: { accountCount: 2, matchedAccountCount: 0 } },
  { id: 'partly-matched', entryNumber: 'JE-1051', description: 'Capital gift · Checking and savings', status: 'posted', totalDebits: 50000, entryDate: '2026-11-20', bankMatch: { accountCount: 2, matchedAccountCount: 1 } },
  { id: 'matched', entryNumber: 'JE-1050', description: 'Sunday offering deposit', status: 'posted', totalDebits: 32500, entryDate: '2026-11-17', bankMatch: { accountCount: 1, matchedAccountCount: 1 } },
];
const browser = await chromium.launch({ headless: true });

try {
  for (const tier of ['advanced_operations', 'core']) {
    const parishTier = tier === 'advanced_operations';
    const bankAccounts = parishTier ? [bank, savings] : [];
    let matched = false;
    let matchAttempts = 0;
    let completed = false;
    let expensePosted = false;
    let purchaseDrafts = 0;
    let purchasePosts = 0;
    let registrations = 0;
    const fiscal = { id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' };
    const closePeriod = { id: 'close-period', name: 'October 2024', startDate: '2024-10-01', endDate: '2024-10-31', status: 'open', fiscalStatus: 'open', version: 1 };
    const october = {
      id: 'oct',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      status: 'locked',
      fiscalStatus: 'open',
      version: 2,
    };
    const november = {
      id: 'nov',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      status: 'future',
      fiscalStatus: 'open',
      version: 1,
    };
    const statement = {
      id: 'statement',
      bankAccountName: bank.name,
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      endingBalance: 25000,
      version: 1,
      status: 'in_progress',
    };
    const candidate = {
      bankTransactionId: 'bank-row',
      journalLineId: 'book-row',
      bankDate: '2026-10-05',
      ledgerDate: '2026-10-05',
      bankDescription: 'Bank offering deposit',
      ledgerDescription: 'Sunday offering',
      amount: 25000,
      direction: 'credit',
      reasons: ['Exact amount'],
    };
    const accounting = {
      '/setup': {
        tier,
        overview: { currentFiscalYear: fiscal, periods: [closePeriod, october, november], canOpenPeriods: parishTier },
      },
      '/workspace-reference': {
        funds: [fund],
        fundCatalog: [fund, { ...fund, id: 'retired', code: 'OLD', name: 'Retired building fund', isActive: false }],
        accounts: [
          { id: 'office', name: 'Office supplies', category: 'expense' },
          {
            id: 'equipment',
            name: 'Equipment',
            accountNumber: '1500',
            category: 'asset',
            normalBalance: 'debit',
            cashFlowClassification: 'investing',
            isActive: true,
          },
          {
            id: bank.ledgerAccountId,
            accountNumber: '1010',
            name: bank.name,
            category: 'asset',
            isActive: true,
            isPostingAccount: true,
          },
          {
            id: savings.ledgerAccountId,
            accountNumber: '1020',
            name: savings.name,
            category: 'asset',
            isActive: true,
            isPostingAccount: true,
          },
        ],
      },
      '/journals': { entries: [] },
      '/general-ledger': { rows: [] },
      '/reports/trial-balance': { report: {} },
      '/reports/statement-of-activities': {
        report: {
          startDate: '2026-01-01',
          endDate: '2026-10-31',
          totals: { revenue: 156000, expenses: 62000, changeInNetAssets: 94000 },
          rows: [{ accountNumber: '4000', accountId: 'acct_4000', category: 'revenue', amount: 140000 }, { accountNumber: '4300', category: 'revenue', amount: 16000 }, { accountNumber: '5000', accountName: 'Private expense details', category: 'expense', amount: 62000 }],
        },
      },
      '/reports/statement-of-financial-position': { report: { totals: { assets: 243580, liabilities: 58120, netAssets: 185460 } } },
      '/reports/fund-activity': {
        report: { rows: [{ fundId: fund.id, name: fund.name, restrictionType: 'unrestricted', endingBalance: 94000 }] },
      },
      '/recurring-transactions': { items: [] },
      '/ledger/status': { status: { operational: true } },
    };
    const api = {
      '/session-activity': { body: { ok: true } },
      '/portability/recovery': { body: {} },
      '/accounting-access/activation': { body: { completed: true } },
      '/accounting/close/workspace': { status: 403, body: { error: 'Forbidden' } },
      ...Object.fromEntries(Object.entries(accounting).map(([path, body]) => ['/accounting' + path, { body }])),
      '/accounting/bank/accounts': (request) => {
        if (request.method() === 'GET') return { body: { accounts: bankAccounts } };
        const values = request.postDataJSON();
        const entry = [bank, savings].find((item) => item.ledgerAccountId === values.ledgerAccountId);
        assert.ok(entry);
        assert.equal(values.isDefault, bankAccounts.length === 0);
        const account = { ...entry, version: 1, accountType: values.accountType };
        bankAccounts.push(account);
        return { status: 201, body: { account } };
      },
      '/accounting/bank/accounts/checking': (request) => {
        const { expectedVersion, patch } = request.postDataJSON();
        assert.equal(expectedVersion, 1);
        assert.equal(patch.institutionName, 'Parish Credit Union');
        bankAccounts[0] = { ...bankAccounts[0], ...patch, version: 2 };
        return { body: { account: bankAccounts[0] } };
      },
      '/accounting/bank/transfers': (request) => {
        if (request.method() === 'GET') return { body: { transfers: [], nextOffset: null } };
        const body = request.postDataJSON();
        assert.equal(body.fromAccountId, bank.ledgerAccountId);
        assert.equal(body.toAccountId, savings.ledgerAccountId);
        assert.equal(body.fundId, fund.id);
        assert.equal(body.amount, 2500);
        assert.match(body.operationKey, /^[a-f0-9-]{36}$/i);
        return { status: 201, body: { ok: true, entry: { id: 'transfer' } } };
      },
      '/accounting/bank/reconciliations': () => ({
        body: { sessions: [{ ...statement, status: completed ? 'completed' : 'in_progress' }] },
      }),
      '/accounting/bank/reconciliations/statement': () => ({
        body: {
          reconciliation: {
            ...statement,
            bankAccount: bank,
            ledgerEndingBalance: 25000,
            difference: matched ? 0 : 25000,
          },
        },
      }),
      '/accounting/bank/reconciliations/statement/suggestions': () => ({
        body: {
          suggestions: matched ? [] : [candidate],
          bankItems: matched
            ? []
            : [{ id: 'bank-row', date: candidate.bankDate, description: candidate.bankDescription, amount: 25000 }],
          ledgerItems: [],
        },
      }),
      '/accounting/bank/reconciliations/statement/matches': (request) => {
        assert.deepEqual(request.postDataJSON(), {
          bankTransactionIds: ['bank-row'],
          journalLineIds: ['book-row'],
          matchType: 'one_to_one',
        });
        if (++matchAttempts === 1)
          return { status: 409, body: { message: 'This match changed. Review the entries and try again.' } };
        matched = true;
        return { body: { ok: true } };
      },
      '/accounting/bank/reconciliations/statement/complete': (request) => {
        assert.deepEqual(request.postDataJSON(), { expectedVersion: 1 });
        completed = true;
        return { body: { ok: true } };
      },
    };
    if (parishTier) {
      const october = { ...closePeriod, fiscalYearId: fiscal.id };
      api['/accounting/adjustments'] = { body: { adjustments: [] } };
      api['/accounting/adjustments/templates'] = { body: { templates: [] } };
      let closeSession;
      api['/accounting/close/workspace'] = () => ({
        body: { fiscalYears: [fiscal], periods: [october], sessions: closeSession ? [closeSession] : [] },
      });
      api['/accounting/close/sessions'] = (request) => {
        assert.deepEqual(request.postDataJSON(), {
          closeType: 'month_end',
          fiscalYearId: fiscal.id,
          accountingPeriodId: october.id,
        });
        closeSession = {
          id: 'monthly-close',
          closeType: 'month_end',
          accountingPeriodId: october.id,
          version: 1,
          status: 'draft',
        };
        return { body: { session: closeSession } };
      };
      api['/accounting/close/sessions/monthly-close/validate'] = () => {
        closeSession = {
          ...closeSession,
          status: 'blocked',
          lastValidatedAt: '2026-10-31T16:00:00Z',
          summary: { blockers: 1 },
          checks: [
            { code: 'journals.open_drafts', label: 'Journal drafts reviewed', status: 'passed' },
            { code: 'integrations.exceptions', label: 'Integration exceptions reviewed', status: 'passed' },
            { code: 'payables.review', label: 'Payables reviewed', status: 'warning' },
            { code: 'bank.required_reconciliations', label: 'Match all bank statements', status: 'failed', blocking: true },
            { code: 'ledger.trial_balance', label: 'Trial balance balances', status: 'pending', blocking: true },
          ],
        };
        return { body: { session: closeSession } };
      };
      api['/accounting/close/sessions/monthly-close'] = () => ({ body: { session: closeSession } });
      api['/accounting/payables/overview'] = async () => {
        await releaseBills;
        return { body: { overview: { awaitingApproval: 2, openPayables: 34500 } } };
      };
      for (const resource of [
        'bills',
        'vendors',
        'payments',
        'payment-runs',
        'recurring-bills',
        'aging',
        '1099-summary',
      ]) {
        api[`/accounting/payables/${resource}`] = { body: {} };
      }
      api['/accounting/payables/bills'] = {
        body: {
          actions: { enter: true, approve: true, pay: true },
          bills: [
            {
              id: 'my-bill',
              vendorName: 'Office vendor',
              status: 'submitted',
              needsOtherApprover: true,
              amountDue: 10000,
              version: 1,
            },
            {
              id: 'other-bill',
              vendorName: 'Internet provider',
              status: 'submitted',
              needsOtherApprover: false,
              amountDue: 24500,
              version: 1,
            },
          ],
        },
      };
      api['/accounting/payables/vendors'] = {
        body: { vendors: [{ id: 'vendor', displayName: 'Office vendor', status: 'active' }] },
      };
      api['/accounting/budgets'] = {
        body: { budgets: [{ id: 'approved-budget', fiscalYearId: fiscal.id, versionNumber: 2, status: 'approved' }] },
      };
      api['/accounting/budgets/approved-budget/variance'] = {
        body: { report: { budget: { name: 'Parish plan', versionNumber: 2 }, throughDate: '2026-10-31', rows: [{ category: 'revenue', budget: 180000, actual: 156000 }, { category: 'expense', budget: 70000, actual: 62000 }] } },
      };
    }
    api['/accounting/journals'] = (request) => {
      if (request.method() === 'GET') {
        const params = new URL(request.url()).searchParams;
        const entries = matched ? recentDeposits : recentDeposits.map((deposit) =>
          deposit.id === 'matched' ? { ...deposit, bankMatch: { accountCount: 1, matchedAccountCount: 0 } } : deposit
        );
        if (params.get('sort') === 'activity') {
          assert.equal(params.get('limit'), '5');
          return { body: { entries } };
        }
        if (params.get('status') === 'unposted') {
          assert.equal(params.get('from'), closePeriod.startDate);
          assert.equal(params.get('to'), closePeriod.endDate);
          return { body: { entries: [] } };
        }
        return { body: { entries } };
      }
      const { lines } = request.postDataJSON();
      if (lines[0].accountId === 'equipment') {
        ++purchaseDrafts;
        assert.equal(lines[0].debitAmount, 6400);
        assert.equal(lines[1].accountId, bank.ledgerAccountId);
        assert.equal(lines[1].creditAmount, 6400);
        return { body: { entry: { id: 'asset-purchase', version: 1 } } };
      }
      assert.equal(lines[0].accountId, 'office');
      assert.equal(lines[0].debitAmount, 1645);
      assert.equal(lines[1].accountId, bank.ledgerAccountId);
      assert.equal(lines[1].creditAmount, 1645);
      return { body: { entry: { id: 'paid-expense', version: 1 } } };
    };
    api['/accounting/periods/open'] = (request) => {
      assert.ok(parishTier);
      assert.deepEqual(request.postDataJSON(), { periodId: 'nov', expectedVersion: 1 });
      Object.assign(november, { status: 'open', version: 2 });
      return { body: { ok: true, period: november } };
    };
    api['/accounting/journals/paid-expense/validate'] = { body: { validation: { ok: true } } };
    api['/accounting/journals/paid-expense/post'] = () => {
      expensePosted = true;
      return { body: { ok: true } };
    };
    api['/accounting/journals/asset-purchase/validate'] = { body: { validation: { ok: true } } };
    api['/accounting/journals/asset-purchase/post'] = (request) => {
      assert.equal(request.postDataJSON().idempotencyKey, 'register-ui-asset-purchase-1');
      ++purchasePosts;
      return purchasePosts === 1 ? { status: 503, body: { error: 'Temporary posting error' } } : { body: { ok: true } };
    };
    api['/accounting/assets'] = (request) => {
      if (request.method() === 'POST') {
        ++registrations;
        assert.equal(request.postDataJSON().acquisitionLineId, 'equipment-debit');
        assert.equal(request.postDataJSON().cost, 6400);
        return { body: { asset: { id: 'registered-asset' } } };
      }
      return { body: { totals: { cost: 0, accumulated: 0, netBookValue: 0 }, rows: [] } };
    };
    api['/accounting/assets/acquisition-lines'] = (request) => {
      assert.equal(new URL(request.url()).searchParams.get('journalId'), 'asset-purchase');
      return { body: { rows: [{ id: 'equipment-debit', available: 6400, entry_date: '2026-10-10', description: 'Equipment', account_name: 'Equipment' }] } };
    };
    api['/accounting/assets/opening-lines'] = { body: { rows: [] } };
    api['/accounting/assets/registered-asset'] = {
      body: {
        asset: {
          id: 'registered-asset', name: 'Parish equipment', tag: 'EQ-001', version: 1, cost: 6400,
          acquisition_date: '2026-10-10', in_service_date: '2026-10-10', insurance_value: 0, salvage: 0,
        },
        source: { journal_entry_id: 'asset-purchase' },
        movements: [],
        schedule: [],
      },
    };
    api['/accounting/attachments'] = { body: { attachments: [] } };
    api['/accounting/integrations/give-stripe/settings'] = { body: { settings: {} } };
    api['/accounting/integrations/give-stripe/overview'] = { body: { overview: {} } };
    api['/accounting/integrations/give-stripe/clearing'] = { body: { clearing: {} } };
    api['/accounting/ledger/gift-trace'] = (request) => {
      const reference = new URL(request.url()).searchParams.get('reference');
      assert.ok(['pi_sunday_gift', 'pi_unlinked'].includes(reference));
      const journal = {
        journal_entry_id: 'sunday-gift',
        entry_number: 'JE-0042',
        journal_status: 'posted',
        status: 'posted',
      };
      return {
        body: {
          trace: {
            gifts: [
              {
                id: 'cs_sunday_gift',
                paymentIntentId: reference,
                amountCents: 2500,
                fund: 'General Operating Fund',
                date: '2026-10-05',
                paymentStatus: 'paid',
                ledgerEvents: [
                  { ...journal, source_type: 'donation_succeeded', source_event_id: 'give:cs_sunday_gift:succeeded' },
                ],
                payouts: reference === 'pi_unlinked' ? [] : [
                  {
                    payout_id: 'po_sunday_gift',
                    balance_transaction_id: 'txn_sunday_gift',
                    report_month: '2026-10',
                    net_cents: 2400,
                    journals: [
                      {
                        ...journal,
                        source_type: 'stripe_payout_paid',
                        bankMatches: [{ status: 'completed', end_date: '2026-10-31' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      };
    };
    const backfillRequests = [];
    api['/accounting/integrations/give-stripe/gift-payout-backfill'] = (request) => {
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['x-agapay-accounting-token'], 'synthetic-token');
      const { month } = request.postDataJSON();
      const retried = backfillRequests.includes(month);
      backfillRequests.push(month);
      if (month === '2026-07') return { body: { complete: true, links: 4, alreadyComplete: retried } };
      assert.equal(month, '2026-08');
      if (!retried) return { status: 502, body: { error: 'Stripe temporarily unavailable.' } };
      return { body: { complete: false, links: 2, issues: ['A payout still needs review.'] } };
    };
    api['/accounting/journals/sunday-gift'] = {
      body: {
        entry: {
          postingDate: '2026-10-05',
          lines: [
            {
              accountNumber: '1030',
              accountName: 'Stripe clearing',
              fundName: 'General Operating Fund',
              debitAmount: 2500,
              creditAmount: 0,
            },
          ],
        },
      },
    };
    api['/accounting/commerce/overview'] = { body: { overview: {} } };
    api['/accounting/integrations/give-stripe/payout-alerts'] = (request) => {
      assert.equal(new URL(request.url()).searchParams.get('month'), '2026-10');
      assert.equal(request.headers()['x-agapay-accounting-token'], 'synthetic-token');
      return {
        body: {
          available: true,
          complete: true,
          month: '2026-10',
          checked: 2,
          alerts: [{ payoutId: 'po_test', code: 'amount_mismatch', currency: 'USD', stripeCents: 2400, ledgerCents: 2100 }],
        },
      };
    };
    api['/accounting/migration/sessions'] = { body: { sessions: [] } };
    api['/stewardship/attendance'] = { body: { points: [], summary: {}, range: { weeks: 52 } } };
    const fundActivityRead = api['/accounting/reports/fund-activity'];
    api['/accounting/reports/fund-activity'] = (request) => {
      const url = new URL(request.url());
      if (url.searchParams.get('from') === '2026-10-01') {
        return { body: { report: { rows: [{ fundId: fund.id, name: fund.name, restrictionType: 'unrestricted', endingBalance: 94000 }, { name: 'Building reserve', restrictionType: 'donor_restricted_temporary', endingBalance: 76000 }] } } };
      }
      return typeof fundActivityRead === 'function' ? fundActivityRead(request) : fundActivityRead;
    };
    const reportReads = [];
    const reportRoutes = new Set([
      '/setup', '/workspace-reference', '/general-ledger', '/assets', '/budgets', '/budgets/approved-budget/variance',
      '/reports/statement-of-activities', '/reports/statement-of-financial-position', '/reports/fund-activity',
    ]);
    for (const [path, response] of Object.entries(api)) {
      if (!path.startsWith('/accounting/') || !reportRoutes.has(path.slice('/accounting'.length))) continue;
      api[path.replace('/accounting/', '/accounting-reports/')] = (request) => {
        reportReads.push(path);
        assert.equal(request.method(), 'GET');
        assert.equal(request.headers().authorization, 'Bearer synthetic-session-token');
        assert.equal(request.headers()['x-agapay-accounting-token'], undefined);
        return typeof response === 'function' ? response(request) : response;
      };
    }
    const fixture = await openParishFixture(
      browser,
      () => ({
        parish: { ...parish, subscriptionTier: 'parish', accountingAvailable: true, entitlements: { modules: { stewardshipHealth: { included: true }, accounting: { included: true } } } },
      }),
      api
    );
    try {
      const { page, context } = fixture;
      const assetRequests = [];
      page.on('request', (request) => assetRequests.push(new URL(request.url()).pathname));
      await context.addInitScript(() => {
        sessionStorage.setItem(
          'agapay.accountingStaff.synthetic-parish',
          JSON.stringify({
            profile: { id: 'test-treasurer' },
            token: 'synthetic-token',
            expiresAt: '2099-01-01T00:00:00Z',
          })
        );
      });
      await page.clock.setFixedTime(new Date('2026-11-24T18:00:00Z'));
      await fixture.open();
      const pane = page.locator('#accountingPane');
      const accountingNav = page.locator('#nav-accounting');
      const reportsNav = page.locator('#nav-tier-giving-plus #nav-accounting-reports');
      await reportsNav.click();
      await page.locator('#parishReportsAccounting').click();
      const books = page.locator('#tab-accounting-reports #parish-report-books');
      await books.getByRole('heading', { name: 'Accounting reports', exact: true }).waitFor();
      assert.equal(await reportsNav.getAttribute('aria-current'), 'page');
      assert.equal(await pane.isVisible(), false);
      assert.ok(reportReads.includes('/accounting/setup'));
      await books.getByRole('button', { name: /^Income Statement Income and expenses/ }).click();
      await books.locator('.acct-statement').waitFor();
      assert.ok(reportReads.includes('/accounting/reports/statement-of-activities'));
      await accountingNav.click();
      await page.locator('#nav-accounting[aria-current=page]').waitFor();
      const assertSingleActionRow = async (selector) => {
        const buttons = pane.locator(selector);
        assert.equal(await buttons.count(), parishTier ? 6 : 5);
        assert.ok(
          await buttons.evaluateAll((elements) => {
            const firstTop = elements[0].getBoundingClientRect().top;
            return elements.every(
              (button) =>
                Math.abs(button.getBoundingClientRect().top - firstTop) < 1 &&
                button.scrollWidth <= button.clientWidth + 1
            );
          }),
          'Accounting shortcuts should share one row without clipping'
        );
      };
      await pane.getByRole('heading', { name: 'Record activity' }).waitFor();
      assert.ok(!assetRequests.includes('/parish/features/accounting/assets.js'));
      assert.ok(!assetRequests.includes('/parish/features/accounting/migration.js'));
      await assertSingleActionRow('.acct-treasurer-start .acct-command-actions > button');
      assert.equal(await pane.getByRole('heading', { name: 'Posting periods', exact: true }).count(), 0);
      assert.equal(await page.locator('[data-accounting-view]:visible').count(), parishTier ? 2 : 1);
      const workspaceNav = page.getByRole('navigation', { name: 'Accounting workspaces' });
      assert.equal(await workspaceNav.getByRole('button').count(), parishTier ? 9 : 7);
      assert.equal(await workspaceNav.getByRole('button', { name: 'Commerce', exact: true }).count(), parishTier ? 1 : 0);
      assert.equal(await workspaceNav.getByRole('button', { name: 'More tools' }).count(), 0);
      await pane.getByText('1 in progress', { exact: true }).waitFor();
      await pane.getByText(parishTier ? 'No close in progress' : 'Status unavailable', { exact: true }).waitFor();
      await pane.getByText('$1,560.00', { exact: true }).waitFor();
      assert.equal(await pane.getByRole('button', { name: 'Enter a bill' }).count(), parishTier ? 1 : 0);
      const budgetTab = workspaceNav.getByRole('button', { name: 'Budgets', exact: true });
      assert.equal(await budgetTab.count(), parishTier ? 1 : 0);
      assert.equal(await workspaceNav.getByRole('button', { name: /Reports/ }).count(), 0);
      assert.equal(await page.locator('[data-accounting-view="funds"]').count(), 0);
      await pane.getByRole('heading', { name: 'Fund balances' }).waitFor();
      await pane.locator('.acct-fund-bars').getByText('$940.00', { exact: true }).waitFor();
      const jumpNav = page.getByRole('navigation', { name: 'On this page' });
      const checklist = pane.getByRole('region', { name: 'Month-end checklist' });
      assert.equal(await pane.getByRole('region', { name: 'Reports', exact: true }).count(), 0);
      await checklist.waitFor();
      if (!parishTier) await page.setViewportSize({ width: 390, height: 900 });
      for (const [label, section] of [
        ['Record activity', 'activity'],
        ['Financial summary', 'summary'],
        ['Fund balances', 'funds'],
        ['Month-end checklist', 'month-end'],
        ['Fund directory', 'directory'],
        ['Chart of accounts', 'accounts'],
      ]) {
        await jumpNav.getByRole('button', { name: label, exact: true }).click();
        const destination = pane.locator(`[data-accounting-overview-section="${section}"]`);
        assert.equal(await destination.evaluate((element) => element.contains(document.activeElement)), true);
        assert.equal(await destination.evaluate((element) => !(element instanceof HTMLDetailsElement) || element.open), true);
        const heading = destination.locator('summary, h2, h3').first();
        const box = (await heading.count()) ? await heading.boundingBox() : await destination.boundingBox();
        const header = await page.locator('.acct-suite-header').boundingBox();
        assert.ok(box && header && box.y >= header.y + header.height - 1, `${label} must land below the sticky header`);
      }
      if (!parishTier) await page.setViewportSize({ width: 1280, height: 720 });
      await pane.getByRole('button', { name: 'Assets', exact: false }).click();
      await pane.locator('.acct-fund-account-group-body').getByText(bank.name, { exact: true }).waitFor();
      assert.equal(await pane.getByText('Retired building fund', { exact: true }).count(), 0);
      await pane.getByRole('button', { name: 'Show archived & unused' }).click();
      await pane.getByText('Retired building fund', { exact: true }).waitFor();
      assert.equal(await pane.getByRole('button', { name: 'Open fund report', exact: true }).count(), 0);
      await reportsNav.click();
      await page.locator('#parishReportsAccounting').click();
      await books.getByRole('searchbox', { name: 'Find a report' }).fill('cash flows');
      await books.getByRole('button', { name: /Statement of Cash Flows/ }).waitFor();
      await books.getByRole('searchbox', { name: 'Find a report' }).fill('Balance Sheet by Fund');
      await books.getByRole('button', { name: /Balance Sheet by Fund/ }).click();
      await books.getByRole('heading', { name: 'Balance Sheet by Fund', exact: true }).waitFor();
      assert.equal(await jumpNav.isVisible(), false);
      assert.equal(await reportsNav.getAttribute('aria-current'), 'page');
      await accountingNav.click();
      await pane.getByRole('button', { name: 'Record a non-cash gift' }).click();
      await pane.getByRole('heading', { name: 'Put a donated item on the books' }).waitFor();
      await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      if (parishTier) await pane.getByText('Checking bills…').waitFor();

      if (!parishTier) {
        await pane.getByRole('button', { name: 'Record a deposit' }).click();
        await pane.getByRole('heading', { name: 'Set up your deposit account' }).waitFor();
        const add = pane.locator('form[onsubmit="createAccountingBankAccount(event)"]');
        await add.locator('[name="name"]').fill(bank.name);
        await add.locator('[name="ledgerAccountId"]').selectOption(bank.ledgerAccountId);
        await add.getByRole('button', { name: 'Save bank account' }).click();
        await pane.getByRole('heading', { name: 'Record a deposit' }).waitFor();
        assert.equal(await pane.locator('[name="depositAccountId"]').inputValue(), bank.ledgerAccountId);
        await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
        await pane.getByRole('button', { name: 'Manage bank accounts' }).click();
        await pane.getByRole('button', { name: 'Edit bank account' }).click();
        await pane.locator('[name="institutionName"]').fill('Parish Credit Union');
        await pane.getByRole('button', { name: 'Save bank account' }).click();
        await pane.getByText('Parish Credit Union', { exact: true }).waitFor();
        await pane.getByRole('button', { name: 'Add bank account', exact: true }).click();
        await add.locator('[name="name"]').fill(savings.name);
        await add.locator('[name="accountType"]').selectOption('savings');
        await add.locator('[name="ledgerAccountId"]').selectOption(savings.ledgerAccountId);
        await add.getByRole('button', { name: 'Save bank account' }).click();
        await pane.getByText('Savings', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      }
      await pane.getByRole('button', { name: 'Match bank statements' }).click();
      await pane.getByRole('heading', { name: 'Match a bank statement' }).waitFor();
      await pane.getByRole('heading', { name: 'Import bank activity' }).waitFor();
      await page.locator('#accountingHomeContext').getByRole('heading', { name: 'Record activity' }).waitFor();
      assert.equal(
        await page.locator('[data-accounting-view][aria-current="page"]').getAttribute('data-accounting-view'),
        'overview'
      );
      if (parishTier) {
        const response = page.waitForResponse((res) => res.url().endsWith('/accounting/payables/overview'));
        finishBills();
        await response;
        await pane.getByRole('heading', { name: 'Match a bank statement' }).waitFor();
      }
      await pane.getByRole('button', { name: 'Review matches', exact: true }).click();
      await pane.getByText('Bank offering deposit', { exact: true }).waitFor();
      await pane.getByRole('button', { name: 'Confirm match', exact: true }).click();
      await pane
        .locator('.acct-statement-review')
        .getByText('This match changed. Review the entries and try again.')
        .waitFor();
      await pane.getByRole('button', { name: 'Confirm match', exact: true }).click();
      page.once('dialog', (dialog) => dialog.accept());
      await pane.getByRole('button', { name: 'Mark statement reconciled' }).click();
      await pane.getByText('completed', { exact: true }).waitFor();
      assert.ok(matched && completed);
      await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      await pane.getByRole('region', { name: 'Recent activity' }).getByRole('listitem')
        .filter({ hasText: 'Sunday offering deposit' }).getByText('Matched to bank', { exact: true }).waitFor();
      await pane.getByRole('button', { name: 'Record a transfer' }).click();
      await pane.locator('select[name="fromAccountId"]').selectOption(bank.ledgerAccountId);
      await pane.locator('select[name="toAccountId"]').selectOption(bank.ledgerAccountId);
      await pane.getByLabel('Amount', { exact: true }).fill('25.00');
      await pane.getByRole('button', { name: 'Save transfer' }).click();
      await pane.getByText('Choose two different bank accounts.', { exact: true }).waitFor();
      await pane.locator('select[name="toAccountId"]').selectOption(savings.ledgerAccountId);
      await pane.getByRole('button', { name: 'Save transfer' }).click();
      await pane
        .getByText('Transfer recorded. It will appear in both bank accounts for reconciliation.', { exact: true })
        .waitFor();
      await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      if (parishTier) {
        await pane.getByText('2 awaiting approval · $345.00 unpaid on posted bills').waitFor();
        await pane.getByRole('button', { name: 'Enter a bill' }).click();
        await pane.getByRole('heading', { name: 'Record a vendor bill' }).waitFor();
        await pane.getByRole('button', { name: 'Save draft bill' }).waitFor();
        await pane.getByText('Another approver is needed').waitFor();
        assert.equal(await pane.getByRole('button', { name: 'Approve bill', exact: true }).count(), 1);
        await page.locator('[data-accounting-view="overview"]').click();
        await budgetTab.click();
        await pane.getByRole('heading', { name: 'Budget versions', exact: true }).waitFor();
        assert.equal(await budgetTab.getAttribute('aria-current'), 'page');
        await pane.getByRole('button', { name: 'New budget', exact: true }).waitFor();
        await pane.getByRole('button', { name: 'Variance', exact: true }).click();
        await pane.getByRole('heading', { name: 'Parish plan', exact: true }).waitFor();
        await page.getByRole('button', { name: 'Overview', exact: true }).click();
      }

      await reportsNav.click();
      assert.equal(await page.getByRole('button', { name: /^Monthly Financial Summary/ }).count(), 0);
      await page.getByRole('button', { name: /^Council Financial Packet/ }).click();
      const council = page.locator('#tab-accounting-reports #parish-report-council');
      await council.getByRole('heading', { name: 'Parish council financial packet' }).waitFor();
      assert.equal(await reportsNav.getAttribute('aria-current'), 'page');
      assert.equal(await pane.isVisible(), false);
      assert.equal(await council.getByText('Parish plan · Version 2').count(), parishTier ? 1 : 0);
      if (parishTier) {
        await council.getByRole('heading', { name: 'Budget vs. Actual' }).waitFor();
        await council.getByText('$240.00 below plan', { exact: true }).waitFor();
        await council.getByText('$80.00 under budget', { exact: true }).waitFor();
      }
      await council.locator('#accountingCouncilDocument table').first().getByText('Closing month', { exact: true }).waitFor();
      await council.getByRole('heading', { name: 'Processing and platform expenses', exact: true }).waitFor();
      await council.getByRole('columnheader', { name: 'Opening', exact: true }).waitFor();
      await council.getByRole('heading', { name: 'Balance sheet', exact: true }).waitFor();
      const printed = page.waitForEvent('popup');
      await council.getByRole('button', { name: 'Print packet', exact: true }).click();
      const printWindow = await printed;
      await printWindow.getByRole('heading', { name: 'Fund balances' }).waitFor();
      if (parishTier) {
        const track = printWindow.locator('.acct-council-budget-track').first();
        assert.ok(await track.evaluate((node) => node.getBoundingClientRect().height > 0));
      }
      await printWindow.close();
      await reportsNav.click();
      await page.getByRole('button', { name: /^Congregation Finance Summary/ }).click();
      const congregation = page.locator('#tab-accounting-reports #parish-report-congregation');
      const summary = congregation.locator('.acct-congregation-sheet');
      await summary.getByText('$1,400', { exact: true }).waitFor();
      await summary.getByText('$620', { exact: true }).waitFor();
      await summary.getByText('Building reserve', { exact: true }).waitFor();
      assert.equal(await summary.getByText('General Operating Fund', { exact: true }).count(), 0);
      assert.equal(await summary.getByText('Private expense details', { exact: true }).count(), 0);
      const download = page.waitForEvent('download');
      await congregation.getByRole('button', { name: 'Download PDF', exact: true }).click();
      const financePdf = await download;
      assert.equal(financePdf.suggestedFilename(), 'congregation-finance-2026-10.pdf');
      assert.equal((await PDFDocument.load(await readFile(await financePdf.path()))).getPageCount(), 1);

      assert.equal(await pane.isVisible(), false);
      const accountingSession = await page.evaluate(() => {
        const key = 'agapay.accountingStaff.synthetic-parish';
        const session = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        return session;
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: /^Council Financial Packet/ }).click();
      await council.getByRole('heading', { name: 'Parish council financial packet' }).waitFor();
      assert.ok(await council.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await page.reload();
      await council.getByRole('heading', { name: 'Parish council financial packet' }).waitFor();
      assert.equal(await pane.isVisible(), false);
      await page.evaluate((session) => sessionStorage.setItem('agapay.accountingStaff.synthetic-parish', session), accountingSession);
      await page.setViewportSize({ width: 1280, height: 720 });

      await accountingNav.click();
      if (parishTier) {
        await pane.getByRole('button', { name: 'Close the books' }).click();
        await pane.getByRole('button', { name: 'Start month-end checklist' }).click();
        await pane.getByText('Match all bank statements', { exact: true }).waitFor();
        assert.equal(await pane.getByRole('button', { name: 'Complete close', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Overview', exact: true }).click();
        const monthEnd = pane.getByRole('region', { name: 'Month-end checklist' });
        await monthEnd.getByText('2 of 5 resolved', { exact: true }).waitFor();
        await monthEnd.getByRole('button', { name: /Match bank statements.*Needs attention/ }).waitFor();
        await monthEnd.getByRole('button', { name: 'Open close checks' }).click();
        await pane.getByText('Match all bank statements', { exact: true }).waitFor();
        const closeContext = page.locator('#accountingCloseContext');
        await pane.getByRole('button', { name: 'Match bank statements', exact: true }).click();
        await pane.getByRole('heading', { name: 'Match a bank statement' }).waitFor();
        assert.equal(await pane.locator('input[name="startDate"]').inputValue(), closePeriod.startDate);
        assert.equal(await workspaceNav.getByRole('button', { name: 'Close the books' }).getAttribute('aria-current'), 'page');
        await closeContext.getByRole('button', { name: 'Recheck and return' }).click();
        await pane.getByText('Match all bank statements', { exact: true }).waitFor();
        await pane.getByRole('button', { name: 'Review journal entries', exact: true }).click();
        await pane.getByText('No unposted entries', { exact: true }).waitFor();
        await closeContext.getByRole('button', { name: 'Back to checklist' }).click();
        await pane.getByText('Match all bank statements', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Overview', exact: true }).click();
      }
      const activity = pane.getByRole('region', { name: 'Recent activity' });
      const foundation = activity.getByRole('listitem').filter({ hasText: recentDeposits[0].description });
      await foundation.getByText('Posted', { exact: true }).waitFor();
      assert.equal(await foundation.locator('.acct-journal-status').count(), 1);
      await activity.getByText('Matched 1 of 2 bank accounts', { exact: true }).waitFor();
      await activity.getByText('Matched to bank', { exact: true }).waitFor();
      await activity.getByRole('button', { name: 'View journal entries' }).click();
      await pane.getByRole('columnheader', { name: 'Ledger status' }).waitFor();
      await pane.getByRole('columnheader', { name: 'Bank match' }).waitFor();
      await pane.getByRole('row').filter({ hasText: recentDeposits[0].description }).getByText('Ready for reconciliation', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Overview', exact: true }).click();
      await activity.getByRole('button', { name: 'Bank reconciliation', exact: true }).click();
      await pane.getByRole('heading', { name: 'Match a bank statement' }).waitFor();
      await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      await pane.getByRole('button', { name: 'Record a paid expense' }).click();
      await pane.getByRole('heading', { name: 'Tell us what you paid for' }).waitFor();
      await pane.getByLabel('Paid to', { exact: true }).fill('Office store');
      await pane.getByLabel('Amount', { exact: true }).fill('16.45');
      await pane.locator('select[name="offsetAccountId"]').selectOption('office');
      await pane.getByRole('button', { name: 'Record expense', exact: true }).click();
      await pane.getByText('$16.45 expense recorded.', { exact: true }).waitFor();
      assert.ok(expensePosted);
      await page.getByRole('button', { name: 'Back to overview', exact: true }).click();
      await pane.getByRole('button', { name: 'Record a deposit' }).click();
      await pane.getByRole('heading', { name: 'Record a deposit' }).waitFor();
      assert.equal(await pane.getByLabel('Where did the money go?').inputValue(), 'bank-ledger');
      const depositDate = pane.locator('input[name="entryDate"]');
      const postingStatus = pane.locator('#depositPostingPeriodStatus');
      const openNovember = pane.getByRole('button', { name: 'Open November 2026', exact: true });
      await depositDate.fill('2026-10-23');
      await postingStatus.getByText('October 2026 · Locked', { exact: true }).waitFor();
      await depositDate.fill('2026-11-23');
      await postingStatus.getByText('November 2026 · Unopened', { exact: true }).waitFor();
      assert.equal(await openNovember.isVisible(), parishTier);
      if (parishTier) {
        const description = pane.locator('input[name="description"]');
        await description.fill('Foundation grant');
        page.once('dialog', (dialog) => dialog.accept());
        await openNovember.click();
        await postingStatus.getByText('November 2026 · Open', { exact: true }).waitFor();
        assert.equal(await depositDate.inputValue(), '2026-11-23');
        assert.equal(await description.inputValue(), 'Foundation grant');
      } else {
        await postingStatus.getByText(/Ask your treasurer or rector/).waitFor();
      }
      const splitFunds = pane.getByRole('button', { name: 'Split this deposit across funds', exact: true });
      const splitBank = pane.locator('summary').filter({ hasText: 'Split this check between two bank accounts' });
      const secondBank = pane.getByLabel('Second bank account');
      assert.ok(await splitFunds.isVisible());
      assert.ok(await splitBank.isVisible());
      assert.equal(await secondBank.isVisible(), false);
      await splitBank.press('Enter');
      await secondBank.waitFor();
      await splitBank.press('Enter');
      assert.equal(await secondBank.isVisible(), false);
      await splitFunds.press('Enter');
      const total = pane.getByLabel('Total deposit amount');
      assert.ok(await total.evaluate((element) => element === document.activeElement));
      assert.equal(await splitFunds.isVisible(), false);
      await pane.getByRole('button', { name: 'Use one allocation', exact: true }).press('Enter');
      assert.ok(await splitFunds.evaluate((element) => element === document.activeElement));
      await page.getByRole('button', { name: 'Overview', exact: true }).click();
      await workspaceNav.getByRole('button', { name: 'Setup & controls', exact: true }).click();
      await pane.getByRole('button', { name: /^Posting periods/ }).click();
      await pane.getByRole('heading', { name: 'Posting periods', exact: true }).waitFor();
      await pane
        .getByRole('listitem')
        .filter({ hasText: 'October 2026' })
        .getByText('Locked', { exact: true })
        .waitFor();
      await page.getByRole('button', { name: 'Overview', exact: true }).click();
      await reportsNav.click();
      await page.locator('#parishReportsAccounting').click();
      await books.getByRole('button', { name: /Income and expenses/ }).click();
      await books.locator('input[name="start"]').waitFor();
      await accountingNav.click();
      await pane.getByRole('heading', { name: 'Record activity' }).waitFor();

      await workspaceNav.getByRole('button', { name: 'Funds & assets' }).click();
      await pane.getByRole('button', { name: 'Fixed assets & depreciation' }).click();
      await pane.getByRole('heading', { name: 'Assets, clearly accounted for.' }).waitFor();
      assert.equal(assetRequests.filter((path) => path === '/parish/features/accounting/assets.js').length, 1);
      await workspaceNav.getByRole('button', { name: 'Setup & controls' }).click();
      await page.evaluate(() => window.setAccountingView('setup'));
      await pane.getByRole('button', { name: 'Open migration wizard' }).click();
      await pane.getByRole('heading', { name: 'Choose the source system' }).waitFor();
      assert.equal(assetRequests.filter((path) => path === '/parish/features/accounting/migration.js').length, 1);
      await workspaceNav.getByRole('button', { name: 'Money in & out' }).click();
      await page.locator('[data-accounting-view="ledger"]').click();
      await pane.locator('.acct-register-hero').waitFor();
      const giftTrace = pane.getByRole('region', { name: 'Trace an online gift' });
      await giftTrace.getByRole('textbox').fill('pi_sunday_gift');
      await giftTrace.getByRole('button', { name: 'Look up gift' }).click();
      await giftTrace.getByText('po_sunday_gift', { exact: true }).waitFor();
      await giftTrace.getByText('Gift received · Posted · JE-0042').click();
      await giftTrace.getByText('1030 · Stripe clearing · General Operating Fund', { exact: false }).waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await giftTrace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await page.clock.setFixedTime(new Date('2026-12-08T12:00:00Z'));
      await giftTrace.getByRole('textbox').fill('pi_unlinked');
      await giftTrace.getByRole('button', { name: 'Look up gift' }).click();
      await giftTrace.getByRole('button', { name: 'Check historical payouts' }).click();
      const backfill = pane.locator('#accountingGiftPayoutBackfill');
      const startMonth = backfill.getByLabel('Start month');
      const endMonth = backfill.getByLabel('End month');
      await startMonth.waitFor();
      assert.equal(await startMonth.inputValue(), '2026-10');
      assert.equal(await endMonth.inputValue(), '2026-11');
      assert.ok(await backfill.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await startMonth.fill('2026-07');
      await endMonth.fill('2026-08');
      await backfill.getByRole('button', { name: 'Check Stripe payouts' }).click();
      await backfill.getByRole('status').filter({ hasText: 'Stopped at 2026-08' }).waitFor();
      await backfill.getByRole('button', { name: 'Check Stripe payouts' }).click();
      await backfill.getByRole('status').filter({ hasText: '1 of 2 months fully checked.' }).waitFor();
      await backfill.getByText('2026-07 · Already checked · 4 verified payout links').waitFor();
      await backfill.getByText('A payout still needs review.').waitFor();
      assert.deepEqual(backfillRequests, ['2026-07', '2026-08', '2026-07', '2026-08']);
      await page.setViewportSize({ width: 1280, height: 720 });
      assert.ok(await backfill.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await page.getByRole('button', { name: 'Accountant view' }).click();
      await page.getByRole('button', { name: 'Overview', exact: true }).click();
      await pane.locator('.acct-suite-stats').waitFor();
      await assertSingleActionRow('.acct-home-action-grid > button');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'Treasurer view' }).click();
      assert.ok(await pane.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
      await pane.getByRole('button', { name: 'Record a deposit' }).click();
      await splitFunds.waitFor();
      await splitBank.click();
      await secondBank.waitFor();
      assert.ok(
        await pane.locator('.acct-simple-income').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
      );
      await page.getByRole('button', { name: 'Overview', exact: true }).click();
      await pane.getByRole('button', { name: /^Record an asset purchase/ }).click();
      await pane.getByLabel('Paid to').fill('Equipment vendor');
      await pane.getByLabel('Payment date').fill('2026-10-10');
      await pane.getByLabel('Amount', { exact: true }).fill('64');
      await pane.getByLabel('Fixed-asset account').selectOption('equipment');
      await pane.getByRole('button', { name: 'Post asset purchase' }).click();
      await pane.getByText('Temporary posting error').waitFor();
      await pane.getByRole('button', { name: 'Retry posting purchase' }).click();
      await pane.getByRole('button', { name: 'Register this asset' }).click();
      await pane.getByRole('heading', { name: 'Register a parish asset' }).waitFor();
      assert.equal(await pane.getByLabel('Acquisition entry').inputValue(), 'equipment-debit');
      assert.equal(await pane.getByLabel('Cost allocated to this asset').inputValue(), '64.00');
      await pane.getByLabel('Asset tag').fill('EQ-001');
      await pane.getByLabel('Asset name').fill('Parish equipment');
      await pane.getByLabel('Depreciation method').selectOption('none');
      await pane.getByRole('button', { name: 'Register asset', exact: true }).click();
      await pane.getByRole('heading', { name: 'Parish equipment' }).waitFor();
      assert.equal(purchaseDrafts, 1);
      assert.equal(purchasePosts, 2);
      assert.equal(registrations, 1);
      await page.evaluate(() => window.setAccountingView('integrations'));
      const payouts = pane.getByRole('region', { name: 'Stripe payout discrepancies' });
      await payouts.getByLabel('Month', { exact: true }).fill('2026-10');
      await payouts.getByRole('button', { name: 'Check payouts' }).click();
      await payouts.getByText('2 payouts checked, 1 to review.', { exact: false }).waitFor();
      await payouts.getByText('Stripe 24.00 USD, ledger 21.00 USD.', { exact: false }).waitFor();
      fixture.assertClean();
    } finally {
      await fixture.close();
    }
  }
} finally {
  finishBills();
  await browser.close();
}

console.log(
  'PASS - Treasurer home displays current statuses and opens bank statements, income, and reports independently.'
);
