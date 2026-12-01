// Generated from src/accounting/ledger/gift-trace.ts by npm run build:server. Do not edit.
import { checkoutAttemptKeyPattern } from '../../payments/checkout-attempts.js';
const recurringLimit = 20;
async function traceAccountingGift(platform, ledger, parishId, reference, canViewReconciliation) {
  const attempt = checkoutAttemptKeyPattern.test(reference)
    ? await platform
        .prepare('SELECT id,checkout_session_id FROM giving_checkout_attempts WHERE id=? AND parish_id=?')
        .bind(reference.toLowerCase(), parishId)
        .first()
    : null;
  const lookup = attempt?.checkout_session_id || reference;
  const { results: matches } = await platform
    .prepare(
      `SELECT id,data,status,payment_status,checkout_session_id,payment_intent_id,stripe_subscription_id,created_at
     FROM donor_offerings
     WHERE parish_id=?1 AND (id=?2 OR checkout_session_id=?2 OR payment_intent_id=?2)
     ORDER BY CASE WHEN id=?2 THEN 0 ELSE 1 END, created_at DESC LIMIT 21`
    )
    .bind(parishId, lookup)
    .all();
  const direct = matches.map((row) => ({ row, gift: JSON.parse(row.data) }));
  const setup = direct.find(({ row, gift }) => gift.recordType === 'subscription_setup' && row.stripe_subscription_id);
  const related = setup
    ? (
        await platform
          .prepare(
            `SELECT id,data,status,payment_status,checkout_session_id,payment_intent_id,stripe_subscription_id,created_at
         FROM donor_offerings
         WHERE parish_id=? AND stripe_subscription_id=? AND id LIKE 'in_%'
         ORDER BY created_at DESC LIMIT 21`
          )
          .bind(parishId, setup.row.stripe_subscription_id)
          .all()
      ).results
    : [];
  const gifts = Array.from(
    new Map(
      [...direct, ...related.map((row) => ({ row, gift: JSON.parse(row.data) }))].map((record) => [
        record.row.id,
        record,
      ])
    ).values()
  ).slice(0, recurringLimit + (setup ? 1 : 0));
  if (!gifts.length) return attempt ? { attemptId: attempt.id, gifts: [], morePayments: false } : null;
  const ids = JSON.stringify(gifts.map(({ row }) => row.id));
  const intents = JSON.stringify(gifts.map(({ row }) => row.payment_intent_id).filter(Boolean));
  const [events, links, attemptRecord] = await Promise.all([
    ledger
      .prepare(
        `SELECT e.source_event_id,e.source_object_id,e.donation_id,e.payment_intent_id,e.source_type,e.status,
              e.exception_message,e.journal_entry_id,j.entry_number,j.status journal_status
       FROM accounting_integration_source_events e LEFT JOIN accounting_journal_entries j ON j.id=e.journal_entry_id
       WHERE e.source_system='agapay_give' AND (
         e.source_object_id IN (SELECT value FROM json_each(?1))
         OR e.donation_id IN (SELECT value FROM json_each(?1))
         OR e.payment_intent_id IN (SELECT value FROM json_each(?2)))
       ORDER BY e.occurred_at,e.source_event_id`
      )
      .bind(ids, intents)
      .all(),
    canViewReconciliation
      ? platform
          .prepare(
            `SELECT gift_id,payout_id,balance_transaction_id,report_month,net_cents FROM giving_payout_gifts
           WHERE parish_id=? AND gift_id IN (SELECT value FROM json_each(?)) ORDER BY report_month,payout_id`
          )
          .bind(parishId, ids)
          .all()
      : null,
    attempt ||
      platform
        .prepare('SELECT id FROM giving_checkout_attempts WHERE parish_id=? AND checkout_session_id=?')
        .bind(parishId, setup?.row.checkout_session_id || gifts[0].row.checkout_session_id || '')
        .first(),
  ]);
  const payoutIds = [...new Set(links?.results.map((link) => link.payout_id) || [])];
  const payouts = payoutIds.length
    ? (
        await ledger
          .prepare(
            `SELECT e.payout_id,e.source_type,e.status,e.journal_entry_id,j.entry_number,j.status journal_status
         FROM accounting_integration_source_events e LEFT JOIN accounting_journal_entries j ON j.id=e.journal_entry_id
         WHERE e.source_system='stripe' AND e.source_type IN ('stripe_payout_paid','stripe_payout_reversed')
           AND e.payout_id IN (SELECT value FROM json_each(?)) ORDER BY e.occurred_at`
          )
          .bind(JSON.stringify(payoutIds))
          .all()
      ).results
    : [];
  const payoutEntryIds = payouts.map((payout) => payout.journal_entry_id).filter(Boolean);
  const bank = payoutEntryIds.length
    ? (
        await ledger
          .prepare(
            `SELECT DISTINCT i.journal_entry_id payout_entry_id,s.id,s.status,s.statement_end_date end_date
         FROM accounting_reconciliation_items i
         JOIN accounting_reconciliation_sessions s ON s.id=i.reconciliation_session_id
         JOIN accounting_bank_transactions t ON t.id=i.bank_transaction_id
         WHERE i.journal_entry_id IN (SELECT value FROM json_each(?)) AND i.status='confirmed'
           AND s.status<>'voided' AND t.status='imported' ORDER BY s.statement_end_date DESC`
          )
          .bind(JSON.stringify(payoutEntryIds))
          .all()
      ).results
    : [];
  return {
    attemptId: attemptRecord?.id || '',
    morePayments: related.length > recurringLimit || matches.length > recurringLimit,
    gifts: gifts.map(({ row, gift }) => ({
      id: row.id,
      recordType: gift.recordType || 'payment',
      checkoutSessionId: row.checkout_session_id || '',
      paymentIntentId: row.payment_intent_id || '',
      invoiceId: gift.stripeInvoiceId || '',
      chargeId: gift.stripeChargeId || '',
      balanceTransactionId: gift.stripeBalanceTransactionId || '',
      status: row.status,
      paymentStatus: row.payment_status,
      amountCents: gift.amountCents || 0,
      fund: gift.campaign || gift.fund || gift.fundId || '',
      date: gift.completedAt || row.created_at,
      ledgerEvents: events.results.filter(
        (event) =>
          event.source_object_id === row.id ||
          event.donation_id === row.id ||
          (row.payment_intent_id && event.payment_intent_id === row.payment_intent_id)
      ),
      payouts:
        links?.results
          .filter((link) => link.gift_id === row.id)
          .map((link) => ({
            ...link,
            journals: payouts
              .filter((payout) => payout.payout_id === link.payout_id)
              .map((payout) => ({
                ...payout,
                bankMatches: bank.filter((match) => match.payout_entry_id === payout.journal_entry_id),
              })),
          })) ?? null,
    })),
  };
}
export { traceAccountingGift };
