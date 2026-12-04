interface AdminTierCount {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}
interface AdminTierMetrics {
  readonly totalRegistered: number;
  readonly tierBreakdown: readonly AdminTierCount[];
}
interface AdminOverviewMetrics extends AdminTierMetrics {
  readonly complete: true;
  readonly weekStart: string;
  readonly generatedAt: string;
  readonly newRegistrations: number;
  readonly cancellations: number;
  readonly undatedCancellations: number;
  readonly monthlyRecurringCents: number;
  readonly annualRecurringCents: number;
  readonly unknownPriceSubscriptions: number;
  readonly activePaidSubscriptions: number;
}
// Missing/incomplete results are deliberately rendered as unavailable, never as zero.
type AdminOverviewMetricsInput = AdminOverviewMetrics | { readonly complete?: false } | null | undefined;

type AdminUserActivityData = import('../../lib/admin-giving-impact-contracts.js').AdminUserActivity;
type AdminSearchConsoleReport = import('../../lib/admin-search-console-contracts.js').SearchConsoleReport;
type AdminSearchConsoleReply = import('../../lib/admin-search-console-contracts.js').SearchConsoleReply;

function renderSearchTrend(svg: Element, values: number[], label: string) {
  const width = 400;
  const height = 62;
  const peak = Math.max(1, ...values);
  const points = values.map(
    (value, index) => `${(width * index) / Math.max(1, values.length - 1)},${height - (height * value) / peak}`
  );
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', points.join(' '));
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.setAttribute('aria-label', `${label} by day, from 0 to ${Math.max(0, ...values)}`);
  svg.replaceChildren(line);
}

function renderAdminSearchConsole(report: AdminSearchConsoleReport) {
  const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  document.getElementById('adminSearchPeriod')!.textContent =
    `${shortDate.format(new Date(report.startDate))} – ${shortDate.format(new Date(report.endDate))} · 28 days of Google web search`;
  const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
  const { current, previous } = report;
  const metrics = {
    impressions: current.impressions.toLocaleString(),
    clicks: current.clicks.toLocaleString(),
    ctr: current.ctr == null ? '—' : percent.format(current.ctr),
    position: current.position == null ? '—' : current.position.toFixed(1),
  };
  for (const [metric, value] of Object.entries(metrics)) {
    const tile = document.querySelector(`[data-search-metric="${metric}"]`)!;
    tile.querySelector('dd')!.textContent = value;
    const prior = previous[metric as keyof typeof previous];
    const formatted =
      prior == null
        ? '—'
        : metric === 'ctr'
          ? percent.format(prior)
          : prior.toLocaleString('en-US', {
              maximumFractionDigits: metric === 'position' ? 1 : 0,
            });
    tile.querySelector('small')!.textContent = `${formatted} in the prior 28 days`;
  }
  renderSearchTrend(
    document.getElementById('adminSearchImpressionsTrend')!,
    report.daily.map((day) => day.impressions),
    'Impressions'
  );
  renderSearchTrend(
    document.getElementById('adminSearchClicksTrend')!,
    report.daily.map((day) => day.clicks),
    'Clicks'
  );
  const pageList = document.getElementById('adminSearchPages')!;
  document.getElementById('adminSearchPagesEmpty')!.hidden = report.pages.length > 0;
  pageList.replaceChildren(
    ...report.pages.map((page) => {
      const entry = document.createElement('li');
      const title = document.createElement('strong');
      const parsed = URL.canParse(page.url) ? new URL(page.url) : null;
      title.textContent = parsed?.pathname ?? page.url;
      title.title = page.url;
      const counts = document.createElement('small');
      counts.textContent = `${page.clicks.toLocaleString()} ${page.clicks === 1 ? 'click' : 'clicks'} · ${page.impressions.toLocaleString()} ${page.impressions === 1 ? 'impression' : 'impressions'}`;
      entry.append(title, counts);
      return entry;
    })
  );
}

/* exported loadAdminSearchConsole */
async function loadAdminSearchConsole(): Promise<void> {
  const card = document.getElementById('adminSearchConsoleCard');
  const button = document.getElementById('adminSearchRefresh') as HTMLButtonElement | null;
  if (!card || !button || button.disabled) return;
  const data = document.getElementById('adminSearchData')!;
  const status = document.getElementById('adminSearchStatus')!;
  button.disabled = true;
  card.setAttribute('aria-busy', 'true');
  status.textContent = 'Loading Google Search reach…';
  try {
    const response = await fetch('/api/admin/platform-summary?view=search-console', { headers: authHeaders() });
    const result = (await response.json()) as AdminSearchConsoleReply & { error?: string };
    if (handleAuthFailure(response, result)) return;
    if (response.ok && result.status === 'ready') {
      renderAdminSearchConsole(result.report);
      data.hidden = false;
      const syncedAt = new Date(result.syncedAt);
      const syncNote = Number.isFinite(syncedAt.getTime())
        ? ` Last synced ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(syncedAt)}.`
        : '';
      status.textContent = 'Finalized Google Search Console data. Reporting dates use Pacific Time.' + syncNote;
    } else if (result.status === 'awaitingSync') {
      data.hidden = true;
      status.textContent = 'Waiting for the first Google Search Console sync.';
    } else {
      throw new Error('Search Console unavailable');
    }
  } catch {
    status.textContent = data.hidden
      ? 'Google Search reach is unavailable. Use Refresh reach to try again.'
      : 'Refresh unavailable. Showing the last loaded Search Console report.';
  } finally {
    card.setAttribute('aria-busy', 'false');
    button.disabled = false;
  }
}

function renderAdminSignupCharts(activity: AdminUserActivityData | null | undefined) {
  const charts = document.getElementById('adminSignupCharts')!;
  const growth = document.getElementById('adminSignupGrowth')!;
  const readout = document.getElementById('adminSignupGrowthReadout')!;
  const sources = document.getElementById('adminSignupSources')!;
  const months = activity?.signupGrowth ?? [];
  charts.hidden = !months.length;
  growth.replaceChildren();
  sources.replaceChildren();
  if (!months.length) return;

  const formatMonth = (month: string, monthStyle: 'short' | 'long', year?: 'numeric') =>
    new Intl.DateTimeFormat('en-US', { month: monthStyle, year, timeZone: 'UTC' }).format(new Date(month + '-01'));
  const maxSignups = Math.max(1, ...months.map((month) => month.signups));
  document.getElementById('adminSignupGrowthMax')!.textContent = new Intl.NumberFormat('en-US', {
    notation: 'compact',
  }).format(maxSignups);
  const bar = (count: number, max: number, color: 'signups' | 'verified' | 'first-gifts') => {
    const segment = document.createElement('span');
    segment.className = 'signup-bar signup-bar-' + color;
    segment.style.setProperty('--signup-share', `${(count / max) * 100}%`);
    return segment;
  };
  const columns = months.map((month) => {
    const column = document.createElement('button');
    column.type = 'button';
    column.className = 'signup-month';
    const name = formatMonth(month.month, 'long', 'numeric');
    const label = `${name} · ${month.signups.toLocaleString()} signups · ${month.verified.toLocaleString()} verified`;
    column.setAttribute('aria-label', label);
    column.title = label;
    const track = document.createElement('span');
    track.className = 'signup-month-track';
    track.setAttribute('aria-hidden', 'true');
    track.append(bar(month.signups, maxSignups, 'signups'), bar(month.verified, maxSignups, 'verified'));
    const caption = document.createElement('span');
    caption.textContent = formatMonth(month.month, 'short');
    column.append(track, caption);
    const select = () => {
      growth.querySelector('.selected')?.classList.remove('selected');
      column.classList.add('selected');
      readout.textContent = label;
    };
    column.addEventListener('click', select);
    column.addEventListener('focus', select);
    return column;
  });
  growth.append(...columns);
  columns.at(-1)?.click();

  const attribution = activity?.signupAttribution ?? [];
  document.getElementById('adminSignupSourcesEmpty')!.hidden = attribution.length > 0;
  const maxSource = Math.max(1, ...attribution.map((source) => source.signups));
  const labels = { otherCampaigns: 'Other tagged campaigns', organic: 'Organic search', unattributed: 'Unattributed' };
  const percent = new Intl.NumberFormat('en-US', { style: 'percent' });
  for (const source of attribution) {
    const row = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = source.kind === 'campaign' ? source.name : labels[source.kind];
    const track = document.createElement('div');
    track.className = 'signup-source-track';
    track.setAttribute('aria-hidden', 'true');
    track.append(
      bar(source.signups, maxSource, 'signups'),
      bar(source.verified, maxSource, 'verified'),
      bar(source.firstGifts, maxSource, 'first-gifts')
    );
    const counts = document.createElement('small');
    counts.textContent = `${source.signups.toLocaleString()} ${source.signups === 1 ? 'signup' : 'signups'} · ${source.verified.toLocaleString()} verified · ${source.firstGifts.toLocaleString()} ${source.firstGifts === 1 ? 'first gift' : 'first gifts'} (${percent.format(source.firstGifts / source.signups)})`;
    row.append(title, track, counts);
    sources.append(row);
  }
}

/* exported renderAdminUserActivity */
function renderAdminUserActivity(activity: AdminUserActivityData | null | undefined, loading: boolean): void {
  const card = document.getElementById('adminUserActivityCard');
  if (!card) return;
  card.setAttribute('aria-busy', String(loading));
  const counts = {
    userTotalAccounts: activity?.totalAccounts,
    userNewSignups: activity?.newSignups,
    userFirstTimeGivers: activity?.firstTimeGivers,
    userActiveRecurring: activity?.activeRecurringGivers,
    userPaymentIssues: activity?.recurringPaymentIssues,
    userStoppedRecurring: activity?.stoppedRecurringGivers,
  };
  for (const [id, count] of Object.entries(counts)) {
    document.getElementById(id)!.textContent = count?.toLocaleString() ?? '—';
  }
  const changes = [
    ['userNewSignupsTrend', activity?.newSignups, activity?.priorSignups],
    ['userFirstTimeGiversTrend', activity?.firstTimeGivers, activity?.priorFirstTimeGivers],
  ] as const;
  const signedCount = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero' });
  for (const [id, current, prior] of changes) {
    const change = current !== undefined && prior !== undefined ? current - prior : null;
    document.getElementById(id)!.textContent =
      change === null ? '' : `${change === 0 ? 'No change' : signedCount.format(change)} vs prior 30 days`;
  }
  renderAdminSignupCharts(activity);
  const pledge = activity?.pledgeCoverage;
  const coverage = document.getElementById('parishPledgeCoverage')!;
  document.getElementById('parishPledgePercent')!.textContent = pledge?.accounts
    ? new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(
        pledge.pledged / pledge.accounts
      )
    : '—';
  coverage.textContent = pledge?.accounts
    ? `${pledge.pledged.toLocaleString()} of ${pledge.accounts.toLocaleString()} accounts with a home parish`
    : 'No home-parish account records available';
  const churchSignups = activity?.parishSignups ?? [];
  document.getElementById('adminParishSignups')!.replaceChildren(
    ...churchSignups.map(({ name, signups }) => {
      const item = document.createElement('li');
      const church = document.createElement('span');
      church.textContent = name;
      const count = document.createElement('strong');
      count.textContent = signups.toLocaleString();
      item.append(church, count);
      return item;
    })
  );
  const parishSignupsEmpty = document.getElementById('adminParishSignupsEmpty')!;
  parishSignupsEmpty.hidden = churchSignups.length > 0;
  parishSignupsEmpty.textContent = loading
    ? 'Loading signups by church…'
    : activity
      ? 'No signups in the last 30 days.'
      : 'Signup counts are unavailable.';
  document.getElementById('adminUserActivityStatus')!.textContent = loading
    ? 'Loading user and giving activity…'
    : activity
      ? ''
      : 'User and giving activity is unavailable. Use Refresh activity to try again.';
  const details = document.getElementById('adminStoppedGivers')!;
  const list = document.getElementById('adminStoppedGiversList')!;
  const givers = activity?.recentlyStopped ?? [];
  details.hidden = givers.length === 0;
  document.getElementById('adminStoppedGiversSummary')!.textContent =
    `Most recent givers who stopped (${givers.length.toLocaleString()} of ${activity?.stoppedRecurringGivers.toLocaleString() ?? '0'})`;
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  list.replaceChildren(
    ...givers.map((giver) => {
      const item = document.createElement('li');
      const identity = document.createElement('strong');
      identity.textContent = giver.name && giver.name !== giver.email ? `${giver.name} · ${giver.email}` : giver.email;
      const status = document.createElement('span');
      status.textContent = `${giver.reason === 'canceled' ? 'Canceled' : 'Went overdue'} · ${date.format(new Date(giver.stoppedOn))}`;
      item.append(identity, status);
      return item;
    })
  );
}

/* exported renderAdminOverviewMetrics */
function renderAdminOverviewMetrics(metrics: AdminOverviewMetricsInput): void {
  const card = document.getElementById('adminMetricsCard');
  if (!card) return;
  card.setAttribute('aria-busy', 'false');
  renderAdminTierBreakdown(metrics?.complete ? metrics : null);
  const text = (id: string, value: string) => {
    document.getElementById(id)!.textContent = value;
  };
  if (!metrics || !metrics.complete) {
    for (const id of ['weeklySignups', 'weeklyCancellations', 'monthlyRecurringRevenue', 'annualRecurringRevenue'])
      text(id, '—');
    text('metricsPaidSubscriptions', 'Active paid subscriptions · USD');
    text(
      'adminMetricsNote',
      metrics
        ? 'A complete set of parish records is not available. Metrics are withheld to avoid incomplete totals.'
        : 'Metrics unavailable. Use Refresh metrics to try again.'
    );
    return;
  }
  const currency = (cents: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(
      cents / 100
    );
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  text(
    'adminMetricsPeriod',
    `${date.format(new Date(metrics.weekStart))} – ${date.format(new Date(metrics.generatedAt))} · This week (UTC)`
  );
  text('weeklySignups', metrics.newRegistrations.toLocaleString());
  text('weeklyCancellations', `${metrics.undatedCancellations ? '≥' : ''}${metrics.cancellations.toLocaleString()}`);
  text(
    'monthlyRecurringRevenue',
    `${metrics.unknownPriceSubscriptions ? '≥' : ''}${currency(metrics.monthlyRecurringCents)}`
  );
  text(
    'annualRecurringRevenue',
    `${metrics.unknownPriceSubscriptions ? '≥' : ''}${currency(metrics.annualRecurringCents)}`
  );
  text(
    'metricsPaidSubscriptions',
    `${metrics.activePaidSubscriptions} active paid ${metrics.activePaidSubscriptions === 1 ? 'subscription' : 'subscriptions'} · USD`
  );
  const notes = [
    'Revenue is estimated from current parish plans, not cash received. Trials and free accounts are excluded.',
  ];
  if (metrics.undatedCancellations)
    notes.push(
      `${metrics.undatedCancellations} canceled ${metrics.undatedCancellations === 1 ? 'subscription has' : 'subscriptions have'} no recorded cancellation date; the weekly count may be higher.`
    );
  if (metrics.unknownPriceSubscriptions)
    notes.push(
      `${metrics.unknownPriceSubscriptions} active ${metrics.unknownPriceSubscriptions === 1 ? 'subscription has' : 'subscriptions have'} no recorded price and ${metrics.unknownPriceSubscriptions === 1 ? 'is' : 'are'} excluded from revenue.`
    );
  text('adminMetricsNote', notes.join(' '));
}

function renderAdminTierBreakdown(metrics: AdminTierMetrics | null | undefined): void {
  const chart = document.getElementById('adminTierChart');
  const legend = document.getElementById('adminTierLegend');
  const total = document.getElementById('totalParishesSignedUp');
  const status = document.getElementById('adminTierStatus');
  if (!chart || !legend || !total || !status) return;
  chart.replaceChildren();
  legend.replaceChildren();
  const circle = (color: string, count = 100, offset = 0) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    for (const [name, value] of Object.entries({
      cx: 60,
      cy: 60,
      r: 49,
      fill: 'none',
      stroke: color,
      'stroke-width': 14,
      pathLength: 100,
      'stroke-dasharray': `${count} ${100 - count}`,
      'stroke-dashoffset': -offset,
      transform: 'rotate(-90 60 60)',
    }))
      element.setAttribute(name, String(value));
    chart.append(element);
    return element;
  };
  circle('#e8e3d9');
  if (!metrics || !Array.isArray(metrics.tierBreakdown) || !Number.isFinite(metrics.totalRegistered)) {
    total.textContent = '—';
    status.textContent = 'Tier breakdown unavailable. Refresh metrics to try again.';
    chart.setAttribute('aria-label', 'Parish tier breakdown unavailable');
    return;
  }
  total.textContent = metrics.totalRegistered.toLocaleString();
  chart.setAttribute(
    'aria-label',
    `${metrics.totalRegistered} parishes signed up. Counts and percentages by tier are listed alongside this chart.`
  );
  status.textContent = metrics.totalRegistered ? '' : 'No parish registrations yet.';
  const colors: Readonly<Record<string, string>> = {
    starter: '#b4832b',
    giving: '#244c67',
    parish: '#428477',
    diocese: '#79659a',
    monastery_free: '#b66b51',
    unassigned: '#929ba2',
    other: '#5b6065',
  };
  let offset = 0;
  for (const tier of metrics.tierBreakdown) {
    const color = colors[tier.id] || colors.other;
    const share = metrics.totalRegistered ? (tier.count / metrics.totalRegistered) * 100 : 0;
    if (tier.count > 0) {
      const slice = circle(color, share, offset);
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = `${tier.label}: ${tier.count} (${share.toFixed(1)}%)`;
      slice.append(title);
      offset += share;
    }
    // Show published tiers even at zero; disclose missing/legacy tiers when present.
    if (!tier.count && ['unassigned', 'other'].includes(tier.id)) continue;
    const row = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'admin-tier-swatch';
    swatch.style.backgroundColor = color;
    swatch.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = tier.label;
    const count = document.createElement('strong');
    count.textContent = tier.count.toLocaleString();
    const percentage = document.createElement('small');
    percentage.textContent = `${share.toFixed(1)}%`;
    row.append(swatch, label, count, percentage);
    legend.append(row);
  }
}
