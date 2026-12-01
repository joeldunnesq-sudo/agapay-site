// These response contracts describe the existing API; stored links retain runtime checks below.
interface DonorMediaVideo {
  id: string;
  title: string;
  publishedAt: string;
  thumbnailUrl: string;
  durationSeconds?: number;
  watchCount?: number;
  description?: string;
}
interface DonorYouTubeVideo {
  title: string;
  youtubeUrl: string;
  thumbnailUrl: string;
  publisher?: string;
  publishedAt?: string;
}
interface DonorYouTubeChannel {
  uploadsPlaylistId: string;
  channelTitle?: string;
}
interface DonorMediaPayload {
  available?: boolean;
  parish?: { name?: string };
  videos?: DonorMediaVideo[];
  youtube?: DonorYouTubeVideo[];
  youtubeChannel?: DonorYouTubeChannel | null;
  youtubeLatest?: DonorYouTubeVideo | null;
}
interface YouTubeMediaTrigger {
  dataset: { youtubeVideoId?: string; youtubeTitle?: string };
}
interface Window {
  openYouTubeMedia: typeof openYouTubeMedia;
  openYouTubeMediaFullscreen: typeof openYouTubeMediaFullscreen;
  closeYouTubeMedia: typeof closeYouTubeMedia;
}
interface Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void | Promise<void>;
}
interface HTMLElement {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => void | Promise<void>;
}
const MEDIA_PLAY_ICON =
  '<svg class="media-play-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const INTRODUCTORY_ORTHODOX_VIDEOS = [
  {
    id: 'XDUMf7oFt2s',
    title: 'An Overview of the Orthodox Divine Liturgy',
    publisher: 'Frederica Mathewes-Green · Theoria',
  },
  { id: 'iCixfrMY5ME', title: 'Introduction to Icons', publisher: 'Patristix' },
  {
    id: 'lSsv9_9bOy4',
    title: 'The Jesus Prayer',
    publisher: 'Frederica Mathewes-Green · Theoria',
  },
];

function mediaEscape(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function mediaDate(value: string) {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function mediaDuration(seconds: unknown) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remaining = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
    : `${minutes}:${String(remaining).padStart(2, '0')}`;
}

function youtubeVideoId(value: unknown) {
  try {
    const url = new URL(String(value || ''));
    if (url.hostname === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || '';
    if (url.pathname === '/watch') return url.searchParams.get('v') || '';
    if (/^\/(?:shorts|live|embed)\//.test(url.pathname)) return url.pathname.split('/')[2] || '';
  } catch {
    /* Invalid stored links are skipped below. */
  }
  return '';
}

function nativeCard(item: DonorMediaVideo, featured = false) {
  const href = `/myagapay/media/watch?video=${encodeURIComponent(item.id)}`;
  return `<a class="${featured ? 'media-feature' : 'media-card'}" href="${href}"><span class="media-thumbnail"><img src="${mediaEscape(item.thumbnailUrl)}" alt="" loading="${featured ? 'eager' : 'lazy'}" /><em>${mediaDuration(item.durationSeconds)}</em><i aria-hidden="true">${MEDIA_PLAY_ICON}</i></span><span class="media-card-copy">${featured ? '<small>Featured parish video</small>' : ''}<strong>${mediaEscape(item.title)}</strong><span>${mediaEscape(mediaDate(item.publishedAt))} · ${Number(item.watchCount || 0)} parishioner${Number(item.watchCount || 0) === 1 ? '' : 's'} watched</span>${featured ? `<p>${mediaEscape(item.description || '')}</p>` : ''}</span></a>`;
}

function youtubeCard(item: DonorYouTubeVideo) {
  const videoId = youtubeVideoId(item.youtubeUrl);
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return '';
  const date = item.publishedAt ? mediaDate(item.publishedAt) : '';
  const credit = item.publisher || date || 'Plays inside Koinonia · Public video';
  return `<button class="media-card youtube-card" type="button" data-youtube-video-id="${mediaEscape(videoId)}" data-youtube-title="${mediaEscape(item.title)}" onclick="openYouTubeMedia(this)"><span class="media-thumbnail"><img src="${mediaEscape(item.thumbnailUrl)}" alt="" loading="lazy" /><i class="youtube-play" aria-hidden="true">${MEDIA_PLAY_ICON}</i></span><span class="media-card-copy"><small>${date ? 'Service broadcast' : item.publisher ? 'Public video · YouTube' : 'Watch here · YouTube'}</small><strong>${mediaEscape(item.title)}</strong><span>${mediaEscape(credit)}</span></span></button>`;
}

function openYouTubeMedia(button: YouTubeMediaTrigger) {
  const videoId = String(button?.dataset.youtubeVideoId || '');
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return;
  const modal = document.getElementById('youtubePlayerModal');
  const frame = document.getElementById('youtubePlayerFrame') as HTMLIFrameElement | null;
  const title = document.getElementById('youtubePlayerTitle');
  if (!modal || !frame || !title) return;
  title.textContent = button.dataset.youtubeTitle || 'YouTube video';
  frame.title = title.textContent;
  frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&playsinline=1`;
  modal.hidden = false;
  document.body.classList.add('has-koinonia-media-modal');
  modal.querySelector<HTMLElement>('.youtube-player-close')?.focus();
}

function closeYouTubeMedia() {
  const modal = document.getElementById('youtubePlayerModal');
  const frame = document.getElementById('youtubePlayerFrame') as HTMLIFrameElement | null;
  const dialog = document.querySelector<HTMLElement>('.youtube-player-dialog');
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    const exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      exitFullscreen?.call(document);
    } catch {
      /* Closing the modal remains authoritative. */
    }
  }
  dialog?.classList.remove('is-browser-fullscreen', 'is-landscape-fallback');
  if (frame) frame.src = 'about:blank';
  if (modal) modal.hidden = true;
  document.body.classList.remove('has-koinonia-media-modal');
}

async function openYouTubeMediaFullscreen() {
  const dialog = document.querySelector<HTMLElement>('.youtube-player-dialog');
  if (!dialog) return;
  // Fullscreen the same-origin player shell, not the cross-origin YouTube
  // iframe. Android browsers are much more consistent about granting this.
  dialog.classList.add('is-browser-fullscreen', 'is-landscape-fallback');
  const requestFullscreen = dialog.requestFullscreen || dialog.webkitRequestFullscreen;
  if (requestFullscreen) {
    try {
      await requestFullscreen.call(dialog, { navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape').catch(() => {});
      return;
    } catch {
      /* Keep the edge-to-edge landscape fallback below. */
    }
  }
}

type VideoLibraryView = 'streams' | 'teachings';

function videoLibraryViewFromUrl(): VideoLibraryView {
  return new URLSearchParams(location.search).get('view') === 'streams' ? 'streams' : 'teachings';
}

function syncVideoLibraryPlaylist() {
  const frame = document.getElementById('youtubeChannelFrame') as HTMLIFrameElement | null;
  if (!frame?.dataset.src) return;
  const url = document.getElementById('videoTeachingsPanel')!.hidden ? 'about:blank' : frame.dataset.src;
  if (frame.getAttribute('src') !== url) frame.src = url;
}

async function loadStJonahStreams() {
  const grid = document.getElementById('mediaStreamsGrid')!;
  if (grid.childElementCount || grid.getAttribute('aria-busy') === 'true') return;
  const status = document.getElementById('mediaStreamsStatus')!;
  const message = document.getElementById('mediaStreamsMessage')!;
  const retry = document.getElementById('retryStJonahStreams')!;
  grid.setAttribute('aria-busy', 'true');
  status.hidden = false;
  message.textContent = 'Loading recent broadcasts…';
  retry.hidden = true;
  try {
    const response = await fetch('/api/donor/videos/public-streams', { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error('Broadcasts temporarily unavailable');
    const data: { videos?: DonorYouTubeVideo[] } = await response.json();
    const cards = (data.videos || []).map(youtubeCard).filter(Boolean).slice(0, 5);
    grid.innerHTML = cards.join('');
    status.hidden = cards.length > 0;
    message.textContent = 'There are no recent broadcasts to watch.';
  } catch {
    message.textContent = 'St. Jonah’s broadcasts are temporarily unavailable.';
    retry.hidden = false;
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

function initializeVideoLibraryTabs() {
  const streams = document.getElementById('videoStreamsTab')!;
  const teachings = document.getElementById('videoTeachingsTab')!;
  function select(view: VideoLibraryView, updateUrl = false) {
    const showStreams = view === 'streams';
    streams.setAttribute('aria-selected', String(showStreams));
    teachings.setAttribute('aria-selected', String(!showStreams));
    streams.tabIndex = showStreams ? 0 : -1;
    teachings.tabIndex = showStreams ? -1 : 0;
    document.getElementById('videoStreamsPanel')!.hidden = !showStreams;
    document.getElementById('videoTeachingsPanel')!.hidden = showStreams;
    syncVideoLibraryPlaylist();
    if (showStreams) void loadStJonahStreams();
    if (updateUrl && videoLibraryViewFromUrl() !== view) {
      const url = new URL(location.href);
      url.searchParams.set('view', view);
      history.pushState(history.state, '', url);
    }
  }
  streams.addEventListener('click', () => select('streams', true));
  teachings.addEventListener('click', () => select('teachings', true));
  document.getElementById('retryStJonahStreams')!.addEventListener('click', () => void loadStJonahStreams());
  document.getElementById('videoLibraryTabs')!.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' || (event.key !== 'End' && event.target === teachings) ? streams : teachings;
    next.focus();
    next.click();
  });
  window.addEventListener('popstate', () => select(videoLibraryViewFromUrl()));
  select(videoLibraryViewFromUrl());
}

function renderIntroductoryTeachings(note?: string) {
  if (note) document.getElementById('mediaIntroductoryNote')!.textContent = note;
  document.getElementById('mediaIntroductoryGrid')!.innerHTML = INTRODUCTORY_ORTHODOX_VIDEOS.map(
    ({ id, title, publisher }) =>
      youtubeCard({
        title,
        publisher,
        youtubeUrl: `https://youtu.be/${id}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      })
  ).join('');
  document.getElementById('mediaIntroductoryTeachings')!.hidden = false;
}

async function loadMedia() {
  const status = document.getElementById('mediaStatus')!;
  const skeleton = document.getElementById('mediaSkeleton')!;
  try {
    const response = await fetch('/api/donor/videos', {
      headers: window.MyAgapayShell?.authHeaders() || {},
      cache: 'no-store',
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    status.hidden = true;
    skeleton.hidden = true;
    if (!response.ok && response.status !== 403) throw new Error('Parish videos unavailable');
    const accessNote =
      'You can watch these introductory videos now. Your parish’s videos will appear here when Parish Life is active and your membership is approved.';
    if (response.status === 403) return renderIntroductoryTeachings(accessNote);
    const data: DonorMediaPayload = await response.json();
    if (data.available !== true) return renderIntroductoryTeachings(accessNote);
    document.getElementById('mediaParishName')!.textContent = data.parish?.name || 'Your parish';
    const videos = data.videos || [];
    const youtube = data.youtube || [];
    const youtubeChannel = data.youtubeChannel || null;
    const youtubeLatest = data.youtubeLatest || null;
    if (videos.length) {
      document.getElementById('nativeMediaSection')!.hidden = false;
      document.getElementById('mediaFeatured')!.innerHTML = nativeCard(videos[0]!, true);
      document.getElementById('mediaGrid')!.innerHTML =
        videos
          .slice(1)
          .map((item) => nativeCard(item))
          .join('') || '<p class="media-empty">More parish video will appear here.</p>';
    } else if (!youtube.length && !youtubeChannel) {
      renderIntroductoryTeachings();
    }
    if (youtube.length || youtubeChannel) {
      document.getElementById('youtubeMediaSection')!.hidden = false;
      document.getElementById('youtubeMediaGrid')!.innerHTML = youtube.map(youtubeCard).filter(Boolean).join('');
      const playlistId = String(youtubeChannel?.uploadsPlaylistId || '');
      if (/^UU[A-Za-z0-9_-]{20,40}$/.test(playlistId)) {
        const embed = document.getElementById('youtubeChannelEmbed')!;
        const frame = document.getElementById('youtubeChannelFrame') as HTMLIFrameElement | null;
        embed.hidden = false;
        frame!.title = `${youtubeChannel!.channelTitle || 'Parish'} YouTube videos`;
        frame!.dataset.src = `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(playlistId)}&rel=0&playsinline=1`;
        syncVideoLibraryPlaylist();
        document.getElementById('youtubeMediaHeading')!.textContent =
          youtubeChannel!.channelTitle || 'From our parish on YouTube';
      }
    }
    const requestedYouTubeId = new URLSearchParams(window.location.search).get('youtube') || '';
    if (videoLibraryViewFromUrl() === 'teachings' && /^[A-Za-z0-9_-]{6,20}$/.test(requestedYouTubeId)) {
      const requested = [youtubeLatest, ...youtube].find(
        (item) => youtubeVideoId(item?.youtubeUrl) === requestedYouTubeId
      );
      if (requested)
        openYouTubeMedia({
          dataset: { youtubeVideoId: requestedYouTubeId, youtubeTitle: requested.title || 'YouTube video' },
        });
    }
  } catch {
    skeleton.hidden = true;
    status.hidden = true;
    renderIntroductoryTeachings(
      'Parish videos are temporarily unavailable. You can still watch these introductory videos.'
    );
  }
}

window.openYouTubeMedia = openYouTubeMedia;
window.openYouTubeMediaFullscreen = openYouTubeMediaFullscreen;
window.closeYouTubeMedia = closeYouTubeMedia;
function handleYouTubeFullscreenChange() {
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  screen.orientation?.unlock?.();
  document
    .querySelector<HTMLElement>('.youtube-player-dialog')
    ?.classList.remove('is-browser-fullscreen', 'is-landscape-fallback');
}
document.addEventListener('fullscreenchange', handleYouTubeFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleYouTubeFullscreenChange);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const dialog = document.querySelector<HTMLElement>('.youtube-player-dialog');
  if (dialog?.classList.contains('is-browser-fullscreen')) {
    const exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen;
    if (document.fullscreenElement || document.webkitFullscreenElement) exitFullscreen?.call(document);
    dialog.classList.remove('is-browser-fullscreen', 'is-landscape-fallback');
  } else closeYouTubeMedia();
});
document.addEventListener('DOMContentLoaded', () => {
  initializeVideoLibraryTabs();
  void loadMedia();
});
