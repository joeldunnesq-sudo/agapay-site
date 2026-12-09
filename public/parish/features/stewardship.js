// Generated from src/browser/parish/features/stewardship.ts by npm run build:browser. Do not edit.
'use strict';
let stewardshipState = {
  loaded: false,
  stewardship: null,
  meetings: [],
  selectedMeeting: null,
};
async function loadStewardshipPanel(force = false) {
  const status = document.getElementById('stewardshipStatusLabel');
  const planPane = document.getElementById('stewardshipPlanPane');
  if (!planPane) return;
  if (!currentParish) {
    if (status) status.textContent = 'Not loaded';
    return;
  }
  const stewardshipLocked = !parishReportingAvailable();
  syncDashboardPaywall(document.getElementById('tab-stewardship'), 'stewardship', 'Stewardship', stewardshipLocked);
  if (stewardshipLocked) {
    renderStewardshipUnavailableForTier();
    return;
  }
  if (stewardshipState.loaded && !force) {
    renderStewardshipPanel();
    renderParishPlusMeetingsPane(document.getElementById('parishPlusMeetingsPane'), isParishPlusActive());
    loadStewardshipEssentialPanels();
    return;
  }
  if (status) status.textContent = 'Loading…';
  try {
    const res = await fetch(stewardshipApi(), { headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    stewardshipState = {
      loaded: true,
      stewardship: data.stewardship || { status: 'coming_soon', active: false },
      meetings: data.meetings || [],
      subscribePlans: data.subscribePlans || [],
      setupRequired: !!data.setupRequired,
      comingSoon: !!data.comingSoon,
      selectedMeeting: null,
    };
  } catch {
    stewardshipState = {
      loaded: true,
      stewardship: { status: 'coming_soon', active: false },
      meetings: [],
      subscribePlans: [],
      setupRequired: false,
      comingSoon: true,
      selectedMeeting: null,
    };
  }
  updateStewardshipBadges(isParishPlusActive(), { renderPanel: false });
  renderStewardshipPanel();
  loadStewardshipEssentialPanels();
}
function loadStewardshipEssentialPanels() {
  setStewardshipReportMonth();
  loadStewardshipHealthScorePanel();
  loadGivingIntelligencePanels();
  setTimeout(() => loadGivingMetricsPanel(), 300);
  setTimeout(() => loadFinancialSnapshotsPanel(), 600);
  setTimeout(() => loadDonorConcentrationPanel(), 1200);
  setTimeout(() => loadRecurringGivingPanel(), 1500);
}
async function prefetchStewardshipBadge() {
  if (!currentParish) return;
  try {
    const res = await fetch(stewardshipApi(), { headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    stewardshipState = {
      loaded: true,
      stewardship: data.stewardship || { status: 'coming_soon', active: false },
      meetings: data.meetings || [],
      subscribePlans: data.subscribePlans || [],
      setupRequired: !!data.setupRequired,
      comingSoon: !!data.comingSoon,
      selectedMeeting: null,
    };
    const sw = stewardshipState.stewardship || {};
    updateStewardshipBadges(isParishPlusActive(), { renderPanel: false });
    maybeShowStewardshipCompExpiryNotice(sw);
  } catch {}
}
function maybeShowStewardshipCompExpiryNotice(sw) {
  const comp = sw?.comp;
  if (sw?.status !== 'comped' || !comp?.expiresAt) return;
  const expiresAt = new Date(comp.expiresAt).getTime();
  if (!Number.isFinite(expiresAt)) return;
  const msUntilExpiry = expiresAt - Date.now();
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1e3;
  if (msUntilExpiry > THIRTY_DAYS_MS || msUntilExpiry < 0) return;
  const dismissKey = 'agapay.stewardshipCompNotice.' + (currentParish?.parishId || '') + '.' + comp.expiresAt;
  const today = /* @__PURE__ */ new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(dismissKey) === today) return;
  localStorage.setItem(dismissKey, today);
  showStewardshipCompExpiryModal(comp);
}
function showStewardshipCompExpiryModal(comp) {
  document.getElementById('stewardshipCompNoticeOverlay')?.remove();
  const expiresLabel = new Date(comp.expiresAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const daysLeft = Math.max(1, Math.round((new Date(comp.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1e3)));
  const overlay = document.createElement('div');
  overlay.id = 'stewardshipCompNoticeOverlay';
  overlay.className = 'sw-comp-notice-overlay';
  overlay.innerHTML =
    '<div class="sw-comp-notice-card" role="dialog" aria-modal="true" aria-labelledby="swCompNoticeTitle"><button class="sw-comp-notice-close" type="button" aria-label="Close" onclick="dismissStewardshipCompNotice()">×</button><div class="sw-comp-notice-icon"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2 4 6v6c0 5.25 3.4 9.74 8 11 4.6-1.26 8-5.75 8-11V6l-8-4z" fill="currentColor"/></svg></div><span class="sw-comp-notice-eyebrow">Founding Parish</span><h2 id="swCompNoticeTitle">Your free year is ending soon</h2><p>Your complimentary year of <strong>Parish tier features</strong> ends on <strong>' +
    escapeHtml(expiresLabel) +
    '</strong> — about ' +
    daysLeft +
    ` days from now.</p><p class="sw-comp-notice-sub">No action is needed if you would like to let it lapse. If your parish council would like to continue, you can add it as a paid feature at any time.</p><div class="sw-comp-notice-actions"><button class="sw-comp-notice-btn-primary" type="button" onclick="dismissStewardshipCompNotice(); switchTab('settings')">Review Parish tier</button><button class="sw-comp-notice-btn-secondary" type="button" onclick="dismissStewardshipCompNotice()">Remind me later</button></div></div>`;
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('sw-comp-notice-overlay--visible'));
}
function dismissStewardshipCompNotice() {
  const overlay = document.getElementById('stewardshipCompNoticeOverlay');
  if (!overlay) return;
  overlay.classList.remove('sw-comp-notice-overlay--visible');
  setTimeout(() => overlay.remove(), 200);
}
function renderStewardshipUnavailableForTier() {
  const statusEl = document.getElementById('stewardshipStatusLabel');
  const planPane = document.getElementById('stewardshipPlanPane');
  const metricPane = document.getElementById('givingMetricsPane');
  const finPane = document.getElementById('stewardshipFinancialsPane');
  const healthPane = document.getElementById('stewardshipHealthScorePane');
  const concentrationPane = document.getElementById('stewardshipConcentrationPane');
  const recurringPane = document.getElementById('stewardshipRecurringPane');
  const manualIncomePane = document.getElementById('stewardshipManualIncomePane');
  if (statusEl) {
    statusEl.textContent = 'Parish tier';
    statusEl.className = 'sw-suite-status-label sw-suite-status--upsell';
  }
  if (planPane) {
    planPane.innerHTML = `<div class="sw-upsell-row-inner"><div class="sw-upsell-row-copy"><strong>Stewardship Health · Give +</strong><p>Upgrade to Stewardship or Parish to use pledge reports, donor insights, and Stewardship Health.</p></div><div class="sw-upsell-row-actions"><button class="sw-subscribe-btn" type="button" onclick="switchTab('settings')">Review tier settings</button></div></div>`;
  }
  const locked =
    '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Included with Stewardship and Parish</div></div><div class="sw-tool-locked-badge">Stewardship required</div></div>';
  if (metricPane) metricPane.innerHTML = locked;
  if (finPane) finPane.innerHTML = locked;
  if (healthPane) healthPane.innerHTML = locked;
  if (concentrationPane) concentrationPane.innerHTML = locked;
  if (recurringPane) recurringPane.innerHTML = locked;
  if (manualIncomePane) manualIncomePane.innerHTML = locked;
  for (const id of ['stewardshipDistributionPane', 'stewardshipRetentionPane']) {
    const pane = document.getElementById(id);
    if (pane) pane.innerHTML = locked;
  }
}
function renderStewardshipPanel() {
  const statusEl = document.getElementById('stewardshipStatusLabel');
  const planPane = document.getElementById('stewardshipPlanPane');
  if (!planPane) return;
  const sw = stewardshipState.stewardship || {};
  const isActive = sw.active || ['active', 'trialing', 'comped'].includes(sw.status);
  const isTrialing = sw.status === 'trialing';
  const isComped = sw.status === 'comped' && sw.comp;
  if (statusEl) {
    statusEl.textContent = isActive
      ? sw.includedInParishTier
        ? 'Included in Parish tier'
        : isComped
          ? 'Free — Founding Parish'
          : isTrialing
            ? 'Trial active'
            : 'Active'
      : 'Parish tier';
    statusEl.className = 'sw-suite-status-label ' + (isActive ? 'sw-suite-status--active' : 'sw-suite-status--upsell');
  }
  updateStewardshipBadges(isParishPlusActive(), { renderPanel: false });
  if (isActive) {
    renderStewardshipActiveState(planPane, sw, isTrialing);
  } else {
    renderStewardshipUpsellState(planPane);
  }
}
function renderStewardshipActiveState(planPane, sw, isTrialing) {
  const isComped = sw.status === 'comped' && sw.comp;
  const expiresLabel =
    isComped && sw.comp.expiresAt
      ? new Date(sw.comp.expiresAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : '';
  planPane.innerHTML =
    '<div class="sw-plan-row-inner"><div class="sw-plan-row-copy"><span class="sw-plan-badge">' +
    (sw.includedInParishTier ? 'Included' : isComped ? 'Free Year' : isTrialing ? 'Trial' : 'Active') +
    '</span><span class="sw-plan-name">Stewardship</span><span class="sw-plan-parish">' +
    escapeHtml(currentParish?.parishName || '') +
    '</span>' +
    (isComped
      ? '<span class="sw-plan-parish" style="opacity:.75;">Founding parish — free through ' +
        escapeHtml(expiresLabel) +
        '</span>'
      : '') +
    '</div>' +
    (sw.includedInParishTier || isComped
      ? ''
      : '<button class="sw-manage-btn" type="button" onclick="openStewardshipBilling(this)">Manage billing</button>') +
    '</div>';
  const finActions = document.getElementById('financialsHeaderActions');
  if (finActions) finActions.hidden = false;
}
function renderStewardshipUpsellState(planPane) {
  planPane.innerHTML = `<div class="sw-upsell-row-inner"><div class="sw-upsell-row-copy"><strong>Stewardship Health · Give +</strong><p>Stewardship reports, pledge context, and giving-health insights are included with Give + and Parish.</p></div><div class="sw-upsell-row-actions"><button class="sw-subscribe-btn" type="button" onclick="switchTab('settings')">Review tier settings</button></div></div>`;
  const metricPane = document.getElementById('givingMetricsPane');
  if (metricPane) {
    metricPane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Pledge vs. actual fulfillment</div><div><span>✓</span> Fund breakdown &amp; share</div><div><span>✓</span> Run-rate projection</div><div><span>✓</span> Year-over-year comparison</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
  const finPane = document.getElementById('stewardshipFinancialsPane');
  if (finPane) {
    finPane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Income &amp; expense by fiscal year</div><div><span>✓</span> Restricted fund ledger</div><div><span>✓</span> Net surplus / deficit tracking</div><div><span>✓</span> Year-end stewardship records</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
  const healthPane = document.getElementById('stewardshipHealthScorePane');
  if (healthPane) {
    healthPane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> One composite score from six giving signals</div><div><span>✓</span> Pledge fulfillment, retention, and concentration risk at a glance</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
  for (const id of ['stewardshipDistributionPane', 'stewardshipRetentionPane']) {
    const pane = document.getElementById(id);
    if (pane)
      pane.innerHTML =
        '<div class="sw-tool-locked"><div class="sw-tool-locked-badge">Subscribe to unlock Giving intelligence</div></div>';
  }
  const concentrationPane = document.getElementById('stewardshipConcentrationPane');
  if (concentrationPane) {
    concentrationPane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Top 5 / top 10 household giving concentration</div><div><span>✓</span> No individual donor identities shown</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
  const recurringPane = document.getElementById('stewardshipRecurringPane');
  if (recurringPane) {
    recurringPane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Recurring donors, MRR, and average gift</div><div><span>✓</span> Failed payments and canceled gifts</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
  const manualIncomePane = document.getElementById('stewardshipManualIncomePane');
  if (manualIncomePane) {
    manualIncomePane.innerHTML =
      '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Log weekly cash &amp; check totals</div><div><span>✓</span> Add contributions from Tithe.ly, PayPal, and other giving platforms</div></div><div class="sw-tool-locked-badge">Subscribe to unlock</div></div>';
  }
}
async function startStewardshipSubscription(plan, btn) {
  if (!currentParish) {
    setStatus('Load a parish first.', 'error');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.classList.add('loading');
  }
  try {
    const res = await fetch(stewardshipApi('/subscribe'), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to start Stewardship checkout.');
    if (data.checkoutUrl) window.location.href = data.checkoutUrl;
  } catch (err) {
    setStatus(err.message, 'error');
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  }
}
async function openStewardshipBilling(btn) {
  if (!currentParish) {
    setStatus('Load a parish first.', 'error');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.classList.add('loading');
  }
  try {
    const res = await fetch(stewardshipApi('/billing-portal'), { method: 'POST', headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to open Stewardship billing.');
    if (data.portalUrl) window.location.href = data.portalUrl;
  } catch (err) {
    setStatus(err.message, 'error');
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  }
}
function selectParishReportingTool(button, focus = true) {
  if (!parishReportingAvailable()) return;
  const workspace = document.getElementById('tab-accounting-reports');
  const panel = document.getElementById(button.getAttribute('aria-controls') || '');
  if (!workspace?.contains(panel) || !panel) return;
  workspace.querySelectorAll('.acct-workspace-tool-list [aria-controls]').forEach((item) => {
    const target = document.getElementById(item.getAttribute('aria-controls') || '');
    const selected = item === button;
    item.setAttribute('aria-expanded', String(selected));
    if (target) target.hidden = !selected;
  });
  if (panel.id === 'parish-report-diocesan' && !document.getElementById('diocesanStatisticsPane'))
    void loadDiocesanStatisticsPreview();
  if (panel.id === 'parish-report-attendance' && !document.getElementById('stewardshipAttendancePane'))
    void loadStewardshipAttendancePanel();
  if (panel.id === 'parish-report-monthly') void loadStewardshipMonthlyFinancialPreview();
  if (panel.id === 'parish-report-giving') void loadGivingPledgesReport();
  if (panel.id === 'parish-report-planning') {
    if (!stewardshipState.loaded) void prefetchStewardshipBadge();
    renderParishPlusMeetingsPane(document.getElementById('parishPlusMeetingsPane'), isParishPlusActive());
  }
  if (focus) {
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }
}
function mountParishReportingWorkspace(workspace) {
  if (workspace.querySelector('.parish-report-launchers')) return;
  workspace.innerHTML = `
        <div class="acct-reports-workspace parish-reports-workspace">
          <header class="acct-reports-workspace-header parish-reports-header">
            <div>
              <h2>Reports &amp; Stats</h2>
              <p>Diocesan statistics, monthly financials, Sunday attendance, and annual meeting planning.</p>
            </div>
            <div class="parish-reports-header-actions">
              <button type="button" class="btn" id="parishReportsAccounting" onclick="switchTab('accounting-reports-books')" hidden>Accounting reports <span aria-hidden="true">→</span></button>
            </div>
          </header>
          <ul class="acct-workspace-tool-list parish-report-launchers" aria-label="Parish reporting tools">
              <li>
                <button type="button" aria-expanded="false" aria-controls="parish-report-attendance" onclick="selectParishReportingTool(this)">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 17h4l3-6 4 3 5-7h2M3 21h18M3 3v18"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Attendance tracking</strong><small>Record Sunday headcounts and review attendance trends.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li id="parishReportsCouncil" hidden>
                <button type="button" onclick="switchTab('accounting-reports-council')">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 9h16M10 9v10m3-6h4m-4 3h4"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Council Financial Packet</strong><small>Prepare the treasurer’s financial packet for council.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li id="parishReportsMonthly">
                <button type="button" aria-expanded="false" aria-controls="parish-report-monthly" onclick="selectParishReportingTool(this)">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM4 9h16M10 9v11M7 13h.01m6-.01h4M7 17h.01m6-.01h4"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Monthly Financial Summary</strong><small>Review the figures for a month and open a printable report.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li>
                <button type="button" aria-expanded="false" aria-controls="parish-report-giving" onclick="selectParishReportingTool(this)">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 20h18M6 16v-4m6 4V8m6 8V4"/><path d="m5 7 4-3 4 1 5-3"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Giving &amp; Pledges</strong><small>See pledge progress and giving by fund.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li id="parishReportsCongregation" hidden>
                <button type="button" onclick="switchTab('accounting-reports-congregation')">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3h14v18H5zM8 8h8M8 12h8M8 16h5"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Congregation Finance Summary</strong><small>A one-page PDF for the parish bulletin board.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li>
                <button type="button" aria-expanded="false" aria-controls="parish-report-diocesan" onclick="selectParishReportingTool(this)">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 17v-3m4 3v-6m4 6v-4"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Parish statistics</strong><small>Prepare diocesan statistics and download the annual PDF.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
              <li>
                <button type="button" aria-expanded="false" aria-controls="parish-report-planning" onclick="selectParishReportingTool(this)">
                  <span class="parish-report-launcher-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v12H3zM7 12h10m-10 4h7"/></svg></span>
                  <span class="parish-report-launcher-copy"><strong>Annual Meeting Workspace</strong><small>Create and export annual meeting packets.</small></span><b aria-hidden="true">→</b>
                </button>
              </li>
          </ul>
          <section id="parish-report-diocesan" class="parish-report-panel" aria-label="Parish statistics" tabindex="-1" hidden>
            <div id="diocesanStatisticsMount"></div>
          </section>
          <section id="parish-report-giving" class="parish-report-panel giving-pledge-panel" aria-labelledby="givingPledgesHeading" tabindex="-1" hidden>
            <div class="giving-pledge-header">
              <h3 id="givingPledgesHeading">Giving &amp; Pledges</h3>
              <div class="giving-pledge-actions">
                <label>Report period<select id="givingPledgesFrequency" onchange="loadGivingPledgesReport()"><option value="annual">Annual</option><option value="monthly">Monthly</option></select></label>
                <label>Report year<select id="givingPledgesYear" onchange="loadGivingPledgesReport()"></select></label>
                <label hidden>Report month<input type="month" id="givingPledgesMonth" onchange="loadGivingPledgesReport()"></label>
                <button type="button" class="btn" id="givingPledgesDownload" onclick="downloadGivingPledgesPdf(this)" disabled>Download PDF</button>
                <button type="button" class="btn" id="givingPledgesPrint" onclick="window.print()" disabled>Print</button>
              </div>
            </div>
            <p id="givingPledgesDownloadStatus" class="giving-pledge-download-status" role="status"></p>
            <div id="givingPledgesReport"></div>
          </section>
          <section id="parish-report-monthly" class="parish-report-panel" aria-labelledby="parishMonthlyReportHeading" tabindex="-1" hidden>
            <div class="sw-suite-tool-card sw-tool-financials-featured">
              <h3 class="sw-tool-card-title" id="parishMonthlyReportHeading">Monthly Financial Summary</h3>
              <div class="parish-monthly-report-actions">
                <label>Report month <input type="month" id="financialReportMonth" min="2000-01" max="2100-12" onchange="setStewardshipReportMonth(this.value);loadStewardshipMonthlyFinancialPreview()"></label>
                <button class="sw-report-generate-btn" type="button" onclick="openStewardshipMonthlyFinancialReport()">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 1.5h6l3 3v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1z"/><path d="M10 1.5V4.5h3"/><path d="M5 11.5l2-2 1.5 1.5L11.5 8"/></svg>
                Open printable report
                </button>
              </div>
              <p id="monthlyFinancialReportStatus" class="sw-tool-loading" role="status" hidden></p>
              <button type="button" class="sw-action-btn" id="monthlyFinancialReportRetry" onclick="loadStewardshipMonthlyFinancialPreview()" hidden>Try again</button>
              <div id="monthlyFinancialReportPreview"></div>
            </div>
          </section>
          <section id="parish-report-attendance" class="parish-report-panel" aria-label="Attendance tracking" tabindex="-1" hidden>
            <div id="stewardshipAttendanceMount"></div>
          </section>
          <section id="parish-report-planning" class="parish-report-panel" aria-label="Annual Meeting Workspace" tabindex="-1" hidden>
            <div class="sw-suite-tool-card sw-tool-financials-featured sw-tool-meeting-packets-featured">
            <div class="sw-tool-card-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </div>
            <div class="sw-tool-card-header-row sw-meeting-packets-header">
            <div class="sw-meeting-packets-title-group">
            <span class="sw-meeting-packets-kicker">Annual planning workspace</span>
            <strong class="sw-tool-card-title">Annual Meeting Packets</strong>
            </div>
            <span class="pdx-pp-card-state soon" id="parishPlusPacketsState">—</span>
            </div>
            <p class="sw-tool-card-desc">Agenda, clergy reports, treasurer notes, nominees, resolutions, and a print-ready PDF packet.</p>
            <div class="sw-tool-card-body" id="parishPlusMeetingsPane"><p class="sw-tool-loading">Loading…</p></div>
            </div>
            <section class="section-card sw-suite-editor-card" id="stewardshipEditorCard" hidden>
            <div class="section-header">
            <div class="section-title">
            <div class="section-title-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </div>
            <span id="stewardshipEditorTitle">Annual Meeting Packet</span>
            </div>
            <button class="btn btn-ghost btn-sm" type="button" onclick="closeStewardshipEditor()">Close</button>
            </div>
            <div class="section-body stewardship-editor-body" id="stewardshipEditorPane"></div>
            </section>
          </section>
        </div>
  `;
  const monthly = workspace.querySelector('#parishReportsMonthly');
  if (monthly) monthly.hidden = accountingReportsAvailable();
  workspace
    .querySelectorAll('#parishReportsAccounting, #parishReportsCouncil, #parishReportsCongregation')
    .forEach((entry) => {
      entry.hidden = !accountingReportsAvailable();
    });
}
function loadParishReporting() {
  const workspace = document.getElementById('tab-accounting-reports');
  if (!workspace || !parishReportingAvailable()) return;
  mountParishReportingWorkspace(workspace);
  setStewardshipReportMonth();
  const initial = workspace.querySelector('[aria-controls="parish-report-attendance"]');
  if (initial) selectParishReportingTool(initial, false);
}
window.ParishFeatureRegistry.register('stewardship', {
  load: (entry) => (entry === 'reports' ? loadParishReporting() : loadStewardshipPanel(entry === true)),
  refresh: () => loadStewardshipPanel(true),
  getStatus: () => stewardshipState.stewardship,
  invalidate: () => {
    stewardshipState.loaded = false;
  },
  renderMeetings: (active) => renderParishPlusMeetingsPane(document.getElementById('parishPlusMeetingsPane'), active),
  prefetch: prefetchStewardshipBadge,
});
