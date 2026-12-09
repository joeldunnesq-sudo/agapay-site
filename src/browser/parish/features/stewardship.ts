'use strict';

/* global moduleIncluded, currentParish, syncDashboardPaywall,
  renderParishPlusMeetingsPane, authHeaders, updateStewardshipBadges, loadStewardshipHealthScorePanel,
  loadGivingMetricsPanel, loadFinancialSnapshotsPanel, loadDonorConcentrationPanel,
  loadRecurringGivingPanel, loadGivingIntelligencePanels, loadStewardshipAttendancePanel,
  loadDiocesanStatisticsPreview, escapeHtml, setStewardshipReportMonth */
/* exported selectParishReportingTool */

// Stewardship workspace and its plan status.
// Shared navigation and entitlement decisions remain in the core.
// Read shared parish identity and authentication only when actions run.
let stewardshipState: StewardshipWorkspaceState = {
  loaded: false,
  stewardship: null,
  meetings: [],
  selectedMeeting: null,
};

async function loadStewardshipPanel(force = false) {
  const status = document.getElementById('stewardshipStatusLabel') as HTMLElement;
  const planPane = document.getElementById('stewardshipPlanPane') as HTMLElement;
  if (!planPane) return;
  if (!currentParish) {
    if (status) status.textContent = 'Not loaded';
    return;
  }
  const stewardshipLocked = !parishReportingAvailable();
  syncDashboardPaywall(
    document.getElementById('tab-stewardship') as HTMLElement,
    'stewardship',
    'Stewardship',
    stewardshipLocked
  );
  if (stewardshipLocked) {
    renderStewardshipUnavailableForTier();
    return;
  }
  if (stewardshipState.loaded && !force) {
    renderStewardshipPanel();
    renderParishPlusMeetingsPane(
      document.getElementById('parishPlusMeetingsPane') as HTMLElement,
      moduleIncluded('annualMeetingPackets')
    );
    // Always reload metrics/financials when switching to the tab
    loadStewardshipEssentialPanels();
    return;
  }
  if (status) status.textContent = 'Loading…';
  try {
    const res = await fetch(stewardshipApi(), { headers: authHeaders() });
    const data = (await res.json().catch(() => ({}))) as StewardshipWorkspaceResponse;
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
  updateStewardshipBadges({ renderPanel: false });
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
    const data = (await res.json().catch(() => ({}))) as StewardshipWorkspaceResponse;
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
    updateStewardshipBadges({ renderPanel: false });
  } catch {
    /* silent — badge stays gold */
  }
}

function renderStewardshipUnavailableForTier() {
  const statusEl = document.getElementById('stewardshipStatusLabel') as HTMLElement;
  const planPane = document.getElementById('stewardshipPlanPane') as HTMLElement;
  const metricPane = document.getElementById('givingMetricsPane') as HTMLElement;
  const finPane = document.getElementById('stewardshipFinancialsPane') as HTMLElement;
  const healthPane = document.getElementById('stewardshipHealthScorePane') as HTMLElement;
  const concentrationPane = document.getElementById('stewardshipConcentrationPane') as HTMLElement;
  const recurringPane = document.getElementById('stewardshipRecurringPane') as HTMLElement;
  const manualIncomePane = document.getElementById('stewardshipManualIncomePane') as HTMLElement;
  if (statusEl) {
    statusEl.textContent = 'Give + required';
    statusEl.className = 'sw-suite-status-label sw-suite-status--upsell';
  }
  if (planPane) {
    planPane.innerHTML =
      '<div class="sw-upsell-row-inner">' +
      '<div class="sw-upsell-row-copy">' +
      '<strong>Stewardship Health · Give +</strong>' +
      '<p>Choose Give + or Parish to use pledge reports, donor insights, and Stewardship Health.</p>' +
      '</div>' +
      '<div class="sw-upsell-row-actions">' +
      '<button class="sw-subscribe-btn" type="button" onclick="switchTab(\'settings\')">Review tier settings</button>' +
      '</div>' +
      '</div>';
  }
  const locked =
    '<div class="sw-tool-locked"><div class="sw-tool-locked-items"><div><span>✓</span> Included with Give + and Parish</div></div><div class="sw-tool-locked-badge">Stewardship required</div></div>';
  if (metricPane) metricPane.innerHTML = locked;
  if (finPane) finPane.innerHTML = locked;
  if (healthPane) healthPane.innerHTML = locked;
  if (concentrationPane) concentrationPane.innerHTML = locked;
  if (recurringPane) recurringPane.innerHTML = locked;
  if (manualIncomePane) manualIncomePane.innerHTML = locked;
  for (const id of ['stewardshipDistributionPane', 'stewardshipRetentionPane']) {
    const pane = document.getElementById(id) as HTMLElement;
    if (pane) pane.innerHTML = locked;
  }
}

function renderStewardshipPanel() {
  const statusEl = document.getElementById('stewardshipStatusLabel') as HTMLElement;
  const planPane = document.getElementById('stewardshipPlanPane') as HTMLElement;
  if (!planPane) return;

  const isActive = moduleIncluded('stewardshipHealth');
  if (statusEl) {
    statusEl.textContent = isActive ? 'Included in your plan' : 'Give + required';
    statusEl.className = 'sw-suite-status-label ' + (isActive ? 'sw-suite-status--active' : 'sw-suite-status--upsell');
  }
  updateStewardshipBadges({ renderPanel: false });
  if (isActive) {
    planPane.innerHTML = `<div class="sw-plan-row-inner">
      <div class="sw-plan-row-copy"><span class="sw-plan-badge">Included</span>
      <span class="sw-plan-name">Stewardship Health</span>
      <span class="sw-plan-parish">${escapeHtml(currentParish?.parishName || '')}</span></div>
      <button class="sw-manage-btn" type="button" onclick="switchTab('settings');selectParishSettings('billing')">Plan &amp; billing</button>
    </div>`;
    const finActions = document.getElementById('financialsHeaderActions');
    if (finActions) finActions.hidden = false;
  } else {
    renderStewardshipUpsellState(planPane);
  }
}

function renderStewardshipUpsellState(planPane: HTMLElement) {
  // ── Plan row — subscribe CTA ───────────────────────────────────────────
  planPane.innerHTML =
    '<div class="sw-upsell-row-inner">' +
    '<div class="sw-upsell-row-copy">' +
    '<strong>Stewardship Health · Give +</strong>' +
    '<p>Stewardship reports, pledge context, and giving-health insights are included with Give + and Parish.</p>' +
    '</div>' +
    '<div class="sw-upsell-row-actions">' +
    '<button class="sw-subscribe-btn" type="button" onclick="switchTab(\'settings\')">Review tier settings</button>' +
    '</div>' +
    '</div>';

  // ── Giving metrics tool card — locked ─────────────────────────────────
  const metricPane = document.getElementById('givingMetricsPane') as HTMLElement;
  if (metricPane) {
    metricPane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> Pledge vs. actual fulfillment</div>' +
      '<div><span>✓</span> Fund breakdown &amp; share</div>' +
      '<div><span>✓</span> Run-rate projection</div>' +
      '<div><span>✓</span> Year-over-year comparison</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }

  // ── Financials tool card — locked ──────────────────────────────────────
  const finPane = document.getElementById('stewardshipFinancialsPane') as HTMLElement;
  if (finPane) {
    finPane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> Income &amp; expense by fiscal year</div>' +
      '<div><span>✓</span> Restricted fund ledger</div>' +
      '<div><span>✓</span> Net surplus / deficit tracking</div>' +
      '<div><span>✓</span> Year-end stewardship records</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }

  // ── Health Score tool card — locked ─────────────────────────────────────
  const healthPane = document.getElementById('stewardshipHealthScorePane') as HTMLElement;
  if (healthPane) {
    healthPane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> One composite score from six giving signals</div>' +
      '<div><span>✓</span> Pledge fulfillment, retention, and concentration risk at a glance</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }

  // ── Concentration Risk tool card — locked ───────────────────────────────
  for (const id of ['stewardshipDistributionPane', 'stewardshipRetentionPane']) {
    const pane = document.getElementById(id) as HTMLElement;
    if (pane)
      pane.innerHTML =
        '<div class="sw-tool-locked"><div class="sw-tool-locked-badge">Subscribe to unlock Giving intelligence</div></div>';
  }
  const concentrationPane = document.getElementById('stewardshipConcentrationPane') as HTMLElement;
  if (concentrationPane) {
    concentrationPane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> Top 5 / top 10 household giving concentration</div>' +
      '<div><span>✓</span> No individual donor identities shown</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }

  // ── Recurring Giving Health tool card — locked ──────────────────────────
  const recurringPane = document.getElementById('stewardshipRecurringPane') as HTMLElement;
  if (recurringPane) {
    recurringPane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> Recurring donors, MRR, and average gift</div>' +
      '<div><span>✓</span> Failed payments and canceled gifts</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }

  // ── Outside-AGAPAY contribution intake — locked ─────────────────────────
  const manualIncomePane = document.getElementById('stewardshipManualIncomePane') as HTMLElement;
  if (manualIncomePane) {
    manualIncomePane.innerHTML =
      '<div class="sw-tool-locked">' +
      '<div class="sw-tool-locked-items">' +
      '<div><span>✓</span> Log weekly cash &amp; check totals</div>' +
      '<div><span>✓</span> Add contributions from Tithe.ly, PayPal, and other giving platforms</div>' +
      '</div>' +
      '<div class="sw-tool-locked-badge">Subscribe to unlock</div>' +
      '</div>';
  }
}

function selectParishReportingTool(button: HTMLButtonElement, focus = true) {
  const workspace = document.getElementById('tab-accounting-reports');
  const panel = document.getElementById(button.getAttribute('aria-controls') || '');
  if (!workspace?.contains(panel) || !panel || button.closest('[hidden]') || button.hidden) return;
  const entry = panel.dataset.parishAccountingReport;
  if (entry ? !accountingReportsAvailable() : !parishReportingAvailable()) return;
  if (focus && !entry) {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab')?.startsWith('accounting-reports-')) {
      url.searchParams.set('tab', 'accounting-reports');
      history.pushState(null, '', url);
    }
  }
  workspace
    .querySelectorAll<HTMLButtonElement>('.parish-report-launchers [aria-controls], #parishReportsAccounting')
    .forEach((item) => {
      const target = document.getElementById(item.getAttribute('aria-controls') || '');
      const selected = item === button;
      item.setAttribute('aria-expanded', String(selected));
      if (target) {
        target.hidden = !selected;
        if (!selected && target.dataset.parishAccountingReport) target.replaceChildren();
      }
    });

  if (panel.id === 'parish-report-diocesan' && !document.getElementById('diocesanStatisticsPane'))
    void loadDiocesanStatisticsPreview();
  if (panel.id === 'parish-report-attendance' && !document.getElementById('stewardshipAttendancePane'))
    void loadStewardshipAttendancePanel();
  if (panel.id === 'parish-report-monthly') void loadStewardshipMonthlyFinancialPreview();
  if (panel.id === 'parish-report-giving') void loadGivingPledgesReport();
  if (panel.id === 'parish-report-planning') {
    if (!stewardshipState.loaded) void prefetchStewardshipBadge();
    renderParishPlusMeetingsPane(
      document.getElementById('parishPlusMeetingsPane'),
      moduleIncluded('annualMeetingPackets')
    );
  }
  if (focus) {
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }
  if (entry) return window.ParishFeatureRegistry.get('accounting')?.load('report-' + entry);
}

function mountParishReportingWorkspace(workspace: HTMLElement) {
  if (workspace.querySelector('.parish-report-launchers')) return;
  workspace.innerHTML = `
        <div class="acct-reports-workspace parish-reports-workspace">
          <header class="acct-reports-workspace-header parish-reports-header">
            <div>
              <h2>Reports &amp; Stats</h2>
              <p>Diocesan statistics, monthly financials, Sunday attendance, and annual meeting planning.</p>
            </div>
            <div class="parish-reports-header-actions">
              <button type="button" class="btn" id="parishReportsAccounting" aria-expanded="false" aria-controls="parish-report-books" onclick="switchTab('accounting-reports-books')" hidden>Accounting reports <span aria-hidden="true">→</span></button>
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
                <button type="button" aria-expanded="false" aria-controls="parish-report-council" onclick="switchTab('accounting-reports-council')">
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
                <button type="button" aria-expanded="false" aria-controls="parish-report-congregation" onclick="switchTab('accounting-reports-congregation')">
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
          <section id="parish-report-books" class="parish-report-panel" data-parish-accounting-report="reports" aria-label="Accounting reports" tabindex="-1" hidden></section>
          <section id="parish-report-council" class="parish-report-panel" data-parish-accounting-report="council" aria-label="Council Financial Packet" tabindex="-1" hidden></section>
          <section id="parish-report-congregation" class="parish-report-panel" data-parish-accounting-report="congregation" aria-label="Congregation Finance Summary" tabindex="-1" hidden></section>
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
}

function loadParishReporting(route: string) {
  const workspace = document.getElementById('tab-accounting-reports');
  if (!workspace) return;
  mountParishReportingWorkspace(workspace);
  const parishReports = parishReportingAvailable();
  const accountingReports = accountingReportsAvailable();
  for (const button of workspace.querySelectorAll<HTMLButtonElement>(
    '.parish-report-launchers button[aria-controls]'
  )) {
    const panel = document.getElementById(button.getAttribute('aria-controls') || '');
    const entry = button.closest('li');
    if (entry)
      entry.hidden = panel?.dataset.parishAccountingReport
        ? !accountingReports
        : !parishReports || (entry.id === 'parishReportsMonthly' && accountingReports);
  }
  const books = workspace.querySelector<HTMLButtonElement>('#parishReportsAccounting');
  if (books) books.hidden = !accountingReports;
  setStewardshipReportMonth();
  const selected =
    {
      'accounting-reports-books': 'books',
      'accounting-reports-council': 'council',
      'accounting-reports-congregation': 'congregation',
    }[route] || (parishReports ? 'attendance' : 'books');
  const button = workspace.querySelector<HTMLButtonElement>(`[aria-controls="parish-report-${selected}"]`);
  if (button) return selectParishReportingTool(button, false);
}

window.ParishFeatureRegistry.register('stewardship', {
  load: (entry) =>
    typeof entry === 'string' && entry.startsWith('accounting-reports')
      ? loadParishReporting(entry)
      : loadStewardshipPanel(entry === true),
  refresh: () => loadStewardshipPanel(true),
  getStatus: () => stewardshipState.stewardship,
  invalidate: () => {
    stewardshipState.loaded = false;
  },
  renderMeetings: (active: boolean) =>
    renderParishPlusMeetingsPane(document.getElementById('parishPlusMeetingsPane') as HTMLElement, active),
  prefetch: prefetchStewardshipBadge,
});
