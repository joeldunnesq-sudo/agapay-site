// Generated from src/payments/recurring-gift-edit.ts by npm run build:server. Do not edit.
import { findCheckoutParish, isCandleGivingFund, isGeneralGivingFund } from '../handlers/parish.js';
import { json, normalizeEmail, sha256Hex } from '../lib/core.js';
import { stripeFormConnectedRequest, stripeGetConnectedRequest, stripeObjectId } from '../lib/stripe-connect.js';
import { centsFromAmount, checkoutFinancials } from '../lib/stripe-fees.js';
import { normalizeGivingFrequency, stripeRecurringSchedule } from './giving-checkout.js';
async function editRecurringGift(env, donorEmail, offerings, body) {
  const subscriptionId = String(body.subscriptionId || '');
  const offering = /^sub_[a-zA-Z0-9]+$/.test(subscriptionId)
    ? offerings.find((gift) => gift.stripeSubscriptionId === subscriptionId && gift.stripeCustomerId && gift.parishId)
    : null;
  const parish = offering?.parishId && (await findCheckoutParish(env, offering.parishId));
  if (!offering || !parish || !parish.stripeAccountId || parish.status !== 'verified')
    return json({ error: 'Recurring gift unavailable.' }, { status: 404 });
  const account = parish.stripeAccountId;
  const remote = await stripeGetConnectedRequest(env, `/v1/subscriptions/${subscriptionId}`, account);
  if (!remote.ok) return json({ error: 'Could not load this recurring gift from Stripe.' }, { status: 502 });
  const subscription = remote.body;
  const current = subscription.metadata || {};
  if (
    stripeObjectId(subscription.customer) !== offering.stripeCustomerId ||
    normalizeEmail(current.donor_email) !== normalizeEmail(donorEmail) ||
    current.parish_id !== parish.id
  )
    return json({ error: 'Recurring gift unavailable.' }, { status: 404 });
  const items = subscription.items?.data || [];
  const action = body.recurringGiftAction;
  async function flagChange(id, kind, summary, effectiveAt = '') {
    const createdAt = /* @__PURE__ */ new Date().toISOString();
    await env.AGAPAY_DB?.prepare(
      `INSERT INTO recurring_gift_changes
       (parish_id, id, donor_name, action, summary, effective_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(parish_id, id) DO NOTHING`
    )
      .bind(
        current.parish_id,
        await sha256Hex(id),
        current.donor_name || donorEmail,
        kind,
        summary,
        effectiveAt,
        createdAt
      )
      .run();
  }
  if (action === 'payment' || action === 'complete-payment') {
    if (!['active', 'past_due', 'trialing'].includes(subscription.status || ''))
      return json({ error: 'This gift is no longer accepting recurring payments.' }, { status: 409 });
    if (action === 'payment') {
      const history = `${env.AGAPAY_APP_URL || 'https://agapay.app'}/myagapay/giving/history`;
      const form2 = new URLSearchParams({
        mode: 'setup',
        customer: offering.stripeCustomerId,
        'payment_method_types[0]': current.payment_method === 'ach' ? 'us_bank_account' : 'card',
        'metadata[agapay_recurring_gift]': subscriptionId,
        success_url: `${history}?gift_payment_session={CHECKOUT_SESSION_ID}&gift_subscription=${subscriptionId}`,
        cancel_url: `${history}#recurring-gifts`,
      });
      const setup2 = await stripeFormConnectedRequest(env, '/v1/checkout/sessions', form2, account);
      return setup2.ok && typeof setup2.body.url === 'string'
        ? json({ portalUrl: setup2.body.url })
        : json({ error: 'Could not open secure payment setup.' }, { status: 502 });
    }
    const sessionId = String(body.sessionId || '');
    if (!/^cs_(?:test_|live_)?[a-zA-Z0-9]+$/.test(sessionId))
      return json({ error: 'Invalid payment setup reference.' }, { status: 422 });
    const setup = await stripeGetConnectedRequest(
      env,
      `/v1/checkout/sessions/${sessionId}?expand[]=setup_intent`,
      account
    );
    const session = setup.body;
    const paymentMethod = session.setup_intent?.payment_method;
    if (
      !setup.ok ||
      session.mode !== 'setup' ||
      session.status !== 'complete' ||
      session.customer !== offering.stripeCustomerId ||
      session.metadata?.agapay_recurring_gift !== subscriptionId ||
      session.setup_intent?.status !== 'succeeded' ||
      !paymentMethod ||
      !session.created
    )
      return json({ error: 'Stripe has not confirmed a payment method for this gift.' }, { status: 409 });
    if (Number(current.agapay_payment_setup_created || 0) > session.created)
      return json({ error: 'A newer payment method is already saved for this gift.' }, { status: 409 });
    if (subscription.schedule) {
      const schedule = await stripeGetConnectedRequest(
        env,
        `/v1/subscription_schedules/${subscription.schedule}`,
        account
      );
      if (!schedule.ok || schedule.body.metadata?.agapay_gift_edit !== subscriptionId)
        return json(
          { error: 'This gift has a custom schedule. Contact your parish to update its payment method.' },
          { status: 409 }
        );
      const defaults = await stripeFormConnectedRequest(
        env,
        `/v1/subscription_schedules/${subscription.schedule}`,
        new URLSearchParams({ 'default_settings[default_payment_method]': paymentMethod }),
        account,
        'POST',
        `gift-payment-schedule-${sessionId}`
      );
      if (!defaults.ok)
        return json({ error: 'Unable to save the payment method for the gift schedule.' }, { status: 502 });
    }
    const result = await stripeFormConnectedRequest(
      env,
      `/v1/subscriptions/${subscriptionId}`,
      new URLSearchParams({
        default_payment_method: paymentMethod,
        'metadata[agapay_payment_setup_created]': String(session.created),
      }),
      account,
      'POST',
      `gift-payment-${sessionId}`
    );
    if (!result.ok) return json({ error: 'Unable to save the payment method for this gift.' }, { status: 502 });
    await flagChange(`payment-${sessionId}`, 'payment', 'Payment method updated');
    return json({ ok: true });
  }
  if (action === 'cancel' && !subscription.schedule) {
    const end2 = items[0]?.current_period_end || subscription.current_period_end;
    if (body.confirmCancel !== true || !end2 || !['active', 'trialing', 'past_due'].includes(subscription.status || ''))
      return json({ error: 'Cancellation could not be confirmed for this gift.' }, { status: 409 });
    const canceled = await stripeFormConnectedRequest(
      env,
      `/v1/subscriptions/${subscriptionId}`,
      new URLSearchParams({ cancel_at_period_end: 'true' }),
      account,
      'POST',
      `gift-cancel-${subscriptionId}-${end2}`
    );
    if (!canceled.ok) return json({ error: 'Stripe could not cancel this recurring gift.' }, { status: 502 });
    const canceledAt = new Date(end2 * 1e3).toISOString();
    await flagChange(`cancel-${subscriptionId}-${end2}`, 'cancel', 'Cancellation scheduled', canceledAt);
    return json({ canceledAt });
  }
  const item = items[0];
  const price = item?.price;
  const end = item?.current_period_end || subscription.current_period_end || 0;
  if (
    subscription.status !== 'active' ||
    subscription.collection_method !== 'charge_automatically' ||
    subscription.cancel_at_period_end ||
    subscription.cancel_at ||
    subscription.pause_collection ||
    !['general', 'stewardship', 'fund'].includes(current.gift_type) ||
    items.length !== 1 ||
    subscription.items?.has_more ||
    item.quantity !== 1 ||
    !price?.id ||
    price.currency !== 'usd' ||
    !price.product ||
    end <= Date.now() / 1e3
  )
    return json({ error: 'This recurring gift cannot be edited here. Open Stripe to manage it.' }, { status: 409 });
  let existing;
  if (subscription.schedule) {
    if (!/^sub_sched_[a-zA-Z0-9]+$/.test(subscription.schedule))
      return json({ error: 'Unable to verify the recurring gift schedule.' }, { status: 409 });
    const result = await stripeGetConnectedRequest(env, `/v1/subscription_schedules/${subscription.schedule}`, account);
    if (!result.ok) return json({ error: 'Could not load the scheduled gift changes.' }, { status: 502 });
    existing = result.body;
  }
  const managed = existing?.metadata?.agapay_gift_edit === subscriptionId;
  if (action === 'cancel') {
    const phase2 = existing?.current_phase;
    if (!managed || !existing?.id || !phase2 || phase2.end_date !== end || body.confirmCancel !== true)
      return json({ error: 'This scheduled gift requires parish assistance to cancel.' }, { status: 409 });
    const form2 = new URLSearchParams({
      end_behavior: 'cancel',
      proration_behavior: 'none',
      'phases[0][start_date]': String(phase2.start_date),
      'phases[0][end_date]': String(end),
      'phases[0][items][0][price]': price.id,
      'phases[0][items][0][quantity]': '1',
      'phases[0][proration_behavior]': 'none',
    });
    const canceled = await stripeFormConnectedRequest(
      env,
      `/v1/subscription_schedules/${existing.id}`,
      form2,
      account,
      'POST',
      `gift-cancel-${existing.id}-${end}`
    );
    if (!canceled.ok)
      return json({ error: 'Could not schedule cancellation. Refresh before trying again.' }, { status: 502 });
    const canceledAt = new Date(end * 1e3).toISOString();
    await flagChange(`cancel-${subscriptionId}-${end}`, 'cancel', 'Cancellation scheduled', canceledAt);
    return json({ canceledAt });
  }
  const pending = managed ? existing?.phases?.find((phase2) => phase2.start_date === end)?.metadata : void 0;
  const settings = pending || current;
  const activeCoversBoth =
    current.cover_fees === 'true' && typeof current.estimated_stripe_billing_fee_cents === 'string';
  const pendingCoversBoth =
    pending?.cover_fees === 'true' && typeof pending.estimated_stripe_billing_fee_cents === 'string';
  const funds = [
    { id: 'general', name: 'General Operating Fund' },
    ...(parish.designatedFundsEnabled
      ? (parish.funds || [])
          .filter((fund2) => !isGeneralGivingFund(fund2) && !isCandleGivingFund(fund2) && (fund2.id || fund2.code))
          .map((fund2) => ({ id: fund2.id || fund2.code || '', name: fund2.name || fund2.code || '' }))
      : []),
  ];
  const state = {
    amount: Number(settings.amount_cents) / 100,
    frequency: settings.frequency,
    fundId: settings.fund_id || 'general',
    funds,
    effectiveAt: new Date(end * 1e3).toISOString(),
    pending: Boolean(pending),
    coverStripeFees: activeCoversBoth || pendingCoversBoth,
    canOptInToStripeFees: !activeCoversBoth,
  };
  if (body.recurringGiftAction === 'read') return json(state);
  const amount = centsFromAmount(body.amount);
  const frequency = normalizeGivingFrequency(body.frequency);
  const cadence = stripeRecurringSchedule(frequency);
  const fund = funds.find(({ id }) => id === body.fundId);
  if (!amount || !cadence || !fund)
    return json({ error: 'Choose a valid amount, recurring frequency, and parish fund.' }, { status: 422 });
  const coverStripeFees = activeCoversBoth || (body.coverStripeFees ?? pendingCoversBoth) === true;
  const coverFees = coverStripeFees || current.cover_fees === 'true';
  const includesBillingFee = coverStripeFees || typeof current.estimated_stripe_billing_fee_cents === 'string';
  const finances = checkoutFinancials(amount, coverFees, true, current.payment_method, includesBillingFee);
  if (action === 'preview') {
    return json({ ...state, chargeCents: finances.chargeCents });
  }
  if (
    coverStripeFees &&
    !activeCoversBoth &&
    (body.confirmedChargeCents !== finances.chargeCents || body.confirmedEffectiveAt !== state.effectiveAt)
  ) {
    return json(
      { error: 'The charge or renewal date needs to be confirmed. Review the gift and try again.' },
      { status: 409 }
    );
  }
  const revision = await sha256Hex(
    JSON.stringify([subscriptionId, end, amount, frequency, fund.id, ...(coverStripeFees ? ['cover_stripe_fees'] : [])])
  );
  const changeId =
    pending?.agapay_gift_revision === revision && pending.agapay_gift_change_id
      ? pending.agapay_gift_change_id
      : crypto.randomUUID();
  const feeSummary =
    coverStripeFees && !activeCoversBoth
      ? ` · Both Stripe fees covered (${(finances.chargeCents / 100).toFixed(2)} total)`
      : '';
  const changeSummary = `${(amount / 100).toFixed(2)} · ${frequency} · ${fund.name}${feeSummary}`;
  if (pending?.agapay_gift_change_id === changeId) {
    await flagChange(changeId, 'edit', changeSummary, state.effectiveAt);
    return json({ ...state, pending: true });
  }
  const priceForm = new URLSearchParams({
    currency: 'usd',
    product: price.product,
    unit_amount: String(finances.chargeCents),
    'recurring[interval]': cadence.interval,
    'recurring[interval_count]': String(cadence.count),
  });
  if (!managed) {
    const created = await stripeFormConnectedRequest(
      env,
      '/v1/subscription_schedules',
      new URLSearchParams({ from_subscription: subscriptionId }),
      account,
      'POST',
      `gift-schedule-${subscriptionId}-${end}`
    );
    if (!created.ok)
      return json(
        { error: 'This gift already has a schedule or could not be scheduled. Refresh and try again.' },
        { status: 409 }
      );
    existing = created.body;
  }
  const phase = existing?.current_phase;
  if (!existing?.id || !phase || phase.start_date >= end || phase.end_date !== end)
    return json({ error: 'The renewal date changed. Reload the gift before editing it.' }, { status: 409 });
  const nextPrice = await stripeFormConnectedRequest(
    env,
    '/v1/prices',
    priceForm,
    account,
    'POST',
    `gift-price-${revision}`
  );
  if (!nextPrice.ok || typeof nextPrice.body.id !== 'string')
    return json({ error: 'Could not prepare the new recurring gift amount.' }, { status: 502 });
  const form = new URLSearchParams({
    end_behavior: 'release',
    proration_behavior: 'none',
    'metadata[agapay_gift_edit]': subscriptionId,
    'phases[0][start_date]': String(phase.start_date),
    'phases[0][end_date]': String(end),
    'phases[0][items][0][price]': price.id,
    'phases[0][items][0][quantity]': '1',
    'phases[0][proration_behavior]': 'none',
    'phases[1][start_date]': String(end),
    'phases[1][duration][interval]': cadence.interval,
    'phases[1][duration][interval_count]': String(cadence.count),
    'phases[1][items][0][price]': nextPrice.body.id,
    'phases[1][items][0][quantity]': '1',
    'phases[1][billing_cycle_anchor]':
      frequency === normalizeGivingFrequency(current.frequency) ? 'automatic' : 'phase_start',
    'phases[1][proration_behavior]': 'none',
  });
  const metadata = {
    agapay_gift_revision: revision,
    agapay_gift_change_id: changeId,
    amount_cents: String(amount),
    charge_cents: String(finances.chargeCents),
    agapay_fee_cents: String(finances.agapayFeeCents),
    cover_fees: String(coverFees),
    estimated_stripe_fee_cents: String(finances.estimatedStripeFeeCents),
    ...(includesBillingFee
      ? { estimated_stripe_billing_fee_cents: String(finances.estimatedStripeBillingFeeCents) }
      : {}),
    total_fee_cents: String(finances.totalTransactionFeeCents),
    frequency,
    fund: fund.name,
    fund_id: fund.id,
    gift_type: fund.id === 'general' ? 'stewardship' : 'fund',
    campaign: '',
    campaign_id: '',
    campaign_description: '',
  };
  for (const [key, value] of Object.entries(metadata)) form.set(`phases[1][metadata][${key}]`, value);
  const updated = await stripeFormConnectedRequest(
    env,
    `/v1/subscription_schedules/${existing.id}`,
    form,
    account,
    'POST',
    `gift-edit-${changeId}`
  );
  if (!updated.ok)
    return json({ error: 'Could not schedule the gift change. Refresh before trying again.' }, { status: 502 });
  await flagChange(changeId, 'edit', changeSummary, state.effectiveAt);
  return json({ ...state, amount: amount / 100, frequency, fundId: fund.id, coverStripeFees, pending: true });
}
export { editRecurringGift };
