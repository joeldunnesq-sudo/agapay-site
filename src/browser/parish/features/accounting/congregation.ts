'use strict';

/* exported renderCongregationFinance */

function congregationAmount(cents: number | null) {
  if (cents === null) return 'Unavailable';
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

function congregationGiving(rows: AccountingReportRow[]) {
  const standardGiving = new Set(['4000', '4010', '4030', '4040']);
  const designated = accountingData.setup?.settings?.pledgeComparisonAccountId;
  const applies = ({ accountId, accountNumber }: { accountId?: string; accountNumber?: string }) =>
    Boolean((designated && accountId === designated) || standardGiving.has(accountNumber || ''));
  const gifts = rows.filter((row) => row.category === 'revenue' && applies(row));
  const hasGivingAccount = accountingData.accounts.some(
    (account) =>
      account.category === 'revenue' && applies({ accountId: account.id, accountNumber: account.accountNumber })
  );
  return hasGivingAccount || gifts.length ? gifts.reduce((sum, row) => sum + Number(row.amount || 0), 0) : null;
}

async function congregationBudget(end: string): Promise<Pick<CongregationFinanceReport, 'budget' | 'budgetNote'>> {
  const fiscalStart = accountingData.setup?.currentFiscalYear?.startDate;
  if (!fiscalStart || end < fiscalStart)
    return { budget: null, budgetNote: 'An approved budget comparison is unavailable for this month.' };
  const result = await accountingCouncilBudget(fiscalStart, end).catch(() => ({
    report: undefined,
    note: 'The approved budget comparison could not load.',
  }));
  if (!result?.report)
    return { budget: null, budgetNote: result?.note || 'An approved budget comparison is unavailable.' };
  const { rows } = result.report;
  const line = (category: string, label: string) => ({
    label,
    actual: rows.filter((row) => row.category === category).reduce((sum, row) => sum + Number(row.actual || 0), 0),
    planned: rows.filter((row) => row.category === category).reduce((sum, row) => sum + Number(row.budget || 0), 0),
  });
  return { budget: [line('revenue', 'Income'), line('expense', 'Spending')], budgetNote: '' };
}

async function readCongregationFinance(month: string): Promise<CongregationFinanceReport> {
  const [year, number] = month.split('-').map(Number);
  const monthStart = new Date(Date.UTC(year, number - 1, 1));
  const start = monthStart.toISOString().slice(0, 10);
  const end = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    monthStart
  );
  const query = new URLSearchParams({ from: start, to: end });
  const parish = currentParish?.parishName || currentParish?.name || 'Your parish';
  const [{ report: activity }, { report: funds }, budget] = await Promise.all([
    accountingDeskRead<{ report: AccountingReport }>(`/reports/statement-of-activities?${query}`),
    accountingDeskRead<{ report: AccountingReport }>(`/reports/fund-activity?${query}`),
    congregationBudget(end),
  ]);
  if (!Array.isArray(activity?.rows) || !Number.isFinite(activity.totals?.expenses) || !Array.isArray(funds?.rows))
    throw new Error('Monthly giving, spending, or fund balances are unavailable. Please try again.');
  const restricted = funds.rows
    .filter((fund) => fund.restrictionType?.startsWith('donor_restricted') && Number(fund.endingBalance))
    .map((fund) => ({ name: String(fund.name || 'Restricted fund'), balance: Number(fund.endingBalance) }))
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));
  const remainder = restricted.slice(9);
  const grouped =
    remainder.length > 1
      ? [
          ...restricted.slice(0, 9),
          {
            name: `Other restricted funds (${remainder.length})`,
            balance: remainder.reduce((sum, fund) => sum + fund.balance, 0),
          },
        ]
      : restricted;
  return {
    parish,
    month,
    label,
    giving: congregationGiving(activity.rows),
    spending: activity.totals!.expenses,
    funds: grouped,
    restrictedTotal: restricted.reduce((sum, fund) => sum + fund.balance, 0),
    ...budget,
  };
}

function congregationFinancePreview(report: CongregationFinanceReport) {
  const budget = report.budget
    ?.map(({ label, actual, planned }) => {
      const scale = Math.max(1, actual, planned);
      const fill = (Math.max(0, actual) / scale) * 100;
      const marker = (Math.max(0, planned) / scale) * 100;
      return `<div><strong>${label}</strong><span>${congregationAmount(actual)} actual · ${planned > 0 ? congregationAmount(planned) + ' planned' : 'No planned amount'}</span>
      <div class="acct-council-budget-track" aria-hidden="true"><i style="width:${fill}%"></i>${planned > 0 ? `<b style="left:${marker}%"></b>` : ''}</div></div>`;
    })
    .join('');
  const funds = report.funds
    .map((fund) => `<li><span>${escapeHtml(fund.name)}</span><strong>${congregationAmount(fund.balance)}</strong></li>`)
    .join('');
  return `<article class="acct-congregation-sheet">
    <header><p>${escapeHtml(report.parish)}</p><h2>Congregation Finance Summary</h2><p>${escapeHtml(report.label)}</p></header>
    <dl class="acct-congregation-totals"><div><dt>Giving received</dt><dd>${congregationAmount(report.giving)}</dd></div><div><dt>Spending</dt><dd>${congregationAmount(report.spending)}</dd></div></dl>
    <section class="acct-congregation-budget"><h3>Budget progress</h3>
      ${budget ? `<p>Fiscal year to date through ${escapeHtml(report.label)}. The line marks the approved budget.</p><div class="acct-congregation-budget-grid">${budget}</div>` : `<p>${escapeHtml(report.budgetNote)}</p>`}
    </section>
    <section><div class="acct-congregation-restricted"><h3>Restricted fund balances</h3><strong>${congregationAmount(report.restrictedTotal)} total</strong></div>
      ${funds ? `<ul class="acct-congregation-funds">${funds}</ul>` : '<p>No restricted fund balances at month end.</p>'}
    </section>
  </article>`;
}

function renderCongregationFinance(pane: HTMLElement) {
  pane.innerHTML = `<section class="acct-congregation">
    <div class="acct-congregation-controls"><label>Report month <input type="month" min="2000-01" required></label>
      <button type="button" class="acct-primary" disabled>Download PDF</button><p role="status"></p></div>
    <div class="acct-congregation-preview" aria-busy="true"></div>
  </section>`;
  const month = pane.querySelector<HTMLInputElement>('input[type=month]')!;
  const button = pane.querySelector<HTMLButtonElement>('.acct-congregation-controls button')!;
  const status = pane.querySelector<HTMLElement>('.acct-congregation-controls [role=status]')!;
  const preview = pane.querySelector<HTMLElement>('.acct-congregation-preview')!;
  const now = new Date();
  month.max = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1)).toISOString().slice(0, 7);
  month.value = month.max;
  const parishId = currentParish?.parishId;
  let request = 0;
  let ready: CongregationFinanceReport | null = null;
  const isOpen = () => month.isConnected && currentParish?.parishId === parishId;

  const load = async () => {
    const sequence = ++request;
    ready = null;
    preview.replaceChildren();
    button.disabled = true;
    if (!month.validity.valid || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month.value)) {
      preview.setAttribute('aria-busy', 'false');
      status.textContent = 'Choose a completed reporting month.';
      return;
    }
    status.textContent = 'Preparing the summary…';
    preview.setAttribute('aria-busy', 'true');
    try {
      const report = await readCongregationFinance(month.value);
      if (sequence !== request || !isOpen()) return;
      ready = report;
      preview.innerHTML = congregationFinancePreview(report);
      button.disabled = false;
      status.textContent = '';
    } catch (error) {
      if (sequence === request && isOpen()) status.textContent = (error as Error).message;
    } finally {
      if (sequence === request && isOpen()) preview.setAttribute('aria-busy', 'false');
    }
  };

  month.addEventListener('change', () => void load());
  button.addEventListener('click', async () => {
    const report = ready;
    if (!report || !isOpen()) return;
    button.disabled = true;
    status.textContent = 'Preparing the PDF…';
    try {
      const { createCongregationFinancePdf } = await import('/parish/accounting-report-pdf.js?v=20261209congregation1');
      const bytes = await createCongregationFinancePdf(report);
      if (!isOpen()) return;
      downloadBlob(`congregation-finance-${report.month}.pdf`, new Blob([bytes], { type: 'application/pdf' }));
      if (ready === report) status.textContent = 'PDF ready.';
    } catch (error) {
      if (isOpen() && ready === report) status.textContent = (error as Error).message || 'Unable to download the PDF.';
    } finally {
      if (isOpen() && ready === report) button.disabled = false;
    }
  });
  void load();
}
