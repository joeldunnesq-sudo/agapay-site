// Generated from src/browser/myagapay/teaching-presentation.ts by npm run build:browser. Do not edit.
function bindPodcastUpNextDrag(track, queueSection, trash, isExpanded, dropTile) {
  let press;
  let suppressClick = false;
  const canDrag = (tile) => tile.parentElement === track && isExpanded() && !queueSection.hidden;
  const containsPoint = (rect, x, y) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  const cancel = () => {
    if (!press) return;
    const { tile, timer, drag, id } = press;
    press = void 0;
    window.clearTimeout(timer);
    if (!drag) return;
    window.cancelAnimationFrame(drag.frame);
    if (track.hasPointerCapture(id)) track.releasePointerCapture(id);
    drag.preview.remove();
    drag.marker?.classList.remove('is-drop-before', 'is-drop-after');
    tile.classList.remove('is-drag-source');
    track.classList.remove('is-dragging');
    trash.classList.remove('is-over');
    trash.hidden = true;
  };
  const updateDropTarget = (allowScroll) => {
    if (!press?.drag) return;
    const { tile, x, y, drag, startX, startY } = press;
    const overTrash = containsPoint(trash.getBoundingClientRect(), x, y);
    trash.classList.toggle('is-over', overTrash);
    drag.marker?.classList.remove('is-drop-before', 'is-drop-after');
    drag.marker = void 0;
    if (overTrash) return 'trash';
    const bounds = track.getBoundingClientRect();
    if (!containsPoint(bounds, x, y)) return;
    if (allowScroll && Math.hypot(x - startX, y - startY) > 8) {
      const edge = 38;
      const left = Math.max(0, edge - (x - bounds.left));
      const right = Math.max(0, edge - (bounds.right - x));
      if (left || right) track.scrollBy({ left: (right - left) * 0.3, behavior: 'instant' });
    }
    const tiles = Array.from(track.querySelectorAll('[data-up-next-index]')).filter((item) => item !== tile);
    const before = tiles.findIndex((item) => {
      const rect = item.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    const index = before === -1 ? tiles.length : before;
    if (index === Number(tile.dataset.upNextIndex)) return;
    drag.marker = before === -1 ? tiles.at(-1) : tiles[before];
    drag.marker?.classList.add(before === -1 ? 'is-drop-after' : 'is-drop-before');
    return index;
  };
  const updatePreview = () => {
    if (!press?.drag) return;
    if (!canDrag(press.tile)) return cancel();
    const { x, y, drag } = press;
    drag.preview.style.transform = `translate3d(${x - drag.offsetX}px, ${y - drag.offsetY}px, 0)`;
    updateDropTarget(true);
    drag.frame = window.requestAnimationFrame(updatePreview);
  };
  track.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancel();
    suppressClick = false;
    const tile = event.target.closest('[data-up-next-index]');
    if (!tile || !canDrag(tile)) return;
    const { pointerId, clientX: x, clientY: y } = event;
    const timer = window.setTimeout(() => {
      if (!press || !canDrag(tile)) return cancel();
      const rect = tile.getBoundingClientRect();
      const preview = document.createElement('div');
      preview.className = 'podcast-up-next-tile podcast-up-next-drag-preview';
      preview.setAttribute('aria-hidden', 'true');
      preview.style.width = `${rect.width}px`;
      preview.style.height = `${rect.height}px`;
      preview.append(...Array.from(tile.childNodes, (node) => node.cloneNode(true)));
      queueSection.append(preview);
      press.drag = { preview, offsetX: x - rect.left, offsetY: y - rect.top, frame: 0 };
      suppressClick = true;
      tile.classList.add('is-drag-source');
      track.classList.add('is-dragging');
      trash.hidden = false;
      track.setPointerCapture(pointerId);
      updatePreview();
    }, 500);
    press = { tile, id: pointerId, startX: x, startY: y, x, y, timer };
  });
  window.addEventListener('pointermove', (event) => {
    if (press?.id !== event.pointerId) return;
    press.x = event.clientX;
    press.y = event.clientY;
    if (!press.drag && Math.hypot(press.x - press.startX, press.y - press.startY) > 8) cancel();
  });
  track.addEventListener(
    'touchmove',
    (event) => {
      if (press?.drag && event.cancelable) event.preventDefault();
    },
    { passive: false }
  );
  window.addEventListener('pointerup', (event) => {
    if (press?.id !== event.pointerId) return;
    const { tile, drag } = press;
    press.x = event.clientX;
    press.y = event.clientY;
    const target = drag && canDrag(tile) ? updateDropTarget(false) : void 0;
    cancel();
    if (target !== void 0) dropTile(tile, target);
  });
  window.addEventListener('pointercancel', (event) => {
    if (press?.id === event.pointerId) cancel();
  });
  track.addEventListener('lostpointercapture', (event) => {
    if (event.target === track && press?.id === event.pointerId) cancel();
  });
  window.addEventListener('blur', cancel);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !press?.drag) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    },
    true
  );
  for (const type of ['contextmenu', 'dragstart']) {
    track.addEventListener(type, (event) => {
      if (event.target.closest('[data-up-next-index]')) event.preventDefault();
    });
  }
  track.addEventListener(
    'click',
    (event) => {
      if (!suppressClick || event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
}
function podcastVideoUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    const webUrl = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin);
    return webUrl && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
function podcastVideoEmbed(url) {
  const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname);
  const youtubeId = youtube
    ? url.pathname === '/watch'
      ? url.searchParams.get('v')
      : /^\/(?:shorts|live|embed)\/([\w-]+)\/?$/.exec(url.pathname)?.[1]
    : url.hostname === 'youtu.be'
      ? /^\/([\w-]+)\/?$/.exec(url.pathname)?.[1]
      : '';
  if (youtubeId && /^[\w-]{11}$/.test(youtubeId)) {
    return {
      url: `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0&playsinline=1`,
      label: 'YouTube',
    };
  }
  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(url.hostname)) {
    const match = /^\/(?:video\/)?(\d+)(?:\/([\w-]+))?\/?$/.exec(url.pathname);
    if (!match) return null;
    const params = new URLSearchParams({ autoplay: '1' });
    const hash = url.searchParams.get('h') || match[2];
    if (hash) params.set('h', hash);
    return { url: `https://player.vimeo.com/video/${match[1]}?${params}`, label: 'Vimeo' };
  }
  return null;
}
function parsePodcastEpisodeVideo(item, feedUrl, episodeLink) {
  const media = (element, locationAttribute) => podcastVideoUrl(element.getAttribute(locationAttribute), feedUrl);
  const playableVideo = (element) => /^video\//i.test(element.getAttribute('type')?.trim() || '');
  for (const enclosure of item.querySelectorAll(':scope > enclosure')) {
    const url = media(enclosure, 'url');
    if (url && playableVideo(enclosure)) return { url: url.href, kind: 'media' };
  }
  for (const namespace of [
    'https://podcastindex.org/namespace/1.0',
    'https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md',
  ]) {
    for (const enclosure of item.getElementsByTagNameNS(namespace, 'alternateEnclosure')) {
      if (!playableVideo(enclosure)) continue;
      for (const source of enclosure.getElementsByTagNameNS(namespace, 'source')) {
        const contentType = source.getAttribute('contentType');
        if (contentType && !/^video\//i.test(contentType.trim())) continue;
        const url = media(source, 'uri');
        if (url) return { url: url.href, kind: 'media' };
      }
    }
  }
  for (const content of item.getElementsByTagNameNS('http://search.yahoo.com/mrss/', 'content')) {
    const url = media(content, 'url');
    if (url && (playableVideo(content) || content.getAttribute('medium') === 'video')) {
      return { url: url.href, kind: podcastVideoEmbed(url) ? 'external' : 'media' };
    }
  }
  const permalink = podcastVideoUrl(episodeLink, feedUrl);
  return permalink && podcastVideoEmbed(permalink) ? { url: permalink.href, kind: 'external' } : null;
}
function bindPodcastVideoCast(video, button, status) {
  const appleVideo = video;
  const airPlayPicker = appleVideo.webkitShowPlaybackTargetPicker;
  const remote = airPlayPicker ? void 0 : video.remote;
  let active = false;
  let available = false;
  let watchId;
  let generation = 0;
  const sync = () => {
    const connected = remote?.state === 'connected' || Boolean(appleVideo.webkitCurrentPlaybackTargetIsWireless);
    const connecting = remote?.state === 'connecting';
    button.hidden = !active || (!available && !connected && !connecting);
    button.classList.toggle('is-casting', connected);
    const label = connected ? 'Manage video casting' : 'Cast video';
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  const onAirPlayAvailability = (event) => {
    available = event.availability === 'available';
    sync();
  };
  const stop = () => {
    generation++;
    active = available = false;
    video.removeEventListener('webkitplaybacktargetavailabilitychanged', onAirPlayAvailability);
    video.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', sync);
    if (watchId !== void 0) void remote?.cancelWatchAvailability(watchId).catch(() => {});
    watchId = void 0;
    status.hidden = true;
    sync();
  };
  const start = () => {
    stop();
    active = true;
    const current = generation;
    if (airPlayPicker) {
      video.addEventListener('webkitplaybacktargetavailabilitychanged', onAirPlayAvailability);
      video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', sync);
    } else if (remote) {
      void remote
        .watchAvailability((found) => {
          if (generation !== current) return;
          available = found;
          sync();
        })
        .then((id) => {
          if (generation === current) watchId = id;
          else void remote.cancelWatchAvailability(id).catch(() => {});
        })
        .catch(() => {});
    }
    sync();
  };
  for (const event of ['connecting', 'connect', 'disconnect']) remote?.addEventListener(event, sync);
  button.addEventListener('click', async () => {
    if (button.hidden) return;
    status.hidden = true;
    const current = generation;
    try {
      if (airPlayPicker) airPlayPicker.call(appleVideo);
      else await remote?.prompt();
    } catch (error) {
      if (
        generation !== current ||
        (error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name))
      )
        return;
      status.textContent = 'Couldn’t connect to a casting device.';
      status.hidden = false;
    }
  });
  return { start, stop };
}
function bindPodcastVideoAction(updatePlayback) {
  const toggle = document.getElementById('koinoniaPodcastVideoSwitch');
  const pane = document.getElementById('koinoniaPodcastVideoPane');
  const audio = document.getElementById('koinoniaPodcastAudio');
  const artwork = document.getElementById('koinoniaPodcastFullImage');
  const mediaSlot = artwork?.parentElement;
  if (!toggle || !pane || !artwork || !mediaSlot || !(audio instanceof HTMLAudioElement)) return;
  const video = pane.querySelector('video');
  const frame = pane.querySelector('iframe');
  const fullscreen = pane.querySelector('[data-podcast-video-fullscreen]');
  const fallback = pane.querySelector('a');
  const status = pane.querySelector('.podcast-video-screen [role="status"]');
  const cast = bindPodcastVideoCast(
    video,
    pane.querySelector('[data-podcast-video-cast]'),
    pane.querySelector('.podcast-cast-status')
  );
  let source = null;
  const isFullWindow = () => pane.classList.contains('is-video-fullscreen');
  const syncFullscreenButton = () => {
    const label =
      document.fullscreenElement === pane || isFullWindow() ? 'Exit video fullscreen' : 'Expand video to fullscreen';
    fullscreen.setAttribute('aria-label', label);
    fullscreen.title = label;
  };
  const exitFullscreen = () => {
    pane.classList.remove('is-video-fullscreen');
    if (document.fullscreenElement === pane) void document.exitFullscreen().catch(() => {});
    syncFullscreenButton();
  };
  const showAudio = () => {
    if (pane.hidden) return;
    cast.stop();
    exitFullscreen();
    pane.hidden = true;
    artwork.hidden = false;
    toggle.setAttribute('aria-checked', 'false');
    if (video.hasAttribute('src')) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    frame.removeAttribute('src');
    updatePlayback();
  };
  toggle.addEventListener('click', () => {
    if (!source) return;
    if (!pane.hidden) return showAudio();
    audio.pause();
    toggle.setAttribute('aria-checked', 'true');
    artwork.hidden = true;
    pane.hidden = false;
    status.hidden = true;
    fallback.href = source.url.href;
    fallback.hidden = !source.embed;
    fallback.textContent = source.embed ? `Open on ${source.embed.label} ↗` : 'Open video ↗';
    video.hidden = Boolean(source.embed);
    frame.hidden = !source.embed;
    if (source.embed) {
      frame.title = `${source.title} on ${source.embed.label}`;
      frame.src = source.embed.url;
    } else {
      video.src = source.url.href;
      video.playbackRate = audio.playbackRate;
      cast.start();
      void video.play().catch(() => {});
    }
    updatePlayback();
  });
  for (const event of ['play', 'pause', 'timeupdate', 'durationchange', 'seeked', 'ratechange', 'ended']) {
    video.addEventListener(event, updatePlayback);
  }
  audio.addEventListener('play', () => {
    if (!pane.hidden) audio.pause();
  });
  video.addEventListener('error', () => {
    if (pane.hidden || video.hidden) return;
    status.textContent = 'This video couldn’t play here.';
    status.hidden = false;
    fallback.hidden = false;
  });
  fullscreen.addEventListener('click', async () => {
    if (document.fullscreenElement === pane || isFullWindow()) return exitFullscreen();
    if (document.fullscreenEnabled && pane.requestFullscreen) {
      try {
        await pane.requestFullscreen();
        return;
      } catch {
        if (pane.hidden) return;
      }
    }
    const fullscreenVideo = video;
    if (!video.hidden && fullscreenVideo.webkitEnterFullscreen) {
      try {
        fullscreenVideo.webkitEnterFullscreen();
        return;
      } catch {}
    }
    pane.classList.add('is-video-fullscreen');
    syncFullscreenButton();
  });
  document.addEventListener('fullscreenchange', syncFullscreenButton);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !(isFullWindow() || document.fullscreenElement === pane)) return;
      event.stopPropagation();
      if (isFullWindow()) exitFullscreen();
    },
    true
  );
  return {
    get activeVideo() {
      return !pane.hidden && !video.hidden ? video : null;
    },
    setEpisode(episodeVideo, title) {
      showAudio();
      const url = podcastVideoUrl(episodeVideo?.url, location.href);
      const embed = url ? podcastVideoEmbed(url) : null;
      source = url && (episodeVideo?.kind === 'media' || embed) ? { url, embed, title } : null;
      toggle.hidden = !source;
      mediaSlot.classList.toggle('has-video', Boolean(source));
    },
    showAudio,
  };
}
function podcastText(node, selector) {
  return node.querySelector(selector)?.textContent?.trim() || '';
}
function podcastEpisodeKey(guid, audioUrl) {
  return String(guid || '').trim() || String(audioUrl || '').trim();
}
function podcastDurationSeconds(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.round(Number(raw));
  const parts = raw.split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return null;
  return Math.round(parts.reduce((total, part) => total * 60 + part, 0));
}
function podcastDescription(item) {
  const richNotes = item.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/', 'encoded')[0];
  const source = richNotes?.textContent?.trim() || podcastText(item, 'description');
  const template = document.createElement('template');
  template.innerHTML = source.slice(0, 32e3);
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
function parseKoinoniaPodcastFeed(xml, xmlUrl) {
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
function podcastTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
}
function podcastCover(artwork) {
  return `<span class="koinonia-podcast-cover" aria-hidden="true">${koinoniaIcon('audio')}${artwork ? `<img src="${teachingEscape(artwork)}" alt="" loading="lazy" />` : ''}</span>`;
}
function renderPodcastEpisodeRows(target, rows, limit) {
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
async function searchKoinoniaPodcasts(event) {
  event.preventDefault();
  const query = document.getElementById('koinoniaPodcastQuery')?.value.trim() || '';
  const button = event.currentTarget.querySelector('button[type="submit"]');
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
function isStoredPodcastEpisode(value) {
  if (!value || typeof value !== 'object') return false;
  const episode = value;
  return (
    typeof episode.episodeKey === 'string' &&
    Boolean(episode.episodeKey) &&
    typeof episode.title === 'string' &&
    typeof episode.audioUrl === 'string' &&
    Boolean(episode.audioUrl) &&
    episode.live !== true &&
    ['guid', 'show', 'date', 'duration', 'description', 'link', 'image', 'xmlUrl'].every(
      (field) => episode[field] === void 0 || typeof episode[field] === 'string'
    ) &&
    (episode.durationSeconds == null || Number.isFinite(episode.durationSeconds)) &&
    (episode.trackProgress === void 0 || typeof episode.trackProgress === 'boolean')
  );
}
function restoreKoinoniaPodcastQueue(key = podcastQueueStorageKey()) {
  const changedAccount = key !== koinoniaPodcastState.queueStorageKey;
  koinoniaPodcastState.queueStorageKey = key;
  if (changedAccount) koinoniaPodcastState.queue = [];
  try {
    if (key) {
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      const queue = Array.isArray(stored) ? stored.filter(isStoredPodcastEpisode) : [];
      koinoniaPodcastState.queue = queue.slice(0, PODCAST_QUEUE_LIMIT);
    }
  } catch {}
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
  document.querySelectorAll('[data-podcast-queue-save-error]').forEach((notice) => {
    notice.hidden = !saveFailed;
  });
  document.querySelectorAll('[data-podcast-queue-action]').forEach((button) => {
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
          (episode, index) => `<div class="podcast-queue-row">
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
function renderPodcastUpNext(items) {
  const track = document.getElementById('podcastUpNextTrack');
  if (!track) return;
  const tileLimit = 10;
  const selected = (track.contains(document.activeElement) && document.activeElement) || null;
  const position = Array.from(track.children).indexOf(selected);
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
    track.children[Math.min(position, track.children.length - 1)]?.focus({
      preventScroll: true,
    });
  updatePodcastUpNextArrows(track);
}
function updatePodcastUpNextArrows(track) {
  const available = track.scrollWidth - track.clientWidth;
  document.querySelectorAll('[data-up-next-scroll]').forEach((button) => {
    button.hidden = available <= 1 || koinoniaPodcastState.queue.length === 0;
    button.disabled = button.dataset.upNextScroll === '1' ? track.scrollLeft >= available - 1 : track.scrollLeft <= 1;
  });
}
function announcePodcastQueue(message) {
  window.clearTimeout(koinoniaPodcastState.queueFeedbackTimer);
  document.querySelectorAll('[data-podcast-queue-feedback]').forEach((status) => {
    status.textContent = message;
  });
  koinoniaPodcastState.queueFeedbackTimer = window.setTimeout(() => {
    document.querySelectorAll('[data-podcast-queue-feedback]').forEach((status) => {
      status.textContent = '';
    });
  }, 3200);
}
function podcastPickerEpisodes() {
  const unique = /* @__PURE__ */ new Map();
  const { episodes, latestEpisodes, downloads, currentEpisode } = koinoniaPodcastState;
  for (const episode of [...episodes, ...latestEpisodes, ...downloads]) {
    if (episode.episodeKey !== currentEpisode?.episodeKey && !unique.has(episode.episodeKey))
      unique.set(episode.episodeKey, episode);
  }
  return Array.from(unique.values());
}
function updatePodcastPickerButtons() {
  const queued = new Set(koinoniaPodcastState.queue.map(({ episodeKey }) => episodeKey));
  document.querySelectorAll('[data-podcast-picker-key]').forEach((button) => {
    const added = queued.has(button.dataset.podcastPickerKey);
    button.setAttribute('aria-disabled', String(added));
    button.querySelector('b').textContent = added ? 'Added' : '+ Add';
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
        if (restoreFocus) track.querySelector(`[data-up-next-index="${target}"]`)?.focus({ preventScroll: true });
        announcePodcastQueue(`Moved to position ${target + 1} in Up Next · ${episode.title}`);
      }
    );
  }
  const pickerStatus = picker.querySelector('.podcast-picker-status');
  const renderPicker = (loading) => {
    const episodes = podcastPickerEpisodes();
    pickerStatus.textContent = episodes.length
      ? 'Choose episodes to play after this one.'
      : loading
        ? 'Loading episodes…'
        : 'Find a show to choose episodes for Up Next.';
    if (!episodes.length && !loading) pickerList.replaceChildren();
    if (episodes.length) {
      const focusKey = document.activeElement?.dataset.podcastPickerKey;
      pickerList.innerHTML = episodes
        .map(
          (
            episode
          ) => `<button type="button" data-podcast-picker-key="${teachingEscape(episode.episodeKey)}" aria-label="Add ${teachingEscape(episode.title)} to Up Next">
          ${podcastCover(episode.image)}<span><strong>${teachingEscape(episode.title)}</strong><small>${teachingEscape(episode.show || 'Podcast')}</small></span><b aria-hidden="true">+ Add</b>
        </button>`
        )
        .join('');
      updatePodcastPickerButtons();
      if (focusKey) pickerList.querySelector(`[data-podcast-picker-key="${CSS.escape(focusKey)}"]`)?.focus();
    }
  };
  track.addEventListener('click', (event) => {
    if (!event.target.closest('[data-open-podcast-picker]') || picker.open) return;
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
      const target = track.querySelector('[data-open-podcast-picker]') ?? track.lastElementChild;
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
    const button = event.target.closest('[data-podcast-picker-key]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    queueKoinoniaPodcast(
      podcastPickerEpisodes().find(({ episodeKey }) => episodeKey === button.dataset.podcastPickerKey)
    );
  });
  const updateArrows = () => updatePodcastUpNextArrows(track);
  track.addEventListener('scroll', updateArrows, { passive: true });
  const resizeObserver = new ResizeObserver(updateArrows);
  resizeObserver.observe(track);
  document.querySelectorAll('[data-up-next-scroll]').forEach((button) => {
    button.addEventListener('click', () =>
      track.scrollBy({
        left: Math.round(track.clientWidth * 0.8) * Number(button.dataset.upNextScroll),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    );
  });
  bindPodcastPressAndHold(pane);
}
async function queuePodcastProgressEpisode(index) {
  const progress = koinoniaPodcastState.progressItems[index];
  if (!progress) return;
  const account = podcastQueueStorageKey();
  try {
    const episode = await resolveKoinoniaProgressEpisode(progress);
    if (account === podcastQueueStorageKey()) queueKoinoniaPodcast(episode);
  } catch (error) {
    announcePodcastQueue(error.message);
  }
}
function bindPodcastPressAndHold(pane) {
  let press;
  let suppressClick;
  const cancel = () => {
    window.clearTimeout(press?.timer);
    press = void 0;
  };
  pane.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancel();
    suppressClick = void 0;
    const button = event.target.closest('[data-podcast-hold]');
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
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, (event) => {
      if (press?.id === event.pointerId) cancel();
    });
  }
  window.addEventListener('blur', cancel);
  pane.addEventListener('contextmenu', (event) => {
    if (event.target.closest('[data-podcast-hold]') === (press?.button || suppressClick)) event.preventDefault();
  });
  pane.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (event.detail && suppressClick?.contains(target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressClick = void 0;
        return;
      }
      const progress = target.closest('[data-podcast-add-progress]');
      if (progress) void queuePodcastProgressEpisode(Number(progress.dataset.podcastAddProgress));
      const download = target.closest('[data-podcast-add-download]');
      if (download) queueKoinoniaPodcast(koinoniaPodcastState.downloads[Number(download.dataset.podcastAddDownload)]);
    },
    true
  );
}
function teachingEscape(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
function teachingDate(value) {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(void 0, { month: 'long', day: 'numeric', year: 'numeric' });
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
  summary.hidden = unread === 0;
  summary.textContent = `${unread} unread`;
  window.MyAgapayShell?.setTeachingUnreadCount(unread);
  renderTeachingCategoryFilters();
  if (!teachingState.posts.length) {
    list.innerHTML =
      '<div class="feed-empty"><strong>No recordings yet</strong><p>Your parish’s published audio and reflections will appear here.</p></div>';
    return;
  }
  const visiblePosts = teachingPostsForFilter(teachingState.filter);
  if (!visiblePosts.length) {
    const selected = TEACHING_FILTERS.find(({ value }) => value === teachingState.filter)?.label || 'selected';
    list.innerHTML = `<div class="feed-empty"><strong>No ${teachingEscape(selected.toLowerCase())} posts</strong><p>Published teaching in this category will appear here.</p></div>`;
    return;
  }
  list.innerHTML = visiblePosts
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
function toggleKoinoniaPodcastPlayerExpanded(force) {
  const player = document.getElementById('koinoniaPodcastPlayer');
  if (!player || player.hidden) return;
  const expanded = typeof force === 'boolean' ? force : !player.classList.contains('is-expanded');
  if (expanded === koinoniaPodcastState.expanded) return;
  player.classList.toggle('is-expanded', expanded);
  document.body.classList.toggle('podcast-player-expanded', expanded);
  const full = document.getElementById('koinoniaPodcastFullPlayer');
  full?.setAttribute('aria-hidden', String(!expanded));
  if (expanded) {
    document.querySelectorAll('.app > .sidebar, main > :not(#koinoniaPodcastPlayer, dialog)').forEach((surface) => {
      if (surface.inert) return;
      surface.inert = true;
      surface.dataset.podcastBackgroundInert = '';
    });
  } else {
    document.querySelectorAll('[data-podcast-background-inert]').forEach((surface) => {
      surface.inert = false;
      delete surface.dataset.podcastBackgroundInert;
    });
  }
  koinoniaPodcastState.expanded = expanded;
  const button = document.getElementById('koinoniaPodcastExpand');
  button?.setAttribute('aria-expanded', String(expanded));
  if (expanded) full?.querySelector('header > button')?.focus();
  else {
    koinoniaPodcastState.videoControls?.showAudio();
    toggleKoinoniaPodcastActions(false);
    toggleKoinoniaPodcastDetails(false);
    toggleKoinoniaPodcastQueue(false);
    button?.focus();
  }
}
function podcastPublisherUrl(episode) {
  if (!episode?.link) return '';
  try {
    const url = new URL(episode.link, episode.xmlUrl || window.location.href);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}
function isPodcastEpisode(episode) {
  return Boolean(episode && !episode.live && !episode.episodeKey.startsWith('parish-audio:'));
}
function syncPodcastPlayerTitle(title) {
  const { animations, motion } = koinoniaPodcastState.titleScroll;
  const text = title.firstElementChild;
  const value = text.textContent || '';
  const distance = title.clientWidth ? Math.ceil(text.getBoundingClientRect().width - title.clientWidth) : 0;
  const scroll = !motion.matches && distance > 1;
  const previous = animations.get(title);
  if (scroll && previous?.distance === distance && previous.value === value) return;
  previous?.animation.cancel();
  animations.delete(title);
  title.classList.toggle('is-scrolling', scroll);
  if (!scroll) return;
  const startPause = 3e3;
  const travel = Math.max(1200, (distance / 30) * 1e3);
  const duration = startPause + travel + 2500;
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
function setPodcastPlayerTitle(id, value) {
  const title = document.getElementById(id);
  if (title.firstElementChild.textContent === value) return;
  title.firstElementChild.textContent = value;
  title.title = value;
  syncPodcastPlayerTitle(title);
}
function bindPodcastPlayerTitles() {
  const titles = document.querySelectorAll('#koinoniaPodcastPlayer .player-title');
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const title = target.closest('.player-title');
      if (title) syncPodcastPlayerTitle(title);
    }
  });
  for (const title of titles) {
    observer.observe(title);
    observer.observe(title.firstElementChild);
  }
  koinoniaPodcastState.titleScroll.motion.addEventListener('change', () => titles.forEach(syncPodcastPlayerTitle));
}
function bindKoinoniaAudioLibrary() {
  bindPodcastPlayerTitles();
  koinoniaPodcastState.videoControls = bindPodcastVideoAction(updateKoinoniaPodcastPlayer);
  bindOrthodoxRadio();
}
function renderPodcastEpisodeVideo(episode) {
  const controls = koinoniaPodcastState.videoControls;
  if (!controls) return;
  const isPodcast = isPodcastEpisode(episode);
  controls.setEpisode(isPodcast ? (episode.video ?? null) : null, episode.title);
  if (isPodcast && episode.video === void 0 && episode.xmlUrl) {
    void resolveKoinoniaProgressEpisode({ feedUrl: episode.xmlUrl, episodeKey: episode.episodeKey })
      .then((refreshed) => {
        episode.video = refreshed.video ?? null;
        if (koinoniaPodcastState.currentEpisode === episode) controls.setEpisode(episode.video, episode.title);
      })
      .catch(() => {});
  }
}
function renderKoinoniaNowPlaying(episode) {
  const show = episode.show || 'Orthodox Podcast';
  const artwork = episode.image || '/listen/images/app/icon-192.png';
  const live = Boolean(episode.live);
  const player = document.getElementById('koinoniaPodcastPlayer');
  player.classList.toggle('is-live', live);
  document.getElementById('podcastUpNext').hidden = !isPodcastEpisode(episode);
  player.querySelectorAll('[data-episode-only]').forEach((control) => {
    control.hidden = live;
    if (control instanceof HTMLOptionElement) control.disabled = live;
  });
  document.getElementById('koinoniaNowPlayingHeading').textContent = live ? 'Live Radio' : 'Now Playing';
  document.getElementById('koinoniaPodcastShare')?.setAttribute('aria-label', live ? 'Share station' : 'Share episode');
  const stationLink = document.getElementById('koinoniaRadioStationLink');
  document.getElementById('podcastMiniLive').hidden = !live;
  stationLink.hidden = !live;
  if (live) stationLink.href = podcastPublisherUrl(episode);
  setPodcastPlayerTitle('koinoniaPodcastPlayerTitle', episode.title);
  setPodcastPlayerTitle('koinoniaPodcastFullTitle', episode.title);
  renderPodcastEpisodeVideo(episode);
  document.getElementById('koinoniaPodcastDetailsTitle').textContent = episode.title;
  document.getElementById('koinoniaRadioNowPlaying').hidden = true;
  setPodcastPlayerTitle('koinoniaRadioProgramTitle', '');
  for (const id of ['koinoniaPodcastPlayerShow', 'koinoniaPodcastFullShow', 'koinoniaPodcastNotesShow']) {
    document.getElementById(id).textContent = show;
  }
  for (const id of ['koinoniaPodcastPlayerImage', 'koinoniaPodcastFullImage', 'koinoniaPodcastBackdropImage']) {
    const image = document.getElementById(id);
    image.src = artwork;
    image.alt = id === 'koinoniaPodcastBackdropImage' ? '' : `${show} artwork`;
  }
  const description = episode.description?.trim() || 'No episode notes were provided.';
  document.getElementById('koinoniaPodcastPlayerDescription').replaceChildren(
    ...description.split(/\n\s*\n/).map((text) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      return paragraph;
    })
  );
  for (const id of ['koinoniaPodcastNotesPublisher', 'koinoniaPodcastOriginalLink']) {
    const link = document.getElementById(id);
    const href = podcastPublisherUrl(episode);
    link.hidden = !href;
    if (href) link.href = href;
    else link.removeAttribute('href');
  }
  document.getElementById('koinoniaPodcastDetailsDrawer').scrollTop = 0;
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
async function readOrthodoxRadioProgram(station, metadataUrl) {
  const response = await fetch(metadataUrl, {
    cache: 'no-cache',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5e3),
  });
  if (!response.ok) return '';
  if (station === 'ancient-faith') {
    const playlist = new DOMParser().parseFromString(await response.text(), 'application/xml');
    return playlist.querySelector('track title')?.textContent?.trim() || '';
  }
  const data = await response.json();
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
    document.getElementById('koinoniaPodcastPlayerShow').textContent = title
      ? episode.title
      : episode.show || 'Orthodox Radio';
    panel.hidden = !title;
    polling.timer = window.setTimeout(() => void refresh(), 3e4);
  };
  void refresh();
}
function radioStreamKey(station, index) {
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
    const button = event.target.closest('[data-radio-stream]');
    if (!button) return;
    const key = button.dataset.radioStream;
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
function updateOrthodoxRadio(audio) {
  const current = koinoniaPodcastState.currentEpisode;
  if (!current?.live && !document.querySelector('[data-radio-stream][aria-pressed="true"]')) return;
  document.querySelectorAll('[data-radio-stream]').forEach((button) => {
    const playing = !audio.paused && !audio.error && current?.episodeKey === button.dataset.radioStream;
    if (button.getAttribute('aria-pressed') === String(playing)) return;
    button.setAttribute('aria-pressed', String(playing));
    button.querySelector('svg').outerHTML = koinoniaIcon(playing ? 'pause' : 'play');
  });
}
function setKoinoniaPlaybackNotice(message) {
  document.querySelectorAll('[data-podcast-playback-notice]').forEach((notice) => {
    if (notice.textContent !== message) notice.textContent = message;
    notice.hidden = !message;
  });
}
function updateKoinoniaSliderProgress(slider, position, duration) {
  const percent = duration ? Math.max(0, Math.min(100, (position / duration) * 100)) : 0;
  slider.style.setProperty('--podcast-progress', `${percent}%`);
  slider.setAttribute(
    'aria-valuetext',
    duration ? `${podcastTime(position)} of ${podcastTime(duration)}` : 'Duration unavailable'
  );
}
function previewKoinoniaPodcastSeek(slider, media) {
  if (!Number.isFinite(media.duration)) return;
  slider.dataset.scrubbing = 'true';
  updateKoinoniaSliderProgress(slider, (Number(slider.value) / 1e3) * media.duration, media.duration);
  updateKoinoniaPodcastPlayer();
}
function updateKoinoniaPodcastPlayer() {
  const audio = document.getElementById('koinoniaPodcastAudio');
  const progress = document.getElementById('koinoniaPodcastProgress');
  const time = document.getElementById('koinoniaPodcastTime');
  const toggle = document.getElementById('koinoniaPodcastPlayToggle');
  const fullToggle = document.getElementById('koinoniaPodcastFullPlayToggle');
  const fullProgress = document.getElementById('koinoniaPodcastFullProgress');
  if (!audio || !progress || !time || !toggle) return;
  const media = koinoniaPodcastState.videoControls?.activeVideo ?? audio;
  const live = Boolean(koinoniaPodcastState.currentEpisode?.live);
  const duration = !live && Number.isFinite(media.duration) ? media.duration : 0;
  updateOrthodoxRadio(audio);
  const preview = (slider) => (slider?.dataset.scrubbing ? (Number(slider.value) / 1e3) * duration : media.currentTime);
  for (const slider of [progress, fullProgress]) {
    if (!slider) continue;
    slider.disabled = duration <= 0;
    if (slider.dataset.scrubbing) continue;
    slider.value = duration ? String(Math.round((media.currentTime / duration) * 1e3)) : '0';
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
  } catch {}
}
function setAudioLibraryMode(mode = 'parish') {
  const selected = mode === 'podcasts' || mode === 'radio' ? mode : 'parish';
  document.querySelectorAll('[data-audio-library-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.audioLibraryPane !== selected;
  });
  document.querySelectorAll('[data-audio-library-mode]').forEach((button) => {
    const active = button.dataset.audioLibraryMode === selected;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (selected === 'podcasts') {
    void loadKoinoniaPodcastSubscriptions().then(() => loadKoinoniaPodcastLatest());
    if (!koinoniaPodcastState.hasSearched) void runKoinoniaPodcastSearch('Orthodox');
  }
}
function setKoinoniaPodcastLibraryView(view = 'latest') {
  const selected = ['latest', 'subscriptions', 'discover', 'queue', 'downloads'].includes(view) ? view : 'latest';
  const focused = document.activeElement;
  document.querySelectorAll('[data-podcast-library-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.podcastLibraryPane !== selected;
  });
  document.querySelectorAll('[data-podcast-library-view]').forEach((button) => {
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
function updateKoinoniaMediaSession(episode, artwork) {
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: episode.title,
        artist: 'AGAPAY Audio',
        album: episode.show || 'Koinonia Audio Library',
        artwork: [{ src: new URL(artwork, window.location.href).href, sizes: '192x192' }],
      });
      if (episode.live) navigator.mediaSession.setPositionState?.();
    } catch {}
  }
}
function encodePodcastDownloadHeader(value, maxLength = 2e3) {
  return encodeURIComponent(String(value || '').slice(0, maxLength));
}
function decodePodcastDownloadHeader(value) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    return '';
  }
}
function downloadedKoinoniaEpisode(response, request) {
  const read = (name) => decodePodcastDownloadHeader(response.headers.get(name));
  return {
    episodeKey: read('X-AGAPAY-Episode-Key') || new URL(request.url).searchParams.get('episode'),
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
