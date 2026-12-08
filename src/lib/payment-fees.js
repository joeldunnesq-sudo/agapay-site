// Generated from src/lib/payment-fees.ts by npm run build:server. Do not edit.
const STRIPE_BILLING_FEE_BASIS_POINTS = 70;
const PAYMENT_FEE_SCHEDULES = Object.freeze({
  card: Object.freeze({
    id: 'stripe_standard_card_us',
    label: 'Card',
    rateBasisPoints: 290,
    fixedFeeCents: 30,
    maxFeeCents: null,
  }),
  ach: Object.freeze({
    id: 'stripe_ach_direct_debit_us',
    label: 'ACH Direct Debit',
    rateBasisPoints: 80,
    fixedFeeCents: 0,
    maxFeeCents: 500,
  }),
});
function positiveInteger(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}
function normalizePaymentMethod(value, recurring = false) {
  if (recurring) return 'card';
  const method = String(value || 'card')
    .toLowerCase()
    .trim();
  return ['ach', 'bank', 'bank_account', 'us_bank_account'].includes(method) ? 'ach' : 'card';
}
function paymentFeeSchedule(paymentMethod = 'card', recurring = false) {
  return PAYMENT_FEE_SCHEDULES[normalizePaymentMethod(paymentMethod, recurring)];
}
function publicPaymentFeeSchedules() {
  return Object.fromEntries(
    Object.entries(PAYMENT_FEE_SCHEDULES).map(([key, schedule]) => [
      key,
      {
        id: schedule.id,
        label: schedule.label,
        rateBasisPoints: schedule.rateBasisPoints,
        fixedFeeCents: schedule.fixedFeeCents,
        maxFeeCents: schedule.maxFeeCents,
      },
    ])
  );
}
function estimatePaymentFeeCents(chargeCents, schedule) {
  const charge = positiveInteger(chargeCents);
  if (!charge) return 0;
  const rateBasisPoints = Math.max(0, positiveInteger(schedule?.rateBasisPoints));
  const fixedFeeCents = Math.max(0, positiveInteger(schedule?.fixedFeeCents));
  const percentageFee = Math.round((charge * rateBasisPoints) / 1e4);
  const uncappedFee = percentageFee + fixedFeeCents;
  const maximum = schedule?.maxFeeCents == null ? null : Math.max(0, positiveInteger(schedule.maxFeeCents));
  return maximum == null ? uncappedFee : Math.min(maximum, uncappedFee);
}
function estimateBillingFeeCents(chargeCents, billingBasisPoints) {
  return Math.round((chargeCents * billingBasisPoints) / 1e4);
}
function grossUpForPaymentFeeCents(netAmountCents, schedule, billingBasisPoints = 0) {
  const target = positiveInteger(netAmountCents);
  if (!target) return 0;
  const billingRate = billingBasisPoints / 1e4;
  const rate = positiveInteger(schedule?.rateBasisPoints) / 1e4 + billingRate;
  const fixed = positiveInteger(schedule?.fixedFeeCents);
  const maximum = schedule?.maxFeeCents == null ? null : positiveInteger(schedule.maxFeeCents);
  const uncappedLowerBound = rate < 1 ? Math.floor((target + fixed - 1) / (1 - rate)) : target + fixed;
  const cappedLowerBound =
    maximum == null ? uncappedLowerBound : Math.floor((target + maximum - 1) / (1 - billingRate));
  let charge = Math.max(target, Math.min(uncappedLowerBound, cappedLowerBound));
  while (
    charge - estimatePaymentFeeCents(charge, schedule) - estimateBillingFeeCents(charge, billingBasisPoints) <
    target
  ) {
    charge += 1;
  }
  return charge;
}
function estimateStripeProcessingFeeCents(chargeCents) {
  return estimatePaymentFeeCents(chargeCents, PAYMENT_FEE_SCHEDULES.card);
}
function estimateStripeAchFeeCents(chargeCents) {
  return estimatePaymentFeeCents(chargeCents, PAYMENT_FEE_SCHEDULES.ach);
}
function grossUpForStripeProcessingFeeCents(netAmountCents) {
  return grossUpForPaymentFeeCents(netAmountCents, PAYMENT_FEE_SCHEDULES.card);
}
function grossUpForAchFeeCents(netAmountCents, additionalFeeCents = 0) {
  return grossUpForPaymentFeeCents(
    positiveInteger(netAmountCents) + Math.max(0, positiveInteger(additionalFeeCents)),
    PAYMENT_FEE_SCHEDULES.ach
  );
}
function checkoutFinancials(amountCents, coverFees, recurring, paymentMethod = 'card', includeStripeBillingFee = true) {
  const giftAmountCents = positiveInteger(amountCents);
  const method = normalizePaymentMethod(paymentMethod, recurring);
  const schedule = paymentFeeSchedule(method);
  const billingBasisPoints = recurring && includeStripeBillingFee ? STRIPE_BILLING_FEE_BASIS_POINTS : 0;
  const chargeCents = coverFees
    ? grossUpForPaymentFeeCents(giftAmountCents, schedule, billingBasisPoints)
    : giftAmountCents;
  const estimatedStripeFeeCents = estimatePaymentFeeCents(chargeCents, schedule);
  const estimatedStripeBillingFeeCents = estimateBillingFeeCents(chargeCents, billingBasisPoints);
  return {
    chargeCents,
    estimatedStripeFeeCents,
    estimatedStripeBillingFeeCents,
    agapayFeeCents: 0,
    totalTransactionFeeCents: estimatedStripeFeeCents + estimatedStripeBillingFeeCents,
    paymentMethod: method,
    feeScheduleId: schedule.id,
  };
}
export {
  PAYMENT_FEE_SCHEDULES,
  STRIPE_BILLING_FEE_BASIS_POINTS,
  checkoutFinancials,
  estimatePaymentFeeCents,
  estimateStripeAchFeeCents,
  estimateStripeProcessingFeeCents,
  grossUpForAchFeeCents,
  grossUpForPaymentFeeCents,
  grossUpForStripeProcessingFeeCents,
  normalizePaymentMethod,
  paymentFeeSchedule,
  publicPaymentFeeSchedules,
};
