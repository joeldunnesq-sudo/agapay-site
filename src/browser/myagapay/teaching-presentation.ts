import type { TeachingDownload } from './teaching-contracts.js';
import type { TeachingBindings } from './teaching.js';
declare const koinoniaPodcastState: TeachingBindings['koinoniaPodcastState'];
declare const runKoinoniaPodcastSearch: TeachingBindings['runKoinoniaPodcastSearch'];
declare const koinoniaIcon: TeachingBindings['koinoniaIcon'];
declare const loadKoinoniaPodcastDownloads: TeachingBindings['loadKoinoniaPodcastDownloads'];
declare const koinoniaPodcastIsSubscribed: TeachingBindings['koinoniaPodcastIsSubscribed'];
declare const TEACHING_FILTERS: TeachingBindings['TEACHING_FILTERS'];
declare const teachingState: TeachingBindings['teachingState'];
declare const teachingPostsForFilter: TeachingBindings['teachingPostsForFilter'];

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
      return {
        title: podcastText(item, 'title') || 'Untitled episode',
        show: title,
        guid,
        episodeKey: podcastEpisodeKey(guid, audioUrl),
        audioUrl,
        date: podcastText(item, 'pubDate'),
        duration,
        durationSeconds: podcastDurationSeconds(duration),
        description: podcastText(item, 'description')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 280),
        link: podcastText(item, 'link'),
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
    return `<button type="button" class="koinonia-continue-item" onclick="resumeKoinoniaPodcastProgress(${index})">
      ${podcastCover(artwork)}
      <span class="podcast-resume-copy"><small>${teachingEscape(item.showTitle || 'Podcast')}</small><strong>${teachingEscape(item.episodeTitle || 'Untitled episode')}</strong><span class="koinonia-continue-progress" aria-hidden="true"><i style="width:${percent}%"></i></span><em>${duration > position ? `${podcastTime(duration - position)} left` : `${podcastTime(position)} listened`}</em></span>
      <span class="koinonia-continue-play" aria-label="Resume">${koinoniaIcon('play')}</span>
    </button>`;
  });
  renderPodcastEpisodeRows(list, rows, 3);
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
      <button type="button" onclick="playDownloadedKoinoniaPodcast(${index})"><span class="koinonia-podcast-result-art">${episode.image ? `<img src="${teachingEscape(episode.image)}" alt="" loading="lazy" />` : koinoniaIcon('audio')}</span><span><small>${teachingEscape(episode.show)}</small><strong>${teachingEscape(episode.title)}</strong><em>Available offline</em></span><span aria-hidden="true">${koinoniaIcon('play')}</span></button>
      <button type="button" onclick="removeDownloadedKoinoniaPodcast(${index})" aria-label="Remove ${teachingEscape(episode.title)} download">Remove</button>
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
    renderPodcastEpisodeRows(
      target,
      [
        '<div class="feed-empty"><strong>Your newest episodes will appear here</strong><p>Subscribe to a show to see its new episodes as they come out.</p></div>',
      ],
      5
    );
    return;
  }
  status.textContent = koinoniaPodcastState.latestEpisodes.length
    ? `${koinoniaPodcastState.latestEpisodes.length} recent episodes from ${koinoniaPodcastState.subscriptions.length} subscription${koinoniaPodcastState.subscriptions.length === 1 ? '' : 's'}`
    : 'No playable recent episodes were found.';
  const rows = koinoniaPodcastState.latestEpisodes.map(
    (episode, index) => `<div class="koinonia-podcast-latest-row">
    <button type="button" onclick="playKoinoniaPodcastLatestEpisode(${index})">${podcastCover(episode.image)}<span><small>${teachingEscape(episode.show)}</small><strong>${teachingEscape(episode.title)}</strong><em>${[teachingDate(episode.date), episode.duration].filter(Boolean).map(teachingEscape).join(' · ')}</em></span><b aria-hidden="true">${koinoniaIcon('play')}</b></button>
    <button type="button" class="podcast-queue-button" onclick="queueKoinoniaPodcastLatestEpisode(${index})" aria-label="Add ${teachingEscape(episode.title)} to Up Next" title="Add to Up Next"><span aria-hidden="true">+</span></button>
  </div>`
  );
  renderPodcastEpisodeRows(target, rows, 5);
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
    <div class="koinonia-podcast-episode-row"><button type="button" class="koinonia-podcast-episode" onclick="playKoinoniaPodcastEpisode(${episodeIndex})">
      <span aria-hidden="true">${koinoniaIcon('play')}</span><span><strong>${teachingEscape(episode.title)}</strong><small>${teachingEscape(teachingDate(episode.date))}${episode.duration ? ` · ${teachingEscape(episode.duration)}` : ''}</small></span><em>Play</em>
    </button><button type="button" class="koinonia-podcast-queue" onclick="queueKoinoniaPodcastEpisode(${episodeIndex})" aria-label="Add ${teachingEscape(episode.title)} to Up Next">Up Next</button></div>`
      )
      .join('') ||
    '<div class="feed-empty"><strong>No playable episodes</strong><p>This feed did not provide audio enclosures.</p></div>'
  }</div>`;
}

function renderKoinoniaPodcastQueue() {
  const count = document.getElementById('koinoniaPodcastQueueCount');
  const list = document.getElementById('koinoniaPodcastQueueList');
  if (count) {
    count.hidden = !koinoniaPodcastState.queue.length;
    count.textContent = `${koinoniaPodcastState.queue.length} Up Next`;
  }
  if (list)
    list.innerHTML = koinoniaPodcastState.queue.length
      ? koinoniaPodcastState.queue
          .map(
            (episode, index) =>
              `<div><button type="button" onclick="playQueuedKoinoniaPodcast(${index})"><small>${teachingEscape(episode.show || 'Podcast')}</small><strong>${teachingEscape(episode.title)}</strong></button><button type="button" onclick="removeQueuedKoinoniaPodcast(${index})" aria-label="Remove from Up Next">×</button></div>`
          )
          .join('')
      : '<span>Your queue is empty.</span>';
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
export type TeachingPresentation = {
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
  renderKoinoniaPodcastQueue: typeof renderKoinoniaPodcastQueue;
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
