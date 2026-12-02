(() => {
  interface Fast {
    id: string;
    name: string;
    hour: number;
    timezone: string;
    enabled: boolean;
    note: string;
    fundId: string;
    showSignups: boolean;
    fastDate?: string;
    alreadyScheduled: boolean;
  }
  interface Run {
    id: string;
    fast_id: string;
    scheduled_at: number;
    fund_name: string;
    note: string;
    elapsed: number;
    delivery: { eligible: number; sent: number; failed: number; skipped: number; attempting: number };
    responses: { opens: number; give_clicks: number; serve_clicks: number };
    alms: {
      before_cents: number;
      after_cents: number;
      after_gifts: number;
      matched_cents: number;
      matched_gifts: number;
    };
  }
  interface Dashboard {
    funds: { id: string; name: string }[];
    fasts: Fast[];
    runs: Run[];
    timezone: string;
    timezoneSet: boolean;
    signups: boolean;
    subscribers: number;
    notificationBody: string;
  }

  const mount = document.getElementById('parishFastRemindersMount');
  if (!mount) return;
  mount.outerHTML = `
    <div class="feature-guide-grid">
      <div class="feature-guide-card">
        <div class="section-title-icon"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/><path d="M8 12h8"/></svg></div>
        <h3>Funds</h3>
        <p>Use for recurring parish destinations like stewardship, building, benevolence, candles, or missions.</p>
      </div>
      <div class="feature-guide-card">
        <div class="section-title-icon"><svg viewBox="0 0 24 24"><path d="M12 2s5 5.5 5 10a5 5 0 0 1-10 0c0-4.5 5-10 5-10z"/><path d="M9 21h6"/></svg></div>
        <h3>Alms</h3>
        <p>Use for standing parish-approved almsgiving — benevolence, the poor box, and ongoing charitable support.</p>
      </div>
      <div class="feature-guide-card">
        <div class="section-title-icon"><svg viewBox="0 0 24 24"><path d="M12 2v20"/><path d="M5 7h14"/><path d="M7 12h10"/></svg></div>
        <h3>Feast Days</h3>
        <p>Connect almsgiving to patronal feasts and liturgical moments without cluttering the main form.</p>
      </div>
    </div>
    <details class="section-card sp-routing-card" id="parishFastReminders">
      <summary class="sp-routing-summary">
        <span><strong>Fast reminders &amp; almsgiving</strong><small>Set up reminders and review giving around each send.</small></span>
        <b aria-hidden="true">&#8964;</b>
      </summary>
      <div class="section-body fast-reminders-dashboard">
        <p id="fastReminderStatus" role="status"></p>
        <form id="fastReminderForm" hidden>
          <div class="fast-reminder-grid">
            <label>Fast<select name="fastId"></select></label>
            <label>Send the evening before<select name="hour">
              <option value="16">4 PM</option><option value="17">5 PM</option><option value="18">6 PM</option>
              <option value="19">7 PM</option><option value="20">8 PM</option><option value="21">9 PM</option>
            </select></label>
            <label>Reminder time zone<input name="timezone" list="fastReminderTimezones" maxlength="100" autocomplete="off" /></label>
            <datalist id="fastReminderTimezones"></datalist>
            <label>Almsgiving fund<select name="fundId"></select></label>
          </div>
          <label>Parish note <span class="fast-reminder-muted">(optional)</span><textarea name="note" rows="3" maxlength="600" placeholder="Tell parishioners whom they can help and how."></textarea></label>
          <div class="fast-reminder-actions">
            <label class="fast-reminder-check"><input name="enabled" type="checkbox" /> Enable reminder</label>
            <label class="fast-reminder-check"><input name="showSignups" type="checkbox" /> Include parish signups link</label>
          </div>
          <div class="fast-reminder-preview">
            <p class="fast-reminder-muted" id="fastReminderTiming"></p>
            <strong id="fastReminderPreviewTitle"></strong>
            <p id="fastReminderPreviewBody"></p>
          </div>
          <button class="btn btn-gold" type="submit">Save reminder</button>
        </form>
        <section id="fastReminderReports" aria-labelledby="fastReminderReportsHeading" hidden>
          <div class="fast-reminder-actions">
            <h3 id="fastReminderReportsHeading">Reminder results</h3>
            <button class="btn btn-ghost btn-sm" id="fastReminderRefresh" type="button">Refresh results</button>
          </div>
          <label id="fastReminderRunLabel">Reminder<select id="fastReminderRun"></select></label>
          <div id="fastReminderMetrics"></div>
        </section>
      </div>
    </details>
  `;
  const panel = document.querySelector<HTMLDetailsElement>('#parishFastReminders');
  if (!panel) return;
  const form = panel.querySelector<HTMLFormElement>('#fastReminderForm')!;
  const status = panel.querySelector<HTMLElement>('#fastReminderStatus')!;
  const fast = form.querySelector<HTMLSelectElement>('[name="fastId"]')!;
  const hour = form.querySelector<HTMLSelectElement>('[name="hour"]')!;
  const timezone = form.querySelector<HTMLInputElement>('[name="timezone"]')!;
  const fund = form.querySelector<HTMLSelectElement>('[name="fundId"]')!;
  const note = form.querySelector<HTMLTextAreaElement>('[name="note"]')!;
  const enabled = form.querySelector<HTMLInputElement>('[name="enabled"]')!;
  const signups = form.querySelector<HTMLInputElement>('[name="showSignups"]')!;
  const reports = panel.querySelector<HTMLElement>('#fastReminderReports')!;
  const run = panel.querySelector<HTMLSelectElement>('#fastReminderRun')!;
  const metrics = panel.querySelector<HTMLElement>('#fastReminderMetrics')!;
  const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  let data: Dashboard | null = null;
  const suggestedTimezones = new Set([
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    'UTC',
    ...(Intl.supportedValuesOf?.('timeZone') || []),
  ]);
  form
    .querySelector<HTMLDataListElement>('#fastReminderTimezones')!
    .replaceChildren(...Array.from(suggestedTimezones, (zone) => new Option(zone, zone)));

  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = (cents: number) => dollars.format(cents / 100);
  const date = (day: string) =>
    new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
  const selectedFast = () => data?.fasts.find(({ id }) => id === fast.value);
  function api(parishId: string, options: RequestInit = {}) {
    return fetch('/api/parish/dashboard/' + encodeURIComponent(parishId) + '/fast-reminders', {
      ...options,
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      cache: 'no-store',
    });
  }

  function preview() {
    const current = selectedFast();
    if (!current || !data) return;
    panel!.querySelector('#fastReminderPreviewTitle')!.textContent = current.name + ' begins tomorrow';
    panel!.querySelector('#fastReminderPreviewBody')!.textContent = data.notificationBody;
    const timing = panel!.querySelector('#fastReminderTiming')!;
    timing.textContent = current.alreadyScheduled
      ? 'This occurrence is already scheduled. Changes to the note, fund, or hour apply to the next occurrence.'
      : current.fastDate
        ? 'Fast begins ' +
          date(current.fastDate) +
          ' · Reminder the previous evening at ' +
          hour.selectedOptions[0]?.text +
          ' (' +
          (timezone.value.trim() || (data.timezoneSet ? data.timezone : 'choose a time zone')) +
          ')'
        : 'There is no upcoming start on this parish calendar.';
  }

  function fillForm() {
    const current = selectedFast();
    if (!current || !data) return;
    hour.value = String(current.hour);
    timezone.value = current.timezone || '';
    timezone.placeholder = data.timezoneSet ? data.timezone : 'e.g. America/Chicago';
    fund.value = current.fundId || data.funds.find(({ id }) => id === 'benevolence-fund')?.id || '';
    if (fund.selectedIndex === -1) fund.selectedIndex = 0;
    note.value = current.note;
    enabled.checked = current.enabled;
    signups.checked = current.showSignups && data.signups;
    signups.disabled = !data.signups;
    preview();
  }

  function renderRun() {
    const row = data?.runs.find(({ id }) => id === run.value);
    metrics.replaceChildren();
    panel!.querySelector<HTMLElement>('#fastReminderRunLabel')!.hidden = !row;
    if (!row) {
      const empty = document.createElement('p');
      empty.textContent = 'Results will appear after the first reminder is scheduled.';
      metrics.append(empty);
      return;
    }
    const cards = document.createElement('dl');
    cards.className = 'fast-reminder-metrics';
    const { response, delivery, alms } = { response: row.responses, delivery: row.delivery, alms: row.alms };
    for (const [label, value] of [
      ['Push service accepted', delivery.sent + ' / ' + delivery.eligible + ' devices'],
      ['Unique opens', String(response.opens)],
      ['Tapped Give', String(response.give_clicks)],
      ['Tapped Ways to serve', String(response.serve_clicks)],
      ['Online alms before', money(alms.before_cents)],
      ['Online alms after', money(alms.after_cents)],
      ['Change in online alms', money(alms.after_cents - alms.before_cents)],
      ['Gifts after tapping Give', money(alms.matched_cents) + ' · ' + alms.matched_gifts + ' gifts'],
    ]) {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      const amount = document.createElement('dd');
      term.textContent = label;
      amount.textContent = value;
      item.append(term, amount);
      cards.append(item);
    }
    const context = document.createElement('p');
    context.textContent = row.fund_name + ' · ' + alms.after_gifts + ' online gifts in the after period.';
    const deliveryNotes = document.createElement('p');
    deliveryNotes.className = 'fast-reminder-muted';
    deliveryNotes.textContent =
      delivery.failed +
      ' failed · ' +
      delivery.skipped +
      ' skipped · ' +
      delivery.attempting +
      ' unconfirmed · ' +
      (delivery.eligible - delivery.sent - delivery.failed - delivery.skipped - delivery.attempting) +
      ' pending';
    const explanation = document.createElement('p');
    explanation.className = 'fast-reminder-muted';
    const days = row.elapsed / 86_400_000;
    const window =
      days >= 1
        ? days.toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' days'
        : Math.round(row.elapsed / 3_600_000) + ' hours';
    explanation.textContent =
      'The comparison uses equal periods of ' +
      window +
      ' on each side of the scheduled send, up to seven days. Gifts after tapping Give are matched by signed-in account and fund. ' +
      'These figures cover online gifts in US dollars and show an association. Other parish activity can also affect giving.';
    metrics.append(context, cards, deliveryNotes, explanation);
    if (row.note) {
      const settings = document.createElement('p');
      settings.textContent = 'Parish note used with this reminder — ' + row.note;
      metrics.append(settings);
    }
  }

  let requestNumber = 0;
  async function load(success = '', keepDraft = false) {
    const parishId = currentParish?.parishId;
    if (!parishId) return;
    const requestId = ++requestNumber;
    status.textContent = success || 'Loading fast reminders…';
    try {
      const response = await api(parishId);
      const result: Dashboard & { error?: string } = await response.json();
      if (requestId !== requestNumber || parishId !== currentParish?.parishId) return;
      if (!response.ok) throw new Error(result.error || 'Could not load fast reminders.');
      const lastFast = fast.value;
      const lastRun = run.value;
      data = result;
      if (!keepDraft || !lastFast) {
        fast.replaceChildren(...data.fasts.map(({ name, id }) => new Option(name, id)));
        if (lastFast) fast.value = lastFast;
        fund.replaceChildren(
          new Option('Choose a fund', ''),
          ...data.funds.map(({ name, id }) => new Option(name, id))
        );
        fillForm();
      }
      const timestamp = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: data.timezone,
      });
      run.replaceChildren(
        ...data.runs.map(
          (item) =>
            new Option(
              (data?.fasts.find(({ id }) => id === item.fast_id)?.name || 'Fast') +
                ' · ' +
                timestamp.format(item.scheduled_at),
              item.id
            )
        )
      );
      if (data.runs.some(({ id }) => id === lastRun)) run.value = lastRun;
      form.hidden = false;
      reports.hidden = false;
      status.textContent = [
        success,
        result.subscribers + ' devices opted in at this parish.',
        result.timezoneSet ? '' : 'Enter a time zone for each reminder you enable.',
      ]
        .filter(Boolean)
        .join(' ');
      renderRun();
    } catch (error) {
      if (requestId !== requestNumber || parishId !== currentParish?.parishId) return;
      status.textContent = (error as Error).message || 'Could not load fast reminders.';
    }
  }

  panel.addEventListener('toggle', () => {
    if (panel.open) {
      form.hidden = true;
      reports.hidden = true;
      void load();
    }
  });
  fast.addEventListener('change', fillForm);
  hour.addEventListener('change', preview);
  timezone.addEventListener('input', preview);
  run.addEventListener('change', renderRun);
  panel.querySelector('#fastReminderRefresh')!.addEventListener('click', () => void load('', true));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const parishId = currentParish?.parishId;
    if (!parishId || !data) return;
    save.disabled = true;
    status.textContent = 'Saving reminder…';
    try {
      const response = await api(parishId, {
        method: 'PUT',
        body: JSON.stringify({
          fastId: fast.value,
          hour: Number(hour.value),
          timezone: timezone.value.trim(),
          fundId: fund.value,
          note: note.value,
          enabled: enabled.checked,
          showSignups: signups.checked,
        }),
      });
      const result: { error?: string } = await response.json();
      if (parishId !== currentParish?.parishId) return;
      if (!response.ok) throw new Error(result.error || 'Could not save the reminder.');
      await load('Reminder saved.');
    } catch (error) {
      if (parishId === currentParish?.parishId) status.textContent = (error as Error).message;
    } finally {
      save.disabled = false;
    }
  });
})();
