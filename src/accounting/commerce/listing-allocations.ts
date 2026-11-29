import { d1First } from '../../lib/core.js';
import type { JournalLineInput } from '../ledger/service.js';
import type { PortabilityDatabase } from '../../portability/contracts.js';

interface RefundListingRow {
  operational_item_id: string;
  name_snapshot: string;
  listing_kind: string | null;
  ministry_id: string | null;
  ministry_name: string | null;
  quantity: number;
  gross_amount: number;
  discount_amount: number;
  tax_amount: number;
  refund_amount: number;
  source_event_id: string;
}

export interface ListingPostingAllocation {
  listingId: string;
  name: string;
  revenueAmount: number;
  taxAmount: number;
  fundId: string;
  revenueAccountId: string;
  taxAccountId: string;
  clearingAccountId: string;
  feeAccountId: string;
}

// Splitting at cumulative boundaries assigns every cent exactly once.
export function splitCommerceCents(total: number, weights: number[]) {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  let cumulative = 0;
  let allocated = 0;
  return weights.map((weight) => {
    cumulative += weight;
    const next = weightTotal ? Math.round((total * cumulative) / weightTotal) : 0;
    const part = next - allocated;
    allocated = next;
    return part;
  });
}

export function allocateListingRefund(
  amount: number,
  remaining: { revenue: number; tax: number }[],
  knownTax?: number
) {
  const taxTotal = remaining.reduce((sum, item) => sum + item.tax, 0);
  const revenueTotal = remaining.reduce((sum, item) => sum + item.revenue, 0);
  const tax = knownTax ?? splitCommerceCents(amount, [taxTotal, revenueTotal])[0];
  if (tax > taxTotal || amount - tax > revenueTotal || tax > amount)
    throw new Error('The refund exceeds the amounts available on the original order.');
  const revenueParts = splitCommerceCents(
    amount - tax,
    remaining.map((item) => item.revenue)
  );
  const taxParts = splitCommerceCents(
    tax,
    remaining.map((item) => item.tax)
  );
  return {
    tax,
    parts: remaining.map((item, index) => {
      item.revenue -= revenueParts[index];
      item.tax -= taxParts[index];
      return { amount: revenueParts[index] + taxParts[index], tax: taxParts[index] };
    }),
  };
}

export async function listingRefundContext(db: PortabilityDatabase, saleId: string, orderId: string) {
  const [sale, refunds, refundItems] = await Promise.all([
    db
      .prepare(`SELECT * FROM accounting_commerce_source_items WHERE source_event_id=? ORDER BY operational_item_id`)
      .bind(saleId)
      .all<RefundListingRow>(),
    db
      .prepare(
        `SELECT id, source_event_id, refund_amount, sales_tax_amount
      FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_object_id=?
      AND source_type IN ('commerce_sale_refunded','commerce_sale_partially_refunded') ORDER BY occurred_at,id`
      )
      .bind(orderId)
      .all<{ id: string; source_event_id: string; refund_amount: number; sales_tax_amount: number }>(),
    db
      .prepare(
        `SELECT i.* FROM accounting_commerce_source_items i
      JOIN accounting_integration_source_events e ON e.id=i.source_event_id
      WHERE e.source_system='agapay_commerce' AND e.source_object_id=?
        AND e.source_type IN ('commerce_sale_refunded','commerce_sale_partially_refunded')`
      )
      .bind(orderId)
      .all<RefundListingRow>(),
  ]);
  const items = sale.results;
  if (!items.length) throw new Error('The original sale has no listing allocations.');
  const remaining = items.map((item) => ({ revenue: item.gross_amount - item.discount_amount, tax: item.tax_amount }));
  for (const refund of refunds.results) {
    const allocations = refundItems.results.filter((item) => item.source_event_id === refund.id);
    if (!allocations.length) {
      // Older refunds retained order totals without listing allocations.
      allocateListingRefund(refund.refund_amount, remaining, refund.sales_tax_amount);
      continue;
    }
    for (const item of allocations) {
      const index = items.findIndex((saleItem) => saleItem.operational_item_id === item.operational_item_id);
      if (index < 0) throw new Error('A refund references a listing outside the original sale.');
      remaining[index].revenue -= item.refund_amount - item.tax_amount;
      remaining[index].tax -= item.tax_amount;
    }
  }
  if (remaining.some((item) => item.revenue < 0 || item.tax < 0))
    throw new Error('Existing refunds exceed the original listing allocations.');
  return { items, remaining, prior: new Map(refunds.results.map((refund) => [refund.source_event_id, refund])) };
}

export function listingSaleLines(allocations: ListingPostingAllocation[]): JournalLineInput[] {
  return allocations.flatMap((item) => [
    {
      accountId: item.clearingAccountId,
      fundId: item.fundId,
      debitAmount: item.revenueAmount + item.taxAmount,
      description: item.name,
    },
    { accountId: item.revenueAccountId, fundId: item.fundId, creditAmount: item.revenueAmount, description: item.name },
    ...(item.taxAmount
      ? [
          {
            accountId: item.taxAccountId,
            fundId: item.fundId,
            creditAmount: item.taxAmount,
            description: `Sales tax · ${item.name}`,
          },
        ]
      : []),
  ]);
}

export function listingFeeLines(allocations: ListingPostingAllocation[], fee: number): JournalLineInput[] {
  const amounts = splitCommerceCents(
    fee,
    allocations.map((item) => item.revenueAmount + item.taxAmount)
  );
  return allocations.flatMap((item, index) => {
    const amount = amounts[index];
    return amount
      ? [
          { accountId: item.feeAccountId, fundId: item.fundId, debitAmount: amount, description: item.name },
          { accountId: item.clearingAccountId, fundId: item.fundId, creditAmount: amount, description: item.name },
        ]
      : [];
  });
}

export function listingRefundLines(
  allocations: ListingPostingAllocation[],
  refunds: { listingId: string; amount: number; tax: number }[]
): JournalLineInput[] {
  return refunds.flatMap(({ listingId, amount, tax }) => {
    const item = allocations.find((allocation) => allocation.listingId === listingId);
    if (!item || !amount || tax > amount) return [];
    return [
      ...(amount > tax
        ? [
            {
              accountId: item.revenueAccountId,
              fundId: item.fundId,
              debitAmount: amount - tax,
              description: `Refund · ${item.name}`,
            },
          ]
        : []),
      ...(tax
        ? [
            {
              accountId: item.taxAccountId,
              fundId: item.fundId,
              debitAmount: tax,
              description: `Tax refund · ${item.name}`,
            },
          ]
        : []),
      { accountId: item.clearingAccountId, fundId: item.fundId, creditAmount: amount, description: item.name },
    ];
  });
}

export async function commerceListingFacts(
  env: Partial<Env>,
  parishId: string,
  item: { product_id: string; item_category: string; snapshot_json?: string }
) {
  let snapshot: { ministryId?: string; ministryName?: string } = {};
  try {
    snapshot = JSON.parse(item.snapshot_json || '{}') || {};
  } catch {
    // Recover older orders from their operational listing when available.
  }
  if (typeof snapshot.ministryId !== 'string' && item.product_id) {
    const listing = await d1First<{ ministry_id: string | null; ministry_name: string | null }>(
      env,
      `
      SELECT p.ministry_id, m.display_name AS ministry_name FROM commerce_products p
      LEFT JOIN directory_ministries m ON m.id=p.ministry_id AND m.parish_id=p.parish_id
      WHERE p.id=? AND p.parish_id=? AND p.commerce_module='events'
    `,
      item.product_id,
      parishId
    );
    snapshot = { ministryId: listing?.ministry_id || '', ministryName: listing?.ministry_name || '' };
  }
  return {
    listingKind: item.item_category === 'meal' ? 'meal' : 'event',
    ministryId: snapshot.ministryId || '',
    ministryName: snapshot.ministryName || (snapshot.ministryId ? 'Ministry' : 'Parish'),
  };
}
