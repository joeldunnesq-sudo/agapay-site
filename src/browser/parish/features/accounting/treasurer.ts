'use strict';

// Parish dashboard accounting: treasurer.
// Classic script; preserve global names used by the dashboard and inline actions.

function accountingSimpleRevenueOptions(selectedId = '') {
  const order = Object.keys(ACCOUNTING_SIMPLE_REVENUE_LABELS);
  return accountingData.accounts
    .filter((account) => account.category === 'revenue' && account.isActive !== false && !account.archivedAt)
    .sort((left, right) => {
      const leftIndex = order.indexOf(left.id),
        rightIndex = order.indexOf(right.id);
      if (leftIndex >= 0 || rightIndex >= 0)
        return (leftIndex < 0 ? order.length : leftIndex) - (rightIndex < 0 ? order.length : rightIndex);
      return String(left.name || '').localeCompare(String(right.name || ''));
    })
    .map(
      (account) =>
        `<option value="${escapeAttr(account.id)}" ${account.id === selectedId ? 'selected' : ''}>${escapeHtml(ACCOUNTING_SIMPLE_REVENUE_LABELS[account.id] || account.name)}</option>`
    )
    .join('');
}

function accountingSimpleFundOptions(selectedId = '') {
  return accountingData.funds
    .map(
      (fund) =>
        `<option value="${escapeAttr(fund.id)}" ${fund.id === selectedId ? 'selected' : ''}>${escapeHtml(fund.code)} · ${escapeHtml(fund.name)}</option>`
    )
    .join('');
}

function accountingSimpleIncomeForm() {
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  const banks = accountingData.bankAccounts || [];
  if (accountingData.bankAccountsUnavailable)
    return `<section class="acct-simple-income"><div><span class="acct-kicker">Record Income</span><h2>Unable to load bank accounts</h2><p>Reload Accounting to check which accounts can receive this deposit.</p></div><button class="acct-primary" onclick="loadAccountingTab(true)">Retry</button></section>`;
  if (!banks.length)
    return `<section class="acct-simple-income"><div><span class="acct-kicker">Record Income</span><h2>Set up your deposit account</h2><p>Add the parish bank account where the money was deposited. After you save it, you can record the deposit here.</p></div>${accountingBankAccountForm()}</section>`;
  const entryDate = accountingLocalDate();
  const bankOptions = banks
    .map(
      (bank) =>
        `<option value="${escapeAttr(bank.ledgerAccountId)}">${escapeHtml(bank.name)}${bank.maskedLast4 ? ` · •••• ${escapeHtml(bank.maskedLast4)}` : ''}</option>`
    )
    .join('');
  const bankSplitFields =
    banks.length > 1
      ? `<details class="acct-simple-income-details acct-deposit-bank-split">
          <summary class="acct-action-button">Split this check between two bank accounts</summary>
          <p>Use this if both bank statements show part of the check as a deposit. Enter the portion deposited into the second account. The rest goes to the first account. If you moved money later, record that movement as a transfer.</p>
          <div class="acct-simple-income-grid">
            <label>Second bank account<select name="secondDepositAccountId"><option value="">Use one bank account</option>${bankOptions}</select></label>
            <label>Amount deposited into the second account<input name="secondDepositAmount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00"></label>
          </div>
        </details>`
      : '';
  return `<section class="acct-simple-income">
    <div class="acct-simple-income-head">
      <div><span class="acct-kicker">Record Income</span><h2>Record a deposit</h2><p>Tell AGAPAY what happened. The complete ledger entry is created and posted for you.</p></div>
      <button type="button" class="acct-action-button" data-enable-income-splits onclick="enableAccountingIncomeSplits(this)">Split this deposit across funds</button>
    </div>
    <form onsubmit="submitAccountingSimpleIncome(event)">
      <div class="acct-simple-income-grid acct-simple-income-details">
        <label>Where did the money go?<select name="depositAccountId" required>${bankOptions}</select></label>
        <label>Date<input name="entryDate" type="date" required value="${entryDate}" aria-describedby="depositPostingPeriodStatus" onchange="updateAccountingDepositPeriod(this.form)"></label>
        <label class="wide">Description<input name="description" maxlength="240" required placeholder="Sunday offering, fundraiser deposit, or other detail"></label>
      </div>
      <div class="acct-deposit-period" data-accounting-deposit-period>${accountingDepositPeriod(entryDate)}</div>
      ${bankSplitFields}
      <div class="acct-income-split-total" hidden><label>Total deposit amount<input data-income-total type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" oninput="updateAccountingSplitDepositBalance(this.form)"></label><small>This must equal all allocations below.</small></div>
      <div class="acct-income-splits" data-income-splits>${accountingIncomeSplitRow({ fundId: defaultFund?.id || '' }, false)}</div>
      <div class="acct-income-split-actions" hidden>
        <button type="button" class="acct-add-line" onclick="addAccountingIncomeSplit(this)">+ Add another allocation</button>
        <button type="button" class="acct-link" onclick="disableAccountingIncomeSplits(this)">Use one allocation</button>
      </div>
      <div class="acct-balance acct-income-split-balance" hidden></div>
      <div class="acct-simple-income-foot"><span class="acct-form-status" role="status">${escapeHtml(accountingSimpleIncomeMessage)}</span><button class="acct-primary" data-income-submit>Record income</button></div>
    </form>
  </section>`;
}

function accountingDepositPeriod(date: string) {
  const period = accountingPostingPeriodForDate(date);
  const status = period ? accountingPostingPeriodStatus(period) : date ? 'Missing' : 'Choose date';
  const button = period ? accountingOpenPostingPeriodButton(period) : '';
  const title = period ? `${accountingPostingPeriodLabel(period)} · ${status}` : 'Posting period';
  const messages = {
    'Choose date': 'Choose the deposit date to see its posting period.',
    Missing: 'No posting period covers this date. Ask your treasurer to check the fiscal calendar.',
    'Fiscal year unavailable': 'Ask your treasurer to check the fiscal year before recording this deposit.',
    Open: 'This deposit will post to this month.',
    Unopened: button
      ? 'Open this month before recording the deposit.'
      : 'Ask your treasurer or rector to open this month before recording the deposit.',
    Closed: 'Ask your treasurer to review this month in the month-end close workspace.',
    Locked: 'Ask your treasurer to review this month in the month-end close workspace.',
  };
  return `<div id="depositPostingPeriodStatus" role="status"><strong>${escapeHtml(title)}</strong><span>${messages[status]}</span></div>
    ${button}
    <p class="acct-period-error" data-accounting-period-error role="alert"></p>`;
}

function updateAccountingDepositPeriod(form: HTMLFormElement) {
  const date = form.querySelector<HTMLInputElement>('[name="entryDate"]')!.value;
  const panel = form.querySelector<HTMLElement>('[data-accounting-deposit-period]')!;
  panel.innerHTML = accountingDepositPeriod(date);
}

function accountingIncomeSplitRow(split: AccountingIncomeSplit = {}, removable = true) {
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  return `<div class="acct-income-split-row" data-income-split-row><label>What kind of income was this?<select data-income-revenue required onchange="updateAccountingSplitDepositBalance(this.form)"><option value="">Choose income type</option>${accountingSimpleRevenueOptions(split.revenueAccountId || '')}</select></label><label>Which fund?<select data-income-fund required onchange="updateAccountingSplitDepositBalance(this.form)">${accountingSimpleFundOptions(split.fundId || defaultFund?.id || '')}</select></label><label><span data-split-amount-label>Amount</span><input data-income-amount type="number" min="0.01" step="0.01" inputmode="decimal" required placeholder="0.00" value="${split.amount ? escapeAttr(split.amount) : ''}" oninput="updateAccountingSplitDepositBalance(this.form)"></label><label class="acct-income-line-memo">Line memo <small>Optional</small><input data-income-memo maxlength="240" placeholder="Envelope batch or collection detail" value="${escapeAttr(split.description || '')}"></label>${removable ? '<button type="button" class="acct-remove-line" onclick="removeAccountingIncomeSplit(this)" aria-label="Remove split">×</button>' : ''}</div>`;
}

function enableAccountingIncomeSplits(button: HTMLButtonElement) {
  const form = button.closest<HTMLElement>('.acct-simple-income')!.querySelector<HTMLFormElement>('form')!;
  if (!form || form.dataset.splitEnabled === '1') return;
  form.dataset.splitEnabled = '1';
  button.hidden = true;
  form.querySelector<HTMLElement>('.acct-income-split-total')!.hidden = false;
  form.querySelector<HTMLElement>('.acct-income-split-actions')!.hidden = false;
  form.querySelector<HTMLElement>('.acct-income-split-balance')!.hidden = false;
  const firstAmount = form.querySelector<HTMLInputElement>('[data-income-amount]')!;
  const totalAmount = form.querySelector<HTMLInputElement>('[data-income-total]')!;
  totalAmount.value = firstAmount.value;
  form.querySelectorAll<HTMLElement>('[data-split-amount-label]').forEach((label) => {
    label.textContent = 'Allocation amount';
  });
  addAccountingIncomeSplit(form.querySelector<HTMLButtonElement>('.acct-add-line')!);
  totalAmount.focus();
}

function disableAccountingIncomeSplits(button: HTMLButtonElement) {
  const form = button.closest<HTMLFormElement>('form')!;
  if (!form) return;
  form.dataset.splitEnabled = '0';
  Array.from(form.querySelectorAll<HTMLElement>('[data-income-split-row]'))
    .slice(1)
    .forEach((row) => row.remove());
  form.querySelector<HTMLElement>('.acct-income-split-total')!.hidden = true;
  form.querySelector<HTMLElement>('.acct-income-split-actions')!.hidden = true;
  form.querySelector<HTMLElement>('.acct-income-split-balance')!.hidden = true;
  const splitButton = form
    .closest<HTMLElement>('.acct-simple-income')!
    .querySelector<HTMLElement>('[data-enable-income-splits]')!;
  splitButton.hidden = false;
  form.querySelectorAll<HTMLElement>('[data-split-amount-label]').forEach((label) => {
    label.textContent = 'Amount';
  });
  form.querySelector<HTMLButtonElement>('[data-income-submit]')!.disabled = false;
  splitButton.focus();
}

function addAccountingIncomeSplit(button: HTMLButtonElement) {
  const form = button.closest<HTMLFormElement>('form')!;
  const holder = form?.querySelector<HTMLElement>('[data-income-splits]');
  if (!holder) return;
  holder.insertAdjacentHTML('beforeend', accountingIncomeSplitRow());
  updateAccountingSplitDepositBalance(form);
}

function removeAccountingIncomeSplit(button: HTMLButtonElement) {
  const form = button.closest<HTMLFormElement>('form')!;
  if (form?.querySelectorAll<HTMLElement>('[data-income-split-row]').length <= 2) return;
  button.closest<HTMLElement>('[data-income-split-row]')?.remove();
  updateAccountingSplitDepositBalance(form);
}

function collectAccountingIncomeSplits(form: HTMLFormElement) {
  const cents = (value: unknown) => Math.round(Number(value || 0) * 100);
  return Array.from(form.querySelectorAll<HTMLElement>('[data-income-split-row]')).map((row) => ({
    revenueAccountId: row.querySelector<HTMLSelectElement>('[data-income-revenue]')!.value,
    fundId: row.querySelector<HTMLSelectElement>('[data-income-fund]')!.value,
    amount: cents(row.querySelector<HTMLInputElement>('[data-income-amount]')!.value),
    description: row.querySelector<HTMLInputElement>('[data-income-memo]')!.value.trim(),
  }));
}

function updateAccountingSplitDepositBalance(form: HTMLFormElement) {
  if (!form || form.dataset.splitEnabled !== '1') return;
  const cents = (value: unknown) => Math.round(Number(value || 0) * 100);
  const total = cents(form.querySelector<HTMLInputElement>('[data-income-total]')!.value);
  const splits = collectAccountingIncomeSplits(form);
  const allocated = splits.reduce((sum, split) => sum + split.amount, 0);
  const complete = splits.every(
    (split) => split.revenueAccountId && split.fundId && Number.isSafeInteger(split.amount) && split.amount > 0
  );
  const balanced = total > 0 && allocated === total && complete;
  const balance = form.querySelector<HTMLElement>('.acct-income-split-balance')!;
  balance.classList.toggle('balanced', balanced);
  balance.innerHTML = `<span>Deposit <strong>${accountingMoney(total)}</strong></span><span>Allocated <strong>${accountingMoney(allocated)}</strong></span><span>${balanced ? 'Balanced ✓' : complete ? `Difference ${accountingMoney(Math.abs(total - allocated))}` : 'Complete every allocation'}</span>`;
  form.querySelector<HTMLButtonElement>('[data-income-submit]')!.disabled = !balanced;
}

function accountingSimpleActivityFeed() {
  const entries = accountingData.journals.filter((entry) => ['posted', 'reversed'].includes(entry.status)).slice(0, 8);
  return `<section class="acct-simple-feed"><div class="acct-suite-section-head"><div><span class="acct-kicker">Recent activity</span><h2>What has been recorded</h2></div></div>${entries.map((entry) => `<article><i>✓</i><p>You recorded <strong>${accountingMoney(entry.totalDebits ?? entry.total_debits ?? 0)}</strong> for ${escapeHtml(entry.description || 'parish activity')} on ${accountingDate(entry.postingDate || entry.entryDate)}.</p></article>`).join('') || accountingEmpty('No activity yet', 'Recorded income and posted parish activity will appear here.')}</section>`;
}

function showAccountingPostingPeriods() {
  setAccountingView('posting-periods');
  document.getElementById('accountingPostingPeriodsTitle')?.focus();
}

function renderAccountingPostingPeriods(pane: HTMLElement) {
  const periods = accountingData.setup?.periods || [];
  pane.innerHTML = `<section class="acct-card acct-posting-periods" data-accounting-posting-periods>
    <h2 id="accountingPostingPeriodsTitle" tabindex="-1">Posting periods</h2>
    <p>An open month accepts transactions dated in that month. A treasurer or rector can open an unopened month. Use the month-end close workflow for closed or locked months.</p>
    <p class="acct-period-error" data-accounting-period-error role="alert"></p>
    ${
      periods.length
        ? `<ul class="acct-posting-period-list">${[...periods]
            .reverse()
            .map((period) => {
              const status = accountingPostingPeriodStatus(period);
              return `<li><div><strong>${escapeHtml(accountingPostingPeriodLabel(period))}</strong><span class="acct-status ${status === 'Open' ? 'posted' : ''}">${status}</span></div>${accountingOpenPostingPeriodButton(period)}</li>`;
            })
            .join('')}</ul>`
        : accountingEmpty('No posting periods available', 'Check the fiscal year in Accounting setup.')
    }
  </section>`;
}

function accountingJournalStatus(status = 'draft') {
  return `<span class="acct-status acct-journal-status ${status === 'posted' ? 'posted' : ''}">${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</span>`;
}

function accountingJournalBankMatch(
  entry: { status?: string; bankMatch?: AccountingJournalSummary['bankMatch'] },
  showUnmatched = true
) {
  if (!entry.bankMatch || entry.status === 'voided') return '';
  const { accountCount, matchedAccountCount } = entry.bankMatch;
  if (!showUnmatched && !matchedAccountCount) return '';
  const allMatched = matchedAccountCount === accountCount;
  const canMatch = entry.status === 'posted' || entry.status === 'reversed';
  const label = !canMatch
    ? 'Match after posting'
    : allMatched
      ? 'Matched to bank'
      : matchedAccountCount
        ? `Matched ${matchedAccountCount} of ${accountCount} bank accounts`
        : 'Ready for reconciliation';
  const tone = canMatch && allMatched ? 'posted' : matchedAccountCount ? 'acct-bank-match-partial' : '';
  return `<span class="acct-status acct-journal-status ${tone}">${escapeHtml(label)}</span>`;
}

function accountingOverviewRecentActivity() {
  const entries = accountingData.recentActivity;
  const hasBankActivity = entries?.some((entry) => entry.status === 'posted' && entry.bankMatch);
  const rows = (entries || []).map((entry) => {
    const amount = entry.totalDebits ?? entry.total_debits ?? 0;
    return `<li>
      <div class="acct-recent-entry"><strong>${escapeHtml(entry.description || entry.entryNumber || 'Journal entry')}</strong><small>${accountingDate(entry.postingDate || entry.entryDate || entry.updatedAt)}</small></div>
      ${amount > 0 ? `<strong class="acct-recent-amount">${accountingMoney(amount)}</strong>` : ''}
      <div class="acct-recent-statuses">${accountingJournalStatus(entry.status)}${accountingJournalBankMatch(entry, false)}</div>
    </li>`;
  });
  return `<section class="acct-card acct-overview-recent" aria-labelledby="accountingRecentActivityTitle">
    <div class="acct-list-head"><h2 id="accountingRecentActivityTitle">Recent activity</h2><button type="button" class="acct-action-button" onclick="setAccountingView('journals')">View journal entries</button></div>
    ${rows.length ? `<ul>${rows.join('')}</ul>` : `<p>${entries ? 'New journal entries and updates will appear here.' : 'Recent activity is unavailable. Refresh Accounting to try again.'}</p>`}
    ${hasBankActivity ? '<div class="acct-recent-footer"><button type="button" class="acct-action-button" id="accountingRecentBankMatch" onclick="openAccountingHomeBank(this.id)">Bank reconciliation</button></div>' : ''}
  </section>`;
}

async function refreshAccountingJournalBankMatches() {
  const parishId = currentParish?.parishId;
  const [journals, recent] = await Promise.allSettled([
    accountingDeskRead<AccountingWorkspaceResponse>('/journals?limit=50'),
    accountingDeskRead<AccountingWorkspaceResponse>('/journals?limit=5&sort=activity'),
  ]);
  if (parishId !== currentParish?.parishId) return;
  if (journals.status === 'fulfilled' && journals.value.entries) accountingData.journals = journals.value.entries;
  if (recent.status === 'fulfilled' && recent.value.entries) accountingData.recentActivity = recent.value.entries;
  if (accountingView === 'overview' || (accountingView === 'journals' && !accountingReviewingCloseJournals()))
    renderAccountingPane();
}

function accountingInKindDebitOptions() {
  const cashIds = new Set(['acct_1000', 'acct_1010', 'acct_1100']);
  return accountingData.accounts
    .filter(
      (account) => ['asset', 'expense'].includes(account.category) && account.isActive !== false && !account.archivedAt
    )
    .filter(
      (account) =>
        !cashIds.has(account.id) &&
        !(
          account.category === 'asset' &&
          /cash|bank|checking|savings|undeposited/i.test(`${account.accountNumber || ''} ${account.name || ''}`)
        )
    )
    .sort((left, right) =>
      String(left.accountNumber || '').localeCompare(String(right.accountNumber || ''), undefined, { numeric: true })
    )
    .map(
      (account) =>
        `<option value="${escapeAttr(account.id)}">${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)} (${account.category === 'asset' ? 'Asset' : 'Expense'})</option>`
    )
    .join('');
}

function accountingInKindGiftForm() {
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  const debitOptions = accountingInKindDebitOptions();
  return `<section class="acct-simple-income acct-in-kind-gift"><div class="acct-simple-income-head"><div><span class="acct-kicker">Record a Non-Cash Gift</span><h2>Put a donated item on the books</h2><p>No money moved. AGAPAY will debit the account receiving the value and credit In-Kind Contributions.</p></div><button type="button" class="acct-link" onclick="openAccountingSimpleIncome()">Record cash income instead</button></div><form onsubmit="submitAccountingInKindGift(event)"><div class="acct-simple-income-grid"><label>What was received?<input name="itemDescription" maxlength="240" required placeholder="Processional cross, vehicle, building materials, or donated services"></label><label>Who gave it? <small>Optional</small><input name="donorName" maxlength="160" placeholder="Donor name for parish records"></label><label>Amount<input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required placeholder="Fair value"></label><label class="wide">How was the value determined?<textarea name="valuationBasis" maxlength="500" rows="3" required placeholder="Independent appraisal, comparable retail listing, or donor's stated value"></textarea></label><label>Which account should reflect it?<select name="debitAccountId" required><option value="">Choose an asset or expense account</option>${debitOptions}</select></label><label>Which fund?<select name="fundId" required>${accountingSimpleFundOptions(defaultFund?.id || '')}</select></label><label>Date<input name="entryDate" type="date" required value="${new Date().toISOString().slice(0, 10)}"></label></div>${debitOptions ? '' : '<p class="acct-form-status">Add an eligible expense or non-cash asset account before recording this gift.</p>'}<div class="acct-simple-income-foot"><span class="acct-form-status">${escapeHtml(accountingInKindGiftMessage)}</span><button class="acct-primary" ${debitOptions ? '' : 'disabled'}>Post non-cash gift</button></div></form></section>`;
}

function accountingOverviewEntryActions() {
  const parishTier = accountingData.tier === 'advanced_operations';
  return `
      <button type="button" id="accountingHomeDeposit" onclick="openAccountingSimpleIncome(this.id)"><b aria-hidden="true">＋</b><span>Record a deposit<small>Cash and checks deposited at the bank</small></span></button>
      <button type="button" id="accountingHomeExpense" onclick="openAccountingHomeTask('expense',this.id)"><b aria-hidden="true">−</b><span>Record a paid expense<small>A purchase already paid from a church account</small></span></button>
      <button type="button" id="accountingHomeAssetPurchase" onclick="openAccountingHomeTask('asset-purchase',this.id)"><b aria-hidden="true">＋</b><span>Record an asset purchase<small>Equipment or property your parish will track as a fixed asset</small></span></button>
      <button type="button" id="accountingHomeTransfer" onclick="openAccountingHomeTransfer(this.id)"><b aria-hidden="true">⇄</b><span>Record a transfer<small>Money already moved between church bank accounts</small></span></button>
      ${parishTier ? '<button type="button" id="accountingHomeBill" onclick="openAccountingSimpleBill(this.id)"><b aria-hidden="true">◇</b><span>Enter a bill<small>Save a vendor invoice for approval</small></span></button>' : ''}
      <button type="button" id="accountingHomeGift" onclick="openAccountingInKindGift(this.id)"><b aria-hidden="true">◆</b><span>Record a non-cash gift<small>Donated goods, equipment, or services</small></span></button>
  `;
}

function accountingOverviewHero() {
  const treasurer = accountingExperienceMode === 'treasurer';
  return `<section class="acct-command-hero acct-home-hero">
      <div><span class="acct-kicker">${treasurer ? 'Treasurer view' : 'Financial command center'}</span><h2>${treasurer ? 'Treasurer overview' : 'Accounting overview'}</h2><p>${treasurer ? 'Record income and expenses and review the parish books.' : 'Review funds, payables, bank activity, and financial reports.'}</p></div>
      <section class="acct-home-actions" data-accounting-overview-section="activity" aria-labelledby="accountingEverydayActions"><h3 id="accountingEverydayActions">Everyday bookkeeping</h3><div class="acct-command-actions acct-command-actions-treasurer acct-home-action-grid">
        ${accountingOverviewEntryActions()}
      </div></section>
      ${treasurer ? '' : `<div class="acct-command-actions"><button type="button" onclick="accountingView='journals';newAccountingJournal()"><b>＋</b><span>New journal<small>Record an entry</small></span></button><button type="button" onclick="switchTab('options')"><b>◫</b><span>Manage funds<small>Open Funds &amp; Alms</small></span></button><button type="button" onclick="setAccountingView('banking')"><b>⇄</b><span>Reconcile<small>Match the bank</small></span></button></div>`}
    </section>`;
}

function renderAccountingTreasurerHome(pane: HTMLElement) {
  const parishTier = accountingData.tier === 'advanced_operations';
  const activities = accountingData.reports.activities;
  const totals = activities?.totals;
  const position = accountingOverviewFinancials.position || accountingData.reports.position;
  const period =
    activities?.startDate && activities.endDate
      ? `${accountingDate(activities.startDate)} – ${accountingDate(activities.endDate)}`
      : '';
  pane.innerHTML = `<section class="acct-command-hero acct-treasurer-start" data-accounting-overview-section="activity">
    <h2>Record activity</h2>
    <div class="acct-command-actions acct-command-actions-treasurer">
      ${accountingOverviewEntryActions()}
    </div>
  </section>
  <section class="acct-overview-metrics" data-accounting-overview-section="summary" aria-label="Financial summary">
    <dl>
      <div><dt>Cash on hand</dt><dd>${position?.rows ? accountingMoney(accountingOverviewCash(position)) : '—'}</dd>${position?.endDate ? `<small>As of ${escapeHtml(accountingDate(position.endDate))}</small>` : ''}</div>
      <div><dt>Income</dt><dd>${totals?.revenue == null ? '—' : accountingMoney(totals.revenue)}</dd></div>
      <div><dt>Expenses</dt><dd>${totals?.expenses == null ? '—' : accountingMoney(totals.expenses)}</dd></div>
      <div><dt>Net activity</dt><dd>${totals?.changeInNetAssets == null ? '—' : accountingMoney(totals.changeInNetAssets)}</dd></div>
    </dl>
    ${period ? `<p>Income, expenses, and net activity · ${escapeHtml(period)}</p>` : ''}
  </section>
  <div class="acct-treasurer-home-grid">
    <section class="acct-card acct-treasurer-card" aria-labelledby="accountingFollowUpTitle">
      <h2 id="accountingFollowUpTitle">Review and follow up</h2>
      <ul class="acct-treasurer-links">
        ${parishTier ? '<li><button type="button" id="accountingHomeBills" onclick="openAccountingBills(this.id)"><strong>Bills &amp; payments</strong><span data-accounting-summary="bills" role="status">Checking bills…</span></button></li>' : ''}
        <li><button type="button" id="accountingHomeBankAccounts" onclick="openAccountingHomeBankAccounts(this.id)"><strong>Manage bank accounts</strong><span>Add an account or update its details</span></button></li>
        <li><button type="button" id="accountingHomeBank" onclick="openAccountingHomeBank(this.id)"><strong>Match bank statements</strong><span data-accounting-summary="bank" role="status">Checking bank statements…</span></button></li>
        <li><button type="button" id="accountingHomeGiving" onclick="openAccountingGivingReconciliation(this.id)"><strong>Review online giving payouts</strong><span>Review Stripe deposits, fees, and refunds</span></button></li>
        <li><button type="button" id="accountingHomeClose" onclick="openAccountingWorkspace('close')"><strong>Close the books</strong><span data-accounting-summary="close" role="status">Checking close progress…</span></button></li>
      </ul>
    </section>
  </div>`;

  if (parishTier) {
    loadAccountingHomeSummary<{ overview: AccountingPayablesOverview }>(
      pane,
      'bills',
      '/payables/overview',
      ({ overview }) => {
        const { awaitingApproval, openPayables } = overview;
        if (!Number.isFinite(awaitingApproval) || !Number.isFinite(openPayables))
          throw new Error('Summary unavailable');
        return `${awaitingApproval} awaiting approval · ${accountingMoney(openPayables)} unpaid on posted bills`;
      }
    );
  }
  loadAccountingHomeSummary<{ sessions: AccountingBankSession[] }>(
    pane,
    'bank',
    '/bank/reconciliations',
    ({ sessions }) => {
      const open = sessions.filter(({ status }) => !['completed', 'voided'].includes(status)).length;
      return open ? `${open} in progress` : 'No reconciliations in progress';
    }
  );
  loadAccountingHomeSummary<{ sessions: { status: string }[] }>(pane, 'close', '/close/workspace', ({ sessions }) => {
    const open = sessions.filter(({ status }) => !['completed', 'superseded'].includes(status)).length;
    return open ? `${open} close ${open === 1 ? 'session' : 'sessions'} in progress` : 'No close in progress';
  });
}

async function loadAccountingHomeSummary<T>(
  pane: HTMLElement,
  name: string,
  path: string,
  describe: (data: T) => string
) {
  const summary = pane.querySelector<HTMLElement>(`[data-accounting-summary="${name}"]`);
  try {
    const response = await fetch(accountingApi(path), { headers: authHeaders() });
    if (!response.ok) throw new Error('Summary unavailable');
    const payload = (await response.json()) as T;
    if (summary?.isConnected) summary.textContent = describe(payload);
  } catch {
    if (summary?.isConnected) summary.textContent = 'Status unavailable';
  }
}

function openAccountingHomeReportLibrary() {
  if (accountingReportLoading) return;
  accountingReportView = 'library';
  accountingCustomReport = null;
  return setAccountingView('reports');
}

async function accountingDeskRead<T>(path: string) {
  const response = await fetch(accountingApi(path), { headers: authHeaders() });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || payload.error || 'Unable to load this information.');
  return payload as T;
}

function openAccountingHomeBankAccounts(trigger?: string) {
  accountingReconciliationView = 'accounts';
  return openAccountingHomeTask('banking', trigger);
}
async function openAccountingHomeTransfer(trigger?: string) {
  await openAccountingHomeBankAccounts(trigger);
  if (accountingView === 'banking' && accountingReconciliationView === 'accounts') showAccountingBankTransferForm();
}
function openAccountingHomeBank(trigger?: string) {
  accountingReconciliationView = 'bank';
  return openAccountingHomeTask('banking', trigger);
}
function openAccountingGivingReconciliation(trigger?: string) {
  accountingReconciliationView = 'giving';
  return openAccountingHomeTask('banking', trigger);
}

async function openAccountingMonthEndChecks() {
  const parishId = currentParish?.parishId;
  const sessionId = accountingOverviewSummaries.monthEnd?.session?.id;
  await setAccountingView('close');
  if (sessionId && accountingView === 'close' && currentParish?.parishId === parishId)
    await openAccountingClose(sessionId);
}

async function openAccountingMonthEndStep(button: HTMLButtonElement) {
  const parishId = currentParish?.parishId;
  await openAccountingMonthEndChecks();
  if (currentParish?.parishId === parishId && accountingView === 'close') openAccountingCloseTask(button);
}

function accountingMonthEndChecklist() {
  const snapshot = accountingOverviewSummaries;
  const month = snapshot.monthEnd;
  const heading = '<h2 id="accountingMonthEndTitle">Month-end checklist</h2>';
  const footer =
    '<button type="button" class="acct-link" id="accountingMonthEndChecks" onclick="openAccountingMonthEndChecks()">Open close checks →</button>';
  const shell = (content: string) =>
    `<section class="acct-month-end" data-accounting-overview-section="month-end" aria-labelledby="accountingMonthEndTitle">${heading}${content}</section>`;
  if (snapshot.loading) return shell('<p role="status">Checking month-end status…</p>');
  if (!month || snapshot.errors.close) {
    const status = snapshot.errors.close
      ? 'Month-end status is unavailable.'
      : snapshot.loadedAt
        ? 'No finished month is open for review.'
        : 'Checking month-end status…';
    return shell(`<p role="status">${status}</p>${footer}`);
  }

  const checks = month.session?.checks || [];
  const steps = [
    { title: 'Review unposted entries', code: 'journals.open_drafts' },
    {
      title: 'Review giving and posting exceptions',
      code: 'integrations.exceptions',
    },
    ...(accountingData.tier === 'advanced_operations' ? [{ title: 'Review open bills', code: 'payables.review' }] : []),
    { title: 'Match bank statements', code: 'bank.required_reconciliations' },
  ];
  const groups = steps.map((step) => ({
    ...step,
    checks: checks.filter((check) => check.code === step.code),
  }));
  const stepCodes = new Set(steps.map((step) => step.code));
  const allSteps = [
    ...groups,
    {
      title: 'Run close checks',
      code: '',
      checks: checks.filter((check) => check.code && !stepCodes.has(check.code)),
    },
  ].map((step) => {
    const complete = step.checks.length > 0 && step.checks.every((check) => check.status === 'passed');
    const waived =
      step.checks.length > 0 && !complete && step.checks.every((check) => ['passed', 'waived'].includes(check.status));
    const blocked = step.checks.some((check) => check.blocking && check.status === 'failed');
    const needsReview = step.checks.some((check) => ['failed', 'warning'].includes(check.status));
    return {
      ...step,
      resolved: complete || waived,
      status: complete
        ? 'Passed'
        : waived
          ? 'Waived'
          : blocked
            ? 'Needs attention'
            : needsReview
              ? 'Review needed'
              : 'To do',
    };
  });
  const completed = allSteps.filter((step) => step.resolved).length;
  const next = allSteps.find((step) => !step.resolved);
  const validation = snapshot.monthEndChecksUnavailable
    ? 'Check results unavailable'
    : checks.length && month.session?.lastValidatedAt
      ? `Last checked ${accountingDate(month.session.lastValidatedAt)}`
      : 'Checks haven’t been run';
  return shell(`<p>${escapeHtml(month.period.name)} · ${escapeHtml(validation)}</p>
    <div class="acct-month-end-progress"><progress aria-label="Month-end steps resolved" value="${completed}" max="${allSteps.length}"></progress><span>${completed} of ${allSteps.length} resolved</span></div>
    <ol class="acct-workspace-tool-list">${allSteps.map((step, index) => `<li><button type="button" id="accountingMonthEndStep-${index}"${step === next ? ' class="acct-month-end-next"' : ''} data-close-task="${escapeAttr(step.code)}" onclick="${step.code ? 'openAccountingMonthEndStep(this)' : 'openAccountingMonthEndChecks()'}"><span><strong>${step.title}</strong>${step === next ? '<small>Next step</small>' : ''}</span><span class="acct-month-end-status${step.resolved ? ' resolved' : ''}">${step.status}</span></button></li>`).join('')}</ol>
    ${footer}`);
}
interface AccountingCouncilBudgetReport {
  budget: { name: string; versionNumber: number };
  throughDate: string;
  rows: { category: string; budget: number; actual: number }[];
}
const accountingExpenseReceipt = { text: '' };
function accountingPaidExpenseForm(assetPurchase = false) {
  const banks = accountingData.bankAccounts.filter((bank) => bank.isActive !== false);
  const accounts = accountingData.accounts.filter(
    (account) =>
      account.isActive !== false &&
      !account.archivedAt &&
      (assetPurchase
        ? account.category === 'asset' &&
          account.normalBalance === 'debit' &&
          account.cashFlowClassification === 'investing' &&
          !(Number(account.accountNumber) < 1100)
        : account.category === 'expense')
  );
  if (assetPurchase && !accounts.length)
    return '<section class="acct-card"><h2>Set up a fixed-asset account</h2><p>Choose or create an asset cost account before recording a purchase.</p><button type="button" class="acct-primary" onclick="setAccountingView(\'assets\')">Open asset register</button></section>';
  if (assetPurchase && !banks.length)
    return accountingEmpty('Bank account setup is needed', 'Add a bank account to record an asset purchase.');
  if (!banks.length || !accounts.length)
    return accountingEmpty(
      'Expense setup is needed',
      'Add a bank account and an expense category to record a payment.'
    );
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  return `<section class="acct-card"><h2>${assetPurchase ? 'Record an asset purchase' : 'Tell us what you paid for'}</h2><p>${assetPurchase ? 'Use this for equipment or property already paid for. After posting, you can register the asset from the same entry.' : 'Use this for a purchase already paid directly. For an invoice already entered in AGAPAY, record its payment from Bills &amp; payments.'}</p><form class="acct-phase-form" onsubmit="submitAccountingRegisterEntry(event,'${assetPurchase ? 'asset-purchase' : 'paid-expense'}')"><div class="acct-form-grid">
    <label>Paid from<select name="registerAccountId" required>${banks.map((bank) => `<option value="${escapeAttr(bank.ledgerAccountId)}">${escapeHtml(bank.name)}</option>`).join('')}</select></label>
    <label>Paid to<input name="payee" required maxlength="120"></label><label>Payment date<input type="date" name="entryDate" required value="${new Date().toLocaleDateString('en-CA')}"></label>
    <label>Amount<input type="number" name="payment" min="0.01" step="0.01" required></label>
    <label>${assetPurchase ? 'Fixed-asset account' : 'What was it for?'}<select name="offsetAccountId" required onchange="applyAccountingRegisterDefaultFund(this)"><option value="">${assetPurchase ? 'Choose a fixed-asset account' : 'Choose an expense category'}</option>${accounts.map((account) => `<option value="${escapeAttr(account.id)}" data-default-fund="${escapeAttr(account.defaultFundId || '')}">${escapeHtml(account.name)}</option>`).join('')}</select></label>
    <label>Which fund?<select name="fundId" required>${accountingSimpleFundOptions(defaultFund?.id || '')}</select></label><label>Memo <small>Optional</small><input name="comment" maxlength="100"></label>
    </div><button type="submit" class="acct-primary">${assetPurchase ? 'Post asset purchase' : 'Record expense'}</button><p class="acct-form-status" role="status">${assetPurchase ? '' : escapeHtml(accountingExpenseReceipt.text)}</p></form></section>`;
}

function renderAccountingCouncilDesk(pane: HTMLElement) {
  const period = accountingReportPeriod();
  const fiscal = accountingData.setup?.currentFiscalYear;
  const start = fiscal?.startDate || period.start;
  const today = new Date();
  const lastMonth = new Date(today.getFullYear(), today.getMonth(), 0).toLocaleDateString('en-CA');
  const todayText = today.toLocaleDateString('en-CA');
  const fiscalEnd = fiscal?.endDate || todayText;
  const latest = lastMonth >= start ? lastMonth : todayText;
  const end = latest < fiscalEnd ? latest : fiscalEnd;
  pane.innerHTML = `<section class="acct-card"><h2>Choose the reporting period</h2><form class="acct-phase-form" onsubmit="event.preventDefault();prepareAccountingCouncilDesk(this)">
    <div class="acct-form-grid"><label>From<input type="date" name="start" required value="${escapeAttr(start)}"></label><label>Through<input type="date" name="end" required value="${escapeAttr(end)}"></label></div>
    <button type="submit" class="acct-primary">Prepare packet</button><p role="status"></p></form><div id="accountingCouncilPreview"></div></section>`;
  const form = pane.querySelector<HTMLFormElement>('form');
  if (form) void prepareAccountingCouncilDesk(form);
}

async function prepareAccountingCouncilDesk(form: HTMLFormElement) {
  const { start, end } = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const status = form.querySelector<HTMLElement>('[role="status"]')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  const preview = form.parentElement!.querySelector<HTMLElement>('#accountingCouncilPreview')!;
  if (start > end) {
    status.textContent = 'Choose an end date on or after the start date.';
    return;
  }
  const request = String(Number(form.dataset.packetRequest || 0) + 1);
  form.dataset.packetRequest = request;
  const isCurrent = () => form.isConnected && form.dataset.packetRequest === request;
  button.disabled = true;
  preview.replaceChildren();
  status.textContent = 'Preparing the packet…';
  try {
    const query = new URLSearchParams({ from: start, to: end });
    const monthStart = end.slice(0, 7) + '-01';
    const closingMonth = start < monthStart ? new URLSearchParams({ from: monthStart, to: end }) : null;
    const [{ report: activity }, { report: funds }, budget, position, month] = await Promise.all([
      accountingDeskRead<{ report: AccountingReport }>(`/reports/statement-of-activities?${query}`),
      accountingDeskRead<{ report: AccountingReport }>(`/reports/fund-activity?${closingMonth || query}`),
      accountingCouncilBudget(start, end).catch(() => ({
        report: undefined,
        note: 'The budget comparison is unavailable.',
      })),
      accountingDeskRead<{ report: AccountingReport }>(
        `/reports/statement-of-financial-position?asOf=${encodeURIComponent(end)}`
      ).catch(() => null),
      closingMonth
        ? accountingDeskRead<{ report: AccountingReport }>(`/reports/statement-of-activities?${closingMonth}`).catch(
            () => null
          )
        : null,
    ]);
    if (!isCurrent()) return;
    if (!activity?.totals || !Array.isArray(funds?.rows))
      throw new Error('The income statement or fund balances are unavailable.');
    const table = (headings: string[], rows: string[]) =>
      `<div class="acct-council-table-wrap"><table><thead><tr>${headings.map((label) => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headings.length}">No activity for this period.</td></tr>`}</tbody></table></div>`;
    const comparison = budget?.report;
    const budgetSection = comparison
      ? accountingCouncilBudgetTracker(comparison)
      : budget?.note
        ? `<p>${escapeHtml(budget.note)}</p>`
        : '';
    const activityRow = (label: string, totals: Record<string, number>) =>
      `<tr><td>${label}</td><td>${accountingMoney(totals.revenue)}</td><td>${accountingMoney(totals.expenses)}</td><td>${accountingMoney(totals.changeInNetAssets)}</td></tr>`;
    const balance = position?.report.totals;
    const balanceSheet = balance
      ? table(
          ['Assets', 'Liabilities', 'Net assets'],
          [
            `<tr><td>${accountingMoney(balance.assets)}</td><td>${accountingMoney(balance.liabilities)}</td><td>${accountingMoney(balance.netAssets)}</td></tr>`,
          ]
        )
      : '<p>The balance sheet is unavailable for this date.</p>';

    const close = month?.report ?? (closingMonth ? null : activity);
    const dateRange = closingMonth ? monthStart : start;
    const rangeLabel = `${accountingDate(dateRange)} – ${accountingDate(end)}`;
    const feeRows = [
      ['5840', 'Bank and payment processing'],
      ['5850', 'AGAPAY transaction fees'],
      ['5860', 'AGAPAY service subscription'],
    ];
    const fee = (report: AccountingReport | null, number: string) =>
      Array.isArray(report?.rows)
        ? accountingMoney(
            report.rows
              .filter((row) => row.accountNumber === number)
              .reduce((sum, row) => sum + Number(row.amount || 0), 0)
          )
        : '—';
    const fees = table(
      ['Expense line', 'Closing month', 'Selected period'],
      feeRows.map(
        ([number, label]) => `<tr><td>${label}</td><td>${fee(close, number)}</td><td>${fee(activity, number)}</td></tr>`
      )
    );
    const fundRows = funds.rows.filter((fund) =>
      [fund.beginningBalance, fund.revenue, fund.expenses, fund.otherActivity, fund.endingBalance].some(Number)
    );
    const fundAmount = (value: AccountingCell) => (value == null ? '—' : accountingMoney(value));
    const fundBalances = table(
      ['Fund', 'Opening', 'Income', 'Expenses', 'Other activity', 'Ending'],
      fundRows.map(
        (fund) =>
          `<tr><td><strong>${escapeHtml(fund.name)}</strong><small>${escapeHtml(restrictionLabel(String(fund.restrictionType || '')))}</small></td><td>${fundAmount(fund.beginningBalance)}</td><td>${fundAmount(fund.revenue)}</td><td>${fundAmount(fund.expenses)}</td><td>${fundAmount(fund.otherActivity)}</td><td>${fundAmount(fund.endingBalance)}</td></tr>`
      )
    );
    preview.innerHTML = `<div class="acct-row-actions"><button type="button" class="acct-primary" onclick="printAccountingCouncilDesk()">Print packet</button></div><article id="accountingCouncilDocument" class="acct-council-document">
      <header class="acct-council-document-header"><h2>Parish council financial packet</h2><p>${escapeHtml(currentParish?.parishName || currentParish?.name || '')} · ${accountingDate(start)} – ${accountingDate(end)}</p></header>
      ${budgetSection}
      <h3>Income and expenses</h3>${table(
        ['Period', 'Income', 'Expenses', 'Income less expenses'],
        [
          ...(month?.report.totals ? [activityRow('Closing month', month.report.totals)] : []),
          activityRow('Selected period', activity.totals),
        ]
      )}
      <h3>Processing and platform expenses</h3>${fees}<p class="acct-council-note">These fees are included in total expenses. Fees mapped to other accounts remain in that total.</p>
      <h3>Balance sheet</h3>${balanceSheet}
      <h3>Fund balances</h3><p class="acct-council-note">${escapeHtml(rangeLabel)} · Other activity includes transfers between funds.</p>${fundBalances}</article>`;
    status.textContent = 'Packet ready.';
  } catch (error) {
    if (isCurrent()) status.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    if (isCurrent()) button.disabled = false;
  }
}

function accountingCouncilBudgetTracker(comparison: AccountingCouncilBudgetReport) {
  const cards = [
    { category: 'revenue', name: 'Income', over: 'above plan', under: 'below plan' },
    { category: 'expense', name: 'Spending', over: 'over budget', under: 'under budget' },
  ];
  return `<section class="acct-council-budget">
    <div class="acct-council-budget-heading"><div><h3>Budget vs. Actual</h3><p>${escapeHtml(comparison.budget.name)} · Version ${escapeHtml(comparison.budget.versionNumber)}</p></div><span>Through ${escapeHtml(accountingDate(comparison.throughDate))}</span></div>
    <div class="acct-council-budget-grid">${cards
      .map(({ category, name, over, under }) => {
        const rows = comparison.rows.filter((row) => row.category === category);
        const budget = rows.reduce((sum, row) => sum + Number(row.budget), 0);
        const actual = rows.reduce((sum, row) => sum + Number(row.actual), 0);
        const scale = Math.max(actual, budget, 1);
        const filled = Math.max(0, (actual / scale) * 100);
        const marker = Math.max(0, (budget / scale) * 100);
        const gap = actual - budget;
        const status =
          budget <= 0
            ? 'No budget set'
            : gap === 0
              ? 'On budget'
              : `${accountingMoney(Math.abs(gap))} ${gap > 0 ? over : under}`;
        const needsAttention = budget > 0 && (category === 'revenue' ? gap < 0 : gap > 0);
        return `<section class="acct-council-budget-metric${needsAttention ? ' is-off-budget' : ''}"><div class="acct-council-budget-metric-head"><h4>${name}</h4><strong>${status}</strong></div>
        <p><strong>${accountingMoney(actual)}</strong> actual <span>· ${accountingMoney(budget)} planned</span></p>
        <div class="acct-council-budget-track" aria-hidden="true"><i style="width:${filled}%"></i>${budget > 0 ? `<b style="left:${marker}%"></b>` : ''}</div>
      </section>`;
      })
      .join('')}</div>
    <div class="acct-council-budget-legend"><span><i></i> Actual</span><span><b></b> Approved budget to date</span></div>
  </section>`;
}

async function accountingCouncilBudget(
  start: string,
  end: string
): Promise<{ report?: AccountingCouncilBudgetReport; note?: string } | null> {
  if (accountingData.tier !== 'advanced_operations') return null;
  const fiscal = accountingData.setup?.currentFiscalYear;
  const endDate = new Date(`${end}T00:00:00Z`);
  const monthEnd = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, 0));
  if (
    !fiscal?.id ||
    start !== fiscal.startDate ||
    (fiscal.endDate && end > fiscal.endDate) ||
    endDate.getTime() !== monthEnd.getTime()
  )
    return { note: 'To include a budget comparison, choose fiscal year-to-date through the end of a month.' };
  const startDate = new Date(`${start}T00:00:00Z`);
  const throughMonth =
    (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + endDate.getUTCMonth() - startDate.getUTCMonth() + 1;
  const { budgets } = await accountingDeskRead<{ budgets: (AccountingBudgetSummary & { fiscalYearId: string })[] }>(
    '/budgets'
  );
  const budget = (budgets || [])
    .filter((item) => item.fiscalYearId === fiscal.id && ['approved', 'locked'].includes(item.status))
    .sort((a, b) => Number(b.versionNumber) - Number(a.versionNumber))[0];
  if (!budget) return { note: 'There is no approved budget for this fiscal year.' };
  const { report } = await accountingDeskRead<{ report: AccountingCouncilBudgetReport }>(
    `/budgets/${encodeURIComponent(budget.id)}/variance?throughMonth=${throughMonth}`
  );
  if (report?.throughDate !== end) return { note: 'The budget comparison uses a different end date.' };
  return { report };
}

function printAccountingCouncilDesk() {
  const documentBody = accountingOutputPane()?.querySelector<HTMLElement>('#accountingCouncilDocument');
  if (!documentBody) return;
  const win = window.open('about:blank', '_blank');
  if (!win) {
    alert('Allow pop-ups to print your council packet.');
    return;
  }
  win.document.write(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Parish council financial packet</title><style>@page{size:letter;margin:.55in}*{box-sizing:border-box}
body{max-width:760px;margin:28px auto;padding:0 16px;color:#122a38;font:10pt/1.35 system-ui,sans-serif}
h2,h3{font-family:Georgia,serif}h2{margin:0;font-size:24pt;line-height:1.1}
h3{margin:12px 0 5px;color:#132d3a;font-size:14pt}p{margin:4px 0;color:#485963}
.acct-council-document-header{padding:17px 18px 18px;border-radius:9px;border:1px solid #163948;color:#fffefa;background:linear-gradient(120deg,#102631,#214552);break-inside:avoid}
.acct-council-document-header::before{content:"";display:block;width:38px;height:3px;margin-bottom:9px;border-radius:2px;background:#cdae67}
.acct-council-document-header p{margin:7px 0 0;color:#e6ddc9;font-size:9pt}
.acct-council-document>h3{display:flex;align-items:center;gap:8px}
.acct-council-document>h3::before{content:"";width:14px;height:2px;background:#af8847}
table{width:100%;border-collapse:collapse;font-size:9.5pt}
.acct-council-note{margin-top:5px;font-size:8.5pt}
.acct-council-table-wrap td small{display:block;color:#51636d;font-size:8pt}
.acct-council-table-wrap th:not(:first-child),.acct-council-table-wrap td:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}
th,td{padding:4px 7px;text-align:left;border-bottom:1px solid #ded9cf}
th{background:#eef3f3}th:first-child{border-radius:5px 0 0 0}th:last-child{border-radius:0 5px 0 0}
tr:nth-child(even) td{background:#faf8f2}thead{display:table-header-group}tr{break-inside:avoid}
th:last-child,td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.acct-council-budget{margin:14px 0;padding:13px;border:1px solid #dad4c7;border-radius:9px;background:#fffdfa;break-inside:avoid}
.acct-council-budget-heading,.acct-council-budget-metric-head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 8px}
.acct-council-budget-heading h3{margin:0}.acct-council-budget-heading p,.acct-council-budget-heading span{font-size:9pt}
.acct-council-budget-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:9px}
.acct-council-budget-metric{min-width:0;padding:8px;border:1px solid #dce5e5;border-radius:6px;background:#eef3f3}
.acct-council-budget-metric h4{margin:0;font-size:10pt}.acct-council-budget-metric-head strong{font-size:8pt;color:#245640}
.acct-council-budget-metric.is-off-budget .acct-council-budget-metric-head strong{color:#805020}
.acct-council-budget-metric p{font-size:9pt;margin:4px 0 8px}.acct-council-budget-metric p strong{font:600 13pt Georgia,serif;color:#122a38}
.acct-council-budget-track{position:relative;height:6px;border-radius:4px;background:#dae4e4}
.acct-council-budget-track i{display:block;height:100%;border-radius:inherit;background:#297554}
.acct-council-budget-metric.is-off-budget .acct-council-budget-track i{background:#a97430}
.acct-council-budget-track b{position:absolute;top:-2px;bottom:-2px;width:2px;transform:translateX(-1px);background:#173341}
.acct-council-budget-legend{display:flex;gap:13px;margin-top:8px;font-size:8pt;color:#485963}
.acct-council-budget-legend span{display:inline-flex;align-items:center;gap:4px}
.acct-council-budget-legend i{width:9px;height:4px;background:#297554}.acct-council-budget-legend b{width:2px;height:8px;background:#173341}
footer{margin-top:18px;padding-top:8px;border-top:1px solid #c9b077;color:#52636d;font-size:8pt}
@media print{body{margin:0;padding:0;max-width:none;print-color-adjust:exact}button{display:none}h3{break-after:avoid}}</style></head><body><button type="button" onclick="print()">Print or save PDF</button>${documentBody.outerHTML}<footer>AGAPAY · Prepared from posted Accounting entries</footer></body></html>`
  );
  win.document.close();
  win.focus();
}

function accountingOverviewFundSummary(fund: AccountingFund, fundActivity: AccountingReportRow[]) {
  const ledgerBalance = Number(
    fundActivity.find((row) => row.fundId === fund.id || row.code === fund.code)?.endingBalance || 0
  );
  const sourceId = String(fund.givingSourceId || fund.giving_source_id || '');
  const campaign = (currentParish?.campaigns || []).find(
    (item) => item.accountingFundId === fund.id || (sourceId && String(item.id || item.slug || '') === sourceId)
  );
  const raisedCents = Number(campaign?.raisedCents || 0);
  if (String(fund.givingSourceType || fund.giving_source_type) === 'campaign' && !ledgerBalance && raisedCents > 0) {
    return { amount: raisedCents, label: 'Campaign raised', campaignProgress: true };
  }
  return {
    amount: ledgerBalance,
    label: fund.restrictionType || fund.restriction_type || (Number(fund.isDefault) ? 'Unrestricted' : 'Fund'),
    campaignProgress: false,
  };
}

function accountingOverviewFundRank(fund: AccountingFund) {
  if (Number(fund.isDefault)) return 0;
  if (String(fund.givingSourceType || fund.giving_source_type) === 'campaign') return 1;
  if (/benevolence/i.test(`${fund.name || ''} ${fund.givingSourceId || fund.giving_source_id || ''}`)) return 2;
  return 3;
}

function accountingOverviewCash(position: AccountingReport) {
  return (position.rows || [])
    .filter((row) => row.category === 'asset' && /cash|checking|bank|undeposited/i.test(`${row.accountName || ''}`))
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);
}

function renderAccountingOverview(pane: HTMLElement) {
  const position = accountingOverviewFinancials.position || accountingData.reports.position || {},
    activities = accountingOverviewFinancials.activities || accountingData.reports.activities || {};
  const cash = accountingOverviewCash(position);
  const netAssets = Number(position.totals?.netAssets || 0),
    activity = Number(activities.totals?.changeInNetAssets || 0);
  const posted = accountingData.journals.filter((entry) => ['posted', 'reversed'].includes(entry.status));
  const drafts = accountingData.journals.filter((entry) => entry.status === 'draft').length;
  const payables = accountingOverviewSummaries.payables || accountingData.payables?.overview || {},
    banking: Partial<AccountingBanking> = accountingData.banking || {},
    close: Partial<AccountingCloseWorkspace> = accountingData.close || {};
  const payablesLoaded =
    !accountingOverviewSummaries.errors.payables &&
    Boolean(accountingData.payables?.overview || accountingOverviewSummaries.payables);
  const bankingLoaded =
    !accountingOverviewSummaries.errors.banking &&
    (accountingData.banking != null || accountingOverviewSummaries.openReconciliations != null);
  const closeLoaded =
    !accountingOverviewSummaries.errors.close &&
    (accountingData.close != null || accountingOverviewSummaries.activeCloses != null);
  const budgetsLoaded =
    !accountingOverviewSummaries.errors.budgets &&
    (accountingData.budgets != null || accountingOverviewSummaries.budgetCount != null);
  const fundActivity = accountingData.reports.fundActivity?.rows || [];
  const overviewFunds = accountingData.funds
    .map((fund) => ({ fund, summary: accountingOverviewFundSummary(fund, fundActivity) }))
    .sort(
      (a, b) =>
        accountingOverviewFundRank(a.fund) - accountingOverviewFundRank(b.fund) ||
        String(a.fund.name || '').localeCompare(String(b.fund.name || ''))
    );
  pane.innerHTML = `${accountingOverviewHero()}<div class="acct-suite-stats" data-accounting-overview-section="summary" role="region" aria-label="Financial summary">
      <div class="acct-suite-stat featured"><span>Cash on hand</span><strong>${accountingMoney(cash)}</strong><small>Across active cash and bank accounts</small></div>
      <div class="acct-suite-stat"><span>Total net assets</span><strong>${accountingMoney(netAssets)}</strong><small>${position.validation?.status === 'validated' ? 'Financial position is balanced' : 'Review the financial position'}</small></div>
      <div class="acct-suite-stat"><span>Current activity</span><strong>${accountingMoney(activity)}</strong><small>${activities.startDate && activities.endDate ? `${escapeHtml(activities.startDate)} to ${escapeHtml(activities.endDate)} · ` : ''}${posted.length} recent posted entries · ${drafts} recent draft${drafts === 1 ? '' : 's'}</small></div>
      <div class="acct-suite-stat"><span>Tracked funds</span><strong>${accountingData.funds.length}</strong><small>${accountingData.funds.filter((f) => String(f.restrictionType || f.restriction_type).startsWith('donor_restricted')).length} donor restricted</small></div>
    </div><div class="acct-suite-overview-grid"><div><div class="acct-suite-section-head"><h2>Needs attention</h2><span role="status">${accountingOverviewSummaries.loading ? 'Updating summaries…' : accountingOverviewSummaries.loadedAt ? `Updated ${new Date(accountingOverviewSummaries.loadedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Summary status'}</span><button type="button" class="acct-link" onclick="loadAccountingOverviewSummaries(true)" ${accountingOverviewSummaries.loading ? 'disabled' : ''}>Refresh summaries</button></div><div class="acct-suite-modules">
      <button class="acct-suite-module" onclick="setAccountingView('payables')"><span>Payables</span><strong>${accountingData.tier !== 'advanced_operations' ? 'Parish plan' : payablesLoaded ? accountingMoney(payables.openPayables) : accountingOverviewSummaryLabel('payables')}</strong><small>${accountingData.tier !== 'advanced_operations' ? 'Payables are available with Advanced Operations' : payablesLoaded ? `${payables.awaitingApproval || 0} awaiting approval` : accountingOverviewSummaries.errors.payables || 'Loading payable balances automatically'}</small></button>
      <button class="acct-suite-module" onclick="setAccountingView('banking')"><span>Banking</span><strong>${bankingLoaded ? `${accountingOverviewSummaries.openReconciliations ?? (banking.sessions || []).filter((item) => !['completed', 'voided'].includes(item.status)).length} open` : accountingOverviewSummaryLabel('banking')}</strong><small>${bankingLoaded ? 'Manage accounts and review statements' : accountingOverviewSummaries.errors.banking || 'Loading statement sessions automatically'}</small></button>
      <button class="acct-suite-module" onclick="setAccountingView('close')"><span>Period Close</span><strong>${closeLoaded ? `${accountingOverviewSummaries.activeCloses ?? (close.sessions || []).filter((item) => !['completed', 'voided'].includes(item.status)).length} active` : accountingOverviewSummaryLabel('close')}</strong><small>${closeLoaded ? `${accountingOverviewSummaries.completedCloses ?? (close.sessions || []).filter((item) => item.status === 'completed').length} completed closes` : accountingOverviewSummaries.errors.close || 'Loading period-close status automatically'}</small></button>
      <button class="acct-suite-module" onclick="setAccountingView('budgets')"><span>Budgets</span><strong>${accountingData.tier !== 'advanced_operations' ? 'Parish plan' : budgetsLoaded ? `${accountingOverviewSummaries.budgetCount ?? accountingData.budgets?.items.length} plans` : accountingOverviewSummaryLabel('budgets')}</strong><small>${accountingData.tier !== 'advanced_operations' ? 'Budgets are available with Advanced Operations' : budgetsLoaded ? 'Open budget versions and variance' : accountingOverviewSummaries.errors.budgets || 'Loading budget versions automatically'}</small></button>
      <button class="acct-suite-module" onclick="setAccountingView('integrations')"><span>Giving → Ledger</span><strong>Review postings</strong><small>Inspect source events and posting exceptions</small></button>
    </div><div class="acct-suite-activity"><div class="acct-suite-section-head"><h2>Recent posted activity</h2><button class="acct-link" onclick="setAccountingView('ledger')">View ledger →</button></div><div class="acct-table-wrap acct-overview-activity-table"><table class="acct-table"><colgroup><col class="date"><col class="entry"><col class="memo"><col class="amount"></colgroup><thead><tr><th>Date</th><th>Entry</th><th>Memo</th><th>Amount</th></tr></thead><tbody>${
      posted
        .slice(0, 5)
        .map(
          (entry) =>
            `<tr><td>${accountingDate(entry.postingDate || entry.entryDate)}</td><td><strong>${escapeHtml(entry.entryNumber || entry.id || '')}</strong></td><td>${escapeHtml(entry.description || entry.memo || '')}</td><td>${accountingMoney(entry.totalDebits || entry.total_debits)}</td></tr>`
        )
        .join('') || '<tr><td colspan="4">Posted activity will appear here.</td></tr>'
    }</tbody></table></div></div></div>
      <aside><div class="acct-suite-section-head"><h2>Fund balances</h2><span>${overviewFunds.length} active</span></div><div class="acct-suite-funds">${overviewFunds.map(({ fund, summary }) => `<div class="acct-suite-fund ${summary.campaignProgress ? 'campaign-progress' : ''}"><div><strong>${escapeHtml(fund.name)}</strong><span>${accountingMoney(summary.amount)}</span></div><small>${escapeHtml(summary.label)}</small></div>`).join('') || '<div class="acct-suite-fund"><strong>No funds configured</strong></div>'}</div><div class="acct-suite-health"><strong>Financial integrity: ${position.validation?.status === 'validated' ? 'healthy' : 'needs review'}</strong><p>The trial balance and financial-position equation are checked whenever reports load.</p></div></aside></div>`;
}

function accountingRegisterModel() {
  const options = accountingData.accounts
    .filter((item) => ['asset', 'liability'].includes(String(item.category || '').toLowerCase()))
    .map((item) => ({
      id: item.id,
      number: String(item.accountNumber || item.account_number || ''),
      name: item.name || 'Account',
      category: item.category,
    }))
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  if (!options.some((account) => account.number === accountingLedgerAccountNumber)) {
    accountingLedgerAccountNumber =
      options.find((account) => /checking|cash|bank/i.test(account.name))?.number || options[0]?.number || '';
  }
  const account = options.find((item) => item.number === accountingLedgerAccountNumber) ||
    options[0] || { number: '', name: 'Account register' };
  const configuration = accountingData.accounts.find(
    (item) => String(item.accountNumber || item.account_number || '') === account.number
  );
  const creditNormal =
    String(configuration?.normalBalance || configuration?.normal_balance || '').toLowerCase() === 'credit';
  let balance = 0;
  const chronological = accountingData.ledger
    .filter((row) => String(row.accountNumber || row.account_number || '') === account.number)
    .sort(
      (a, b) =>
        String(a.postingDate || a.entryDate || a.date || '').localeCompare(
          String(b.postingDate || b.entryDate || b.date || '')
        ) || String(a.entryNumber || '').localeCompare(String(b.entryNumber || ''))
    )
    .map((row) => {
      const debit = Number(row.debitAmount ?? row.debit_amount ?? 0);
      const credit = Number(row.creditAmount ?? row.credit_amount ?? 0);
      balance += creditNormal ? credit - debit : debit - credit;
      return { ...row, registerBalance: balance };
    });
  const query = accountingLedgerSearch.trim().toLowerCase();
  const visible = query
    ? chronological.filter((row) =>
        [row.entryNumber, row.description, row.fundName, row.fund_name, row.sourceType]
          .join(' ')
          .toLowerCase()
          .includes(query)
      )
    : chronological;
  return {
    account,
    configuration,
    options,
    rows: accountingLedgerNewestFirst ? [...visible].reverse() : visible,
    balance,
    debits: chronological.reduce((sum, row) => sum + Number(row.debitAmount ?? row.debit_amount ?? 0), 0),
    credits: chronological.reduce((sum, row) => sum + Number(row.creditAmount ?? row.credit_amount ?? 0), 0),
  };
}

function accountingRegisterEntryForm(register: ReturnType<typeof accountingRegisterModel>) {
  const selectedAccountId = register.configuration?.id || register.account.id || '';
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  const fundOptions = accountingData.funds
    .map(
      (fund) =>
        `<option value="${escapeAttr(fund.id)}" ${fund.id === defaultFund?.id ? 'selected' : ''}>${escapeHtml(fund.code)} · ${escapeHtml(fund.name)}</option>`
    )
    .join('');
  const accountOptions = accountingData.accounts
    .filter((account) => account.id !== selectedAccountId)
    .map(
      (account) =>
        `<option value="${escapeAttr(account.id)}" data-default-fund="${escapeAttr(account.defaultFundId || '')}">${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`
    )
    .join('');
  const revenueOptions = accountingData.accounts
    .filter((account) => account.category === 'revenue')
    .map(
      (account) =>
        `<option value="${escapeAttr(account.id)}" data-default-fund="${escapeAttr(account.defaultFundId || '')}">${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`
    )
    .join('');
  const today = new Date().toISOString().slice(0, 10);
  const transaction = `<form class="acct-register-entry-form" onsubmit="submitAccountingRegisterEntry(event,'transaction')"><div class="acct-register-entry-grid"><label>Date<input name="entryDate" type="date" required value="${today}"></label><label>Payee / source<input name="payee" maxlength="120" required placeholder="Who was paid or who sent this?"></label><label>Offset account<select name="offsetAccountId" required onchange="applyAccountingRegisterDefaultFund(this)"><option value="">Choose account</option>${accountOptions}</select></label><label>Fund<select name="fundId" required>${fundOptions}</select></label><label>Check / reference<input name="reference" maxlength="60" placeholder="Optional"></label><label class="wide">Comment<input name="comment" maxlength="240" placeholder="What was this for?"></label><label>Payment<input name="payment" inputmode="decimal" type="number" min="0" step="0.01" placeholder="0.00"></label><label>Deposit<input name="deposit" inputmode="decimal" type="number" min="0" step="0.01" placeholder="0.00"></label></div><div class="acct-register-entry-foot"><span class="acct-form-status">Enter either a payment or a deposit.</span><button class="acct-primary">Post transaction</button></div></form>`;
  const contribution = `<form class="acct-register-entry-form" onsubmit="submitAccountingRegisterEntry(event,'contribution')"><div class="acct-register-entry-grid contribution"><label>Date<input name="entryDate" type="date" required value="${today}"></label><label>Contributor<input name="payee" maxlength="120" required placeholder="Name or contribution source"></label><label>Contribution account<select name="offsetAccountId" required onchange="applyAccountingRegisterDefaultFund(this)"><option value="">Choose income account</option>${revenueOptions}</select></label><label>Fund<select name="fundId" required>${fundOptions}</select></label><label class="wide">Comment<input name="comment" maxlength="240" placeholder="Contribution details"></label><label>Deposit amount<input name="deposit" inputmode="decimal" type="number" min="0.01" step="0.01" required placeholder="0.00"></label></div><div class="acct-register-entry-foot"><span class="acct-form-status">The contribution will increase this register account and the selected fund.</span><button class="acct-primary">Post contribution</button></div></form>`;
  return `<section class="acct-register-entry"><div class="acct-register-entry-tabs"><button type="button" class="${accountingRegisterEntryMode === 'transaction' ? 'active' : ''}" onclick="setAccountingRegisterEntryMode('transaction')">＋ Deposit / Payment</button><button type="button" class="${accountingRegisterEntryMode === 'contribution' ? 'active' : ''}" onclick="setAccountingRegisterEntryMode('contribution')">＋ Contribution</button></div>${accountingRegisterEntryMode === 'contribution' ? contribution : transaction}</section>`;
}

function accountingRecurringPanel(register: ReturnType<typeof accountingRegisterModel>) {
  const items = accountingData.recurring || [],
    active = items.filter((item) => item.status === 'active');
  if (accountingRecurringEditor) {
    const item = accountingRecurringEditor,
      registerAccounts = accountingData.accounts.filter((account) => ['asset', 'liability'].includes(account.category)),
      expenses = accountingData.accounts.filter((account) => account.category === 'expense'),
      defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
    return `<section class="acct-recurring-panel"><div class="acct-recurring-head"><div><span class="acct-kicker">${item.id ? 'Edit schedule' : 'New recurring expense'}</span><h2>${item.id ? escapeHtml(item.name) : 'Set it once. Let AGAPAY post it.'}</h2><p>Due expenses are posted automatically each morning with an auditable journal entry.</p></div><button class="acct-refresh" onclick="accountingRecurringEditor=null;renderAccountingPane()">Cancel</button></div><form class="acct-recurring-form" onsubmit="saveAccountingRecurring(event)"><label>Schedule name<input name="name" required maxlength="120" value="${escapeAttr(item.name || '')}" placeholder="Monthly internet bill"></label><label>Payee<input name="payee" required maxlength="120" value="${escapeAttr(item.payee || '')}" placeholder="Internet provider"></label><label>Pay from<select name="registerAccountId" required>${registerAccounts.map((account) => `<option value="${escapeAttr(account.id)}" ${(item.registerAccountId || register.configuration?.id) === account.id ? 'selected' : ''}>${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`).join('')}</select></label><label>Expense account<select name="expenseAccountId" required onchange="applyAccountingRegisterDefaultFund(this)"><option value="">Choose expense</option>${expenses.map((account) => `<option value="${escapeAttr(account.id)}" data-default-fund="${escapeAttr(account.defaultFundId || '')}" ${item.expenseAccountId === account.id ? 'selected' : ''}>${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`).join('')}</select></label><label>Fund<select name="fundId" required>${accountingData.funds.map((fund) => `<option value="${escapeAttr(fund.id)}" ${(item.fundId || defaultFund?.id) === fund.id ? 'selected' : ''}>${escapeHtml(fund.code)} · ${escapeHtml(fund.name)}</option>`).join('')}</select></label><label>Amount<input name="amountDollars" required type="number" min=".01" step=".01" value="${item.amount ? (item.amount / 100).toFixed(2) : ''}" placeholder="0.00"></label><label>Frequency<select name="frequency">${[
      ['weekly', 'Weekly'],
      ['biweekly', 'Every two weeks'],
      ['monthly', 'Monthly'],
      ['quarterly', 'Quarterly'],
      ['annual', 'Annually'],
    ]
      .map(
        ([value, label]) => `<option value="${value}" ${item.frequency === value ? 'selected' : ''}>${label}</option>`
      )
      .join(
        ''
      )}</select></label><label>Next posting date<input name="nextPostingDate" required type="date" value="${escapeAttr(item.nextPostingDate || new Date().toISOString().slice(0, 10))}"></label><label>End date <small>Optional</small><input name="endDate" type="date" value="${escapeAttr(item.endDate || '')}"></label><label class="wide">Description<input name="description" maxlength="240" value="${escapeAttr(item.description || '')}" placeholder="What is this recurring expense for?"></label><div class="acct-recurring-foot"><span class="acct-form-status"></span><button class="acct-primary">${item.id ? 'Save schedule' : 'Start schedule'}</button></div></form></section>`;
  }
  return `<section class="acct-recurring-panel compact"><div class="acct-recurring-head"><div><span class="acct-kicker">Automation</span><h2>Recurring expenses</h2><p>${active.length} active schedule${active.length === 1 ? '' : 's'} · Due transactions post automatically each morning.</p></div><button class="acct-primary" onclick="accountingRecurringEditor={};renderAccountingPane()">＋ Schedule expense</button></div><div class="acct-recurring-list">${items.map((item) => `<article><div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.payee)} · ${escapeHtml(item.expenseAccount)} · ${escapeHtml(item.fund)}</small></div><span>${accountingMoney(item.amount)}<small>${escapeHtml(item.frequency)} · next ${accountingDate(item.nextPostingDate)}</small></span><i class="acct-status ${item.status === 'active' ? 'posted' : ''}">${escapeHtml(item.status)}</i><div><button onclick="editAccountingRecurring('${escapeAttr(item.id)}')">Edit</button>${item.status === 'active' ? `<button onclick="toggleAccountingRecurring('${escapeAttr(item.id)}',${item.version},'paused')">Pause</button>` : item.status === 'paused' ? `<button onclick="toggleAccountingRecurring('${escapeAttr(item.id)}',${item.version},'active')">Resume</button>` : ''}</div></article>`).join('') || '<div class="acct-fund-account-empty">No recurring expenses yet.</div>'}</div></section>`;
}

function accountingPledgeAccountSetting(settings: AccountingIntegrationSettings = {}) {
  const revenue = accountingData.accounts.filter((account) => account.category === 'revenue');
  return `<label>Pledge comparison account<select id="accountingPledgeComparisonAccount"><option value="">Not configured</option>${revenue.map((account) => `<option value="${escapeAttr(account.id)}" ${settings.pledgeComparisonAccountId === account.id ? 'selected' : ''}>${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`).join('')}</select><small>Choose the general stewardship/offering revenue account. AGAPAY will not guess or change a budget line.</small></label>`;
}

async function submitAccountingSimpleIncome(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget,
    status = form.querySelector<HTMLElement>('.acct-form-status')!,
    button = form.querySelector<HTMLButtonElement>('button[type="submit"],button.acct-primary')!;
  const raw = Object.fromEntries(new FormData(form)) as Record<string, string | number>,
    splitEnabled = form.dataset.splitEnabled === '1';
  if (button.disabled) return;
  const splits = collectAccountingIncomeSplits(form);
  const amount = splitEnabled
    ? Math.round(Number(form.querySelector<HTMLInputElement>('[data-income-total]')!.value) * 100)
    : splits[0]?.amount;
  const allocated = splits.reduce((sum, split) => sum + split.amount, 0);
  if (
    !raw.depositAccountId ||
    !raw.entryDate ||
    !String(raw.description || '').trim() ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    splits.some(
      (split) => !split.revenueAccountId || !split.fundId || !Number.isSafeInteger(split.amount) || split.amount <= 0
    ) ||
    (splitEnabled && allocated !== amount)
  ) {
    status.textContent = 'Complete every field and enter an amount greater than zero.';
    return;
  }
  const secondDepositAccountId = String(raw.secondDepositAccountId || '');
  const secondAmountEntered = String(raw.secondDepositAmount || '');
  const splitBetweenBanks = Boolean(secondDepositAccountId || secondAmountEntered);
  const secondDepositAmount = Math.round(Number(secondAmountEntered) * 100);
  if (splitBetweenBanks) {
    if (!secondDepositAccountId || secondDepositAccountId === raw.depositAccountId) {
      status.textContent = 'Choose two different bank accounts.';
      return;
    }
    if (!Number.isSafeInteger(secondDepositAmount) || secondDepositAmount <= 0 || secondDepositAmount >= amount) {
      status.textContent =
        'Enter an amount for the second account that is greater than zero and less than the check total.';
      return;
    }
  }
  button.disabled = true;
  status.textContent = 'Recording income…';
  const endpoint =
    splitBetweenBanks || (splitEnabled && splits.length > 1) ? '/simple/split-deposits' : '/simple/deposits';
  const body =
    endpoint === '/simple/split-deposits'
      ? {
          entryDate: raw.entryDate,
          description: String(raw.description).trim(),
          depositAccountId: raw.depositAccountId,
          ...(splitBetweenBanks ? { secondDepositAccountId, secondDepositAmount } : {}),
          amount,
          splits,
          correlationId: `split-income-ui-${Date.now()}`,
        }
      : {
          entryDate: raw.entryDate,
          description: String(raw.description).trim(),
          depositAccountId: raw.depositAccountId,
          revenueAccountId: splits[0].revenueAccountId,
          fundId: splits[0].fundId,
          amount,
          correlationId: `simple-income-ui-${Date.now()}`,
        };
  const response = await fetch(accountingApi(endpoint), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response) {
    status.textContent = 'Could not confirm the deposit. Check Recent Activity before retrying.';
    button.disabled = false;
    return;
  }
  const payload = await (response.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!response.ok) {
    status.textContent = payload.message || payload.error || 'Unable to record this income.';
    button.disabled = false;
    return;
  }
  accountingSimpleIncomeMessage = `${accountingMoney(amount)} was recorded successfully.`;
  await loadAccountingTab(true);
  accountingView = 'income';
  renderAccountingPane();
}

async function submitAccountingInKindGift(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget,
    status = form.querySelector<HTMLElement>('.acct-simple-income-foot .acct-form-status')!,
    button = form.querySelector<HTMLButtonElement>('button.acct-primary')!;
  const raw = Object.fromEntries(new FormData(form)) as Record<string, string | number>,
    amount = Math.round(Number(raw.amount) * 100);
  if (
    !String(raw.itemDescription || '').trim() ||
    !String(raw.valuationBasis || '').trim() ||
    !raw.debitAccountId ||
    !raw.fundId ||
    !raw.entryDate ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    status.textContent = 'Describe the gift, explain its valuation, and complete every required field.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Posting non-cash gift…';
  const response = await fetch(accountingApi('/simple/in-kind-gifts'), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entryDate: raw.entryDate,
      itemDescription: String(raw.itemDescription).trim(),
      donorName: String(raw.donorName || '').trim(),
      valuationBasis: String(raw.valuationBasis).trim(),
      debitAccountId: raw.debitAccountId,
      fundId: raw.fundId,
      amount,
      correlationId: `in-kind-gift-ui-${Date.now()}`,
    }),
  });
  const payload = await (response.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!response.ok) {
    status.textContent = payload.message || payload.error || 'Unable to record this non-cash gift.';
    button.disabled = false;
    return;
  }
  accountingInKindGiftMessage = `${accountingMoney(amount)} for ${String(raw.itemDescription).trim()} posted as a balanced non-cash gift.`;
  await loadAccountingTab(true);
  accountingSimpleEntryMode = 'in-kind';
  accountingView = 'income';
  renderAccountingPane();
}
