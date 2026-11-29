// Generated from src/accounting/commerce/listing-fees.ts by npm run build:server. Do not edit.
import { ingestCommerceSourceEvent, processCommerceSourceEvent } from './service.js';
async function wireCommerceFee(db, order, sale, financials) {
  const transaction = financials.stripeBalanceTransactionId?.trim();
  const fee = Number(financials.stripeFeeCents || 0);
  if (financials.stripeFeeSource !== 'balance_transaction' || !transaction || !Number.isSafeInteger(fee) || fee <= 0)
    return;
  const postingActor = { id: 'agapay_operational_sync', type: 'system', capabilities: ['accounting.commerce.post'] };
  const source = await ingestCommerceSourceEvent(db, {
    actor: postingActor,
    entitlementTier: 'parish',
    event: {
      sourceType: 'commerce_fee_assessed',
      sourceEventId: `commerce:stripe_fee:${transaction}`,
      orderId: order.id,
      orderNumber: order.order_number || '',
      occurredAt: sale.occurred_at,
      commerceChannel: 'events',
      feeAmount: fee,
      originalSourceEventId: sale.id,
      balanceTransactionId: transaction,
      settlementProfileId: order.settlement_profile_id || '',
    },
  });
  return processCommerceSourceEvent(db, { actor: postingActor, entitlementTier: 'parish', sourceEventId: source.id });
}
async function commerceOrderSource(db, orderId) {
  return db
    .prepare(
      "SELECT * FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_event_id=?"
    )
    .bind(`commerce:${orderId}:completed`)
    .first();
}
export { commerceOrderSource, wireCommerceFee };
