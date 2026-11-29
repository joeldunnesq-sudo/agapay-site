import type { PortabilityDatabase } from '../../portability/contracts.js';
import type { LedgerServiceActor, JournalLineInput } from '../ledger/service.js';
interface CommerceSqlRow {
  cash_account_id: string;
  external_clearing_account_id: string;
  tax_amount: number;
  posting_mode: string;
  item_config_id: string;
  original_source_event_id: string | null;
  balance_transaction_id: string | null;
  proposal_json: string | null;
  listing_kind: string | null;
  ministry_id: string | null;
  ministry_name: string | null;
  account_id: string;
  debit_amount: number;
  credit_amount: number;
  description: string;
  name: string;
  account_number: string;
  account_type_id: string;
  is_active: number;
  is_posting_account: number;
  code: string;
  entry_number: string;
  id: string;
  source_type: string;
  source_event_id: string;
  source_object_id: string;
  order_number: string;
  commerce_channel: string;
  tender_type: string;
  gross_merchandise_amount: number;
  discount_amount: number;
  taxable_amount: number;
  tax_exempt_amount: number;
  sales_tax_amount: number;
  shipping_amount: number;
  tip_or_donation_amount: number;
  fee_amount: number;
  refund_amount: number;
  net_amount: number;
  status: string;
  posting_status: string;
  journal_entry_id: string;
  exception_code: string;
  exception_message: string;
  correlation_id: string;
  quantity_on_hand: number;
  operational_item_id: string;
  sku: string;
  barcode: string;
  is_taxable: number;
  is_inventory_tracked: number;
  current_unit_cost: number | null;
  version: number;
  payload_hash: string;
  quantity: number;
  occurred_at: string;
  category_id: string;
  item_category_id: string;
  revenue_stream_id: string;
  settlement_profile_id: string;
  item_id: string;
  revenue_account_id: string;
  default_revenue_account_id: string;
  sales_tax_liability_account_id: string;
  fee_expense_account_id: string;
  clearing_account_id: string;
  stripe_clearing_account_id: string;
  refund_account_id: string;
  inventory_asset_account_id: string;
  cogs_account_id: string;
  fund_id: string;
  default_fund_id: string;
  tax_jurisdiction: string;
  unit_cost_snapshot: number | null;
  name_snapshot: string;
  is_resalable_return: number;
  gross_amount: number;
  default_bank_account_id: string;
  gross_sales: number;
  refunds: number;
  merchandise_refunds: number;
  tax: number;
  fees: number;
  unposted: number;
  exceptions: number;
  jurisdiction: string;
  taxable_sales: number;
  exempt_sales: number;
  tax_collected: string;
  tax_refunded: number;
  orders_found: number;
  already_posted: number;
  ready_to_post: string;
  taxable_total: number;
  exempt_total: number;
  tax_total: number;
  refund_total: number;
  fee_total: number;
  missing_mappings: number;
}
export interface CommerceSourceInput extends Record<string, unknown> {
  sourceType: string;
  sourceEventId: string;
  orderId: string;
  occurredAt: string;
  items?: Record<string, unknown>[];
}
interface CommerceActorOptions {
  actor: LedgerServiceActor;
  entitlementTier: string;
}
interface CommerceReportOptions extends CommerceActorOptions {
  startDate: string;
  endDate: string;
}
import { AccountingDatabaseError, ValidationError } from '../errors.js';
import { createJournalDraft, postJournalEntry } from '../ledger/service.js';
import { COMMERCE_ACCOUNTING_SOURCE_TYPES } from '../../payments/classification.js';
import { listingFeeLines, listingRefundLines, listingSaleLines } from './listing-allocations.js';
import type { ListingPostingAllocation } from './listing-allocations.js';

export const COMMERCE_SOURCE_TYPES = COMMERCE_ACCOUNTING_SOURCE_TYPES;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function id(p: string) {
  return `${p}_${crypto.randomUUID()}`;
}
function now() {
  return new Date().toISOString();
}
async function first(db: PortabilityDatabase, q: string, ...p: unknown[]) {
  return db
    .prepare(q)
    .bind(...p)
    .first<CommerceSqlRow>();
}
async function all(db: PortabilityDatabase, q: string, ...p: unknown[]) {
  return (
    (
      await db
        .prepare(q)
        .bind(...p)
        .all<CommerceSqlRow>()
    ).results || []
  );
}
async function run(db: PortabilityDatabase, q: string, ...p: unknown[]) {
  return db
    .prepare(q)
    .bind(...p)
    .run();
}
function access(actor: LedgerServiceActor, cap: string, tier: string) {
  if (tier !== 'parish')
    throw new AccountingDatabaseError('Bookstore and Parish Commerce accounting are available with Parish Accounting.');
  if (!actor?.id || !actor.capabilities?.includes(cap))
    throw new AccountingDatabaseError('Commerce accounting capability is required.', { details: { capability: cap } });
}
function money(v: unknown, n: string) {
  const x = Number(v || 0);
  if (!Number.isSafeInteger(x) || x < 0) throw new ValidationError(`${n} must use non-negative integer minor units.`);
  return x;
}
async function hash(v: unknown) {
  const b = new TextEncoder().encode(JSON.stringify(v));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}
function dto(r: CommerceSqlRow | null) {
  return (
    r &&
    Object.freeze({
      id: r!.id,
      sourceType: r!.source_type,
      sourceEventId: r!.source_event_id,
      orderId: r!.source_object_id,
      orderNumber: r!.order_number || '',
      channel: r!.commerce_channel || '',
      originalSourceEventId: r!.original_source_event_id || '',
      balanceTransactionId: r!.balance_transaction_id || '',
      tenderType: r!.tender_type || '',
      grossMerchandiseAmount: Number(r!.gross_merchandise_amount),
      discountAmount: Number(r!.discount_amount),
      taxableAmount: Number(r!.taxable_amount),
      taxExemptAmount: Number(r!.tax_exempt_amount),
      salesTaxAmount: Number(r!.sales_tax_amount),
      shippingAmount: Number(r!.shipping_amount),
      tipOrDonationAmount: Number(r!.tip_or_donation_amount),
      feeAmount: Number(r!.fee_amount),
      refundAmount: Number(r!.refund_amount),
      netAmount: Number(r!.net_amount),
      status: r!.status,
      postingStatus: r!.posting_status,
      journalEntryId: r!.journal_entry_id || '',
      exceptionCode: r!.exception_code || '',
      exceptionMessage: r!.exception_message || '',
      correlationId: r!.correlation_id || '',
    })
  );
}
export async function configureCommerceItem(
  db: PortabilityDatabase,
  { actor, entitlementTier, input }: CommerceActorOptions & { input: Record<string, unknown> }
) {
  access(actor, 'accounting.commerce.configure', entitlementTier);
  if (!input?.operationalItemId || !String(input.name || '').trim())
    throw new ValidationError('Operational item identity and name are required.');
  const existing = await first(
      db,
      'SELECT * FROM accounting_commerce_items WHERE operational_item_id=?',
      input.operationalItemId
    ),
    itemId = existing?.id || id('commerceitem');
  if (existing)
    await run(
      db,
      `UPDATE accounting_commerce_items SET sku=?,barcode=?,name=?,category_id=?,revenue_stream_id=?,default_revenue_account_id=?,default_fund_id=?,tax_category_id=?,is_taxable=?,is_inventory_tracked=?,inventory_asset_account_id=?,cogs_account_id=?,current_unit_cost=?,costing_method=?,quantity_on_hand=?,version=version+1,updated_at=datetime('now') WHERE id=? AND version=?`,
      input.sku || null,
      input.barcode || null,
      input.name,
      input.categoryId || null,
      input.revenueStreamId || null,
      input.defaultRevenueAccountId || null,
      input.defaultFundId || null,
      input.taxCategoryId || null,
      Number(Boolean(input.isTaxable)),
      Number(Boolean(input.isInventoryTracked)),
      input.inventoryAssetAccountId || null,
      input.cogsAccountId || null,
      input.currentUnitCost ?? null,
      input.costingMethod || 'manual_cost',
      Number(input.quantityOnHand ?? existing.quantity_on_hand),
      itemId,
      Number(input.expectedVersion)
    );
  else
    await run(
      db,
      `INSERT INTO accounting_commerce_items(id,operational_item_id,sku,barcode,name,category_id,revenue_stream_id,default_revenue_account_id,default_fund_id,tax_category_id,is_taxable,is_inventory_tracked,inventory_asset_account_id,cogs_account_id,current_unit_cost,costing_method,quantity_on_hand) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      itemId,
      input.operationalItemId,
      input.sku || null,
      input.barcode || null,
      input.name,
      input.categoryId || null,
      input.revenueStreamId || null,
      input.defaultRevenueAccountId || null,
      input.defaultFundId || null,
      input.taxCategoryId || null,
      Number(Boolean(input.isTaxable)),
      Number(Boolean(input.isInventoryTracked)),
      input.inventoryAssetAccountId || null,
      input.cogsAccountId || null,
      input.currentUnitCost ?? null,
      input.costingMethod || 'manual_cost',
      Number(input.quantityOnHand || 0)
    );
  const r = await first(db, 'SELECT * FROM accounting_commerce_items WHERE id=?', itemId);
  return Object.freeze({
    id: r!.id,
    operationalItemId: r!.operational_item_id,
    sku: r!.sku || '',
    barcode: r!.barcode || '',
    name: r!.name,
    isTaxable: Boolean(r!.is_taxable),
    isInventoryTracked: Boolean(r!.is_inventory_tracked),
    currentUnitCost: r!.current_unit_cost === null ? null : Number(r!.current_unit_cost),
    quantityOnHand: Number(r!.quantity_on_hand),
    version: Number(r!.version),
  });
}
export async function ingestCommerceSourceEvent(
  db: PortabilityDatabase,
  { actor, entitlementTier, event }: CommerceActorOptions & { event: CommerceSourceInput }
) {
  access(actor, 'accounting.commerce.post', entitlementTier);
  if (
    !event ||
    !COMMERCE_SOURCE_TYPES.includes(event.sourceType) ||
    !event.sourceEventId ||
    !event.orderId ||
    !DATE.test(String(event.occurredAt || '').slice(0, 10))
  )
    throw new ValidationError('A supported canonical commerce source event is required.');
  const facts = {
    sourceType: event.sourceType,
    sourceEventId: event.sourceEventId,
    orderId: event.orderId,
    eventVersion: Number(event.eventVersion || 1),
    occurredAt: event.occurredAt,
    currency: String(event.currency || 'USD').toUpperCase(),
    channel: event.commerceChannel || 'bookstore',
    tender: event.tenderType || 'stripe',
    gross: money(event.grossMerchandiseAmount, 'grossMerchandiseAmount'),
    discount: money(event.discountAmount, 'discountAmount'),
    taxable: money(event.taxableAmount, 'taxableAmount'),
    exempt: money(event.taxExemptAmount, 'taxExemptAmount'),
    tax: money(event.salesTaxAmount, 'salesTaxAmount'),
    shipping: money(event.shippingAmount, 'shippingAmount'),
    tip: money(event.tipOrDonationAmount, 'tipOrDonationAmount'),
    fee: money(event.feeAmount, 'feeAmount'),
    refund: money(event.refundAmount, 'refundAmount'),
    net: Number(event.netAmount || 0),
    revenueStreamId: event.revenueStreamId || '',
    settlementProfileId: event.settlementProfileId || '',
    taxJurisdiction: event.taxJurisdiction || '',
    taxRateBasisPoints: Number(event.taxRateBasisPoints || 0),
    items: event.items || [],
    ...(event.originalSourceEventId ? { originalSourceEventId: event.originalSourceEventId } : {}),
    ...(event.balanceTransactionId ? { balanceTransactionId: event.balanceTransactionId } : {}),
  };
  const payloadHash = await hash(facts),
    prior = await first(
      db,
      "SELECT * FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_event_id=?",
      facts.sourceEventId
    );
  if (prior) {
    if (prior.payload_hash !== payloadHash)
      throw new ValidationError('Duplicate commerce event contains conflicting facts.');
    return dto(prior);
  }
  const sourceId = id('source'),
    grossCharge = Math.max(0, facts.gross - facts.discount + facts.tax + facts.shipping + facts.tip);
  const statement = db
    .prepare(
      `INSERT INTO accounting_integration_source_events(id,source_system,source_type,source_event_id,source_object_id,event_version,occurred_at,received_at,currency,gross_amount,fee_amount,net_amount,refund_amount,status,mapping_status,posting_status,revenue_stream_id,settlement_profile_id,correlation_id,payload_hash,commerce_channel,order_number,tender_type,gross_merchandise_amount,discount_amount,taxable_amount,tax_exempt_amount,sales_tax_amount,shipping_amount,tip_or_donation_amount,tax_jurisdiction,tax_rate_basis_points,original_source_event_id,balance_transaction_id,refund_id)
    VALUES(?,'agapay_commerce',?,?,?,CASE WHEN ? IS NOT NULL THEN (
      SELECT COALESCE(MAX(event_version),0)+1 FROM accounting_integration_source_events
      WHERE source_system='agapay_commerce' AND source_type=? AND source_object_id=?
    ) ELSE ? END,?,?,?,?,?,?,?,'received','pending','unposted',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(source_system,source_event_id) DO NOTHING`
    )
    .bind(
      sourceId,
      facts.sourceType,
      facts.sourceEventId,
      facts.orderId,
      event.refundId || null,
      facts.sourceType,
      facts.orderId,
      facts.eventVersion,
      facts.occurredAt,
      now(),
      facts.currency,
      grossCharge,
      facts.fee,
      facts.net,
      facts.refund,
      facts.revenueStreamId || null,
      facts.settlementProfileId || null,
      event.correlationId || null,
      payloadHash,
      facts.channel,
      event.orderNumber || null,
      facts.tender,
      facts.gross,
      facts.discount,
      facts.taxable,
      facts.exempt,
      facts.tax,
      facts.shipping,
      facts.tip,
      facts.taxJurisdiction || null,
      facts.taxRateBasisPoints,
      facts.originalSourceEventId || null,
      facts.balanceTransactionId || null,
      event.refundId || null
    );
  const items = facts.items.map((item) => {
    if (!item.operationalItemId || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0)
      throw new ValidationError('Commerce items require stable identity and quantity.');
    const listing = facts.channel === 'events';
    return db
      .prepare(
        `INSERT INTO accounting_commerce_source_items(id,source_event_id,operational_item_id,sku_snapshot,barcode_snapshot,name_snapshot,quantity,gross_amount,discount_amount,tax_amount,refund_amount,unit_cost_snapshot,is_resalable_return${listing ? ',listing_kind,ministry_id,ministry_name' : ''})
       SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?${listing ? ',?,?,?' : ''} WHERE EXISTS (SELECT 1 FROM accounting_integration_source_events WHERE id=?)`
      )
      .bind(
        id('sourceitem'),
        sourceId,
        item.operationalItemId,
        item.sku || null,
        item.barcode || null,
        item.name || 'Commerce item',
        Number(item.quantity),
        money(item.grossAmount, 'item gross'),
        money(item.discountAmount, 'item discount'),
        money(item.taxAmount, 'item tax'),
        money(item.refundAmount, 'item refund'),
        item.unitCostSnapshot ?? null,
        Number(item.isResalableReturn !== false),
        ...(listing ? [item.listingKind || null, item.ministryId || null, item.ministryName || null] : []),
        sourceId
      );
  });
  await db.batch([statement, ...items]);
  const stored = await first(
    db,
    "SELECT * FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_event_id=?",
    facts.sourceEventId
  );
  if (stored?.payload_hash !== payloadHash)
    throw new ValidationError('Duplicate commerce event contains conflicting facts.');
  return dto(stored);
}
async function mapping(db: PortabilityDatabase, e: CommerceSqlRow, item: CommerceSqlRow | null = null) {
  const settings = await first(db, "SELECT * FROM accounting_commerce_settings WHERE id='primary'"),
    rows = await all(
      db,
      `SELECT * FROM accounting_commerce_mappings WHERE is_active=1 AND (effective_from IS NULL OR effective_from<=?) AND (effective_to IS NULL OR effective_to>=?) ORDER BY CASE WHEN item_id=? THEN 0 WHEN item_category_id=? THEN 1 WHEN revenue_stream_id=? THEN 2 WHEN settlement_profile_id=? THEN 3 WHEN commerce_channel=? THEN 4 ELSE 5 END,version DESC`,
      e.occurred_at.slice(0, 10),
      e.occurred_at.slice(0, 10),
      item?.operational_item_id || '',
      item?.category_id || '',
      e.revenue_stream_id || '',
      e.settlement_profile_id || '',
      e.commerce_channel || ''
    );
  const r: Partial<CommerceSqlRow> =
    rows.find(
      (x) =>
        (!x.item_id || x.item_id === item?.operational_item_id) &&
        (!x.item_category_id || x.item_category_id === item?.category_id) &&
        (!x.commerce_channel || x.commerce_channel === e.commerce_channel) &&
        (!x.revenue_stream_id || x.revenue_stream_id === e.revenue_stream_id) &&
        (!x.settlement_profile_id || x.settlement_profile_id === e.settlement_profile_id)
    ) || {};
  const chosen =
    e.commerce_channel === 'events' && item
      ? rows.find((row) => row.id === 'listing:' + item.operational_item_id)
      : undefined;
  return {
    revenue:
      chosen?.revenue_account_id ||
      r!.revenue_account_id ||
      item?.default_revenue_account_id ||
      settings!.default_revenue_account_id,
    tax: r!.sales_tax_liability_account_id || settings!.sales_tax_liability_account_id,
    fee: r!.fee_expense_account_id || settings!.fee_expense_account_id,
    clearing: r!.clearing_account_id || settings!.stripe_clearing_account_id,
    refund: r!.refund_account_id || settings!.refund_account_id,
    inventory:
      r!.inventory_asset_account_id || item?.inventory_asset_account_id || settings!.inventory_asset_account_id,
    cogs: r!.cogs_account_id || item?.cogs_account_id || settings!.cogs_account_id,
    fund: chosen?.fund_id || r!.fund_id || item?.default_fund_id || settings!.default_fund_id,
    mappingId: chosen?.id || r!.id || 'defaults',
    settings,
  };
}

async function originalListingAllocations(db: PortabilityDatabase, event: CommerceSqlRow) {
  const original = await first(
    db,
    `SELECT * FROM accounting_integration_source_events
     WHERE source_system='agapay_commerce' AND source_type='commerce_sale_completed' AND source_object_id=?
       AND (? IS NULL OR id=?)`,
    event.source_object_id,
    event.original_source_event_id,
    event.original_source_event_id
  );
  if (original?.status !== 'posted' || !original.journal_entry_id) return null;
  const proposal = JSON.parse(original.proposal_json || '{}') as { listingAllocations?: ListingPostingAllocation[] };
  if (proposal.listingAllocations?.length) return proposal.listingAllocations;

  // Older sales used a single mapping for the whole order. The journal records
  // which accounts and fund were actually used, even after mappings change.
  const lines = await all(
    db,
    'SELECT * FROM accounting_journal_lines WHERE journal_entry_id=? ORDER BY line_number',
    original.journal_entry_id
  );
  const [clearing, revenue] = lines;
  const tax = lines.find((line) => line.description?.startsWith('Sales tax ·'));
  if (!clearing?.debit_amount || !revenue?.credit_amount || (original.sales_tax_amount && !tax)) return null;
  const [items, m] = await Promise.all([
    all(
      db,
      'SELECT * FROM accounting_commerce_source_items WHERE source_event_id=? ORDER BY operational_item_id',
      original.id
    ),
    mapping(db, original),
  ]);
  return items.map((item) => ({
    listingId: item.operational_item_id,
    name: item.name_snapshot,
    revenueAmount: item.gross_amount - item.discount_amount,
    taxAmount: item.tax_amount,
    fundId: revenue.fund_id,
    revenueAccountId: revenue.account_id,
    taxAccountId: tax?.account_id || m.tax,
    clearingAccountId: clearing.account_id,
    feeAccountId: m.fee,
  }));
}
function tenderAccount(m: Awaited<ReturnType<typeof mapping>>, e: CommerceSqlRow) {
  if (e.tender_type === 'stripe') return m.clearing;
  if (['cash', 'check'].includes(e.tender_type)) return m.settings!.cash_account_id;
  if (e.tender_type === 'external_terminal') return m.settings!.external_clearing_account_id;
  return '';
}
async function fail(db: PortabilityDatabase, e: CommerceSqlRow, code: string, message: string, status = 'exception') {
  await run(
    db,
    "UPDATE accounting_integration_source_events SET status=?,posting_status='failed',exception_code=?,exception_message=?,updated_at=datetime('now') WHERE id=? AND status<>'posted'",
    status,
    code,
    message,
    e.id
  );
  return dto(await first(db, 'SELECT * FROM accounting_integration_source_events WHERE id=?', e.id));
}
export async function processCommerceSourceEvent(
  db: PortabilityDatabase,
  {
    actor,
    entitlementTier,
    sourceEventId,
    approve = false,
    reviewOnly = false,
    expectedProposalHash,
  }: CommerceActorOptions & {
    sourceEventId: string;
    approve?: boolean;
    reviewOnly?: boolean;
    expectedProposalHash?: string;
  }
) {
  access(actor, approve || reviewOnly ? 'accounting.commerce.review' : 'accounting.commerce.post', entitlementTier);
  const e = await first(
    db,
    "SELECT * FROM accounting_integration_source_events WHERE id=? AND source_system='agapay_commerce'",
    sourceEventId
  );
  if (!e) throw new ValidationError('Commerce event was not found.');
  if (e.status === 'posted') return dto(e);
  const items = await all(
      db,
      'SELECT si.*,i.id item_config_id,i.category_id,i.default_revenue_account_id,i.default_fund_id,i.is_inventory_tracked,i.inventory_asset_account_id,i.cogs_account_id,i.current_unit_cost,i.quantity_on_hand FROM accounting_commerce_source_items si LEFT JOIN accounting_commerce_items i ON i.operational_item_id=si.operational_item_id WHERE si.source_event_id=? ORDER BY si.operational_item_id',
      e.id
    ),
    m = await mapping(db, e, items[0]);
  if (!tenderAccount(m, e) && e.source_type.includes('sale'))
    return fail(db, e, 'unsupported_tender', 'Commerce tender is not supported.');
  let listingAllocations: ListingPostingAllocation[] | undefined;
  let lines: JournalLineInput[] = [],
    inventory: {
      item: CommerceSqlRow;
      status: string;
      cost: number | null;
      totalCost?: number;
      returning?: boolean;
    }[] = [];
  const saleNet = Number(e.gross_merchandise_amount) - Number(e.discount_amount) + Number(e.shipping_amount),
    tax = Number(e.sales_tax_amount),
    tip = Number(e.tip_or_donation_amount);
  if (e.commerce_channel === 'events' && e.source_type === 'commerce_sale_completed' && items.length) {
    listingAllocations = await Promise.all(
      items.map(async (item) => {
        const itemMapping = await mapping(db, e, item);
        return {
          listingId: item.operational_item_id,
          name: item.name_snapshot,
          revenueAmount: Number(item.gross_amount) - Number(item.discount_amount),
          taxAmount: Number(item.tax_amount),
          fundId: itemMapping.fund,
          revenueAccountId: itemMapping.revenue,
          taxAccountId: itemMapping.tax,
          clearingAccountId: tenderAccount(itemMapping, e),
          feeAccountId: itemMapping.fee,
        };
      })
    );
    if (
      listingAllocations.reduce((sum, item) => sum + item.revenueAmount, 0) !== saleNet ||
      listingAllocations.reduce((sum, item) => sum + item.taxAmount, 0) !== tax ||
      tip
    )
      return fail(db, e, 'listing_allocation_mismatch', 'Listing allocations must match the paid order totals.');
    lines = listingSaleLines(listingAllocations);
  } else if (
    e.commerce_channel === 'events' &&
    (e.source_type === 'commerce_fee_assessed' ||
      ['commerce_sale_partially_refunded', 'commerce_sale_refunded'].includes(e.source_type))
  ) {
    const original = await originalListingAllocations(db, e);
    if (!original?.length)
      return fail(
        db,
        e,
        'original_sale_required',
        'Post the original sale before posting this entry.',
        'waiting_for_source'
      );
    if (e.source_type === 'commerce_fee_assessed') lines = listingFeeLines(original, Number(e.fee_amount));
    else {
      const refundItems = items.length
        ? items
        : original.length === 1
          ? [
              {
                operational_item_id: original[0].listingId,
                refund_amount: e.refund_amount,
                tax_amount: tax,
              },
            ]
          : [];
      const refunds = refundItems.map((item) => ({
        listingId: item.operational_item_id,
        amount: Number(item.refund_amount),
        tax: Number(item.tax_amount),
      }));
      if (
        refunds.reduce((sum, item) => sum + item.amount, 0) !== Number(e.refund_amount) ||
        refunds.reduce((sum, item) => sum + item.tax, 0) !== tax ||
        refunds.some((item) => item.tax > item.amount || !original.some((sale) => sale.listingId === item.listingId))
      )
        return fail(
          db,
          e,
          'refund_allocation_mismatch',
          'Refund allocations must match the original listings and tax.'
        );
      lines = listingRefundLines(original, refunds);
    }
  } else if (e.source_type === 'commerce_sale_completed') {
    const total = saleNet + tax + tip;
    lines.push(
      {
        accountId: tenderAccount(m, e),
        fundId: m.fund,
        debitAmount: total,
        description: `Commerce order ${e.order_number || e.source_object_id}`,
      },
      {
        accountId: m.revenue,
        fundId: m.fund,
        creditAmount: saleNet,
        description: 'Gross commerce sales less point-of-sale discounts',
      }
    );
    if (tax)
      lines.push({
        accountId: m.tax,
        fundId: m.fund,
        creditAmount: tax,
        description: `Sales tax · ${e.tax_jurisdiction || 'source allocation'}`,
      });
    if (tip)
      lines.push({
        accountId: 'acct_4010',
        fundId: m.fund,
        creditAmount: tip,
        description: 'Explicit voluntary additional donation',
      });
  } else if (e.source_type === 'commerce_fee_assessed' || e.source_type === 'commerce_chargeback_fee') {
    if (!e.fee_amount) return fail(db, e, 'invalid_fee', 'Actual fee amount is required.');
    lines = [
      { accountId: m.fee, fundId: m.fund, debitAmount: Number(e.fee_amount) },
      { accountId: m.clearing, fundId: m.fund, creditAmount: Number(e.fee_amount) },
    ];
  } else if (e.source_type === 'commerce_fee_refunded') {
    lines = [
      { accountId: m.clearing, fundId: m.fund, debitAmount: Number(e.fee_amount) },
      { accountId: m.fee, fundId: m.fund, creditAmount: Number(e.fee_amount) },
    ];
  } else if (['commerce_sale_partially_refunded', 'commerce_sale_refunded'].includes(e.source_type)) {
    const revenueRefund = items.length
      ? items.reduce((s, i) => s + Number(i.refund_amount) - Number(i.tax_amount), 0)
      : Number(e.refund_amount) - tax;
    if (revenueRefund < 0 || revenueRefund + tax !== Number(e.refund_amount))
      return fail(
        db,
        e,
        'refund_allocation_mismatch',
        'Refund revenue and tax allocation must equal the actual refund.'
      );
    lines = [
      { accountId: m.refund, fundId: m.fund, debitAmount: revenueRefund },
      { accountId: m.clearing, fundId: m.fund, creditAmount: Number(e.refund_amount) },
    ];
    if (tax) lines.push({ accountId: m.tax, fundId: m.fund, debitAmount: tax });
    for (const item of items) {
      if (item.is_inventory_tracked && item.is_resalable_return) {
        const cost = item.unit_cost_snapshot ?? item.current_unit_cost;
        if (cost !== null) {
          const totalCost = Number(item.quantity) * Number(cost);
          lines.push(
            {
              accountId: item.inventory_asset_account_id || m.inventory,
              fundId: item.default_fund_id || m.fund,
              debitAmount: totalCost,
            },
            {
              accountId: item.cogs_account_id || m.cogs,
              fundId: item.default_fund_id || m.fund,
              creditAmount: totalCost,
            }
          );
          inventory.push({ item, status: 'committed', cost: Number(cost), totalCost, returning: true });
        }
      }
    }
  } else if (e.source_type === 'commerce_dispute_won') {
    lines = [
      { accountId: m.clearing, fundId: m.fund, debitAmount: Number(e.gross_amount) },
      { accountId: m.refund, fundId: m.fund, creditAmount: Number(e.gross_amount) },
    ];
  } else if (['commerce_dispute_created', 'commerce_dispute_lost'].includes(e.source_type)) {
    lines = [
      { accountId: m.refund, fundId: m.fund, debitAmount: Number(e.gross_amount) },
      { accountId: m.clearing, fundId: m.fund, creditAmount: Number(e.gross_amount) },
    ];
  } else if (e.source_type === 'commerce_payout_paid') {
    const settings = await first(
      db,
      "SELECT default_bank_account_id FROM accounting_integration_settings WHERE id='give_stripe'"
    );
    lines = [
      { accountId: settings!.default_bank_account_id, fundId: m.fund, debitAmount: Number(e.net_amount) },
      { accountId: m.clearing, fundId: m.fund, creditAmount: Number(e.net_amount) },
    ];
  } else if (e.source_type === 'commerce_payout_reversed') {
    const settings = await first(
      db,
      "SELECT default_bank_account_id FROM accounting_integration_settings WHERE id='give_stripe'"
    );
    lines = [
      { accountId: m.clearing, fundId: m.fund, debitAmount: Math.abs(Number(e.net_amount)) },
      { accountId: settings!.default_bank_account_id, fundId: m.fund, creditAmount: Math.abs(Number(e.net_amount)) },
    ];
  } else {
    await run(
      db,
      "UPDATE accounting_integration_source_events SET status='ignored',posting_status='ignored',updated_at=datetime('now') WHERE id=?",
      e.id
    );
    return dto(await first(db, 'SELECT * FROM accounting_integration_source_events WHERE id=?', e.id));
  }
  if (e.source_type === 'commerce_sale_completed') {
    for (const item of items) {
      if (!item.is_inventory_tracked) continue;
      const cost = item.unit_cost_snapshot ?? item.current_unit_cost;
      if (cost === null) {
        inventory.push({ item, status: 'pending_cost', cost: null });
        continue;
      }
      if (Number(item.quantity) > Number(item.quantity_on_hand))
        return fail(db, e, 'negative_inventory', 'Inventory-tracked sale exceeds quantity on hand.');
      const totalCost = Number(item.quantity) * Number(cost);
      const listingFund = listingAllocations?.find(({ listingId }) => listingId === item.operational_item_id)?.fundId;
      lines.push(
        {
          accountId: item.cogs_account_id || m.cogs,
          fundId: listingFund || item.default_fund_id || m.fund,
          debitAmount: totalCost,
          description: `COGS · ${item.name_snapshot}`,
        },
        {
          accountId: item.inventory_asset_account_id || m.inventory,
          fundId: listingFund || item.default_fund_id || m.fund,
          creditAmount: totalCost,
          description: `Inventory sold · ${item.name_snapshot}`,
        }
      );
      inventory.push({ item, status: 'committed', cost: Number(cost), totalCost });
    }
  }
  const debit = lines.reduce((s, l) => s + Number(l.debitAmount || 0), 0),
    credit = lines.reduce((s, l) => s + Number(l.creditAmount || 0), 0);
  if (!lines.length || debit !== credit)
    return fail(db, e, 'invalid_posting_proposal', 'Commerce proposal must balance.');
  const proposal = {
    sourceEventId: e.id,
    postingDate: e.occurred_at.slice(0, 10),
    description: `Commerce · ${e.order_number || e.source_object_id}`,
    sourceType: `commerce.${e.source_type}`,
    sourceId: e.id,
    lines,
    mappingId: m.mappingId,
    ...(listingAllocations ? { listingAllocations } : {}),
  };
  const proposalHash = await hash(proposal);
  if (expectedProposalHash !== undefined && expectedProposalHash !== proposalHash)
    throw new ValidationError('This posting changed. Preview the current entry before posting.', {
      details: { conflict: true },
    });
  if (reviewOnly || (m.settings!.posting_mode === 'review_required' && !approve)) {
    await run(
      db,
      "UPDATE accounting_integration_source_events SET status='waiting_for_review',posting_status='pending_review',mapping_status='resolved',proposal_json=?,exception_code=NULL,exception_message=NULL,updated_at=datetime('now') WHERE id=? AND status<>'posted'",
      JSON.stringify(proposal),
      e.id
    );
    return dto(await first(db, 'SELECT * FROM accounting_integration_source_events WHERE id=?', e.id));
  }
  const elevated = {
    ...actor,
    capabilities: [...new Set([...actor.capabilities, 'accounting.journals.create', 'accounting.journals.post'])],
  };
  const findDraft = () =>
    first(
      db,
      'SELECT id,version,status FROM accounting_journal_entries WHERE source_type=? AND source_id=?',
      proposal.sourceType,
      e.id
    );
  const draft =
    (await findDraft()) ||
    (await createJournalDraft(db, {
      actor: elevated,
      entryDate: proposal.postingDate,
      description: proposal.description,
      sourceType: proposal.sourceType,
      sourceId: e.id,
      lines,
      correlationId: e.correlation_id || '',
    }).catch(async (error: unknown) => {
      const concurrent = await findDraft();
      if (!concurrent) throw error;
      return concurrent;
    }));
  if (draft.status === 'draft') {
    const draftLines = await all(
      db,
      'SELECT * FROM accounting_journal_lines WHERE journal_entry_id=? ORDER BY line_number',
      draft.id
    );
    if (
      draftLines.length !== lines.length ||
      draftLines.some((line, index) => {
        const expected = lines[index];
        return (
          line.account_id !== expected.accountId ||
          line.fund_id !== expected.fundId ||
          line.debit_amount !== (expected.debitAmount || 0) ||
          line.credit_amount !== (expected.creditAmount || 0)
        );
      })
    )
      return fail(
        db,
        e,
        'journal_draft_changed',
        'The saved journal draft differs from the current Commerce proposal.'
      );
  }
  const posted = await postJournalEntry(db, {
    actor: elevated,
    journalEntryId: draft.id,
    idempotencyKey: `commerce:${e.source_event_id}:${e.source_type}`,
    requestHash: proposalHash,
    expectedVersion: 1,
    correlationId: e.correlation_id || '',
  });
  for (const movement of inventory) {
    const movementId = id('inventory');
    const quantity = movement.returning ? Number(movement.item.quantity) : -Number(movement.item.quantity);
    const insert = db
      .prepare(
        `INSERT OR IGNORE INTO accounting_inventory_movements(id,item_id,movement_type,quantity,unit_cost,total_cost,source_type,source_id,occurred_at,journal_entry_id,status,correlation_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        movementId,
        movement.item.item_config_id,
        movement.returning ? 'return' : 'sale',
        quantity,
        movement.cost,
        movement.totalCost ?? null,
        e.source_type,
        e.source_event_id,
        e.occurred_at,
        posted!.id,
        movement.status,
        e.correlation_id || null
      );
    if (movement.status === 'committed') {
      await db.batch([
        insert,
        db
          .prepare(
            `UPDATE accounting_commerce_items SET quantity_on_hand=quantity_on_hand+?,version=version+1,updated_at=datetime('now')
         WHERE id=? AND EXISTS (SELECT 1 FROM accounting_inventory_movements WHERE id=?)`
          )
          .bind(quantity, movement.item.item_config_id, movementId),
      ]);
    } else await insert.run();
  }
  await run(
    db,
    'INSERT OR IGNORE INTO accounting_entry_links(id,journal_entry_id,source_type,source_id,relationship_type) VALUES(?,?,?,?,?)',
    id('link'),
    posted!.id,
    'commerce_order',
    e.source_object_id,
    'commerce_accounting'
  );
  const missing = inventory.some((x) => x.status === 'pending_cost');
  await run(
    db,
    "UPDATE accounting_integration_source_events SET status='posted',posting_status='posted',mapping_status='resolved',journal_entry_id=?,proposal_json=?,exception_code=?,exception_message=?,updated_at=datetime('now') WHERE id=? AND status<>'posted'",
    posted!.id,
    JSON.stringify(proposal),
    missing ? 'missing_unit_cost' : null,
    missing ? 'Revenue posted; inventory cost remains pending.' : null,
    e.id
  );
  return dto(await first(db, 'SELECT * FROM accounting_integration_source_events WHERE id=?', e.id));
}

export async function listCommercePostings(
  db: PortabilityDatabase,
  {
    actor,
    entitlementTier,
    channel,
    status,
    offset,
  }: CommerceActorOptions & {
    channel: string;
    status: string;
    offset: number;
  }
) {
  access(actor, 'accounting.commerce.view', entitlementTier);
  const limit = 20;
  const events = await all(
    db,
    `
    SELECT e.*, j.entry_number FROM accounting_integration_source_events e
    LEFT JOIN accounting_journal_entries j ON j.id=e.journal_entry_id
    WHERE e.source_system='agapay_commerce'
      AND (?='' OR e.commerce_channel=?)
      AND (?='all' OR (?='posted' AND e.status='posted')
        OR (?='review' AND e.status NOT IN ('posted','ignored','superseded')))
    ORDER BY e.occurred_at DESC,e.id DESC LIMIT ? OFFSET ?
  `,
    channel,
    channel,
    status,
    status,
    status,
    limit + 1,
    offset
  );
  const page = events.slice(0, limit);
  const itemSourceIds = [
    ...new Set(
      page.map((event) =>
        event.source_type === 'commerce_fee_assessed' ? event.original_source_event_id || event.id : event.id
      )
    ),
  ];
  const [items, accounts, funds] = await Promise.all([
    itemSourceIds.length
      ? all(
          db,
          `
      SELECT si.*, i.default_revenue_account_id, i.default_fund_id, i.version, i.category_id
      FROM accounting_commerce_source_items si
      LEFT JOIN accounting_commerce_items i ON i.operational_item_id=si.operational_item_id
      WHERE si.source_event_id IN (${itemSourceIds.map(() => '?').join(', ')}) ORDER BY si.name_snapshot,si.operational_item_id
    `,
          ...itemSourceIds
        )
      : [],
    all(
      db,
      'SELECT id,account_number,name,account_type_id,is_active,is_posting_account FROM accounting_accounts ORDER BY account_number'
    ),
    all(db, 'SELECT id,code,name,is_active FROM accounting_funds ORDER BY code'),
  ]);
  return {
    entries: await Promise.all(
      page.map(async (event) => {
        const proposal = event.proposal_json
          ? (JSON.parse(event.proposal_json) as {
              lines: JournalLineInput[];
              listingAllocations?: ListingPostingAllocation[];
            })
          : null;
        const itemSourceId =
          event.source_type === 'commerce_fee_assessed' ? event.original_source_event_id || event.id : event.id;
        return {
          ...dto(event),
          occurredAt: event.occurred_at,
          journalEntryNumber: event.entry_number || '',
          proposal: proposal ? { lines: proposal.lines, hash: await hash(proposal) } : null,
          items: items
            .filter((item) => item.source_event_id === itemSourceId)
            .map((item) => ({
              id: item.operational_item_id,
              name: item.name_snapshot,
              kind: item.listing_kind || item.category_id || '',
              ministryId: item.ministry_id || '',
              ministryName: item.ministry_name || '',
              fundId: item.default_fund_id || '',
              revenueAccountId: item.default_revenue_account_id || '',
              amount: item.refund_amount || item.gross_amount,
              tax: item.tax_amount,
              version: item.version || 0,
            })),
        };
      })
    ),
    accounts: accounts.map((account) => ({
      id: account.id,
      label: `${account.account_number} · ${account.name}`,
      selectable: account.account_type_id === 'type_revenue' && !!account.is_active && !!account.is_posting_account,
    })),
    funds: funds.map((fund) => ({ id: fund.id, label: `${fund.code} · ${fund.name}`, selectable: !!fund.is_active })),
    canMap: actor.capabilities.includes('accounting.commerce.configure'),
    canReview: actor.capabilities.includes('accounting.commerce.review'),
    nextOffset: events.length > limit ? offset + limit : null,
  };
}

export async function updateCommercePostingMapping(
  db: PortabilityDatabase,
  {
    actor,
    entitlementTier,
    sourceEventId,
    listingId,
    revenueAccountId,
    fundId,
    expectedVersion,
  }: CommerceActorOptions & {
    sourceEventId: string;
    listingId: string;
    revenueAccountId: string;
    fundId: string;
    expectedVersion: number;
  }
) {
  access(actor, 'accounting.commerce.configure', entitlementTier);
  const [listing, revenue, fund] = await Promise.all([
    first(
      db,
      `SELECT i.id,i.version FROM accounting_commerce_items i
      JOIN accounting_commerce_source_items si ON si.operational_item_id=i.operational_item_id
      JOIN accounting_integration_source_events e ON e.id=si.source_event_id
      WHERE e.source_system='agapay_commerce' AND e.source_type='commerce_sale_completed'
        AND e.commerce_channel='events' AND e.id=? AND si.operational_item_id=?`,
      sourceEventId,
      listingId
    ),
    first(
      db,
      "SELECT id FROM accounting_accounts WHERE id=? AND account_type_id='type_revenue' AND is_active=1 AND is_posting_account=1",
      revenueAccountId
    ),
    first(db, 'SELECT id FROM accounting_funds WHERE id=? AND is_active=1', fundId),
  ]);
  if (!listing || !revenue || !fund)
    throw new ValidationError('Choose an active revenue account and fund for this sale item.');
  if (listing.version !== expectedVersion)
    throw new ValidationError('This item mapping changed. Reload the Commerce section and try again.', {
      details: { conflict: true },
    });
  const results = (await db.batch([
    db
      .prepare(
        `INSERT INTO accounting_commerce_mappings(id,commerce_channel,item_id,revenue_account_id,fund_id)
      SELECT ?, 'events', operational_item_id, ?, ? FROM accounting_commerce_items WHERE id=? AND version=?
      ON CONFLICT(id) DO UPDATE SET revenue_account_id=excluded.revenue_account_id,fund_id=excluded.fund_id,
      version=accounting_commerce_mappings.version+1,updated_at=datetime('now')`
      )
      .bind('listing:' + listingId, revenueAccountId, fundId, listing.id, expectedVersion),
    db
      .prepare(
        `UPDATE accounting_commerce_items SET default_revenue_account_id=?,default_fund_id=?,
      version=version+1,updated_at=datetime('now') WHERE id=? AND version=?`
      )
      .bind(revenueAccountId, fundId, listing.id, expectedVersion),
  ])) as { meta?: { changes?: number } }[];
  if (!results[1]?.meta?.changes)
    throw new ValidationError('This item mapping changed. Reload the Commerce section and try again.', {
      details: { conflict: true },
    });
}
export async function commerceOverview(
  db: PortabilityDatabase,
  { actor, entitlementTier, startDate, endDate }: CommerceReportOptions
) {
  access(actor, 'accounting.commerce.view', entitlementTier);
  if (!DATE.test(startDate) || !DATE.test(endDate)) throw new ValidationError('Valid commerce dates are required.');
  const r = await first(
    db,
    `SELECT COALESCE(SUM(CASE WHEN source_type='commerce_sale_completed' AND status='posted' THEN gross_merchandise_amount ELSE 0 END),0) gross_sales,
      COALESCE(SUM(CASE WHEN source_type LIKE 'commerce_sale_%refunded' AND status='posted' THEN refund_amount ELSE 0 END),0) refunds,
      COALESCE(SUM(CASE WHEN source_type LIKE 'commerce_sale_%refunded' AND status='posted' THEN refund_amount-sales_tax_amount ELSE 0 END),0) merchandise_refunds,
      COALESCE(SUM(CASE WHEN source_type='commerce_sale_completed' AND status='posted' THEN sales_tax_amount ELSE 0 END),0) tax,
      COALESCE(SUM(CASE WHEN source_type='commerce_fee_assessed' AND status='posted' THEN fee_amount ELSE 0 END),0) fees,
      SUM(CASE WHEN status NOT IN('posted','ignored','superseded') THEN 1 ELSE 0 END) unposted,
      SUM(CASE WHEN exception_code IS NOT NULL THEN 1 ELSE 0 END) exceptions
      FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND date(occurred_at) BETWEEN ? AND ?`,
    startDate,
    endDate
  );
  return Object.freeze({
    startDate,
    endDate,
    grossSales: Number(r!.gross_sales),
    refunds: Number(r!.refunds),
    netSales: Number(r!.gross_sales) - Number(r!.merchandise_refunds),
    salesTaxCollected: Number(r!.tax),
    stripeFees: Number(r!.fees),
    unposted: Number(r!.unposted),
    exceptions: Number(r!.exceptions),
  });
}
export async function salesTaxLiabilityReport(
  db: PortabilityDatabase,
  { actor, entitlementTier, startDate, endDate }: CommerceReportOptions
) {
  access(actor, 'accounting.commerce.reports.view', entitlementTier);
  const rows = await all(
    db,
    `SELECT COALESCE(tax_jurisdiction,'Unspecified') jurisdiction,SUM(CASE WHEN source_type='commerce_sale_completed' AND status='posted' THEN taxable_amount ELSE 0 END) taxable_sales,SUM(CASE WHEN source_type='commerce_sale_completed' AND status='posted' THEN tax_exempt_amount ELSE 0 END) exempt_sales,SUM(CASE WHEN source_type='commerce_sale_completed' AND status='posted' THEN sales_tax_amount ELSE 0 END) tax_collected,SUM(CASE WHEN source_type LIKE 'commerce_sale_%refunded' AND status='posted' THEN sales_tax_amount ELSE 0 END) tax_refunded FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND date(occurred_at) BETWEEN ? AND ? GROUP BY COALESCE(tax_jurisdiction,'Unspecified')`,
    startDate,
    endDate
  );
  return Object.freeze({
    startDate,
    endDate,
    disclaimer:
      'This report supports bookkeeping and tax preparation. AGAPAY does not file sales-tax returns in Phase 3C.',
    rows: Object.freeze(
      rows.map((r) => ({
        jurisdiction: r!.jurisdiction,
        taxableSales: Number(r!.taxable_sales),
        exemptSales: Number(r!.exempt_sales),
        taxCollected: Number(r!.tax_collected),
        taxRefunded: Number(r!.tax_refunded),
        netTaxLiability: Number(r!.tax_collected) - Number(r!.tax_refunded),
      }))
    ),
  });
}
export async function previewCommerceBackfill(
  db: PortabilityDatabase,
  { actor, entitlementTier, startDate, endDate }: CommerceReportOptions
) {
  access(actor, 'accounting.commerce.backfill', entitlementTier);
  const r = await first(
    db,
    `SELECT COUNT(*) orders_found,SUM(CASE WHEN status='posted' THEN 1 ELSE 0 END) already_posted,SUM(CASE WHEN status IN('received','waiting_for_review') THEN 1 ELSE 0 END) ready_to_post,COALESCE(SUM(taxable_amount),0) taxable_total,COALESCE(SUM(tax_exempt_amount),0) exempt_total,COALESCE(SUM(sales_tax_amount),0) tax_total,COALESCE(SUM(refund_amount),0) refund_total,COALESCE(SUM(fee_amount),0) fee_total,SUM(CASE WHEN exception_code IS NOT NULL THEN 1 ELSE 0 END) missing_mappings FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND date(occurred_at) BETWEEN ? AND ?`,
    startDate,
    endDate
  );
  return Object.freeze({
    dryRun: true,
    ordersFound: Number(r!.orders_found),
    alreadyPosted: Number(r!.already_posted),
    readyToPost: Number(r!.ready_to_post),
    taxableSalesTotal: Number(r!.taxable_total),
    exemptSalesTotal: Number(r!.exempt_total),
    salesTaxTotal: Number(r!.tax_total),
    refundTotal: Number(r!.refund_total),
    feeTotal: Number(r!.fee_total),
    missingMappings: Number(r!.missing_mappings),
  });
}
export function commerceReportCsv(report: { rows?: readonly Record<string, unknown>[] }) {
  const safe = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const rows = [Object.keys(report.rows?.[0] || {}), ...(report.rows || []).map(Object.values)];
  return rows.map((r) => r!.map(safe).join(',')).join('\r\n');
}
