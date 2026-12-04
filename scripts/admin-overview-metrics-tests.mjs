import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildAdminOverviewMetrics } from '../src/lib/admin-overview-metrics.js';
import { fetchSearchConsoleReport, loadAdminSearchConsole, SEARCH_CONSOLE_REPORT_KEY } from '../src/lib/admin-search-console.js';
import {
  buildChurchGivingCsv,
  loadAdminChurchGivingComparison,
  loadAdminGivingFunnel,
  loadAdminParishGivingMetrics,
  loadAdminPaymentAttention,
  loadAdminRecurringGivingMetrics,
  loadAdminReportedOutsideGiving,
  loadAdminUserActivity,
} from '../src/lib/admin-giving-impact.js';
import { processStripeWebhookEvent } from '../src/handlers/stripe.js';
import worker from '../src/worker.js';
import { createPasswordRecord } from '../src/lib/core.js';
import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';

const now = new Date('2026-09-30T12:00:00Z');
const rows = [
  { receivedAt: '2026-09-28T00:00:00Z', subscriptionStatus: 'active', subscriptionMonthlyCents: 7900 },
  { receivedAt: '2026-09-27T23:59:59Z', subscriptionStatus: 'trialing', subscriptionMonthlyCents: 14900 },
  { receivedAt: '2026-10-01T00:00:00Z', subscriptionStatus: 'free_forever', subscriptionMonthlyCents: 9900 },
  { receivedAt: '2026-09-29T12:00:00Z', subscriptionStatus: 'cancelled', subscriptionCancelledAt: '2026-09-29T13:00:00Z', subscriptionStatusHistory: [{ status: 'cancelled', at: '2026-09-29T13:00:00Z' }] },
  { subscriptionStatus: 'canceled', subscriptionUpdatedAt: now.toISOString() },
  { subscriptionStatus: 'active', subscriptionTier: 'giving', subscriptionAddOns: ['sacraments'] },
  { subscriptionStatus: 'active', subscriptionTier: 'diocese' },
  { subscriptionStatus: 'past_due', subscriptionMonthlyCents: 10000 },
  { subscriptionStatus: 'active', subscriptionMonthlyCents: 0 },
];
const result = buildAdminOverviewMetrics(rows, now);
assert.equal(result.weekStart, '2026-09-28T00:00:00.000Z');
assert.equal(result.totalRegistered, rows.length);
assert.equal(result.tierBreakdown.reduce((sum, tier) => sum + tier.count, 0), rows.length);
const breakdown = buildAdminOverviewMetrics([
  { subscriptionTier: 'mission' }, { subscriptionTier: 'starter' },
  { subscriptionTier: 'giving', subscriptionStatus: 'trialing' },
  { subscriptionTier: 'parish', subscriptionStatus: 'canceled' },
  { tier: 'diocese' }, { subscriptionTier: 'monastery_free' },
  {}, { subscriptionTier: 'retired-plan' },
], now);
assert.deepEqual(Object.fromEntries(breakdown.tierBreakdown.map(tier => [tier.id, tier.count])), {
  starter: 2, giving: 1, parish: 1, diocese: 1, monastery_free: 1, unassigned: 1, other: 1,
}, 'All registrations count once; legacy aliases normalize without inventing a tier for unassigned records');
assert.equal(buildAdminOverviewMetrics([], now).totalRegistered, 0);
assert.equal(result.newRegistrations, 2, 'Monday inclusive; previous Sunday and future dates excluded');
assert.equal(result.cancellations, 1, 'Count each parish once even with a timestamp and a history entry');
assert.equal(result.undatedCancellations, 1, 'Never use a generic edit timestamp as a cancellation date');
assert.equal(result.monthlyRecurringCents, 16700, 'Exclude trials, free, canceled, past-due and unknown custom prices; include add-ons');
assert.equal(result.annualRecurringCents, 200400);
assert.equal(result.activePaidSubscriptions, 2);
assert.equal(result.unknownPriceSubscriptions, 1);
assert.equal(buildAdminOverviewMetrics([], now).monthlyRecurringCents, 0);
assert.equal(buildAdminOverviewMetrics(rows, now, 10001).complete, false, 'Do not present a capped registration scan as complete');
assert.equal(buildAdminOverviewMetrics([], new Date('2027-01-01T12:00:00Z')).weekStart, '2026-12-28T00:00:00.000Z');
assert.equal(buildAdminOverviewMetrics([{ subscriptionStatus: 'active', subscriptionStatusHistory: [{ status: 'cancelled', at: '2026-09-29T00:00:00Z' }] }], now).cancellations, 1, 'Reactivation must not erase a recorded cancellation');
console.log('PASS - Parish weekly metrics, revenue exclusions, unknown dates and prices, and year boundaries');

const store = new Map();
const env = {
  AGAPAY_TEST_MODE: '1', AGAPAY_RATE_LIMITER: memoryRateLimiter(),
  AGAPAY_REGISTRATIONS: {
    get: async key => store.get(key) ?? null,
    put: async (key, value) => store.set(key, String(value)),
    delete: async key => store.delete(key),
    list: async ({ prefix = '' } = {}) => ({ keys: [...store.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
  },
};
store.set('AGP-METRIC-TEST', JSON.stringify({ reference: 'AGP-METRIC-TEST', receivedAt: new Date().toISOString(), subscriptionStatus: 'active', subscriptionMonthlyCents: 7900 }));
const event = { type: 'customer.subscription.deleted', data: { object: { id: 'sub_metric_test', status: 'canceled', canceled_at: 1790686800, metadata: { agapay_reference: 'AGP-METRIC-TEST' } } } };
await processStripeWebhookEvent(env, event);
await processStripeWebhookEvent(env, event);
const stored = JSON.parse(store.get('AGP-METRIC-TEST'));
assert.equal(stored.subscriptionCancelledAt, new Date(1790686800 * 1000).toISOString(), 'Stripe cancellation time survives retries');
assert.equal(buildAdminOverviewMetrics([stored], now).cancellations, 1);
const giftCancellation = {
  id: 'evt_gift_ended',
  type: 'customer.subscription.deleted',
  created: 1790784000,
  data: {
    object: {
      id: 'sub_gift',
      canceled_at: 1790686800,
      ended_at: 1790770000,
      metadata: { donor_email: 'donor@example.test', parish_id: 'church-a' },
    },
  },
};
await processStripeWebhookEvent(env, giftCancellation);
await processStripeWebhookEvent(env, giftCancellation);
const giftStops = [...store.values()].filter((value) => String(value).includes('"id":"sub_cancel_sub_gift_1790686800"'));
assert.equal(giftStops.length, 1, 'Replaying the event updates the same cancellation');
assert.equal(
  JSON.parse(giftStops[0]).cancelledAt,
  new Date(1790770000 * 1000).toISOString(),
  'Use the effective end date of a scheduled cancellation'
);

const password = 'test-only-metrics-password';
store.set('__agapay_admin_password', JSON.stringify(await createPasswordRecord(password)));
const request = (path, options = {}) => new Request(`https://agapay.test${path}`, options);
const unauthorized = await worker.fetch(request('/api/admin/platform-summary'), env);
assert.equal(unauthorized.status, 401);
const login = await worker.fetch(request('/api/admin/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, actor: 'Metrics Test' }) }), env);
assert.equal(login.status, 200);
const session = await login.json();
const response = await worker.fetch(request('/api/admin/platform-summary', { headers: { Authorization: `Bearer ${session.token}` } }), env);
assert.equal(response.status, 200);
const payload = await response.json();
assert.equal(payload.summary.overviewMetrics.newRegistrations, 1);
assert.equal(payload.summary.overviewMetrics.complete, true);
assert.equal(payload.summary.overviewMetrics.totalRegistered, 1);
assert.equal(payload.summary.overviewMetrics.tierBreakdown.find(tier => tier.id === 'unassigned').count, 1);
assert.equal(payload.summary.overviewMetrics.monthlyRecurringCents, 0);
assert.equal(payload.summary.userActivity, null, 'KV-only reads withhold incomplete platform-wide user counts');
const searchPath = '/api/admin/platform-summary?view=search-console';
const adminHeaders = { Authorization: `Bearer ${session.token}` };
assert.equal((await worker.fetch(request(searchPath), env)).status, 401);
const searchUnconfigured = await worker.fetch(request(searchPath, { headers: adminHeaders }), env);
assert.deepEqual(await searchUnconfigured.json(), { status: 'awaitingSync' });
console.log('PASS - Authenticated summary API and replay-safe Stripe cancellation timestamp');

const originalFetch = globalThis.fetch;
let googleRequests = 0;
try {
  globalThis.fetch = async (url, init) => {
    googleRequests++;
    assert.match(url, /^https:\/\/www\.googleapis\.com\/webmasters\/v3\/sites\/sc-domain%3Aagapay\.app\//);
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    const query = JSON.parse(init.body);
    assert.equal(query.endDate, '2026-12-01');
    assert.equal(query.dataState, 'final');
    if (query.dimensions[0] === 'page') {
      assert.equal(query.startDate, '2026-11-04');
      return Response.json({ rows: [{ keys: ['https://agapay.app/give'], clicks: 8, impressions: 30 }] });
    }
    assert.equal(query.startDate, '2026-10-07');
    return Response.json({ rows: [
      { keys: ['2026-12-01'], clicks: 7, impressions: 10, position: 4 },
      { keys: ['2026-11-19'], clicks: 1, impressions: 30, position: 8 },
      { keys: ['2026-10-21'], clicks: 2, impressions: 12, position: 9 },
    ] });
  };
  const searchDate = new Date('2026-12-05T04:00:00Z');
  const report = await fetchSearchConsoleReport('sc-domain:agapay.app', 'test-token', searchDate);
  assert.deepEqual(report.current, { clicks: 8, impressions: 40, ctr: 0.2, position: 7 });
  assert.deepEqual(report.previous, { clicks: 2, impressions: 12, ctr: 2 / 12, position: 9 });
  assert.equal(report.daily.length, 28);
  assert.deepEqual(report.daily[0], { date: '2026-11-04', clicks: 0, impressions: 0 });
  assert.deepEqual(report.pages, [{ url: 'https://agapay.app/give', clicks: 8, impressions: 30 }]);
  const syncedAt = searchDate.toISOString();
  const searchDatabase = new DatabaseSync(':memory:');
  try {
    searchDatabase.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)');
    const db = {
      AGAPAY_DB: { prepare: (sql) => ({
        bind: (...args) => ({ first: async () => searchDatabase.prepare(sql).get(...args) }),
      }) },
    };
    assert.deepEqual(await loadAdminSearchConsole(db), { status: 'awaitingSync' });
    searchDatabase.prepare('INSERT INTO app_settings VALUES (?, ?, ?)').run(SEARCH_CONSOLE_REPORT_KEY, JSON.stringify(report), syncedAt);
    assert.deepEqual(await loadAdminSearchConsole(db), { status: 'ready', report, syncedAt });
  } finally {
    searchDatabase.close();
  }
  assert.equal(googleRequests, 2);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('PASS - Google Search Console Pacific date windows, weighted totals, and reading the synced snapshot');

const database = new DatabaseSync(':memory:');
try {
  for (const file of ['0001_production_records.sql', '0016_manual_income_entries.sql', '0088_legal_acceptances.sql']) {
    database.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  database.exec('ALTER TABLE manual_income_entries ADD COLUMN contribution_eligible INTEGER NOT NULL DEFAULT 0');
  database.exec(readFileSync(new URL('../migrations/0115_outside_giver_contributions.sql', import.meta.url), 'utf8'));
  const dbEnv = {
    AGAPAY_DB: {
      prepare: (sql) => ({
        bind: (...params) => ({
          all: async () => ({ results: database.prepare(sql).all(...params) }),
          first: async () => database.prepare(sql).get(...params) ?? null,
        }),
      }),
    },
  };
  const { signupGrowth: emptyGrowth, ...emptyActivity } = await loadAdminUserActivity(dbEnv, now);
  assert.equal(emptyGrowth.length, 12);
  assert.ok(emptyGrowth.every(({ signups, verified }) => signups === 0 && verified === 0));
  assert.deepEqual(emptyActivity, {
    totalAccounts: 0,
    newSignups: 0,
    firstTimeGivers: 0,
    priorSignups: 0,
    priorFirstTimeGivers: 0,
    activeRecurringGivers: 0,
    recurringPaymentIssues: 0,
    stoppedRecurringGivers: 0,
    signupAttribution: [],
    parishSignups: [],
    pledgeCoverage: { accounts: 0, pledged: 0 },
    recentlyStopped: [],
  });
  const registry = database.prepare('INSERT INTO registrations (reference, parish_id, updated_at, data) VALUES (?, ?, ?, ?)');
  registry.run('ref-a', 'church-a', '2026-01-01', '{}');
  registry.run('ref-b', 'church-b', '2026-01-01', '{}');
  const addGift = database.prepare(`INSERT INTO donor_offerings
    (id, parish_id, donor_email, status, payment_status, stripe_subscription_id, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const put = (id, email, date, cents, options = {}) => {
    const { state = 'paid', parish = 'church-a', subscription = '', ...metadata } = options;
    addGift.run(id, parish, email, state, state, subscription, date, date,
      JSON.stringify({ giftAmountCents: cents, frequency: 'monthly', ...metadata }));
  };
  put('gift-old', 'alice@example.test', '2025-12-11', 2000, { subscription: 'sub_unconfirmed' });
  put('gift-first', 'Alex@Example.test', '2026-01-05', 10000, { campaign: 'Building Fund' });
  put('gift-repeat', 'alex@example.test', '2026-01-29', 5000, { state: 'partially_refunded', refundedCents: 1000, campaign: 'Building Fund' });
  put('gift-recent-first', 'bella@example.test', '2026-02-25', 15000, { campaign: 'Food Shelf' });
  put('gift-active', 'alice@example.test', '2026-03-02', 5000, { subscription: 'sub_active' });
  put('gift-failed', 'other@example.test', '2026-03-04', 5000, { state: 'failed', subscription: 'sub_failed' });
  put('gift-cancelled', 'other@example.test', '2026-02-03', 0, { state: 'canceled', subscription: 'sub_canceled' });
  put('gift-disputed', 'other@example.test', '2026-03-01', 2000, { state: 'disputed' });
  put('gift-outside-copy', 'other@example.test', '2026-03-01', 90000, { source: 'outside' });
  put('gift-test-mode', 'other@example.test', '2026-03-01', 90000, { stripeLivemode: false });
  put('gift-future', 'other@example.test', '2026-03-09', 90000);
  const manual = database.prepare(`INSERT INTO manual_income_entries
    (id, parish_id, entry_date, source, amount_cents, created_at, updated_at, contribution_eligible)
    VALUES (?, ?, '2026-02-03', 'cash_and_checks', ?, '2026-02-03', '2026-02-03', ?)`);
  const contribution = database.prepare(`INSERT INTO outside_gift_details
    (gift_id, parish_id, fund_id, giving_kind, request_key, request_hash, content_hash, updated_by, record_state, accounting_line_id)
    VALUES (?, ?, 'general', 'other', ?, 'fixture', 'fixture', 'fixture', ?, ?)`);
  for (const [id, parish, cents, eligible, state, link] of [
    ['outside-a', 'church-a', 120000, 1, 'active', 'already-linked-ledger-line'],
    ['outside-b', 'church-b', 27000, 1, 'active', null],
    ['outside-void', 'church-a', 50000, 1, 'void', null],
    ['outside-ineligible', 'church-a', 45000, 0, 'active', null],
  ]) {
    manual.run(id, parish, cents, eligible);
    contribution.run(id, parish, id, state, link);
  }

  const date = new Date('2026-03-08T11:00:00Z');
  const giving = await loadAdminParishGivingMetrics(dbEnv, 'church-a', date);
  assert.deepEqual([giving.cents, giving.giftCount, giving.giverCount, giving.repeatGiverCount], [34000, 4, 3, 1]);
  assert.equal(giving.monthly.length, 6);
  assert.equal(giving.monthly.find((month) => month.month === '2025-12').cents, 2000);
  assert.deepEqual(giving.campaigns, [
    { name: 'Food Shelf', cents: 15000, giftCount: 1 },
    { name: 'Building Fund', cents: 14000, giftCount: 2 },
  ]);
  const outside = await loadAdminReportedOutsideGiving(dbEnv, 'church-a', date);
  assert.deepEqual([outside.cents, outside.giftCount], [120000, 1], 'One canonical gift counts once, even with a ledger link');
  const comparison = await loadAdminChurchGivingComparison(dbEnv, date);
  assert.equal(comparison.latestMonth, '2026-02');
  assert.equal(comparison.previousMonth, '2026-01');
  const churchA = comparison.churches.find((church) => church.parishId === 'church-a');
  assert.deepEqual([churchA.cents, churchA.outsideCents, churchA.latestMonthCents, churchA.previousMonthCents],
    [34000, 120000, 15000, 14000]);
  const churchB = comparison.churches.find((church) => church.parishId === 'church-b');
  assert.deepEqual([churchB.cents, churchB.outsideCents], [0, 27000], 'Outside-only churches remain visible');
  database.prepare('UPDATE registrations SET parish_name = ? WHERE parish_id = ?').run('=Unsafe spreadsheet name', 'church-a');
  const csv = await buildChurchGivingCsv(dbEnv, '2026-02-03', '2026-02-25', 'church-a');
  assert.equal(csv.matched, 1);
  assert.match(csv.csv, /"'=Unsafe spreadsheet name","church-a","2026-02-03","2026-02-25","150\.00","1200\.00","1","1","1","11\.11"/);
  assert.equal((await buildChurchGivingCsv(dbEnv, '2026-02-03', '2026-02-25', 'unknown')).matched, 0);
  const funnel = await loadAdminGivingFunnel(dbEnv, 'church-a', date);
  assert.deepEqual([funnel.firstTimeGivers, funnel.observedThirtyDays, funnel.madeSecondGiftWithinThirtyDays], [2, 1, 1]);
  assert.equal(funnel.firstGiftCampaigns.find((campaign) => campaign.name === 'Building Fund').giverCount, 1);
  assert.deepEqual(await loadAdminRecurringGivingMetrics(dbEnv, 'church-a', date), {
    active: 1, paymentNeeded: 1, unconfirmed: 1, cancelledThisYear: 1,
  });
  const payment = await loadAdminPaymentAttention(dbEnv, date);
  assert.deepEqual(payment.churches.map((row) => ({ ...row })), [{ parishId: 'church-a', failedGifts: 1, openDisputes: 1 }]);
  console.log('PASS - Church giving channels, bounded monthly periods, acquisition funnel, renewals, and payment attention');

  const addAccount = database.prepare(
    'INSERT INTO donors (email, created_at, email_verified_at, updated_at, data) VALUES (?, ?, ?, ?, ?)'
  );
  database.prepare('UPDATE registrations SET parish_name = ? WHERE parish_id = ?').run('Saint A', 'church-a');
  database.prepare('UPDATE registrations SET parish_name = ? WHERE parish_id = ?').run('Saint B', 'church-b');
  for (const [email, createdAt, verifiedAt, data] of [
    ['Alice@example.test', '2026-02-06T11:00:00Z', '2026-02-08', { passwordHash: 'legacy-hash', organicSignup: {}, defaultParishId: 'church-a', pledgeAmountCents: 1000 }],
    ['cancel@example.test', '2026-02-06T15:00:00Z', '2026-02-08', { passwordHash: 'legacy-hash', signupCampaign: 'winter-email', defaultParishId: 'church-a' }],
    ['weekly@example.test', '2026-02-20', '', { passwordHash: 'legacy-hash', signupCampaign: 'winter-email', defaultParishId: 'church-b', pledgeAmountCents: 0 }],
    ['new@example.test', '2026-02-26', '', { passwordRecord: { version: 'pbkdf2-sha256' } }],
    ['old@example.test', '2025-12-01', '', { passwordHash: 'legacy-hash' }],
    ['guest@example.test', '2026-03-02', '', {}],
    ['future@example.test', '2026-04-01', '', { passwordRecord: { version: 'pbkdf2-sha256' } }],
  ]) addAccount.run(email, createdAt, verifiedAt, date.toISOString(), JSON.stringify(data));

  put('alice-canceled-plan-paid', 'Alice@example.test', '2026-02-01', 1000, { subscription: 'sub_alice_second' });
  put('alice-canceled-plan', 'alice@example.test', '2026-02-03', 0, { subscription: 'sub_alice_second', state: 'canceled' });
  put('alice-active-plan-second-parish', ' ALICE@example.test ', '2026-02-21', 1000, { parish: 'church-b', subscription: 'sub_alice_third' });
  put('failed-only-plan', 'someone@example.test', '2026-03-01', 1000, { state: 'failed', subscription: 'sub_failed_only' });
  put('never-paid-canceled', 'never-paid@example.test', '2026-02-10', 0, { state: 'canceled', subscription: 'sub_never_paid' });
  put('canceled-after-payment', 'cancel@example.test', '2026-02-07', 8000, { subscription: 'sub_ceased' });
  put('cancel-event', 'cancel@example.test', '2026-02-08', 0, { state: 'canceled', subscription: 'sub_ceased', cancelledAt: '2026-02-28' });
  put('older-failed-attempt', 'recovered@example.test', '2026-02-10', 1000, { state: 'failed', subscription: 'sub_recovered', failedAt: '2026-02-11' });
  put('recovered-payment', 'recovered@example.test', '2026-02-12', 1000, { subscription: 'sub_recovered', donorName: 'Recovered Giver' });
  put('occasional-annual', 'annual@example.test', '2025-12-01', 1000, { subscription: 'sub_annual', frequency: 'yearly' });
  put('late-weekly', 'weekly@example.test', '2026-02-15', 1000, { subscription: 'sub_late_weekly', frequency: 'weekly' });
  put('unpaid-setup', 'unpaid@example.test', '2026-02-20', 1000, { subscription: 'sub_setup', recordType: 'subscription_setup' });
  put('test-recurring', 'test@example.test', '2026-02-20', 1000, { subscription: 'sub_test_ignored', stripeLivemode: false });

  const { signupGrowth, ...activity } = await loadAdminUserActivity(dbEnv, date);
  assert.equal(signupGrowth.length, 12);
  assert.deepEqual(signupGrowth[0], { month: '2025-04', signups: 0, verified: 0 });
  assert.deepEqual(signupGrowth.slice(-4), [
    { month: '2025-12', signups: 1, verified: 0 },
    { month: '2026-01', signups: 0, verified: 0 },
    { month: '2026-02', signups: 4, verified: 2 },
    { month: '2026-03', signups: 0, verified: 0 },
  ]);
  assert.deepEqual(activity, {
    totalAccounts: 5,
    newSignups: 4,
    firstTimeGivers: 4,
    priorSignups: 0,
    priorFirstTimeGivers: 0,
    activeRecurringGivers: 3,
    recurringPaymentIssues: 2,
    stoppedRecurringGivers: 2,
    signupAttribution: [
      { kind: 'campaign', name: 'winter-email', signups: 2, verified: 1, firstGifts: 1 },
      { kind: 'organic', name: '', signups: 1, verified: 1, firstGifts: 0 },
      { kind: 'unattributed', name: '', signups: 1, verified: 0, firstGifts: 0 },
    ],
    parishSignups: [
      { parishId: 'church-a', name: 'Saint A', signups: 2 },
      { parishId: 'church-b', name: 'Saint B', signups: 1 },
      { parishId: '', name: 'No home parish recorded', signups: 1 },
    ],
    pledgeCoverage: { accounts: 3, pledged: 1 },
    recentlyStopped: [
      { email: 'cancel@example.test', name: '', reason: 'canceled', stoppedOn: '2026-02-28' },
      { email: 'weekly@example.test', name: '', reason: 'overdue', stoppedOn: '2026-02-25' },
    ],
  });
  console.log('PASS - Account signups, first gifts, and donor-level recurring activity across parishes');

  const addSubmission = database.prepare(`INSERT INTO legal_acceptances
    (id, actor_type, actor_name, actor_email, actor_role, accepted_at, terms_version, terms_sha256,
      disclosure_text, acceptance_source, transaction_reference, created_at)
    VALUES (?, 'adult_account_holder', 'Test donor', ?, 'adult account holder', ?, '2026-08-01',
      'test-sha', 'Test disclosure', 'myagapay_account_creation', ?, ?)`);
  for (const [id, email, timestamp] of [
    ['converted', ' Converted@Example.test ', '2026-03-08T09:30:00Z'],
    ['retry', 'converted@example.test', '2026-03-08T09:31:00Z'],
    ['failed', 'pending@example.test', '2026-03-08T10:00:00Z'],
    ['already-counted', 'cancel@example.test', '2026-02-06T15:00:00Z'],
  ]) addSubmission.run(id, email, timestamp, id, timestamp);
  put('converted-paid', 'converted@example.test', '2026-03-08T10:30:00Z', 10000, { recordType: 'payment', stripeLivemode: true });
  put('pending-only', 'pending@example.test', '2026-03-08T10:30:00Z', 10000, { state: 'pending' });
  const recoveredActivity = await loadAdminUserActivity(dbEnv, date);
  assert.equal(recoveredActivity.totalAccounts, 5);
  assert.equal(recoveredActivity.newSignups, 5);
  assert.equal(recoveredActivity.firstTimeGivers, 5);
  assert.deepEqual(recoveredActivity.signupGrowth.at(-1), { month: '2026-03', signups: 1, verified: 0 });
  assert.deepEqual(recoveredActivity.signupAttribution.at(-1), {
    kind: 'unattributed', name: '', signups: 2, verified: 0, firstGifts: 1,
  });
  console.log('PASS - A signup with a completed first gift survives a missing account row');
} finally {
  database.close();
}
