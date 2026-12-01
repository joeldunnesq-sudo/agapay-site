'use strict';

// Parish dashboard accounting: ledger.
// Classic script; preserve global names used by the dashboard and inline actions.

async function submitAccountingRegisterEntry(
  event: AccountingFormEvent,
  kind: 'contribution' | 'transaction' | 'paid-expense' | 'asset-purchase'
) {
  event.preventDefault();
  const form = event.currentTarget,
    status = form.querySelector<HTMLElement>('.acct-form-status')!,
    button = form.querySelector<HTMLButtonElement>('button[type="submit"],button.acct-primary')!;
  if (button.disabled) return;
  const data = Object.fromEntries(new FormData(form)) as Record<string, string | number>;
  const assetPurchase = kind === 'asset-purchase';
  const register = kind === 'paid-expense' || assetPurchase ? null : accountingRegisterModel(),
    registerAccountId = register ? register.configuration?.id || register.account.id || '' : data.registerAccountId;
  const payment = Math.round(Number(data.payment || 0) * 100),
    deposit = Math.round(Number(data.deposit || 0) * 100);
  const amount = kind === 'contribution' ? deposit : payment || deposit;
  if (
    !form.dataset.purchaseEntryId &&
    (!registerAccountId ||
      !data.offsetAccountId ||
      !data.fundId ||
      !data.entryDate ||
      !data.payee ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      (kind === 'transaction' && payment > 0 && deposit > 0))
  ) {
    status.textContent =
      kind === 'contribution'
        ? 'Complete every required field and enter a contribution amount.'
        : 'Complete every required field and enter either a payment or a deposit.';
    status.className = 'acct-form-status error';
    return;
  }
  const detail = [data.payee, data.comment, data.reference ? `Ref ${data.reference}` : ''].filter(Boolean).join(' · ');
  const lines =
    kind === 'contribution' || deposit > 0
      ? [
          { accountId: registerAccountId, fundId: data.fundId, description: detail, debitAmount: amount },
          { accountId: data.offsetAccountId, fundId: data.fundId, description: detail, creditAmount: amount },
        ]
      : [
          { accountId: data.offsetAccountId, fundId: data.fundId, description: detail, debitAmount: amount },
          { accountId: registerAccountId, fundId: data.fundId, description: detail, creditAmount: amount },
        ];
  button.disabled = true;
  status.className = 'acct-form-status';
  status.textContent = 'Creating the balanced entry…';
  try {
    let entry: { id: string; version: number };
    if (assetPurchase && form.dataset.purchaseEntryId) {
      entry = { id: form.dataset.purchaseEntryId, version: Number(form.dataset.purchaseEntryVersion) };
    } else {
      const createResponse = await fetch(accountingApi('/journals'), {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryDate: data.entryDate,
          description: detail,
          sourceType: kind === 'contribution' ? 'manual_register_contribution' : 'manual_register_transaction',
          lines,
        }),
      });
      const created = await (createResponse.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
      if (!createResponse.ok) throw new Error(created.message || created.error || 'Unable to create this transaction.');
      entry = created.entry;
      if (assetPurchase) {
        form.dataset.purchaseEntryId = entry.id;
        form.dataset.purchaseEntryVersion = String(entry.version);
        form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach((field) => {
          field.disabled = true;
        });
      }
    }
    if (!assetPurchase || form.dataset.purchaseValidated !== '1') {
      const validationResponse = await fetch(accountingApi(`/journals/${encodeURIComponent(entry.id)}/validate`), {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: entry.version }),
      });
      const validation = await (validationResponse.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
      if (!validationResponse.ok || !validation.validation?.ok)
        throw new Error(
          (validation.validation?.issues || [validation.message || 'The entry could not be validated.'])
            .join(' · ')
            .replaceAll('_', ' ')
        );
      if (assetPurchase) form.dataset.purchaseValidated = '1';
    }
    status.textContent = 'Posting to the ledger…';
    const key = `register-ui-${entry.id}-${entry.version}`;
    const postResponse = await fetch(accountingApi(`/journals/${encodeURIComponent(entry.id)}/post`), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion: entry.version, idempotencyKey: key, requestHash: key }),
    });
    const posted = await (postResponse.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
    if (!postResponse.ok) throw new Error(posted.message || posted.error || 'Unable to post this transaction.');
    if (assetPurchase) {
      if (!form.isConnected) return;
      const registerButton = document.createElement('button');
      registerButton.type = 'button';
      registerButton.className = 'acct-primary';
      registerButton.textContent = 'Register this asset';
      registerButton.addEventListener('click', async () => {
        await setAccountingView('assets');
        if (accountingView === 'assets') await newAccountingAsset(entry.id);
      });
      status.textContent = 'Purchase posted. Register the asset from this entry.';
      form.replaceChildren(status, registerButton);
      registerButton.focus();
      return;
    }
    if (kind === 'paid-expense') accountingExpenseReceipt.text = `${accountingMoney(amount)} expense recorded.`;
    if (form.isConnected) await loadAccountingTab(true);
  } catch (error) {
    status.textContent = (error as Error).message || 'Unable to post this transaction.';
    status.className = 'acct-form-status error';
    button.disabled = false;
    if (assetPurchase && form.dataset.purchaseEntryId) button.textContent = 'Retry posting purchase';
  }
}

function editAccountingRecurring(id: string) {
  accountingRecurringEditor = (accountingData.recurring || []).find((item) => item.id === id) || null;
  renderAccountingPane();
}

async function saveAccountingRecurring(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget,
    status = form.querySelector<HTMLElement>('.acct-form-status')!,
    body = Object.fromEntries(new FormData(form)) as Record<string, string | number>;
  body.amount = Math.round(Number(body.amountDollars || 0) * 100);
  delete body.amountDollars;
  if (accountingRecurringEditor?.id) body.expectedVersion = accountingRecurringEditor.version;
  status.textContent = 'Saving schedule…';
  const response = await fetch(
      accountingApi(
        accountingRecurringEditor?.id
          ? `/recurring-transactions/${encodeURIComponent(accountingRecurringEditor.id)}`
          : '/recurring-transactions'
      ),
      {
        method: accountingRecurringEditor?.id ? 'PATCH' : 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    ),
    payload = await (response.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!response.ok) {
    status.textContent = payload.message || payload.error || 'Unable to save this recurring expense.';
    status.className = 'acct-form-status error';
    return;
  }
  accountingRecurringEditor = null;
  await loadAccountingTab(true);
}

async function toggleAccountingRecurring(id: string, expectedVersion: number, status: string) {
  const response = await fetch(accountingApi(`/recurring-transactions/${encodeURIComponent(id)}`), {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion, status }),
    }),
    payload = await (response.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!response.ok) {
    alert(payload.message || payload.error || 'Unable to update this recurring expense.');
    return;
  }
  await loadAccountingTab(true);
}

function journalLineTemplate(line: AccountingJournalLine = {}) {
  const accountOptions = accountingData.accounts
    .map(
      (account) =>
        `<option value="${escapeAttr(account.id)}" data-default-fund="${escapeAttr(account.defaultFundId || '')}" ${line.accountId === account.id ? 'selected' : ''}>${escapeHtml(account.accountNumber)} · ${escapeHtml(account.name)}</option>`
    )
    .join('');
  const fundOptions = accountingData.funds
    .map(
      (fund) =>
        `<option value="${escapeAttr(fund.id)}" ${line.fundId === fund.id ? 'selected' : ''}>${escapeHtml(fund.code)} · ${escapeHtml(fund.name)}</option>`
    )
    .join('');
  return `<div class="acct-journal-line"><label>Account<select data-journal-account><option value="">Choose account</option>${accountOptions}</select></label><label>Fund<select data-journal-fund><option value="">Choose fund</option>${fundOptions}</select></label><label>Debit<input data-journal-debit inputmode="decimal" type="number" min="0" step="0.01" value="${line.debitAmount ? (line.debitAmount / 100).toFixed(2) : ''}" placeholder="0.00"></label><label>Credit<input data-journal-credit inputmode="decimal" type="number" min="0" step="0.01" value="${line.creditAmount ? (line.creditAmount / 100).toFixed(2) : ''}" placeholder="0.00"></label><button type="button" class="acct-remove-line" onclick="removeAccountingJournalLine(this)" aria-label="Remove line">×</button></div>`;
}

function renderAccountingJournalEditor(pane: HTMLElement = document.getElementById('accountingPane') as HTMLElement) {
  if (!pane || !accountingJournalEditor) return;
  const draft = accountingJournalEditor!;
  pane.innerHTML = `<section class="acct-journal-editor"><div class="acct-list-head"><div><span class="acct-kicker">${draft.id ? 'Draft journal entry' : 'New journal entry'}</span><h2>${draft.id ? escapeHtml(draft.description || 'Untitled draft') : 'Record a balanced entry'}</h2></div><button type="button" class="acct-refresh" onclick="closeAccountingJournal()">Back to entries</button></div><div class="acct-journal-meta"><label>Entry date<input id="accountingJournalDate" type="date" value="${escapeAttr(draft.entryDate)}"></label><label>Description<input id="accountingJournalDescription" type="text" maxlength="240" value="${escapeAttr(draft.description || '')}" placeholder="Describe the transaction"></label></div><div class="acct-journal-lines-head"><span>Lines</span><span>Every debit must be matched by a credit.</span></div><div id="accountingJournalLines">${draft.lines.map(journalLineTemplate).join('')}</div><button type="button" class="acct-add-line" onclick="addAccountingJournalLine()">+ Add line</button><div class="acct-journal-foot"><div id="accountingJournalBalance" class="acct-balance"></div><div id="accountingJournalValidation" class="acct-validation"></div><div class="acct-journal-actions"><button type="button" class="acct-refresh" onclick="saveAccountingJournal(false)">Save draft</button><button type="button" class="acct-primary" onclick="saveAccountingJournal(true)">Validate entry</button></div></div></section>${draft.id ? '<section class="acct-card"><div data-accounting-attachments></div></section>' : ''}`;
  updateAccountingJournalBalance();
  pane.querySelectorAll<HTMLElement>('.acct-journal-line').forEach(bindAccountingJournalLine);
  if (draft.id)
    renderAccountingAttachments(
      'journal_entry',
      draft.id,
      pane.querySelector<HTMLElement>('[data-accounting-attachments]')!
    );
}

function bindAccountingJournalLine(row: Element) {
  row
    .querySelectorAll<HTMLInputElement>('[data-journal-debit],[data-journal-credit]')
    .forEach((input) => input.addEventListener('input', updateAccountingJournalBalance));
  row.querySelector<HTMLSelectElement>('[data-journal-account]')?.addEventListener('change', (event) => {
    const defaultFundId = (event.target as HTMLSelectElement).selectedOptions[0]?.dataset.defaultFund || '';
    const fundSelect = row.querySelector<HTMLSelectElement>('[data-journal-fund]')!;
    if (defaultFundId && fundSelect) fundSelect.value = defaultFundId;
  });
}

function newAccountingJournal() {
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  accountingJournalEditor = {
    id: '',
    version: 0,
    entryDate: new Date().toISOString().slice(0, 10),
    description: '',
    lines: [{ fundId: defaultFund?.id || '' }, { fundId: defaultFund?.id || '' }],
  };
  renderAccountingPane();
}

async function editAccountingJournal(id: string) {
  const res = await fetch(accountingApi(`/journals/${encodeURIComponent(id)}`), { headers: authHeaders() });
  const payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    alert(payload.message || payload.error || 'Unable to open this draft.');
    return;
  }
  accountingJournalEditor = payload.entry;
  renderAccountingPane();
}

function closeAccountingJournal() {
  accountingJournalEditor = null;
  renderAccountingPane();
}

function addAccountingJournalLine() {
  const holder = document.getElementById('accountingJournalLines') as HTMLElement;
  const defaultFund = accountingData.funds.find((fund) => Number(fund.isDefault)) || accountingData.funds[0];
  if (holder) holder.insertAdjacentHTML('beforeend', journalLineTemplate({ fundId: defaultFund?.id || '' }));
  const row = holder?.lastElementChild;
  if (row) bindAccountingJournalLine(row);
  updateAccountingJournalBalance();
}

function removeAccountingJournalLine(button: HTMLButtonElement) {
  button.closest<HTMLElement>('.acct-journal-line')?.remove();
  updateAccountingJournalBalance();
}

function collectAccountingJournal() {
  const cents = (value: unknown) => Math.round(Number(value || 0) * 100);
  const lines = Array.from(document.querySelectorAll<HTMLElement>('.acct-journal-line')).map((row) => ({
    accountId: row.querySelector<HTMLSelectElement>('[data-journal-account]')!.value,
    fundId: row.querySelector<HTMLSelectElement>('[data-journal-fund]')!.value,
    debitAmount: cents(row.querySelector<HTMLInputElement>('[data-journal-debit]')!.value),
    creditAmount: cents(row.querySelector<HTMLInputElement>('[data-journal-credit]')!.value),
  }));
  return {
    entryDate: (document.getElementById('accountingJournalDate') as HTMLInputElement).value,
    description: (document.getElementById('accountingJournalDescription') as HTMLInputElement).value.trim(),
    lines,
  };
}

function updateAccountingJournalBalance() {
  const balance = document.getElementById('accountingJournalBalance') as HTMLElement;
  if (!balance) return;
  const data = collectAccountingJournal();
  const debits = data.lines.reduce((sum, line) => sum + line.debitAmount, 0),
    credits = data.lines.reduce((sum, line) => sum + line.creditAmount, 0);
  balance.classList.toggle('balanced', debits > 0 && debits === credits);
  balance.innerHTML = `<span>Debits <strong>${accountingMoney(debits)}</strong></span><span>Credits <strong>${accountingMoney(credits)}</strong></span><span>${debits > 0 && debits === credits ? 'Balanced ✓' : `Difference ${accountingMoney(Math.abs(debits - credits))}`}</span>`;
}

async function saveAccountingJournal(validateAfter = false) {
  const data = collectAccountingJournal();
  const validation = document.getElementById('accountingJournalValidation') as HTMLElement;
  if (
    !data.entryDate ||
    !data.description ||
    data.lines.length < 2 ||
    data.lines.some((line) => !line.accountId || !line.fundId || line.debitAmount > 0 === line.creditAmount > 0)
  ) {
    validation.innerHTML =
      '<span class="error">Complete the date, description, and at least two debit or credit lines.</span>';
    return;
  }
  const editing = Boolean(accountingJournalEditor!.id);
  const res = await fetch(
    accountingApi(editing ? `/journals/${encodeURIComponent(accountingJournalEditor!.id)}` : '/journals'),
    {
      method: editing ? 'PATCH' : 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(
        editing ? { ...data, expectedVersion: accountingJournalEditor!.version } : { ...data, sourceType: 'manual' }
      ),
    }
  );
  const payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    validation.innerHTML = `<span class="error">${escapeHtml(payload.message || payload.error || 'Unable to save this draft.')}</span>`;
    return;
  }
  accountingJournalEditor = { ...accountingJournalEditor, ...payload.entry, ...data };
  if (!validateAfter) {
    validation.innerHTML = '<span class="success">Draft saved.</span>';
    return;
  }
  await validateAccountingJournal();
}

async function validateAccountingJournal() {
  const draft = accountingJournalEditor!;
  const res = await fetch(accountingApi(`/journals/${encodeURIComponent(draft.id)}/validate`), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersion: draft.version }),
  });
  const payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  const box = document.getElementById('accountingJournalValidation') as HTMLElement;
  if (!res.ok || !payload.validation?.ok) {
    const issues = payload.validation?.issues || [payload.message || 'Entry is not ready to post.'];
    box.innerHTML = `<span class="error">${issues.map((issue) => escapeHtml(String(issue).replaceAll('_', ' '))).join(' · ')}</span>`;
    return;
  }
  box.innerHTML =
    '<span class="success">Balanced and ready to post.</span><button type="button" class="acct-post" onclick="postAccountingJournal()">Post to ledger</button>';
}

async function postAccountingJournal() {
  const draft = accountingJournalEditor!;
  const key = `parish-ui-${draft.id}-${draft.version}`;
  const res = await fetch(accountingApi(`/journals/${encodeURIComponent(draft.id)}/post`), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersion: draft.version, idempotencyKey: key, requestHash: key }),
  });
  const payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    (document.getElementById('accountingJournalValidation') as HTMLElement).innerHTML =
      `<span class="error">${escapeHtml(payload.message || payload.error || 'Unable to post this entry.')}</span>`;
    return;
  }
  accountingJournalEditor = null;
  await loadAccountingTab(true);
  accountingView = 'journals';
  renderAccountingPane();
}

async function reverseAccountingJournal(id: string) {
  const reason = prompt('Reason for reversing this journal entry:');
  if (!reason) return;
  const entryDate = prompt('Reversal date (YYYY-MM-DD):', new Date().toISOString().slice(0, 10));
  if (!entryDate) return;
  const key = `journal-reversal-ui-${id}-${Date.now()}`,
    res = await fetch(accountingApi(`/journals/${encodeURIComponent(id)}/reverse`), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryDate, reason, idempotencyKey: key, requestHash: key }),
    }),
    payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    alert(payload.message || payload.error || 'Unable to reverse journal entry.');
    return;
  }
  await loadAccountingTab(true);
}

async function voidAccountingJournal(id: string) {
  const reason = prompt('Reason for voiding this journal draft:');
  if (!reason) return;
  const res = await fetch(accountingApi(`/journals/${encodeURIComponent(id)}/void`), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }),
    payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    alert(payload.message || payload.error || 'Unable to void journal draft.');
    return;
  }
  await loadAccountingTab(true);
}

async function initializeAccounting() {
  const res = await fetch(accountingApi('/setup/initialize'), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: '{}',
  });
  const payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  if (!res.ok) {
    alert(payload.message || payload.error || 'Unable to initialize Accounting.');
    return;
  }
  loadAccountingTab(true);
}

async function validateAccountingLedgerFoundation() {
  const res = await fetch(accountingApi('/ledger/validate'), { headers: authHeaders() }),
    payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>),
    box = document.getElementById('accountingLedgerValidation') as HTMLElement;
  if (!box) return;
  box.innerHTML = res.ok
    ? `<div><strong>${payload.validation?.ok ? 'Healthy' : 'Review needed'}</strong><span>${(payload.validation?.issues || []).map((issue) => escapeHtml(issue.replaceAll('_', ' '))).join(' · ') || 'All foundation checks passed.'}</span></div>`
    : `<div><strong>Validation failed</strong><span>${escapeHtml(payload.message || payload.error || 'Unable to validate ledger.')}</span></div>`;
}

async function postAccountingOpeningBalances(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget,
    raw = Object.fromEntries(new FormData(form)) as Record<string, string | number>,
    amount = Math.round(Number(raw.amount) * 100),
    key = `opening-ui-${raw.effectiveDate}-${Date.now()}`,
    body = {
      effectiveDate: raw.effectiveDate,
      description: raw.description,
      idempotencyKey: key,
      requestHash: key,
      lines: [
        { accountId: raw.debitAccountId, fundId: raw.fundId, debitAmount: amount },
        { accountId: raw.creditAccountId, fundId: raw.fundId, creditAmount: amount },
      ],
    },
    res = await fetch(accountingApi('/ledger/opening-balances'), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    payload = await (res.json().catch(() => ({})) as Promise<AccountingOperationsResponse>);
  form.querySelector<HTMLElement>('.acct-form-status')!.textContent = res.ok
    ? 'Opening balances posted.'
    : payload.message || payload.error || 'Unable to post opening balances.';
  if (res.ok) await loadAccountingTab(true);
}

interface AccountingGiftTraceJournal {
  source_type: string;
  status: string;
  journal_entry_id: string | null;
  entry_number: string | null;
  journal_status: string | null;
}

interface AccountingGiftTrace {
  attemptId: string;
  morePayments: boolean;
  gifts: {
    id: string;
    recordType: string;
    checkoutSessionId: string;
    paymentIntentId: string;
    invoiceId: string;
    chargeId: string;
    balanceTransactionId: string;
    status: string;
    paymentStatus: string;
    amountCents: number;
    fund: string;
    date: string;
    ledgerEvents: (AccountingGiftTraceJournal & { source_event_id: string; exception_message: string | null })[];
    payouts:
      | {
          payout_id: string;
          balance_transaction_id: string;
          report_month: string;
          net_cents: number;
          journals: (AccountingGiftTraceJournal & { bankMatches: { end_date: string; status: string }[] })[];
        }[]
      | null;
  }[];
}

function accountingGiftTraceForm() {
  return `<section class="acct-card acct-gift-trace" aria-label="Trace an online gift">
    <form class="acct-phase-form" onsubmit="lookupAccountingGift(event)">
      <label>Trace an online gift<input name="reference" required maxlength="150" autocomplete="off" spellcheck="false" placeholder="Gift, checkout, or payment reference"></label>
      <button type="submit" class="acct-refresh">Look up gift</button>
    </form>
    <p class="acct-form-status" role="status"></p>
    <div data-gift-trace-results></div>
  </section>`;
}

function giftTraceStatusLabel(status: string) {
  return status ? status[0].toUpperCase() + status.slice(1).replaceAll('_', ' ') : 'Unknown';
}

function accountingGiftTraceJournal(item: AccountingGiftTraceJournal) {
  const labels: Record<string, string> = {
    donation_succeeded: 'Gift received',
    stripe_fee_assessed: 'Stripe processing fee',
    donation_refunded: 'Gift refund',
    stripe_payout_paid: 'Stripe payout',
    stripe_payout_reversed: 'Payout return',
  };
  const label = labels[item.source_type] || giftTraceStatusLabel(item.source_type);
  const status = giftTraceStatusLabel(item.journal_status || item.status);
  const summary = `${escapeHtml(label)} · ${escapeHtml(status)}`;
  if (!item.journal_entry_id) return `<strong>${summary}</strong>`;
  return `<details data-journal="${escapeAttr(item.journal_entry_id)}" ontoggle="loadAccountingGiftJournal(this)">
    <summary>${summary} · ${escapeHtml(item.entry_number || 'Journal entry')}</summary><div data-gift-journal-lines></div>
  </details>`;
}

function accountingGiftTraceResult(gift: AccountingGiftTrace['gifts'][number]) {
  const references = [
    ['Gift reference', gift.id],
    ['Checkout session', gift.checkoutSessionId === gift.id ? '' : gift.checkoutSessionId],
    ['Payment intent', gift.paymentIntentId],
    ['Invoice', gift.invoiceId === gift.id ? '' : gift.invoiceId],
    ['Charge', gift.chargeId],
    ['Balance transaction', gift.balanceTransactionId],
  ].filter(([, value]) => value);
  const setup = gift.recordType === 'subscription_setup';
  return `<article>
    <h3>${setup ? 'Recurring gift setup' : accountingMoney(gift.amountCents)}${gift.fund ? ` · ${escapeHtml(gift.fund)}` : ''}</h3>
    <p>${accountingDate(gift.date)} · ${escapeHtml(giftTraceStatusLabel(setup ? gift.status : gift.paymentStatus || gift.status))}</p>
    <dl>${references.map(([label, value]) => `<dt>${label}</dt><dd><code>${escapeHtml(value)}</code></dd>`).join('')}</dl>
    ${
      setup
        ? '<p>Recurring payments appear as individual invoice records below when available.</p>'
        : `
      <h4>Ledger posting</h4>
      ${
        gift.ledgerEvents.length
          ? `<ul>${gift.ledgerEvents
              .map(
                (event) => `<li>
        ${accountingGiftTraceJournal(event)}
        <small><code>${escapeHtml(event.source_event_id)}</code></small>
        ${event.exception_message ? `<p>${escapeHtml(event.exception_message)}</p>` : ''}
      </li>`
              )
              .join('')}</ul>`
          : '<p>No ledger posting is recorded for this gift yet.</p>'
      }
      ${
        gift.payouts === null
          ? ''
          : `<h4>Payout and bank reconciliation</h4>
      ${
        gift.payouts.length
          ? `<ul>${gift.payouts
              .map(
                (payout) => `<li>
        <strong><code>${escapeHtml(payout.payout_id)}</code></strong> · ${escapeHtml(payout.report_month)} · ${accountingMoney(payout.net_cents)} net
        <small><code>${escapeHtml(payout.balance_transaction_id)}</code></small>
        ${
          payout.journals.length
            ? payout.journals
                .map(
                  (journal) => `
          ${accountingGiftTraceJournal(journal)}
          <p>${journal.bankMatches.length ? journal.bankMatches.map((match) => `Statement ending ${accountingDate(match.end_date)} · ${escapeHtml(giftTraceStatusLabel(match.status))}`).join('<br>') : 'No confirmed bank match for this entry.'}</p>
        `
                )
                .join('')
            : '<p>No payout journal is recorded yet.</p>'
        }
      </li>`
              )
              .join('')}</ul>`
          : `<p>No verified payout link yet.</p><button type="button" class="acct-link" data-gift-month="${escapeAttr((gift.date || '').slice(0, 7))}" onclick="openAccountingGiftPayoutBackfill(this.dataset.giftMonth)">Check historical payouts</button>`
      }
      <button type="button" class="acct-link" onclick="switchTab('reconcile')">Open Monthly reconciliation</button>`
      }
    `
    }
  </article>`;
}

async function lookupAccountingGift(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  if (button.disabled) return;
  const reference = String(new FormData(form).get('reference') || '').trim();
  const card = form.closest('section')!;
  const status = card.querySelector<HTMLElement>('[role="status"]')!;
  const results = card.querySelector<HTMLElement>('[data-gift-trace-results]')!;
  status.textContent = 'Looking up gift…';
  results.replaceChildren();
  button.disabled = true;
  try {
    const { trace } = await accountingDeskRead<{ trace: AccountingGiftTrace }>(
      `/ledger/gift-trace?reference=${encodeURIComponent(reference)}`
    );
    results.innerHTML = `${trace.attemptId ? `<p>Checkout attempt <code>${escapeHtml(trace.attemptId)}</code></p>` : ''}
      ${trace.gifts.map(accountingGiftTraceResult).join('')}
      ${trace.morePayments ? '<p>Showing recent payments. Look up a specific invoice to see an older gift.</p>' : ''}`;
    status.textContent = trace.gifts.length ? 'Gift trace loaded.' : 'Checkout started. A payment record is pending.';
  } catch (error) {
    status.textContent = (error as Error).message || 'Unable to look up the gift.';
  } finally {
    button.disabled = false;
  }
}

async function loadAccountingGiftJournal(details: HTMLDetailsElement) {
  const panel = details.querySelector<HTMLElement>('[data-gift-journal-lines]')!;
  if (!details.open || panel.dataset.loaded) return;
  panel.dataset.loaded = '1';
  panel.textContent = 'Loading journal lines…';
  try {
    const { entry } = await accountingDeskRead<{
      entry: {
        postingDate: string;
        lines: {
          accountNumber: string;
          accountName: string;
          fundName: string;
          debitAmount: number;
          creditAmount: number;
        }[];
      };
    }>(`/journals/${encodeURIComponent(details.dataset.journal || '')}`);
    panel.innerHTML = `<p>Posted ${accountingDate(entry.postingDate)}</p><ul>${entry.lines
      .map(
        (line) =>
          `<li>${escapeHtml(line.accountNumber)} · ${escapeHtml(line.accountName)} · ${escapeHtml(line.fundName)}
       <small>${line.debitAmount ? 'Debit ' + accountingMoney(line.debitAmount) : 'Credit ' + accountingMoney(line.creditAmount)}</small></li>`
      )
      .join('')}</ul>`;
  } catch (error) {
    delete panel.dataset.loaded;
    panel.textContent = (error as Error).message || 'Unable to load the journal.';
  }
}

function accountingPayoutMonthLabel(value: number) {
  return `${Math.floor(value / 12)}-${String((value % 12) + 1).padStart(2, '0')}`;
}

function accountingPayoutMonthNumber(value: FormDataEntryValue | null) {
  if (typeof value !== 'string' || !/^(?:20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(value)) return NaN;
  const [year, month] = value.split('-').map(Number);
  return year * 12 + month - 1;
}

function accountingLastCompletedPayoutMonth() {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      timeZone: currentParish?.timezone || 'UTC',
    }).formatToParts(now);
    const year = Number(parts.find((part) => part.type === 'year')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    return year * 12 + month - 2;
  } catch {
    return now.getUTCFullYear() * 12 + now.getUTCMonth() - 1;
  }
}

function accountingGiftPayoutBackfillForm() {
  const last = accountingLastCompletedPayoutMonth();
  const endMonth = accountingPayoutMonthLabel(last);
  return `<details class="acct-card acct-gift-trace" id="accountingGiftPayoutBackfill">
    <summary><strong>Backfill historical gift payouts</strong></summary>
    <p>Check up to 12 completed payout months and save verified gift links for accounting lookup.</p>
    <form class="acct-phase-form" onsubmit="submitAccountingGiftPayoutBackfill(event)">
      <label>Start month<input type="month" name="start" placeholder="YYYY-MM" required max="${endMonth}" value="${accountingPayoutMonthLabel(last - 11)}"></label>
      <label>End month<input type="month" name="end" placeholder="YYYY-MM" required max="${endMonth}" value="${endMonth}"></label>
      <button type="submit" class="acct-primary">Check Stripe payouts</button>
    </form>
    <p class="acct-form-status" role="status"></p>
    <ul data-gift-backfill-results></ul>
  </details>`;
}

async function openAccountingGiftPayoutBackfill(giftMonth?: string) {
  await openAccountingGivingReconciliation();
  const card = document.querySelector<HTMLDetailsElement>('#accountingGiftPayoutBackfill');
  if (!card) return;
  const first = accountingPayoutMonthNumber(giftMonth ?? null);
  const last = accountingLastCompletedPayoutMonth();
  if (Number.isFinite(first) && first <= last) {
    card.querySelector<HTMLInputElement>('[name="start"]')!.value = accountingPayoutMonthLabel(first);
    card.querySelector<HTMLInputElement>('[name="end"]')!.value = accountingPayoutMonthLabel(Math.min(first + 1, last));
  }
  card.open = true;
  card.querySelector('summary')?.focus();
}

async function submitAccountingGiftPayoutBackfill(event: AccountingFormEvent) {
  event.preventDefault();
  const form = event.currentTarget;
  const card = form.closest('details')!;
  const status = card.querySelector<HTMLElement>('[role="status"]')!;
  const results = card.querySelector<HTMLUListElement>('[data-gift-backfill-results]')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  if (button.disabled) return;
  const fields = new FormData(form);
  const start = accountingPayoutMonthNumber(fields.get('start'));
  const end = accountingPayoutMonthNumber(fields.get('end'));
  const count = end - start + 1;
  if (!Number.isFinite(count) || count < 1 || count > 12 || end > accountingLastCompletedPayoutMonth()) {
    status.textContent = 'Choose a range of 1 to 12 completed months.';
    return;
  }
  const url = accountingApi('/integrations/give-stripe/gift-payout-backfill');
  const headers = { ...authHeaders(), 'Content-Type': 'application/json' };
  const inputs = form.querySelectorAll<HTMLInputElement>('input');
  button.disabled = true;
  inputs.forEach((input) => {
    input.disabled = true;
  });
  results.replaceChildren();
  let verified = 0;
  let month = '';
  try {
    for (let current = start; current <= end && form.isConnected; current++) {
      month = accountingPayoutMonthLabel(current);
      status.textContent = `Checking ${month} (${current - start + 1} of ${count})…`;
      const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ month }) });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        complete?: boolean;
        links?: number;
        alreadyComplete?: boolean;
        issues?: string[];
      };
      if (response.status === 401 || response.status === 403)
        throw new Error('Sign in with an Accounting profile that can backfill Stripe integrations.');
      if (!response.ok) throw new Error(result.message || result.error || 'Unable to check payouts.');
      const line = document.createElement('li');
      if (result.complete) verified++;
      const links = `${result.links || 0} verified payout link${result.links === 1 ? '' : 's'}`;
      const state = result.alreadyComplete ? 'Already checked' : result.complete ? 'Checked' : 'Needs review';
      line.textContent = `${month} · ${state} · ${links}`;
      if (result.issues?.length) {
        const issues = document.createElement('small');
        issues.textContent = result.issues.slice(0, 2).join(' ');
        line.append(issues);
      }
      results.append(line);
    }
    const review = count - verified;
    status.textContent = `${verified} of ${count} months fully checked.${review ? ` ${review} need${review === 1 ? 's' : ''} review.` : ''}`;
  } catch (error) {
    status.textContent = `Stopped at ${month}. ${(error as Error).message} Submit the same range to resume.`;
  } finally {
    button.disabled = false;
    inputs.forEach((input) => {
      input.disabled = false;
    });
  }
}

Object.assign(window, {
  accountingGiftTraceForm,
  lookupAccountingGift,
  loadAccountingGiftJournal,
  accountingGiftPayoutBackfillForm,
  openAccountingGiftPayoutBackfill,
  submitAccountingGiftPayoutBackfill,
});
