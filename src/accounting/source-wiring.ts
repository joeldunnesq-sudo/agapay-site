import type { PortabilityDatabase } from '../portability/contracts.js';
import type { DashboardRegistration } from '../handlers/parish-dashboard-handler.js';
import type { CatalogRegistration } from '../handlers/parish-giving-catalog.js';
import { stripeGetConnectedRequest, stripeGetRequest, stripeObjectId } from '../lib/stripe-connect.js';
import type { StripeObjectReference, StripeRequestEnv } from '../lib/stripe-connect.js';
export interface OperationalCatalogEntry extends Record<string, unknown> {
  name?: string | null;
  title?: string;
  enabled?: unknown;
  id?: unknown;
  code?: unknown;
  slug?: unknown;
  label?: unknown;
  description?: unknown;
  purpose?: unknown;
  accountNumber?: unknown;
  restrictionType?: unknown;
  donorRestricted?: unknown;
  restricted?: unknown;
  goalCents?: unknown;
  endsAt?: unknown;
  coverPhotoUrl?: unknown;
  photos?: unknown;
  updates?: unknown;
  createdAt?: unknown;
  feastCampaign?: unknown;
  campaignName?: unknown;
  accountingFundId?: unknown;
}
export interface OperationalCatalogRegistration extends CatalogRegistration {
  funds?: OperationalCatalogEntry[] | null;
  campaigns?: OperationalCatalogEntry[] | null;
  feastCampaigns?: OperationalCatalogEntry[] | null;
}
export interface AccountingCatalogSync {
  available: boolean;
  synchronized: number;
  funds?: DashboardRegistration['funds'];
  campaigns?: DashboardRegistration['campaigns'];
  feastCampaigns?: DashboardRegistration['feastCampaigns'];
}
interface StripeRefundInput {
  id?: unknown;
  amount?: unknown;
  currency?: unknown;
  created?: number;
  status?: string | null;
}
interface StripeChargeInput {
  id?: unknown;
  amount?: unknown;
  amount_refunded?: unknown;
  currency?: unknown;
  refunds?: { data?: StripeRefundInput[]; has_more?: boolean };
}
interface StripeDisputeInput {
  id?: unknown;
  amount?: unknown;
  status?: unknown;
  created?: number;
  currency?: unknown;
  charge?: StripeObjectReference;
}
interface CommerceItemSql {
  id?: string;
  product_id: string;
  variant_id?: string;
  sku: string;
  item_name: string;
  item_category: string;
  quantity: number;
  subtotal_cents: number;
  tax_cents: number;
  cost_basis_cents: number | null;
  tax_code?: string;
  snapshot_json?: string;
  accountingTaxCents?: number;
}
interface CommerceOrderSql {
  id: string;
  parish_id: string;
  payment_status: string;
  product_id: string;
  product_sku: string;
  item_description: string;
  item_category: string;
  quantity: number;
  subtotal_cents: number;
  tax_cents: number;
  commerce_module: string;
  order_number: string;
  completed_at: string;
  updated_at: string;
  stripe_fee_cents: number;
  parish_net_cents: number;
  settlement_profile_id: string;
  total_charged_cents: number;
}
interface OperationalSqlRow {
  id: string;
  code: string;
  name: string;
  description: string;
  purpose: string;
  restriction_type: string;
  giving_source_type: string;
  giving_source_id: string;
  giving_slug: string;
  giving_goal_cents: number;
  giving_metadata_json: string;
  refund_amount: number;
}
interface AccountingFundInput {
  sourceType: string;
  sourceId: string;
  name: string;
  description?: unknown;
  purpose?: unknown;
  accountNumber?: unknown;
  restrictionType?: unknown;
  restricted?: boolean;
  goalCents?: unknown;
  slug?: unknown;
  metadata?: Record<string, unknown>;
  publish?: boolean;
  accountingFundId?: unknown;
}
import { recognizeGivingStripeFee } from './integrations/processor-fees.js';
import {
  createD1DatabaseFacade,
  ingestAccountingSourceEvent,
  ingestCommerceSourceEvent,
  loadAccountingDatabaseForEntity,
  loadAccountingDatabaseProviderRecord,
  loadAccountingEntityByParish,
  processAccountingSourceEvent,
  processCommerceSourceEvent,
  resolveCloudflareD1Adapter,
} from './index.js';
import { commerceOrderSource, wireCommerceFee } from './commerce/listing-fees.js';
import type { CommerceFinancials } from './commerce/listing-fees.js';
import { d1All, d1First, d1Run } from '../lib/core.js';
import { recognizeGivingFeeCoverage } from './integrations/fee-coverage.js';
import { allocateListingRefund, commerceListingFacts, listingRefundContext } from './commerce/listing-allocations.js';
import { detectAccountingEnvironment } from './environment.js';

const actor = (capability: string) => ({ id: 'agapay_operational_sync', type: 'system', capabilities: [capability] });
const text = (value: unknown) => String(value || '').trim();
const cents = (value: unknown) => (Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0);
const restrictions = new Set([
  'unrestricted',
  'board_designated',
  'donor_restricted_temporary',
  'donor_restricted_permanent',
]);
const restriction = (value: unknown, fallback = 'unrestricted') =>
  restrictions.has(text(value)) ? text(value) : fallback;
const fundCode = (value: unknown) =>
  text(value)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
const generalFundAliases = new Set(['general', 'general operating fund', 'general stewardship', 'stewardship']);
const isGeneralOperatingFund = (...values: unknown[]) =>
  values.some((value) => generalFundAliases.has(text(value).toLowerCase()));

function allocateCommerceItemTax(items: CommerceItemSql[], orderTaxCents: unknown) {
  const totalTax = cents(orderTaxCents);
  const existingTax = items.reduce((sum, item) => sum + cents(item.tax_cents), 0);
  if (!totalTax || existingTax > 0 || !items.length) {
    return items.map((item) => ({ ...item, accountingTaxCents: cents(item.tax_cents) }));
  }
  const gross = items.reduce((sum, item) => sum + cents(item.subtotal_cents), 0);
  let remaining = totalTax;
  return items.map((item, index) => {
    const allocated =
      index === items.length - 1
        ? remaining
        : Math.min(remaining, gross ? Math.round((totalTax * cents(item.subtotal_cents)) / gross) : 0);
    remaining -= allocated;
    return { ...item, accountingTaxCents: allocated };
  });
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(String(value));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 20);
}

export async function resolveOperationalAccountingDatabase(env: Partial<Env>, parishId: string) {
  if (!parishId) return null;
  const environment = detectAccountingEnvironment(env);
  let entity;
  let registry;
  try {
    entity = await loadAccountingEntityByParish(env, parishId);
    registry = entity && (await loadAccountingDatabaseForEntity(env, entity.id, environment));
  } catch (error) {
    if (
      /no such table|accounting.*not configured|central agapay database is required/i.test(
        String((error as Error | undefined)?.message || '')
      )
    )
      return null;
    throw error;
  }
  if (
    !entity ||
    entity.entityStatus !== 'ready' ||
    registry?.provisioningStatus !== 'ready' ||
    registry?.healthStatus !== 'healthy'
  )
    return null;
  const provider = await loadAccountingDatabaseProviderRecord(env, entity.id, environment);
  if (!provider?.databaseIdentifier) return null;
  const adapter = await resolveCloudflareD1Adapter(env, provider.databaseIdentifier);
  const physical = await adapter.findByName(provider.databaseIdentifier);
  return physical ? createD1DatabaseFacade(adapter, physical.providerId) : null;
}

async function releaseConflictingGivingIdentity(
  db: PortabilityDatabase,
  sourceType: string,
  sourceId: string,
  accountingFundId: string
) {
  const normalizedSourceId = text(sourceId);
  if (!sourceType || !normalizedSourceId || !accountingFundId) return;
  // Keep the archived fund and its immutable journal history, but release a
  // stale publishing identity before assigning it to the canonical linked
  // fund.
  await db
    .prepare(
      `UPDATE accounting_funds SET
    giving_source_type=NULL,giving_source_id=NULL,giving_enabled=0,
    version=version+1,updated_at=datetime('now')
    WHERE giving_source_type=? AND giving_source_id=? AND id<>?`
    )
    .bind(sourceType, normalizedSourceId, accountingFundId)
    .run();
}

export async function accountingFund(
  db: PortabilityDatabase,
  {
    sourceType,
    sourceId,
    name,
    description = '',
    purpose = '',
    accountNumber = '',
    restrictionType = '',
    restricted = false,
    goalCents = null,
    slug = '',
    metadata = {},
    publish = false,
    accountingFundId = '',
  }: AccountingFundInput
) {
  if (!sourceId && !name) return 'fund_general';
  if (sourceType === 'fund' && isGeneralOperatingFund(sourceId, name)) {
    await releaseConflictingGivingIdentity(db, 'fund', 'general', 'fund_general');
    await db
      .prepare(
        `UPDATE accounting_funds SET
      name='General Operating Fund',description=?,restriction_type='unrestricted',
      purpose='Parish operations',is_default=1,is_active=1,is_system=1,
      giving_source_type='fund',giving_source_id='general',giving_enabled=1,
      giving_slug=NULL,giving_goal_cents=NULL,giving_metadata_json='{}',
      archived_at=NULL,version=version+1,updated_at=datetime('now')
      WHERE id='fund_general'`
      )
      .bind('Stewardship and other unrestricted support for day-to-day parish operations.')
      .run();
    return 'fund_general';
  }
  const identity = `${sourceType}:${sourceId || name.toLowerCase()}`;
  const suffix = await digest(identity);
  // Once a catalog record is linked to a ledger fund, retain that identity.
  // Posted journal lines are immutable and must never be orphaned by replacing
  // their fund solely because the parish later edits its catalog metadata.
  let id = text(accountingFundId) || `fund_operational_${suffix}`;
  const identityOwner = await db
    .prepare(
      `SELECT id FROM accounting_funds
    WHERE giving_source_type=? AND giving_source_id=? LIMIT 1`
    )
    .bind(sourceType, text(sourceId))
    .first<OperationalSqlRow>();
  if (identityOwner?.id && identityOwner.id !== id) {
    if (text(accountingFundId)) {
      await releaseConflictingGivingIdentity(db, sourceType, sourceId, id);
    } else {
      id = identityOwner.id;
    }
  }
  if (!publish) {
    const existing = await db
      .prepare(
        `SELECT id FROM accounting_funds
      WHERE giving_source_type=? AND giving_source_id=? AND is_active=1 AND archived_at IS NULL`
      )
      .bind(sourceType, text(sourceId))
      .first<OperationalSqlRow>();
    if (existing?.id) return existing.id;
  }
  const code =
    fundCode(accountNumber) || `${sourceType === 'campaign' ? 'CAM' : 'GIV'}-${suffix.slice(0, 8).toUpperCase()}`;
  const displayName = text(name) || (sourceType === 'campaign' ? 'Giving Campaign' : 'Giving Fund');
  const resolvedRestriction = restriction(restrictionType, restricted ? 'donor_restricted_temporary' : 'unrestricted');
  await db
    .prepare(
      `INSERT INTO accounting_funds
    (id,code,name,description,restriction_type,purpose,is_default,is_active,is_system,
     giving_source_type,giving_source_id,giving_enabled,giving_slug,giving_goal_cents,giving_metadata_json)
    VALUES(?,?,?,?,?,?,0,1,0,?,?,1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET code=excluded.code,name=excluded.name,description=excluded.description,
      restriction_type=excluded.restriction_type,purpose=excluded.purpose,is_active=1,
      giving_source_type=excluded.giving_source_type,giving_source_id=excluded.giving_source_id,
      giving_enabled=1,giving_slug=excluded.giving_slug,giving_goal_cents=excluded.giving_goal_cents,
      giving_metadata_json=excluded.giving_metadata_json,archived_at=NULL,
      version=accounting_funds.version+1,updated_at=datetime('now')`
    )
    .bind(
      id,
      code,
      displayName,
      text(description) || null,
      resolvedRestriction,
      text(purpose) || displayName,
      sourceType,
      text(sourceId),
      text(slug) || null,
      goalCents == null ? null : cents(goalCents),
      JSON.stringify(metadata || {})
    )
    .run();
  return id;
}

export async function wireGivingOfferingToAccounting(env: Partial<Env>, offering: Record<string, unknown> = {}) {
  const parishId = text(offering.parishId);
  const db = await resolveOperationalAccountingDatabase(env, parishId);
  if (!db || !parishId) return null;
  const campaignId = text(offering.campaignId);
  const festalAlmsGift = ['alms', 'feast'].includes(text(offering.giftType).toLowerCase());
  const campaignGift = Boolean(campaignId) && !festalAlmsGift;
  const stewardshipGift = !campaignGift && isGeneralOperatingFund(offering.giftType, offering.fundId, offering.fund);
  const fundSourceId = campaignGift
    ? campaignId
    : stewardshipGift
      ? 'general'
      : text(offering.fundId) || text(offering.fund) || text(offering.giftType);
  const fundName = campaignGift
    ? text(offering.campaign)
    : stewardshipGift
      ? 'General Operating Fund'
      : text(offering.fund) || text(offering.giftType) || 'General Operating Fund';
  const fundId = await accountingFund(db, {
    sourceType: campaignGift ? 'campaign' : 'fund',
    sourceId: fundSourceId,
    name: fundName,
    restricted: Boolean(offering.donorRestricted),
  });
  const donationId =
    text(offering.id) ||
    text(offering.reference) ||
    text(offering.stripePaymentIntentId) ||
    text(offering.checkoutSessionId);
  if (!donationId) return null;
  const paymentIntentId = text(offering.stripePaymentIntentId);
  const sourceEventId = `give:${donationId}:succeeded`;
  // Later payment updates can include new fee information for the same payment.
  // Preserve the original posting for asynchronous ACH and recurring invoices with a Billing estimate.
  const preservePaymentPosting =
    ['ach', 'us_bank_account'].includes(text(offering.paymentMethod)) ||
    offering.estimatedStripeBillingFeeCents != null;
  const recorded =
    paymentIntentId && preservePaymentPosting
      ? await db
          .prepare(
            `SELECT occurred_at,net_amount FROM accounting_integration_source_events
             WHERE source_system='agapay_give' AND source_type='donation_succeeded'
             AND source_event_id=? AND payment_intent_id=?`
          )
          .bind(sourceEventId, paymentIntentId)
          .first<{ occurred_at: string; net_amount: number }>()
      : null;
  const occurredAt =
    recorded?.occurred_at || text(offering.completedAt) || text(offering.createdAt) || new Date().toISOString();
  const grossAmount = cents(offering.giftAmountCents ?? offering.amountCents);
  const event = await ingestAccountingSourceEvent(db, {
    actor: actor('accounting.integrations.post'),
    entitlementTier: 'parish',
    event: {
      sourceSystem: 'agapay_give',
      sourceType: 'donation_succeeded',
      sourceEventId,
      sourceObjectId: donationId,
      occurredAt,
      currency: text(offering.currency) || 'USD',
      grossAmount,
      // Ledger entries use the charge's Stripe balance transaction. The
      // separate Billing fee is an estimate until its own balance entry.
      netAmount:
        recorded?.net_amount ??
        (offering.stripeBalanceNetCents == null
          ? cents(offering.parishNetCents) + cents(offering.estimatedStripeBillingFeeCents) || grossAmount
          : cents(offering.stripeBalanceNetCents)),
      donationId,
      paymentIntentId,
      donationType: text(offering.giftType) || 'offering',
      campaignId,
      designatedFundId: fundId,
      donorRestricted: Boolean(offering.donorRestricted),
    },
  });
  const processed = await processAccountingSourceEvent(db, {
    actor: actor('accounting.integrations.post'),
    entitlementTier: 'parish',
    sourceEventId: event!.id,
  });
  await recognizeGivingFeeCoverage(db, {
    actor: actor('accounting.integrations.post'),
    entitlementTier: 'parish',
    offering,
    originalEventId: event!.id,
  });
  await db
    .prepare(
      `INSERT OR IGNORE INTO accounting_accounts
    (id,account_number,name,account_type_id,normal_balance,is_posting_account,is_system,requires_fund)
    VALUES('acct_5850','5850','AGAPAY Transaction Fees','type_expense','debit',1,1,1)`
    )
    .run();
  await recognizeGivingStripeFee(db, {
    actor: actor('accounting.integrations.post'),
    entitlementTier: 'parish',
    offering,
    donationId,
    fundId,
    occurredAt,
  });
  const agapayFee = cents(offering.agapayFeeCents);
  if (agapayFee) {
    const agapayFeeEvent = await ingestAccountingSourceEvent(db, {
      actor: actor('accounting.integrations.post'),
      entitlementTier: 'parish',
      event: {
        sourceSystem: 'agapay_give',
        sourceType: 'agapay_fee_assessed',
        sourceEventId: `give:${donationId}:agapay_fee`,
        sourceObjectId: donationId,
        occurredAt,
        currency: text(offering.currency) || 'USD',
        feeAmount: agapayFee,
        donationId,
        paymentIntentId,
        designatedFundId: fundId,
      },
    });
    await processAccountingSourceEvent(db, {
      actor: actor('accounting.integrations.post'),
      entitlementTier: 'parish',
      sourceEventId: agapayFeeEvent!.id,
    });
  }
  return processed;
}

async function chargeRefunds(env: StripeRequestEnv, charge: StripeChargeInput, stripeAccountId: string) {
  const embedded = charge.refunds;
  if (embedded?.data?.length && !embedded.has_more) return embedded.data;
  const chargeId = text(charge.id);
  if (!chargeId || !cents(charge.amount_refunded)) return [];

  const params = new URLSearchParams({ charge: chargeId, limit: '100' });
  const refunds: StripeRefundInput[] = [];
  const cursors = new Set<string>();
  while (true) {
    const path = `/v1/refunds?${params}`;
    const page = stripeAccountId
      ? await stripeGetConnectedRequest(env, path, stripeAccountId)
      : await stripeGetRequest(env, path);
    if (!page.ok || !Array.isArray(page.body.data) || !page.body.data.length) {
      throw new Error('Unable to load the Stripe charge refund records for Accounting.');
    }
    refunds.push(...(page.body.data as StripeRefundInput[]));
    if (!page.body.has_more) return refunds;
    const cursor = text(refunds.at(-1)?.id);
    if (!cursor || cursors.has(cursor)) throw new Error('Stripe refund pagination did not advance.');
    cursors.add(cursor);
    params.set('starting_after', cursor);
  }
}

function settledRefund(refund: StripeRefundInput) {
  return text(refund.id) && cents(refund.amount) && (!refund.status || refund.status === 'succeeded');
}

export async function wireGivingRefundsToAccounting(
  env: Partial<Env> & StripeRequestEnv,
  offering: Record<string, unknown> = {},
  charge: StripeChargeInput = {},
  stripeAccountId = ''
) {
  const db = await resolveOperationalAccountingDatabase(env, text(offering.parishId));
  const donationId =
    text(offering.id) ||
    text(offering.reference) ||
    text(offering.stripePaymentIntentId) ||
    text(offering.checkoutSessionId);
  if (!db || !donationId) return null;
  const campaignId = text(offering.campaignId);
  const festalAlmsGift = ['alms', 'feast'].includes(text(offering.giftType).toLowerCase());
  const campaignGift = Boolean(campaignId) && !festalAlmsGift;
  const stewardshipGift = !campaignGift && isGeneralOperatingFund(offering.giftType, offering.fundId, offering.fund);
  const fundId = await accountingFund(db, {
    sourceType: campaignGift ? 'campaign' : 'fund',
    sourceId: campaignGift
      ? campaignId
      : stewardshipGift
        ? 'general'
        : text(offering.fundId) || text(offering.fund) || text(offering.giftType),
    name: campaignGift
      ? text(offering.campaign)
      : stewardshipGift
        ? 'General Operating Fund'
        : text(offering.fund) || text(offering.giftType) || 'General Operating Fund',
    restricted: Boolean(offering.donorRestricted),
  });
  const refunds = await chargeRefunds(env, charge, stripeAccountId);
  const results = [];
  const original = await db
    .prepare(
      "SELECT id FROM accounting_integration_source_events WHERE source_system='agapay_give' AND source_event_id=?"
    )
    .bind(`give:${donationId}:succeeded`)
    .first<OperationalSqlRow>();
  for (const refund of refunds) {
    if (!settledRefund(refund)) continue;
    const refundId = text(refund.id);
    // Preserve already-ingested refunds, including their original allocation
    // and legacy source-object identity, when Stripe repeats the charge event.
    const existing = await db
      .prepare(
        "SELECT id,refund_amount FROM accounting_integration_source_events WHERE source_system='stripe' AND source_event_id=?"
      )
      .bind(`give:${donationId}:refund:${refundId}`)
      .first<OperationalSqlRow>();
    if (existing) {
      if (Number(existing.refund_amount) !== cents(refund.amount))
        throw new Error('Refund amount conflicts with the recorded accounting event.');
      results.push(
        await processAccountingSourceEvent(db, {
          actor: actor('accounting.integrations.post'),
          entitlementTier: 'parish',
          sourceEventId: existing.id,
        })
      );
      continue;
    }
    const source = await ingestAccountingSourceEvent(db, {
      actor: actor('accounting.integrations.post'),
      entitlementTier: 'parish',
      event: {
        sourceSystem: 'stripe',
        sourceType: cents(refund.amount) >= cents(charge.amount) ? 'donation_refunded' : 'donation_partially_refunded',
        sourceEventId: `give:${donationId}:refund:${refundId}`,
        sourceObjectId: refundId,
        originalSourceEventId: original?.id || '',
        occurredAt: refund.created ? new Date(refund.created * 1000).toISOString() : new Date().toISOString(),
        currency: text(refund.currency || charge.currency) || 'USD',
        refundAmount: cents(refund.amount),
        donationId,
        paymentIntentId: text(offering.stripePaymentIntentId),
        chargeId: text(charge.id),
        refundId,
        campaignId,
        designatedFundId: fundId,
        donorRestricted: Boolean(offering.donorRestricted),
      },
    });
    results.push(
      await processAccountingSourceEvent(db, {
        actor: actor('accounting.integrations.post'),
        entitlementTier: 'parish',
        sourceEventId: source!.id,
      })
    );
  }
  return results;
}

export async function wireGivingDisputeToAccounting(
  env: Partial<Env>,
  offering: Record<string, unknown>,
  dispute: StripeDisputeInput,
  { phase, occurredAt }: { phase: 'created' | 'closed'; occurredAt: string }
) {
  const db = await resolveOperationalAccountingDatabase(env, text(offering.parishId));
  const donationId = text(
    offering.id || offering.reference || offering.stripePaymentIntentId || offering.checkoutSessionId
  );
  const disputeId = text(dispute.id);
  const disputeAmount = cents(dispute.amount);
  if (!db || !donationId || !disputeId || !disputeAmount) return null;
  const donation = await db
    .prepare(
      `SELECT id, designated_fund_id, donor_restricted, campaign_id
      FROM accounting_integration_source_events WHERE source_system='agapay_give' AND source_event_id=?`
    )
    .bind(`give:${donationId}:succeeded`)
    .first<{ id: string; designated_fund_id: string; donor_restricted: number; campaign_id: string }>();
  const postingActor = actor('accounting.integrations.post');
  const facts = {
    sourceSystem: 'stripe',
    sourceObjectId: disputeId,
    currency: text(dispute.currency || offering.currency) || 'USD',
    disputeAmount,
    donationId,
    paymentIntentId: text(offering.stripePaymentIntentId),
    chargeId: stripeObjectId(dispute.charge),
    disputeId,
    campaignId: text(donation?.campaign_id || offering.campaignId),
    designatedFundId: text(donation?.designated_fund_id),
    donorRestricted: Boolean(donation?.donor_restricted ?? offering.donorRestricted),
  };
  async function postDisputeEvent(sourceType: string, originalSourceEventId: string, date: string) {
    const sourceEventId = `give:${donationId}:dispute:${disputeId}:${sourceType}`;
    const existing = await db!
      .prepare(
        "SELECT id, dispute_amount FROM accounting_integration_source_events WHERE source_system='stripe' AND source_event_id=?"
      )
      .bind(sourceEventId)
      .first<{ id: string; dispute_amount: number }>();
    if (existing && Number(existing.dispute_amount) !== disputeAmount) {
      throw new Error('Dispute amount conflicts with the recorded accounting event.');
    }
    const source =
      existing ||
      (await ingestAccountingSourceEvent(db!, {
        actor: postingActor,
        entitlementTier: 'parish',
        event: { ...facts, sourceType, sourceEventId, originalSourceEventId, occurredAt: date },
      }));
    return processAccountingSourceEvent(db!, {
      actor: postingActor,
      entitlementTier: 'parish',
      sourceEventId: source!.id,
    });
  }

  // A closed event can arrive first. A lost dispute does not withdraw the principal again.
  const openedAt = dispute.created ? new Date(dispute.created * 1000).toISOString() : occurredAt;
  const withdrawal = await postDisputeEvent('stripe_dispute_created', donation?.id || '', openedAt);
  if (phase === 'closed' && dispute.status === 'won') {
    return postDisputeEvent('stripe_dispute_won', withdrawal!.id, occurredAt);
  }
  return withdrawal;
}

export async function wireStripePayoutToAccounting(
  env: Partial<Env>,
  parishId: string,
  payout: {
    id: string;
    amount: number;
    currency: string;
    occurredAt: number;
    returned: boolean;
    balanceTransactionId: string;
  }
) {
  const db = await resolveOperationalAccountingDatabase(env, parishId);
  if (!db) return null;
  const postingActor = actor('accounting.integrations.post');
  const sourceType = payout.returned ? 'stripe_payout_reversed' : 'stripe_payout_paid';
  const existing = await db
    .prepare(
      "SELECT id,net_amount,currency FROM accounting_integration_source_events WHERE source_system='stripe' AND source_type=? AND payout_id=? LIMIT 2"
    )
    .bind(sourceType, payout.id)
    .all<{ id: string; net_amount: number; currency: string }>();
  const [prior] = existing.results || [];
  if (
    (existing.results?.length || 0) > 1 ||
    (prior && (Number(prior.net_amount) !== payout.amount || prior.currency !== payout.currency.toUpperCase()))
  ) {
    throw new Error('Stripe payout conflicts with the recorded accounting event.');
  }
  const source =
    prior ||
    (await ingestAccountingSourceEvent(db, {
      actor: postingActor,
      entitlementTier: 'parish',
      event: {
        sourceSystem: 'stripe',
        sourceType,
        sourceEventId: `stripe:payout:${payout.id}:${payout.returned ? 'returned' : 'paid'}`,
        sourceObjectId: payout.id,
        payoutId: payout.id,
        occurredAt: new Date(payout.occurredAt * 1000).toISOString(),
        currency: payout.currency,
        netAmount: payout.amount,
        balanceTransactionId: payout.balanceTransactionId,
      },
    }));
  const processed = await processAccountingSourceEvent(db, {
    actor: postingActor,
    entitlementTier: 'parish',
    sourceEventId: source!.id,
  });
  if (!payout.returned && processed?.status === 'posted') {
    // A return may have arrived while the original journal was posting.
    const returned = await db
      .prepare(
        "SELECT id FROM accounting_integration_source_events WHERE source_system='stripe' AND source_type='stripe_payout_reversed' AND payout_id=?"
      )
      .bind(payout.id)
      .first<{ id: string }>();
    if (returned)
      await processAccountingSourceEvent(db, {
        actor: postingActor,
        entitlementTier: 'parish',
        sourceEventId: returned.id,
      });
  }
  return processed;
}

export async function synchronizeGivingCatalogWithAccounting(
  env: Partial<Env>,
  parishId: string,
  registration: OperationalCatalogRegistration = {}
): Promise<AccountingCatalogSync> {
  const db = await resolveOperationalAccountingDatabase(env, parishId);
  if (!db) return { available: false, synchronized: 0 } as AccountingCatalogSync;
  return synchronizeGivingCatalogIntoDatabase(db, registration);
}

export async function synchronizeGivingCatalogIntoDatabase(
  db: PortabilityDatabase,
  registration: OperationalCatalogRegistration = {}
): Promise<AccountingCatalogSync> {
  const records = [
    ...(Array.isArray(registration.funds) ? registration.funds : []).map((item) => ({ ...item, sourceType: 'fund' })),
    ...(Array.isArray(registration.campaigns) ? registration.campaigns : []).map((item) => ({
      ...item,
      sourceType: 'campaign',
    })),
  ].filter((item) => item.enabled !== false);
  // Funds & Alms is the parish-managed catalog. Retire every non-system,
  // non-default accounting fund before republishing that catalog so parallel
  // fund lists cannot drift. Historical journal lines keep their fund IDs.
  await db
    .prepare(
      `UPDATE accounting_funds SET is_active=0,archived_at=COALESCE(archived_at,datetime('now')),
    giving_enabled=0,version=version+1,updated_at=datetime('now')
    WHERE is_system=0 AND is_default=0`
    )
    .run();
  const synchronized = [];
  for (const item of records) {
    const sourceId = text(item.id) || text(item.code) || text(item.slug) || text(item.name) || text(item.title);
    const accountingFundId = await accountingFund(db, {
      sourceType: item.sourceType,
      sourceId,
      name: text(item.name) || text(item.title) || text(item.label),
      description: item.description,
      purpose: item.purpose || item.description,
      accountNumber: item.accountNumber || item.code,
      restrictionType: item.restrictionType,
      restricted: Boolean(item.donorRestricted || item.restricted || item.sourceType === 'campaign'),
      goalCents: item.goalCents,
      slug: item.slug,
      metadata: {
        endsAt: item.endsAt || null,
        coverPhotoUrl: item.coverPhotoUrl || null,
        photos: Array.isArray(item.photos) ? item.photos : [],
        updates: Array.isArray(item.updates) ? item.updates : [],
        createdAt: item.createdAt || null,
        feastCampaign: Boolean(item.feastCampaign),
        enabled: item.enabled !== false,
        campaignName: item.campaignName || null,
      },
      accountingFundId: item.accountingFundId,
      publish: true,
    });
    const row = await db
      .prepare(
        `SELECT code,name,description,restriction_type,purpose
      FROM accounting_funds WHERE id=?`
      )
      .bind(accountingFundId)
      .first<OperationalSqlRow>();
    synchronized.push({
      ...item,
      id: sourceId,
      accountingFundId,
      accountNumber: row?.code || '',
      name: row?.name || item.name,
      description: row?.description || '',
      purpose: row?.purpose || '',
      restrictionType: row?.restriction_type || 'unrestricted',
    });
  }
  return {
    available: true,
    synchronized: synchronized.length,
    funds: synchronized
      .filter((item) => item.sourceType === 'fund')
      .map(({ sourceType, ...item }) => item) as NonNullable<DashboardRegistration['campaigns']>,
    campaigns: synchronized.filter((item) => item.sourceType === 'campaign').map(({ sourceType, ...item }) => item),
    feastCampaigns: Array.isArray(registration.feastCampaigns) ? registration.feastCampaigns : [],
  } as AccountingCatalogSync;
}

export async function loadGivingCatalogFromAccounting(
  env: Partial<Env>,
  parishId: string,
  registration: OperationalCatalogRegistration = {}
): Promise<AccountingLoadedCatalog> {
  const db = await resolveOperationalAccountingDatabase(env, parishId);
  if (!db)
    return {
      available: false,
      funds: registration.funds || [],
      campaigns: registration.campaigns || [],
      feastCampaigns: registration.feastCampaigns || [],
    } as AccountingLoadedCatalog;
  const rows =
    (
      await db
        .prepare(
          `SELECT id,code,name,description,restriction_type,purpose,
    giving_source_type,giving_source_id,giving_slug,giving_goal_cents,giving_metadata_json
    FROM accounting_funds
    WHERE giving_enabled=1 AND is_active=1 AND archived_at IS NULL
      AND giving_source_type IS NOT NULL AND giving_source_id IS NOT NULL
    ORDER BY code`
        )
        .all<OperationalSqlRow>()
    ).results || [];
  if (!rows.length)
    return {
      available: true,
      funds: registration.funds || [],
      campaigns: registration.campaigns || [],
      feastCampaigns: registration.feastCampaigns || [],
    } as AccountingLoadedCatalog;
  const mapped = rows.map((row) => {
    let metadata: OperationalCatalogEntry = {};
    try {
      metadata = JSON.parse(row.giving_metadata_json || '{}');
    } catch {
      metadata = {};
    }
    return {
      id: row.giving_source_id,
      accountingFundId: row.id,
      accountNumber: row.code,
      name: row.name,
      description: row.description || '',
      purpose: row.purpose || '',
      restrictionType: row.restriction_type,
      ...(row.giving_source_type === 'campaign'
        ? {
            slug: row.giving_slug || undefined,
            goalCents: row.giving_goal_cents ?? undefined,
            endsAt: metadata.endsAt || undefined,
            coverPhotoUrl: metadata.coverPhotoUrl || undefined,
            photos: Array.isArray(metadata.photos) ? metadata.photos : [],
            updates: Array.isArray(metadata.updates) ? metadata.updates : [],
            createdAt: metadata.createdAt || undefined,
            enabled: metadata.enabled !== false,
            campaignName: metadata.campaignName || undefined,
          }
        : {}),
    };
  });
  return {
    available: true,
    funds: mapped.filter((item) => rows.find((row) => row.id === item.accountingFundId)?.giving_source_type === 'fund'),
    campaigns: mapped.filter((item) => {
      const row = rows.find((candidate) => candidate.id === item.accountingFundId);
      if (row?.giving_source_type !== 'campaign') return false;
      try {
        return !JSON.parse(row.giving_metadata_json || '{}').feastCampaign;
      } catch {
        return true;
      }
    }) as NonNullable<DashboardRegistration['campaigns']>,
    feastCampaigns: Array.isArray(registration.feastCampaigns) ? registration.feastCampaigns : [],
  } as AccountingLoadedCatalog;
}

export async function wireCommerceOrderToAccounting(
  env: Partial<Env>,
  orderId: string,
  financials?: CommerceFinancials
) {
  if (!env?.AGAPAY_DB?.prepare || !orderId) return null;
  const order = await d1First<CommerceOrderSql>(env, 'SELECT * FROM commerce_orders WHERE id=?', orderId);
  if (
    !order ||
    !['paid', 'partially_refunded', 'refunded', 'disputed', 'dispute_closed'].includes(order.payment_status)
  )
    return null;
  const db = await resolveOperationalAccountingDatabase(env, order.parish_id);
  if (!db) return null;
  const prior = await commerceOrderSource(db, order.id);
  if (prior && order.commerce_module === 'events') {
    const result = await processCommerceSourceEvent(db, {
      actor: actor('accounting.commerce.post'),
      entitlementTier: 'parish',
      sourceEventId: prior.id,
    });
    if (financials) await wireCommerceFee(db, order, prior, financials);
    return result;
  }
  let items = await d1All<CommerceItemSql>(
    env,
    'SELECT * FROM commerce_order_items WHERE order_id=? ORDER BY created_at,id',
    order.id
  );
  if (!items.length)
    items = [
      {
        product_id: order.product_id || order.id,
        sku: order.product_sku,
        item_name: order.item_description,
        item_category: order.item_category,
        quantity: order.quantity,
        subtotal_cents: order.subtotal_cents,
        tax_cents: order.tax_cents,
        cost_basis_cents: null,
      },
    ];
  items = allocateCommerceItemTax(items, order.tax_cents);
  const commerceModule = text(order.commerce_module) || 'bookstore';
  const fallbackItemName = commerceModule === 'events' ? 'Event item' : 'Bookstore item';
  for (const item of items) {
    const operationalId = text(item.product_id) || text(item.variant_id) || text(item.id);
    await db
      .prepare(
        `INSERT INTO accounting_commerce_items
      (id,operational_item_id,sku,name,category_id,default_revenue_account_id,default_fund_id,
       is_taxable,is_inventory_tracked,current_unit_cost,quantity_on_hand)
      VALUES(?,?,?,?,?,'acct_4050','fund_general',?,0,?,0)
      ON CONFLICT(operational_item_id) DO UPDATE SET sku=excluded.sku,name=excluded.name,
       category_id=excluded.category_id,is_taxable=excluded.is_taxable,
       current_unit_cost=COALESCE(excluded.current_unit_cost,accounting_commerce_items.current_unit_cost),
       is_active=1,version=accounting_commerce_items.version+1,updated_at=datetime('now')`
      )
      .bind(
        `commerceitem_${await digest(operationalId)}`,
        operationalId,
        text(item.sku) || null,
        text(item.item_name) || fallbackItemName,
        text(item.item_category) || null,
        item.accountingTaxCents! > 0 || Boolean(text(item.tax_code)) ? 1 : 0,
        item.cost_basis_cents == null ? null : cents(item.cost_basis_cents)
      )
      .run();
  }
  const gross = items.reduce((sum, item) => sum + cents(item.subtotal_cents), 0) || cents(order.subtotal_cents);
  const tax = cents(order.tax_cents);
  const source = await ingestCommerceSourceEvent(db, {
    actor: actor('accounting.commerce.post'),
    entitlementTier: 'parish',
    event: {
      sourceType: 'commerce_sale_completed',
      sourceEventId: `commerce:${order.id}:completed`,
      orderId: order.id,
      orderNumber: text(order.order_number),
      occurredAt: order.completed_at || order.updated_at,
      commerceChannel: commerceModule,
      tenderType: 'stripe',
      grossMerchandiseAmount: gross,
      taxableAmount: tax ? gross : 0,
      taxExemptAmount: tax ? 0 : gross,
      salesTaxAmount: tax,
      ...(commerceModule === 'events'
        ? {}
        : {
            feeAmount: cents(order.stripe_fee_cents),
            netAmount: cents(order.parish_net_cents),
          }),
      settlementProfileId: text(order.settlement_profile_id),
      items: await Promise.all(
        items.map(async (item) => ({
          operationalItemId: text(item.product_id) || text(item.variant_id) || text(item.id),
          sku: text(item.sku),
          name: text(item.item_name) || fallbackItemName,
          quantity: cents(item.quantity) || 1,
          grossAmount: cents(item.subtotal_cents),
          taxAmount: item.accountingTaxCents,
          unitCostSnapshot: item.cost_basis_cents == null ? null : cents(item.cost_basis_cents),
          ...(commerceModule === 'events' ? await commerceListingFacts(env, order.parish_id, item) : {}),
        }))
      ),
    },
  });
  const result = await processCommerceSourceEvent(db, {
    actor: actor('accounting.commerce.post'),
    entitlementTier: 'parish',
    sourceEventId: source!.id,
  });
  if (commerceModule === 'events' && financials)
    await wireCommerceFee(
      db,
      order,
      { id: source!.id, occurred_at: order.completed_at || order.updated_at },
      financials
    );
  return result;
}

export async function wireCommerceChargeFeeToAccounting(
  env: Partial<Env>,
  parishId: string,
  paymentIntentId: string,
  loadFinancials: () => Promise<CommerceFinancials>
) {
  const order = await d1First<CommerceOrderSql>(
    env,
    `
    SELECT * FROM commerce_orders WHERE parish_id=? AND stripe_payment_intent_id=? AND commerce_module='events'
  `,
    parishId,
    paymentIntentId
  );
  if (!order) return;
  const db = await resolveOperationalAccountingDatabase(env, parishId);
  if (!db) return;
  const sale = await commerceOrderSource(db, order.id);
  if (!sale) return;
  const financials = await loadFinancials();
  if (financials.stripeFeeSource !== 'balance_transaction' || !financials.stripeBalanceTransactionId) return;
  await d1Run(
    env,
    'UPDATE commerce_orders SET stripe_fee_cents=?,parish_net_cents=? WHERE id=? AND parish_id=?',
    cents(financials.stripeFeeCents),
    cents(financials.parishNetCents),
    order.id,
    parishId
  );
  await wireCommerceFee(db, order, sale, financials);
}

export async function wireCommerceDisputeToAccounting(
  env: Partial<Env>,
  orderId: string,
  dispute: StripeDisputeInput = {},
  phase = 'created'
) {
  if (!env?.AGAPAY_DB?.prepare || !orderId) return null;
  const order = await d1First<CommerceOrderSql>(env, 'SELECT * FROM commerce_orders WHERE id=?', orderId);
  if (!order) return null;
  const db = await resolveOperationalAccountingDatabase(env, order.parish_id);
  if (!db) return null;
  const disputeId = text(dispute.id);
  const amount = cents(dispute.amount);
  if (!disputeId || !amount) return null;
  const won = phase === 'closed' && text(dispute.status).toLowerCase() === 'won';
  const sourceType = won
    ? 'commerce_dispute_won'
    : phase === 'closed'
      ? 'commerce_dispute_lost'
      : 'commerce_dispute_created';
  const source = await ingestCommerceSourceEvent(db, {
    actor: actor('accounting.commerce.post'),
    entitlementTier: 'parish',
    event: {
      sourceType,
      sourceEventId: `commerce:${order.id}:dispute:${disputeId}:${phase}`,
      orderId: order.id,
      orderNumber: text(order.order_number),
      occurredAt: dispute.created ? new Date(dispute.created * 1000).toISOString() : new Date().toISOString(),
      currency: text(dispute.currency) || 'USD',
      commerceChannel: text(order.commerce_module) || 'bookstore',
      tenderType: 'stripe',
      grossMerchandiseAmount: amount,
      settlementProfileId: text(order.settlement_profile_id),
    },
  });
  return processCommerceSourceEvent(db, {
    actor: actor('accounting.commerce.post'),
    entitlementTier: 'parish',
    sourceEventId: source!.id,
  });
}

export async function wireCommerceRefundsToAccounting(
  env: Partial<Env> & StripeRequestEnv,
  orderId: string,
  charge: StripeChargeInput = {},
  stripeAccountId = ''
) {
  if (!env?.AGAPAY_DB?.prepare || !orderId) return [];
  const order = await d1First<CommerceOrderSql>(env, 'SELECT * FROM commerce_orders WHERE id=?', orderId);
  if (!order) return [];
  const db = await resolveOperationalAccountingDatabase(env, order.parish_id);
  if (!db) return [];
  const total = cents(order.total_charged_cents) || cents(charge.amount);
  const refunds = await chargeRefunds(env, charge, stripeAccountId);
  const isListing = order.commerce_module === 'events';
  const original = isListing ? await commerceOrderSource(db, order.id) : null;
  if (isListing && !original) throw new Error('The original meal or event sale is awaiting its accounting source.');
  const listing = original ? await listingRefundContext(db, original.id, order.id) : null;
  const results = [];
  for (const refund of refunds
    .filter(settledRefund)
    .sort((a, b) => (a.created || 0) - (b.created || 0) || text(a.id).localeCompare(text(b.id)))) {
    const amount = cents(refund.amount);
    const refundId = text(refund.id);
    const sourceEventId = `commerce:${order.id}:refund:${refundId}`;
    const prior = listing?.prior.get(sourceEventId);
    if (prior) {
      if (prior.refund_amount !== amount) throw new Error('The Stripe refund amount differs from the recorded refund.');
      results.push(
        await processCommerceSourceEvent(db, {
          actor: actor('accounting.commerce.post'),
          entitlementTier: 'parish',
          sourceEventId: prior.id,
        })
      );
      continue;
    }
    const allocation = listing ? allocateListingRefund(amount, listing.remaining) : null;
    const tax =
      allocation?.tax ??
      (total ? Math.min(cents(order.tax_cents), Math.round((amount * cents(order.tax_cents)) / total)) : 0);
    const source = await ingestCommerceSourceEvent(db, {
      actor: actor('accounting.commerce.post'),
      entitlementTier: 'parish',
      event: {
        sourceType: amount >= total ? 'commerce_sale_refunded' : 'commerce_sale_partially_refunded',
        sourceEventId,
        refundId,
        orderId: order.id,
        orderNumber: text(order.order_number),
        occurredAt: refund.created
          ? new Date(refund.created * 1000).toISOString()
          : order.completed_at || order.updated_at,
        currency: text(refund.currency || charge.currency) || 'USD',
        commerceChannel: text(order.commerce_module) || 'bookstore',
        tenderType: 'stripe',
        refundAmount: amount,
        salesTaxAmount: tax,
        settlementProfileId: text(order.settlement_profile_id),
        ...(original && listing && allocation
          ? {
              originalSourceEventId: original.id,
              items: listing.items.flatMap((item, index) => {
                const part = allocation.parts[index];
                return part.amount
                  ? [
                      {
                        operationalItemId: item.operational_item_id,
                        name: item.name_snapshot,
                        quantity: item.quantity,
                        refundAmount: part.amount,
                        taxAmount: part.tax,
                        isResalableReturn: false,
                        listingKind: item.listing_kind,
                        ministryId: item.ministry_id,
                        ministryName: item.ministry_name,
                      },
                    ]
                  : [];
              }),
            }
          : {}),
      },
    });
    results.push(
      await processCommerceSourceEvent(db, {
        actor: actor('accounting.commerce.post'),
        entitlementTier: 'parish',
        sourceEventId: source!.id,
      })
    );
  }
  return results;
}

export interface AccountingLoadedCatalog {
  available: boolean;
  funds: NonNullable<DashboardRegistration['funds']>;
  campaigns: NonNullable<DashboardRegistration['campaigns']>;
  feastCampaigns: NonNullable<DashboardRegistration['feastCampaigns']>;
}
