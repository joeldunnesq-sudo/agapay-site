import type {} from '../native-contracts.js';
interface ParishLifeItem {
  date?: string;
  rank?: string;
  name?: string;
  id?: string;
  displayDate?: string;
  slotDate?: number | string;
  entryId?: string;
  sheetTitle?: string;
  ministryName?: string;
  label?: string;
  sheetId?: string;
  signup?: boolean;
  startsAt?: string;
  personal?: boolean;
  timeLabel?: string;
  allDay?: boolean;
  href?: string;
  title?: string;
  location?: string;
  status?: string;
  pinned?: boolean;
  read?: boolean;
  kind?: string;
  detail?: string;
  reason?: string;
  slotId?: string;
  publishedAt?: string | number;
  createdAt?: number | string;
  audioUrl?: string;
  category?: string;
  key?: string;
  source?: string;
  image?: string;
  youtubeUrl?: string;
  youtubeVideo?: boolean;
  channelUpload?: boolean;
  thumbnailUrl?: string;
  addedAt?: string;
  feedUrl?: string;
  episodeKey?: string;
  show?: string;
  durationSeconds?: number | string;
  positionSeconds?: string;
  artwork?: string;
  showTitle?: string;
  episodeTitle?: string;
  type?: string;
  years?: string;
  typeLabel?: string;
  icon?: string;
  subscribed?: string;
  posts?: string;
  sourceLabel?: string;
  imageUrl?: string;
  url?: string;
  unreadCount?: number | string;
  role?: string;
}
interface ParishLifePayload {
  available?: boolean;
  announcements?: ParishLifeItem[];
  posts?: ParishLifeItem[];
  youtube?: ParishLifeItem[];
  youtubeLatest?: ParishLifeItem;
  [key: string]: unknown;
  error?: string;
  code?: string;
  review?: { status: string; question: string };
  parish?: AppHeaderParish & { directoryEnabled?: boolean };
  events?: ParishLifeItem[];
  signups?: ParishLifeItem[];
  requests?: DonorSacramentRequest[];
  items?: ParishLifeItem[];
  actions?: ParishLifeItem[];
  groups?: ParishLifeItem[];
  recordings?: ParishLifeItem[];
  videos?: ParishLifeItem[];
  subscriptions?: ParishLifeItem[];
  episodes?: ParishLifeItem[];
  feeds?: ParishLifePayload[];
  unreadCount?: number;
  counts?: Record<string, number>;
  milestones?: DonorCalendarCelebrations;
}
function parishLifeEscape(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function parishLifeDate(value: unknown) {
  const date = new Date((value || '') as string as string);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function parishLifeCategory(value: unknown, fallback: string) {
  const normalized = String(value || fallback || '')
    .replaceAll('_', ' ')
    .trim();
  return normalized ? normalized.replace(/\b\w/g, (letter) => letter.toUpperCase()) : '';
}

const PARISH_LIFE_FAST_FEASTS: Record<string, string> = {
  'clean-monday': 'pascha',
  'apostles-fast-start': 'apostles-peter-paul',
  'dormition-fast-begins': 'dormition',
  'nativity-fast-begins': 'nativity-christ',
};

function parishLifeUpcomingLiturgicalEvents(calendar: string, fromDate: Date = new Date()) {
  const api = window.AGAPAYLiturgicalCalendar;
  if (!api?.liturgicalFeastsForYear) return [];
  const year = fromDate.getFullYear();
  const today = `${year}-${String(fromDate.getMonth() + 1).padStart(2, '0')}-${String(fromDate.getDate()).padStart(2, '0')}`;
  const seen = new Set();
  const events = [year, year + 1]
    .flatMap((feastYear) => api.liturgicalFeastsForYear(feastYear, calendar || 'julian'))
    .filter((event) => event.date >= today)
    .filter((event) => ['great', 'major'].includes(event.rank) || (event.rank === 'fast' && !/ends/i.test(event.name)))
    .sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name))
    .filter((event) => {
      const key = `${event.id || event.name}|${event.date}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const next = events[0];
  if (!next) return [];
  const associatedFeastId = next.rank === 'fast' ? PARISH_LIFE_FAST_FEASTS[next.id] : '';
  const associatedFeast = associatedFeastId
    ? events.find((event) => event.id === associatedFeastId && event.date >= next.date)
    : null;
  return associatedFeast ? [next, associatedFeast] : [next];
}

function parishLifeNextLiturgicalEvent(calendar: string, fromDate: Date = new Date()) {
  return parishLifeUpcomingLiturgicalEvents(calendar, fromDate)[0] || null;
}

function renderParishLifeServicesFallback(parish: AppHeaderParish | null, fromDate: Date = new Date()) {
  const target = document.getElementById('parishLifeServices') as HTMLElement;
  if (!target) return;
  const calendar = parish?.liturgicalCalendar || 'julian';
  const events = parishLifeUpcomingLiturgicalEvents(calendar, fromDate);
  if (!events.length) {
    target.innerHTML =
      '<strong>Liturgical calendar unavailable</strong><p>Open the full calendar to see upcoming feasts and fasting periods.</p>';
    return;
  }
  const calendarLabel = window.AGAPAYLiturgicalCalendar?.calendarLabel?.(calendar) || 'Church calendar';
  target.innerHTML = events
    .map((event, index) => {
      const date = new Date(`${event.date}T12:00:00`);
      const day = date.toLocaleDateString(undefined, { day: 'numeric' });
      const weekday = date.toLocaleDateString(undefined, { weekday: 'short' });
      const associatedWithFast = index > 0 && events[0]?.rank === 'fast';
      const eventType = associatedWithFast
        ? 'Feast associated with this fast'
        : event.rank === 'fast'
          ? 'Fasting period begins'
          : event.rank === 'great'
            ? 'Great feast'
            : 'Major feast';
      return `
      <a class="parish-life-liturgical-fallback" href="/myagapay/calendar">
        <span class="parish-life-fallback-date"><strong>${parishLifeEscape(day)}</strong><small>${parishLifeEscape(weekday)}</small></span>
        <span class="parish-life-fallback-copy"><strong>${parishLifeEscape(event.name)}</strong><small>${parishLifeEscape(event.displayDate)} · ${parishLifeEscape(eventType)} · ${parishLifeEscape(calendarLabel)}</small></span>
        <span class="parish-life-fallback-arrow" aria-hidden="true">›</span>
      </a>`;
    })
    .join('');
}

function parishLifeSignupEvents(payload: ParishLifePayload = {}) {
  return (payload.signups || [])
    .map((signup) => {
      const slotDate = Number(signup.slotDate);
      if (!Number.isFinite(slotDate)) return null;
      return {
        id: `signup-${signup.entryId}`,
        title: signup.sheetTitle || 'Your signup',
        location: signup.ministryName || '',
        startsAt: new Date(slotDate as string | number).toISOString(),
        timeLabel: `Signup · ${signup.label || 'Committed'}`,
        personal: true,
        signup: true,
        href: `/myagapay/signups?sheet=${encodeURIComponent(signup.sheetId || '')}`,
      };
    })
    .filter(Boolean) as ParishLifeItem[];
}

function parishLifePrioritizedUpcomingEvents(events: ParishLifeItem[] = [], limit: number = 4) {
  const sorted = [...events].sort((left, right) => String(left.startsAt).localeCompare(String(right.startsAt)));
  const signups = sorted.filter((event) => event.signup).slice(0, limit);
  const selected = [
    ...signups,
    ...sorted.filter((event) => !event.signup).slice(0, Math.max(0, limit - signups.length)),
  ];
  return selected.sort((left, right) => String(left.startsAt).localeCompare(String(right.startsAt)));
}

function renderParishLifeCalendarEvents(calendar: ParishLifePayload = {}, parish: AppHeaderParish | null) {
  const target = document.getElementById('parishLifeServices') as HTMLElement;
  const events = calendar?.events || [];
  if (!target || !events.length) {
    renderParishLifeServicesFallback(parish);
    return;
  }
  target.innerHTML = parishLifePrioritizedUpcomingEvents(events)
    .map((event) => {
      const date = new Date(event.startsAt! as string);
      const day = date.toLocaleDateString(undefined, { day: 'numeric' });
      const weekday = date.toLocaleDateString(undefined, { weekday: 'short' });
      const time = event.personal
        ? event.timeLabel
        : event.allDay
          ? 'All day'
          : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const tag = event.href ? 'a' : 'article';
      const href = event.href ? ` href="${parishLifeEscape(event.href)}"` : '';
      return `<${tag} class="parish-life-liturgical-fallback parish-life-synced-event${event.signup ? ' parish-life-signup-event' : ''}"${href}><span class="parish-life-fallback-date"><strong>${parishLifeEscape(day)}</strong><small>${parishLifeEscape(weekday)}</small></span><span class="parish-life-fallback-copy"><strong>${parishLifeEscape(event.title)}</strong><small>${parishLifeEscape(time)}${event.location ? ` · ${parishLifeEscape(event.location)}` : ''}</small></span><span class="parish-life-fallback-arrow" aria-hidden="true">›</span></${tag}>`;
    })
    .join('');
}

const PARISH_LIFE_SACRAMENT_LABELS: Record<string, string> = {
  house_blessing: 'House Blessing',
  baptism: 'Baptism',
  chrismation: 'Chrismation',
  wedding: 'Wedding',
  funeral: 'Funeral',
  memorial_service: 'Memorial Service',
  confession: 'Confession',
  home_visit: 'Home Visit',
  office_visit: 'Office Visit',
  anointing: 'Holy Unction',
  counseling: 'Pastoral Counseling',
  other: 'Parish Service',
};

function parishLifeApprovedServiceEvents(payload: ParishLifePayload = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return (payload.requests || [])
    .filter(
      (request) => request.status === 'scheduled' && (request.confirmedDate || request.requestedDate || '') >= today
    )
    .map((request) => {
      const date = request.confirmedDate || request.requestedDate;
      const time = request.confirmedTime || request.requestedTimeWindow || '';
      const timeMatch = String(time).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
      let hour = timeMatch ? Number(timeMatch[1]) : 12;
      if (timeMatch?.[3]?.toUpperCase() === 'PM' && hour < 12) hour += 12;
      if (timeMatch?.[3]?.toUpperCase() === 'AM' && hour === 12) hour = 0;
      const minute = timeMatch ? Number(timeMatch[2]) : 0;
      const startsAt = new Date(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`);
      return {
        id: `sacrament-${request.id}`,
        title: request.otherTypeLabel || PARISH_LIFE_SACRAMENT_LABELS[request.sacramentType] || 'Parish Service',
        location: request.locationAddress || '',
        startsAt: Number.isNaN(startsAt.getTime()) ? `${date}T12:00:00` : startsAt.toISOString(),
        timeLabel: time || 'Time to be confirmed',
        personal: true,
      };
    });
}

function parishLifeTierSectionsHtml(communicationsEnabled: boolean) {
  const audioLibraryOpen = document.querySelector('#parishLifeAudioToggle')?.getAttribute('aria-expanded') === 'true';
  return `
    ${
      communicationsEnabled
        ? `
    <section class="parish-life-home-section" aria-labelledby="yourMinistriesHeading">
      <div class="parish-life-section-head"><h2 id="yourMinistriesHeading">Your Ministries</h2><a href="/myagapay/groups">All Groups</a></div>
      <div class="parish-life-ministry-grid" id="parishLifeMinistries"><p class="sw-tool-loading parish-life-section-loading" role="status">Loading ministries…</p></div>
    </section>`
        : ''
    }
    <section class="parish-life-media" aria-labelledby="parishLifeMediaHeading">
      <h2 id="parishLifeMediaHeading">Media</h2>
      <section class="parish-life-audio-feature" aria-labelledby="listenHeading">
        <h3 id="listenHeading"><button type="button" class="parish-life-audio-summary" id="parishLifeAudioToggle" aria-expanded="${audioLibraryOpen}" aria-controls="parishLifeAudioPreview">Audio Library
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button></h3>
        <nav class="parish-life-audio-links" aria-label="Audio Library sections">
          <a href="/myagapay/teaching?mode=podcasts"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="11" r="3"/><path d="M7 11a5 5 0 0 1 10 0M4 11a8 8 0 0 1 16 0M9 16h6l1 5H8z"/></svg>Podcasts</a>
          <a href="/myagapay/teaching?mode=parish"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-2 4H6L4 5Zm4 4v11m8-11v11M6 20h12M12 11v6m-2-4h4"/></svg>Parish Audio</a>
          <a href="/myagapay/teaching?mode=radio"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 8 13-5M14 12h3m-3 4h3"/><rect x="3" y="8" width="18" height="12" rx="3"/><circle cx="8.5" cy="14" r="2"/></svg>Orthodox Radio</a>
        </nav>
      </section>
      <div class="parish-life-media-grid">
    <div class="parish-life-home-section parish-life-listen-section" id="parishLifeAudioPreview"${audioLibraryOpen ? '' : ' hidden'}>
      <section class="parish-life-listen-resume" id="parishLifeContinueListeningSection" aria-labelledby="continueListeningHeading" hidden>
        <div class="parish-life-listen-subhead"><h3 id="continueListeningHeading">Continue listening</h3></div>
        <div id="parishLifeContinueListening"></div>
      </section>
      <section class="parish-life-listen-latest" aria-labelledby="latestAudioHeading">
        <div class="parish-life-section-head"><h3 id="latestAudioHeading">${communicationsEnabled ? 'Latest audio' : 'Latest podcast episodes'}</h3></div>
        <div class="parish-life-recording-list" id="parishLifeListenItems"${communicationsEnabled ? '' : ' data-podcasts-only'}><p class="sw-tool-loading parish-life-section-loading" role="status">Loading audio…</p></div>
      </section>
    </div>
    <section class="parish-life-home-section parish-life-video-library" aria-labelledby="recentVideosHeading">
      <div class="parish-video-feature parish-video-feature--home">
        <h3 id="recentVideosHeading"><a href="/myagapay/media">Video Library</a></h3>
        <nav class="parish-life-video-links" aria-label="Video Library sections">
          <a href="/myagapay/media?view=streams"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9m9-9a6.4 6.4 0 0 1 0 9M4.5 4.5a10.6 10.6 0 0 0 0 15m15-15a10.6 10.6 0 0 1 0 15"/></svg>Streams</a>
          <a href="/myagapay/media?view=teachings"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></svg>Teachings</a>
        </nav>
      </div>
      ${
        communicationsEnabled
          ? `<div class="parish-life-video-preview" hidden>
        <h4>Latest video</h4>
        <div class="parish-life-video-grid" id="parishLifeVideos"><p class="sw-tool-loading parish-life-section-loading" role="status">Loading videos…</p></div>
      </div>`
          : ''
      }
    </section>
      </div>
    </section>
    <div id="parishLifeNewsMount">
      <section class="parish-life-home-section" aria-labelledby="recentNewsHeading">
        <div class="parish-life-section-head"><h3 id="recentNewsHeading">Recent news</h3><a href="/myagapay/news">All News</a></div>
        <p class="sw-tool-loading parish-life-section-loading" role="status">Loading news…</p>
      </section>
    </div>`;
}

function renderCommunityToolBadges(payload: ParishLifePayload = {}) {
  const counts = payload.counts || {};
  const labels: Record<string, string> = {
    signups: 'signup forms',
    exchange: 'Exchange listings',
    prayers: 'prayer requests',
  };
  const toolNames: Record<string, string> = {
    signups: 'Parish Signups',
    exchange: 'Parish Exchange',
    prayers: 'Prayer Requests',
  };
  document.querySelectorAll<HTMLElement>('[data-community-tool-badge]').forEach((badge) => {
    const tool = badge.dataset.communityToolBadge;
    const count = Math.max(0, Number(counts[tool!]) || 0);
    (badge as HTMLElement).hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.setAttribute(
      'aria-label',
      `${count} new ${labels[tool!] || 'items'} since you last opened ${toolNames[tool!] || 'this Community Tool'}`
    );
  });
}

function parishLifeInboxShellHtml(communicationsEnabled: boolean) {
  if (!communicationsEnabled) return '';
  return `<section class="parish-life-home-section" aria-labelledby="communityInboxHeading">
    <div class="parish-life-community-inbox" id="parishLifeCommunityInbox">
      <div class="parish-life-inbox-loading"><strong id="communityInboxHeading">Parish Today</strong><p class="sw-tool-loading parish-life-section-loading" role="status">Loading your parish summary…</p></div>
    </div>
  </section>`;
}

const parishLifeListenSources: { parish: ParishLifeItem[] | null; podcasts: ParishLifeItem[] | null } = {
  parish: null,
  podcasts: null,
};

function parishLifeInboxDate(value: unknown) {
  const date = new Date(Number(value) as string | number);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

let parishLifeInboxCelebrationState: DonorCalendarCelebrations = { items: [] };

let inboxFeed: ParishLifePayload | null = null;
let inboxSignups: ParishLifePayload | null = null;

function renderCommunityInbox(
  feed: ParishLifePayload | null,
  signupPayload: ParishLifePayload | null,
  celebrationPayload: DonorCalendarCelebrations | null = null
) {
  const target = document.getElementById('parishLifeCommunityInbox') as HTMLElement;
  if (!target) return;
  if (celebrationPayload && typeof celebrationPayload === 'object') {
    parishLifeInboxCelebrationState = {
      items: Array.isArray(celebrationPayload.items) ? celebrationPayload.items : [],
    };
  }
  const celebrationHtml = parishLifeInboxCelebrationsHtml(parishLifeInboxCelebrationState);
  inboxFeed = feed?.available !== false && Array.isArray(feed?.announcements) ? feed : null;
  inboxSignups = Array.isArray(signupPayload?.actions) ? signupPayload : null;
  const unreadAnnouncements = (inboxFeed?.announcements || [])
    .filter((item) => item.status === 'published' && !item.read)
    .sort(
      (left, right) =>
        Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) ||
        new Date(right.publishedAt || right.createdAt || 0).getTime() -
          new Date(left.publishedAt || left.createdAt || 0).getTime()
    );
  const allSignupActions = inboxSignups?.actions || [];
  const signupActions = allSignupActions.slice(0, unreadAnnouncements.length ? 2 : 4);
  const announcements = unreadAnnouncements.slice(0, 4 - signupActions.length);
  const actionCount =
    allSignupActions.length + Math.max(unreadAnnouncements.length, Number(inboxFeed?.unreadCount) || 0);
  const unavailable = [!inboxFeed && 'Announcements', !inboxSignups && 'Signups'].filter(Boolean);
  const recovery = unavailable.length
    ? `<div class="parish-life-inbox-recovery" role="status"><span>${unavailable.join(' and ')} temporarily unavailable.</span><button type="button" class="parish-life-inbox-action" onclick="location.reload()">Retry</button></div>`
    : '';
  if (!actionCount) {
    target.innerHTML = `<div class="parish-life-inbox-head ${unavailable.length ? 'is-unavailable' : 'is-caught-up'}"><span class="parish-life-inbox-symbol" aria-hidden="true">${unavailable.length ? '!' : '✓'}</span><span><strong id="communityInboxHeading">Parish Today</strong><p>${unavailable.length ? 'Some updates couldn’t load.' : 'You’re all caught up on parish updates.'}</p></span><a href="/myagapay/feed">Open inbox →</a></div>${recovery}${celebrationHtml}`;
    return;
  }
  const signupRows = signupActions
    .map((item) => {
      const actionLabel = item.kind === 'coverage' ? 'I can cover' : 'Claim spot';
      const icon = item.kind === 'coverage' ? '♡' : '✓';
      return `<article class="parish-life-inbox-item" data-community-action>
      <span class="parish-life-inbox-item-icon" aria-hidden="true">${icon}</span>
      <span class="parish-life-inbox-item-copy"><strong>${parishLifeEscape(item.title)}</strong><small>${parishLifeEscape(item.detail)}${item.slotDate ? ` · ${parishLifeEscape(parishLifeInboxDate(item.slotDate))}` : ''}</small>${item.reason ? `<small><b>Reason:</b> ${parishLifeEscape(item.reason)}</small>` : ''}</span>
      <button type="button" class="parish-life-inbox-action" data-kind="${parishLifeEscape(item.kind)}" data-id="${parishLifeEscape(item.id)}" data-slot-id="${parishLifeEscape(item.slotId || '')}" onclick="resolveParishLifeInboxAction(this)">${actionLabel}</button>
    </article>`;
    })
    .join('');
  const announcementRows = announcements
    .map(
      (item) => `<article class="parish-life-inbox-item" data-community-action>
    <span class="parish-life-inbox-item-icon is-announcement" aria-hidden="true">!</span>
    <span class="parish-life-inbox-item-copy"><strong>${parishLifeEscape(item.title)}</strong><small>${item.pinned ? 'Pinned announcement' : 'Unread announcement'} · ${parishLifeEscape(parishLifeDate(item.publishedAt || item.createdAt))}</small></span>
    <a class="parish-life-inbox-action" href="/myagapay/feed#${encodeURIComponent(item.id!)}">Review</a>
  </article>`
    )
    .join('');
  target.innerHTML = `
    <button class="parish-life-inbox-head" type="button" onclick="toggleParishLifeInbox(this)" aria-expanded="true">
      <span class="parish-life-inbox-symbol" aria-hidden="true">!</span>
      <span><strong id="communityInboxHeading">Parish Today</strong><p><b data-community-action-count>${actionCount}</b> ${actionCount === 1 ? 'thing needs' : 'things need'} your attention</p></span>
      <em aria-hidden="true">⌃</em>
    </button>
    <div class="parish-life-inbox-list">${signupRows}${announcementRows}<a class="parish-life-inbox-footer" href="/myagapay/feed">Open Community Inbox <span data-parish-life-unread hidden>0</span> →</a></div>${recovery}${celebrationHtml}`;
}

function toggleParishLifeInbox(button: HTMLButtonElement) {
  const list = button?.nextElementSibling;
  if (!list) return;
  const expanded = button.getAttribute('aria-expanded') !== 'false';
  button.setAttribute('aria-expanded', String(!expanded));
  (list as HTMLElement).hidden = expanded;
  const chevron = button.querySelector<HTMLElement>('em')!;
  if (chevron) chevron.textContent = expanded ? '⌄' : '⌃';
}

async function resolveParishLifeInboxAction(button: HTMLButtonElement) {
  const kind = button?.dataset.kind;
  const id = button?.dataset.id;
  const slotId = button?.dataset.slotId;
  if (!button || !id || !['coverage', 'waitlist'].includes(kind!)) return;
  button.disabled = true;
  const previous = button.textContent;
  button.textContent = kind === 'coverage' ? 'Accepting…' : 'Claiming…';
  try {
    const path =
      kind === 'coverage'
        ? `/api/donor/koinonia/signups/coverage/${encodeURIComponent(id!)}/accept`
        : `/api/donor/koinonia/signups/slots/${encodeURIComponent(slotId!)}/claim`;
    const response = await fetch(path, {
      method: 'POST',
      headers: { ...(window.MyAgapayShell?.authHeaders() || {}), 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const data = await (response.json().catch(() => ({})) as Promise<ParishLifePayload>);
    if (!response.ok) throw new Error(data.error || 'This action is no longer available.');
    if (inboxSignups) {
      renderCommunityInbox(inboxFeed, {
        ...inboxSignups,
        actions: (inboxSignups.actions || []).filter((item) => item.kind !== kind || String(item.id) !== id),
      });
    }
  } catch (error) {
    button.disabled = false;
    button.textContent = previous;
    const status = document.getElementById('parishLifeStatus') as HTMLElement;
    if (status) {
      status.hidden = false;
      status.textContent = (error as Error).message || 'Unable to complete that action.';
    }
  }
}

function renderRecentRecordings(teaching: ParishLifePayload = {}) {
  const recordings = (teaching.posts || [])
    .filter((post) => post.status === 'published' && Boolean(post.audioUrl))
    .sort(
      (left, right) =>
        Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) ||
        (new Date(right.publishedAt || right.createdAt || 0) as Date & number) -
          (new Date(left.publishedAt || left.createdAt || 0) as Date & number)
    )
    .slice(0, 8)
    .map((post) => ({
      kind: 'parish',
      key: `parish-${post.id}`,
      title: post.title,
      source: parishLifeCategory(post.category, 'homilies'),
      publishedAt: post.publishedAt || post.createdAt || '',
      pinned: Boolean(post.pinned),
      image: '',
      href: `/myagapay/teaching#${encodeURIComponent(post.id!)}`,
    }));
  parishLifeListenSources.parish = recordings;
  renderParishLifeListenItems();
}

function parishLifeBalancedListenItems(
  parishItems: ParishLifeItem[] = [],
  podcastItems: ParishLifeItem[] = [],
  limit: number = 5
) {
  const maximum = Math.max(0, Number(limit) || 0);
  if (!maximum) return [];
  const parish = [...parishItems];
  const podcasts = [...podcastItems];
  const selected: ParishLifeItem[] = [];
  const selectedKeys = new Set();
  const add = (item: ParishLifeItem | undefined) => {
    if (!item || selected.length >= maximum || selectedKeys.has(item.key)) return;
    selected.push(item);
    selectedKeys.add(item.key);
  };
  const podcastReserve = parish.length && podcasts.length ? 1 : 0;
  const parishReserve = Math.min(parish.length, 2, Math.max(0, maximum - podcastReserve));
  parish.slice(0, parishReserve).forEach(add);
  if (podcastReserve) add(podcasts[0]);
  [...parish, ...podcasts]
    .filter((item) => !selectedKeys.has(item.key))
    .sort(
      (left, right) =>
        (new Date(right.publishedAt || 0) as Date & number) - (new Date(left.publishedAt || 0) as Date & number)
    )
    .forEach(add);
  return selected.sort(
    (left, right) =>
      Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) ||
      (new Date(right.publishedAt || 0) as Date & number) - (new Date(left.publishedAt || 0) as Date & number)
  );
}

function renderParishLifeListenItems() {
  const target = document.getElementById('parishLifeListenItems') as HTMLElement;
  if (!target) return;
  const parishItems = parishLifeListenSources.parish || [];
  const podcastItems = parishLifeListenSources.podcasts || [];
  const items = parishLifeBalancedListenItems(parishItems, podcastItems, 5);
  if (!items.length && (parishLifeListenSources.parish === null || parishLifeListenSources.podcasts === null)) {
    target.innerHTML = '<p class="sw-tool-loading parish-life-section-loading" role="status">Loading audio…</p>';
    return;
  }
  if (!items.length) {
    target.innerHTML = target.hasAttribute('data-podcasts-only')
      ? '<div class="parish-life-empty-state"><strong>Discover Orthodox podcasts</strong><p>Follow a show in Audio Library to see new episodes here.</p></div>'
      : '<div class="parish-life-empty-state"><strong>No audio yet</strong><p>New parish recordings and episodes from your podcast subscriptions will appear here.</p></div>';
    return;
  }
  target.innerHTML = items
    .map((item) => {
      const isPodcast = item.kind === 'podcast';
      const label = isPodcast
        ? `Podcast · ${item.source}`
        : `${item.pinned ? 'Pinned · ' : ''}Parish audio · ${item.source}`;
      return `<a class="parish-life-recording-row" href="${parishLifeEscape(item.href)}">
      <span class="parish-life-audio-icon${item.image ? ' is-podcast-artwork' : ''}" aria-hidden="true">${item.image ? `<img src="${parishLifeEscape(item.image)}" alt="" loading="lazy" />` : '▶'}</span>
      <span><strong>${parishLifeEscape(item.title)}</strong><small>${parishLifeEscape(label)} · ${parishLifeEscape(parishLifeDate(item.publishedAt))}</small></span>
      <em>${isPodcast ? 'Listen' : 'Play'}</em>
    </a>`;
    })
    .join('');
}

function renderRecentVideos(media: ParishLifePayload = {}) {
  const target = document.getElementById('parishLifeVideos') as HTMLElement;
  if (!target || media.available !== true) return;
  target.closest<HTMLElement>('.parish-life-video-preview')!.hidden = false;
  const nativeVideos = (media.videos || []).filter((video) => !video.status || video.status === 'published');
  const curatedYouTube = (media.youtube || []).map((video) => ({ ...video, youtubeVideo: true }));
  const latestYouTube = media.youtubeLatest ? { ...media.youtubeLatest, youtubeVideo: true } : null;
  const byDate = (left: ParishLifeItem, right: ParishLifeItem) =>
    (new Date(right.publishedAt || right.createdAt || right.addedAt || 0) as Date & number) -
    (new Date(left.publishedAt || left.createdAt || left.addedAt || 0) as Date & number);
  const videos = [...nativeVideos, ...curatedYouTube, ...(latestYouTube ? [latestYouTube] : [])]
    .sort(byDate)
    .filter(
      (video, index, all) =>
        all.findIndex((candidate) => (candidate.youtubeUrl || candidate.id) === (video.youtubeUrl || video.id)) ===
        index
    )
    .slice(0, 1);
  if (!videos.length) {
    target.innerHTML =
      '<div class="parish-life-empty-state"><strong>No videos yet</strong><p>Published parish video will appear here.</p></div>';
    return;
  }
  target.innerHTML = videos
    .map((video) => {
      const youtubeId = video.youtubeVideo
        ? String(video.youtubeUrl || '').match(/[?&]v=([A-Za-z0-9_-]{6,20})/)?.[1] || ''
        : '';
      const hrefAttribute = youtubeId
        ? `href="/myagapay/media?youtube=${encodeURIComponent(youtubeId!)}"`
        : `href="/myagapay/media/watch?video=${encodeURIComponent(video.id!)}"`;
      const label = video.pinned
        ? 'Pinned · '
        : video.channelUpload
          ? 'Latest from YouTube · '
          : video.youtubeVideo
            ? 'YouTube · '
            : '';
      return `
    <a class="parish-life-video-card" ${hrefAttribute}>
      <span class="parish-life-video-thumb">${video.thumbnailUrl ? `<img src="${parishLifeEscape(video.thumbnailUrl)}" alt="" loading="lazy" />` : ''}<i aria-hidden="true">▶</i></span>
      <span class="parish-life-video-copy"><strong>${parishLifeEscape(video.title)}</strong><small>${parishLifeEscape(label + parishLifeDate(video.publishedAt || video.createdAt || video.addedAt))}</small></span>
    </a>`;
    })
    .join('');
}

function parishLifePodcastText(node: ParentNode, selector: string) {
  return node.querySelector<HTMLInputElement>(selector)?.textContent?.trim() || '';
}

function parishLifePodcastEpisodes(xml: string, feedUrl: string, fallbackArtwork: string = '') {
  const documentNode = new DOMParser().parseFromString(xml, 'application/xml');
  if (documentNode.querySelector<HTMLElement>('parsererror')!) throw new Error('Podcast feed could not be read.');
  const show = parishLifePodcastText(documentNode, 'channel > title') || 'Podcast';
  const showArtwork =
    documentNode.querySelector<HTMLElement>('channel image[href]')?.getAttribute('href') ||
    parishLifePodcastText(documentNode, 'channel > image > url') ||
    fallbackArtwork;
  return [...documentNode.querySelectorAll<HTMLElement>('item')]
    .map((item) => {
      const audioUrl = item.querySelector<HTMLElement>('enclosure')?.getAttribute('url') || '';
      const guid = parishLifePodcastText(item, 'guid');
      return {
        title: parishLifePodcastText(item, 'title') || 'Untitled episode',
        show,
        date: parishLifePodcastText(item, 'pubDate'),
        episodeKey: guid || audioUrl,
        audioUrl,
        image: item.querySelector<HTMLElement>('image[href]')?.getAttribute('href') || showArtwork,
        feedUrl,
      };
    })
    .filter((episode) => episode.audioUrl)
    .slice(0, 8);
}

function renderRecentPodcastEpisodes(subscriptions: ParishLifeItem[] = [], episodes: ParishLifeItem[] = []) {
  parishLifeListenSources.podcasts = subscriptions.length
    ? episodes.map((episode) => {
        const href = `/myagapay/teaching?mode=podcasts&feed=${encodeURIComponent(episode.feedUrl!)}&episode=${encodeURIComponent(episode.episodeKey!)}`;
        return {
          kind: 'podcast',
          key: `podcast-${episode.feedUrl}-${episode.episodeKey}`,
          title: episode.title,
          source: episode.show,
          publishedAt: episode.date,
          pinned: false,
          image: episode.image,
          href,
        };
      })
    : [];
  renderParishLifeListenItems();
}

function parishLifePodcastTime(value: unknown) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function parishLifeContinueListeningCard(item: ParishLifeItem) {
  const duration = Math.max(0, Number(item.durationSeconds) || 0);
  const position = Math.max(0, Number(item.positionSeconds) || 0);
  const percent = duration ? Math.min(100, Math.round((position / duration) * 100)) : 0;
  const href = `/myagapay/teaching?mode=podcasts&feed=${encodeURIComponent(item.feedUrl!)}&episode=${encodeURIComponent(item.episodeKey!)}&player=full`;
  return `<a class="parish-life-continue-card" href="${href}">
    <span class="parish-life-continue-art" aria-hidden="true">${item.artwork ? `<img src="${parishLifeEscape(item.artwork)}" alt="" loading="lazy" decoding="async" />` : '♫'}</span>
    <span class="parish-life-continue-copy">
      <small>Podcast · ${parishLifeEscape(item.showTitle || 'Orthodox Podcast')}</small>
      <strong>${parishLifeEscape(item.episodeTitle || 'Untitled episode')}</strong>
      <span class="parish-life-continue-progress" aria-hidden="true"><i style="width:${percent}%"></i></span>
      <em>${parishLifeEscape(parishLifePodcastTime(position))}${duration ? ` of ${parishLifeEscape(parishLifePodcastTime(duration))}` : ' listened'}</em>
    </span>
    <span class="parish-life-continue-play" aria-hidden="true">▶</span>
  </a>`;
}

function renderParishLifeContinueListening(item?: ParishLifeItem) {
  const section = document.getElementById('parishLifeContinueListeningSection');
  const target = document.getElementById('parishLifeContinueListening');
  if (!section || !target) return;
  section.hidden = !item;
  target.innerHTML = item ? parishLifeContinueListeningCard(item) : '';
}

async function loadParishLifeContinueListening(headers: Record<string, string>) {
  try {
    const [response, subscriptionsResponse] = await Promise.all([
      fetch('/api/listen/progress', { headers, cache: 'no-store' }),
      fetch('/api/listen/subscriptions', { headers, cache: 'no-store' }).catch(() => null),
    ]);
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const data = await (response.json().catch(() => ({})) as Promise<ParishLifePayload>);
    if (!response.ok) throw new Error(data.error || 'Unable to load podcast progress.');
    const subscriptions = subscriptionsResponse?.ok
      ? (await (subscriptionsResponse.json().catch(() => ({})) as Promise<ParishLifePayload>)).subscriptions || []
      : [];
    const latest = (Array.isArray(data.items) ? data.items : []).find((item) => item?.feedUrl && item.episodeKey);
    const artwork = subscriptions.find((subscription) => subscription.feedUrl === latest?.feedUrl)?.artwork;
    renderParishLifeContinueListening(latest && { ...latest, artwork: artwork || latest.artwork });
  } catch {
    // Listening progress must not block the rest of the Koinonia landing page.
    renderParishLifeContinueListening();
  }
}

const PARISH_LIFE_CELEBRATION_ICONS: Record<string, string> = {
  birthday:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11h14v9H5zM4 11h16M12 11v9M7 7h10v4H7z"/><path d="M9 7c-1.4-1.2-.7-3 1-3 1.2 0 2 1.1 2 3M15 7c1.4-1.2.7-3-1-3-1.2 0-2 1.1-2 3"/></svg>',
  anniversary:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S4.5 15.5 4.5 9.2A4.2 4.2 0 0 1 12 6.6a4.2 4.2 0 0 1 7.5 2.6C19.5 15.5 12 20 12 20Z"/></svg>',
  nameday:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1.7 1.8 2.6 3.3 2.6 4.8a2.6 2.6 0 0 1-5.2 0C9.4 6.3 10.3 4.8 12 3Z"/><path d="M8.5 11h7l-.8 9h-5.4zM7.5 20h9"/></svg>',
};

function parishLifeInboxCelebrationsHtml(payload: DonorCalendarCelebrations = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return '';
  const visible = items.slice(0, 3);
  const rows = visible
    .map((item) => {
      const detail =
        item.type === 'anniversary' && item.years
          ? `${item.years}${item.years === 1 ? ' year' : ' years'}`
          : item.typeLabel || 'Celebration';
      return `<a class="parish-life-inbox-celebration parish-life-inbox-celebration-${parishLifeEscape(item.type)}" href="/myagapay/calendar">
      <span class="parish-life-inbox-celebration-icon" aria-hidden="true">${PARISH_LIFE_CELEBRATION_ICONS[item.icon!] || PARISH_LIFE_CELEBRATION_ICONS.nameday}</span>
      <span><strong>${parishLifeEscape(item.label)}</strong><small>${parishLifeEscape(detail)}</small></span>
    </a>`;
    })
    .join('');
  const remaining = items.length - visible.length;
  return `<div class="parish-life-inbox-celebrations" aria-label="Celebrating today">
    <div class="parish-life-inbox-celebrations-head"><strong>Celebrating today</strong><a href="/myagapay/calendar">Full Calendar →</a></div>
    <div class="parish-life-inbox-celebrations-list">${rows}${remaining > 0 ? `<a class="parish-life-inbox-celebrations-more" href="/myagapay/calendar">+${remaining} more</a>` : ''}</div>
  </div>`;
}

async function loadRecentPodcastEpisodes(headers: Record<string, string>) {
  const target = document.getElementById('parishLifeListenItems') as HTMLElement;
  if (!target) return;
  try {
    const response = await fetch('/api/listen/subscriptions', { headers, cache: 'no-store' });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const data = await (response.json().catch(() => ({})) as Promise<ParishLifePayload>);
    if (!response.ok) throw new Error(data.error || 'Unable to load podcast subscriptions.');
    const subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : [];
    if (!subscriptions.length) {
      renderRecentPodcastEpisodes([], []);
      return;
    }
    const results = await Promise.allSettled(
      subscriptions.slice(0, 12).map(async (subscription) => {
        const feedResponse = await fetch(`/api/listen/rss?url=${encodeURIComponent(subscription.feedUrl!)}`, {
          cache: 'no-store',
        });
        if (!feedResponse.ok) throw new Error('Feed unavailable');
        return parishLifePodcastEpisodes(await feedResponse.text(), subscription.feedUrl!, subscription.artwork!);
      })
    );
    const episodes = results
      .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
      .sort(
        (left, right) =>
          (new Date(right.date as string).getTime() || 0) - (new Date(left.date as string).getTime() || 0)
      )
      .slice(0, 5);
    renderRecentPodcastEpisodes(subscriptions, episodes);
  } catch {
    // Podcast availability must not block the rest of the Koinonia landing page.
    parishLifeListenSources.podcasts = [];
    renderParishLifeListenItems();
  }
}

function renderRecentNews(sources: ParishLifePayload[] = []) {
  const mount = document.getElementById('parishLifeNewsMount') as HTMLElement;
  if (!mount) return;
  const articles = sources
    .flatMap((source) =>
      source?.subscribed ? (source.posts || []).map((post) => ({ ...post, source: source.sourceLabel || 'News' })) : []
    )
    .sort(
      (left, right) =>
        (new Date(right.publishedAt || 0) as Date & number) - (new Date(left.publishedAt || 0) as Date & number)
    )
    .slice(0, 4);
  if (!articles.length) {
    mount.innerHTML = `
      <section class="parish-life-home-section" aria-labelledby="recentNewsHeading">
        <div class="parish-life-section-head"><h3 id="recentNewsHeading">Recent news</h3><a href="/myagapay/news">All News</a></div>
        <a class="parish-life-news-invitation" href="/myagapay/news">
          <span class="parish-life-news-invitation-mark" aria-hidden="true">↗</span>
          <span><strong>Choose your news sources</strong><small>Nothing appears until you follow the sources you want.</small></span>
          <em>Choose sources</em>
        </a>
      </section>`;
    return;
  }
  mount.innerHTML = `
    <section class="parish-life-home-section" aria-labelledby="recentNewsHeading">
      <div class="parish-life-section-head"><h3 id="recentNewsHeading">Recent news</h3><a href="/myagapay/news">All News</a></div>
      <div class="parish-life-blog-list">${articles
        .map(
          (post) => `
        <a class="parish-life-blog-card${post.imageUrl ? ' has-image' : ''}" href="${parishLifeEscape(post.url)}" target="_blank" rel="noopener noreferrer">
          ${post.imageUrl ? `<span class="parish-life-blog-image"><img src="${parishLifeEscape(post.imageUrl)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></span>` : ''}
          <span class="parish-life-blog-source">${parishLifeEscape(post.source)}</span>
          <strong>${parishLifeEscape(post.title)}</strong><span class="parish-life-blog-arrow" aria-hidden="true">↗</span>
        </a>`
        )
        .join('')}</div>
    </section>`;
}

function renderMinistries(groups: ParishLifePayload = {}) {
  const target = document.getElementById('parishLifeMinistries') as HTMLElement;
  if (!target) return;
  const ministries = groups.groups || [];
  target.closest<HTMLElement>('section')!.hidden = ministries.length === 0;
  if (!ministries.length) {
    target.innerHTML = `
      <button type="button" class="parish-life-get-involved-card" onclick="requestParishServiceInterest(this)">
        <span class="parish-life-get-involved-mark" aria-hidden="true">✦</span>
        <span><strong>Get involved</strong><small>Tell your parish you’re ready to serve. Interest is counted privately.</small></span>
        <em>Let them know</em>
      </button>`;
    return;
  }
  target.innerHTML = ministries
    .slice(0, 6)
    .map(
      (group) => `
    <a class="parish-life-ministry-tile" href="/myagapay/groups?group=${encodeURIComponent(group.id!)}">
      <span class="parish-life-ministry-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="3"/><circle cx="5.5" cy="9" r="2.2"/><circle cx="18.5" cy="9" r="2.2"/><path d="M6.5 20c.4-4 2.4-6 5.5-6s5.1 2 5.5 6"/><path d="M1.5 20c.3-3 1.8-4.7 4-4.7 1 0 1.8.3 2.5.8"/><path d="M16 16.1c.7-.5 1.5-.8 2.5-.8 2.2 0 3.7 1.7 4 4.7"/></svg></span>
      <strong>${parishLifeEscape(group.name)}</strong>
      <small>${group.unreadCount ? `${Number(group.unreadCount)} new` : group.role === 'leader' ? 'Leader' : 'Caught up'}</small>
    </a>`
    )
    .join('');
}

async function requestParishServiceInterest(button: HTMLButtonElement) {
  if (button) button.disabled = true;
  try {
    const response = await fetch('/api/donor/ministry-service-interest', {
      method: 'POST',
      headers: window.MyAgapayShell?.authHeaders() || {},
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const data = await (response.json().catch(() => ({})) as Promise<ParishLifePayload>);
    if (!response.ok) throw new Error(data.error || 'Unable to notify your parish.');
    if (button?.isConnected) {
      button.classList.add('is-sent');
      button.innerHTML =
        '<span class="parish-life-get-involved-mark" aria-hidden="true">✓</span><span><strong>Interest sent</strong><small>Your parish dashboard has been notified that you want to serve.</small></span><em>Thank you</em>';
    }
  } catch (error) {
    const status = document.getElementById('parishLifeStatus') as HTMLElement;
    if (status) {
      status.hidden = false;
      status.textContent = (error as Error).message || 'Unable to notify your parish.';
    }
    if (button?.isConnected) button.disabled = false;
  }
}

async function parishLifeFetch(path: string, headers: Record<string, string>) {
  const response = await fetch(path, { headers, cache: 'no-store' });
  if (window.MyAgapayShell?.handleUnauthorized(response)) return null;
  const payload = await (response.json().catch(() => ({})) as Promise<ParishLifePayload>);
  return response.ok ? payload : { error: payload.error || 'Unavailable' };
}

function applyParishLifeExperience(
  experience: { communicationsEnabled: boolean; label: string; [field: string]: unknown },
  parish: AppHeaderParish | null
) {
  window.KoinoniaExperience?.parishContext(parish, false);
  document.title = `${experience.label} | My AGAPAY`;
  document.documentElement.dataset.parishLifeExperience = experience.communicationsEnabled ? 'koinonia' : 'today';
  document.querySelectorAll<HTMLElement>('[data-parish-life-label]').forEach((element) => {
    element.textContent = experience.label;
  });
  (document.getElementById('parishLifeSidebarName') as HTMLElement).textContent =
    parish?.name || 'Your church calendar';
  const sidebarCommunications = document.getElementById('parishLifeSidebarCommunications') as HTMLElement;
  if (sidebarCommunications) sidebarCommunications.hidden = !experience.communicationsEnabled;
  const inboxMount = document.getElementById('parishLifeInboxMount') as HTMLElement;
  if (inboxMount) inboxMount.innerHTML = parishLifeInboxShellHtml(experience.communicationsEnabled);
  (document.getElementById('parishLifeTierSections') as HTMLElement).innerHTML = parishLifeTierSectionsHtml(false);
}

function initializeParishLifeStructure() {
  const shell = window.MyAgapayShell;
  if (!shell?.capabilitiesLoaded?.()) {
    const inboxMount = document.getElementById('parishLifeInboxMount') as HTMLElement;
    if (inboxMount) inboxMount.innerHTML = '';
    (document.getElementById('parishLifeTierSections') as HTMLElement).innerHTML =
      '<p class="sw-tool-loading parish-life-structure-loading" data-parish-life-structure-loading role="status">Loading parish sections…</p>';
    return null;
  }
  const cachedExperience = shell.parishLifeExperience();
  applyParishLifeExperience(cachedExperience, null);
  return cachedExperience;
}

function prepareKoinoniaAccessRequest(
  headers: HeadersInit,
  directoryEnabled: boolean,
  review?: ParishLifePayload['review']
) {
  const section = document.getElementById('koinoniaAccessRequest') as HTMLElement;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-primary';
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'status');
  const needsReply = directoryEnabled && review?.status === 'returned';
  const replyLabel = document.createElement('label');
  const reply = document.createElement('textarea');
  if (needsReply) {
    const question = document.createElement('p');
    question.textContent = review?.question || '';
    reply.maxLength = 1200;
    replyLabel.textContent = 'Reply to your parish';
    replyLabel.append(reply);
    section.replaceChildren(question, replyLabel, button, feedback);
  } else {
    section.replaceChildren(button, feedback);
  }
  button.textContent = needsReply
    ? 'Send reply'
    : directoryEnabled
      ? 'Request parish approval'
      : 'Ask the parish to enable Directory';
  if (directoryEnabled && review?.status === 'pending') {
    button.disabled = true;
    button.textContent = 'Approval requested';
    feedback.textContent = 'Your request is in the parish’s Directory review queue.';
  } else if (directoryEnabled && review?.status === 'denied') {
    feedback.textContent = 'Your previous access request was declined by the parish.';
  }
  button.addEventListener('click', async () => {
    if (needsReply && !reply.value.trim()) {
      feedback.textContent = 'Enter a reply before sending.';
      reply.focus();
      return;
    }
    button.disabled = true;
    feedback.textContent = 'Sending your request…';
    try {
      const options: RequestInit & { headers: Headers } = { method: 'POST', headers: new Headers(headers) };
      if (needsReply) {
        options.headers.set('Content-Type', 'application/json');
        options.body = JSON.stringify({ message: reply.value.trim() });
      }
      const response = await fetch('/api/donor/koinonia-access', options);
      if (window.MyAgapayShell?.handleUnauthorized(response)) return;
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to send your request. Please try again.');
      if (result.action === 'already_approved') {
        window.location.reload();
        return;
      }
      if (needsReply) replyLabel.remove();
      button.textContent = 'Request sent';
      feedback.textContent =
        result.action === 'directory_requested'
          ? 'Your parish dashboard has been notified. Return here to request approval once Directory is enabled.'
          : 'Your request is in the parish’s Directory review queue. Check back here for updates.';
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : 'Unable to send your request.';
      button.disabled = false;
    }
  });
}

async function loadParishLife() {
  const status = document.getElementById('parishLifeStatus') as HTMLElement;
  const headers = window.MyAgapayShell?.authHeaders() || {};
  // The cached capability decides display structure only. Fresh dashboard and
  // Koinonia access requests below remain authoritative for data and access.
  initializeParishLifeStructure();
  try {
    const dashboardResponse = await fetch('/api/donor/dashboard?view=context', { headers, cache: 'no-store' });
    if (window.MyAgapayShell?.handleUnauthorized(dashboardResponse)) return;
    const dashboard = await (dashboardResponse.json().catch(() => ({})) as Promise<ParishLifePayload>);
    if (!dashboardResponse.ok) throw new Error(dashboard.error || 'Unable to load your parish.');
    const parish = dashboard.parish || null;
    const experience = window.MyAgapayShell!.parishLifeExperience(parish);
    applyParishLifeExperience(experience, parish);
    let hasKoinoniaAccess = experience.communicationsEnabled;
    if (experience.communicationsEnabled) {
      const accessResponse = await fetch('/api/donor/koinonia-access', { headers, cache: 'no-store' });
      if (window.MyAgapayShell?.handleUnauthorized(accessResponse)) return;
      const access = await (accessResponse.json().catch(() => ({})) as Promise<ParishLifePayload>);
      if (!accessResponse.ok) {
        if (
          accessResponse.status === 403 &&
          ['household_verification_required', 'parish_profile_required'].includes(access.code || '')
        ) {
          hasKoinoniaAccess = false;
          document
            .querySelectorAll<HTMLElement>('#parishLifeInboxMount, .parish-life-notification-bell')
            .forEach((element) => {
              element.hidden = true;
            });
          prepareKoinoniaAccessRequest(headers, parish?.directoryEnabled === true, access.review);
        } else {
          throw new Error(access.error || 'Unable to confirm Koinonia access.');
        }
      }
    }
    window.KoinoniaExperience?.parishContext(parish, experience.communicationsEnabled, hasKoinoniaAccess);
    if (hasKoinoniaAccess) {
      document.getElementById('parishLifeTierSections')!.innerHTML = parishLifeTierSectionsHtml(true);
    } else {
      parishLifeListenSources.parish = [];
    }
    const liturgicalDayPromise =
      typeof loadDonorLiturgicalDay === 'function'
        ? loadDonorLiturgicalDay(parish).catch(() => loadDonorLiturgicalDay(null))
        : Promise.resolve();
    const signupPayloadPromise =
      hasKoinoniaAccess && parish?.signupsEnabled
        ? parishLifeFetch('/api/donor/koinonia/signups/upcoming', headers).catch(() => null)
        : Promise.resolve({ signups: [], actions: [] });
    const calendarPromise = Promise.all([
      parishLifeFetch('/api/donor/parish-calendar', headers).catch(() => ({ unavailable: true, events: [] })),
      parishLifeFetch('/api/donor/sacraments', headers).catch(() => null),
      signupPayloadPromise,
    ])
      .then(([parishCalendar, sacramentRequests, signupCommitments]) => {
        const personalServices = parishLifeApprovedServiceEvents(sacramentRequests || {});
        const signupEvents = parishLifeSignupEvents(signupCommitments || {});
        const parishEvents = parishCalendar?.events || [];
        renderDonorParishCalendar(
          {
            ...(parishCalendar || {}),
            events: [...signupEvents, ...personalServices, ...parishEvents],
          },
          parish
        );
      })
      .catch(() => renderDonorParishCalendar({ unavailable: true }, parish));

    const podcastProgressPromise = loadParishLifeContinueListening(headers);
    const podcastsPromise = loadRecentPodcastEpisodes(headers);
    const parishNewsPromise = hasKoinoniaAccess
      ? Promise.all([
          parishLifeFetch('/api/donor/custom-news-feeds', headers),
          parishLifeFetch('/api/donor/external-feeds/parish_blog', headers),
        ])
      : Promise.resolve([null, null]);
    const newsPromise = Promise.all([
      parishNewsPromise,
      parishLifeFetch('/api/donor/external-feeds/oca', headers),
      parishLifeFetch('/api/donor/external-feeds/orthochristian', headers),
      parishLifeFetch('/api/donor/external-feeds/spzh', headers),
      parishLifeFetch('/api/donor/external-feeds/orthodoxtimes', headers),
      parishLifeFetch('/api/donor/external-feeds/orthodoxethos', headers),
    ]).then(([[customNews, parishBlog], ...newsSources]) => {
      renderRecentNews([
        ...([parishBlog, ...newsSources].filter(Boolean) as ParishLifePayload[]),
        ...(customNews?.feeds || []),
      ]);
    });

    if (!hasKoinoniaAccess) {
      await Promise.all([liturgicalDayPromise, calendarPromise, podcastProgressPromise, podcastsPromise, newsPromise]);
      status.hidden = true;
      return;
    }

    const celebrationsPromise = parishLifeFetch('/api/directory/member/milestones?days=1', headers).catch(() => ({
      milestones: { items: [] },
    }));
    const feedPromise = Promise.all([
      parishLifeFetch('/api/donor/feed', headers).catch(() => null),
      signupPayloadPromise,
      celebrationsPromise,
    ]).then(([feed, signupPayload, celebrations]) => {
      renderCommunityInbox(feed, signupPayload, celebrations?.milestones || null);
      if (inboxFeed) window.MyAgapayShell?.setFeedUnreadCount(Math.max(0, Number(inboxFeed.unreadCount) || 0));
    });
    const groupsPromise = parishLifeFetch('/api/donor/groups', headers).then((groups) => {
      renderMinistries(groups || {});
      const unread = (groups?.groups || []).reduce(
        (sum, group) => sum + Math.max(0, Number(group.unreadCount) || 0),
        0
      );
      window.MyAgapayShell?.setGroupsUnreadCount(unread);
    });
    const communityToolBadgesPromise = parishLifeFetch('/api/donor/koinonia/community-tools/badges', headers)
      .then((badges) => renderCommunityToolBadges(badges || {}))
      .catch(() => renderCommunityToolBadges({ counts: {} }));
    const teachingPromise = parishLifeFetch('/api/donor/teaching', headers).then((teaching) => {
      renderRecentRecordings(teaching || {});
      window.MyAgapayShell?.setTeachingUnreadCount(Math.max(0, Number(teaching?.unreadCount) || 0));
    });
    const mediaPromise = parishLifeFetch('/api/donor/videos', headers).then((media) => renderRecentVideos(media || {}));
    await Promise.all([
      liturgicalDayPromise,
      calendarPromise,
      feedPromise,
      groupsPromise,
      communityToolBadgesPromise,
      teachingPromise,
      podcastProgressPromise,
      podcastsPromise,
      mediaPromise,
      newsPromise,
    ]);
    status.hidden = true;
  } catch (error) {
    if (typeof loadDonorLiturgicalDay === 'function') await loadDonorLiturgicalDay(null);
    status.hidden = false;
    status.textContent = (error as Error).message || 'Unable to load this parish landing page.';
  }
}

window.parishLifeTierSectionsHtml = parishLifeTierSectionsHtml;
window.parishLifeInboxShellHtml = parishLifeInboxShellHtml;
window.initializeParishLifeStructure = initializeParishLifeStructure;
window.parishLifeNextLiturgicalEvent = parishLifeNextLiturgicalEvent;
window.parishLifeUpcomingLiturgicalEvents = parishLifeUpcomingLiturgicalEvents;
window.parishLifeBalancedListenItems = parishLifeBalancedListenItems;
window.renderCommunityInbox = renderCommunityInbox;
window.renderCommunityToolBadges = renderCommunityToolBadges;
window.toggleParishLifeInbox = toggleParishLifeInbox;
window.resolveParishLifeInboxAction = resolveParishLifeInboxAction;
window.requestParishServiceInterest = requestParishServiceInterest;
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('parishLifeTierSections')?.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('#parishLifeAudioToggle');
    const preview = document.getElementById('parishLifeAudioPreview');
    if (!button || !preview) return;
    preview.hidden = !preview.hidden;
    button.setAttribute('aria-expanded', String(!preview.hidden));
  });
  void loadParishLife();
});

declare global {
  interface Window {
    parishLifeTierSectionsHtml: typeof parishLifeTierSectionsHtml;
    parishLifeInboxShellHtml: typeof parishLifeInboxShellHtml;
    initializeParishLifeStructure: typeof initializeParishLifeStructure;
    parishLifeNextLiturgicalEvent: typeof parishLifeNextLiturgicalEvent;
    parishLifeUpcomingLiturgicalEvents: typeof parishLifeUpcomingLiturgicalEvents;
    parishLifeBalancedListenItems: typeof parishLifeBalancedListenItems;
    renderCommunityInbox: typeof renderCommunityInbox;
    renderCommunityToolBadges: typeof renderCommunityToolBadges;
    toggleParishLifeInbox: typeof toggleParishLifeInbox;
    resolveParishLifeInboxAction: typeof resolveParishLifeInboxAction;
    requestParishServiceInterest: typeof requestParishServiceInterest;
  }
}
