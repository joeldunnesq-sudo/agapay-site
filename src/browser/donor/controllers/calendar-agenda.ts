function donorParishCalendarEventCategory(event: DonorParishCalendarEvent = {}) {
  if (event.commerceKind === 'meal') return 'gold';
  if (event.commerceKind === 'event') return 'blue';
  const title = String(event.title || '').toLowerCase();
  if (/liturgy|vespers|matins|orthros|paraklesis|akathist|vigil|service|confession/.test(title)) return 'gold';
  if (/fellowship|youth|class|study|meeting|festival|community|choir|coffee|ministry/.test(title)) return 'blue';
  return 'plum';
}

function donorParishCalendarDateFormatter(timezone: string) {
  if (!timezone) return undefined;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function donorParishCalendarZonedDateKey(date: Date, formatter?: Intl.DateTimeFormat) {
  if (!formatter) return donorParishCalendarDateKey(date);
  const parts = formatter.formatToParts(date);
  const { year, month, day } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${year}-${month}-${day}`;
}

function donorParishCalendarToday(timezone = donorParishCalendarView.timezone) {
  return new Date(
    `${donorParishCalendarZonedDateKey(new Date(), donorParishCalendarDateFormatter(timezone))}T12:00:00`
  );
}

function indexDonorParishCalendarEvents(events: DonorParishCalendarEvent[], timezone: string) {
  const eventsByDate = new Map<string, DonorParishCalendarEvent[]>();
  const formatter = donorParishCalendarDateFormatter(timezone);
  for (const event of events) {
    const startsAt = String(event.startsAt || '');
    const date = new Date(startsAt);
    if (Number.isNaN(date.getTime())) continue;
    const dateKey = event.allDay ? startsAt.slice(0, 10) : donorParishCalendarZonedDateKey(date, formatter);
    const dayEvents = eventsByDate.get(dateKey) || [];
    dayEvents.push(event);
    eventsByDate.set(dateKey, dayEvents);
  }
  return eventsByDate;
}

function renderDonorParishCalendarAvailability(payload: DonorPagePayload, hasEvents: boolean) {
  const retry = document.getElementById('parishCalendarRetry');
  if (retry) retry.hidden = !payload.unavailable;
  const timezone = document.getElementById('parishCalendarTimezone');
  if (timezone) {
    timezone.hidden = !hasEvents;
    timezone.textContent = donorParishCalendarView.timezoneLabel;
  }
}

async function retryDonorParishCalendar(button: HTMLButtonElement) {
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Refreshing…';
  try {
    await loadDonorCalendarPage(true);
    if (button.hidden) document.getElementById('parishCalendarStatus')?.focus();
  } finally {
    button.disabled = false;
    button.textContent = 'Retry calendar';
  }
}

function donorParishCalendarEventsOn(dateKey: string) {
  return donorParishCalendarView.eventsByDate.get(dateKey) || [];
}

function donorParishCalendarCelebrationsOn(dateKey: string) {
  return donorParishCalendarView.celebrations.filter((item) => item.date === dateKey);
}

function donorParishCalendarCelebrationHtml(item: Partial<DonorCalendarCelebration> = {}) {
  const type = ['birthday', 'anniversary', 'nameday'].includes(item.type!) ? item.type : 'nameday';
  const detail =
    type === 'anniversary' && item.years
      ? `${item.years}${item.years === 1 ? ' year' : ' years'}`
      : item.detail || item.typeLabel || 'Parish celebration';
  return `<article class="cal-parish-celebration ${type}"><span class="cal-parish-celebration-icon" aria-hidden="true">${DONOR_CALENDAR_CELEBRATION_ICONS[type!]}</span><span class="cal-parish-event-body"><em>${escapeHtml(item.typeLabel || 'Celebration')}</em><strong>${escapeHtml(item.label || 'Parish family')}</strong><small>${escapeHtml(detail)}</small></span></article>`;
}

function renderDonorParishCalendarAgenda(visibleDates: string[]) {
  const target = document.getElementById('parishCalendarEventList') as HTMLElement;
  if (!target) return;
  const { selectedDate, viewMode, unavailable } = donorParishCalendarView;
  const showMonth = document.getElementById('parishCalendarShowMonth');
  if (showMonth) showMonth.hidden = viewMode !== 'month' || !selectedDate;
  const showWeek = document.getElementById('parishCalendarShowWeek');
  if (showWeek) showWeek.hidden = !selectedDate;
  target.innerHTML = selectedDate
    ? donorParishCalendarDayHtml(selectedDate, true)
    : visibleDates.map((date) => donorParishCalendarDayHtml(date, false)).join('') ||
      `<div class="cal-parish-calendar-empty">${unavailable ? 'We could not refresh events right now.' : `No parish events or shared celebrations are scheduled for this ${viewMode}.`}</div>`;
}

function donorParishCalendarDayHtml(dateKey: string, includeEmpty: boolean) {
  const date = new Date(`${dateKey}T12:00:00`);
  const events = donorParishCalendarEventsOn(dateKey);
  const celebrations = donorParishCalendarCelebrationsOn(dateKey);
  const heading = escapeHtml(date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }));
  if (!events.length && !celebrations.length) {
    return includeEmpty
      ? `<div class="cal-parish-selected-head"><strong>${heading}</strong></div><div class="cal-parish-calendar-empty">${donorParishCalendarView.unavailable ? 'We could not refresh events right now.' : 'No parish events or shared celebrations are scheduled for this day.'}</div>`
      : '';
  }
  const counts = [
    events.length ? `${events.length} event${events.length === 1 ? '' : 's'}` : '',
    celebrations.length ? `${celebrations.length} celebration${celebrations.length === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const eventHtml = events
    .map((event) => {
      const time = event.allDay
        ? 'All day'
        : new Date(event.startsAt || '').toLocaleTimeString(undefined, {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: donorParishCalendarView.timezone || undefined,
          });
      const location = String(event.location || '').trim();
      const description = String(event.description || '').trim();
      const context = [event.typeLabel, event.hostName, event.availabilityLabel].filter(Boolean).join(' · ');
      const href = String(event.href || '').trim();
      const content = `<span class="cal-parish-event-marker" aria-hidden="true"></span><span class="cal-parish-event-body">${context ? `<em>${escapeHtml(context)}</em>` : ''}<strong>${escapeHtml(event.title || 'Parish event')}</strong><small>${escapeHtml(time)}${location ? ` · ${escapeHtml(location)}` : ''}</small>${description ? `<p>${escapeHtml(description)}</p>` : ''}</span>`;
      return href
        ? `<a class="cal-parish-event ${donorParishCalendarEventCategory(event)}" href="${escapeHtml(href)}">${content}</a>`
        : `<article class="cal-parish-event ${donorParishCalendarEventCategory(event)}">${content}</article>`;
    })
    .join('');
  return `<div class="cal-parish-selected-head"><strong>${heading}</strong><span>${counts}</span></div>${eventHtml}${celebrations.map(donorParishCalendarCelebrationHtml).join('')}`;
}
