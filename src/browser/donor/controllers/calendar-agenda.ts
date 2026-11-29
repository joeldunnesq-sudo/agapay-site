function donorParishCalendarEventCategory(event: DonorParishCalendarEvent = {}) {
  if (event.commerceKind === 'meal') return 'gold';
  if (event.commerceKind === 'event') return 'blue';
  const title = String(event.title || '').toLowerCase();
  if (/liturgy|vespers|matins|orthros|paraklesis|akathist|vigil|service|confession/.test(title)) return 'gold';
  if (/fellowship|youth|class|study|meeting|festival|community|choir|coffee|ministry/.test(title)) return 'blue';
  return 'plum';
}

function donorParishCalendarEventsOn(dateKey: string) {
  return donorParishCalendarView.events.filter((event) => donorParishCalendarEventDateKey(event) === dateKey);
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
  target.innerHTML = selectedDate
    ? donorParishCalendarDayHtml(selectedDate, true)
    : visibleDates.map((date) => donorParishCalendarDayHtml(date, false)).join('') ||
      `<div class="cal-parish-calendar-empty">${unavailable ? 'We could not refresh events right now.' : 'No parish events or shared celebrations are scheduled for this month.'}</div>`;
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
      const eventDate = donorParishCalendarEventDate(event);
      const time = event.allDay
        ? 'All day'
        : eventDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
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
