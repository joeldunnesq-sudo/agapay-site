import type { AdminAppRegistration, AdminAppPayload, AdminAppOptions } from './app-contracts.js';
import type { AdminParishGivingMetrics, AdminParishMetrics } from '../../lib/admin-giving-impact-contracts.js';
import type { AdminAppBindings } from './app.js';
declare const escapeHtml: AdminAppBindings['escapeHtml'];
declare const shortDate: AdminAppBindings['shortDate'];
declare const givingSummaryCache: AdminAppBindings['givingSummaryCache'];
declare const authHeaders: AdminAppBindings['authHeaders'];
declare const handleAuthFailure: AdminAppBindings['handleAuthFailure'];
declare const readable: AdminAppBindings['readable'];
declare const escapeAttr: AdminAppBindings['escapeAttr'];
declare const jsAttr: AdminAppBindings['jsAttr'];
declare const selectedReference: AdminAppBindings['selectedReference'];
declare const setStatus: AdminAppBindings['setStatus'];

declare const parishGivingMoney: AdminAppBindings['parishGivingMoney'];
declare const parishChartMoney: AdminAppBindings['parishChartMoney'];
declare const parishGivingMonth: AdminAppBindings['parishGivingMonth'];
declare const parishGivingNumber: AdminAppBindings['parishGivingNumber'];
declare const parishGivingChange: AdminAppBindings['parishGivingChange'];
declare let parishMetricsRequest: AdminAppBindings['parishMetricsRequest'];
declare const churchGivingState: AdminAppBindings['churchGivingState'];
declare const paymentAttentionState: AdminAppBindings['paymentAttentionState'];
declare const loadDetail: AdminAppBindings['loadDetail'];
declare const switchTab: AdminAppBindings['switchTab'];

declare const activateOnboardingPhase: AdminAppBindings['activateOnboardingPhase'];
declare const subscriptionTierLabel: AdminAppBindings['subscriptionTierLabel'];
declare const registrationsCache: AdminAppBindings['registrationsCache'];

function givingMonthLabel(month: string) {
  return parishGivingMonth.format(new Date(`${month}-01T00:00:00Z`));
}

function renderChurchGivingComparison(registrations?: AdminAppRegistration[]) {
  if (registrations) {
    churchGivingState.registrations = registrations;
    populateChurchGivingExport();
  }
  const comparison = churchGivingState.metrics;
  const results = document.getElementById('churchGivingResults');
  if (!results || !comparison) return;
  const byId = new Map(comparison.churches.map((church) => [church.parishId, church]));
  const seen = new Set<string>();
  const rows = [];
  for (const reg of churchGivingState.registrations) {
    if (!reg.parishId || !reg.reference || seen.has(reg.parishId)) continue;
    seen.add(reg.parishId);
    const church = byId.get(reg.parishId);
    rows.push({
      reference: reg.reference,
      name: reg.parishName || reg.parishId,
      place: [reg.city, reg.state].filter(Boolean).join(', '),
      cents: church?.cents ?? 0,
      outside: comparison.outsideAvailable ? (church?.outsideCents ?? 0) : null,
      giftCount: church?.giftCount ?? 0,
      giverCount: church?.giverCount ?? 0,
      last: church?.latestMonthCents ?? 0,
      previous: church?.previousMonthCents ?? 0,
    });
  }
  if (!rows.length) {
    results.innerHTML = '<p>No churches with an assigned parish ID match these filters.</p>';
    return;
  }
  const sort = (document.getElementById('churchGivingSort') as HTMLSelectElement | null)?.value;
  rows.sort((a, b) => {
    if (sort === 'change') return b.last - b.previous - (a.last - a.previous) || a.name.localeCompare(b.name);
    if (sort === 'givers') return b.giverCount - a.giverCount || a.name.localeCompare(b.name);
    if (sort === 'outside') return (b.outside ?? 0) - (a.outside ?? 0) || a.name.localeCompare(b.name);
    if (sort === 'name') return a.name.localeCompare(b.name);
    return b.cents - a.cents || a.name.localeCompare(b.name);
  });
  const latest = givingMonthLabel(comparison.latestMonth);
  const previous = givingMonthLabel(comparison.previousMonth);
  const tbody = rows
    .map((row) => {
      const movement = row.last - row.previous;
      const delta = `${movement > 0 ? '+' : ''}${parishGivingMoney.format(movement / 100)}`;
      const change = row.previous > 0 ? parishGivingChange.format(movement / row.previous) : '';
      const combined = row.cents + (row.outside ?? 0);
      const share = row.outside !== null && combined > 0 ? Math.round((row.cents / combined) * 100) + '%' : '—';
      return `<tr>
      <th scope="row"><button type="button" class="queue-name parish-queue-open" onclick="loadDetail('${jsAttr(row.reference)}')">${escapeHtml(row.name)}</button>${row.place ? `<small>${escapeHtml(row.place)}</small>` : ''}</th>
      <td data-label="Platform YTD">${parishGivingMoney.format(row.cents / 100)}</td>
      <td data-label="Reported outside YTD">${row.outside === null ? '—' : parishGivingMoney.format(row.outside / 100)}</td>
      <td data-label="Platform share">${share}</td>
      <td data-label="Gifts YTD">${parishGivingNumber.format(row.giftCount)}</td>
      <td data-label="Unique givers YTD">${parishGivingNumber.format(row.giverCount)}</td>
      <td data-label="${escapeAttr(latest)} giving">${parishGivingMoney.format(row.last / 100)}</td>
      <td data-label="${escapeAttr(latest)} vs. ${escapeAttr(previous)}">${delta}${change ? `<small>${change}</small>` : ''}</td>
    </tr>`;
    })
    .join('');
  results.innerHTML = `<table class="church-giving-table">
    <caption>${rows.length} ${rows.length === 1 ? 'church' : 'churches'} · ${comparison.year} through ${escapeHtml(comparison.asOf.slice(0, 10))} UTC. Giver counts and monthly trends cover platform gifts.</caption>
    <thead><tr><th scope="col">Church</th><th scope="col">Platform YTD</th><th scope="col">Reported outside YTD</th><th scope="col">Platform share</th><th scope="col">Platform gifts</th><th scope="col">Unique givers</th><th scope="col">${latest} platform</th><th scope="col">${latest} vs. ${previous}</th></tr></thead>
    <tbody>${tbody}</tbody>
  </table><p class="parish-operations-note">${comparison.outsideAvailable ? 'Outside giving includes active contributions entered by each church.' : 'Reported outside giving is currently unavailable.'}</p>`;
}

function populateChurchGivingExport() {
  const select = document.getElementById('churchExportParish') as HTMLSelectElement | null;
  const start = document.getElementById('churchExportStart') as HTMLInputElement | null;
  const end = document.getElementById('churchExportEnd') as HTMLInputElement | null;
  if (!select || !start || !end) return;
  const prior = select.value;
  const churches = new Map<string, string>();
  for (const item of registrationsCache) {
    if (item.parishId) churches.set(item.parishId, item.parishName || item.parishId);
  }
  select.replaceChildren(new Option('All churches', ''));
  for (const [id, name] of [...churches].sort((a, b) => a[1].localeCompare(b[1]))) select.add(new Option(name, id));
  if (churches.has(prior)) select.value = prior;
  const today = new Date().toISOString().slice(0, 10);
  if (!start.value) start.value = `${today.slice(0, 4)}-01-01`;
  if (!end.value) end.value = today;
}

async function exportAdminChurchGivingCsv(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const status = document.getElementById('churchExportStatus');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!status || !button) return;
  const fields = new FormData(form);
  const start = String(fields.get('start') || '');
  const end = String(fields.get('end') || '');
  if (!start || !end || end < start) {
    status.textContent = 'Choose a start date on or before the end date.';
    return;
  }
  const params = new URLSearchParams({
    view: 'church-csv',
    start,
    end,
    parishId: String(fields.get('parishId') || ''),
  });
  status.textContent = 'Preparing the CSV…';
  button.disabled = true;
  try {
    const response = await fetch('/api/admin/platform-summary?' + params, { headers: authHeaders() });
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as AdminAppPayload;
      if (handleAuthFailure(response, error)) return;
      throw new Error(error.error || 'Could not download the CSV.');
    }
    const url = URL.createObjectURL(await response.blob());
    const download = document.createElement('a');
    download.href = url;
    download.download = `agapay-church-giving-${start}-${end}.csv`;
    document.body.append(download);
    download.click();
    download.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'CSV download started.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not download the CSV.';
  } finally {
    button.disabled = false;
  }
}

async function loadChurchGivingComparison(force = false) {
  const results = document.getElementById('churchGivingResults');
  const status = document.getElementById('churchGivingStatus');
  const button = document.getElementById('refreshChurchGiving') as HTMLButtonElement | null;
  if (!results || !status || churchGivingState.loading) return;
  if (churchGivingState.metrics && !force) {
    renderChurchGivingComparison();
    return;
  }
  churchGivingState.loading = true;
  results.setAttribute('aria-busy', 'true');
  if (button) button.disabled = true;
  status.textContent = 'Loading church giving…';
  try {
    const response = await fetch('/api/admin/platform-summary?view=churches', { headers: authHeaders() });
    const payload = (await response.json()) as AdminAppPayload;
    if (handleAuthFailure(response, payload)) return;
    if (!response.ok || !payload.churchGivingComparison) throw new Error('Comparison unavailable');
    churchGivingState.metrics = payload.churchGivingComparison;
    renderChurchGivingComparison();
    status.textContent = '';
  } catch {
    status.textContent = churchGivingState.metrics
      ? 'Could not refresh. The previous figures are shown.'
      : 'Church giving is unavailable. Use Refresh comparison to try again.';
  } finally {
    churchGivingState.loading = false;
    results.setAttribute('aria-busy', 'false');
    if (button) button.disabled = false;
  }
}

function openAdminPaymentExceptions(parishId = '') {
  switchTab('overview');
  const filters = document.getElementById('paymentExceptionFilters') as HTMLFormElement | null;
  filters?.reset();
  const parish = filters?.elements.namedItem('parish') as HTMLInputElement | null;
  if (parish) parish.value = parishId;
  openAdminParishSection('paymentExceptionsCard');
  filters?.requestSubmit();
}

async function openParishStripeControls(reference: string) {
  await loadDetail(reference, { noScroll: true });
  if (selectedReference === reference) activateOnboardingPhase('stripe');
}

function renderAdminPaymentAttention() {
  const results = document.getElementById('paymentAttentionResults');
  if (!results) return;
  const metrics = paymentAttentionState.metrics;
  const byId = new Map(metrics?.churches.map((item) => [item.parishId, item]));
  const seen = new Set<string>();
  const rows = [];
  for (const registration of churchGivingState.registrations) {
    const { reference, parishId, stripeAccountId } = registration;
    if (!reference || !parishId || seen.has(parishId)) continue;
    seen.add(parishId);
    const recorded = byId.get(parishId);
    const liveAccount = Boolean(stripeAccountId && !stripeAccountId.startsWith('acct_demo_'));
    const payoutsBlocked = liveAccount && registration.stripePayoutsEnabled === false;
    const pastDue = liveAccount && registration.stripeDisabledReason === 'requirements.past_due';
    const requirementsDue =
      liveAccount && Array.isArray(registration.stripeRequirementsDue) ? registration.stripeRequirementsDue.length : 0;
    if (!payoutsBlocked && !pastDue && !requirementsDue && !recorded) continue;
    rows.push({ registration, payoutsBlocked, pastDue, requirementsDue, recorded });
  }
  rows.sort(
    (a, b) =>
      Number(b.pastDue) - Number(a.pastDue) ||
      Number(b.payoutsBlocked) - Number(a.payoutsBlocked) ||
      (b.recorded?.openDisputes ?? 0) - (a.recorded?.openDisputes ?? 0) ||
      (b.recorded?.failedGifts ?? 0) - (a.recorded?.failedGifts ?? 0)
  );
  if (!rows.length) {
    results.innerHTML = metrics ? '<p>No payment issues match these parish filters.</p>' : '';
    return;
  }
  results.innerHTML = `<ul class="parish-payment-queue">${rows
    .map(({ registration, payoutsBlocked, pastDue, requirementsDue, recorded }) => {
      const issues = [
        payoutsBlocked ? 'Payouts not enabled' : '',
        pastDue ? 'Stripe requirements past due' : requirementsDue ? `${requirementsDue} Stripe requirements due` : '',
        recorded?.openDisputes
          ? `${recorded.openDisputes} open ${recorded.openDisputes === 1 ? 'dispute' : 'disputes'}`
          : '',
        recorded?.failedGifts
          ? `${recorded.failedGifts} unresolved failed ${recorded.failedGifts === 1 ? 'gift' : 'gifts'} in 30 days`
          : '',
      ].filter(Boolean);
      return `<li><div><strong>${escapeHtml(registration.parishName || registration.parishId)}</strong><p>${escapeHtml(issues.join(' · '))}</p></div>
      <div class="parish-operations-tools">
        <button class="secondary btn-sm" type="button" onclick="openParishStripeControls('${jsAttr(registration.reference)}')">Review Stripe account</button>
        ${recorded ? `<button class="secondary btn-sm" type="button" onclick="openAdminPaymentExceptions('${jsAttr(registration.parishId)}')">Delivery exceptions</button>` : ''}
      </div></li>`;
    })
    .join('')}</ul>`;
}

async function loadAdminPaymentAttention() {
  const status = document.getElementById('paymentAttentionStatus');
  const results = document.getElementById('paymentAttentionResults');
  const button = document.getElementById('refreshPaymentAttention') as HTMLButtonElement | null;
  if (!status || !results || paymentAttentionState.loading) return;
  paymentAttentionState.loading = true;
  results.setAttribute('aria-busy', 'true');
  if (button) button.disabled = true;
  status.textContent = 'Loading payment activity…';
  try {
    const response = await fetch('/api/admin/platform-summary?view=payments', { headers: authHeaders() });
    const payload = (await response.json()) as AdminAppPayload;
    if (handleAuthFailure(response, payload)) return;
    if (!response.ok || !payload.paymentAttention) throw new Error('Payment activity unavailable');
    paymentAttentionState.metrics = payload.paymentAttention;
    status.textContent = '';
  } catch {
    status.textContent = paymentAttentionState.metrics
      ? 'Could not refresh activity. The previous results are shown.'
      : 'Giving activity is unavailable. Stripe account flags are still shown when recorded.';
  } finally {
    paymentAttentionState.loading = false;
    results.setAttribute('aria-busy', 'false');
    if (button) button.disabled = false;
    renderAdminPaymentAttention();
  }
}

function parishGivingComparison(giving: AdminParishGivingMetrics) {
  const previous = giving.monthly.at(-3);
  const latest = giving.monthly.at(-2);
  if (!previous || !latest) return '';
  const change =
    previous.cents > 0 ? ` (${parishGivingChange.format((latest.cents - previous.cents) / previous.cents)})` : '';
  return `${givingMonthLabel(latest.month)} ${parishGivingMoney.format(latest.cents / 100)} vs. ${givingMonthLabel(previous.month)} ${parishGivingMoney.format(previous.cents / 100)}${change}`;
}

function renderParishGivingMetrics(giving: AdminParishGivingMetrics | null) {
  if (!giving) return '<p>Online giving metrics are unavailable for this parish.</p>';
  const peak = Math.max(1, ...giving.monthly.map((month) => month.cents));
  const trend = giving.monthly
    .map(({ month, cents, giftCount }, index) => {
      const current = index === giving.monthly.length - 1;
      const label = givingMonthLabel(month);
      const amount = parishGivingMoney.format(cents / 100);
      return `<li${current ? ' class="is-current"' : ''} title="${escapeAttr(`${label} ${amount}, ${giftCount} gifts${current ? ', month to date' : ''}`)}">
          <div class="parish-metric-bar" aria-hidden="true"><span style="--parish-bar:${(cents / peak) * 100}%"></span></div>
          <span class="parish-metric-month">${label}${current ? '<small>MTD</small>' : ''}</span>
          <b><span aria-hidden="true">${parishChartMoney.format(cents / 100)}</span><span class="parish-metric-visually-hidden">${amount}, ${giftCount} gifts${current ? ', month to date' : ''}</span></b>
        </li>`;
    })
    .join('');
  const campaigns = giving.campaigns.length
    ? `<ol class="parish-campaign-totals">${giving.campaigns.map(({ name, cents, giftCount }) => `<li><div><strong>${escapeHtml(name)}</strong><small>${parishGivingNumber.format(giftCount)} ${giftCount === 1 ? 'gift' : 'gifts'}</small></div><b>${parishGivingMoney.format(cents / 100)}</b></li>`).join('')}</ol>`
    : '<p>No year-to-date gifts have a campaign tag.</p>';
  return `<dl class="parish-operations-kpis">
      <div><dt>${giving.year} online giving</dt><dd>${parishGivingMoney.format(giving.cents / 100)}</dd></div>
      <div><dt>Gifts this year</dt><dd>${parishGivingNumber.format(giving.giftCount)}</dd></div>
      <div><dt>Unique givers</dt><dd>${parishGivingNumber.format(giving.giverCount)}</dd></div>
      <div><dt>Repeat givers</dt><dd>${parishGivingNumber.format(giving.repeatGiverCount)}</dd><small>Two or more gifts this year</small></div>
    </dl>
    <div class="parish-operations-columns">
      <section class="parish-insight-card" aria-labelledby="parishTrendTitle">
        <h4 id="parishTrendTitle">Six months of online giving</h4>
        <p>${escapeHtml(parishGivingComparison(giving))}</p>
        <ol class="parish-giving-chart" aria-label="Monthly online giving">${trend}</ol>
        <p>${giving.lastGiftAt ? `Last recorded gift ${escapeHtml(shortDate(giving.lastGiftAt))}` : 'No recorded gifts this year'}</p>
      </section>
      <section class="parish-insight-card" aria-labelledby="parishCampaignTitle">
        <h4 id="parishCampaignTitle">Top campaigns this year</h4>
        ${campaigns}
        <p>Totals use the campaign tags saved on gifts.</p>
        <button class="secondary btn-sm" type="button" onclick="openAdminParishSection('campaignsJson')">Manage campaigns</button>
      </section>
    </div>
    <p class="parish-operations-note">Online gifts recorded by AGAPAY through ${escapeHtml(giving.asOf.slice(0, 10))} UTC. USD after refunds and before processing fees.</p>`;
}

function renderParishStripeMetrics(stripe: AdminParishMetrics['stripe']) {
  let body = '<p>Stripe nonprofit monitoring is unavailable.</p>';
  if (stripe?.status === 'not_connected') body = '<p>A live Stripe account is needed for nonprofit monitoring.</p>';
  if (stripe?.status === 'not_scanned') body = '<p>A completed year-to-date Stripe volume scan is needed.</p>';
  if (stripe?.status === 'complete') {
    body =
      stripe.riskBand === 'indeterminate'
        ? '<p>The last completed scan found no Stripe payment volume to rate.</p>'
        : `<dl class="parish-stripe-kpis">
             <div><dt>Donation share</dt><dd>${stripe.donationPercent.toFixed(2)}%</dd></div>
             <div><dt>Unclassified</dt><dd>${parishGivingMoney.format(stripe.unclassifiedNetCents / 100)}</dd></div>
             <div><dt>Exposure against 20% limit</dt><dd>${stripe.thresholdExposurePercent.toFixed(2)}% · ${escapeHtml(readable(stripe.riskBand))}</dd></div>
           </dl>`;
  }
  return `<section class="parish-stripe-insight" aria-labelledby="parishStripeMetricsTitle">
    <div><h4 id="parishStripeMetricsTitle">Stripe nonprofit monitor</h4>
      ${stripe?.lastScanAt ? `<p>Last completed scan ${escapeHtml(shortDate(stripe.lastScanAt))}</p>` : ''}
    </div>
    ${body}
    <button class="secondary btn-sm" type="button" onclick="switchTab('nonprofitpricing')">Open nonprofit pricing</button>
  </section>`;
}

function renderParishGivingMix(giving: AdminParishMetrics['giving'], outside: AdminParishMetrics['outside']) {
  if (!giving || !outside) {
    return `<section class="parish-insight-card parish-giving-mix" aria-labelledby="parishGivingMixTitle">
      <h4 id="parishGivingMixTitle">Where people give</h4><p>Platform and reported outside totals are needed to calculate a giving split.</p>
      ${outside ? `<p>Reported outside giving ${parishGivingMoney.format(outside.cents / 100)}</p>` : ''}
    </section>`;
  }
  const total = giving.cents + outside.cents;
  const share = total > 0 ? Math.round((giving.cents / total) * 100) : null;
  return `<section class="parish-insight-card parish-giving-mix" aria-labelledby="parishGivingMixTitle">
    <h4 id="parishGivingMixTitle">Where people give this year</h4>
    <dl class="parish-giving-mix-values">
      <div><dt>Through AGAPAY</dt><dd>${parishGivingMoney.format(giving.cents / 100)}</dd></div>
      <div><dt>Reported outside giving</dt><dd>${parishGivingMoney.format(outside.cents / 100)}</dd></div>
    </dl>
    ${
      share === null
        ? '<p>No giving recorded for either channel this year.</p>'
        : `<div class="parish-giving-mix-bar" aria-hidden="true"><span style="width:${share}%"></span></div>
        <p>${share}% through AGAPAY · ${100 - share}% reported outside</p>`
    }
    <p>Outside totals reflect contributions entered by the church. The share uses recorded giving in both channels.</p>
  </section>`;
}

function renderParishMarketingFunnel(funnel: AdminParishMetrics['funnel']) {
  if (!funnel)
    return '<section class="parish-insight-card"><h4>Giving funnel</h4><p>Giving funnel data is unavailable.</p></section>';
  const rate = funnel.observedThirtyDays
    ? Math.round((funnel.madeSecondGiftWithinThirtyDays / funnel.observedThirtyDays) * 100) + '%'
    : '—';
  const campaigns = funnel.firstGiftCampaigns.length
    ? `<ul class="parish-campaign-totals">${funnel.firstGiftCampaigns
        .map(
          ({ name, giverCount }) =>
            `<li><strong>${escapeHtml(name)}</strong><b>${giverCount} ${giverCount === 1 ? 'first gift' : 'first gifts'}</b></li>`
        )
        .join('')}</ul>`
    : '<p>No campaign tags on first gifts this year.</p>';
  return `<section class="parish-insight-card" aria-labelledby="parishFunnelTitle">
    <h4 id="parishFunnelTitle">Giving funnel</h4>
    <dl class="parish-giving-mix-values">
      <div><dt>First-time givers this year</dt><dd>${funnel.firstTimeGivers}</dd></div>
      <div><dt>Gave again within 30 days</dt><dd>${rate}</dd></div>
    </dl>
    <p>${funnel.observedThirtyDays ? `${funnel.madeSecondGiftWithinThirtyDays} of ${funnel.observedThirtyDays} first-time givers with a full 30-day window.` : 'A full 30-day window is needed to measure second gifts.'}</p>
    <p><strong>Campaigns that received first gifts</strong></p>${campaigns}
    <p>Visit-to-gift conversion requires giving-page visits linked to paid gifts.</p>
  </section>`;
}

function renderParishRecurringGiving(recurring: AdminParishMetrics['recurring']) {
  return `<section class="parish-insight-card" aria-labelledby="parishRecurringTitle">
    <h4 id="parishRecurringTitle">Recurring giving</h4>
    ${
      recurring
        ? `<dl class="parish-giving-mix-values recurring-giving-metrics">
      <div><dt>Active from recent payments</dt><dd>${recurring.active}</dd></div>
      <div><dt>Latest renewal needs payment</dt><dd>${recurring.paymentNeeded}</dd></div>
      <div><dt>Payment status unconfirmed</dt><dd>${recurring.unconfirmed}</dd></div>
      <div><dt>Cancellations this year</dt><dd>${recurring.cancelledThisYear}</dd></div>
    </dl><p>Based on recorded subscription events and expected gift frequency.</p>`
        : '<p>Recurring giving data is unavailable.</p>'
    }
    <button class="secondary btn-sm" type="button" onclick="activateOnboardingPhase('stripe')">Review Stripe connection</button>
  </section>`;
}

function openAdminParishSection(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  let disclosure = target.closest('details');
  while (disclosure) {
    disclosure.open = true;
    disclosure = disclosure.parentElement?.closest('details') ?? null;
  }
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function renderRegistrationGivingSummary(metrics: AdminParishMetrics | null) {
  const panel = document.getElementById('registrationGivingSummary');
  if (!panel) return;
  panel.innerHTML = metrics
    ? renderParishGivingMetrics(metrics.giving) +
      renderParishGivingMix(metrics.giving, metrics.outside) +
      `<div class="parish-operations-columns">${renderParishMarketingFunnel(metrics.funnel)}${renderParishRecurringGiving(metrics.recurring)}</div>` +
      renderParishStripeMetrics(metrics.stripe)
    : '<p>Parish metrics are unavailable. Use Refresh metrics to try again.</p>';
  const copy = document.getElementById('copyParishMarketingSummary') as HTMLButtonElement | null;
  if (copy) copy.disabled = !metrics?.giving;
}

async function copyParishMarketingSummary() {
  const panel = document.getElementById('registrationGivingSummary');
  const metrics = givingSummaryCache.get(selectedReference);
  const giving = metrics?.giving;
  if (!metrics || !giving || panel?.dataset.reference !== selectedReference) return;
  const lines = [
    `${panel.dataset.parishName || 'Parish'} online giving`,
    `${giving.year} year to date through ${giving.asOf.slice(0, 10)} (UTC)`,
    `${parishGivingMoney.format(giving.cents / 100)} in online gifts after refunds, before processing fees`,
    `${giving.giftCount} gifts from ${giving.giverCount} unique givers, including ${giving.repeatGiverCount} repeat givers`,
    parishGivingComparison(giving),
    metrics.outside
      ? `${parishGivingMoney.format(metrics.outside.cents / 100)} in outside gifts reported by the church`
      : '',
    metrics.funnel ? `${metrics.funnel.firstTimeGivers} first-time givers this year` : '',
    metrics.funnel?.observedThirtyDays
      ? `${metrics.funnel.madeSecondGiftWithinThirtyDays} of ${metrics.funnel.observedThirtyDays} first-time givers with a full 30-day window gave again within 30 days`
      : '',
    ...giving.campaigns.map(
      (campaign) =>
        `${campaign.name}: ${parishGivingMoney.format(campaign.cents / 100)} from ${campaign.giftCount} tagged gifts`
    ),
  ];
  try {
    await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'));
    setStatus('Marketing summary copied.', 'success');
  } catch {
    setStatus('Could not copy the marketing summary.', 'error');
  }
}

async function loadRegistrationGivingSummary(reference: string, options: AdminAppOptions = {}) {
  const { force = false } = options;
  const currentPanel = () => {
    const panel = document.getElementById('registrationGivingSummary');
    return reference === selectedReference && panel?.dataset.reference === reference ? panel : null;
  };
  if (!currentPanel()) return null;
  const cached = givingSummaryCache.get(reference);
  if (cached) {
    renderRegistrationGivingSummary(cached);
    if (!force) {
      currentPanel()?.setAttribute('aria-busy', 'false');
      return cached;
    }
  }
  const request = ++parishMetricsRequest;
  const status = () => (currentPanel() ? document.getElementById('parishMetricsStatus') : null);
  const refresh = () =>
    currentPanel() ? (document.getElementById('refreshParishMetrics') as HTMLButtonElement | null) : null;
  const refreshButton = refresh();
  if (refreshButton) refreshButton.disabled = true;
  currentPanel()?.setAttribute('aria-busy', 'true');
  const pending = status();
  if (pending) pending.textContent = cached ? 'Refreshing metrics…' : 'Loading parish metrics…';
  try {
    const response = await fetch(
      '/api/admin/registrations/' + encodeURIComponent(reference) + '/giving-summary?view=parish',
      {
        headers: authHeaders(),
      }
    );
    const result = (await response.json()) as AdminAppPayload;
    if (handleAuthFailure(response, result)) return null;
    if (!response.ok || !result.parishMetrics) throw new Error('Unable to load parish metrics');
    if (request !== parishMetricsRequest || !currentPanel()) return null;
    const latest = result.parishMetrics;
    const metrics = {
      giving: latest.giving ?? cached?.giving ?? null,
      stripe: latest.stripe ?? cached?.stripe ?? null,
      outside: latest.outside ?? cached?.outside ?? null,
      funnel: latest.funnel ?? cached?.funnel ?? null,
      recurring: latest.recurring ?? cached?.recurring ?? null,
    };
    givingSummaryCache.set(reference, metrics);
    renderRegistrationGivingSummary(metrics);
    const message = status();
    if (message) {
      message.textContent = (['giving', 'stripe', 'outside', 'funnel', 'recurring'] as const).some(
        (key) => !latest[key] && cached?.[key]
      )
        ? 'Some metrics could not refresh. The previous figures are shown.'
        : '';
    }
    return metrics;
  } catch {
    if (request !== parishMetricsRequest || !currentPanel()) return null;
    renderRegistrationGivingSummary(cached ?? null);
    const message = status();
    if (message) message.textContent = cached ? 'Could not refresh metrics. The previous figures are shown.' : '';
    return cached ?? null;
  } finally {
    if (request === parishMetricsRequest) {
      currentPanel()?.setAttribute('aria-busy', 'false');
      const button = refresh();
      if (button) button.disabled = false;
    }
  }
}

function renderAdminAuditLog(reg: AdminAppRegistration) {
  const entries = Array.isArray(reg.adminAuditLog) ? reg.adminAuditLog.slice().reverse() : [];
  if (!entries.length) {
    return '<div class="audit-log-empty">No admin actions logged for this registration yet.</div>';
  }
  return entries
    .map((entry) => {
      const details =
        entry.details && typeof entry.details === 'object'
          ? Object.entries(entry.details).filter(([, value]) => value !== '' && value !== null && value !== undefined)
          : [];
      const detailText = details.length
        ? details
            .map(([key, value]) => `${readable(key)}: ${Array.isArray(value) ? value.join(', ') : value}`)
            .join(' · ')
        : 'No extra details.';
      return `
          <div class="audit-log-entry">
            <div class="audit-log-head">
              <strong>${escapeHtml(readable(entry.action || 'unknown'))}</strong>
              <span>${escapeHtml(shortDate(entry.at))}</span>
            </div>
            <div class="audit-log-meta">By ${escapeHtml(entry.actor || 'Admin')}</div>
            <div class="audit-log-detail">${escapeHtml(detailText)}</div>
          </div>
        `;
    })
    .join('');
}

function renderAdminParishPerformancePanel(reg: AdminAppRegistration) {
  const reference = jsAttr(reg.reference);
  return `<section class="admin-parish-operations" aria-labelledby="adminParishOperationsTitle">
          <header class="parish-operations-heading">
            <div><h3 id="adminParishOperationsTitle">Parish performance</h3>
              <p>Giving trends, campaign results, and Stripe monitoring.</p>
            </div>
            <div class="parish-operations-buttons">
              <button id="copyParishMarketingSummary" class="secondary btn-sm" type="button" onclick="copyParishMarketingSummary()" disabled>Copy marketing summary</button>
              <button id="refreshParishMetrics" class="secondary btn-sm" type="button" onclick="loadRegistrationGivingSummary('${reference}', { force: true })">Refresh metrics</button>
            </div>
          </header>
          <dl class="parish-operations-status" aria-label="Parish status">
            <div><dt>Registration</dt><dd>${escapeHtml(readable(reg.status || 'pending'))}</dd></div>
            <div><dt>Public giving</dt><dd>${escapeHtml(readable(reg.givingStatus || 'not active'))}</dd></div>
            <div><dt>Stripe</dt><dd>${escapeHtml(readable(reg.stripeAccountStatus || 'not connected'))}</dd></div>
            <div><dt>Subscription</dt><dd>${escapeHtml(subscriptionTierLabel(reg))} · ${escapeHtml(readable(reg.subscriptionStatus || 'not started'))}</dd></div>
          </dl>
          <nav class="parish-operations-tools" aria-label="Manage this parish">
            <button class="secondary btn-sm" type="button" onclick="activateOnboardingPhase('access')">Dashboard access</button>
            <button class="secondary btn-sm" type="button" onclick="activateOnboardingPhase('stripe')">Stripe connection</button>
            <button class="secondary btn-sm" type="button" onclick="activateOnboardingPhase('subscription')">Plan, funds &amp; campaigns</button>
            <button class="secondary btn-sm" type="button" onclick="openAdminParishSection('adminParishFeatures')">Parish features</button>
            <button class="secondary btn-sm" type="button" onclick="openAdminParishSection('adminParishAudit')">Audit log</button>
            <button class="secondary btn-sm" type="button" onclick="openAdminParishSection('reviewerNotes')">Internal notes</button>
          </nav>
          <p class="parish-operations-note" id="parishMetricsStatus" role="status"></p>
          <div id="registrationGivingSummary" data-reference="${escapeAttr(reg.reference)}" data-parish-name="${escapeAttr(reg.parishName)}" aria-busy="true"></div>
        </section>`;
}

export type AdminAppParishPerformance = {
  exportAdminChurchGivingCsv: typeof exportAdminChurchGivingCsv;
  openAdminPaymentExceptions: typeof openAdminPaymentExceptions;
  openParishStripeControls: typeof openParishStripeControls;
  renderAdminPaymentAttention: typeof renderAdminPaymentAttention;
  loadAdminPaymentAttention: typeof loadAdminPaymentAttention;
  renderChurchGivingComparison: typeof renderChurchGivingComparison;
  loadChurchGivingComparison: typeof loadChurchGivingComparison;
  copyParishMarketingSummary: typeof copyParishMarketingSummary;
  renderRegistrationGivingSummary: typeof renderRegistrationGivingSummary;
  loadRegistrationGivingSummary: typeof loadRegistrationGivingSummary;
  renderAdminAuditLog: typeof renderAdminAuditLog;
  renderAdminParishPerformancePanel: typeof renderAdminParishPerformancePanel;
  openAdminParishSection: typeof openAdminParishSection;
};
