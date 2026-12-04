type PodcastEpisodeVideo = import('./teaching-contracts.js').TeachingEpisodeVideo;
type PodcastVideoEpisode = import('./teaching-contracts.js').TeachingEpisode;

function podcastVideoUrl(value: string | null | undefined, base: string) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    const webUrl = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === location.origin);
    return webUrl && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function isPodcastMp4(url: URL) {
  return /\.mp4$/i.test(url.pathname);
}

function podcastVideoEmbed(url: URL) {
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
      url: `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&playsinline=1`,
      label: 'YouTube' as const,
    };
  }
  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(url.hostname)) {
    const match = /^\/(?:video\/)?(\d+)(?:\/([\w-]+))?\/?$/.exec(url.pathname);
    if (!match) return null;
    const params = new URLSearchParams();
    const hash = url.searchParams.get('h') || match[2];
    if (hash) params.set('h', hash);
    const embed = new URL(`https://player.vimeo.com/video/${match[1]}`);
    embed.search = params.toString();
    return { url: embed.href, label: 'Vimeo' as const };
  }
  return null;
}

function parsePodcastEpisodeVideo(
  item: Element,
  feedUrl: string,
  episodeLink: string,
  description: string
): PodcastEpisodeVideo | null {
  const media = (element: Element, locationAttribute: string) =>
    podcastVideoUrl(element.getAttribute(locationAttribute), feedUrl);
  const playableVideo = (element: Element) => /^video\//i.test(element.getAttribute('type')?.trim() || '');

  for (const enclosure of item.querySelectorAll(':scope > enclosure')) {
    const url = media(enclosure, 'url');
    if (!url) continue;
    // Some video feeds use the MP3 MIME type even when the enclosure is an MP4.
    const mislabeledMp4 =
      isPodcastMp4(url) && /^audio\/mpeg(?:\s*;|$)/i.test(enclosure.getAttribute('type')?.trim() || '');
    if (playableVideo(enclosure) || mislabeledMp4) return { url: url.href, kind: 'media' };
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
  if (permalink && podcastVideoEmbed(permalink)) return { url: permalink.href, kind: 'external' };
  return podcastYoutubeVideoFromNotes(description, feedUrl);
}

function bindPodcastVideoCast(video: HTMLVideoElement, button: HTMLButtonElement, status: HTMLElement) {
  const appleVideo = video as HTMLVideoElement & {
    webkitShowPlaybackTargetPicker?: () => void;
    webkitCurrentPlaybackTargetIsWireless?: boolean;
  };
  const airPlayPicker = appleVideo.webkitShowPlaybackTargetPicker;
  const remote = airPlayPicker ? undefined : video.remote;
  let active = false;
  let available = false;
  let watchId: number | undefined;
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
  const onAirPlayAvailability = (event: Event) => {
    available = (event as Event & { availability?: string }).availability === 'available';
    sync();
  };
  const stop = () => {
    generation++;
    active = available = false;
    video.removeEventListener('webkitplaybacktargetavailabilitychanged', onAirPlayAvailability);
    video.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', sync);
    if (watchId !== undefined) void remote?.cancelWatchAvailability(watchId).catch(() => {});
    watchId = undefined;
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

  for (const event of ['connecting', 'connect', 'disconnect'] as const) remote?.addEventListener(event, sync);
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

function bindPodcastVideoAction({
  updatePlayback,
  onMediaEvent,
  currentEpisode,
  loadEpisode,
  closeActions,
}: {
  updatePlayback: () => void;
  onMediaEvent: (event: PodcastMediaEvent) => void;
  currentEpisode: () => PodcastVideoEpisode | null;
  loadEpisode: (saved: { feedUrl: string; episodeKey: string }) => Promise<PodcastVideoEpisode>;
  closeActions: () => void;
}) {
  const toggle = document.getElementById('koinoniaPodcastVideoSwitch');
  const pane = document.getElementById('koinoniaPodcastVideoPane');
  const audio = document.getElementById('koinoniaPodcastAudio');
  const artwork = document.getElementById('koinoniaPodcastFullImage');
  const mediaSlot = artwork?.parentElement;
  if (!toggle || !pane || !artwork || !mediaSlot || !(audio instanceof HTMLAudioElement)) return;
  const video = pane.querySelector('video')!;
  let frame = pane.querySelector('iframe')!;
  const fullscreen = pane.querySelector<HTMLButtonElement>('[data-podcast-video-fullscreen]')!;
  const fallback = pane.querySelector('a')!;
  const status = pane.querySelector<HTMLElement>('.podcast-video-screen [role="status"]')!;
  const cast = bindPodcastVideoCast(
    video,
    pane.querySelector<HTMLButtonElement>('[data-podcast-video-cast]')!,
    pane.querySelector<HTMLElement>('.podcast-cast-status')!
  );
  let source: { url: URL; embed: ReturnType<typeof podcastVideoEmbed>; title: string } | null = null;
  let embeddedMedia: ReturnType<typeof mountPodcastEmbed> | null = null;
  const loadEmbed = createPodcastEmbedLoader();
  let episodeRequest = 0;
  const youtubeAction = document.getElementById('koinoniaPodcastYoutubeAction');
  const youtube = bindPodcastYoutubeMatching(currentEpisode, setEpisode, closeActions);

  const setSource = (episode: PodcastVideoEpisode | null, video: PodcastEpisodeVideo | null) => {
    const url = podcastVideoUrl(video?.url, location.href);
    const embed = url ? podcastVideoEmbed(url) : null;
    source = url && episode && (video?.kind === 'media' || embed) ? { url, embed, title: episode.title } : null;
    toggle.hidden = !source;
    mediaSlot.classList.toggle('has-video', Boolean(source));
    if (youtubeAction) youtubeAction.hidden = !episode?.xmlUrl || Boolean(episode.video);
  };

  async function resolveVideo(episode: PodcastVideoEpisode, feedUrl: string, request: number) {
    const audioUrl = podcastVideoUrl(episode.audioUrl, feedUrl);
    // Refresh saved metadata that predates video support or MP4 enclosure detection.
    if (episode.video === undefined || (audioUrl && isPodcastMp4(audioUrl))) {
      const refreshed = await loadEpisode({ feedUrl, episodeKey: episode.episodeKey }).catch(() => null);
      if (refreshed) {
        episode.video = refreshed.video ?? null;
        episode.youtubeChannel = refreshed.youtubeChannel;
        episode.episodeNumber = refreshed.episodeNumber;
      }
    }
    if (request !== episodeRequest) return;
    const video = episode.video ?? (await youtube.find(episode));
    if (video && request === episodeRequest) setSource(episode, video);
  }

  function setEpisode(episode: PodcastVideoEpisode | null) {
    const request = ++episodeRequest;
    closeVideo();
    setSource(episode, episode?.video ?? null);
    updatePlayback();
    if (episode?.xmlUrl && !episode.video) void resolveVideo(episode, episode.xmlUrl, request);
  }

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
  const activeMedia = () => (pane.hidden ? null : (embeddedMedia ?? video));
  const closeVideo = () => {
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
    if (embeddedMedia) {
      const replacement = frame.cloneNode(false) as HTMLIFrameElement;
      replacement.removeAttribute('src');
      frame.before(replacement);
      embeddedMedia.dispose();
      embeddedMedia = null;
      frame.remove();
      frame = replacement;
    }
  };
  const showAudio = () => {
    const outgoing = activeMedia();
    if (!outgoing) return;
    const position = outgoing.currentTime;
    const playing = !outgoing.paused && !outgoing.ended;
    closeVideo();
    seekPodcastMedia(audio, position);
    if (playing) void audio.play().catch(() => {});
    updatePlayback();
  };
  const videoError = () => {
    status.textContent = 'This video couldn’t play here.';
    status.hidden = false;
    fallback.hidden = false;
  };

  toggle.addEventListener('click', () => {
    if (!source) return;
    if (!pane.hidden) return showAudio();
    const position = audio.currentTime;
    const playing = !audio.paused && !audio.ended;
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
      embeddedMedia = mountPodcastEmbed(
        frame,
        loadEmbed,
        source.embed,
        { position, playing, duration: audio.duration, rate: audio.playbackRate },
        onMediaEvent,
        videoError
      );
    } else {
      video.src = source.url.href;
      seekPodcastMedia(video, position);
      video.playbackRate = audio.playbackRate;
      cast.start();
      if (playing)
        void video.play().catch(() => {
          if (activeMedia() === video && video.paused) onMediaEvent('pause');
        });
    }
    updatePlayback();
  });
  for (const event of ['play', 'pause', 'timeupdate', 'seeked', 'ended'] as const) {
    video.addEventListener(event, () => {
      if (activeMedia() === video) onMediaEvent(event);
    });
  }
  for (const event of ['durationchange', 'ratechange']) video.addEventListener(event, updatePlayback);
  audio.addEventListener('play', () => {
    if (!pane.hidden) audio.pause();
  });
  video.addEventListener('error', () => {
    if (pane.hidden || video.hidden) return;
    videoError();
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
    const fullscreenVideo = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (!video.hidden && fullscreenVideo.webkitEnterFullscreen) {
      try {
        fullscreenVideo.webkitEnterFullscreen();
        return;
      } catch {
        // Some mobile browsers support only a viewport-filling player until the video is ready.
      }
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
    get activeMedia() {
      return activeMedia();
    },
    setEpisode,
    minimize() {
      if (pane.hidden) return;
      if (video.hidden) showAudio();
      else exitFullscreen();
    },
  };
}

function seekPodcastMedia(media: PodcastMedia, position: number) {
  if (!Number.isFinite(position) || media.currentTime === position) return;
  const limit = Number.isFinite(media.duration) ? media.duration : position;
  media.currentTime = Math.max(0, Math.min(limit, position));
}
