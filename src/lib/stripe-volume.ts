import type { StripeCharge, StripeRequestEnv } from './stripe-connect.js';
export type StripeVolumeEnv = Partial<Env> & StripeRequestEnv;
export type StripeVolumeCharge = StripeCharge;
export interface StripeVolumeScanRow {
  status?: string | null;
  starting_after?: string | null;
  scanned_count?: number | string | null;
  pass_started_at?: string | null;
  last_completed_at?: string | null;
  last_error?: string | null;
  updated_at?: string | null;
}
export interface StripeVolumeAggregateRow {
  payment_class: string;
  payment_count?: unknown;
  gross_cents?: unknown;
  refunded_cents?: unknown;
  net_cents?: unknown;
}
export interface StripeVolumeBucket {
  paymentCount: number;
  grossCents: number;
  refundedCents: number;
  netCents: number;
}
import { d1All, d1Batch, d1First, d1Run } from './core.js';
import { stripeGetConnectedRequest, stripeObjectId } from './stripe-connect.js';
import { classifyStripeCharge, STRIPE_PAYMENT_CLASSES } from './payment-classification.js';
export { classifyStripeCharge, STRIPE_PAYMENT_CLASSES } from './payment-classification.js';

function cents(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
}

export function stripeChargeVolumeRecord(parishId: string, stripeAccountId: string, charge: StripeVolumeCharge = {}) {
  const classification = classifyStripeCharge(charge);
  const grossCents = cents(charge.amount_captured || charge.amount);
  const refundedCents = Math.min(grossCents, cents(charge.amount_refunded));
  return {
    parishId,
    stripeAccountId,
    stripeChargeId: String(charge.id || ''),
    paymentClass: classification.paymentClass,
    classificationSource: classification.source,
    currency: String(charge.currency || 'usd').toLowerCase(),
    grossCents,
    refundedCents,
    netCents: Math.max(0, grossCents - refundedCents),
    chargeStatus: String(charge.status || (charge.paid === false ? 'failed' : 'succeeded')),
    occurredAt: new Date((Number(charge.created) || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
  };
}

const LINKED_DONATION_SOURCE = 'linked_agapay_donation';

// An event with fewer Stripe fields can arrive after a scan or another event.
const KEEP_KNOWN_CLASS = `
  excluded.parish_id = stripe_payment_volume_records.parish_id
  AND stripe_payment_volume_records.payment_class <> 'unclassified'
  AND (excluded.payment_class = 'unclassified' OR excluded.classification_source = '${LINKED_DONATION_SOURCE}')
`;

const UPSERT_VOLUME_SQL = `
  WITH charge (
    stripe_account_id, stripe_charge_id, parish_id, payment_class, classification_source,
    currency, gross_cents, refunded_cents, net_cents, charge_status, occurred_at, updated_at, payment_intent_id
  ) AS (VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)),
  classified AS (
    SELECT charge.*, CASE
      WHEN charge.payment_class = 'unclassified' AND charge.charge_status = 'succeeded'
        AND charge.payment_intent_id <> ''
      THEN EXISTS (
        SELECT 1 FROM donor_offerings offering
         WHERE offering.payment_intent_id = charge.payment_intent_id AND offering.parish_id = charge.parish_id
           AND offering.payment_status IN ('paid', 'succeeded', 'refunded', 'partially_refunded', 'disputed', 'dispute_closed')
      )
      ELSE 0
    END AS linked_donation
    FROM charge
  )
  INSERT INTO stripe_payment_volume_records
    (stripe_account_id, stripe_charge_id, parish_id, payment_class, classification_source,
     currency, gross_cents, refunded_cents, net_cents, charge_status, occurred_at, updated_at)
  SELECT stripe_account_id, stripe_charge_id, parish_id,
         CASE WHEN linked_donation THEN 'qualifying_donation' ELSE payment_class END,
         CASE WHEN linked_donation THEN '${LINKED_DONATION_SOURCE}' ELSE classification_source END,
         currency, gross_cents, refunded_cents, net_cents, charge_status, occurred_at, updated_at
    FROM classified WHERE true
  ON CONFLICT(stripe_account_id, stripe_charge_id) DO UPDATE SET
    parish_id = excluded.parish_id,
    payment_class = CASE WHEN ${KEEP_KNOWN_CLASS}
      THEN stripe_payment_volume_records.payment_class ELSE excluded.payment_class END,
    classification_source = CASE WHEN ${KEEP_KNOWN_CLASS}
      THEN stripe_payment_volume_records.classification_source ELSE excluded.classification_source END,
    currency = excluded.currency,
    gross_cents = excluded.gross_cents,
    refunded_cents = excluded.refunded_cents,
    net_cents = excluded.net_cents,
    charge_status = excluded.charge_status,
    occurred_at = excluded.occurred_at,
    updated_at = excluded.updated_at
`;

function stripeVolumeWrite(parishId: string, stripeAccountId: string, charge: StripeVolumeCharge, now: string) {
  const record = stripeChargeVolumeRecord(parishId, stripeAccountId, charge);
  return {
    sql: UPSERT_VOLUME_SQL,
    params: [
      record.stripeAccountId,
      record.stripeChargeId,
      record.parishId,
      record.paymentClass,
      record.classificationSource,
      record.currency,
      record.grossCents,
      record.refundedCents,
      record.netCents,
      record.chargeStatus,
      record.occurredAt,
      now,
      stripeObjectId(charge.payment_intent),
    ],
  };
}

export async function upsertStripeChargeVolumeRecord(
  env: StripeVolumeEnv,
  parishId: string,
  stripeAccountId: string,
  charge: StripeVolumeCharge | null | undefined
) {
  if (!parishId || !stripeAccountId || !charge?.id) return null;
  const { sql, params } = stripeVolumeWrite(parishId, stripeAccountId, charge, new Date().toISOString());
  return d1Run(env, sql, ...params);
}

// The charge event can be processed before the paid invoice records the recurring gift.
export async function linkStripeVolumeToPaidDonation(
  env: StripeVolumeEnv,
  parishId: string,
  stripeAccountId: string,
  stripeChargeId: string
) {
  if (!parishId || !stripeAccountId || !stripeChargeId) return;
  return d1Run(
    env,
    `UPDATE stripe_payment_volume_records
        SET payment_class = 'qualifying_donation', classification_source = ?, updated_at = ?
      WHERE stripe_account_id = ? AND stripe_charge_id = ? AND parish_id = ?
        AND charge_status = 'succeeded' AND payment_class = 'unclassified'`,
    LINKED_DONATION_SOURCE,
    new Date().toISOString(),
    stripeAccountId,
    stripeChargeId,
    parishId
  );
}

async function upsertChargePage(
  env: StripeVolumeEnv,
  parishId: string,
  stripeAccountId: string,
  charges: (StripeVolumeCharge | null)[]
) {
  const now = new Date().toISOString();
  const statements = charges
    .filter((charge) => charge?.id)
    .map((charge) => stripeVolumeWrite(parishId, stripeAccountId, charge!, now));
  if (statements.length) await d1Batch(env, statements);
}

export function startOfCurrentYearIso(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), 0, 1)).toISOString();
}

export async function refreshStripeVolume(
  env: StripeVolumeEnv,
  parishId: string,
  stripeAccountId: string,
  { maxPages = 5 } = {}
) {
  const periodStart = startOfCurrentYearIso();
  const now = new Date().toISOString();
  const existing = await d1First<StripeVolumeScanRow>(
    env,
    `SELECT * FROM stripe_payment_volume_scans WHERE parish_id = ? AND period_start = ?`,
    parishId,
    periodStart
  );
  let cursor = existing?.status === 'in_progress' ? existing.starting_after || '' : '';
  let scannedCount = existing?.status === 'in_progress' ? Number(existing.scanned_count || 0) : 0;
  const passStartedAt = existing?.status === 'in_progress' ? existing.pass_started_at : now;
  let hasMore = false;

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const params = new URLSearchParams({
        limit: '100',
        'created[gte]': String(Math.floor(new Date(periodStart).getTime() / 1000)),
      });
      params.append('expand[]', 'data.payment_intent');
      params.append('expand[]', 'data.invoice');
      if (cursor) params.set('starting_after', cursor);
      const result = await stripeGetConnectedRequest(env, `/v1/charges?${params}`, stripeAccountId);
      if (!result.ok) throw new Error(result.body?.error?.message || 'Stripe charge scan failed');
      const charges: (StripeVolumeCharge | null)[] = Array.isArray(result.body?.data) ? result.body.data : [];
      await upsertChargePage(env, parishId, stripeAccountId, charges);
      scannedCount += charges.length;
      cursor = charges.at(-1)?.id || '';
      hasMore = Boolean(result.body?.has_more && cursor);
      if (!hasMore) break;
    }
    const status = hasMore ? 'in_progress' : 'complete';
    await d1Run(
      env,
      `
      INSERT INTO stripe_payment_volume_scans
        (parish_id, stripe_account_id, period_start, status, starting_after, scanned_count,
         pass_started_at, last_completed_at, last_error, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
      ON CONFLICT(parish_id, period_start) DO UPDATE SET
        stripe_account_id = excluded.stripe_account_id,
        status = excluded.status,
        starting_after = excluded.starting_after,
        scanned_count = excluded.scanned_count,
        pass_started_at = excluded.pass_started_at,
        last_completed_at = COALESCE(excluded.last_completed_at, stripe_payment_volume_scans.last_completed_at),
        last_error = NULL,
        updated_at = excluded.updated_at
    `,
      parishId,
      stripeAccountId,
      periodStart,
      status,
      hasMore ? cursor : '',
      scannedCount,
      passStartedAt,
      hasMore ? null : now,
      now
    );
    return {
      status,
      scannedCount,
      hasMore,
      periodStart,
      lastCompletedAt: hasMore ? existing?.last_completed_at || null : now,
    };
  } catch (error) {
    await d1Run(
      env,
      `
      INSERT INTO stripe_payment_volume_scans
        (parish_id, stripe_account_id, period_start, status, starting_after, scanned_count,
         pass_started_at, last_error, updated_at)
      VALUES (?, ?, ?, 'failed', ?, ?, ?, ?, ?)
      ON CONFLICT(parish_id, period_start) DO UPDATE SET
        status = 'failed', starting_after = excluded.starting_after, scanned_count = excluded.scanned_count,
        last_error = excluded.last_error, updated_at = excluded.updated_at
    `,
      parishId,
      stripeAccountId,
      periodStart,
      cursor,
      scannedCount,
      passStartedAt,
      (error as Error).message,
      now
    );
    throw error;
  }
}

export async function summarizeStoredStripeVolume(
  env: StripeVolumeEnv,
  parishId: string,
  periodStart = startOfCurrentYearIso()
) {
  const rows = await d1All<StripeVolumeAggregateRow>(
    env,
    `
    SELECT payment_class,
           COUNT(*) AS payment_count,
           SUM(gross_cents) AS gross_cents,
           SUM(refunded_cents) AS refunded_cents,
           SUM(net_cents) AS net_cents
      FROM stripe_payment_volume_records
     WHERE parish_id = ? AND occurred_at >= ? AND charge_status = 'succeeded'
     GROUP BY payment_class
  `,
    parishId,
    periodStart
  );
  const scan = await d1First<StripeVolumeScanRow>(
    env,
    `SELECT status, scanned_count, pass_started_at, last_completed_at, last_error, updated_at
       FROM stripe_payment_volume_scans WHERE parish_id = ? AND period_start = ?`,
    parishId,
    periodStart
  );
  return summarizeStripeVolumeRows(rows, scan, periodStart);
}

export function summarizeStripeVolumeRows(
  rows: StripeVolumeAggregateRow[] | null = [],
  scan: StripeVolumeScanRow | null = null,
  periodStart = startOfCurrentYearIso()
) {
  const byClass: Record<string, StripeVolumeBucket> = Object.fromEntries(
    STRIPE_PAYMENT_CLASSES.map((paymentClass) => [
      paymentClass,
      { paymentCount: 0, grossCents: 0, refundedCents: 0, netCents: 0 },
    ])
  );
  for (const row of rows || []) {
    const bucket = byClass[row.payment_class] || byClass.unclassified;
    bucket.paymentCount += Number(row.payment_count || 0);
    bucket.grossCents += Number(row.gross_cents || 0);
    bucket.refundedCents += Number(row.refunded_cents || 0);
    bucket.netCents += Number(row.net_cents || 0);
  }
  const donation = byClass.qualifying_donation;
  const totalNetCents = Object.values(byClass).reduce((sum, bucket) => sum + bucket.netCents, 0);
  const totalPaymentCount = Object.values(byClass).reduce((sum, bucket) => sum + bucket.paymentCount, 0);
  const donationPercent = totalNetCents ? Math.round((donation.netCents / totalNetCents) * 10_000) / 100 : 0;
  const complete = scan?.status === 'complete' || Boolean(scan?.last_completed_at);
  return {
    periodStart,
    currency: 'usd',
    totalPaymentCount,
    totalNetCents,
    donationNetCents: donation.netCents,
    nonDonationNetCents: Object.entries(byClass)
      .filter(([paymentClass]) => paymentClass.startsWith('nonqualifying_'))
      .reduce((sum, [, bucket]) => sum + bucket.netCents, 0),
    unclassifiedNetCents: byClass.unclassified.netCents,
    donationPercent,
    thresholdPercent: 80,
    meetsVolumeThreshold: complete && donationPercent >= 80,
    estimateOnly: true,
    scan: {
      status: scan?.status || 'not_started',
      complete,
      refreshInProgress: scan?.status === 'in_progress',
      scannedCount: Number(scan?.scanned_count || 0),
      lastCompletedAt: scan?.last_completed_at || null,
      updatedAt: scan?.updated_at || null,
      error: scan?.last_error || null,
    },
    byClass,
  };
}
