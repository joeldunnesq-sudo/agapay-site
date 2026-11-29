import type { PortabilityDatabase } from '../../portability/contracts.js';
import { ingestCommerceSourceEvent, processCommerceSourceEvent } from './service.js';

export interface CommerceFinancials {
  stripeFeeSource?: string;
  stripeFeeCents?: number;
  stripeBalanceTransactionId?: string;
  parishNetCents?: number;
}

export async function wireCommerceFee(
  db: PortabilityDatabase,
  order: { id: string; order_number: string; settlement_profile_id: string },
  sale: { id: string; occurred_at: string },
  financials: CommerceFinancials
) {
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
  return processCommerceSourceEvent(db, { actor: postingActor, entitlementTier: 'parish', sourceEventId: source!.id });
}

interface CommerceOrderSource {
  id: string;
  occurred_at: string;
}

export async function commerceOrderSource(db: PortabilityDatabase, orderId: string) {
  return db
    .prepare(
      "SELECT * FROM accounting_integration_source_events WHERE source_system='agapay_commerce' AND source_event_id=?"
    )
    .bind(`commerce:${orderId}:completed`)
    .first<CommerceOrderSource>();
}
