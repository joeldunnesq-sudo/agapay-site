import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { buildAdminOverviewMetrics } from '../src/lib/admin-overview-metrics.js';
import {
  buildChurchGivingCsv,
  loadAdminChurchGivingComparison,
  loadAdminGivingFunnel,
  loadAdminParishGivingMetrics,
  loadAdminPaymentAttention,
  loadAdminRecurringGivingMetrics,
  loadAdminReportedOutsideGiving,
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
console.log('PASS - Authenticated summary API and replay-safe Stripe cancellation timestamp');

const database = new DatabaseSync(':memory:');
try {
  for (const file of ['0001_production_records.sql', '0016_manual_income_entries.sql']) {
    database.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  database.exec('ALTER TABLE manual_income_entries ADD COLUMN contribution_eligible INTEGER NOT NULL DEFAULT 0');
  database.exec(readFileSync(new URL('../migrations/0115_outside_giver_contributions.sql', import.meta.url), 'utf8'));
  const dbEnv = {
    AGAPAY_DB: {
      prepare: (sql) => ({
        bind: (...params) => ({
          all: async () => ({ results: database.prepare(sql).all(...params) }),
        }),
      }),
    },
  };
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
} finally {
  database.close();
}
