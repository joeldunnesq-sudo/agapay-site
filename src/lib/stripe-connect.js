// Generated from src/lib/stripe-connect.ts by npm run build:server. Do not edit.
const REQUIRED_STRIPE_CONNECT_EVENTS = Object.freeze([
  'account.updated',
  'charge.dispute.closed',
  'charge.dispute.created',
  'charge.refunded',
  'charge.succeeded',
  'charge.updated',
  'checkout.session.async_payment_failed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.completed',
  'checkout.session.expired',
  'customer.subscription.deleted',
  'customer.subscription.updated',
  'invoice.paid',
  'invoice.payment_action_required',
  'invoice.payment_failed',
  'invoice.payment_succeeded',
  'payment_intent.canceled',
  'payment_intent.payment_failed',
  'payment_intent.succeeded',
  'payout.canceled',
  'payout.failed',
  'payout.paid',
  'refund.updated',
]);
import { monthLabel } from './format.js';
import { estimateStripeAchFeeCents, estimateStripeProcessingFeeCents } from './payment-fees.js';
import { classifyStripeCharge } from './payment-classification.js';
import { numericCents } from './numeric-cents.js';
import { numericCents as numericCents2 } from './numeric-cents.js';
async function stripeFormRequest(env, path, form, method = 'POST') {
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 500, body: { error: { message: 'STRIPE_SECRET_KEY is not configured' } } };
  }
  const response = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  });
  const body = await response.json();
  return { ok: response.ok, status: response.status, body };
}
async function stripeGetRequest(env, path) {
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 500, body: { error: { message: 'STRIPE_SECRET_KEY is not configured' } } };
  }
  const response = await fetch(`https://api.stripe.com${path}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  const body = await response.json();
  return { ok: response.ok, status: response.status, body };
}
async function stripeGetConnectedRequest(env, path, stripeAccountId, signal) {
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 500, body: { error: { message: 'STRIPE_SECRET_KEY is not configured' } } };
  }
  const response = await fetch(`https://api.stripe.com${path}`, {
    signal,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Stripe-Account': stripeAccountId,
    },
  });
  const body = await response.json();
  return { ok: response.ok, status: response.status, body };
}
async function stripeFormConnectedRequest(env, path, form, stripeAccountId, method = 'POST', idempotencyKey) {
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 500, body: { error: { message: 'STRIPE_SECRET_KEY is not configured' } } };
  }
  const headers = {
    Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (stripeAccountId) headers['Stripe-Account'] = stripeAccountId;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const response = await fetch(`https://api.stripe.com${path}`, { method, headers, body: form });
  const body = await response.json();
  return { ok: response.ok, status: response.status, body };
}
function stripeAccountStatus(account = {}) {
  if (account.payouts_enabled) return 'payouts_enabled';
  if (account.charges_enabled) return 'charges_enabled';
  if (account.requirements?.disabled_reason) return 'restricted';
  if (account.details_submitted) return 'onboarding';
  return 'invited';
}
function stripeReady(registration = {}) {
  return ['charges_enabled', 'payouts_enabled'].includes(registration.stripeAccountStatus);
}
function normalizedCheckoutPaymentStatus(session = {}, fallback = 'pending') {
  if (session.payment_status === 'paid') return 'paid';
  if (session.status === 'expired') return session.payment_status || 'unpaid';
  return session.payment_status || fallback || 'pending';
}
function checkoutPaymentIntentId(session = {}) {
  return typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || '';
}
function stripeObjectId(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.id || '';
}
function booleanFromStripeMetadata(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return Boolean(fallback);
}
function startOfYearUnix(date = /* @__PURE__ */ new Date()) {
  return Math.floor(Date.UTC(date.getUTCFullYear(), 0, 1, 0, 0, 0) / 1e3);
}
async function listYtdStripeCharges(env, stripeAccountId) {
  const charges = [];
  let startingAfter = '';
  let pages = 0;
  do {
    const params = new URLSearchParams({
      limit: '100',
      'created[gte]': String(startOfYearUnix()),
    });
    params.append('expand[]', 'data.balance_transaction');
    if (startingAfter) params.set('starting_after', startingAfter);
    const result = await stripeGetConnectedRequest(env, `/v1/charges?${params.toString()}`, stripeAccountId);
    if (!result.ok) return result;
    const data = Array.isArray(result.body.data) ? result.body.data : [];
    charges.push(...data);
    startingAfter = data.length ? data[data.length - 1].id : '';
    pages += 1;
    if (!result.body.has_more || !startingAfter || pages >= 5) break;
  } while (true);
  return { ok: true, body: { data: charges } };
}
function summarizeCharges(charges) {
  const now = /* @__PURE__ */ new Date();
  const year = now.getUTCFullYear();
  const monthly = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    label: monthLabel(index),
    amountCents: 0,
    agapayFeeCents: 0,
    grossGiftCents: 0,
    giftCount: 0,
  }));
  const givers = /* @__PURE__ */ new Set();
  let ytdCents = 0;
  let grossGiftCents = 0;
  let donorCoveredFeeCents = 0;
  let feesAbsorbedCents = 0;
  let coverFeesCount = 0;
  let giftCount = 0;
  let lastGiftAt = '';
  for (const charge of charges) {
    if (charge.status !== 'succeeded' || charge.paid === false) continue;
    if (classifyStripeCharge(charge).paymentClass !== 'qualifying_donation') continue;
    const created = new Date((charge.created || 0) * 1e3);
    if (created.getUTCFullYear() !== year) continue;
    const chargeCents = numericCents(charge.amount_captured || charge.amount);
    const refundedCents = numericCents(charge.amount_refunded);
    const metadataGiftCents = numericCents(charge.metadata?.amount_cents);
    const coverFees = String(charge.metadata?.cover_fees || '').toLowerCase() === 'true';
    const paymentMethod = charge.metadata?.payment_method || '';
    const balanceTransaction = typeof charge.balance_transaction === 'object' ? charge.balance_transaction : null;
    const agapayFeeCents = numericCents(charge.application_fee_amount || charge.metadata?.agapay_fee_cents);
    const balanceFeeCents = balanceTransaction ? numericCents(balanceTransaction.fee) : 0;
    const stripeFeeCents = balanceTransaction
      ? Math.max(0, balanceFeeCents - agapayFeeCents)
      : paymentMethod === 'ach'
        ? estimateStripeAchFeeCents(chargeCents)
        : estimateStripeProcessingFeeCents(chargeCents);
    const totalFeeCents = Math.max(0, stripeFeeCents + agapayFeeCents);
    const giftCents = metadataGiftCents || Math.max(0, chargeCents - (coverFees ? totalFeeCents : 0));
    const netCents = balanceTransaction
      ? Math.max(0, numericCents(balanceTransaction.net) - refundedCents)
      : Math.max(0, chargeCents - refundedCents - totalFeeCents);
    if (!netCents) continue;
    const monthIndex = created.getUTCMonth();
    monthly[monthIndex].amountCents += netCents;
    monthly[monthIndex].agapayFeeCents += agapayFeeCents;
    monthly[monthIndex].grossGiftCents += giftCents;
    monthly[monthIndex].giftCount += 1;
    ytdCents += netCents;
    grossGiftCents += giftCents;
    if (coverFees) {
      coverFeesCount += 1;
      donorCoveredFeeCents += Math.max(0, chargeCents - giftCents);
    } else {
      feesAbsorbedCents += totalFeeCents;
    }
    giftCount += 1;
    const giverKey =
      charge.billing_details?.email || charge.receipt_email || charge.customer || charge.payment_method || charge.id;
    if (giverKey) givers.add(String(giverKey).toLowerCase());
    const createdIso = created.toISOString();
    if (!lastGiftAt || createdIso > lastGiftAt) lastGiftAt = createdIso;
  }
  return {
    year,
    currency: 'usd',
    ytdCents,
    grossGiftCents,
    donorCoveredFeeCents,
    feesAbsorbedCents,
    feeCoveragePercent: giftCount ? Math.round((coverFeesCount / giftCount) * 100) : 0,
    giftCount,
    giverCount: givers.size,
    averageGiftCents: giftCount ? Math.round(ytdCents / giftCount) : 0,
    lastGiftAt,
    monthly,
  };
}
export {
  REQUIRED_STRIPE_CONNECT_EVENTS,
  booleanFromStripeMetadata,
  checkoutPaymentIntentId,
  listYtdStripeCharges,
  normalizedCheckoutPaymentStatus,
  numericCents2 as numericCents,
  stripeAccountStatus,
  stripeFormConnectedRequest,
  stripeFormRequest,
  stripeGetConnectedRequest,
  stripeGetRequest,
  stripeObjectId,
  stripeReady,
  summarizeCharges,
};
