import type { TeachingPresentation } from './teaching-presentation.js';
declare const encodePodcastDownloadHeader: TeachingPresentation['encodePodcastDownloadHeader'];
declare const downloadedKoinoniaEpisode: TeachingPresentation['downloadedKoinoniaEpisode'];
declare const podcastEpisodeKey: TeachingPresentation['podcastEpisodeKey'];
declare const parseKoinoniaPodcastFeed: TeachingPresentation['parseKoinoniaPodcastFeed'];
declare const renderKoinoniaContinueListening: TeachingPresentation['renderKoinoniaContinueListening'];
declare const renderKoinoniaPodcastDownloads: TeachingPresentation['renderKoinoniaPodcastDownloads'];
declare const renderKoinoniaPodcastSubscriptions: TeachingPresentation['renderKoinoniaPodcastSubscriptions'];
declare const renderKoinoniaPodcastLatest: TeachingPresentation['renderKoinoniaPodcastLatest'];
declare const renderKoinoniaPodcastResults: TeachingPresentation['renderKoinoniaPodcastResults'];
declare const searchKoinoniaPodcasts: TeachingPresentation['searchKoinoniaPodcasts'];
declare const renderKoinoniaPodcastShow: TeachingPresentation['renderKoinoniaPodcastShow'];
declare const bindKoinoniaPodcastQueue: TeachingPresentation['bindKoinoniaPodcastQueue'];
declare const saveKoinoniaPodcastQueue: TeachingPresentation['saveKoinoniaPodcastQueue'];
declare const renderTeaching: TeachingPresentation['renderTeaching'];
declare const toggleKoinoniaPodcastPlayerExpanded: TeachingPresentation['toggleKoinoniaPodcastPlayerExpanded'];
declare const updateKoinoniaPodcastPlayer: TeachingPresentation['updateKoinoniaPodcastPlayer'];
declare const isPodcastEpisode: TeachingPresentation['isPodcastEpisode'];
declare const renderKoinoniaNowPlaying: TeachingPresentation['renderKoinoniaNowPlaying'];
declare const setKoinoniaPlaybackNotice: TeachingPresentation['setKoinoniaPlaybackNotice'];
declare const previewKoinoniaPodcastSeek: TeachingPresentation['previewKoinoniaPodcastSeek'];
declare const bindKoinoniaQueueInteractions: TeachingPresentation['bindKoinoniaQueueInteractions'];
declare const bindKoinoniaAudioLibrary: TeachingPresentation['bindKoinoniaAudioLibrary'];
declare const setAudioLibraryMode: TeachingPresentation['setAudioLibraryMode'];
declare const setKoinoniaPodcastLibraryView: TeachingPresentation['setKoinoniaPodcastLibraryView'];
declare const updateKoinoniaMediaSession: TeachingPresentation['updateKoinoniaMediaSession'];
declare const announcePodcastQueue: TeachingPresentation['announcePodcastQueue'];
import type {
  TeachingPost,
  TeachingEpisode,
  TeachingDownload,
  TeachingPodcast,
  TeachingProgress,
  TeachingApiPayload,
  TeachingPodcastState,
} from './teaching-contracts.js';
const TEACHING_FILTERS = Object.freeze([
  { value: 'all', label: 'All' },
  { value: 'homilies', label: 'Homilies' },
  { value: 'catechism', label: 'Catechism' },
  { value: 'liturgical', label: 'Liturgical' },
  { value: 'choir', label: 'Choir' },
  { value: 'special_events', label: 'Special Events' },
]);

let teachingState: { posts: TeachingPost[]; unreadCount: number; filter: string } = {
  posts: [],
  unreadCount: 0,
  filter: 'all',
};
const PODCAST_SAVE_INTERVAL_MS = 15000;
const PODCAST_COMPLETE_WINDOW_SECONDS = 5;
const PODCAST_PLAYBACK_RATES = new Set([1, 1.25, 1.5, 1.75, 2]);
const PODCAST_DOWNLOAD_CACHE = 'agapay-podcast-downloads-v1';
const PODCAST_QUEUE_LIMIT = 25;
const KOINONIA_ICONS = Object.freeze({
  play: '<svg class="koinonia-ui-icon is-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg class="koinonia-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>',
  audio:
    '<svg class="koinonia-ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>',
});
function koinoniaIcon(name: keyof typeof KOINONIA_ICONS) {
  return KOINONIA_ICONS[name] || '';
}
// eslint-disable-next-line prefer-const -- Preserve the original writable classic binding.
let koinoniaPodcastState: TeachingPodcastState = {
  results: [],
  show: null,
  episodes: [],
  hasSearched: false,
  requestId: 0,
  progressItems: [],
  progressByKey: new Map(),
  progressLoaded: false,
  progressPromise: null,
  playbackRate: 1,
  currentEpisode: null,
  queue: [],
  queueStorageKey: '',
  saveTimer: null,
  switchingEpisode: false,
  playbackRequest: 0,
  radioNowPlaying: { timer: 0, cycle: 0 },
  titleScroll: { motion: window.matchMedia('(prefers-reduced-motion: reduce)'), animations: new WeakMap() },
  subscriptions: [],
  subscriptionsLoaded: false,
  subscriptionsPromise: null,
  latestEpisodes: [],
  expanded: false,
  sleepTimer: null,
  sleepAtEnd: false,
  downloads: [],
  offlineObjectUrl: '',
};

async function openRequestedKoinoniaPodcastEpisode() {
  const parameters = new URLSearchParams(window.location.search);
  const feedUrl = parameters.get('feed') || '';
  const episodeKey = parameters.get('episode') || '';
  if (!feedUrl || !episodeKey) return false;
  const status = document.getElementById('koinoniaPodcastLatestStatus');
  if (status) status.textContent = 'Opening your selected episode…';
  try {
    const response = await fetch(`/api/listen/rss?url=${encodeURIComponent(feedUrl)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('That podcast feed is unavailable right now.');
    const parsed = parseKoinoniaPodcastFeed(await response.text(), feedUrl);
    const episode = parsed.episodes.find((item) => item.episodeKey === episodeKey);
    if (!episode) throw new Error('That episode is no longer present in the podcast feed.');
    await playKoinoniaPodcast(episode, parameters.get('player') === 'full');
    return true;
  } catch (error) {
    if (status) status.textContent = (error as Error).message || 'Unable to open that episode.';
    return false;
  }
}

async function loadKoinoniaPodcastProgress(force: boolean = false) {
  if (koinoniaPodcastState.progressLoaded && !force) return koinoniaPodcastState.progressItems;
  if (koinoniaPodcastState.progressPromise && !force) return koinoniaPodcastState.progressPromise;
  const request = (async () => {
    const response = await fetch('/api/listen/progress', { headers: teachingHeaders(), cache: 'no-store' });
    if (response.status === 401) return [];
    const data = (await response.json().catch(() => ({}))) as TeachingApiPayload;
    if (!response.ok) throw new Error(data.error || 'Unable to load listening progress.');
    koinoniaPodcastState.progressItems = Array.isArray(data.items) ? data.items : [];
    koinoniaPodcastState.progressByKey = new Map(
      koinoniaPodcastState.progressItems.map((item) => [item.episodeKey, item])
    );
    const rate = Number(data.playbackRate);
    koinoniaPodcastState.playbackRate = PODCAST_PLAYBACK_RATES.has(rate) ? rate : 1;
    koinoniaPodcastState.progressLoaded = true;
    const speed = document.getElementById('koinoniaPodcastSpeed') as HTMLSelectElement | null;
    if (speed) speed.value = String(koinoniaPodcastState.playbackRate);
    const fullSpeed = document.getElementById('koinoniaPodcastFullSpeed') as HTMLSelectElement | null;
    if (fullSpeed) fullSpeed.value = String(koinoniaPodcastState.playbackRate);
    renderKoinoniaContinueListening();
    return koinoniaPodcastState.progressItems;
  })()
    .catch(() => {
      koinoniaPodcastState.progressLoaded = true;
      renderKoinoniaContinueListening();
      return [];
    })
    .finally(() => {
      koinoniaPodcastState.progressPromise = null;
    });
  koinoniaPodcastState.progressPromise = request;
  return request;
}

function podcastOfflineRequest(episode: TeachingEpisode | undefined) {
  const key = podcastEpisodeKey(episode?.episodeKey, episode?.audioUrl);
  return new Request(`${window.location.origin}/myagapay/offline-podcast?episode=${encodeURIComponent(key)}`);
}

async function cachedKoinoniaPodcast(episode: TeachingEpisode | undefined) {
  if (!('caches' in window) || !episode) return null;
  const cache = await caches.open(PODCAST_DOWNLOAD_CACHE);
  return cache.match(podcastOfflineRequest(episode));
}

async function loadKoinoniaPodcastDownloads() {
  if (!('caches' in window)) return [];
  const cache = await caches.open(PODCAST_DOWNLOAD_CACHE);
  const requests = await cache.keys();
  const items = await Promise.all(
    requests.map(async (request) => {
      const response = await cache.match(request);
      return response ? downloadedKoinoniaEpisode(response, request) : null;
    })
  );
  koinoniaPodcastState.downloads = (items.filter(Boolean) as TeachingDownload[]).sort((a, b) =>
    b.downloadedAt.localeCompare(a.downloadedAt)
  );
  return koinoniaPodcastState.downloads;
}

async function playDownloadedKoinoniaPodcast(index: number) {
  const episode = koinoniaPodcastState.downloads[index];
  if (episode) await playKoinoniaPodcast(episode);
}

async function removeDownloadedKoinoniaPodcast(index: number) {
  const episode = koinoniaPodcastState.downloads[index];
  if (!episode || !('caches' in window)) return;
  const cache = await caches.open(PODCAST_DOWNLOAD_CACHE);
  await cache.delete(podcastOfflineRequest(episode));
  await renderKoinoniaPodcastDownloads();
  await updateKoinoniaPodcastDownloadAction();
}

function koinoniaPodcastIsSubscribed(feedUrl: string) {
  return koinoniaPodcastState.subscriptions.some((item) => item.feedUrl === feedUrl);
}

async function loadKoinoniaPodcastSubscriptions(force: boolean = false) {
  if (koinoniaPodcastState.subscriptionsLoaded && !force) return koinoniaPodcastState.subscriptions;
  if (koinoniaPodcastState.subscriptionsPromise && !force) return koinoniaPodcastState.subscriptionsPromise;
  const request = fetch('/api/listen/subscriptions', { headers: teachingHeaders(), cache: 'no-store' })
    .then(async (response) => {
      if (response.status === 401) return { subscriptions: [] };
      const data = (await response.json().catch(() => ({}))) as TeachingApiPayload;
      if (!response.ok) throw new Error(data.error || 'Unable to load podcast subscriptions.');
      return data;
    })
    .then((data) => {
      koinoniaPodcastState.subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : [];
      koinoniaPodcastState.subscriptionsLoaded = true;
      renderKoinoniaPodcastSubscriptions();
      renderKoinoniaPodcastResults();
      renderKoinoniaContinueListening();
      return koinoniaPodcastState.subscriptions;
    })
    .catch(() => {
      koinoniaPodcastState.subscriptionsLoaded = true;
      renderKoinoniaPodcastSubscriptions();
      return [];
    })
    .finally(() => {
      koinoniaPodcastState.subscriptionsPromise = null;
    });
  koinoniaPodcastState.subscriptionsPromise = request;
  return request;
}

async function loadKoinoniaPodcastLatest(force: boolean = false) {
  const status = document.getElementById('koinoniaPodcastLatestStatus');
  await loadKoinoniaPodcastSubscriptions(force);
  if (!koinoniaPodcastState.subscriptions.length) {
    koinoniaPodcastState.latestEpisodes = [];
    renderKoinoniaPodcastLatest();
    return [];
  }
  if (!force && koinoniaPodcastState.latestEpisodes.length) {
    renderKoinoniaPodcastLatest();
    return koinoniaPodcastState.latestEpisodes;
  }
  if (status) status.textContent = 'Checking your subscriptions for new episodes…';
  const results = await Promise.allSettled(
    koinoniaPodcastState.subscriptions.slice(0, 30).map(async (subscription) => {
      const response = await fetch(`/api/listen/rss?url=${encodeURIComponent(subscription.feedUrl)}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Feed unavailable');
      const parsed = parseKoinoniaPodcastFeed(await response.text(), subscription.feedUrl);
      return parsed.episodes
        .slice(0, 8)
        .map((episode) => ({ ...episode, image: episode.image || subscription.artwork }));
    })
  );
  koinoniaPodcastState.latestEpisodes = results
    .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0))
    .slice(0, 60);
  renderKoinoniaPodcastLatest();
  return koinoniaPodcastState.latestEpisodes;
}

function playKoinoniaPodcastLatestEpisode(index: number) {
  return playKoinoniaPodcast(koinoniaPodcastState.latestEpisodes[index]);
}
function queueKoinoniaPodcastLatestEpisode(index: number) {
  return queueKoinoniaPodcast(koinoniaPodcastState.latestEpisodes[index]);
}

async function subscribeKoinoniaPodcast() {
  const show = koinoniaPodcastState.show;
  if (!show?.url) return;
  const response = await fetch('/api/listen/subscriptions', {
    method: 'POST',
    headers: teachingHeaders(),
    body: JSON.stringify({
      feedUrl: show.url,
      title: show.title,
      artwork: show.image || show.artwork,
      website: show.link,
      author: show.author,
    }),
  });
  const data = (await response.json().catch(() => ({}))) as TeachingApiPayload;
  if (!response.ok) {
    alert(data.error || 'Unable to subscribe to this podcast.');
    return;
  }
  koinoniaPodcastState.subscriptions = [
    data.subscription!,
    ...koinoniaPodcastState.subscriptions.filter((item) => item.feedUrl !== data.subscription!.feedUrl),
  ];
  koinoniaPodcastState.latestEpisodes = [];
  renderKoinoniaPodcastSubscriptions();
  renderKoinoniaPodcastShow();
  void loadKoinoniaPodcastLatest(true);
}

async function unsubscribeKoinoniaPodcast(feedUrl: string = '') {
  if (!feedUrl) return;
  const response = await fetch(`/api/listen/subscriptions?url=${encodeURIComponent(feedUrl)}`, {
    method: 'DELETE',
    headers: teachingHeaders(),
  });
  if (!response.ok) return;
  koinoniaPodcastState.subscriptions = koinoniaPodcastState.subscriptions.filter((item) => item.feedUrl !== feedUrl);
  koinoniaPodcastState.latestEpisodes = [];
  renderKoinoniaPodcastSubscriptions();
  renderKoinoniaPodcastShow();
  void loadKoinoniaPodcastLatest(true);
}

function unsubscribeKoinoniaPodcastByIndex(index: number) {
  const podcast = koinoniaPodcastState.subscriptions[index];
  if (podcast) void unsubscribeKoinoniaPodcast(podcast.feedUrl);
}

async function runKoinoniaPodcastSearch(query: string, button: HTMLButtonElement | null = null) {
  const status = document.getElementById('koinoniaPodcastStatus');
  const target = document.getElementById('koinoniaPodcastResults');
  if (!query || !status || !target) return;
  const requestId = ++koinoniaPodcastState.requestId;
  koinoniaPodcastState.hasSearched = true;
  if (button) {
    setKoinoniaPodcastLibraryView('discover');
    button.disabled = true;
  }
  const show = document.getElementById('koinoniaPodcastShow');
  if (show) show.hidden = true;
  status.dataset.tone = 'loading';
  status.textContent = 'Searching the podcast directory…';
  target.setAttribute('aria-busy', 'true');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`/api/listen/search?q=${encodeURIComponent(query)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as TeachingApiPayload;
    if (!response.ok || data.error) throw new Error(data.error || 'Podcast search is temporarily unavailable.');
    if (requestId !== koinoniaPodcastState.requestId) return;
    koinoniaPodcastState.results = data.feeds || [];
    status.dataset.tone = koinoniaPodcastState.results.length ? 'success' : 'empty';
    status.textContent = koinoniaPodcastState.results.length
      ? `${koinoniaPodcastState.results.length} podcasts found`
      : 'No podcasts matched that search.';
    renderKoinoniaPodcastResults();
  } catch (error) {
    if (requestId !== koinoniaPodcastState.requestId) return;
    koinoniaPodcastState.results = [];
    renderKoinoniaPodcastResults();
    status.dataset.tone = 'error';
    status.textContent =
      (error as Error).name === 'AbortError'
        ? 'Podcast search took too long. Please try again.'
        : (error as Error).message || 'Podcast search is temporarily unavailable.';
  } finally {
    window.clearTimeout(timeout);
    if (requestId === koinoniaPodcastState.requestId) target.setAttribute('aria-busy', 'false');
    if (button) button.disabled = false;
  }
}

async function importKoinoniaPodcastFeed(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const input = document.getElementById('koinoniaPodcastRssUrl') as HTMLInputElement | null;
  const status = document.getElementById('koinoniaPodcastRssStatus');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const feedUrl = input?.value.trim() || '';
  if (!feedUrl || !status || !button) return;
  button.disabled = true;
  status.dataset.tone = 'loading';
  status.textContent = 'Reading podcast feed…';
  try {
    const response = await fetch(`/api/listen/rss?url=${encodeURIComponent(feedUrl)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('That RSS feed could not be reached.');
    const parsed = parseKoinoniaPodcastFeed(await response.text(), feedUrl);
    if (!parsed.episodes.length) throw new Error('That feed does not contain playable podcast episodes.');
    const subscriptionResponse = await fetch('/api/listen/subscriptions', {
      method: 'POST',
      headers: teachingHeaders(),
      body: JSON.stringify({ feedUrl, title: parsed.title, artwork: parsed.image }),
    });
    const data = (await subscriptionResponse.json().catch(() => ({}))) as TeachingApiPayload;
    if (!subscriptionResponse.ok) throw new Error(data.error || 'Unable to add this podcast.');
    koinoniaPodcastState.subscriptions = [
      data.subscription!,
      ...koinoniaPodcastState.subscriptions.filter((item) => item.feedUrl !== data.subscription!.feedUrl),
    ];
    koinoniaPodcastState.subscriptionsLoaded = true;
    koinoniaPodcastState.latestEpisodes = [];
    koinoniaPodcastState.show = { ...parsed, url: feedUrl };
    koinoniaPodcastState.episodes = parsed.episodes;
    renderKoinoniaPodcastSubscriptions();
    renderKoinoniaPodcastShow();
    status.dataset.tone = 'success';
    status.textContent = `${parsed.title} was added to your library.`;
    input!.value = '';
    void loadKoinoniaPodcastLatest(true);
  } catch (error) {
    status.dataset.tone = 'error';
    status.textContent = (error as Error).message || 'Unable to import that RSS feed.';
  } finally {
    button.disabled = false;
  }
}

function unsubscribeKoinoniaPodcastByFeed() {
  if (koinoniaPodcastState.show?.url) void unsubscribeKoinoniaPodcast(koinoniaPodcastState.show.url);
}

async function loadKoinoniaPodcastShow(podcast: TeachingPodcast) {
  const status = document.getElementById('koinoniaPodcastStatus');
  if (!podcast?.url) return;
  status!.textContent = `Loading ${podcast.title || 'podcast'}…`;
  try {
    const response = await fetch(`/api/listen/rss?url=${encodeURIComponent(podcast.url)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('This podcast feed is temporarily unavailable.');
    const parsed = parseKoinoniaPodcastFeed(await response.text(), podcast.url);
    koinoniaPodcastState.show = { ...podcast, ...parsed, url: podcast.url };
    koinoniaPodcastState.episodes = parsed.episodes;
    renderKoinoniaPodcastShow();
    status!.textContent = '';
    document.getElementById('koinoniaPodcastShow')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    status!.textContent = (error as Error).message || 'This podcast feed is temporarily unavailable.';
  }
}

async function openKoinoniaPodcast(index: number) {
  return loadKoinoniaPodcastShow(koinoniaPodcastState.results[index]);
}

async function openKoinoniaSubscribedPodcast(index: number) {
  const podcast = koinoniaPodcastState.subscriptions[index];
  if (!podcast) return;
  setKoinoniaPodcastLibraryView('discover');
  return loadKoinoniaPodcastShow({ ...podcast, url: podcast.feedUrl, link: podcast.website });
}

function waitForPodcastMetadata(audio: HTMLAudioElement) {
  if (audio.readyState >= 1) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timeout);
      audio.removeEventListener('loadedmetadata', finish);
      audio.removeEventListener('error', finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, 10000);
    audio.addEventListener('loadedmetadata', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
  });
}

async function playKoinoniaPodcast(episode: TeachingEpisode | undefined, expandPlayer = false) {
  const player = document.getElementById('koinoniaPodcastPlayer');
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  if (!episode || !player || !audio) return;
  const request = ++koinoniaPodcastState.playbackRequest;
  if (!episode.live) await loadKoinoniaPodcastProgress();
  if (request !== koinoniaPodcastState.playbackRequest) return;
  if (koinoniaPodcastState.currentEpisode && koinoniaPodcastState.currentEpisode.episodeKey !== episode.episodeKey)
    void saveKoinoniaPodcastProgress();
  koinoniaPodcastState.switchingEpisode = true;
  audio.pause();
  koinoniaPodcastState.currentEpisode = episode;
  const artwork = renderKoinoniaNowPlaying(episode);
  player.hidden = false;
  setKoinoniaPlaybackNotice(episode.live ? 'Connecting to the station…' : 'Loading episode…');
  if (expandPlayer) toggleKoinoniaPodcastPlayerExpanded(true);
  if (koinoniaPodcastState.offlineObjectUrl) {
    URL.revokeObjectURL(koinoniaPodcastState.offlineObjectUrl);
    koinoniaPodcastState.offlineObjectUrl = '';
  }
  if (episode.live) {
    if (koinoniaPodcastState.sleepAtEnd) setKoinoniaPodcastSleepTimer('0');
    audio.src = episode.audioUrl;
    audio.playbackRate = 1;
    koinoniaPodcastState.switchingEpisode = false;
    toggleKoinoniaPodcastPlayback(true);
    updateKoinoniaMediaSession(episode, artwork);
    updateKoinoniaPodcastPlayer();
    return;
  }
  const offlineResponse = await cachedKoinoniaPodcast(episode).catch(() => null);
  const offlineBlob = await offlineResponse?.blob().catch(() => null);
  if (request !== koinoniaPodcastState.playbackRequest) return;
  if (offlineBlob) {
    koinoniaPodcastState.offlineObjectUrl = URL.createObjectURL(offlineBlob);
    audio.src = koinoniaPodcastState.offlineObjectUrl;
  } else {
    audio.src = episode.audioUrl;
  }
  audio.playbackRate = koinoniaPodcastState.playbackRate;
  audio.load();
  await waitForPodcastMetadata(audio);
  if (request !== koinoniaPodcastState.playbackRequest) return;
  audio.playbackRate = koinoniaPodcastState.playbackRate;
  const saved = koinoniaPodcastState.progressByKey.get(episode.episodeKey);
  const duration = Number.isFinite(audio.duration)
    ? audio.duration
    : Number(saved?.durationSeconds || episode.durationSeconds || 0);
  const savedPosition = Number(saved?.positionSeconds) || 0;
  if (savedPosition > 0 && (!duration || savedPosition < duration - PODCAST_COMPLETE_WINDOW_SECONDS))
    audio.currentTime = savedPosition;
  koinoniaPodcastState.switchingEpisode = false;
  toggleKoinoniaPodcastPlayback(true);
  updateKoinoniaMediaSession(episode, artwork);
  await updateKoinoniaPodcastDownloadAction();
  updateKoinoniaPodcastPlayer();
}

async function playKoinoniaPodcastEpisode(index: number) {
  return playKoinoniaPodcast(koinoniaPodcastState.episodes[index]);
}

function queueKoinoniaPodcast(episode: TeachingEpisode | undefined) {
  if (!episode || episode.live) return;
  if (koinoniaPodcastState.queue.some((item) => item.episodeKey === episode.episodeKey)) {
    announcePodcastQueue(`${episode.title} is already in Up Next.`);
    return;
  }
  if (koinoniaPodcastState.queue.length >= PODCAST_QUEUE_LIMIT) {
    announcePodcastQueue(`Up Next holds ${PODCAST_QUEUE_LIMIT} episodes. Remove one to add another.`);
    return;
  }
  koinoniaPodcastState.queue.push(episode);
  if (saveKoinoniaPodcastQueue()) announcePodcastQueue(`Added to Up Next · ${episode.title}`);
}

function queueKoinoniaPodcastEpisode(index: number) {
  return queueKoinoniaPodcast(koinoniaPodcastState.episodes[index]);
}
function removeQueuedKoinoniaPodcast(index: number) {
  koinoniaPodcastState.queue.splice(index, 1);
  saveKoinoniaPodcastQueue();
}
function moveQueuedKoinoniaPodcast(index: number, destination: number) {
  const queue = koinoniaPodcastState.queue;
  const episode = queue[index];
  if (!episode || !Number.isInteger(destination) || destination < 0 || destination >= queue.length) return;
  const list = document.activeElement?.closest('[data-podcast-queue-items]');
  queue.splice(index, 1);
  queue.splice(destination, 0, episode);
  if (!saveKoinoniaPodcastQueue()) return;
  list?.querySelector<HTMLElement>(`[data-queued-episode="${destination}"]`)?.focus();
}
function clearKoinoniaPodcastQueue() {
  koinoniaPodcastState.queue = [];
  saveKoinoniaPodcastQueue();
}
function playQueuedKoinoniaPodcast(index: number) {
  const episode = koinoniaPodcastState.queue.splice(index, 1)[0];
  if (saveKoinoniaPodcastQueue() && episode) {
    toggleKoinoniaPodcastQueue(false);
    void playKoinoniaPodcast(episode);
  }
}

function toggleKoinoniaPodcastActions(force?: boolean) {
  const menu = document.getElementById('koinoniaPodcastActionsMenu');
  const toggle = document.getElementById('koinoniaPodcastActionsToggle');
  if (!menu || !toggle) return;
  const open = typeof force === 'boolean' ? force : menu.hidden;
  menu.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) {
    toggleKoinoniaPodcastDetails(false);
    toggleKoinoniaPodcastQueue(false);
    void updateKoinoniaPodcastDownloadAction();
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }
}

function openKoinoniaPodcastDetailsFromMenu() {
  toggleKoinoniaPodcastActions(false);
  toggleKoinoniaPodcastDetails(true);
}

function restartKoinoniaPodcast() {
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  if (!audio?.src || koinoniaPodcastState.currentEpisode?.live) return;
  audio.currentTime = 0;
  void audio.play();
  toggleKoinoniaPodcastActions(false);
}

async function copyKoinoniaPodcastLink() {
  const episode = koinoniaPodcastState.currentEpisode;
  const status = document.getElementById('koinoniaPodcastActionStatus');
  const link = episode?.link || episode?.audioUrl;
  if (!link) return;
  const copied = await navigator.clipboard
    ?.writeText(link)
    .then(() => true)
    .catch(() => false);
  if (status) status.textContent = copied ? 'Link copied to clipboard' : 'Your browser could not copy the link';
}

async function shareKoinoniaPodcastFromMenu() {
  await shareKoinoniaPodcastEpisode();
  toggleKoinoniaPodcastActions(false);
}

async function updateKoinoniaPodcastDownloadAction() {
  const button = document.getElementById('koinoniaPodcastDownloadAction') as HTMLButtonElement | null;
  const episode = koinoniaPodcastState.currentEpisode;
  if (!button || !episode || episode.live) return;
  const downloaded = Boolean(await cachedKoinoniaPodcast(episode).catch(() => null));
  if (koinoniaPodcastState.currentEpisode !== episode) return;
  button.dataset.downloaded = String(downloaded);
  const copy = button.querySelector('b');
  if (copy)
    copy.innerHTML = downloaded
      ? 'Remove download<small>Free storage on this device</small>'
      : 'Download episode<small>Play it offline on this device</small>';
}

async function toggleKoinoniaPodcastDownload() {
  const episode = koinoniaPodcastState.currentEpisode;
  const button = document.getElementById('koinoniaPodcastDownloadAction') as HTMLButtonElement | null;
  const status = document.getElementById('koinoniaPodcastActionStatus');
  if (!episode || episode.live || !button || !('caches' in window)) {
    if (status) status.textContent = 'Offline downloads are unavailable in this browser';
    return;
  }
  button.disabled = true;
  const cache = await caches.open(PODCAST_DOWNLOAD_CACHE);
  const request = podcastOfflineRequest(episode);
  try {
    if (await cache.match(request)) {
      await cache.delete(request);
      if (status) status.textContent = 'Download removed from this device';
    } else {
      if (!navigator.onLine) throw new Error('Connect to the internet before downloading an episode.');
      if (status) status.textContent = 'Downloading… keep My AGAPAY open';
      const response = await fetch(`/api/listen/audio?url=${encodeURIComponent(episode.audioUrl)}`, {
        headers: teachingHeaders(),
        cache: 'no-store',
      });
      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => ({}))) as TeachingApiPayload;
        throw new Error(payload.error || 'Unable to download this episode.');
      }
      const headers = new Headers(response.headers);
      headers.set('X-AGAPAY-Episode-Key', encodePodcastDownloadHeader(episode.episodeKey));
      headers.set('X-AGAPAY-Episode-Title', encodePodcastDownloadHeader(episode.title, 500));
      headers.set('X-AGAPAY-Show-Title', encodePodcastDownloadHeader(episode.show, 300));
      headers.set('X-AGAPAY-Audio-URL', encodePodcastDownloadHeader(episode.audioUrl));
      headers.set('X-AGAPAY-Episode-Link', encodePodcastDownloadHeader(episode.link));
      headers.set('X-AGAPAY-Episode-Image', encodePodcastDownloadHeader(episode.image));
      headers.set('X-AGAPAY-Feed-URL', encodePodcastDownloadHeader(episode.xmlUrl));
      headers.set('X-AGAPAY-Description', encodePodcastDownloadHeader(episode.description, 1800));
      headers.set('X-AGAPAY-Downloaded-At', new Date().toISOString());
      await cache.put(request, new Response(response.body, { status: 200, headers }));
      if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false);
      if (status) status.textContent = 'Downloaded — ready to play offline';
    }
    await renderKoinoniaPodcastDownloads();
    await updateKoinoniaPodcastDownloadAction();
  } catch (error) {
    if (status) status.textContent = (error as Error).message || 'Unable to save this episode for offline listening.';
  } finally {
    button.disabled = false;
  }
}

function toggleKoinoniaPodcastDetails(force?: boolean) {
  const drawer = document.getElementById('koinoniaPodcastDetailsDrawer');
  if (!(drawer instanceof HTMLDialogElement)) return;
  const open = force ?? !drawer.open;
  if (open && !drawer.open) {
    toggleKoinoniaPodcastQueue(false);
    toggleKoinoniaPodcastActions(false);
    document.getElementById('koinoniaPodcastNotesToggle')?.focus();
    drawer.showModal();
    drawer.scrollTop = 0;
  } else if (!open && drawer.open) drawer.close();
}

function toggleKoinoniaPodcastQueue(force?: boolean) {
  const drawer = document.getElementById('koinoniaPodcastQueueDrawer');
  if (!(drawer instanceof HTMLDialogElement)) return;
  const open = force ?? !drawer.open;
  if (open && !drawer.open) {
    toggleKoinoniaPodcastDetails(false);
    toggleKoinoniaPodcastActions(false);
    drawer.showModal();
  } else if (!open && drawer.open) drawer.close();
}

function setKoinoniaPodcastSleepTimer(value: unknown) {
  window.clearTimeout(koinoniaPodcastState.sleepTimer as number);
  koinoniaPodcastState.sleepTimer = null;
  koinoniaPodcastState.sleepAtEnd = value === 'end';
  const select = document.getElementById('koinoniaPodcastSleepTimer') as HTMLSelectElement | null;
  if (select) select.value = String(value);
  const minutes = Number(value);
  if (Number.isFinite(minutes) && minutes > 0) {
    koinoniaPodcastState.sleepTimer = window.setTimeout(
      () => {
        const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
        (koinoniaPodcastState.videoControls?.activeVideo ?? audio)?.pause();
        koinoniaPodcastState.sleepTimer = null;
        if (select) select.value = '0';
      },
      minutes * 60 * 1000
    );
  }
}

async function shareKoinoniaPodcastEpisode() {
  const episode = koinoniaPodcastState.currentEpisode;
  if (!episode) return;
  const button = document.getElementById('koinoniaPodcastShare');
  const data = {
    title: episode.title,
    text: `${episode.title} — ${episode.show || 'Orthodox Podcast'}`,
    url: episode.link || episode.audioUrl,
  };
  if (navigator.share) {
    await navigator.share(data).catch(() => {});
    return;
  }
  const copied = await navigator.clipboard
    ?.writeText(data.url)
    .then(() => true)
    .catch(() => false);
  if (copied && button) {
    button.textContent = 'Link copied';
    window.setTimeout(() => {
      button.textContent = 'Share';
    }, 1600);
  }
}

async function resolveKoinoniaProgressEpisode(saved: Pick<TeachingProgress, 'feedUrl' | 'episodeKey'>) {
  if (!saved.feedUrl) throw new Error('This episode has no podcast feed.');
  const response = await fetch(`/api/listen/rss?url=${encodeURIComponent(saved.feedUrl)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('This podcast feed is temporarily unavailable.');
  const parsed = parseKoinoniaPodcastFeed(await response.text(), saved.feedUrl);
  const episode = parsed.episodes.find((item) => item.episodeKey === saved.episodeKey);
  if (!episode) throw new Error('That episode is no longer available in its podcast feed.');
  return episode;
}

async function resumeKoinoniaPodcastProgress(index: number) {
  const saved = koinoniaPodcastState.progressItems[index];
  const status = document.getElementById('koinoniaPodcastStatus');
  if (!saved) return;
  if (status) status.textContent = `Loading ${saved.episodeTitle || 'episode'}…`;
  try {
    const episode = await resolveKoinoniaProgressEpisode(saved);
    if (status) status.textContent = '';
    await playKoinoniaPodcast(episode);
  } catch (error) {
    if (status) status.textContent = (error as Error).message || 'Unable to resume this episode.';
  }
}

function podcastProgressPayload(completed: boolean = false) {
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  const episode = koinoniaPodcastState.currentEpisode;
  if (!audio || !episode || episode.live || episode.trackProgress === false) return null;
  const duration = Number.isFinite(audio.duration) ? audio.duration : Number(episode.durationSeconds || 0);
  return {
    episodeKey: episode.episodeKey,
    feedUrl: episode.xmlUrl,
    showTitle: episode.show || 'Orthodox Podcast',
    episodeTitle: episode.title || 'Untitled episode',
    positionSeconds: completed ? Math.max(audio.currentTime, duration || 0) : audio.currentTime,
    durationSeconds: duration || null,
    playbackRate: koinoniaPodcastState.playbackRate,
    completed,
  };
}

async function saveKoinoniaPodcastProgress({
  completed = false,
  keepalive = false,
}: { completed?: boolean; keepalive?: boolean } = {}) {
  const payload = podcastProgressPayload(completed);
  if (!payload || (!completed && payload.positionSeconds < 1)) return;
  const request = fetch('/api/listen/progress', {
    method: 'POST',
    headers: teachingHeaders(),
    body: JSON.stringify(payload),
    keepalive,
  })
    .then(async (response) => {
      if (!response.ok) return;
      if (completed) {
        koinoniaPodcastState.progressByKey.delete(payload.episodeKey);
        koinoniaPodcastState.progressItems = koinoniaPodcastState.progressItems.filter(
          (item) => item.episodeKey !== payload.episodeKey
        );
      } else {
        const item: TeachingProgress & { playbackRate?: number; completed?: boolean } = {
          ...payload,
          updatedAt: new Date().toISOString(),
        };
        delete item.playbackRate;
        delete item.completed;
        koinoniaPodcastState.progressByKey.set(payload.episodeKey, item);
        koinoniaPodcastState.progressItems = [
          item,
          ...koinoniaPodcastState.progressItems.filter((entry) => entry.episodeKey !== payload.episodeKey),
        ];
      }
      renderKoinoniaContinueListening();
    })
    .catch(() => {});
  if (keepalive) {
    void request;
    return;
  }
  await request;
}

async function saveKoinoniaPodcastPlaybackRate() {
  await fetch('/api/listen/progress', {
    method: 'POST',
    headers: teachingHeaders(),
    body: JSON.stringify({ playbackRate: koinoniaPodcastState.playbackRate, preferenceOnly: true }),
  }).catch(() => {});
}

function startKoinoniaPodcastSaveTimer() {
  window.clearInterval(koinoniaPodcastState.saveTimer as number);
  koinoniaPodcastState.saveTimer = window.setInterval(() => {
    void saveKoinoniaPodcastProgress();
  }, PODCAST_SAVE_INTERVAL_MS);
}

function stopKoinoniaPodcastSaveTimer() {
  window.clearInterval(koinoniaPodcastState.saveTimer as number);
  koinoniaPodcastState.saveTimer = null;
}

function toggleKoinoniaPodcastPlayback(forcePlay = false) {
  const video = koinoniaPodcastState.videoControls?.activeVideo;
  if (video) {
    if (!forcePlay) {
      if (video.paused) void video.play().catch(() => {});
      else video.pause();
    }
    return;
  }
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  if (!audio?.src) return;
  if (!forcePlay) koinoniaPodcastState.videoControls?.showAudio();
  if (!forcePlay && !audio.paused) return audio.pause();
  const episode = koinoniaPodcastState.currentEpisode;
  if (!forcePlay && (audio.error || episode?.live)) {
    void playKoinoniaPodcast(episode || undefined);
    return;
  }
  const request = koinoniaPodcastState.playbackRequest;
  void audio.play().catch((error: DOMException) => {
    if (request !== koinoniaPodcastState.playbackRequest || error.name === 'AbortError') return;
    setKoinoniaPlaybackNotice(error.name === 'NotAllowedError' ? '' : playbackErrorMessage());
  });
}

function skipKoinoniaPodcast(seconds: number) {
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  const media = koinoniaPodcastState.videoControls?.activeVideo ?? audio;
  if (!media?.src || koinoniaPodcastState.currentEpisode?.live) return;
  const duration = Number.isFinite(media.duration) ? media.duration : Number.MAX_SAFE_INTEGER;
  media.currentTime = Math.max(0, Math.min(duration, media.currentTime + Number(seconds || 0)));
}

function playbackErrorMessage() {
  return koinoniaPodcastState.currentEpisode?.live
    ? 'The station couldn’t connect. Try again or open the station website.'
    : 'Playback failed. Tap Play to retry.';
}

function bindKoinoniaPodcastPlayer() {
  const audio = document.getElementById('koinoniaPodcastAudio') as HTMLAudioElement | null;
  const progress = document.getElementById('koinoniaPodcastProgress') as HTMLInputElement | null;
  const speed = document.getElementById('koinoniaPodcastSpeed') as HTMLSelectElement | null;
  const fullProgress = document.getElementById('koinoniaPodcastFullProgress') as HTMLInputElement | null;
  const fullSpeed = document.getElementById('koinoniaPodcastFullSpeed') as HTMLSelectElement | null;
  if (!audio || !progress || !speed) return;
  const activeMedia = () => koinoniaPodcastState.videoControls?.activeVideo ?? audio;
  audio.addEventListener('playing', () => setKoinoniaPlaybackNotice(''));
  audio.addEventListener('waiting', () => {
    if (!audio.paused) setKoinoniaPlaybackNotice('Buffering…');
  });
  audio.addEventListener('error', () => {
    setKoinoniaPlaybackNotice(playbackErrorMessage());
    updateKoinoniaPodcastPlayer();
  });
  audio.addEventListener('play', () => {
    if (!koinoniaPodcastState.currentEpisode?.live) startKoinoniaPodcastSaveTimer();
    updateKoinoniaPodcastPlayer();
  });
  audio.addEventListener('pause', () => {
    if (!audio.error && !koinoniaPodcastState.switchingEpisode) setKoinoniaPlaybackNotice('');
    stopKoinoniaPodcastSaveTimer();
    updateKoinoniaPodcastPlayer();
    if (!koinoniaPodcastState.switchingEpisode && !audio.ended) void saveKoinoniaPodcastProgress();
  });
  audio.addEventListener('timeupdate', updateKoinoniaPodcastPlayer);
  audio.addEventListener('ratechange', updateKoinoniaPodcastPlayer);
  audio.addEventListener('loadedmetadata', updateKoinoniaPodcastPlayer);
  audio.addEventListener('seeked', () => {
    updateKoinoniaPodcastPlayer();
    void saveKoinoniaPodcastProgress();
  });
  audio.addEventListener('ended', async () => {
    if (koinoniaPodcastState.currentEpisode?.live) {
      updateKoinoniaPodcastPlayer();
      setKoinoniaPlaybackNotice('The live stream ended. Tap Play to reconnect.');
      return;
    }
    const request = koinoniaPodcastState.playbackRequest;
    stopKoinoniaPodcastSaveTimer();
    await saveKoinoniaPodcastProgress({ completed: true });
    if (request !== koinoniaPodcastState.playbackRequest) return;
    if (koinoniaPodcastState.sleepAtEnd) {
      koinoniaPodcastState.sleepAtEnd = false;
      const sleep = document.getElementById('koinoniaPodcastSleepTimer') as HTMLSelectElement | null;
      if (sleep) sleep.value = '0';
      return;
    }
    if (!isPodcastEpisode(koinoniaPodcastState.currentEpisode)) return;
    const next = koinoniaPodcastState.queue.shift();
    if (next && saveKoinoniaPodcastQueue()) await playKoinoniaPodcast(next);
  });
  for (const slider of [progress, fullProgress]) {
    slider?.addEventListener('input', () => previewKoinoniaPodcastSeek(slider, activeMedia()));
    slider?.addEventListener('change', () => {
      delete slider.dataset.scrubbing;
      const media = activeMedia();
      if (Number.isFinite(media.duration)) media.currentTime = (Number(slider.value) / 1000) * media.duration;
    });
    slider?.addEventListener('pointercancel', () => {
      delete slider.dataset.scrubbing;
      updateKoinoniaPodcastPlayer();
    });
  }
  const changePlaybackRate = (event: Event) => {
    const rate = Number((event.currentTarget as HTMLSelectElement).value);
    if (!PODCAST_PLAYBACK_RATES.has(rate)) return;
    koinoniaPodcastState.playbackRate = rate;
    audio.playbackRate = rate;
    const video = koinoniaPodcastState.videoControls?.activeVideo;
    if (video) video.playbackRate = rate;
    speed.value = String(rate);
    if (fullSpeed) fullSpeed.value = String(rate);
    void saveKoinoniaPodcastPlaybackRate();
    void saveKoinoniaPodcastProgress();
  };
  speed.addEventListener('change', changePlaybackRate);
  fullSpeed?.addEventListener('change', changePlaybackRate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void saveKoinoniaPodcastProgress({ keepalive: true });
  });
  window.addEventListener('pagehide', () => {
    void saveKoinoniaPodcastProgress({ keepalive: true });
  });
  window.addEventListener('beforeunload', () => {
    void saveKoinoniaPodcastProgress({ keepalive: true });
  });
  document.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('.koinonia-player-actions')) toggleKoinoniaPodcastActions(false);
  });
  document
    .getElementById('koinoniaPodcastOriginalLink')
    ?.addEventListener('click', () => toggleKoinoniaPodcastActions(false));
  document.addEventListener('keydown', (event) => {
    if (
      event.key !== 'Escape' ||
      !koinoniaPodcastState.expanded ||
      document.querySelector('.donor-teaching-page dialog[open]')
    )
      return;
    const actions = document.getElementById('koinoniaPodcastActionsMenu');
    if (actions && !actions.hidden) toggleKoinoniaPodcastActions(false);
    else toggleKoinoniaPodcastPlayerExpanded(false);
  });
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (activeMedia().paused) toggleKoinoniaPodcastPlayback();
      });
      navigator.mediaSession.setActionHandler('pause', () => activeMedia().pause());
      navigator.mediaSession.setActionHandler('seekbackward', (details) =>
        skipKoinoniaPodcast(-(details.seekOffset || 15))
      );
      navigator.mediaSession.setActionHandler('seekforward', (details) =>
        skipKoinoniaPodcast(details.seekOffset || 30)
      );
      navigator.mediaSession.setActionHandler('seekto', ({ seekTime }) => {
        const media = activeMedia();
        if (
          !koinoniaPodcastState.currentEpisode?.live &&
          typeof seekTime === 'number' &&
          Number.isFinite(media.duration)
        )
          media.currentTime = Math.max(0, Math.min(media.duration, seekTime));
      });
    } catch {
      /* Some browsers expose Media Session without every action handler. */
    }
  }
}

function teachingHeaders() {
  return window.MyAgapayShell?.authHeaders({ 'Content-Type': 'application/json' }) || {};
}

function teachingPostsForFilter(filter: string) {
  if (filter === 'all') return teachingState.posts;
  return teachingState.posts.filter((post) => (post.category || 'homilies') === filter);
}

function setTeachingCategoryFilter(filter: string) {
  if (!TEACHING_FILTERS.some(({ value }) => value === filter)) return;
  teachingState.filter = filter;
  renderTeaching();
}

async function playParishTeachingAudio(teachingId: string) {
  const post = teachingState.posts.find((item) => item.id === teachingId);
  if (!post?.audioUrl) return;
  const parishName = document.getElementById('teachingParishName')?.textContent?.trim() || 'Your parish';
  await playKoinoniaPodcast({
    title: post.title,
    show: parishName,
    episodeKey: `parish-audio:${post.id}`,
    audioUrl: post.audioUrl,
    description: post.body || 'A recording shared by your parish.',
    link: post.audioUrl,
    image: '/images/app/icon-512.png',
    trackProgress: false,
  });
  if (post.read) return;
  const response = await fetch(`/api/donor/teaching/${encodeURIComponent(teachingId)}/read`, {
    method: 'POST',
    headers: teachingHeaders(),
  });
  if (!response.ok) return;
  post.read = true;
  teachingState.unreadCount = Math.max(0, teachingState.unreadCount - 1);
  renderTeaching();
}

async function openTeachingPost(teachingId: string) {
  const post = teachingState.posts.find((item) => item.id === teachingId);
  const card = document.querySelector<HTMLElement>(`[data-teaching-id="${CSS.escape(teachingId)}"]`);
  if (!post || !card) return;
  const detail = card.querySelector<HTMLElement>('.feed-card-detail');
  const button = card.querySelector<HTMLElement>('.feed-card-summary');
  const opening = detail!.hidden;
  detail!.hidden = !opening;
  button!.setAttribute('aria-expanded', String(opening));
  if (!opening || post.read) return;
  const response = await fetch(`/api/donor/teaching/${encodeURIComponent(teachingId)}/read`, {
    method: 'POST',
    headers: teachingHeaders(),
  });
  if (!response.ok) return;
  post.read = true;
  teachingState.unreadCount = Math.max(0, teachingState.unreadCount - 1);
  renderTeaching();
  const reopened = document.querySelector<HTMLElement>(`[data-teaching-id="${CSS.escape(teachingId)}"]`);
  if (reopened) {
    reopened.querySelector<HTMLElement>('.feed-card-detail')!.hidden = false;
    reopened.querySelector<HTMLElement>('.feed-card-summary')!.setAttribute('aria-expanded', 'true');
  }
}

async function loadTeaching(requestedMode: string | null) {
  const status = document.getElementById('teachingStatus');
  try {
    const response = await fetch('/api/donor/teaching', { headers: teachingHeaders(), cache: 'no-store' });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const data = (await response.json().catch(() => ({}))) as TeachingApiPayload;
    if (response.status === 403 || data.code === 'home_parish_required' || data.available === false) {
      status!.hidden = false;
      status!.textContent =
        data.error ||
        (data.available === false
          ? 'Parish Audio becomes available when your parish enables it.'
          : 'Parish audio is currently unavailable for your account.');
      if (!requestedMode && !document.getElementById('parishAudioPane')?.hidden) setAudioLibraryMode('podcasts');
      return;
    }
    if (!response.ok) throw new Error(data.error || 'Unable to load parish teaching.');
    teachingState = {
      posts: data.posts || [],
      unreadCount: Number(data.unreadCount || 0),
      filter: teachingState.filter || 'all',
    };
    if (data.parish?.name) document.getElementById('teachingParishName')!.textContent = data.parish.name;
    status!.hidden = true;
    renderTeaching();
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    const targetPost = teachingState.posts.find(({ id }) => id === targetId);
    if (targetPost) void (targetPost.audioUrl ? playParishTeachingAudio(targetId) : openTeachingPost(targetId));
  } catch (error) {
    status!.hidden = false;
    status!.textContent = (error as Error).message || 'Unable to load parish teaching.';
  }
}

window.setAudioLibraryMode = setAudioLibraryMode;
window.playParishTeachingAudio = playParishTeachingAudio;
window.searchKoinoniaPodcasts = searchKoinoniaPodcasts;
window.importKoinoniaPodcastFeed = importKoinoniaPodcastFeed;
window.openKoinoniaPodcast = openKoinoniaPodcast;
window.playKoinoniaPodcastEpisode = playKoinoniaPodcastEpisode;
window.queueKoinoniaPodcastEpisode = queueKoinoniaPodcastEpisode;
window.queueKoinoniaPodcastLatestEpisode = queueKoinoniaPodcastLatestEpisode;
window.playKoinoniaPodcastLatestEpisode = playKoinoniaPodcastLatestEpisode;
window.openKoinoniaSubscribedPodcast = openKoinoniaSubscribedPodcast;
window.setKoinoniaPodcastLibraryView = setKoinoniaPodcastLibraryView;
window.loadKoinoniaPodcastLatest = loadKoinoniaPodcastLatest;
window.subscribeKoinoniaPodcast = subscribeKoinoniaPodcast;
window.unsubscribeKoinoniaPodcastByIndex = unsubscribeKoinoniaPodcastByIndex;
window.unsubscribeKoinoniaPodcastByFeed = unsubscribeKoinoniaPodcastByFeed;
window.resumeKoinoniaPodcastProgress = resumeKoinoniaPodcastProgress;
window.toggleKoinoniaPodcastPlayback = toggleKoinoniaPodcastPlayback;
window.skipKoinoniaPodcast = skipKoinoniaPodcast;
window.toggleKoinoniaPodcastPlayerExpanded = toggleKoinoniaPodcastPlayerExpanded;
window.toggleKoinoniaPodcastDetails = toggleKoinoniaPodcastDetails;
window.toggleKoinoniaPodcastQueue = toggleKoinoniaPodcastQueue;
window.toggleKoinoniaPodcastActions = toggleKoinoniaPodcastActions;
window.openKoinoniaPodcastDetailsFromMenu = openKoinoniaPodcastDetailsFromMenu;
window.restartKoinoniaPodcast = restartKoinoniaPodcast;
window.copyKoinoniaPodcastLink = copyKoinoniaPodcastLink;
window.shareKoinoniaPodcastFromMenu = shareKoinoniaPodcastFromMenu;
window.toggleKoinoniaPodcastDownload = toggleKoinoniaPodcastDownload;
window.playDownloadedKoinoniaPodcast = playDownloadedKoinoniaPodcast;
window.removeDownloadedKoinoniaPodcast = removeDownloadedKoinoniaPodcast;
window.setKoinoniaPodcastSleepTimer = setKoinoniaPodcastSleepTimer;
window.shareKoinoniaPodcastEpisode = shareKoinoniaPodcastEpisode;
window.clearKoinoniaPodcastQueue = clearKoinoniaPodcastQueue;
window.removeQueuedKoinoniaPodcast = removeQueuedKoinoniaPodcast;
window.moveQueuedKoinoniaPodcast = moveQueuedKoinoniaPodcast;
window.playQueuedKoinoniaPodcast = playQueuedKoinoniaPodcast;
document.addEventListener('DOMContentLoaded', () => {
  const requestedMode = new URLSearchParams(window.location.search).get('mode');
  bindKoinoniaPodcastPlayer();
  bindKoinoniaPodcastQueue();
  bindKoinoniaQueueInteractions();
  bindKoinoniaAudioLibrary();
  void loadKoinoniaPodcastProgress();
  setKoinoniaPodcastLibraryView('latest');
  setAudioLibraryMode(requestedMode || 'parish');
  if (requestedMode === 'podcasts') void openRequestedKoinoniaPodcastEpisode();
  void loadTeaching(requestedMode);
});

export type TeachingWindowApi = {
  setAudioLibraryMode: typeof setAudioLibraryMode;
  playParishTeachingAudio: typeof playParishTeachingAudio;
  searchKoinoniaPodcasts: typeof searchKoinoniaPodcasts;
  importKoinoniaPodcastFeed: typeof importKoinoniaPodcastFeed;
  openKoinoniaPodcast: typeof openKoinoniaPodcast;
  playKoinoniaPodcastEpisode: typeof playKoinoniaPodcastEpisode;
  queueKoinoniaPodcastEpisode: typeof queueKoinoniaPodcastEpisode;
  queueKoinoniaPodcastLatestEpisode: typeof queueKoinoniaPodcastLatestEpisode;
  playKoinoniaPodcastLatestEpisode: typeof playKoinoniaPodcastLatestEpisode;
  openKoinoniaSubscribedPodcast: typeof openKoinoniaSubscribedPodcast;
  setKoinoniaPodcastLibraryView: typeof setKoinoniaPodcastLibraryView;
  loadKoinoniaPodcastLatest: typeof loadKoinoniaPodcastLatest;
  subscribeKoinoniaPodcast: typeof subscribeKoinoniaPodcast;
  unsubscribeKoinoniaPodcastByIndex: typeof unsubscribeKoinoniaPodcastByIndex;
  unsubscribeKoinoniaPodcastByFeed: typeof unsubscribeKoinoniaPodcastByFeed;
  resumeKoinoniaPodcastProgress: typeof resumeKoinoniaPodcastProgress;
  toggleKoinoniaPodcastPlayback: typeof toggleKoinoniaPodcastPlayback;
  skipKoinoniaPodcast: typeof skipKoinoniaPodcast;
  toggleKoinoniaPodcastPlayerExpanded: typeof toggleKoinoniaPodcastPlayerExpanded;
  toggleKoinoniaPodcastDetails: typeof toggleKoinoniaPodcastDetails;
  toggleKoinoniaPodcastQueue: typeof toggleKoinoniaPodcastQueue;
  toggleKoinoniaPodcastActions: typeof toggleKoinoniaPodcastActions;
  openKoinoniaPodcastDetailsFromMenu: typeof openKoinoniaPodcastDetailsFromMenu;
  restartKoinoniaPodcast: typeof restartKoinoniaPodcast;
  copyKoinoniaPodcastLink: typeof copyKoinoniaPodcastLink;
  shareKoinoniaPodcastFromMenu: typeof shareKoinoniaPodcastFromMenu;
  toggleKoinoniaPodcastDownload: typeof toggleKoinoniaPodcastDownload;
  playDownloadedKoinoniaPodcast: typeof playDownloadedKoinoniaPodcast;
  removeDownloadedKoinoniaPodcast: typeof removeDownloadedKoinoniaPodcast;
  setKoinoniaPodcastSleepTimer: typeof setKoinoniaPodcastSleepTimer;
  shareKoinoniaPodcastEpisode: typeof shareKoinoniaPodcastEpisode;
  clearKoinoniaPodcastQueue: typeof clearKoinoniaPodcastQueue;
  removeQueuedKoinoniaPodcast: typeof removeQueuedKoinoniaPodcast;
  moveQueuedKoinoniaPodcast: typeof moveQueuedKoinoniaPodcast;
  playQueuedKoinoniaPodcast: typeof playQueuedKoinoniaPodcast;
};

export type TeachingBindings = {
  PODCAST_QUEUE_LIMIT: typeof PODCAST_QUEUE_LIMIT;
  toggleKoinoniaPodcastActions: typeof toggleKoinoniaPodcastActions;
  toggleKoinoniaPodcastDetails: typeof toggleKoinoniaPodcastDetails;
  toggleKoinoniaPodcastQueue: typeof toggleKoinoniaPodcastQueue;
  koinoniaPodcastState: typeof koinoniaPodcastState;
  runKoinoniaPodcastSearch: typeof runKoinoniaPodcastSearch;
  koinoniaIcon: typeof koinoniaIcon;
  loadKoinoniaPodcastDownloads: typeof loadKoinoniaPodcastDownloads;
  koinoniaPodcastIsSubscribed: typeof koinoniaPodcastIsSubscribed;
  TEACHING_FILTERS: typeof TEACHING_FILTERS;
  teachingState: typeof teachingState;
  teachingPostsForFilter: typeof teachingPostsForFilter;
  playKoinoniaPodcast: typeof playKoinoniaPodcast;
  queueKoinoniaPodcast: typeof queueKoinoniaPodcast;
  resolveKoinoniaProgressEpisode: typeof resolveKoinoniaProgressEpisode;
  loadKoinoniaPodcastSubscriptions: typeof loadKoinoniaPodcastSubscriptions;
  loadKoinoniaPodcastLatest: typeof loadKoinoniaPodcastLatest;
  toggleKoinoniaPodcastPlayback: typeof toggleKoinoniaPodcastPlayback;
};
