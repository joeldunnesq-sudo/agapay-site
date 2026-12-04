// Generated from src/browser/myagapay/podcast-video.ts by npm run build:browser. Do not edit.
function podcastNearEnd(position, duration) {
  return duration > 0 && Math.round(position) >= Math.max(0, Math.round(duration) - 5);
}
function readPodcastAudioCheckpoint(episode, { completed = false, allowStart = false } = {}) {
  const audio = document.getElementById('koinoniaPodcastAudio');
  if (!audio?.src || !episode || episode.live || episode.trackProgress === false) return null;
  if (!allowStart && !completed && audio.currentTime < 1) return null;
  const duration = Number.isFinite(audio.duration) ? audio.duration : Number(episode.durationSeconds || 0);
  return {
    episodeKey: episode.episodeKey,
    feedUrl: episode.xmlUrl,
    showTitle: episode.show || 'Orthodox Podcast',
    episodeTitle: episode.title || 'Untitled episode',
    positionSeconds: completed ? Math.max(audio.currentTime, duration) : audio.currentTime,
    durationSeconds: duration || null,
    updatedAt: /* @__PURE__ */ new Date().toISOString(),
    completed: completed || podcastNearEnd(audio.currentTime, duration),
  };
}
function podcastCheckpointDue(lastSaved) {
  return performance.now() - lastSaved >= 2e3;
}
function podcastCheckpointStorageKey(mode) {
  try {
    const session = window.AGAPAYDonorSession?.session();
    const email = session?.email.trim().toLowerCase();
    return session?.token && email ? `agapay:podcast-progress:v1:${mode}:${email}` : '';
  } catch {
    return '';
  }
}
function readPodcastCheckpoints(key) {
  if (!key) return [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    const items = Array.isArray(saved) ? saved : [];
    return items.filter((item) => {
      if (item === null || typeof item !== 'object') return false;
      return (
        'episodeKey' in item &&
        typeof item.episodeKey === 'string' &&
        'positionSeconds' in item &&
        Number.isFinite(item.positionSeconds) &&
        'updatedAt' in item &&
        typeof item.updatedAt === 'string'
      );
    });
  } catch {
    return [];
  }
}
function updatePodcastCheckpoint(key, checkpoint, acknowledged = false) {
  if (!key) return;
  try {
    const items = readPodcastCheckpoints(key);
    const current = items.find((item) => item.episodeKey === checkpoint.episodeKey);
    if (
      acknowledged &&
      (!current ||
        current.updatedAt !== checkpoint.updatedAt ||
        current.positionSeconds !== checkpoint.positionSeconds ||
        current.completed !== checkpoint.completed)
    ) {
      return;
    }
    const remaining = items.filter((item) => item.episodeKey !== checkpoint.episodeKey);
    if (!acknowledged) remaining.unshift(checkpoint);
    localStorage.setItem(key, JSON.stringify(remaining.slice(0, 50)));
  } catch {}
}
function podcastCheckpointTime(value) {
  const timestamp = value?.includes(' ') ? value.replace(' ', 'T') + 'Z' : value;
  return Date.parse(timestamp || '') || 0;
}
function mergePodcastCheckpoints(items) {
  const saved = new Map(items.map((item) => [item.episodeKey, item]));
  for (const item of readPodcastCheckpoints(podcastCheckpointStorageKey('audio'))) {
    if (podcastCheckpointTime(item.updatedAt) < podcastCheckpointTime(saved.get(item.episodeKey)?.updatedAt)) continue;
    if (item.completed) saved.delete(item.episodeKey);
    else saved.set(item.episodeKey, item);
  }
  return [...saved.values()].sort((a, b) => podcastCheckpointTime(b.updatedAt) - podcastCheckpointTime(a.updatedAt));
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
  let lastVideoCheckpoint = 0;
  const saveVideoPosition = () => {
    if (!source || pane.hidden || video.hidden || !video.readyState) return;
    updatePodcastCheckpoint(podcastCheckpointStorageKey('video'), {
      episodeKey: source.episodeKey,
      positionSeconds: video.ended ? 0 : video.currentTime,
      updatedAt: /* @__PURE__ */ new Date().toISOString(),
    });
    lastVideoCheckpoint = performance.now();
  };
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
    saveVideoPosition();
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
  video.addEventListener('loadedmetadata', () => {
    const saved = readPodcastCheckpoints(podcastCheckpointStorageKey('video')).find(
      (item) => item.episodeKey === source?.episodeKey
    );
    if (saved && saved.positionSeconds > 0 && saved.positionSeconds < video.duration) {
      video.currentTime = saved.positionSeconds;
    }
  });
  video.addEventListener('timeupdate', () => {
    if (!video.paused && podcastCheckpointDue(lastVideoCheckpoint)) saveVideoPosition();
  });
  for (const event of ['pause', 'seeked', 'ended']) video.addEventListener(event, saveVideoPosition);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveVideoPosition();
  });
  window.addEventListener('pagehide', saveVideoPosition);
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
    setEpisode(episodeVideo, title, episodeKey) {
      showAudio();
      const url = podcastVideoUrl(episodeVideo?.url, location.href);
      const embed = url ? podcastVideoEmbed(url) : null;
      source = url && (episodeVideo?.kind === 'media' || embed) ? { url, embed, title, episodeKey } : null;
      toggle.hidden = !source;
      mediaSlot.classList.toggle('has-video', Boolean(source));
    },
    minimize() {
      if (pane.hidden) return;
      if (video.hidden) showAudio();
      else exitFullscreen();
    },
    showAudio,
  };
}
