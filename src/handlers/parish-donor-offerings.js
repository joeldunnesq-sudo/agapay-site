// Generated from src/handlers/parish-donor-offerings.ts by npm run build:server. Do not edit.
import { subscriptionSetupUpdates, visibleDonationRecords } from '../payments/donation-events.js';
import {
  COMMEMORATION_KEY_PREFIX,
  d1All,
  d1First,
  d1Run,
  donorCheckoutIndexKey,
  donorOfferingKey,
  hasProductionStore,
  listKvKeys,
  normalizeEmail,
  parseJsonRow,
  stripePaymentIntentIndexKey,
} from '../lib/core.js';
import { givingContribution } from '../lib/giving-contributions.js';
import { addOutsideDonorPledgeSummary } from '../lib/pledge-report-reads.js';
import { offeringFeeBreakdown } from '../lib/stripe-fees.js';
import {
  booleanFromStripeMetadata,
  checkoutPaymentIntentId,
  normalizedCheckoutPaymentStatus,
  numericCents,
  stripeGetConnectedRequest,
  stripeObjectId,
} from '../lib/stripe-connect.js';
import { resolveSettlementProfileId } from '../lib/settlement-profiles.js';
import {
  commemorationSourceIdFromOffering,
  ensureCommemorationEntryFromOffering,
  splitSubmittedNames,
} from './parish-commemorations.js';
import { publicComment } from './parish-giving-catalog.js';
import { findCheckoutParish } from './parish.js';
function d1(env) {
  return env.AGAPAY_DB || env.DB || null;
}
async function sendDonationReceiptIfNeeded(env, offering = {}) {
  if (!paidOfferingStatus(offering)) return { status: 'not_paid' };
  const donorModule = await import('./donor.js');
  return donorModule.sendDonationReceiptIfNeeded(env, offering);
}
const unsettledOfferingStatuses = ['checkout_created', 'pending', 'failed', 'expired', 'cancelled'];
const reversalOfferingStatuses = ['refunded', 'partially_refunded', 'disputed', 'dispute_closed'];
const sqlStatuses = (statuses) => statuses.map((status) => `'${status}'`).join(',');
async function storeDonorOffering(env, offering, { disputeResolution = false, insertOnly = false } = {}) {
  if (!hasProductionStore(env) || !offering?.donorEmail) return null;
  const email = normalizeEmail(offering.donorEmail);
  const id = offering.id || crypto.randomUUID();
  const previous = await loadDonorOfferingById(env, id, email);
  if (insertOnly && previous) return previous;
  if (
    ['refunded', 'partially_refunded'].includes(offering.status) &&
    Number(previous?.refundedCents || 0) > Number(offering.refundedCents || 0)
  )
    return previous;
  const previousStatus = previous?.status || '';
  const nextStatus = offering.status || '';
  if (
    unsettledOfferingStatuses.includes(nextStatus) &&
    (previousStatus === 'completed' ||
      previous?.paymentStatus === 'paid' ||
      reversalOfferingStatuses.includes(previousStatus))
  )
    return previous;
  if (reversalOfferingStatuses.includes(previousStatus) && nextStatus === 'completed' && !disputeResolution)
    return previous;
  if (nextStatus === 'disputed' && previous?.stripeDisputeId === offering.stripeDisputeId && previous?.disputeClosedAt)
    return previous;
  offering = { ...previous, ...offering };
  if (
    nextStatus === 'completed' &&
    previous?.paymentStatus === 'paid' &&
    previous.stripePaymentIntentId === offering.stripePaymentIntentId &&
    previous.completedAt
  ) {
    offering.completedAt = previous.completedAt;
  }
  const fees = offeringFeeBreakdown(offering);
  const settlementProfileId =
    offering.settlementProfileId ||
    (offering.parishId ? await resolveSettlementProfileId(env, offering.parishId, 'giving') : null);
  const record = {
    ...offering,
    id,
    donorEmail: email,
    donorName: offering.donorName || '',
    parishId: offering.parishId || '',
    parishName: offering.parishName || '',
    settlementProfileId: settlementProfileId || '',
    giftType: offering.giftType || 'stewardship',
    title: offering.title || 'AGAPAY offering',
    fund: offering.fund || '',
    fundId: offering.fundId || '',
    donorRestricted: Boolean(offering.donorRestricted),
    recordType: offering.recordType || 'payment',
    campaign: offering.campaign || '',
    campaignId: offering.campaignId || '',
    campaignDescription: offering.campaignDescription || '',
    publicAnonymous: Boolean(offering.publicAnonymous),
    publicDisplayName: offering.publicDisplayName || '',
    publicComment: publicComment(offering.publicComment),
    feastDescription: offering.feastDescription || '',
    inMemoriam: offering.inMemoriam || '',
    frequency: offering.frequency || 'once',
    paymentMethod: offering.paymentMethod || '',
    amountCents: fees.giftAmountCents,
    giftAmountCents: fees.giftAmountCents,
    chargeCents: fees.chargeCents,
    stripeFeeCents: fees.stripeFeeCents,
    estimatedStripeFeeCents: fees.stripeFeeCents,
    agapayFeeCents: fees.agapayFeeCents,
    totalFeeCents: fees.totalFeeCents,
    parishNetCents: fees.parishNetCents,
    donorCoveredFeeCents: fees.donorCoveredFeeCents,
    coverFees: fees.coverFees,
    status: offering.status || 'checkout_created',
    paymentStatus: offering.paymentStatus || 'pending',
    checkoutSessionId: offering.checkoutSessionId || '',
    checkoutUrl: offering.checkoutUrl || '',
    stripeCustomerId: offering.stripeCustomerId || '',
    stripePaymentIntentId: offering.stripePaymentIntentId || '',
    stripeSubscriptionId: offering.stripeSubscriptionId || '',
    stripeInvoiceId: offering.stripeInvoiceId || '',
    stripeChargeId: offering.stripeChargeId || '',
    stripeBalanceTransactionId: offering.stripeBalanceTransactionId || '',
    stripeFeeSource: offering.stripeFeeSource || '',
    namesLiving: offering.namesLiving || '',
    namesDeparted: offering.namesDeparted || '',
    commemorationKind: offering.commemorationKind || '',
    emailReceiptStatus: offering.emailReceiptStatus || '',
    emailReceiptId: offering.emailReceiptId || '',
    emailReceiptDetail: offering.emailReceiptDetail || '',
    emailReceiptSentAt: offering.emailReceiptSentAt || '',
    completedAt: offering.completedAt || '',
    feeReconciledAt: offering.feeReconciledAt || '',
    refundedCents: offering.refundedCents || 0,
    refundedAt: offering.refundedAt || '',
    failureMessage: offering.failureMessage || '',
    failedAt: offering.failedAt || '',
    cancelledAt: offering.cancelledAt || '',
    createdAt: offering.createdAt || /* @__PURE__ */ new Date().toISOString(),
    updatedAt: /* @__PURE__ */ new Date().toISOString(),
  };
  if (record.recordType === 'subscription_setup') {
    record.status = ['failed', 'expired', 'cancelled'].includes(record.status) ? record.status : 'subscription_setup';
    record.paymentStatus = 'pending';
    record.stripePaymentIntentId = '';
    record.completedAt = '';
  }
  if (d1(env)) {
    await d1Run(
      env,
      `INSERT INTO donor_offerings (
        id, donor_email, parish_id, checkout_session_id, payment_intent_id,
        stripe_subscription_id, status, payment_status, settlement_profile_id, created_at, updated_at, data
       )
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
       ON CONFLICT(id) DO UPDATE SET
         donor_email = excluded.donor_email,
         parish_id = excluded.parish_id,
         checkout_session_id = excluded.checkout_session_id,
         payment_intent_id = excluded.payment_intent_id,
         stripe_subscription_id = excluded.stripe_subscription_id,
         status = excluded.status,
         payment_status = excluded.payment_status,
         settlement_profile_id = excluded.settlement_profile_id,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         data = CASE WHEN excluded.status='completed'
           AND donor_offerings.payment_status='paid'
           AND donor_offerings.payment_intent_id=excluded.payment_intent_id
           AND COALESCE(json_extract(donor_offerings.data,'$.completedAt'),'')<>''
           THEN json_set(excluded.data,'$.completedAt',json_extract(donor_offerings.data,'$.completedAt'))
           ELSE excluded.data END
       WHERE ?14=0 AND NOT (excluded.status IN (${sqlStatuses(unsettledOfferingStatuses)})
           AND (donor_offerings.status IN ('completed',${sqlStatuses(reversalOfferingStatuses)})
             OR donor_offerings.payment_status='paid'))
         AND NOT (donor_offerings.status IN (${sqlStatuses(reversalOfferingStatuses)})
           AND excluded.status='completed' AND ?13=0)
         AND NOT (excluded.status='disputed'
           AND COALESCE(json_extract(donor_offerings.data,'$.disputeClosedAt'),'')!=''
           AND json_extract(donor_offerings.data,'$.stripeDisputeId')=json_extract(excluded.data,'$.stripeDisputeId'))
         AND NOT (excluded.status IN ('refunded','partially_refunded')
           AND COALESCE(json_extract(donor_offerings.data,'$.refundedCents'),0) > COALESCE(json_extract(excluded.data,'$.refundedCents'),0))`,
      record.id,
      record.donorEmail,
      record.parishId,
      record.checkoutSessionId,
      record.stripePaymentIntentId,
      record.stripeSubscriptionId,
      record.status,
      record.paymentStatus,
      record.settlementProfileId,
      record.createdAt,
      record.updatedAt,
      JSON.stringify(record),
      Number(disputeResolution),
      Number(insertOnly)
    );
    return loadDonorOfferingById(env, id, email);
  } else {
    const key = donorOfferingKey(email, id);
    await env.AGAPAY_REGISTRATIONS.put(key, JSON.stringify(record));
    if (record.checkoutSessionId) {
      await env.AGAPAY_REGISTRATIONS.put(donorCheckoutIndexKey(record.checkoutSessionId), key);
    }
    if (record.stripePaymentIntentId) {
      await env.AGAPAY_REGISTRATIONS.put(stripePaymentIntentIndexKey(record.stripePaymentIntentId), key);
    }
  }
  return record;
}
async function loadDonorOfferingById(env, id, email = '') {
  if (d1(env)) return parseJsonRow(await d1First(env, 'SELECT data FROM donor_offerings WHERE id = ?1', id));
  if (!env.AGAPAY_REGISTRATIONS || !email) return null;
  const raw = await env.AGAPAY_REGISTRATIONS.get(donorOfferingKey(normalizeEmail(email), id));
  return raw ? JSON.parse(raw) : null;
}
async function updateDonorOfferingByCheckout(env, checkoutSessionId, updates = {}) {
  if (!hasProductionStore(env) || !checkoutSessionId) return null;
  const current = await loadDonorOfferingByCheckout(env, checkoutSessionId);
  return current ? storeDonorOffering(env, { ...current, ...updates }) : null;
}
async function loadDonorOfferingByCheckout(env, checkoutSessionId) {
  if (!hasProductionStore(env) || !checkoutSessionId) return null;
  if (d1(env)) {
    const row = await d1First(
      env,
      'SELECT data FROM donor_offerings WHERE checkout_session_id = ?1 LIMIT 1',
      checkoutSessionId
    );
    return parseJsonRow(row);
  }
  const key = await env.AGAPAY_REGISTRATIONS.get(donorCheckoutIndexKey(checkoutSessionId));
  if (!key) return null;
  const raw = await env.AGAPAY_REGISTRATIONS.get(key);
  return raw ? JSON.parse(raw) : null;
}
async function updateDonorOfferingByPaymentIntent(env, paymentIntentId, updates = {}, options) {
  if (!hasProductionStore(env) || !paymentIntentId) return null;
  const current = await loadDonorOfferingByPaymentIntent(env, paymentIntentId);
  return current ? storeDonorOffering(env, { ...current, ...updates }, options) : null;
}
async function loadDonorOfferingByPaymentIntent(env, paymentIntentId) {
  if (!hasProductionStore(env) || !paymentIntentId) return null;
  if (d1(env)) {
    const row = await d1First(
      env,
      'SELECT data FROM donor_offerings WHERE payment_intent_id = ?1 LIMIT 1',
      paymentIntentId
    );
    return parseJsonRow(row);
  }
  const key = await env.AGAPAY_REGISTRATIONS.get(stripePaymentIntentIndexKey(paymentIntentId));
  if (!key) return null;
  const raw = await env.AGAPAY_REGISTRATIONS.get(key);
  return raw ? JSON.parse(raw) : null;
}
async function loadDonorOfferings(env, email, limit = 100) {
  if (d1(env)) {
    const rows = await d1All(
      env,
      'SELECT data FROM donor_offerings WHERE donor_email = ?1 ORDER BY created_at DESC LIMIT ?2',
      normalizeEmail(email),
      limit
    );
    return visibleDonationRecords(rows.map(parseJsonRow).filter(Boolean));
  }
  if (!env.AGAPAY_REGISTRATIONS) return [];
  const prefix = donorOfferingKey(email, '');
  const keys = await listKvKeys(env, { prefix, limit });
  const offerings = [];
  for (const key of keys) {
    const raw = await env.AGAPAY_REGISTRATIONS.get(key.name);
    if (!raw) continue;
    try {
      offerings.push(JSON.parse(raw));
    } catch {}
  }
  return visibleDonationRecords(
    offerings.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  );
}
async function loadDonorCommemorations(env, email, limit = 100) {
  const normalized = normalizeEmail(email);
  if (d1(env)) {
    const rows = await d1All(
      env,
      'SELECT data FROM commemorations WHERE donor_email = ?1 ORDER BY created_at DESC LIMIT ?2',
      normalized,
      limit
    );
    return rows.map(parseJsonRow).filter(Boolean);
  }
  if (!env.AGAPAY_REGISTRATIONS) return [];
  const keys = await listKvKeys(env, { prefix: COMMEMORATION_KEY_PREFIX, limit: Math.max(limit, 1e3) });
  const entries = [];
  for (const key of keys) {
    const raw = await env.AGAPAY_REGISTRATIONS.get(key.name);
    if (!raw) continue;
    try {
      const entry = JSON.parse(raw);
      if (normalizeEmail(entry.donorEmail) === normalized) entries.push(entry);
    } catch {}
  }
  return entries.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
import { paidOfferingStatus } from '../lib/paid-offering-status.js';
import { paidOfferingStatus as paidOfferingStatus2 } from '../lib/paid-offering-status.js';
function stripeObjectMetadata(...objects) {
  return objects.reduce(
    (metadata, object) => ({
      ...metadata,
      ...(object?.metadata || {}),
    }),
    {}
  );
}
async function stripePaymentIntentFinancialUpdates(env, paymentIntentId, parishId, fallback = {}) {
  if (!paymentIntentId || !parishId) return {};
  const parish = await findCheckoutParish(env, parishId);
  if (!parish?.stripeAccountId) return {};
  const paymentIntent = await stripeGetConnectedRequest(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge.balance_transaction`,
    parish.stripeAccountId
  );
  if (!paymentIntent.ok) return {};
  const intent = paymentIntent.body || {};
  let charge = typeof intent.latest_charge === 'object' ? intent.latest_charge : null;
  const chargeId = stripeObjectId(intent.latest_charge);
  if (!charge && chargeId) {
    const chargeResult = await stripeGetConnectedRequest(
      env,
      `/v1/charges/${encodeURIComponent(chargeId)}?expand[]=balance_transaction`,
      parish.stripeAccountId
    );
    if (chargeResult.ok) charge = chargeResult.body || null;
  }
  const metadata = stripeObjectMetadata(fallback, intent, charge);
  const balanceTransaction = typeof charge?.balance_transaction === 'object' ? charge.balance_transaction : null;
  const giftAmountCents =
    numericCents(metadata.amount_cents) ||
    numericCents(fallback.giftAmountCents ?? fallback.amountCents) ||
    numericCents(intent.amount_received || intent.amount);
  const chargeCents = numericCents(
    charge?.amount || intent.amount_received || intent.amount || fallback.chargeCents || giftAmountCents
  );
  const agapayFeeCents = numericCents(
    charge?.application_fee_amount ?? metadata.agapay_fee_cents ?? fallback.agapayFeeCents
  );
  const balanceFeeCents = numericCents(balanceTransaction?.fee);
  const stripeFeeCents = balanceTransaction
    ? Math.max(0, balanceFeeCents - agapayFeeCents)
    : numericCents(fallback.stripeFeeCents ?? fallback.estimatedStripeFeeCents);
  const estimatedStripeBillingFeeCents = numericCents(
    metadata.estimated_stripe_billing_fee_cents ?? fallback.estimatedStripeBillingFeeCents
  );
  const chargeFeeCents = balanceTransaction ? balanceFeeCents : stripeFeeCents + agapayFeeCents;
  const totalFeeCents = chargeFeeCents + estimatedStripeBillingFeeCents;
  const coverFees = booleanFromStripeMetadata(metadata.cover_fees, fallback.coverFees);
  const donorCoveredFeeCents = coverFees ? Math.max(0, chargeCents - giftAmountCents) : 0;
  const stripeBalanceNetCents = balanceTransaction ? numericCents(balanceTransaction.net) : void 0;
  const parishNetCents = Math.max(
    0,
    (stripeBalanceNetCents ?? chargeCents - chargeFeeCents) - estimatedStripeBillingFeeCents
  );
  const paymentMethod = charge?.payment_method_details?.type || fallback.paymentMethod || '';
  return {
    amountCents: giftAmountCents,
    giftAmountCents,
    chargeCents,
    stripeFeeCents,
    estimatedStripeFeeCents: stripeFeeCents,
    ...(metadata.estimated_stripe_billing_fee_cents != null || fallback.estimatedStripeBillingFeeCents != null
      ? { estimatedStripeBillingFeeCents, ...(stripeBalanceNetCents == null ? {} : { stripeBalanceNetCents }) }
      : {}),
    agapayFeeCents,
    totalFeeCents,
    donorCoveredFeeCents,
    parishNetCents,
    coverFees,
    paymentMethod,
    stripeChargeId: charge?.id || fallback.stripeChargeId || '',
    stripeDisputed: charge?.disputed === true,
    stripeRefundedCents: numericCents(charge?.amount_refunded),
    stripeBalanceTransactionId: balanceTransaction?.id || fallback.stripeBalanceTransactionId || '',
    stripeFeeSource: balanceTransaction ? 'balance_transaction' : 'estimated',
    feeReconciledAt: /* @__PURE__ */ new Date().toISOString(),
  };
}
async function refreshDonorOfferingFromStripeCheckout(env, offering = {}) {
  if (!offering.checkoutSessionId || paidOfferingStatus(offering)) return offering;
  const parish = await findCheckoutParish(env, offering.parishId);
  if (!parish?.stripeAccountId) return offering;
  const stripe = await stripeGetConnectedRequest(
    env,
    `/v1/checkout/sessions/${encodeURIComponent(offering.checkoutSessionId)}`,
    parish.stripeAccountId
  );
  if (!stripe.ok) return offering;
  const session = stripe.body || {};
  const setup = subscriptionSetupUpdates(session, offering);
  if (setup) return updateDonorOfferingByCheckout(env, offering.checkoutSessionId, setup);
  const paymentStatus = normalizedCheckoutPaymentStatus(session, offering.paymentStatus);
  let status = offering.status || 'checkout_created';
  if (paymentStatus === 'paid') status = 'completed';
  if (session.status === 'expired') status = 'expired';
  const paymentIntentId = checkoutPaymentIntentId(session) || offering.stripePaymentIntentId || '';
  const feeUpdates =
    status === 'completed' || paymentStatus === 'paid'
      ? await stripePaymentIntentFinancialUpdates(env, paymentIntentId, offering.parishId, offering)
      : {};
  const updated = await updateDonorOfferingByCheckout(env, offering.checkoutSessionId, {
    status,
    paymentStatus,
    stripeCustomerId: session.customer || offering.stripeCustomerId || '',
    stripePaymentIntentId: paymentIntentId,
    stripeSubscriptionId: session.subscription || offering.stripeSubscriptionId || '',
    completedAt:
      status === 'completed'
        ? offering.completedAt || /* @__PURE__ */ new Date().toISOString()
        : offering.completedAt || '',
    ...feeUpdates,
  });
  if (status === 'completed' || paymentStatus === 'paid') {
    await ensureCommemorationEntryFromOffering(env, updated || offering, {
      createdAt: session.created
        ? new Date(session.created * 1e3).toISOString()
        : offering.createdAt || /* @__PURE__ */ new Date().toISOString(),
    });
    await sendDonationReceiptIfNeeded(env, updated || offering);
  }
  return updated || offering;
}
async function reconcilePendingDonorOfferings(env, offerings = [], limit = 8) {
  const reconciled = [];
  let checked = 0;
  for (const offering of offerings) {
    if (
      checked < limit &&
      offering.checkoutSessionId &&
      !paidOfferingStatus(offering) &&
      !['failed', 'expired', 'cancelled', 'refunded'].includes(
        String(offering.paymentStatus || offering.status || '').toLowerCase()
      )
    ) {
      checked += 1;
      reconciled.push(await refreshDonorOfferingFromStripeCheckout(env, offering));
    } else {
      reconciled.push(offering);
    }
  }
  return reconciled.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
function paidCommemorationOfferingWithNames(offering = {}) {
  const giftType = String(offering.giftType || '').toLowerCase();
  if (giftType !== 'commemoration') return false;
  if (!paidOfferingStatus(offering)) return false;
  return Boolean(
    splitSubmittedNames(offering.namesLiving).length || splitSubmittedNames(offering.namesDeparted).length
  );
}
async function repairMissingDonorCommemorationsFromOfferings(env, email, offerings = []) {
  const paidCommemorations = offerings.filter(paidCommemorationOfferingWithNames);
  if (!paidCommemorations.length) return [];
  const existing = await loadDonorCommemorations(env, email, Math.max(1e3, paidCommemorations.length + 100));
  const existingSources = new Set(existing.map((entry) => entry.sourceId || entry.id).filter(Boolean));
  const repaired = [];
  for (const offering of paidCommemorations) {
    const sourceId = commemorationSourceIdFromOffering(offering);
    if (existingSources.has(sourceId)) continue;
    const entry = await ensureCommemorationEntryFromOffering(env, offering, {
      id: sourceId,
      checkoutSessionId: offering.checkoutSessionId || '',
      parishId: offering.parishId || '',
      parishName: offering.parishName || '',
      donorEmail: offering.donorEmail || email || '',
      donorName: offering.donorName || '',
      giftType: 'commemoration',
      frequency: offering.frequency || 'once',
      amountCents: offering.amountCents || 0,
      namesLiving: offering.namesLiving || '',
      namesDeparted: offering.namesDeparted || '',
      createdAt: offering.completedAt || offering.createdAt || /* @__PURE__ */ new Date().toISOString(),
    });
    if (entry) {
      existingSources.add(entry.sourceId || entry.id);
      repaired.push(entry);
    }
  }
  return repaired;
}
async function loadReconciledDonorCommemorations(env, email, offerings = null, limit = 100) {
  const donorOfferings = offerings || (await loadDonorOfferings(env, email, Math.max(limit, 100)));
  await repairMissingDonorCommemorationsFromOfferings(env, email, donorOfferings);
  return loadDonorCommemorations(env, email, limit);
}
async function summarizeDonorGiving(env, donor, offerings, commemorations, now = /* @__PURE__ */ new Date()) {
  const parishId = String(donor.defaultParishId || '').trim();
  const year = now.getUTCFullYear();
  let pledgeOfferings = [];
  if (parishId && env.AGAPAY_DB) {
    const rows = await d1All(
      env,
      'SELECT data, created_at FROM donor_offerings WHERE donor_email = ?1 AND parish_id = ?2 AND created_at >= ?3 AND created_at < ?4',
      normalizeEmail(donor.email),
      parishId,
      `${year}-01-01`,
      `${year + 1}-01-01`
    );
    pledgeOfferings = rows.flatMap((row) => {
      const offering = parseJsonRow(row);
      return offering ? [{ ...offering, parishId, createdAt: offering.createdAt || row.created_at }] : [];
    });
  } else if (parishId) {
    const history = await loadDonorOfferings(env, normalizeEmail(donor.email), Infinity);
    const recentById = new Map(offerings.map((offering) => [offering.id, offering]));
    pledgeOfferings = history.map((offering) => recentById.get(offering.id) || offering);
  }
  return addOutsideDonorPledgeSummary(
    env,
    donor,
    donorSummaryFromOfferings(offerings, commemorations, { parishId, pledgeOfferings, now }),
    now
  );
}
function donorSummaryFromOfferings(
  offerings,
  commemorations = [],
  { parishId = '', pledgeOfferings = offerings, now = /* @__PURE__ */ new Date() } = {}
) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const ytd = offerings.filter((item) => new Date(item.createdAt || 0).getUTCFullYear() === year);
  const paid = ytd.filter(paidOfferingStatus);
  const recurring = offerings.filter((item) => item.frequency && item.frequency !== 'once');
  const ytdCents = paid.reduce((sum, item) => sum + givingContribution(item).contributionCents, 0);
  const parishNetYtdCents = paid.reduce((sum, item) => sum + offeringFeeBreakdown(item).parishNetCents, 0);
  const feeSavingsCents = paid.reduce((sum, item) => sum + offeringFeeBreakdown(item).donorCoveredFeeCents, 0);
  const feeCoveredCount = paid.filter((item) => offeringFeeBreakdown(item).coverFees).length;
  const isStewardshipOffering = (item) =>
    ['stewardship', 'general'].includes(String(item.giftType || 'stewardship').toLowerCase());
  const stewardshipPaid = parishId
    ? pledgeOfferings.filter(
        (item) =>
          item.parishId === parishId &&
          new Date(item.createdAt || 0).getUTCFullYear() === year &&
          paidOfferingStatus(item) &&
          isStewardshipOffering(item)
      )
    : [];
  const stewardshipYtdCents = stewardshipPaid.reduce(
    (sum, item) => sum + offeringFeeBreakdown(item).giftAmountCents,
    0
  );
  const monthCents = paid
    .filter((item) => {
      const created = new Date(item.createdAt || 0);
      return created.getUTCFullYear() === year && created.getUTCMonth() === month;
    })
    .reduce((sum, item) => sum + givingContribution(item).contributionCents, 0);
  const parishNetMonthCents = paid
    .filter((item) => {
      const created = new Date(item.createdAt || 0);
      return created.getUTCFullYear() === year && created.getUTCMonth() === month;
    })
    .reduce((sum, item) => sum + offeringFeeBreakdown(item).parishNetCents, 0);
  const stewardshipMonthCents = stewardshipPaid
    .filter((item) => {
      const created = new Date(item.createdAt || 0);
      return created.getUTCFullYear() === year && created.getUTCMonth() === month;
    })
    .reduce((sum, item) => sum + offeringFeeBreakdown(item).giftAmountCents, 0);
  return {
    year,
    ytdCents,
    monthCents,
    parishNetYtdCents,
    parishNetMonthCents,
    stewardshipYtdCents,
    stewardshipMonthCents,
    feeSavingsCents,
    feeCoveragePercent: paid.length ? Math.round((feeCoveredCount / paid.length) * 100) : 0,
    offeringCount: ytd.length,
    paidOfferingCount: paid.length,
    recurringCount: recurring.length,
    commemorationCount: commemorations.reduce(
      (sum, entry) => sum + (entry.living?.length || 0) + (entry.departed?.length || 0),
      0
    ),
    lastOfferingAt: offerings[0]?.createdAt || '',
  };
}
function publicDonorOffering(offering = {}) {
  const contribution = givingContribution(offering);
  const fees = offeringFeeBreakdown(offering);
  return {
    ...offering,
    contributionCents: contribution.contributionCents,
    feeCoverageCents: contribution.feeCoverageCents,
    amountCents: fees.giftAmountCents,
    giftAmountCents: fees.giftAmountCents,
    chargeCents: fees.chargeCents,
    parishNetCents: fees.parishNetCents,
    stripeFeeCents: fees.stripeFeeCents,
    estimatedStripeFeeCents: fees.stripeFeeCents,
    agapayFeeCents: fees.agapayFeeCents,
    totalFeeCents: fees.totalFeeCents,
    donorCoveredFeeCents: fees.donorCoveredFeeCents,
    coverFees: fees.coverFees,
  };
}
export {
  donorSummaryFromOfferings,
  loadDonorCommemorations,
  loadDonorOfferingByCheckout,
  loadDonorOfferingByPaymentIntent,
  loadDonorOfferings,
  loadReconciledDonorCommemorations,
  paidCommemorationOfferingWithNames,
  paidOfferingStatus2 as paidOfferingStatus,
  publicDonorOffering,
  reconcilePendingDonorOfferings,
  refreshDonorOfferingFromStripeCheckout,
  repairMissingDonorCommemorationsFromOfferings,
  storeDonorOffering,
  stripeObjectMetadata,
  stripePaymentIntentFinancialUpdates,
  summarizeDonorGiving,
  updateDonorOfferingByCheckout,
  updateDonorOfferingByPaymentIntent,
};
