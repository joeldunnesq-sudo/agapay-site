'use strict';

// These contracts describe the existing JSON boundary, without runtime validation.
interface ParishGivingSummaryView {
  readonly dataSource?: unknown;
  readonly year?: unknown;
  readonly generatedAt?: string | null;
  readonly lastGiftAt?: string | number | Date | null;
  readonly ytdCents?: unknown;
  readonly grossGiftCents?: unknown;
  readonly giverCount?: unknown;
  readonly averageGiftCents?: unknown;
  readonly giftCount?: unknown;
  readonly feeCoveragePercent?: unknown;
  readonly monthly?: readonly { readonly amountCents?: unknown }[] | null;
}
interface ParishGivingSummaryResponse {
  readonly detail?: string;
  readonly error?: string;
  readonly summary?: ParishGivingSummaryView | null;
}
declare function loadStripeVolume(): void;
declare function shortDate(value: string | number | Date | null | undefined): string;
declare function isParishTier(): boolean;
declare function isParishPlusActive(): boolean;
declare function moneyFull(cents: unknown): string;

// Giving overview; read shared identity and catalog state only when actions run.

// ── GIVING SUMMARY (YTD chart) ────────────────────────────
async function loadGivingSummary(btn?: HTMLButtonElement | null): Promise<void> {
  const pane = document.getElementById('givingSummaryPane');
  if (!currentParish || !pane) return;
  loadGivingOverviewInsights();
  void loadGivingCouncilOverview();
  const status = document.getElementById('givingSummaryStatus');
  if (btn) {
    btn.classList.add('loading');
    btn.disabled = true;
  }
  pane.innerHTML = '<div class="insights-empty-dark">Loading giving summary...</div>';
  try {
    const res = await fetch('/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId) + '/giving-summary', {
      headers: authHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as ParishGivingSummaryResponse;
    if (!res.ok) throw new Error(data.detail || data.error || 'Unable to load giving summary');
    renderGivingSummary(data.summary);
    if (status) status.hidden = true;
    loadStripeVolume();
  } catch (err) {
    pane.innerHTML = `<div class="insights-empty-dark">${escapeHtml((err as Error).message)}</div>`;
    if (status) status.hidden = false;
  } finally {
    if (btn) {
      btn.classList.remove('loading');
      btn.disabled = false;
    }
  }
}

interface GivingCouncilOverview {
  monthLabel: string;
  monthGivingCents: number;
  yearGivingCents: number;
  annualPledgeGoalCents: number;
}

let givingCouncilRequest = 0;

async function loadGivingCouncilOverview(): Promise<void> {
  const actions = document.getElementById('pdxCouncilActions');
  if (!actions) return;
  const request = ++givingCouncilRequest;
  const parishId = currentParish?.parishId;
  const dialog = document.getElementById('pdxCouncilReport') as HTMLDialogElement;
  const open = document.getElementById('pdxCouncilOpen') as HTMLButtonElement;
  const month = document.getElementById('pdxCouncilMonth') as HTMLButtonElement;
  const year = document.getElementById('pdxCouncilYear') as HTMLButtonElement;
  const progress = document.getElementById('pdxCouncilProgress')!;
  const body = document.getElementById('pdxCouncilBody')!;
  const retry = document.getElementById('pdxCouncilRetry') as HTMLButtonElement;
  actions.hidden = !parishId || (!isParishTier() && !isParishPlusActive());
  if (actions.hidden || !parishId) {
    if (dialog.open) dialog.close();
    return;
  }

  let report: GivingCouncilOverview | undefined;
  let failed = false;
  const render = (yearToDate = year.getAttribute('aria-pressed') === 'true') => {
    month.setAttribute('aria-pressed', String(!yearToDate));
    year.setAttribute('aria-pressed', String(yearToDate));
    retry.hidden = !failed;
    if (!report) {
      body.textContent = failed ? 'The council report is temporarily unavailable.' : 'Loading giving totals…';
      return;
    }
    const received = yearToDate ? report.yearGivingCents : report.monthGivingCents;
    const target = yearToDate ? report.annualPledgeGoalCents : Math.round(report.annualPledgeGoalCents / 12);
    const remaining = target > 0 ? moneyFull(Math.max(0, target - received)) : '—';
    const percent = target > 0 ? Math.round((received / target) * 100) + '%' : '—';
    body.innerHTML = `<dl>
      <dt>Giving received</dt><dd>${moneyFull(received)}</dd>
      <dt>${yearToDate ? 'Annual pledge goal' : 'Estimated monthly target'}</dt><dd>${target > 0 ? moneyFull(target) : 'Not set'}</dd>
      <dt>Remaining to target</dt><dd>${remaining}</dd>
      <dt>Target met</dt><dd>${percent}</dd>
    </dl><p>Includes AGAPAY gifts and recorded outside contributions. The monthly target is one twelfth of the annual pledge goal.</p>`;
  };

  progress.textContent = 'Loading giving progress…';
  month.textContent = 'This month';
  open.onclick = () => {
    render(false);
    dialog.showModal();
  };
  month.onclick = () => render(false);
  year.onclick = () => render(true);
  retry.onclick = () => void loadGivingCouncilOverview();
  render();
  try {
    const response = await fetch(
      '/api/parish/dashboard/' + encodeURIComponent(parishId) + '/stewardship/giving/summary?view=council-overview',
      { headers: authHeaders() }
    );
    if (!response.ok) throw new Error('Council report unavailable');
    const data = (await response.json()) as GivingCouncilOverview;
    if (
      typeof data.monthLabel !== 'string' ||
      !data.monthLabel ||
      ![data.monthGivingCents, data.yearGivingCents, data.annualPledgeGoalCents].every(Number.isSafeInteger)
    ) {
      throw new Error('Council report incomplete');
    }
    if (request !== givingCouncilRequest || currentParish?.parishId !== parishId) return;
    report = data;
    month.textContent = data.monthLabel;
    const target = Math.round(data.annualPledgeGoalCents / 12);
    if (target > 0) {
      const percent = document.createElement('strong');
      percent.textContent = Math.round((data.monthGivingCents / target) * 100) + '%';
      progress.replaceChildren(percent, ` of the ${data.monthLabel} giving target met`);
    } else {
      progress.textContent = 'No annual pledge goal set';
    }
    render();
  } catch {
    if (request !== givingCouncilRequest || currentParish?.parishId !== parishId) return;
    failed = true;
    progress.textContent = 'Giving progress unavailable';
    render();
  }
}

// ── PDX helpers: count-up + sparkline ────────────────────
function pdxAnimateCount(
  el: HTMLElement | null,
  target: unknown,
  opts: { readonly money?: boolean; readonly duration?: number } = {}
): void {
  if (!el) return;
  const t = Number(target) || 0;
  const isMoney = !!opts.money;
  const duration = opts.duration || 1200;
  const start = performance.now();
  const from = 0;
  function tick(now: number) {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    const value = from + (t - from) * eased;
    el!.textContent = isMoney ? money(Math.round(value)) : Math.round(value).toLocaleString();
    if (p < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function pdxDrawSparkline(svg: Element | null, data: readonly number[] | null | undefined): void {
  if (!svg) return;
  if (!data?.length) {
    svg.innerHTML =
      '<text x="50%" y="50%" text-anchor="middle" fill="rgba(246,241,232,0.4)" font-size="12" font-family="DM Sans, sans-serif">No monthly data yet</text>';
    return;
  }
  if (data.length === 1) {
    svg.innerHTML = '<circle cx="8" cy="122" r="4" fill="#F6F1E8"/>';
    return;
  }
  const w = 600,
    h = 130,
    pad = 8;
  const max = Math.max(...data),
    min = Math.min(...data);
  const range = max - min || 1;
  const step = (w - pad * 2) / (data.length - 1);
  const points = data.map((v: number, i): [number, number] => {
    const x = pad + i * step;
    const y = h - pad - ((v - min) / range) * (h - pad * 2 - 20);
    return [x, y];
  });
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const areaPath = linePath + ` L${points[points.length - 1]![0]},${h} L${points[0]![0]},${h} Z`;
  svg.innerHTML = `
      <defs>
        <linearGradient id="pdxSparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#E8C879" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#E8C879" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <path d="${areaPath}" fill="url(#pdxSparkFill)"/>
      <path d="${linePath}" fill="none" stroke="#E8C879" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      ${points.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i === points.length - 1 ? 4 : 2.5}" fill="${i === points.length - 1 ? '#F6F1E8' : '#E8C879'}"/>`).join('')}
    `;
  const linePathEl = svg.querySelector<SVGPathElement>('path[stroke]');
  const areaPathEl = svg.querySelector<SVGPathElement>('path[fill^="url"]');
  if (linePathEl && linePathEl.getTotalLength && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const len = linePathEl.getTotalLength();
    linePathEl.style.strokeDasharray = String(len);
    linePathEl.style.strokeDashoffset = String(len);
    linePathEl.style.transition = 'stroke-dashoffset 1.4s cubic-bezier(0.4, 0, 0.2, 1)';
    if (areaPathEl) areaPathEl.style.opacity = '0';
    svg.querySelectorAll<SVGCircleElement>('circle').forEach((circle) => {
      circle.style.opacity = '0';
    });
    requestAnimationFrame(() =>
      setTimeout(() => {
        linePathEl.style.strokeDashoffset = String(0);
        if (areaPathEl) {
          areaPathEl.style.transition = 'opacity 0.8s ease 0.6s';
          areaPathEl.style.opacity = String(1);
        }
        svg.querySelectorAll<SVGCircleElement>('circle').forEach((c, i) => {
          c.style.transition = `opacity 0.4s ease ${0.8 + i * 0.05}s`;
          c.style.opacity = String(1);
        });
      }, 300)
    );
  }
}

function renderGivingSummary(summary: ParishGivingSummaryView | null | undefined): void {
  const heroTotal = document.getElementById('pdxHeroTotal');
  const heroRange = document.getElementById('pdxHeroRange');
  const heroSub = document.getElementById('pdxHeroSub');
  const heroTitle = document.getElementById('pdxHeroTitle');
  const heroSpark = document.getElementById('pdxHeroSpark');
  const sparkMonths = document.getElementById('pdxHeroSparkMonths');
  const kpiDonors = document.getElementById('pdxKpiDonors');
  const kpiAvgGift = document.getElementById('pdxKpiAvgGift');
  const kpiMonth = document.getElementById('pdxKpiMonth');
  const kpiMonthMeta = document.getElementById('pdxKpiMonthMeta');
  const kpiGiftCount = document.getElementById('pdxKpiGiftCount');
  const kpiDonorsMeta = document.getElementById('pdxKpiDonorsMeta');
  const kpiAvgGiftMeta = document.getElementById('pdxKpiAvgGiftMeta');
  const kpiGiftCountMeta = document.getElementById('pdxKpiGiftCountMeta');

  if (!summary || summary.dataSource === 'not_connected') {
    if (heroTotal) heroTotal.textContent = '—';
    if (heroTitle) heroTitle.textContent = 'Year to date';
    if (heroSub) heroSub.textContent = 'Connect Stripe to show year-to-date giving.';
    if (heroRange) heroRange.textContent = 'Stripe not connected';
    if (kpiMonth) kpiMonth.textContent = '—';
    if (kpiMonthMeta) kpiMonthMeta.textContent = 'Connect Stripe to see gifts';
    if (sparkMonths) sparkMonths.replaceChildren();
    heroSpark?.setAttribute('aria-label', 'Monthly net giving unavailable');
    pdxDrawSparkline(heroSpark, []);
    return;
  }
  // The giving summary buckets paid gifts by UTC, so use the same calendar for its labels and cutoff.
  const generatedAt = new Date(summary.generatedAt || Date.now());
  const asOf = Number.isFinite(generatedAt.getTime()) ? generatedAt : new Date();
  const currentYear = asOf.getUTCFullYear();
  const currentMonth = asOf.getUTCMonth() + 1;
  const year = Number(summary.year) || currentYear;
  const isCurrentYear = year === currentYear;
  const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (heroTitle) heroTitle.textContent = isCurrentYear ? `${year} year to date` : `${year} giving`;
  if (heroRange)
    heroRange.textContent = `Jan 1 – ${isCurrentYear ? dayLabel.format(asOf) : 'Dec 31'} · after processing fees`;
  if (heroTotal) heroTotal.textContent = moneyFull(summary.ytdCents);
  if (heroSub) {
    const gross = moneyFull(summary.grossGiftCents ?? summary.ytdCents);
    const lastGiftAt = summary.lastGiftAt ? new Date(summary.lastGiftAt).getTime() : NaN;
    const lastGift = Number.isFinite(lastGiftAt) ? `Last gift ${dayLabel.format(lastGiftAt)}` : 'No gifts recorded yet';
    heroSub.textContent = `Gross gifts ${gross} · ${lastGift}`;
  }

  // KPI band
  if (kpiDonors) pdxAnimateCount(kpiDonors, summary.giverCount || 0);
  if (kpiAvgGift) kpiAvgGift.textContent = moneyFull(summary.averageGiftCents);
  if (kpiGiftCount) pdxAnimateCount(kpiGiftCount, summary.giftCount || 0);
  const monthly = summary.monthly ?? [];
  const monthNet = isCurrentYear ? monthly[currentMonth - 1]?.amountCents : year < currentYear ? 0 : undefined;
  const hasMonthNet = monthNet != null && Number.isFinite(Number(monthNet));
  if (kpiMonth) kpiMonth.textContent = hasMonthNet ? moneyFull(monthNet) : '—';
  if (kpiMonthMeta)
    kpiMonthMeta.textContent = hasMonthNet
      ? `${asOf.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} · net of fees`
      : 'Monthly giving unavailable';

  if (kpiDonorsMeta) kpiDonorsMeta.innerHTML = `<span style="opacity:0.75;">Distinct givers this year</span>`;
  if (kpiAvgGiftMeta) {
    const coverage = Math.max(0, Math.min(100, Number(summary.feeCoveragePercent || 0)));
    kpiAvgGiftMeta.innerHTML =
      coverage > 0
        ? `<span class="pdx-delta up">${coverage}%</span>covering fees`
        : `<span style="opacity:0.75;">Net after fees</span>`;
  }
  if (kpiGiftCountMeta) kpiGiftCountMeta.innerHTML = `<span style="opacity:0.75;">All completed gifts</span>`;

  const plottedMonths = monthly.slice(0, isCurrentYear ? currentMonth : year < currentYear ? 12 : 0);
  const endMonth = plottedMonths.length
    ? new Date(Date.UTC(year, plottedMonths.length - 1, 1)).toLocaleDateString('en-US', {
        month: 'short',
        timeZone: 'UTC',
      })
    : '';
  if (sparkMonths)
    sparkMonths.innerHTML = endMonth ? `<span>Jan</span>${endMonth === 'Jan' ? '' : `<span>${endMonth}</span>`}` : '';
  heroSpark?.setAttribute(
    'aria-label',
    endMonth
      ? `Monthly net giving for ${year}, January${endMonth === 'Jan' ? '' : ` through ${endMonth}`}`
      : 'Monthly net giving unavailable'
  );
  pdxDrawSparkline(
    heroSpark,
    plottedMonths.map((month) => Number(month.amountCents) || 0)
  );
}
