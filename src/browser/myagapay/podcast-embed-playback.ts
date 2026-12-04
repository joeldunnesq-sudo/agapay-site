type PodcastMedia = Pick<
  HTMLMediaElement,
  'src' | 'paused' | 'ended' | 'duration' | 'currentTime' | 'playbackRate' | 'play' | 'pause'
>;
type PodcastMediaEvent = 'play' | 'pause' | 'timeupdate' | 'seeked' | 'ended' | 'refresh';
type PodcastEmbedProvider = 'YouTube' | 'Vimeo';

type PodcastYouTubePlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};
type PodcastYouTubeEvent = { target: PodcastYouTubePlayer; data: number };
type PodcastVimeoPlayer = {
  play(): Promise<void>;
  pause(): Promise<void>;
  ready(): Promise<void>;
  getDuration(): Promise<number>;
  getPaused(): Promise<boolean>;
  setCurrentTime(seconds: number): Promise<number>;
  setPlaybackRate(rate: number): Promise<number>;
  on(event: string, callback: (data: { seconds: number; duration: number }) => void): void;
  destroy(): Promise<void>;
};
type PodcastEmbedWindow = Window & {
  onYouTubeIframeAPIReady?: () => void;
  YT?: {
    Player: new (
      frame: HTMLIFrameElement,
      options: {
        events: Record<string, (event: PodcastYouTubeEvent) => void>;
      }
    ) => PodcastYouTubePlayer;
  };
  Vimeo?: { Player: new (frame: HTMLIFrameElement) => PodcastVimeoPlayer };
};

function createPodcastEmbedLoader() {
  const providers = window as PodcastEmbedWindow;
  const libraries = new Map<PodcastEmbedProvider, Promise<void>>();
  return (provider: PodcastEmbedProvider) => {
    const youtube = provider === 'YouTube';
    if ((youtube ? providers.YT : providers.Vimeo)?.Player) return Promise.resolve();
    const pending = libraries.get(provider);
    if (pending) return pending;
    const loading = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      const previous = providers.onYouTubeIframeAPIReady;
      const finish = (loaded: boolean) => {
        window.clearTimeout(timeout);
        if (youtube && providers.onYouTubeIframeAPIReady === onYouTubeReady)
          providers.onYouTubeIframeAPIReady = previous;
        if (loaded) resolve();
        else {
          script.remove();
          libraries.delete(provider);
          reject(new Error(provider + ' player unavailable'));
        }
      };
      const onYouTubeReady = () => {
        finish(true);
        previous?.();
      };
      const timeout = window.setTimeout(() => finish(false), 12000);
      if (youtube) providers.onYouTubeIframeAPIReady = onYouTubeReady;
      else script.onload = () => finish(true);
      script.onerror = () => finish(false);
      script.src = youtube ? 'https://www.youtube.com/iframe_api' : 'https://player.vimeo.com/api/player.js';
      document.head.append(script);
    });
    libraries.set(provider, loading);
    return loading;
  };
}

function mountPodcastEmbed(
  frame: HTMLIFrameElement,
  load: ReturnType<typeof createPodcastEmbedLoader>,
  embed: { url: string; label: PodcastEmbedProvider },
  initial: { position: number; playing: boolean; duration: number; rate: number },
  onEvent: (event: PodcastMediaEvent) => void,
  onError: () => void
): PodcastMedia & { dispose(): void } {
  const url = new URL(embed.url);
  const providers = window as PodcastEmbedWindow;
  url.searchParams.set('autoplay', initial.playing ? '1' : '0');
  const start = Math.floor(initial.position);
  const isYouTube = embed.label === 'YouTube';
  if (isYouTube) {
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', location.origin);
    if (start > 0) url.searchParams.set('start', String(start));
  } else if (start > 0) {
    url.hash = 't=' + start + 's';
  }
  frame.src = url.href;

  let position = initial.position;
  let duration = initial.duration;
  let rate = initial.rate;
  let paused = !initial.playing;
  let ended = false;
  let disposed = false;
  let pendingSeek: number | undefined;
  let seekDeadline = 0;
  let youtube: PodcastYouTubePlayer | undefined;
  let vimeo: PodcastVimeoPlayer | undefined;
  let poll = 0;
  let ready = false;
  let vimeoStarted = false;
  const readinessTimeout = window.setTimeout(() => {
    if (!ready) failure();
  }, 15000);

  function updateState(nextPaused: boolean, nextEnded = false) {
    if (disposed) return;
    const event = nextEnded && !ended ? 'ended' : nextPaused !== paused ? (nextPaused ? 'pause' : 'play') : 'refresh';
    paused = nextPaused;
    ended = nextEnded;
    onEvent(event);
  }

  function readYouTubePosition(state = youtube?.getPlayerState()) {
    if (!youtube || !ready || (state !== 0 && state !== 1 && state !== 2)) return;
    const seconds = youtube.getCurrentTime();
    if (!Number.isFinite(seconds)) return;
    if (pendingSeek !== undefined && Math.abs(seconds - pendingSeek) > 2 && performance.now() < seekDeadline) return;
    pendingSeek = undefined;
    position = seconds;
  }

  function syncYouTube() {
    if (!youtube || disposed || !ready) return;
    duration = youtube.getDuration() || duration;
    readYouTubePosition();
    onEvent('timeupdate');
  }

  function seekYouTube(seconds: number) {
    if (!youtube) return;
    seekDeadline = performance.now() + 2500;
    if (paused && youtube.getPlayerState() !== 2) {
      youtube.cueVideoById({ videoId: url.pathname.split('/').pop()!, startSeconds: seconds });
      youtube.setPlaybackRate(rate);
    } else {
      youtube.seekTo(seconds, true);
    }
  }

  function seekVimeo() {
    if (!vimeo || pendingSeek === undefined || !vimeoStarted) return;
    const target = pendingSeek;
    void vimeo
      .setCurrentTime(target)
      .then((seconds) => {
        if (disposed || pendingSeek !== target) return;
        pendingSeek = undefined;
        position = seconds;
        onEvent('seeked');
      })
      .catch(() => {
        if (pendingSeek === target) pendingSeek = undefined;
      });
  }

  const failure = () => {
    if (disposed) return;
    window.clearTimeout(readinessTimeout);
    updateState(true);
    onError();
  };
  if (isYouTube) {
    void load(embed.label)
      .then(() => {
        if (disposed) return;
        youtube = new providers.YT!.Player(frame, {
          events: {
            onReady: () => {
              if (disposed || !youtube) return;
              ready = true;
              window.clearTimeout(readinessTimeout);
              if (pendingSeek !== undefined) seekYouTube(pendingSeek);
              youtube.setPlaybackRate(rate);
              if (!paused) youtube.playVideo();
              else if (initial.playing) youtube.pauseVideo();
              poll = window.setInterval(syncYouTube, 250);
              syncYouTube();
            },
            onStateChange: ({ data }) => {
              if (disposed) return;
              syncYouTube();
              if (data === 1) updateState(false);
              else if (data === 0 || data === 2) updateState(true, data === 0);
            },
            onAutoplayBlocked: () => updateState(true),
            onError: failure,
          },
        });
      })
      .catch(failure);
  } else {
    void load(embed.label)
      .then(async () => {
        if (disposed) return;
        const player = new providers.Vimeo!.Player(frame);
        vimeo = player;
        const tick =
          (event: PodcastMediaEvent) =>
          ({ seconds, duration: length }: { seconds: number; duration: number }) => {
            if (disposed) return;
            duration = length || duration;
            if (Number.isFinite(seconds) && pendingSeek === undefined) position = seconds;
            onEvent(event);
          };
        player.on('timeupdate', tick('timeupdate'));
        player.on('seeked', tick('seeked'));
        player.on('play', () => {
          vimeoStarted = true;
          updateState(false);
          seekVimeo();
        });
        player.on('pause', () => updateState(true));
        player.on('ended', () => updateState(true, true));
        player.on('error', failure);
        await player.ready();
        if (disposed) return;
        ready = true;
        window.clearTimeout(readinessTimeout);
        void player
          .getDuration()
          .then((length) => {
            if (disposed) return;
            duration = length || duration;
            onEvent('refresh');
          })
          .catch(() => {});
        void player.setPlaybackRate(rate).catch(() => {});
        if (!paused) await player.play().catch(() => updateState(true));
        else if (initial.playing && !(await player.getPaused()) && !disposed) await player.pause();
      })
      .catch(failure);
  }

  return {
    src: url.href,
    get currentTime() {
      readYouTubePosition();
      return position;
    },
    set currentTime(seconds) {
      position = seconds;
      pendingSeek = seconds;
      if (ready && youtube) seekYouTube(seconds);
      if (ready && vimeo) seekVimeo();
      onEvent('seeked');
    },
    get duration() {
      return duration;
    },
    get paused() {
      return paused;
    },
    get ended() {
      return ended;
    },
    get playbackRate() {
      return rate;
    },
    set playbackRate(value) {
      rate = value;
      if (ready) {
        youtube?.setPlaybackRate(value);
        void vimeo?.setPlaybackRate(value).catch(() => {});
      }
      onEvent('refresh');
    },
    async play() {
      updateState(false);
      if (!ready) return;
      youtube?.playVideo();
      await vimeo?.play().catch(() => updateState(true));
    },
    pause() {
      updateState(true);
      if (!ready) return;
      youtube?.pauseVideo();
      void vimeo?.pause().catch(() => {});
    },
    dispose() {
      disposed = true;
      window.clearTimeout(readinessTimeout);
      window.clearInterval(poll);
      youtube?.destroy();
      void vimeo?.destroy().catch(() => {});
    },
  };
}
