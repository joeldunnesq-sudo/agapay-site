import type { TeachingDownload, TeachingEpisode } from './teaching-contracts.js';
import type { TeachingBindings } from './teaching.js';
declare const koinoniaPodcastState: TeachingBindings['koinoniaPodcastState'];
declare const runKoinoniaPodcastSearch: TeachingBindings['runKoinoniaPodcastSearch'];
declare const koinoniaIcon: TeachingBindings['koinoniaIcon'];
declare const toggleKoinoniaPodcastActions: TeachingBindings['toggleKoinoniaPodcastActions'];
declare const toggleKoinoniaPodcastDetails: TeachingBindings['toggleKoinoniaPodcastDetails'];
declare const toggleKoinoniaPodcastQueue: TeachingBindings['toggleKoinoniaPodcastQueue'];
declare const loadKoinoniaPodcastDownloads: TeachingBindings['loadKoinoniaPodcastDownloads'];
declare const koinoniaPodcastIsSubscribed: TeachingBindings['koinoniaPodcastIsSubscribed'];
declare const TEACHING_FILTERS: TeachingBindings['TEACHING_FILTERS'];
declare const teachingState: TeachingBindings['teachingState'];
declare const teachingPostsForFilter: TeachingBindings['teachingPostsForFilter'];
declare const playKoinoniaPodcast: TeachingBindings['playKoinoniaPodcast'];
declare const queueKoinoniaPodcast: TeachingBindings['queueKoinoniaPodcast'];
declare const resolveKoinoniaProgressEpisode: TeachingBindings['resolveKoinoniaProgressEpisode'];
declare const loadKoinoniaPodcastSubscriptions: TeachingBindings['loadKoinoniaPodcastSubscriptions'];
declare const loadKoinoniaPodcastLatest: TeachingBindings['loadKoinoniaPodcastLatest'];
declare const toggleKoinoniaPodcastPlayback: TeachingBindings['toggleKoinoniaPodcastPlayback'];
declare const PODCAST_QUEUE_LIMIT: TeachingBindings['PODCAST_QUEUE_LIMIT'];

function podcastText(node: Document | Element, selector: string) {
  return node.querySelector(selector)?.textContent?.trim() || '';
}

function podcastEpisodeKey(guid: unknown, audioUrl: unknown) {
  return String(guid || '').trim() || String(audioUrl || '').trim();
}

function podcastDurationSeconds(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.round(Number(raw));
  const parts = raw.split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return null;
  return Math.round(parts.reduce((total, part) => total * 60 + part, 0));
}

function podcastDescription(item: Element) {
  const richNotes = item.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/', 'encoded')[0];
  const source = richNotes?.textContent?.trim() || podcastText(item, 'description');
  const template = document.createElement('template');
  template.innerHTML = source.slice(0, 32000);
  template.content.querySelectorAll('script, style, template, noscript').forEach((node) => node.remove());
  template.content.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  template.content.querySelectorAll('li').forEach((node) => {
    node.prepend('• ');
    node.append('\n');
  });
  template.content.querySelectorAll('p, div, ul, ol, blockquote, h1, h2, h3, h4').forEach((node) => {
    node.prepend('\n\n');
    node.append('\n\n');
  });
  return (template.content.textContent || '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseKoinoniaPodcastFeed(xml: string, xmlUrl: string) {
  const documentNode = new DOMParser().parseFromString(xml, 'application/xml');
  if (documentNode.querySelector('parsererror')) throw new Error('This podcast feed could not be read.');
  const title = podcastText(documentNode, 'channel > title') || 'Podcast';
  const image =
    documentNode.querySelector('channel image[href]')?.getAttribute('href') ||
    podcastText(documentNode, 'channel > image > url');
  const episodes = [...documentNode.querySelectorAll('item')]
    .map((item) => {
      const enclosure = item.querySelector('enclosure');
      const audioUrl = enclosure?.getAttribute('url') || '';
      const guid = podcastText(item, 'guid');
      const duration = podcastText(item, 'duration');
      const link = podcastText(item, 'link');
      return {
        title: podcastText(item, 'title') || 'Untitled episode',
        show: title,
        guid,
        episodeKey: podcastEpisodeKey(guid, audioUrl),
        audioUrl,
        date: podcastText(item, 'pubDate'),
        duration,
        durationSeconds: podcastDurationSeconds(duration),
        description: podcastDescription(item),
        link,
        video: parsePodcastEpisodeVideo(item, xmlUrl, link),
        image: item.querySelector('image[href]')?.getAttribute('href') || image,
        xmlUrl,
      };
    })
    .filter((episode) => episode.audioUrl)
    .slice(0, 30);
  return { title, image, episodes };
}

function podcastTime(value: unknown) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function podcastCover(artwork: string | undefined) {
  return `<span class="koinonia-podcast-cover" aria-hidden="true">${koinoniaIcon('audio')}${
    artwork ? `<img src="${teachingEscape(artwork)}" alt="" loading="lazy" />` : ''
  }</span>`;
}

function renderPodcastEpisodeRows(target: HTMLElement, rows: string[], limit: number) {
  const visibleRows = target.querySelector('[data-podcast-visible-rows]');
  const extraRows = target.querySelector('[data-podcast-extra-rows]');
  const disclosure = target.querySelector('details');
  if (!visibleRows || !extraRows || !disclosure) return;
  visibleRows.innerHTML = rows.slice(0, limit).join('');
  extraRows.innerHTML = rows.slice(limit).join('');
  disclosure.hidden = rows.length <= limit;
  if (disclosure.hidden) disclosure.open = false;
}

function renderKoinoniaContinueListening() {
  const section = document.getElementById('koinoniaContinueListening');
  const list = document.getElementById('koinoniaContinueList');
  if (!section || !list) return;
  section.hidden = !koinoniaPodcastState.progressItems.length;
  const rows = koinoniaPodcastState.progressItems.map((item, index) => {
    const duration = Number(item.durationSeconds) || 0;
    const position = Math.max(0, Number(item.positionSeconds) || 0);
    const percent = duration ? Math.min(100, Math.round((position / duration) * 100)) : 0;
    const artwork = koinoniaPodcastState.subscriptions.find((show) => show.feedUrl === item.feedUrl)?.artwork;
    return `<div class="podcast-resume-row"><button type="button" class="koinonia-continue-item" data-podcast-hold="progress" data-episode-index="${index}" onclick="resumeKoinoniaPodcastProgress(${index})">
      ${podcastCover(artwork)}
      <span class="podcast-resume-copy"><small>${teachingEscape(item.showTitle || 'Podcast')}</small><strong>${teachingEscape(item.episodeTitle || 'Untitled episode')}</strong><span class="koinonia-continue-progress" aria-hidden="true"><i style="width:${percent}%"></i></span><em>${duration > position ? `${podcastTime(duration - position)} left` : `${podcastTime(position)} listened`}</em></span>
      <span class="koinonia-continue-play" aria-label="Resume">${koinoniaIcon('play')}</span>
    </button><button class="podcast-resume-add" type="button" data-podcast-add-progress="${index}" aria-label="Add ${teachingEscape(item.episodeTitle || 'episode')} to Up Next">+</button></div>`;
  });
  renderPodcastEpisodeRows(list, rows, 1);
}

async function renderKoinoniaPodcastDownloads() {
  const list = document.getElementById('koinoniaPodcastDownloads');
  if (!list) return;
  const downloads = await loadKoinoniaPodcastDownloads().catch(() => []);
  list.innerHTML = downloads.length
    ? downloads
        .map(
          (episode, index) => `
    <div class="koinonia-podcast-latest-row">
      <button type="button" data-podcast-hold="downloads" data-episode-index="${index}" onclick="playDownloadedKoinoniaPodcast(${index})"><span class="koinonia-podcast-result-art">${episode.image ? `<img src="${teachingEscape(episode.image)}" alt="" loading="lazy" />` : koinoniaIcon('audio')}</span><span><small>${teachingEscape(episode.show)}</small><strong>${teachingEscape(episode.title)}</strong><em>Available offline</em></span><span aria-hidden="true">${koinoniaIcon('play')}</span></button>
      <div class="podcast-download-actions"><button type="button" class="podcast-queue-button" data-podcast-add-download="${index}" aria-label="Add ${teachingEscape(episode.title)} to Up Next">+</button><button type="button" onclick="removeDownloadedKoinoniaPodcast(${index})" aria-label="Remove ${teachingEscape(episode.title)} download">Remove</button></div>
    </div>`
        )
        .join('')
    : '<div class="feed-empty"><strong>No downloads yet</strong><span>Open an episode, tap the three dots, and choose Download episode.</span></div>';
}

function renderKoinoniaPodcastSubscriptions() {
  const target = document.getElementById('koinoniaPodcastSubscriptions');
  if (!target) return;
  if (!koinoniaPodcastState.subscriptions.length) {
    target.innerHTML =
      '<div class="feed-empty"><strong>No shows followed yet</strong><p>Find a show and subscribe to see its new episodes in Latest.</p></div>';
    return;
  }
  target.innerHTML = koinoniaPodcastState.subscriptions
    .map(
      (podcast, index) => `<article class="koinonia-podcast-subscription">
    <button type="button" onclick="openKoinoniaSubscribedPodcast(${index})">${podcastCover(podcast.artwork)}<span><strong>${teachingEscape(podcast.title || 'Podcast')}</strong>${podcast.author ? `<small>${teachingEscape(podcast.author)}</small>` : ''}</span></button>
    <button type="button" class="is-remove" aria-label="Unsubscribe from ${teachingEscape(podcast.title || 'this podcast')}" onclick="unsubscribeKoinoniaPodcastByIndex(${index})">Unsubscribe</button>
  </article>`
    )
    .join('');
}

function renderKoinoniaPodcastLatest() {
  const target = document.getElementById('koinoniaPodcastLatest');
  const status = document.getElementById('koinoniaPodcastLatestStatus');
  const refresh = document.getElementById('podcastRefresh');
  if (!target || !status) return;
  if (refresh) refresh.hidden = !koinoniaPodcastState.subscriptions.length;
  if (!koinoniaPodcastState.subscriptions.length) {
    status.textContent = '';
    target.innerHTML =
      '<div class="feed-empty"><strong>Your newest episodes will appear here</strong><p>Subscribe to a show to see its new episodes as they come out.</p></div>';
    return;
  }
  const latest = koinoniaPodcastState.latestEpisodes.slice(0, 5);
  status.textContent = latest.length
    ? `${latest.length} recent ${latest.length === 1 ? 'episode' : 'episodes'} from ${koinoniaPodcastState.subscriptions.length} subscription${koinoniaPodcastState.subscriptions.length === 1 ? '' : 's'}`
    : 'No playable recent episodes were found.';
  target.innerHTML = latest
    .map(
      (episode, index) => `<div class="koinonia-podcast-latest-row">
    <button type="button" data-podcast-hold="latestEpisodes" data-episode-index="${index}" onclick="playKoinoniaPodcastLatestEpisode(${index})">${podcastCover(episode.image)}<span><small>${teachingEscape(episode.show)}</small><strong>${teachingEscape(episode.title)}</strong><em>${[teachingDate(episode.date), episode.duration].filter(Boolean).map(teachingEscape).join(' · ')}</em></span><b aria-hidden="true">${koinoniaIcon('play')}</b></button>
    <button type="button" class="podcast-queue-button" onclick="queueKoinoniaPodcastLatestEpisode(${index})" aria-label="Add ${teachingEscape(episode.title)} to Up Next" title="Add to Up Next"><span aria-hidden="true">+</span></button>
  </div>`
    )
    .join('');
}

async function searchKoinoniaPodcasts(event: SubmitEvent) {
  event.preventDefault();
  const query = (document.getElementById('koinoniaPodcastQuery') as HTMLInputElement | null)?.value.trim() || '';
  const button = (event.currentTarget as HTMLFormElement).querySelector<HTMLButtonElement>('button[type="submit"]');
  await runKoinoniaPodcastSearch(query, button);
}

function renderKoinoniaPodcastResults() {
  const target = document.getElementById('koinoniaPodcastResults');
  if (!target) return;
  target.innerHTML = koinoniaPodcastState.results.length
    ? koinoniaPodcastState.results
        .map(
          (podcast, index) => `
    <button type="button" class="koinonia-podcast-result" onclick="openKoinoniaPodcast(${index})">
      ${podcastCover(podcast.artwork)}
      <span><strong>${teachingEscape(podcast.title || 'Podcast')}</strong>${podcast.author || podcast.category ? `<small>${teachingEscape(podcast.author || podcast.category)}</small>` : ''}</span>
    </button>`
        )
        .join('')
    : '';
}

function renderKoinoniaPodcastShow() {
  const podcast = koinoniaPodcastState.show;
  const show = document.getElementById('koinoniaPodcastShow');
  if (!show || !podcast) return;
  const subscribed = koinoniaPodcastIsSubscribed(podcast.url);
  show.hidden = false;
  show.innerHTML = `<header><span class="koinonia-podcast-cover is-large">${podcast.image || podcast.artwork ? `<img src="${teachingEscape(podcast.image || podcast.artwork)}" alt="" />` : koinoniaIcon('audio')}</span><span><small>Podcast</small><h3>${teachingEscape(podcast.title)}</h3><p>${podcast.episodes.length} recent episodes</p></span><button type="button" class="koinonia-podcast-subscribe${subscribed ? ' is-subscribed' : ''}" onclick="${subscribed ? `unsubscribeKoinoniaPodcastByFeed()` : `subscribeKoinoniaPodcast()`}">${subscribed ? 'Subscribed' : 'Subscribe'}</button></header><div>${
    podcast.episodes
      .map(
        (episode, episodeIndex) => `
    <div class="koinonia-podcast-episode-row"><button type="button" class="koinonia-podcast-episode" data-podcast-hold="episodes" data-episode-index="${episodeIndex}" onclick="playKoinoniaPodcastEpisode(${episodeIndex})">
      <span aria-hidden="true">${koinoniaIcon('play')}</span><span><strong>${teachingEscape(episode.title)}</strong><small>${teachingEscape(teachingDate(episode.date))}${episode.duration ? ` · ${teachingEscape(episode.duration)}` : ''}</small></span><em>Play</em>
    </button><button type="button" class="koinonia-podcast-queue" onclick="queueKoinoniaPodcastEpisode(${episodeIndex})" aria-label="Add ${teachingEscape(episode.title)} to Up Next">Up Next</button></div>`
      )
      .join('') ||
    '<div class="feed-empty"><strong>No playable episodes</strong><p>This feed did not provide audio enclosures.</p></div>'
  }</div>`;
}

function podcastQueueStorageKey() {
  try {
    const session = window.AGAPAYDonorSession?.session();
    const email = session?.email.trim().toLowerCase();
    return session?.token && email ? `agapay:podcast-queue:v1:${email}` : '';
  } catch {
    return '';
  }
}

function isStoredPodcastEpisode(value: unknown): value is TeachingEpisode {
  if (!value || typeof value !== 'object') return false;
  const episode = value as Record<string, unknown>;
  return (
    typeof episode.episodeKey === 'string' &&
    Boolean(episode.episodeKey) &&
    typeof episode.title === 'string' &&
    typeof episode.audioUrl === 'string' &&
    Boolean(episode.audioUrl) &&
    episode.live !== true &&
    ['guid', 'show', 'date', 'duration', 'description', 'link', 'image', 'xmlUrl'].every(
      (field) => episode[field] === undefined || typeof episode[field] === 'string'
    ) &&
    (episode.durationSeconds == null || Number.isFinite(episode.durationSeconds)) &&
    (episode.trackProgress === undefined || typeof episode.trackProgress === 'boolean')
  );
}

function restoreKoinoniaPodcastQueue(key = podcastQueueStorageKey()) {
  const changedAccount = key !== koinoniaPodcastState.queueStorageKey;
  koinoniaPodcastState.queueStorageKey = key;
  if (changedAccount) koinoniaPodcastState.queue = [];

  try {
    if (key) {
      const stored: unknown = JSON.parse(localStorage.getItem(key) || '[]');
      const queue = Array.isArray(stored) ? stored.filter(isStoredPodcastEpisode) : [];
      koinoniaPodcastState.queue = queue.slice(0, PODCAST_QUEUE_LIMIT);
    }
  } catch {
    // Keep the current account's in-memory queue if storage is unavailable.
  }
  renderKoinoniaPodcastQueue();
}

function bindKoinoniaPodcastQueue() {
  restoreKoinoniaPodcastQueue();
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return;
    const key = podcastQueueStorageKey();
    if (event.key === null || event.key === key || key !== koinoniaPodcastState.queueStorageKey) {
      restoreKoinoniaPodcastQueue(key);
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) restoreKoinoniaPodcastQueue();
  });
}

function saveKoinoniaPodcastQueue() {
  const key = podcastQueueStorageKey();
  if (key !== koinoniaPodcastState.queueStorageKey) {
    restoreKoinoniaPodcastQueue(key);
    return false;
  }
  try {
    if (key) localStorage.setItem(key, JSON.stringify(koinoniaPodcastState.queue));
  } catch {
    renderKoinoniaPodcastQueue(true);
    return true;
  }
  renderKoinoniaPodcastQueue();
  return true;
}

function renderKoinoniaPodcastQueue(saveFailed = false) {
  const count = document.getElementById('koinoniaPodcastQueueCount');
  const size = document.getElementById('koinoniaPodcastQueueSize');
  const status = document.getElementById('koinoniaPodcastQueueStatus');
  const items = koinoniaPodcastState.queue;
  document.querySelectorAll<HTMLElement>('[data-podcast-queue-save-error]').forEach((notice) => {
    notice.hidden = !saveFailed;
  });
  document.querySelectorAll<HTMLElement>('[data-podcast-queue-action]').forEach((button) => {
    button.hidden = !items.length;
  });
  if (size) {
    size.hidden = !items.length;
    size.textContent = String(items.length);
  }
  if (count) {
    count.hidden = !items.length;
    count.textContent = `${items.length} Up Next`;
  }
  if (status && !status.textContent?.startsWith(`${items.length} `)) {
    status.textContent = `${items.length} ${items.length === 1 ? 'episode' : 'episodes'} in Up Next.`;
  }
  const rows = items.length
    ? items
        .map(
          (episode, index) =>
            `<div class="podcast-queue-row">
                <button data-queued-episode="${index}" type="button" class="podcast-queue-episode" onclick="playQueuedKoinoniaPodcast(${index})"><span class="podcast-queue-position" aria-hidden="true">${index + 1}</span>${podcastCover(episode.image)}<span><small>${teachingEscape(episode.show || 'Podcast')}</small><strong>${teachingEscape(episode.title)}</strong></span></button>
                <div class="podcast-queue-order" role="group" aria-label="Queue actions for ${teachingEscape(episode.title)}">
                  <button type="button" onclick="moveQueuedKoinoniaPodcast(${index}, 0)" title="Play next" aria-label="Play next"${index ? '' : ' disabled'}>⤒</button>
                  <button type="button" onclick="moveQueuedKoinoniaPodcast(${index}, ${index - 1})" title="Move up" aria-label="Move up"${index ? '' : ' disabled'}>↑</button>
                  <button type="button" onclick="moveQueuedKoinoniaPodcast(${index}, ${index + 1})" title="Move down" aria-label="Move down"${index < items.length - 1 ? '' : ' disabled'}>↓</button>
                  <button type="button" onclick="removeQueuedKoinoniaPodcast(${index})" title="Remove from Up Next" aria-label="Remove from Up Next">×</button>
                </div>
              </div>`
        )
        .join('')
    : '<span class="podcast-queue-empty">Your queue is empty. Press and hold an episode or use its add button.</span>';
  document.querySelectorAll('[data-podcast-queue-items]').forEach((list) => {
    list.innerHTML = rows;
  });
  renderPodcastUpNext(items);
  updatePodcastPickerButtons();
}

function renderPodcastUpNext(items: TeachingEpisode[]) {
  const track = document.getElementById('podcastUpNextTrack');
  if (!track) return;
  const tileLimit = 10;
  const selected = (track.contains(document.activeElement) && document.activeElement) || null;
  const position = Array.from(track.children).indexOf(selected as Element);
  const offset = track.scrollLeft;
  const tiles = items.slice(0, tileLimit).map(
    (
      episode,
      index
    ) => `<button class="podcast-up-next-tile" type="button" data-up-next-index="${index}" onclick="playQueuedKoinoniaPodcast(${index})" aria-label="Play ${teachingEscape(episode.title)}">
      ${podcastCover(episode.image)}<span><strong>${teachingEscape(episode.title)}</strong><small>${teachingEscape(episode.show || 'Podcast')}</small></span>
    </button>`
  );
  const add =
    '<button class="podcast-up-next-add" type="button" data-open-podcast-picker aria-label="Add episodes to Up Next" aria-haspopup="dialog" aria-controls="koinoniaPodcastEpisodePicker"><span aria-hidden="true">+</span></button>';
  const addTiles = items.length === 0 ? add.repeat(3) : add;
  track.innerHTML = tiles.join('') + (items.length < tileLimit ? addTiles : '');
  track.scrollLeft = offset;
  if (position >= 0)
    (track.children[Math.min(position, track.children.length - 1)] as HTMLButtonElement | undefined)?.focus({
      preventScroll: true,
    });
  updatePodcastUpNextArrows(track);
}

function updatePodcastUpNextArrows(track: HTMLElement) {
  const available = track.scrollWidth - track.clientWidth;
  document.querySelectorAll<HTMLButtonElement>('[data-up-next-scroll]').forEach((button) => {
    button.hidden = available <= 1 || koinoniaPodcastState.queue.length === 0;
    button.disabled = button.dataset.upNextScroll === '1' ? track.scrollLeft >= available - 1 : track.scrollLeft <= 1;
  });
}

function announcePodcastQueue(message: string) {
  window.clearTimeout(koinoniaPodcastState.queueFeedbackTimer);
  document.querySelectorAll<HTMLElement>('[data-podcast-queue-feedback]').forEach((status) => {
    status.textContent = message;
  });
  koinoniaPodcastState.queueFeedbackTimer = window.setTimeout(() => {
    document.querySelectorAll<HTMLElement>('[data-podcast-queue-feedback]').forEach((status) => {
      status.textContent = '';
    });
  }, 3200);
}

function podcastPickerEpisodes() {
  const unique = new Map<string, TeachingEpisode>();
  const { episodes, latestEpisodes, downloads, currentEpisode } = koinoniaPodcastState;
  for (const episode of [...episodes, ...latestEpisodes, ...downloads]) {
    if (episode.episodeKey !== currentEpisode?.episodeKey && !unique.has(episode.episodeKey))
      unique.set(episode.episodeKey, episode);
  }
  return Array.from(unique.values());
}

function updatePodcastPickerButtons() {
  const queued = new Set(koinoniaPodcastState.queue.map(({ episodeKey }) => episodeKey));
  document.querySelectorAll<HTMLButtonElement>('[data-podcast-picker-key]').forEach((button) => {
    const added = queued.has(button.dataset.podcastPickerKey!);
    button.setAttribute('aria-disabled', String(added));
    button.querySelector('b')!.textContent = added ? 'Added' : '+ Add';
  });
}

function bindKoinoniaQueueInteractions() {
  const pane = document.getElementById('podcastAudioPane');
  const track = document.getElementById('podcastUpNextTrack');
  const picker = document.getElementById('koinoniaPodcastEpisodePicker');
  const pickerList = document.getElementById('podcastPickerEpisodes');
  if (!pane || !track || !(picker instanceof HTMLDialogElement) || !pickerList) return;
  const queueSection = document.getElementById('podcastUpNext');
  const trash = document.getElementById('podcastUpNextTrash');
  if (queueSection && trash) {
    bindPodcastUpNextDrag(
      track,
      queueSection,
      trash,
      () => koinoniaPodcastState.expanded,
      (tile, target) => {
        const index = Number(tile.dataset.upNextIndex);
        const episode = koinoniaPodcastState.queue[index];
        if (!episode) return;
        if (target === 'trash') {
          window.removeQueuedKoinoniaPodcast(index);
          announcePodcastQueue(`Removed from Up Next · ${episode.title}`);
          return;
        }
        const restoreFocus = document.activeElement === tile;
        window.moveQueuedKoinoniaPodcast(index, target);
        if (restoreFocus)
          track.querySelector<HTMLElement>(`[data-up-next-index="${target}"]`)?.focus({ preventScroll: true });
        announcePodcastQueue(`Moved to position ${target + 1} in Up Next · ${episode.title}`);
      }
    );
  }
  const pickerStatus = picker.querySelector<HTMLElement>('.podcast-picker-status')!;
  const renderPicker = (loading: boolean) => {
    const episodes = podcastPickerEpisodes();
    pickerStatus.textContent = episodes.length
      ? 'Choose episodes to play after this one.'
      : loading
        ? 'Loading episodes…'
        : 'Find a show to choose episodes for Up Next.';
    if (!episodes.length && !loading) pickerList.replaceChildren();
    if (episodes.length) {
      const focusKey = (document.activeElement as HTMLElement | null)?.dataset.podcastPickerKey;
      pickerList.innerHTML = episodes
        .map(
          (episode) =>
            `<button type="button" data-podcast-picker-key="${teachingEscape(episode.episodeKey)}" aria-label="Add ${teachingEscape(episode.title)} to Up Next">
          ${podcastCover(episode.image)}<span><strong>${teachingEscape(episode.title)}</strong><small>${teachingEscape(episode.show || 'Podcast')}</small></span><b aria-hidden="true">+ Add</b>
        </button>`
        )
        .join('');
      updatePodcastPickerButtons();
      if (focusKey)
        pickerList.querySelector<HTMLElement>(`[data-podcast-picker-key="${CSS.escape(focusKey)}"]`)?.focus();
    }
  };
  track.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('[data-open-podcast-picker]') || picker.open) return;
    renderPicker(true);
    picker.showModal();
    picker.scrollTop = 0;
    void Promise.allSettled([loadKoinoniaPodcastLatest(), loadKoinoniaPodcastDownloads()]).then(() => {
      if (picker.open) renderPicker(false);
    });
  });
  picker.querySelector('.koinonia-drawer-close')?.addEventListener('click', () => picker.close());
  picker.addEventListener('close', () => {
    if (koinoniaPodcastState.expanded && document.activeElement === document.body) {
      const target = track.querySelector<HTMLElement>('[data-open-podcast-picker]') ?? track.lastElementChild;
      if (target instanceof HTMLElement) target.focus();
    }
  });
  document.getElementById('podcastPickerBrowse')?.addEventListener('click', () => {
    picker.close();
    toggleKoinoniaPodcastPlayerExpanded(false);
    setAudioLibraryMode('podcasts');
    setKoinoniaPodcastLibraryView('discover');
    document.getElementById('koinoniaPodcastQuery')?.focus();
  });
  pickerList.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-podcast-picker-key]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    queueKoinoniaPodcast(
      podcastPickerEpisodes().find(({ episodeKey }) => episodeKey === button.dataset.podcastPickerKey)
    );
  });
  const updateArrows = () => updatePodcastUpNextArrows(track);
  track.addEventListener('scroll', updateArrows, { passive: true });
  const resizeObserver = new ResizeObserver(updateArrows);
  resizeObserver.observe(track);
  document.querySelectorAll<HTMLButtonElement>('[data-up-next-scroll]').forEach((button) => {
    button.addEventListener('click', () =>
      track.scrollBy({
        left: Math.round(track.clientWidth * 0.8) * Number(button.dataset.upNextScroll),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    );
  });

  bindPodcastPressAndHold(pane);
}

async function queuePodcastProgressEpisode(index: number) {
  const progress = koinoniaPodcastState.progressItems[index];
  if (!progress) return;
  const account = podcastQueueStorageKey();
  try {
    const episode = await resolveKoinoniaProgressEpisode(progress);
    if (account === podcastQueueStorageKey()) queueKoinoniaPodcast(episode);
  } catch (error) {
    announcePodcastQueue((error as Error).message);
  }
}

function bindPodcastPressAndHold(pane: HTMLElement) {
  let press: { button: HTMLElement; id: number; x: number; y: number; timer: number; fired: boolean } | undefined;
  let suppressClick: HTMLElement | undefined;
  const cancel = () => {
    window.clearTimeout(press?.timer);
    press = undefined;
  };
  pane.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancel();
    suppressClick = undefined;
    const button = (event.target as Element).closest<HTMLElement>('[data-podcast-hold]');
    if (!button) return;
    const timer = window.setTimeout(() => {
      if (!press || !button.isConnected) return;
      press.fired = true;
      suppressClick = button;
      const index = Number(button.dataset.episodeIndex);
      const source = button.dataset.podcastHold;
      if (source === 'progress') void queuePodcastProgressEpisode(index);
      if (source === 'episodes' || source === 'latestEpisodes' || source === 'downloads')
        queueKoinoniaPodcast(koinoniaPodcastState[source][index]);
    }, 500);
    press = { button, id: event.pointerId, x: event.clientX, y: event.clientY, timer, fired: false };
  });
  window.addEventListener(
    'pointermove',
    (event) => {
      if (
        press?.id === event.pointerId &&
        !press.fired &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
      )
        cancel();
    },
    { passive: true }
  );
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, (event) => {
      if (press?.id === event.pointerId) cancel();
    });
  }
  window.addEventListener('blur', cancel);
  pane.addEventListener('contextmenu', (event) => {
    if ((event.target as Element).closest('[data-podcast-hold]') === (press?.button || suppressClick))
      event.preventDefault();
  });
  pane.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      if (event.detail && suppressClick?.contains(target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressClick = undefined;
        return;
      }
      const progress = target.closest<HTMLElement>('[data-podcast-add-progress]');
      if (progress) void queuePodcastProgressEpisode(Number(progress.dataset.podcastAddProgress));
      const download = target.closest<HTMLElement>('[data-podcast-add-download]');
      if (download) queueKoinoniaPodcast(koinoniaPodcastState.downloads[Number(download.dataset.podcastAddDownload)]);
    },
    true
  );
}

function teachingEscape(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function teachingDate(value: string | number | null | undefined) {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

function renderTeachingCategoryFilters() {
  const filters = document.getElementById('teachingCategoryFilters');
  if (!filters) return;
  filters.innerHTML = TEACHING_FILTERS.map(({ value, label }) => {
    const active = teachingState.filter === value;
    return `<button type="button" class="${active ? 'is-active' : ''}" aria-pressed="${active}" onclick="setTeachingCategoryFilter('${value}')"><span>${teachingEscape(label)}</span><strong>${teachingPostsForFilter(value).length}</strong></button>`;
  }).join('');
}

function renderTeaching() {
  const list = document.getElementById('teachingList');
  const summary = document.getElementById('teachingUnreadSummary');
  const unread = Math.max(0, Number(teachingState.unreadCount) || 0);
  summary!.hidden = unread === 0;
  summary!.textContent = `${unread} unread`;
  window.MyAgapayShell?.setTeachingUnreadCount(unread);
  renderTeachingCategoryFilters();
  if (!teachingState.posts.length) {
    list!.innerHTML =
      '<div class="feed-empty"><strong>No recordings yet</strong><p>Your parish’s published audio and reflections will appear here.</p></div>';
    return;
  }
  const visiblePosts = teachingPostsForFilter(teachingState.filter);
  if (!visiblePosts.length) {
    const selected = TEACHING_FILTERS.find(({ value }) => value === teachingState.filter)?.label || 'selected';
    list!.innerHTML = `<div class="feed-empty"><strong>No ${teachingEscape(selected.toLowerCase())} posts</strong><p>Published teaching in this category will appear here.</p></div>`;
    return;
  }
  list!.innerHTML = visiblePosts
    .map(
      (post) => `
    <article class="feed-card teaching-card${post.read ? '' : ' is-unread'}" id="${teachingEscape(post.id)}" data-teaching-id="${teachingEscape(post.id)}">
      <button class="feed-card-summary" type="button" onclick="${post.audioUrl ? 'playParishTeachingAudio' : 'openTeachingPost'}('${teachingEscape(post.id)}')" aria-expanded="false"${post.audioUrl ? ` aria-label="Play ${teachingEscape(post.title)} in the Koinonia player"` : ''}>
        <span class="teaching-card-icon" aria-hidden="true">${post.audioUrl ? koinoniaIcon('play') : koinoniaIcon('audio')}</span>
        <span class="feed-card-copy"><span class="feed-card-flags">${post.pinned ? '<em class="feed-pinned">Pinned</em>' : ''}<em>${teachingEscape(TEACHING_FILTERS.find(({ value }) => value === (post.category || 'homilies'))?.label || 'Homilies')}</em>${post.audioUrl ? `<em>${post.audioSource === 'external' ? 'Linked audio' : 'Audio'}</em>` : '<em>Reflection</em>'}${post.read ? '' : '<em class="feed-new">New</em>'}</span><strong>${teachingEscape(post.title)}</strong><small>${post.audioUrl ? 'Play in Koinonia · ' : ''}${teachingEscape(teachingDate(post.publishedAt))}</small></span>
      </button>
      <div class="feed-card-detail teaching-card-detail" hidden>
        <div class="feed-card-body">${post.bodyHtml || teachingEscape(post.body)}</div>
      </div>
    </article>
  `
    )
    .join('');
}
function toggleKoinoniaPodcastPlayerExpanded(force?: boolean) {
  const player = document.getElementById('koinoniaPodcastPlayer');
  if (!player || player.hidden) return;
  const expanded = typeof force === 'boolean' ? force : !player.classList.contains('is-expanded');
  if (expanded === koinoniaPodcastState.expanded) return;
  player.classList.toggle('is-expanded', expanded);
  document.body.classList.toggle('podcast-player-expanded', expanded);
  const full = document.getElementById('koinoniaPodcastFullPlayer');
  full?.setAttribute('aria-hidden', String(!expanded));
  if (expanded) {
    document
      .querySelectorAll<HTMLElement>('.app > .sidebar, main > :not(#koinoniaPodcastPlayer, dialog)')
      .forEach((surface) => {
        if (surface.inert) return;
        surface.inert = true;
        surface.dataset.podcastBackgroundInert = '';
      });
  } else {
    document.querySelectorAll<HTMLElement>('[data-podcast-background-inert]').forEach((surface) => {
      surface.inert = false;
      delete surface.dataset.podcastBackgroundInert;
    });
  }
  koinoniaPodcastState.expanded = expanded;
  const button = document.getElementById('koinoniaPodcastExpand');
  button?.setAttribute('aria-expanded', String(expanded));
  if (expanded) full?.querySelector<HTMLElement>('header > button')?.focus();
  else {
    koinoniaPodcastState.videoControls?.showAudio();
    toggleKoinoniaPodcastActions(false);
    toggleKoinoniaPodcastDetails(false);
    toggleKoinoniaPodcastQueue(false);
    button?.focus();
  }
}

function podcastPublisherUrl(episode: TeachingEpisode | null) {
  if (!episode?.link) return '';
  try {
    const url = new URL(episode.link, episode.xmlUrl || window.location.href);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function isPodcastEpisode(episode: TeachingEpisode | null) {
  return Boolean(episode && !episode.live && !episode.episodeKey.startsWith('parish-audio:'));
}

function syncPodcastPlayerTitle(title: HTMLElement) {
  const { animations, motion } = koinoniaPodcastState.titleScroll;
  const text = title.firstElementChild as HTMLElement;
  const value = text.textContent || '';
  const distance = title.clientWidth ? Math.ceil(text.getBoundingClientRect().width - title.clientWidth) : 0;
  const scroll = !motion.matches && distance > 1;
  const previous = animations.get(title);
  if (scroll && previous?.distance === distance && previous.value === value) return;
  previous?.animation.cancel();
  animations.delete(title);
  title.classList.toggle('is-scrolling', scroll);
  if (!scroll) return;

  const startPause = 3_000;
  const travel = Math.max(1_200, (distance / 30) * 1_000);
  const duration = startPause + travel + 2_500;
  const end = `translateX(${-distance}px)`;
  const animation = text.animate(
    [
      { transform: 'translateX(0)', offset: 0 },
      { transform: 'translateX(0)', offset: startPause / duration },
      { transform: end, offset: (startPause + travel) / duration },
      { transform: end, offset: 1 },
    ],
    { duration, iterations: Infinity }
  );
  animations.set(title, { animation, distance, value });
}

function setPodcastPlayerTitle(id: string, value: string) {
  const title = document.getElementById(id)!;
  if (title.firstElementChild!.textContent === value) return;
  title.firstElementChild!.textContent = value;
  title.title = value;
  syncPodcastPlayerTitle(title);
}

function bindPodcastPlayerTitles() {
  const titles = document.querySelectorAll<HTMLElement>('#koinoniaPodcastPlayer .player-title');
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const title = target.closest<HTMLElement>('.player-title');
      if (title) syncPodcastPlayerTitle(title);
    }
  });
  for (const title of titles) {
    observer.observe(title);
    observer.observe(title.firstElementChild!);
  }
  koinoniaPodcastState.titleScroll.motion.addEventListener('change', () => titles.forEach(syncPodcastPlayerTitle));
}

function bindKoinoniaAudioLibrary() {
  bindPodcastPlayerTitles();
  koinoniaPodcastState.videoControls = bindPodcastVideoAction(updateKoinoniaPodcastPlayer);
  bindOrthodoxRadio();
}

function renderPodcastEpisodeVideo(episode: TeachingEpisode) {
  const controls = koinoniaPodcastState.videoControls;
  if (!controls) return;
  const isPodcast = isPodcastEpisode(episode);
  controls.setEpisode(isPodcast ? (episode.video ?? null) : null, episode.title);

  // Saved episodes from before video support may still have the older metadata.
  if (isPodcast && episode.video === undefined && episode.xmlUrl) {
    void resolveKoinoniaProgressEpisode({ feedUrl: episode.xmlUrl, episodeKey: episode.episodeKey })
      .then((refreshed) => {
        episode.video = refreshed.video ?? null;
        if (koinoniaPodcastState.currentEpisode === episode) controls.setEpisode(episode.video, episode.title);
      })
      .catch(() => {});
  }
}

function renderKoinoniaNowPlaying(episode: TeachingEpisode) {
  const show = episode.show || 'Orthodox Podcast';
  const artwork = episode.image || '/listen/images/app/icon-192.png';
  const live = Boolean(episode.live);
  const player = document.getElementById('koinoniaPodcastPlayer')!;
  player.classList.toggle('is-live', live);
  document.getElementById('podcastUpNext')!.hidden = !isPodcastEpisode(episode);
  player.querySelectorAll<HTMLElement>('[data-episode-only]').forEach((control) => {
    control.hidden = live;
    if (control instanceof HTMLOptionElement) control.disabled = live;
  });
  document.getElementById('koinoniaNowPlayingHeading')!.textContent = live ? 'Live Radio' : 'Now Playing';
  document.getElementById('koinoniaPodcastShare')?.setAttribute('aria-label', live ? 'Share station' : 'Share episode');
  const stationLink = document.getElementById('koinoniaRadioStationLink') as HTMLAnchorElement;
  document.getElementById('podcastMiniLive')!.hidden = !live;
  stationLink.hidden = !live;
  if (live) stationLink.href = podcastPublisherUrl(episode);
  setPodcastPlayerTitle('koinoniaPodcastPlayerTitle', episode.title);
  setPodcastPlayerTitle('koinoniaPodcastFullTitle', episode.title);
  renderPodcastEpisodeVideo(episode);
  document.getElementById('koinoniaPodcastDetailsTitle')!.textContent = episode.title;
  document.getElementById('koinoniaRadioNowPlaying')!.hidden = true;
  setPodcastPlayerTitle('koinoniaRadioProgramTitle', '');
  for (const id of ['koinoniaPodcastPlayerShow', 'koinoniaPodcastFullShow', 'koinoniaPodcastNotesShow']) {
    document.getElementById(id)!.textContent = show;
  }
  for (const id of ['koinoniaPodcastPlayerImage', 'koinoniaPodcastFullImage', 'koinoniaPodcastBackdropImage']) {
    const image = document.getElementById(id) as HTMLImageElement;
    image.src = artwork;
    image.alt = id === 'koinoniaPodcastBackdropImage' ? '' : `${show} artwork`;
  }

  const description = episode.description?.trim() || 'No episode notes were provided.';
  document.getElementById('koinoniaPodcastPlayerDescription')!.replaceChildren(
    ...description.split(/\n\s*\n/).map((text) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      return paragraph;
    })
  );
  for (const id of ['koinoniaPodcastNotesPublisher', 'koinoniaPodcastOriginalLink']) {
    const link = document.getElementById(id) as HTMLAnchorElement;
    const href = podcastPublisherUrl(episode);
    link.hidden = !href;
    if (href) link.href = href;
    else link.removeAttribute('href');
  }
  document.getElementById('koinoniaPodcastDetailsDrawer')!.scrollTop = 0;
  syncOrthodoxRadioNowPlaying();
  return artwork;
}

function orthodoxRadioStations() {
  return [
    {
      id: 'ancient-faith',
      title: 'Ancient Faith Radio',
      description: 'Sacred music, Orthodox teaching, and live conversations.',
      website: 'https://www.ancientfaith.com/radio/',
      glyph: '<path d="M5 9v6m4-10v14m6-14v14m4-10v6M12 3v18"/>',
      streams: [
        {
          label: 'Music',
          url: 'https://ancientfaith.streamguys1.com/music',
          metadataUrl: 'https://ancientfaith.streamguys1.com/music.xspf',
        },
        {
          label: 'Talk',
          url: 'https://ancientfaith.streamguys1.com/talk',
          metadataUrl: 'https://ancientfaith.streamguys1.com/talk.xspf',
        },
      ],
    },
    {
      id: 'sentinel',
      title: 'Orthodox Sentinel Radio',
      description: 'Traditional chant, sermons, and lives of the saints.',
      website: 'https://www.radio.net/s/orthodoxsentinel',
      glyph: '<path d="M12 3 4 6v5c0 4 3 7 8 10 5-3 8-6 8-10V6zM12 7v8m-3-5h6"/>',
      streams: [
        {
          label: 'Listen live',
          url: 'https://s4.radio.co/s36b8a688f/listen',
          metadataUrl: 'https://public.radio.co/stations/s36b8a688f/status',
        },
      ],
    },
    {
      id: 'athos',
      title: 'Mount Athos Chanting Radio',
      description: 'Byzantine chant and classical music from Monastic Republic.',
      website: 'https://www.monasticrepublic.com/en/monastic-radio',
      glyph: '<path d="m3 19 6-10 3 5 4-8 5 13H3zM9 9l1.6 3M16 6l1.5 4"/>',
      streams: [
        {
          label: 'Listen live',
          url: 'https://stream.radiojar.com/1y3w7fpx892vv',
          metadataUrl: 'https://www.radiojar.com/api/stations/1y3w7fpx892vv/now_playing/',
        },
      ],
    },
  ];
}

async function readOrthodoxRadioProgram(station: string, metadataUrl: string) {
  const response = await fetch(metadataUrl, {
    cache: 'no-cache',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return '';
  if (station === 'ancient-faith') {
    const playlist = new DOMParser().parseFromString(await response.text(), 'application/xml');
    return playlist.querySelector('track title')?.textContent?.trim() || '';
  }
  const data = (await response.json()) as {
    status?: string;
    current_track?: { title?: unknown };
    title?: unknown;
    artist?: unknown;
  };
  if (station === 'sentinel') {
    return data.status === 'online' && typeof data.current_track?.title === 'string' ? data.current_track.title : '';
  }
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const artist = typeof data.artist === 'string' ? data.artist.trim() : '';
  return title && artist && !title.toLowerCase().includes(artist.toLowerCase()) ? `${title} · ${artist}` : title;
}

function syncOrthodoxRadioNowPlaying() {
  const polling = koinoniaPodcastState.radioNowPlaying;
  const cycle = ++polling.cycle;
  window.clearTimeout(polling.timer);
  const panel = document.getElementById('koinoniaRadioNowPlaying');
  const episode = koinoniaPodcastState.currentEpisode;
  if (!panel || !episode?.live || document.hidden) return;
  const [, station, index] = episode.episodeKey.split(':');
  const metadataUrl = orthodoxRadioStations().find(({ id }) => id === station)?.streams[Number(index)]?.metadataUrl;
  if (!metadataUrl) return;
  const refresh = async () => {
    const title = (await readOrthodoxRadioProgram(station, metadataUrl).catch(() => '')).replace(/\s+/g, ' ').trim();
    if (cycle !== polling.cycle) return;
    setPodcastPlayerTitle('koinoniaPodcastPlayerTitle', title || episode.title);
    setPodcastPlayerTitle('koinoniaRadioProgramTitle', title);
    document.getElementById('koinoniaPodcastPlayerShow')!.textContent = title
      ? episode.title
      : episode.show || 'Orthodox Radio';
    panel.hidden = !title;
    polling.timer = window.setTimeout(() => void refresh(), 30_000);
  };
  void refresh();
}

function radioStreamKey(station: string, index: number) {
  return `radio:${station}:${index}`;
}

function bindOrthodoxRadio() {
  const list = document.getElementById('orthodoxRadioStations');
  if (!list) return;
  document.addEventListener('visibilitychange', syncOrthodoxRadioNowPlaying);
  const stations = orthodoxRadioStations();
  list.innerHTML = stations
    .map(
      (station) => `<article class="audio-radio-card" data-station="${station.id}">
    <span class="audio-radio-emblem" aria-hidden="true"><svg class="koinonia-ui-icon" viewBox="0 0 24 24">${station.glyph}</svg></span>
    <span class="audio-radio-live">Live stream</span>
    <h3>${station.title}</h3>
    <p>${station.description}</p>
    <div class="audio-radio-actions">
      ${station.streams
        .map(
          ({ label }, index) =>
            `<button type="button" data-radio-stream="${radioStreamKey(station.id, index)}" aria-label="${station.title} · ${label}" aria-pressed="false">${koinoniaIcon('play')} <span>${label}</span></button>`
        )
        .join('')}
      <a class="audio-radio-website" href="${station.website}" target="_blank" rel="noopener noreferrer">Website <span aria-hidden="true">↗</span></a>
    </div>
  </article>`
    )
    .join('');
  list.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-radio-stream]');
    if (!button) return;
    const key = button.dataset.radioStream!;
    if (koinoniaPodcastState.currentEpisode?.episodeKey === key) {
      toggleKoinoniaPodcastPlayback();
      return;
    }
    const [, stationId, index] = key.split(':');
    const station = stations.find(({ id }) => id === stationId);
    const stream = station?.streams[Number(index)];
    if (!station || !stream) return;
    void playKoinoniaPodcast({
      episodeKey: key,
      audioUrl: stream.url,
      title: station.title,
      show: station.streams.length > 1 ? stream.label : 'Orthodox Radio',
      description: station.description,
      image: '/myagapay/images/orthodox-radio.webp',
      link: station.website,
      trackProgress: false,
      live: true,
    });
  });
}

function updateOrthodoxRadio(audio: HTMLAudioElement) {
  const current = koinoniaPodcastState.currentEpisode;
  if (!current?.live && !document.querySelector('[data-radio-stream][aria-pressed="true"]')) return;
  document.querySelectorAll<HTMLButtonElement>('[data-radio-stream]').forEach((button) => {
    const playing = !audio.paused && !audio.error && current?.episodeKey === button.dataset.radioStream;
    if (button.getAttribute('aria-pressed') === String(playing)) return;
    button.setAttribute('aria-pressed', String(playing));
    button.querySelector('svg')!.outerHTML = koinoniaIcon(playing ? 'pause' : 'play');
  });
}

function setKoinoniaPlaybackNotice(message: string) {
  document.querySelectorAll<HTMLElement>('[data-podcast-playback-notice]').forEach((notice) => {
    if (notice.textContent !== message) notice.textContent = message;
    notice.hidden = !message;
  });
}

function updateKoinoniaSliderProgress(slider: HTMLInputElement, position: number, duration: number) {
  const percent = duration ? Math.max(0, Math.min(100, (position / duration) * 100)) : 0;
  slider.style.setProperty('--podcast-progress', `${percent}%`);
  slider.setAttribute(
    'aria-valuetext',
    duration ? `${podcastTime(position)} of ${podcastTime(duration)}` : 'Duration unavailable'
  );
}

function previewKoinoniaPodcastSeek(slider: HTMLInputElement, media: HTMLMediaElement) {
  if (!Number.isFinite(media.duration)) return;
  slider.dataset.scrubbing = 'true';
  updateKoinoniaSliderProgress(slider, (Number(slider.value) / 1000) * media.duration, media.duration);
  updateKoinoniaPodcastPlayer();
}

function updateKoinoniaPodcastPlayer() {
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  const progress = document.getElementById('koinoniaPodcastProgress') as HTMLInputElement | null;
  const time = document.getElementById('koinoniaPodcastTime');
  const toggle = document.getElementById('koinoniaPodcastPlayToggle');
  const fullToggle = document.getElementById('koinoniaPodcastFullPlayToggle');
  const fullProgress = document.getElementById('koinoniaPodcastFullProgress') as HTMLInputElement | null;
  if (!audio || !progress || !time || !toggle) return;
  const media = koinoniaPodcastState.videoControls?.activeVideo ?? audio;
  const live = Boolean(koinoniaPodcastState.currentEpisode?.live);
  const duration = !live && Number.isFinite(media.duration) ? media.duration : 0;
  updateOrthodoxRadio(audio);
  const preview = (slider: HTMLInputElement | null) =>
    slider?.dataset.scrubbing ? (Number(slider.value) / 1000) * duration : media.currentTime;
  for (const slider of [progress, fullProgress]) {
    if (!slider) continue;
    slider.disabled = duration <= 0;
    if (slider.dataset.scrubbing) continue;
    slider.value = duration ? String(Math.round((media.currentTime / duration) * 1000)) : '0';
    updateKoinoniaSliderProgress(slider, media.currentTime, duration);
  }
  time.textContent = `${podcastTime(preview(progress))} / ${podcastTime(duration)}`;
  toggle.innerHTML = koinoniaIcon(audio.paused ? 'play' : 'pause');
  toggle.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
  if (fullToggle) {
    fullToggle.innerHTML = koinoniaIcon(media.paused ? 'play' : 'pause');
    fullToggle.setAttribute('aria-label', media.paused ? 'Play' : 'Pause');
  }
  const elapsed = document.getElementById('koinoniaPodcastElapsed');
  const remaining = document.getElementById('koinoniaPodcastRemaining');
  const position = preview(fullProgress);
  if (elapsed) elapsed.textContent = podcastTime(position);
  if (remaining) remaining.textContent = `${podcastTime(Math.max(0, duration - position) / media.playbackRate)} left`;
  try {
    if (duration > 0)
      navigator.mediaSession?.setPositionState?.({
        duration,
        position: Math.max(0, Math.min(duration, media.currentTime)),
        playbackRate: media.playbackRate,
      });
  } catch {
    // Playback can continue on browsers with incomplete Media Session support.
  }
}

function setAudioLibraryMode(mode: string = 'parish') {
  const selected = mode === 'podcasts' || mode === 'radio' ? mode : 'parish';
  document.querySelectorAll<HTMLElement>('[data-audio-library-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.audioLibraryPane !== selected;
  });
  document.querySelectorAll<HTMLElement>('[data-audio-library-mode]').forEach((button) => {
    const active = button.dataset.audioLibraryMode === selected;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (selected === 'podcasts') {
    void loadKoinoniaPodcastSubscriptions().then(() => loadKoinoniaPodcastLatest());
    if (!koinoniaPodcastState.hasSearched) void runKoinoniaPodcastSearch('Orthodox');
  }
}

function setKoinoniaPodcastLibraryView(view: string = 'latest') {
  const selected = ['latest', 'subscriptions', 'discover', 'queue', 'downloads'].includes(view) ? view : 'latest';
  const focused = document.activeElement;
  document.querySelectorAll<HTMLElement>('[data-podcast-library-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.podcastLibraryPane !== selected;
  });
  document.querySelectorAll<HTMLButtonElement>('[data-podcast-library-view]').forEach((button) => {
    const active = button.dataset.podcastLibraryView === selected;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
    if (active && focused?.closest('[data-podcast-library-pane][hidden]')) button.focus();
  });
  if (selected === 'latest') void loadKoinoniaPodcastLatest();
  if (selected === 'subscriptions') void loadKoinoniaPodcastSubscriptions().then(renderKoinoniaPodcastSubscriptions);
  if (selected === 'discover' && !koinoniaPodcastState.hasSearched) void runKoinoniaPodcastSearch('Orthodox');
  if (selected === 'downloads') void renderKoinoniaPodcastDownloads();
}

function updateKoinoniaMediaSession(episode: TeachingEpisode, artwork: string) {
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: episode.title,
        artist: 'AGAPAY Audio',
        album: episode.show || 'Koinonia Audio Library',
        artwork: [{ src: new URL(artwork, window.location.href).href, sizes: '192x192' }],
      });
      if (episode.live) navigator.mediaSession.setPositionState?.();
    } catch {
      /* Metadata is optional. */
    }
  }
}

export type TeachingPresentation = {
  updateKoinoniaMediaSession: typeof updateKoinoniaMediaSession;
  setKoinoniaPodcastLibraryView: typeof setKoinoniaPodcastLibraryView;
  setAudioLibraryMode: typeof setAudioLibraryMode;
  announcePodcastQueue: typeof announcePodcastQueue;
  bindKoinoniaQueueInteractions: typeof bindKoinoniaQueueInteractions;
  bindKoinoniaAudioLibrary: typeof bindKoinoniaAudioLibrary;
  isPodcastEpisode: typeof isPodcastEpisode;
  renderKoinoniaNowPlaying: typeof renderKoinoniaNowPlaying;
  toggleKoinoniaPodcastPlayerExpanded: typeof toggleKoinoniaPodcastPlayerExpanded;
  updateKoinoniaPodcastPlayer: typeof updateKoinoniaPodcastPlayer;
  setKoinoniaPlaybackNotice: typeof setKoinoniaPlaybackNotice;
  previewKoinoniaPodcastSeek: typeof previewKoinoniaPodcastSeek;
  encodePodcastDownloadHeader: typeof encodePodcastDownloadHeader;
  decodePodcastDownloadHeader: typeof decodePodcastDownloadHeader;
  downloadedKoinoniaEpisode: typeof downloadedKoinoniaEpisode;
  podcastText: typeof podcastText;
  podcastEpisodeKey: typeof podcastEpisodeKey;
  podcastDurationSeconds: typeof podcastDurationSeconds;
  parseKoinoniaPodcastFeed: typeof parseKoinoniaPodcastFeed;
  podcastTime: typeof podcastTime;
  renderKoinoniaContinueListening: typeof renderKoinoniaContinueListening;
  renderKoinoniaPodcastDownloads: typeof renderKoinoniaPodcastDownloads;
  renderKoinoniaPodcastSubscriptions: typeof renderKoinoniaPodcastSubscriptions;
  renderKoinoniaPodcastLatest: typeof renderKoinoniaPodcastLatest;
  renderKoinoniaPodcastResults: typeof renderKoinoniaPodcastResults;
  searchKoinoniaPodcasts: typeof searchKoinoniaPodcasts;
  renderKoinoniaPodcastShow: typeof renderKoinoniaPodcastShow;
  bindKoinoniaPodcastQueue: typeof bindKoinoniaPodcastQueue;
  saveKoinoniaPodcastQueue: typeof saveKoinoniaPodcastQueue;
  teachingEscape: typeof teachingEscape;
  teachingDate: typeof teachingDate;
  renderTeachingCategoryFilters: typeof renderTeachingCategoryFilters;
  renderTeaching: typeof renderTeaching;
};

function encodePodcastDownloadHeader(value: unknown, maxLength: number = 2000) {
  return encodeURIComponent(String(value || '').slice(0, maxLength));
}

function decodePodcastDownloadHeader(value: unknown) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    return '';
  }
}

function downloadedKoinoniaEpisode(response: Response, request: Request): TeachingDownload {
  const read = (name: string) => decodePodcastDownloadHeader(response.headers.get(name));
  return {
    episodeKey: read('X-AGAPAY-Episode-Key') || new URL(request.url).searchParams.get('episode')!,
    title: read('X-AGAPAY-Episode-Title') || 'Downloaded episode',
    show: read('X-AGAPAY-Show-Title') || 'Orthodox Podcast',
    audioUrl: read('X-AGAPAY-Audio-URL'),
    link: read('X-AGAPAY-Episode-Link'),
    image: read('X-AGAPAY-Episode-Image'),
    xmlUrl: read('X-AGAPAY-Feed-URL'),
    description: read('X-AGAPAY-Description') || 'Downloaded for offline listening.',
    downloadedAt: response.headers.get('X-AGAPAY-Downloaded-At') || '',
  };
}
