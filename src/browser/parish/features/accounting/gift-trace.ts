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
          : '<p>No verified payout link yet. Refresh Monthly reconciliation for the payout month to check.</p>'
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
