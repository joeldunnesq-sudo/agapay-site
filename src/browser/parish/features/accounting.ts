'use strict';

// Parish dashboard accounting: accounting.
// Classic script; preserve global names used by the dashboard and inline actions.

type AccountingReportPage = 'reports' | 'council' | 'congregation';

let accountingReportPage: AccountingReportPage | undefined;

function accountingReportPane() {
  return accountingReportPage && activeTab === 'accounting-reports'
    ? document.querySelector<HTMLElement>(`[data-parish-accounting-report="${accountingReportPage}"]:not([hidden])`)
    : null;
}

function accountingOutputPane() {
  return accountingReportPage ? accountingReportPane() : document.getElementById('accountingPane');
}

let accountingView = 'overview';
let accountingOverviewSummaries: AccountingOverviewSummaries = { loading: false, loadedAt: '', errors: {} };
let accountingOverviewFinancials: Record<string, AccountingReport> = {};
let accountingWorkspaceParishId = '';

let accountingReportView = 'library';

let accountingCustomReport: AccountingReport | null = null;

let accountingDepthComparative = true;

let accountingData: AccountingWorkspaceData = {
  setup: null,
  journals: [],
  ledger: [],
  reports: {},
  accounts: [],
  accountCatalog: [],
  funds: [],
  bankAccounts: [],
  payables: null,
  budgets: null,
  banking: null,
  integrations: null,
  close: null,
  adjustments: null,
  governance: null,
  tier: '',
};

let accountingBankPreview: AccountingBankPreview | null = null;

let accountingFundCatalog: AccountingFund[] | null = null;

let accountingShowInactiveFunds = false;

let accountingFundAccountSections = new Set(['net_asset']);

let accountingExpenseAccountEditor: Partial<AccountingAccount> | null = null;

let accountingVendorLifecycleConfirm: AccountingLifecycleAction | null = null;

let accountingAccountLifecycleConfirm: AccountingLifecycleAction | null = null;

let accountingLifecycleMessage: { type: string; id: string; text: string } | null = null;

let accountingReconciliationView = 'accounts';

let accountingCloseDetail: AccountingCloseSession | null = null;

let accountingJournalEditor: AccountingJournalDraft | null = null;

let accountingLedgerNewestFirst = false;

let accountingLedgerAccountNumber = '';

let accountingLedgerSearch = '';

let accountingRegisterEntryMode = 'transaction';

let accountingRecurringEditor: AccountingRecurring | null = null;

let accountingPayablesView = 'bills';

let accountingBudgetReport: AccountingBudgetVariance | null = null;

let accountingBudgetEditor: AccountingBudgetEditor | null = null;

let accountingMigration: AccountingMigrationState = {
  active: false,
  session: null,
  sessions: [],
  step: 'source',
  previews: {},
  advanced: false,
};

let accountingExperienceMode = 'treasurer';

let accountingSimpleIncomeMessage = '';

let accountingSimpleEntryMode = 'income';

let accountingInKindGiftMessage = '';

try {
  if (sessionStorage.getItem('agapay.accountingExperienceMode') === 'accountant')
    accountingExperienceMode = 'accountant';
} catch {}

const ACCOUNTING_SIMPLE_REVENUE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  acct_4000: 'Stewardship & Tithes',
  acct_4010: 'General Donations',
  acct_4030: 'Candle Offerings',
  acct_4040: 'Commemorations',
  acct_4300: 'Bookstore Sales',
});

function accountingAccessApi(path = '') {
  return currentParish?.parishId
    ? `/api/parish/dashboard/${encodeURIComponent(currentParish.parishId)}/accounting-access${path}`
    : '';
}

async function accountingAccessRequest(path: string, body?: unknown) {
  const response = await fetch(accountingAccessApi(path), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const payload = (await response.json().catch(() => ({}))) as AccountingAccessResponse;
  if (!response.ok) throw new Error(payload.error || 'Unable to update Accounting access.');
  return payload;
}

async function renderAccountingAccess(message = '') {
  const pane = document.getElementById('accountingPane');
  if (!pane) return;
  pane.dataset.loaded = 'locked';
  accountingHomeTask = '';
  accountingView = 'overview';
  accountingData.payables = null;
  accountingData.close = null;
  accountingCloseDetail = null;
  accountingCloseTaskCode = '';
  syncAccountingHomeTask();
  try {
    const response = await fetch(accountingAccessApi('/profiles'), { headers: authHeaders() });
    const payload = (await response.json().catch(() => ({}))) as AccountingAccessResponse;
    if (!response.ok) throw new Error(payload.error || 'The parish session has expired.');
    if (payload.accounting && !payload.accounting.ready) {
      renderAccountingReadiness(payload.accounting, pane);
      return;
    }
    const profiles = payload.profiles || [];
    pane.innerHTML = profiles.length
      ? `<section class="acct-access-card"><span class="acct-kicker">Protected financial workspace</span><h2>Who is using Accounting?</h2><p>Select your named profile and enter your six-digit PIN. This lets AGAPAY preserve a reliable audit trail without changing the parish’s main login.</p>${message ? `<div class="acct-access-message">${escapeHtml(message)}</div>` : ''}<form onsubmit="verifyAccountingStaff(event)"><label>Staff profile<select name="profileId" required>${profiles.map((profile) => `<option value="${escapeAttr(profile.id)}">${escapeHtml(profile.displayName)} · ${escapeHtml(profile.roleTemplate.replaceAll('_', ' '))}</option>`).join('')}</select></label><label>Accounting PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required placeholder="Six digits"></label><button class="acct-primary">Open Accounting</button><span class="acct-form-status"></span></form></section>`
      : `<section class="acct-access-card"><span class="acct-kicker">Accounting activation</span><h2>Create the first financial administrator</h2><p>The parish login remains unchanged. This named profile identifies the person working in Accounting and protects approvals, checks, and close activity with a separate six-digit PIN.</p>${message ? `<div class="acct-access-message">${escapeHtml(message)}</div>` : ''}<form onsubmit="bootstrapAccountingStaff(event)"><label>Your name<input name="displayName" maxlength="120" required autocomplete="name" placeholder="e.g. Photini Argyris"></label><label>Responsibility<select name="roleTemplate"><option value="treasurer">Treasurer</option><option value="rector">Rector</option><option value="bookkeeper">Bookkeeper</option></select></label><label>Create a six-digit PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="Six digits"></label><button class="acct-primary">Activate Accounting access</button><span class="acct-form-status"></span></form></section>`;
  } catch (error) {
    pane.innerHTML = `${accountingEmpty('Accounting access needs attention', (error as Error).message)}<button type="button" class="acct-primary" onclick="loadAccountingTab(true)">Retry Accounting access</button>`;
  }
}

async function bootstrapAccountingStaff(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement,
    status = form.querySelector<HTMLElement>('.acct-form-status')!;
  status.textContent = 'Creating profile…';
  try {
    const raw = Object.fromEntries(new FormData(form));
    const { profile } = await accountingAccessRequest('/bootstrap', raw);
    const payload = await accountingAccessRequest('/verify', { profileId: profile.id, pin: raw.pin });
    form.reset();
    sessionStorage.setItem(
      accountingStaffSessionKey(),
      JSON.stringify({ token: payload.token, expiresAt: payload.expiresAt, profile: payload.profile })
    );
    await loadAccountingTab(true);
  } catch (error) {
    status.textContent = (error as Error).message;
  }
}

async function verifyAccountingStaff(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement,
    status = form.querySelector<HTMLElement>('.acct-form-status')!;
  status.textContent = 'Verifying…';
  try {
    const payload = await accountingAccessRequest('/verify', Object.fromEntries(new FormData(form)));
    sessionStorage.setItem(
      accountingStaffSessionKey(),
      JSON.stringify({ token: payload.token, expiresAt: payload.expiresAt, profile: payload.profile })
    );
    const pane = document.getElementById('accountingPane');
    if (pane) pane.dataset.loaded = 'false';
    await loadAccountingTab(true);
  } catch (error) {
    status.textContent = (error as Error).message;
  }
}

async function addAccountingStaff(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement,
    status = form.querySelector<HTMLElement>('.acct-form-status')!;
  status.textContent = 'Adding profile…';
  try {
    await accountingAccessRequest('/profiles', Object.fromEntries(new FormData(form)));
    form.reset();
    status.textContent = 'Staff profile added.';
  } catch (error) {
    status.textContent = (error as Error).message;
  }
}

async function changeAccountingPin(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement,
    status = form.querySelector<HTMLElement>('.acct-form-status')!;
  try {
    await accountingAccessRequest('/pin', Object.fromEntries(new FormData(form)));
    form.reset();
    status.textContent = 'Your Accounting PIN has been changed.';
  } catch (error) {
    status.textContent = (error as Error).message;
  }
}

async function lockAccountingWorkspace() {
  const pane = document.getElementById('accountingPane');
  if (pane) pane.dataset.loaded = 'locked';
  accountingHomeTask = '';
  accountingView = 'overview';
  syncAccountingHomeTask();
  const session = accountingStaffSession();
  if (session) await accountingAccessRequest('/logout', { profileId: session.profile.id }).catch(() => {});
  sessionStorage.removeItem(accountingStaffSessionKey());
  await renderAccountingAccess('Accounting has been locked.');
}

function accountingApi(path = '') {
  return currentParish?.parishId
    ? `/api/parish/dashboard/${encodeURIComponent(currentParish.parishId)}/accounting${accountingReportPage ? '-reports' : ''}${path}`
    : '';
}

function accountingMoney(value: unknown) {
  const number = Number(value || 0);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    Number.isInteger(number) ? number / 100 : number
  );
}

function accountingDate(value: string | number | null | undefined) {
  if (!value) return '—';
  const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleDateString();
}

function accountingEmpty(title: unknown, copy: unknown) {
  return `<div class="acct-empty"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(copy)}</span></div>`;
}

// Giving uses the same fund restriction labels before Accounting is opened.
function restrictionLabel(value: string) {
  return (
    {
      unrestricted: 'Unrestricted',
      board_designated: 'Board designated',
      donor_restricted_temporary: 'Donor restricted · temporary',
      donor_restricted_permanent: 'Donor restricted · permanent',
    }[value] || value
  );
}

let accountingWorkspaceReady: Promise<void> | undefined;
let accountingWorkspaceLoadRequest = 0;
let requestedAccountingEntry: 'overview' | 'reports' | 'council' | 'congregation' | undefined;

function openRequestedAccountingEntry() {
  if (!requestedAccountingEntry || activeTab !== 'accounting') return false;
  const entry = requestedAccountingEntry;
  requestedAccountingEntry = undefined;
  if (entry === 'reports') openAccountingWorkspace('reports');
  else setAccountingView(entry);
  return true;
}

async function loadParishAccounting(force = false) {
  const reportPane = accountingReportPane();
  const pane = reportPane || document.getElementById('accountingPane');
  const parishId = currentParish?.parishId;
  if (!pane || !parishId) return;
  const request = ++accountingWorkspaceLoadRequest;
  const isCurrent = () =>
    request === accountingWorkspaceLoadRequest &&
    (reportPane ? accountingReportPane() === reportPane : activeTab === 'accounting') &&
    currentParish?.parishId === parishId;
  if (!accountingWorkspaceReady) {
    pane.innerHTML =
      '<p class="sw-tool-loading" role="status">' + (reportPane ? 'Loading report…' : 'Loading Accounting…') + '</p>';
    accountingWorkspaceReady = window.ParishFeatureRegistry.loadAssets('parish-accounting-workspace-assets')
      .then(() => {
        document
          .getElementById('tab-accounting')
          ?.querySelectorAll<HTMLElement>('.acct-suite-rail, .acct-experience-toggle, .acct-overview-section-nav')
          .forEach((control) => {
            control.inert = false;
          });
      })
      .catch((error: unknown) => {
        accountingWorkspaceReady = undefined;
        throw error;
      });
  }
  try {
    await accountingWorkspaceReady;
  } catch {
    if (isCurrent())
      pane.innerHTML =
        accountingEmpty(
          reportPane ? 'Report could not open' : 'Accounting could not open',
          'Try loading this page again.'
        ) + '<button type="button" class="acct-primary" onclick="loadParishAccounting(true)">Try again</button>';
    return;
  }
  if (!isCurrent()) return;
  if (reportPane && accountingReportPage) {
    await loadParishAccountingReport(reportPane, accountingReportPage, isCurrent);
    return;
  }
  if (
    !force &&
    pane.dataset.loaded === 'true' &&
    accountingWorkspaceParishId === parishId &&
    openRequestedAccountingEntry()
  )
    return;
  await loadAccountingTab(force, isCurrent);
}

async function loadParishAccountingReport(pane: HTMLElement, view: AccountingReportPage, isCurrent: () => boolean) {
  pane.innerHTML = '<p class="sw-tool-loading" role="status">Loading report…</p>';
  try {
    const setup = await accountingDeskRead<AccountingWorkspaceResponse>('/setup');
    if (!isCurrent()) return;
    accountingData = {
      setup: setup.overview,
      tier: setup.tier || '',
      accounts: [],
      accountCatalog: [],
      funds: [],
      ledger: [],
      reports: {},
      journals: [],
      bankAccounts: [],
      payables: null,
      budgets: null,
      banking: null,
      integrations: null,
      close: null,
      adjustments: null,
      governance: null,
    };
    accountingReportDateRange = null;
    accountingSelectedBudgetId = '';
    accountingAvailableBudgets = [];
    accountingTransactionDetail = null;
    accountingCustomReport = null;
    accountingReportView = 'library';
    accountingView = view;
    renderAccountingPane();
  } catch (error) {
    if (isCurrent())
      pane.innerHTML =
        accountingEmpty('Report unavailable', (error as Error).message) +
        '<button type="button" class="acct-primary" onclick="loadParishAccounting(true)">Try again</button>';
  }
}

function loadAccountingAssetTools() {
  return window.ParishFeatureRegistry.loadAssets('parish-accounting-fixed-asset-tools');
}

let accountingMigrationOpening = false;

async function openAccountingMigration() {
  if (accountingMigrationOpening) return;
  const parishId = currentParish?.parishId;
  const view = accountingView;
  accountingMigrationOpening = true;
  try {
    if (typeof openAccountingMigrationWizard !== 'function')
      await window.ParishFeatureRegistry.loadAssets('parish-accounting-migration-tools');
    if (currentParish?.parishId === parishId && accountingView === view && activeTab === 'accounting')
      await openAccountingMigrationWizard();
  } catch {
    setStatus('The migration wizard could not open. Try opening it again.', 'error');
  } finally {
    accountingMigrationOpening = false;
  }
}

async function openAccountingRecovery(button: HTMLButtonElement) {
  const parish = currentParish;
  if (!parish || button.disabled) return;
  button.disabled = true;
  try {
    await window.ParishFeatureRegistry.loadAssets('parish-recovery-assets');
    if (currentParish === parish && activeTab === 'accounting')
      window.ParishRecovery?.openAccounting({ parishId: parish.parishId, headers: authHeaders });
  } catch {
    setStatus('Backup and restore could not load. Select it again to retry.', 'error');
  } finally {
    button.disabled = false;
  }
}

Object.assign(window, { openAccountingRecovery });

window.ParishFeatureRegistry.register('accounting', {
  load: (entry) => {
    if (entry === 'report-reports' || entry === 'report-council' || entry === 'report-congregation') {
      accountingReportPage = String(entry).slice('report-'.length) as AccountingReportPage;
      accountingWorkspaceParishId = '';
      return loadParishAccounting(true);
    }
    if (accountingReportPage) {
      accountingReportPage = undefined;
      const pane = document.getElementById('accountingPane');
      if (pane) delete pane.dataset.loaded;
    }
    if (entry === 'reports' || entry === 'council' || entry === 'congregation') requestedAccountingEntry = entry;
    if (
      entry === 'overview' &&
      (requestedAccountingEntry === 'reports' ||
        requestedAccountingEntry === 'council' ||
        requestedAccountingEntry === 'congregation' ||
        accountingView === 'reports' ||
        accountingView === 'council' ||
        accountingView === 'congregation' ||
        (accountingView === 'workspace' && accountingSelectedWorkspace === 'reports'))
    )
      requestedAccountingEntry = entry;
    return loadParishAccounting(entry === true);
  },
  refresh: () => loadParishAccounting(true),
  activate: async () => {
    if (!currentParish?.accountingAvailable) return;
    const status = await accountingActivationStatus().catch(() => null);
    if (status && !status.completed) switchTab('accounting');
  },
});

let accountingSelectedWorkspace = '';

function openAccountingWorkspace(section: string | undefined) {
  if (!section || !accountingWorkspaceDefinition(section)) return;
  if (section === 'close' || section === 'commerce') return setAccountingView(section);
  accountingCloseTaskCode = '';
  accountingSelectedWorkspace = section;
  setAccountingView('workspace');
  if (accountingView === 'workspace') {
    const main = document.querySelector('.acct-suite-main');
    main?.scrollTo({ top: 0 });
    document.getElementById('accountingWorkspaceHeading')?.focus({ preventScroll: true });
  }
}
