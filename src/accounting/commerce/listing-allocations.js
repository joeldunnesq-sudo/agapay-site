// Generated from src/accounting/commerce/listing-allocations.ts by npm run build:server. Do not edit.
import { d1First } from '../../lib/core.js';
function splitCommerceCents(total, weights) {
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
function allocateListingRefund(amount, remaining, knownTax) {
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
async function listingRefundContext(db, saleId, orderId) {
  const [sale, refunds, refundItems] = await Promise.all([
    db
      .prepare(`SELECT * FROM accounting_commerce_source_items WHERE source_event_id=? ORDER BY operational_item_id`)
      .bind(saleId)
      .all(),
    db
      .prepare(
        `SELECT id, source_event_id, refund_amount, sales_tax_amount
      FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_object_id=?
      AND source_type IN ('commerce_sale_refunded','commerce_sale_partially_refunded') ORDER BY occurred_at,id`
      )
      .bind(orderId)
      .all(),
    db
      .prepare(
        `SELECT i.* FROM accounting_commerce_source_items i
      JOIN accounting_integration_source_events e ON e.id=i.source_event_id
      WHERE e.source_system='agapay_commerce' AND e.source_object_id=?
        AND e.source_type IN ('commerce_sale_refunded','commerce_sale_partially_refunded')`
      )
      .bind(orderId)
      .all(),
  ]);
  const items = sale.results;
  if (!items.length) throw new Error('The original sale has no listing allocations.');
  const remaining = items.map((item) => ({ revenue: item.gross_amount - item.discount_amount, tax: item.tax_amount }));
  for (const refund of refunds.results) {
    const allocations = refundItems.results.filter((item) => item.source_event_id === refund.id);
    if (!allocations.length) {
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
function listingSaleLines(allocations) {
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
function listingFeeLines(allocations, fee) {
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
function listingRefundLines(allocations, refunds) {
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
async function commerceListingFacts(env, parishId, item) {
  let snapshot = {};
  try {
    snapshot = JSON.parse(item.snapshot_json || '{}') || {};
  } catch {}
  if (typeof snapshot.ministryId !== 'string' && item.product_id) {
    const listing = await d1First(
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
export {
  allocateListingRefund,
  commerceListingFacts,
  listingFeeLines,
  listingRefundContext,
  listingRefundLines,
  listingSaleLines,
  splitCommerceCents,
};
