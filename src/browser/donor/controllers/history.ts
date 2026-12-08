function offeringRows(offerings: DonorOffering[]) {
  if (!offerings.length) return '<div class="notice">No offerings have been recorded for this donor account yet.</div>';
  const groups = new Map<string, DonorOffering[]>();
  offerings.forEach((item) => {
    const date = new Date(item.createdAt || item.updatedAt || 0);
    const key = Number.isNaN(date.getTime())
      ? 'Earlier'
      : date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  });
  return [...groups.entries()]
    .map(
      ([month, items]) => `
    <section class="giving-receipt-month">
      <header><span>${escapeHtml(month)}</span><strong>${money(items.filter(donorOfferingIsComplete).reduce((sum, item) => sum + Number(item.contributionCents ?? item.amountCents ?? 0), 0))}</strong></header>
      <div class="giving-receipt-list">${items
        .map((item) => {
          const status = item.paymentStatus || item.status || 'recorded';
          const detail = item.coverFees
            ? `You covered ${money(item.feeCoverageCents ?? Math.max(0, Number(item.chargeCents || 0) - Number(item.amountCents || 0)))} in processing fees`
            : `Parish received ${money(item.parishNetCents ?? item.amountCents)}`;
          return `
          <article class="giving-receipt-row">
            <span class="giving-receipt-date">${shortDate(item.createdAt || item.updatedAt)}</span>
            <span class="giving-receipt-copy">
              <strong>${escapeHtml(item.fund || item.campaign || item.title || item.giftType || 'Parish offering')}</strong>
              <small>${escapeHtml(item.parishName || item.parishId || 'Parish')} · ${escapeHtml(detail)}</small>
            </span>
            <span class="status-pill ${status === 'pending' || status === 'unpaid' ? 'pending' : ''}">${escapeHtml(status)}</span>
            <span class="giving-receipt-amount"><strong>${money(item.contributionCents ?? item.amountCents)}</strong><small>${item.frequency && item.frequency !== 'once' ? escapeHtml(item.frequency) : 'one-time'}</small></span>
          </article>`;
        })
        .join('')}</div>
    </section>`
    )
    .join('');
}

function activityDate(item: DonorDatedItem = {}) {
  return item.createdAt || item.updatedAt || item.completedAt || item.submittedAt || '';
}

function productActivityLabel(product: string) {
  return (
    (
      {
        give: 'Give',
        bookstore: 'Bookstore',
        services: 'Services',
        learn: 'Learn',
      } as Record<string, string>
    )[product] || 'AGAPAY'
  );
}

function productFromOffering(item: DonorOffering = {}) {
  return item.giftType === 'commemoration' || item.giftType === 'sacrament' ? 'services' : 'give';
}

function buildHistoryActivities({
  offerings = [],
  bookstore = {},
  dashboard = null,
}: { offerings?: DonorOffering[]; bookstore?: DonorPagePayload; dashboard?: DonorPagePayload | null } = {}) {
  const activities: DonorHistoryActivity[] = [];
  offerings.forEach((item) => {
    const product = productFromOffering(item);
    activities.push({
      product,
      title: item.fund || item.campaign || item.title || item.giftType || 'Parish offering',
      subtitle: item.parishName || item.parishId || 'Parish',
      meta: `${money(item.contributionCents ?? item.amountCents)} · ${item.frequency && item.frequency !== 'once' ? item.frequency : 'one-time'}${item.coverFees ? ' · fees covered' : ''}`,
      status: item.paymentStatus || item.status || 'recorded',
      amountCents: item.contributionCents ?? item.amountCents,
      date: activityDate(item),
    });
  });

  const orders = Array.isArray(bookstore?.orders) ? bookstore.orders : [];
  orders.forEach((order) => {
    const category =
      order.itemCategoryLabel ||
      BOOKSTORE_CATEGORY_LABELS[order.itemCategory as keyof typeof BOOKSTORE_CATEGORY_LABELS] ||
      'Bookstore item';
    activities.push({
      product: 'bookstore',
      title: order.itemDescription || order.title || 'Bookstore order',
      subtitle: category,
      meta: `${formatCentsAsDollars(order.totalChargedCents || order.subtotalCents || 0)}${order.quantity ? ` · quantity ${order.quantity}` : ''}`,
      status:
        BOOKSTORE_STATUS_LABELS[order.status as keyof typeof BOOKSTORE_STATUS_LABELS] || order.status || 'ordered',
      amountCents: Number(order.totalChargedCents || order.subtotalCents || 0),
      date: activityDate(order),
    });
  });

  const commemorations = Array.isArray(dashboard?.recentCommemorations) ? dashboard.recentCommemorations : [];
  commemorations.forEach((entry) => {
    activities.push({
      product: 'services',
      title: entry.names || entry.title || 'Commemoration submitted',
      subtitle: entry.parishName || entry.parishId || 'Commemorations',
      meta: entry.kind || entry.type || 'Prayer list',
      status: entry.status || 'recorded',
      amountCents: 0,
      date: activityDate(entry),
    });
  });

  return activities
    .filter((item) => item.date || item.title)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function historyActivityRows(activities: DonorHistoryActivity[] = []) {
  if (!activities.length) {
    return '<div class="notice">No AGAPAY activity has been recorded for this account yet.</div>';
  }
  return activities
    .map(
      (item) => `
    <article class="history-activity-row history-product-${escapeHtml(item.product)}">
      <span class="history-activity-icon" aria-hidden="true">${productActivityLabel(item.product).slice(0, 1)}</span>
      <div class="history-activity-main">
        <div class="history-activity-head">
          <span class="history-product-pill">${productActivityLabel(item.product)}</span>
          <span>${shortDate(item.date)}</span>
        </div>
        <strong>${escapeHtml(item.title)}</strong>
        <span>${escapeHtml(item.subtitle || '')}</span>
        <small>${escapeHtml(item.meta || '')}</small>
      </div>
      <div class="history-activity-side">
        ${item.amountCents ? `<strong>${money(item.amountCents)}</strong>` : ''}
        <span class="status-pill">${escapeHtml(item.status || 'recorded')}</span>
      </div>
    </article>
  `
    )
    .join('');
}

function donorOfferingIsComplete(item: DonorOffering = {}) {
  const status = String(item.paymentStatus || item.status || 'recorded').toLowerCase();
  return !['unpaid', 'pending', 'failed', 'canceled', 'cancelled', 'expired'].includes(status);
}

function renderDonorGivingStory(offerings: DonorOffering[] = []) {
  const now = new Date();
  const complete = offerings.filter(donorOfferingIsComplete);
  const thisYear = complete.filter((item) => {
    const date = new Date(item.createdAt || item.updatedAt || 0);
    return !Number.isNaN(date.getTime()) && date.getFullYear() === now.getFullYear();
  });
  const feeCovered = thisYear.filter((item) => item.coverFees).length;
  const activeMonths = new Set(
    thisYear.map((item) => String(item.createdAt || item.updatedAt || '').slice(0, 7)).filter(Boolean)
  );
  const total = thisYear.reduce((sum, item) => sum + Number(item.contributionCents ?? item.amountCents ?? 0), 0);
  const monthlyAverage = activeMonths.size ? Math.round(total / activeMonths.size) : 0;
  setText('historyGiftCount', String(thisYear.length));
  setText('historyMonthlyAverage', money(monthlyAverage));
  setText('historyFeesCovered', String(feeCovered));

  const months = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push({
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: date.toLocaleDateString('en-US', { month: 'short' }),
      cents: 0,
    });
  }
  const monthMap = new Map(months.map((month) => [month.key, month]));
  complete.forEach((item) => {
    const key = String(item.createdAt || item.updatedAt || '').slice(0, 7);
    if (monthMap.has(key)) monthMap.get(key)!.cents += Number(item.contributionCents ?? item.amountCents ?? 0);
  });
  const maxMonth = Math.max(1, ...months.map((month) => month.cents));
  const trend = document.getElementById('myHistoryTrend') as HTMLElement;
  if (trend) {
    const showTotals = trend.classList.contains('manage-giving-chart');
    const formatMonthlyAmount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
    });
    trend.innerHTML = `<div class="history-story-bars">${months
      .map(
        (month) => `
      <div title="${escapeHtml(month.label)} · ${formatMonthlyAmount.format(month.cents / 100)}">
        <span><i style="height:${showTotals ? Math.max(0, (month.cents / maxMonth) * 78) : Math.max(month.cents ? 10 : 2, Math.round((month.cents / maxMonth) * 100))}%"></i></span>
        <small>${escapeHtml(month.label)}</small>
        ${showTotals ? `<strong class="manage-giving-month-total">${formatMonthlyAmount.format(month.cents / 100)}</strong>` : ''}
      </div>`
      )
      .join('')}</div>`;
  }

  const fundTotals = new Map<string, number>();
  thisYear.forEach((item) => {
    const fund = item.fund || item.campaign || item.title || 'Parish offering';
    fundTotals.set(fund, (fundTotals.get(fund) || 0) + Number(item.contributionCents ?? item.amountCents ?? 0));
  });
  const funds = [...fundTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxFund = Math.max(1, ...funds.map(([, cents]) => cents));
  const fundPane = document.getElementById('myHistoryFunds') as HTMLElement;
  if (fundPane) {
    fundPane.innerHTML = funds.length
      ? funds
          .map(
            ([fund, cents], index) => `
      <div class="history-story-fund-row">
        <span>${index + 1}</span>
        <div><strong>${escapeHtml(fund)}</strong><i><b style="width:${Math.max(4, Math.round((cents / maxFund) * 100))}%"></b></i></div>
        <em>${money(cents)}</em>
      </div>`
          )
          .join('')
      : '<p class="form-help">Your giving destinations will appear after your first completed gift.</p>';
  }

  const rhythm = document.getElementById('myHistoryRhythm') as HTMLElement;
  if (rhythm) {
    const recurring = thisYear.filter((item) => item.frequency && item.frequency !== 'once').length;
    const topFund = funds[0]?.[0] || 'No fund yet';
    const latest = thisYear[0];
    rhythm.innerHTML = `
      <div class="history-rhythm-grid">
        <div><span>Most-supported fund</span><strong>${escapeHtml(topFund)}</strong></div>
        <div><span>Recurring gifts</span><strong>${recurring}</strong></div>
        <div><span>Active giving months</span><strong>${activeMonths.size}</strong></div>
        <div><span>Latest completed gift</span><strong>${latest ? shortDate(latest.createdAt || latest.updatedAt) : 'None yet'}</strong></div>
      </div>`;
  }
}

function renderProductFilterState() {
  const filter = window.donorHistoryFilter || 'all';
  document.querySelectorAll<HTMLInputElement>('[data-history-filter]').forEach((button) => {
    button.classList.toggle('active', button.dataset.historyFilter === filter);
  });
}

function renderAgapayHistoryTimeline() {
  const list = document.getElementById('agapayHistoryTimeline') as HTMLElement;
  if (!list) return;
  const filter = window.donorHistoryFilter || 'all';
  const period = window.donorHistoryPeriod || 'all';
  const activities = window.donorHistoryActivities || [];
  const filtered = activities.filter((item) => {
    const matchesProduct = filter === 'all' || item.product === filter;
    const itemYear = new Date(item.date || 0).getFullYear();
    const matchesPeriod = period === 'all' || String(itemYear) === String(period);
    return matchesProduct && matchesPeriod;
  });
  list.innerHTML = historyActivityRows(filtered);
  setText('historyTimelineCount', `${filtered.length} activit${filtered.length === 1 ? 'y' : 'ies'}`);
  renderProductFilterState();
}

function renderHistorySummary(activities: DonorHistoryActivity[] = [], summary: Record<string, number> = {}) {
  const productCount = new Set(activities.map((item) => item.product)).size;
  setText('historyProductsCount', String(productCount));
  setText('historyLatestActivity', activities[0] ? productActivityLabel(activities[0].product) : 'None');
  setText('offeringsReceiptCount', `${summary.offeringCount || (window.donorOfferings || []).length || 0} receipts`);
  const period = document.getElementById('historyPeriodFilter') as HTMLSelectElement;
  if (period) {
    const selected = window.donorHistoryPeriod || 'all';
    const years = [
      ...new Set(
        activities
          .map((item) => new Date(item.date || 0).getFullYear())
          .filter((year) => Number.isFinite(year) && year > 2000)
      ),
    ].sort((a, b) => b - a);
    period.innerHTML =
      '<option value="all">All activity</option>' +
      years
        .map(
          (year) => `<option value="${year}" ${String(year) === String(selected) ? 'selected' : ''}>${year}</option>`
        )
        .join('');
  }
}

function historyBookstoreCache(parishId = donorProfile()?.defaultParishId || '') {
  return parishId ? readDonorCache(`bookstore:${parishId}`) || {} : {};
}

function renderOfferingsPayload(
  payload: DonorPagePayload = {},
  fallbackDashboard: DonorPagePayload | null = null,
  statusText: string = 'Live data',
  productPayloads: { bookstore?: DonorPagePayload } = {}
) {
  let offerings = Array.isArray(payload.offerings) ? payload.offerings : [];
  let summary = payload.summary || fallbackDashboard?.summary || {};
  if (!offerings.length && Array.isArray(fallbackDashboard?.recentOfferings)) {
    offerings = fallbackDashboard.recentOfferings;
  }
  offerings = offerings
    .map((item) => ({
      ...item,
      amountCents: Number(item.amountCents || 0),
      parishNetCents: Number(item.parishNetCents ?? item.amountCents ?? 0),
      giftAmountCents: Number(item.giftAmountCents ?? item.amountCents ?? 0),
      chargeCents: Number(item.chargeCents ?? item.amountCents ?? 0),
      totalFeeCents: Number(item.totalFeeCents || 0),
      paymentStatus: item.paymentStatus || item.status || 'recorded',
      createdAt: item.createdAt || item.updatedAt || '',
    }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  window.donorOfferings = offerings;
  window.donorHistoryActivities = buildHistoryActivities({
    offerings,
    bookstore: productPayloads.bookstore || historyBookstoreCache(),
    dashboard: fallbackDashboard,
  });
  setText('offeringsYtd', money(summary.ytdCents));
  setText('offeringsRecurring', String(summary.recurringCount || 0));
  setText('offeringsStatus', offerings.length ? statusText : 'No data yet');
  renderHistorySummary(window.donorHistoryActivities, summary);
  renderDonorGivingStory(offerings);
  renderRecurringHomeCard(summary);
  renderAgapayHistoryTimeline();
  renderRecurringManagement(offerings);
  renderDonorOfferings();
  return { offerings, summary };
}

async function loadDonorOfferingsPage() {
  const session = donorSession();
  if (!session.email || !session.token) {
    const list = document.getElementById('offeringList') as HTMLElement;
    if (list) list.innerHTML = '<div class="notice">Sign in to view your live offering history.</div>';
    const timeline = document.getElementById('agapayHistoryTimeline') as HTMLElement;
    if (timeline) timeline.innerHTML = '<div class="notice">Sign in to view your AGAPAY activity.</div>';
    setText('offeringsStatus', 'Sign in');
    return;
  }

  const cachedDashboard = readDonorCache('dashboard');
  const cachedOfferings = readDonorCache('offerings');
  if (cachedOfferings || cachedDashboard) {
    renderOfferingsPayload(cachedOfferings || {}, cachedDashboard, 'Refreshing...');
  }
  loadGivingStatements();
  void finishRecurringGiftPayment();

  try {
    const profileParishId = donorProfile()?.defaultParishId || '';
    const [offeringsResult, dashboardResult, bookstoreResult] = await Promise.allSettled([
      donorApi('/api/donor/offerings'),
      donorApi('/api/donor/dashboard'),
      profileParishId
        ? donorApi('/api/donor/bookstore', { headers: donorAuthHeaders({ 'X-AGAPAY-Parish-Id': profileParishId }) })
        : Promise.resolve({}),
    ]);

    if (offeringsResult.status === 'rejected' && isDonorUnauthorized(offeringsResult.reason)) {
      throw offeringsResult.reason;
    }
    if (dashboardResult.status === 'rejected' && isDonorUnauthorized(dashboardResult.reason)) {
      throw dashboardResult.reason;
    }
    if (bookstoreResult.status === 'rejected' && isDonorUnauthorized(bookstoreResult.reason)) {
      throw bookstoreResult.reason;
    }

    const dashboardData = dashboardResult.status === 'fulfilled' ? dashboardResult.value : cachedDashboard;
    const offeringsData = offeringsResult.status === 'fulfilled' ? offeringsResult.value : cachedOfferings;
    const bookstoreData =
      bookstoreResult.status === 'fulfilled' ? bookstoreResult.value : historyBookstoreCache(profileParishId);
    if (!offeringsData && !dashboardData)
      throw (
        (offeringsResult as PromiseRejectedResult).reason ||
        (dashboardResult as PromiseRejectedResult).reason ||
        new Error('Unable to load offerings')
      );
    if (dashboardData?.donor) setDonorProfile(dashboardData.donor);
    if (dashboardResult.status === 'fulfilled') writeDonorCache('dashboard', dashboardData);
    if (profileParishId && bookstoreResult.status === 'fulfilled' && bookstoreData)
      writeDonorCache(`bookstore:${profileParishId}`, bookstoreData);
    const rendered = renderOfferingsPayload(offeringsData || {}, dashboardData, 'Live data', {
      bookstore: bookstoreData,
    });
    writeDonorCache('offerings', rendered);
  } catch (err) {
    if (isDonorUnauthorized(err)) {
      clearDonorSession();
      const list = document.getElementById('offeringList') as HTMLElement;
      if (list) list.innerHTML = '<div class="notice">Session expired. Please sign in again.</div>';
      const timeline = document.getElementById('agapayHistoryTimeline') as HTMLElement;
      if (timeline) timeline.innerHTML = '<div class="notice">Session expired. Please sign in again.</div>';
      setText('offeringsStatus', 'Sign in');
      return;
    }
    const list = document.getElementById('offeringList') as HTMLElement;
    if (list)
      list.innerHTML = `<div class="notice">${escapeHtml((err as Error).message)} Sign in from the donor home page first.</div>`;
    const timeline = document.getElementById('agapayHistoryTimeline') as HTMLElement;
    if (timeline)
      timeline.innerHTML = `<div class="notice">${escapeHtml((err as Error).message)} Sign in from the donor home page first.</div>`;
    setText('offeringsStatus', 'Unavailable');
  }
}

async function finishRecurringGiftPayment() {
  const url = new URL(window.location.href);
  const sessionId = url.searchParams.get('gift_payment_session');
  const subscriptionId = url.searchParams.get('gift_subscription');
  if (!sessionId || !subscriptionId) return;
  try {
    await donorApi('/api/donor/subscription-portal', {
      method: 'POST',
      body: JSON.stringify({ recurringGiftAction: 'complete-payment', sessionId, subscriptionId }),
    });
    url.searchParams.delete('gift_payment_session');
    url.searchParams.delete('gift_subscription');
    url.hash = 'recurring-gifts';
    window.history.replaceState(null, '', url);
    setDonorStatus('Payment method updated for this recurring gift.', 'success');
  } catch (error) {
    setDonorStatus((error as Error).message || 'Unable to confirm the payment method. Reload to try again.', 'error');
  }
}

function renderDonorOfferings() {
  const list = document.getElementById('offeringList') as HTMLElement;
  if (!list) return;
  const query = ((document.getElementById('search') as HTMLInputElement)?.value || '').toLowerCase();
  const filter = (document.getElementById('typeFilter') as HTMLInputElement)?.value || 'all';
  const rows = (window.donorOfferings || []).filter((item) => {
    const matchesType =
      filter === 'all' ||
      item.giftType === filter ||
      item.frequency === filter ||
      item.paymentStatus === filter ||
      (filter === 'recurring' && item.frequency && item.frequency !== 'once');
    return matchesType && JSON.stringify(item).toLowerCase().includes(query);
  });
  list.innerHTML = offeringRows(rows);
}

function recurringManagementItems(offerings: DonorOffering[] = []) {
  const seen = new Set();
  return offerings
    .filter((item) => item.parishId && item.stripeCustomerId && item.frequency && item.frequency !== 'once')
    .map((item) => ({
      parishId: item.parishId!,
      subscriptionId: item.stripeSubscriptionId || '',
      parishName: item.parishName || item.parishId || 'Parish',
      title: item.fund || item.campaign || item.title || item.giftType || 'Recurring gift',
      amountCents: Number(item.amountCents || 0),
      frequency: item.frequency || 'recurring',
      createdAt: item.createdAt || '',
    }))
    .filter((item) => {
      const key = item.subscriptionId || item.parishId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function renderRecurringManagement(offerings: DonorOffering[] = []) {
  const list = document.getElementById('recurringManagementList') as HTMLElement;
  if (!list) return;
  const items = recurringManagementItems(offerings);
  setText(
    'recurringManageStatus',
    items.length ? `${items.length} recurring gift${items.length === 1 ? '' : 's'}` : 'No recurring gifts'
  );
  if (!items.length) {
    list.innerHTML = `
      <div class="recurring-management-empty">
        <strong>No recurring gifts yet.</strong>
        <span>When you create a recurring offering, you will be able to manage, change, or cancel it here.</span>
        ${list.closest('#recurring-gifts') ? '' : '<a class="btn btn-gold btn-sm" href="/myagapay/giving/give?frequency=monthly">Start recurring gift</a>'}
      </div>
    `;
    return;
  }
  list.innerHTML = items
    .map((item) => {
      const encodedParishId = encodeURIComponent(item.parishId);
      return `
    <article class="recurring-management-row">
      <div>
        <strong>${escapeHtml(item.parishName)}</strong>
        <span>${escapeHtml(item.title)} · ${money(item.amountCents)} · ${escapeHtml(item.frequency)}</span>
      </div>
      <button class="btn btn-gold btn-sm" type="button" onclick="openDonorRecurringPortal(decodeURIComponent('${encodedParishId}'), this)">Manage</button>
      ${
        item.subscriptionId
          ? `<div class="recurring-gift-actions">
        <button class="btn btn-sm" type="button" data-subscription="${escapeHtml(item.subscriptionId)}" data-gift-action="edit">Edit gift</button>
        <button class="btn btn-sm" type="button" data-subscription="${escapeHtml(item.subscriptionId)}" data-gift-action="payment">Change payment method</button>
        <button class="btn btn-sm" type="button" data-subscription="${escapeHtml(item.subscriptionId)}" data-gift-action="cancel">Cancel gift</button>
      </div>`
          : ''
      }
    </article>
  `;
    })
    .join('');
  list.querySelectorAll<HTMLButtonElement>('[data-subscription]').forEach((button) => {
    button.onclick = () => {
      if (button.dataset.giftAction === 'edit') void openRecurringGiftEditor(button);
      else void manageRecurringGiftAction(button);
    };
  });
}

async function manageRecurringGiftAction(button: HTMLButtonElement) {
  const action = button.dataset.giftAction;
  if (action === 'cancel' && !window.confirm('Cancel this recurring gift before its next renewal?')) return;
  button.disabled = true;
  try {
    const result = (await donorApi('/api/donor/subscription-portal', {
      method: 'POST',
      body: JSON.stringify({
        subscriptionId: button.dataset.subscription,
        recurringGiftAction: action,
        confirmCancel: action === 'cancel',
      }),
    })) as { portalUrl?: string; canceledAt?: string };
    if (result.portalUrl) window.location.assign(result.portalUrl);
    else if (result.canceledAt) {
      setDonorStatus(`Gift cancellation scheduled for ${new Date(result.canceledAt).toLocaleDateString()}.`, 'success');
      button
        .closest('article')
        ?.querySelector<HTMLButtonElement>('[data-gift-action="edit"]')
        ?.setAttribute('disabled', '');
    }
  } catch (error) {
    setDonorStatus((error as Error).message || 'Unable to manage this recurring gift.', 'error');
  } finally {
    button.disabled = false;
  }
}

interface RecurringGiftEditorState {
  amount: number;
  frequency: string;
  fundId: string;
  funds: { id: string; name: string }[];
  effectiveAt: string;
  pending: boolean;
  coverStripeFees: boolean;
  canOptInToStripeFees: boolean;
  chargeCents?: number;
  error?: string;
}

async function openRecurringGiftEditor(button: HTMLButtonElement) {
  const row = button.closest('article')!;
  const subscriptionId = button.dataset.subscription;
  const request = async (fields: Record<string, unknown>) => {
    const response = await donorApi('/api/donor/subscription-portal', {
      method: 'POST',
      body: JSON.stringify({ subscriptionId, ...fields }),
    });
    return response as RecurringGiftEditorState;
  };
  button.disabled = true;
  const form = document.createElement('form');
  form.className = 'recurring-gift-edit';
  form.innerHTML = '<p role="status">Loading recurring gift…</p>';
  row.after(form);
  try {
    const gift = await request({ recurringGiftAction: 'read' });
    if (!form.isConnected) return;
    form.innerHTML = `<label>Gift amount<input type="number" name="amount" min="1" step=".01" required></label>
      <label>Frequency<select name="frequency">${['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']
        .map(
          (value) =>
            `<option value="${value}">${value === 'biweekly' ? 'Every two weeks' : value[0].toUpperCase() + value.slice(1)}</option>`
        )
        .join('')}</select></label>
      <label>Fund<select name="fundId" required></select></label>
      <div class="recurring-gift-fee-option">
        <label><input type="checkbox" name="coverStripeFees" aria-describedby="recurring-fee-note"> Cover both Stripe fees</label>
        <p id="recurring-fee-note">Stripe charges card processing and a separate 0.7% Billing fee. AGAPAY charges $0 per donation.</p>
      </div>
      <p role="status"></p>
      <button class="btn btn-gold btn-sm" type="submit">Save changes</button>
      <button class="btn btn-sm" type="button">Close</button>`;
    const amount = form.querySelector<HTMLInputElement>('[name="amount"]')!;
    const frequency = form.querySelector<HTMLSelectElement>('[name="frequency"]')!;
    const fund = form.querySelector<HTMLSelectElement>('[name="fundId"]')!;
    const coverStripeFees = form.querySelector<HTMLInputElement>('[name="coverStripeFees"]')!;
    const feeNote = form.querySelector<HTMLElement>('#recurring-fee-note')!;
    feeNote.id = `recurring-fee-note-${subscriptionId}`;
    coverStripeFees.setAttribute('aria-describedby', feeNote.id);
    coverStripeFees.checked = gift.coverStripeFees;
    coverStripeFees.disabled = !gift.canOptInToStripeFees;
    const status = form.querySelector<HTMLElement>('[role="status"]')!;
    const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const close = form.querySelector<HTMLButtonElement>('[type="button"]')!;
    amount.value = String(gift.amount);
    frequency.value = gift.frequency;
    fund.add(new Option('Choose a fund', ''));
    gift.funds.forEach((item) => fund.add(new Option(item.name, item.id)));
    fund.value = gift.fundId;
    const renewal = new Date(gift.effectiveAt).toLocaleDateString();
    status.textContent = gift.pending
      ? `Changes are scheduled for ${renewal}.`
      : `Changes take effect at your next renewal on ${renewal}.`;
    close.onclick = () => {
      form.remove();
      button.disabled = false;
      button.focus();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      save.disabled = close.disabled = true;
      try {
        const fields = {
          amount: amount.value,
          frequency: frequency.value,
          fundId: fund.value,
          coverStripeFees: coverStripeFees.checked,
        };
        let confirmation = {};
        if (gift.canOptInToStripeFees && fields.coverStripeFees) {
          status.textContent = 'Checking the new charge…';
          const preview = await request({ ...fields, recurringGiftAction: 'preview' });
          if (typeof preview.chargeCents !== 'number') throw new Error('Unable to confirm the new charge.');
          if (preview.effectiveAt !== gift.effectiveAt)
            throw new Error('Your renewal date changed. Close the editor and open it again.');
          const date = new Date(preview.effectiveAt).toLocaleDateString();
          const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
          if (
            !window.confirm(
              `Start covering both Stripe fees on ${date}? Stripe will charge ${currency.format(preview.chargeCents / 100)} per gift. The parish is expected to receive ${currency.format(Number(fields.amount))}. Your next payment date stays the same.`
            )
          ) {
            status.textContent = 'Review your gift and save when you’re ready.';
            return;
          }
          confirmation = { confirmedChargeCents: preview.chargeCents, confirmedEffectiveAt: preview.effectiveAt };
        }
        status.textContent = 'Saving changes…';
        const saved = await request({ ...fields, ...confirmation, recurringGiftAction: 'save' });
        status.textContent = `Changes scheduled for ${new Date(saved.effectiveAt).toLocaleDateString()}.`;
      } catch (error) {
        status.textContent = (error as Error).message || 'Unable to save your changes.';
      } finally {
        save.disabled = close.disabled = false;
      }
    };
    amount.focus();
  } catch (error) {
    form.remove();
    button.disabled = false;
    setDonorStatus((error as Error).message || 'Unable to load your recurring gift.', 'error');
  }
}

async function openDonorRecurringPortal(parishId: string = '', button: HTMLButtonElement | null = null) {
  const session = donorSession();
  if (!session.email || !session.token) {
    setDonorStatus('Log in to manage recurring giving.', 'error');
    window.location.href = '/myagapay/login';
    return;
  }
  const win = window.open('', '_blank');
  if (button) button.disabled = true;
  setDonorStatus('Opening secure recurring gift management...');
  try {
    const data = await donorApi('/api/donor/subscription-portal', {
      method: 'POST',
      body: JSON.stringify({ parishId }),
    });
    if (win) {
      win.location.href = data.portalUrl!;
    } else {
      window.location.href = data.portalUrl!;
    }
    setDonorStatus('Recurring gift management opened.', 'success');
  } catch (err) {
    if (win) win.close();
    setDonorStatus((err as Error).message || 'Unable to open recurring gift management.', 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

function filterOfferings(type: string) {
  const el = document.getElementById('typeFilter') as HTMLSelectElement;
  if (el) el.value = type;
  renderDonorOfferings();
}

function searchOfferings() {
  renderDonorOfferings();
}

function setHistoryProductFilter(product = 'all') {
  window.donorHistoryFilter = product;
  renderAgapayHistoryTimeline();
}

function setHistoryPeriodFilter(period = 'all') {
  window.donorHistoryPeriod = period;
  renderAgapayHistoryTimeline();
}
