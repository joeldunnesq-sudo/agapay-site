import type { ParishAppBindings } from '../app.js';

declare let currentParish: ParishAppBindings['currentParish'];
declare const authHeaders: ParishAppBindings['authHeaders'];
declare const escapeHtml: ParishAppBindings['escapeHtml'];
declare const escapeAttr: ParishAppBindings['escapeAttr'];
declare const identitySessionStorageKey: ParishAppBindings['identitySessionStorageKey'];
declare const identityEmailStorageKey: ParishAppBindings['identityEmailStorageKey'];

interface ParishWeekEvent {
  id: string;
  title: string;
  location: string;
  startsAt: string;
  day: string;
  allDay: boolean;
  kind: 'calendar' | 'ministry' | 'registration';
  ministry?: string;
  href?: string;
}

interface ParishWeekCommitment {
  id: string;
  title: string;
  label: string;
  ministry: string;
  day: string;
  startsAt: string;
  needed: number;
  confirmed: number;
  open: number;
  coverage: number;
  href: string;
  manageHref?: string;
}

interface ParishWeek {
  weekStart: string;
  weekEnd: string;
  today: string;
  timeZone: string;
  calendarState: 'connected' | 'not_connected' | 'unavailable';
  signupsEnabled: boolean;
  events: ParishWeekEvent[];
  serving: ParishWeekCommitment[];
}

async function fetchParishWeek(parishId: string, requestedWeek = '', signal?: AbortSignal) {
  const staffToken = sessionStorage.getItem(identitySessionStorageKey);
  const staffEmail = sessionStorage.getItem(identityEmailStorageKey);
  const query = requestedWeek ? '?' + new URLSearchParams({ week: requestedWeek }) : '';
  const response = await fetch(`/api/parish/dashboard/${encodeURIComponent(parishId)}/this-week${query}`, {
    headers:
      staffToken && staffEmail
        ? { Accept: 'application/json', Authorization: 'Bearer ' + staffToken, 'X-AGAPAY-User-Email': staffEmail }
        : authHeaders(),
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error('Unable to load the parish week.');
  const week = (await response.json()) as ParishWeek;
  if (!week.weekStart || !Array.isArray(week.events) || !Array.isArray(week.serving))
    throw new Error('The parish week response was incomplete.');
  return week;
}

(() => {
  const mount = document.getElementById('ministriesWeekMount');
  if (!mount) return;
  mount.innerHTML = `
  <header class="ministries-hub-heading">
    <h2 id="koinoniaMinistriesHeading">Ministries</h2>
    <p>Plan the parish week and coordinate the teams that serve.</p>
  </header>
  <div class="ministries-hub-views" role="group" aria-label="Ministries views">
    <button type="button" id="ministriesWeekButton" data-ministries-view="this-week" aria-pressed="true" aria-controls="parishWeekPanel" onclick="setKoinoniaMinistriesView('this-week')">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18m-13 5h1m3 0h1m3 0h1"/></svg>
      This Week
    </button>
    <button type="button" id="ministriesTeamsButton" data-ministries-view="teams" aria-pressed="false" aria-controls="ministriesTeamsPanel" onclick="setKoinoniaMinistriesView('teams')">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm4-4a4 4 0 0 1 0 8"/></svg>
      Teams
    </button>
  </div>
<section class="parish-week" data-ministries-panel="this-week" id="parishWeekPanel" aria-labelledby="ministriesWeekButton">
  <p class="parish-week-visually-hidden" role="status" id="parishWeekStatus"></p>
  <section class="parish-week-navigation" id="parishWeekNavigation" aria-label="Week and day navigation" hidden>
    <div class="parish-week-date-bar">
      <h3 data-week-range></h3>
      <div class="parish-week-date-controls">
        <button type="button" data-week-action="previous" aria-label="Previous week">‹</button>
        <button type="button" data-week-action="current">Current week</button>
        <button type="button" data-week-action="next" aria-label="Next week">›</button>
      </div>
    </div>
    <div class="parish-week-day-row">
      <button class="parish-week-all-days" type="button" data-week-action="all" aria-pressed="true">Full week</button>
      <div class="parish-week-days" data-week-days></div>
    </div>
  </section>
  <div id="parishWeekContent"></div>
</section>
  `;
  const panel = document.getElementById('parishWeekPanel');
  const nav = document.getElementById('parishWeekNavigation');
  const details = document.getElementById('parishWeekContent');
  const message = document.getElementById('parishWeekStatus');
  if (!panel || !nav || !details || !message) return;

  let week: ParishWeek | null = null;
  let parishId = '';
  let selectedDay = '';
  let requestedWeek = '';
  let request: AbortController | null = null;
  let previewRequest: AbortController | null = null;

  const dayMs = 86_400_000;
  const localDate = (day: string) => new Date(`${day}T00:00:00Z`);
  const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(localDate(day));
  const shiftDay = (day: string, offset: number) =>
    new Date(localDate(day).getTime() + offset * dayMs).toISOString().slice(0, 10);
  const numberLabel = (count: number, singular: string, plural = singular + 's') =>
    `${count} ${count === 1 ? singular : plural}`;

  function rangeLabel(data: ParishWeek) {
    const format = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return format.formatRange(localDate(data.weekStart), localDate(data.weekEnd));
  }

  function timeLabel(value: string, timeZone: string) {
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(value));
  }

  function weekLink(href: string | undefined, text: string) {
    if (!href || !/^\/myagapay\/(groups|signups|events)\?/.test(href)) return '';
    return `<a class="parish-week-link" href="${escapeAttr(href)}">${escapeHtml(text)} <span aria-hidden="true">↗</span></a>`;
  }

  async function previewParishWeek() {
    const target = document.getElementById('parishHomeWeekPreview');
    const id = currentParish?.parishId;
    if (!target || !id) return;
    previewRequest?.abort();
    const preview = new AbortController();
    previewRequest = preview;
    target.innerHTML = '<p role="status">Loading the parish week…</p>';
    try {
      const data = await fetchParishWeek(id, '', preview.signal);
      if (preview.signal.aborted || currentParish?.parishId !== id) return;
      const events = data.events.filter((event) => event.day >= data.today).slice(0, 3);
      const needs = data.serving.filter((slot) => slot.day >= data.today && (slot.open || slot.coverage)).length;
      const serving = needs
        ? `<p class="parish-staff-week-needs">${numberLabel(needs, 'signup')} need${needs === 1 ? 's' : ''} volunteers or coverage.</p>`
        : '';
      const calendar =
        data.calendarState !== 'connected'
          ? `<p>${data.calendarState === 'unavailable' ? 'The connected calendar is unavailable.' : 'No parish calendar is connected.'}</p>`
          : '';
      target.innerHTML =
        serving +
        calendar +
        (events.length
          ? `<ul>${events
              .map(
                (event) =>
                  `<li><strong>${escapeHtml(event.title)}</strong><span>${dayLabel(event.day, { weekday: 'short', month: 'short', day: 'numeric' })} · ${event.allDay ? 'All day' : timeLabel(event.startsAt, data.timeZone)}</span></li>`
              )
              .join('')}</ul>`
          : '<p>No upcoming events are shown for this week.</p>');
    } catch {
      if (preview.signal.aborted || currentParish?.parishId !== id) return;
      target.innerHTML = '<p role="status">The parish week is unavailable. Try again in This Week.</p>';
    }
  }

  function renderDayButtons(data: ParishWeek) {
    const days = Array.from({ length: 7 }, (_, day) => shiftDay(data.weekStart, day));
    return days
      .map((day) => {
        const count = data.events.filter((event) => event.day === day).length;
        const attention =
          day >= data.today && data.serving.some((slot) => slot.day === day && (slot.open > 0 || slot.coverage > 0));
        const description = [
          dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }),
          numberLabel(count, 'event'),
          attention ? 'serving needs' : '',
        ]
          .filter(Boolean)
          .join(', ');
        return `<button type="button" class="parish-week-day-button" data-week-day="${day}"
        aria-pressed="${day === selectedDay}" aria-label="${escapeAttr(description)}"
        ${day === data.today ? 'aria-current="date"' : ''}>
        <span>${dayLabel(day, { weekday: 'short' })}</span>
        <strong>${dayLabel(day, { day: 'numeric' })}</strong>
        <span class="parish-week-day-marks" aria-hidden="true">
          ${count ? '<i class="parish-week-date-event"></i>' : ''}
          ${attention ? '<i class="parish-week-date-attention"></i>' : ''}
        </span>
      </button>`;
      })
      .join('');
  }

  function renderEvent(event: ParishWeekEvent, timeZone: string) {
    const kind = { calendar: 'Parish calendar', ministry: 'Ministry', registration: 'Registration' }[event.kind];
    const meta = [event.ministry, event.location].filter(Boolean).join(' · ');
    return `<li class="parish-week-event" data-week-kind="${event.kind}">
      <time datetime="${escapeAttr(event.startsAt)}">${event.allDay ? 'All day' : timeLabel(event.startsAt, timeZone)}</time>
      <div class="parish-week-event-info">
        <div class="parish-week-event-title"><h5>${escapeHtml(event.title)}</h5><span>${kind}</span></div>
        ${meta ? `<p>${escapeHtml(meta)}</p>` : ''}
      </div>
      ${weekLink(event.href, event.kind === 'ministry' ? 'Ministry' : 'Event')}
    </li>`;
  }

  function renderServing(data: ParishWeek, slots: ParishWeekCommitment[]) {
    const attentionSlots = slots.filter((slot) => slot.day >= data.today && (slot.open > 0 || slot.coverage > 0));
    const filled = slots.filter((slot) => slot.confirmed > 0);
    const ordered = [...attentionSlots, ...slots.filter((slot) => !attentionSlots.includes(slot))];
    const heading = attentionSlots.length ? 'Needs attention' : 'Serving commitments';
    if (!data.signupsEnabled) return '';
    return `<aside class="parish-week-serving" aria-labelledby="parishWeekServingLabel">
      <header>
        <h3 id="parishWeekServingLabel">${heading}</h3>
        <p>${
          attentionSlots.length
            ? numberLabel(attentionSlots.length, 'signup') + ' to review'
            : filled.length
              ? numberLabel(filled.length, 'signup') + ' with confirmed volunteers'
              : 'No serving commitments for this view'
        }</p>
      </header>
      ${
        ordered.length
          ? `<ul>${ordered
              .map((slot) => {
                const isAttention = attentionSlots.includes(slot);
                const badges = isAttention
                  ? [
                      slot.open ? `<span>${numberLabel(slot.open, 'open spot')}</span>` : '',
                      slot.coverage ? `<span>${numberLabel(slot.coverage, 'coverage request')}</span>` : '',
                    ].join('')
                  : `<span>${slot.confirmed} of ${slot.needed} confirmed</span>`;
                return `<li class="parish-week-serving-row" data-needs-attention="${isAttention}">
          <p class="parish-week-serving-team">${escapeHtml(slot.ministry)}</p>
          <h4>${escapeHtml(slot.label)}</h4>
          <p class="parish-week-serving-when">${escapeHtml(slot.title)} · ${dayLabel(slot.day, { weekday: 'short', month: 'short', day: 'numeric' })} · ${timeLabel(slot.startsAt, data.timeZone)}</p>
          <div class="parish-week-serving-footer"><div>${badges}</div><div class="parish-week-serving-links">${weekLink(slot.href, 'Signup')}${weekLink(slot.manageHref, 'Manage signup')}</div></div>
        </li>`;
              })
              .join('')}</ul>`
          : '<p class="parish-week-empty">Dated ministry signups appear here automatically.</p>'
      }
    </aside>`;
  }

  function render(data: ParishWeek) {
    nav!.hidden = false;
    const dateRange = rangeLabel(data);
    const range = nav!.querySelector<HTMLElement>('[data-week-range]');
    if (range) range.textContent = dateRange;
    const fullWeek = nav!.querySelector<HTMLButtonElement>('[data-week-action="all"]');
    if (fullWeek) fullWeek.setAttribute('aria-pressed', String(!selectedDay));
    const dayButtons = nav!.querySelector<HTMLElement>('[data-week-days]');
    if (dayButtons) dayButtons.innerHTML = renderDayButtons(data);
    const events = data.events.filter((event) => !selectedDay || event.day === selectedDay);
    const slots = data.serving.filter((slot) => !selectedDay || slot.day === selectedDay);
    const grouped = new Map<string, ParishWeekEvent[]>();
    for (const event of events) {
      const existing = grouped.get(event.day);
      if (existing) existing.push(event);
      else grouped.set(event.day, [event]);
    }
    const agenda = [...grouped]
      .map(
        ([day, items]) =>
          `<section class="parish-week-agenda-day">
        <h4><time datetime="${day}">${dayLabel(day, { weekday: 'long', month: 'short', day: 'numeric' })}</time>
          ${day === data.today ? '<span>Today</span>' : ''}
        </h4>
        <ul>${items.map((item) => renderEvent(item, data.timeZone)).join('')}</ul>
      </section>`
      )
      .join('');
    const calendarNotice =
      data.calendarState === 'unavailable'
        ? '<p class="parish-week-notice" role="status">The connected parish calendar could not be loaded. Other events are shown below.</p>'
        : data.calendarState === 'not_connected'
          ? '<p class="parish-week-notice">Connect a calendar in Connections &amp; settings to include parish services.</p>'
          : '';
    const needsAttention = slots.some((slot) => slot.day >= data.today && (slot.open > 0 || slot.coverage > 0));
    const agendaPanel = `<section class="parish-week-agenda" aria-labelledby="parishWeekAgendaLabel">
        <header>
          <div><h3 id="parishWeekAgendaLabel">${selectedDay ? dayLabel(selectedDay, { weekday: 'long' }) + ' agenda' : 'Agenda'}</h3>
          <p>${numberLabel(events.length, 'scheduled event')}</p></div>
        </header>
        ${calendarNotice}
        ${agenda || '<p class="parish-week-empty">There are no scheduled events in this view.</p>'}
      </section>`;
    const servingPanel = renderServing(data, slots);
    details!.innerHTML = `<div class="parish-week-grid${data.signupsEnabled ? '' : ' parish-week-grid--agenda-only'}${needsAttention ? ' parish-week-grid--needs-attention' : ''}">
      ${needsAttention ? servingPanel + agendaPanel : agendaPanel + servingPanel}
    </div>`;
    message!.textContent = `${dateRange}. ${numberLabel(events.length, 'scheduled event')} shown.`;
  }

  async function load(nextWeek: string = requestedWeek) {
    const nextParishId = currentParish?.parishId || '';
    if (!nextParishId) return;
    if (parishId !== nextParishId) {
      parishId = nextParishId;
      week = null;
      selectedDay = '';
    }
    requestedWeek = nextWeek;
    request?.abort();
    const current = new AbortController();
    request = current;
    panel!.setAttribute('aria-busy', 'true');
    nav!.hidden = !week;
    details!.innerHTML = '<p class="parish-week-empty">Loading the parish week…</p>';
    message!.textContent = 'Loading the parish week.';
    try {
      const loaded = await fetchParishWeek(nextParishId, nextWeek, current.signal);
      if (current.signal.aborted || currentParish?.parishId !== nextParishId) return;
      const day = new URLSearchParams(window.location.search).get('day') || '';
      selectedDay = /^20\d{2}-\d{2}-\d{2}$/.test(day) && day >= loaded.weekStart && day <= loaded.weekEnd ? day : '';
      week = loaded;
      render(loaded);
    } catch {
      if (current.signal.aborted || currentParish?.parishId !== nextParishId) return;
      details!.innerHTML =
        '<div class="parish-week-empty" role="alert"><p>The parish week could not be loaded.</p><button type="button" data-week-action="retry">Try again</button></div>';
      message!.textContent = 'The parish week could not be loaded.';
    } finally {
      if (request === current) {
        request = null;
        panel!.setAttribute('aria-busy', 'false');
      }
    }
  }

  function rememberWeek(weekValue: string, dayValue = '') {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== 'communications') return;
    if (weekValue) url.searchParams.set('week', weekValue);
    else url.searchParams.delete('week');
    if (dayValue) url.searchParams.set('day', dayValue);
    else url.searchParams.delete('day');
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
  }

  panel.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      'button[data-week-action], button[data-week-day]'
    );
    if (!button) return;
    const { weekAction, weekDay } = button.dataset;
    if (weekAction === 'retry') {
      void load();
      return;
    }
    if (!week || request) return;
    if (weekDay || weekAction === 'all') {
      selectedDay = weekDay === selectedDay ? '' : weekDay || '';
      rememberWeek(week.weekStart, selectedDay);
      render(week);
      if (weekDay) nav!.querySelector<HTMLButtonElement>(`[data-week-day="${weekDay}"]`)?.focus();
    } else if (weekAction === 'current') {
      selectedDay = '';
      rememberWeek('');
      void load('');
    } else if (weekAction === 'previous' || weekAction === 'next') {
      selectedDay = '';
      const next = shiftDay(week.weekStart, weekAction === 'previous' ? -7 : 7);
      rememberWeek(next);
      void load(next);
    }
  });

  window.ParishFeatureRegistry.register('this-week', {
    load: () => {
      const selected = new URLSearchParams(window.location.search).get('week') || '';
      const valid = /^20\d{2}-\d{2}-\d{2}$/.test(selected) && localDate(selected).getUTCDay() === 1;
      return load(valid ? selected : '');
    },
    preview: previewParishWeek,
  });
})();
