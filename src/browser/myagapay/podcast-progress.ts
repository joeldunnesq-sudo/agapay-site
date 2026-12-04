type PodcastCheckpoint = import('./teaching-contracts.js').TeachingProgress & { completed?: boolean };
type PodcastCheckpointEpisode = import('./teaching-contracts.js').TeachingEpisode;

function podcastNearEnd(position: number, duration: number) {
  return duration > 0 && Math.round(position) >= Math.max(0, Math.round(duration) - 5);
}

function readPodcastPlaybackCheckpoint(
  episode: PodcastCheckpointEpisode | null,
  media: PodcastMedia | null,
  { completed = false, allowStart = false }: { completed?: boolean; allowStart?: boolean } = {}
): PodcastCheckpoint | null {
  if (!media?.src || !episode || episode.live || episode.trackProgress === false) return null;
  const position = media.currentTime;
  if (!allowStart && !completed && position < 1) return null;
  const duration = Number.isFinite(media.duration) ? media.duration : Number(episode.durationSeconds || 0);
  return {
    episodeKey: episode.episodeKey,
    feedUrl: episode.xmlUrl,
    showTitle: episode.show || 'Orthodox Podcast',
    episodeTitle: episode.title || 'Untitled episode',
    positionSeconds: completed ? Math.max(position, duration) : position,
    durationSeconds: duration || null,
    updatedAt: new Date().toISOString(),
    completed: completed || podcastNearEnd(position, duration),
  };
}

function podcastCheckpointDue(lastSaved: number) {
  return performance.now() - lastSaved >= 2000;
}

function createPodcastProgressEvents({
  currentVideo,
  currentEpisode,
  start,
  stop,
  finish,
  save,
  update,
}: {
  currentVideo: () => PodcastMedia | null | undefined;
  currentEpisode: () => PodcastCheckpointEpisode | null;
  start: () => void;
  stop: () => void;
  finish: () => Promise<void>;
  save: (options?: { allowStart?: boolean }) => Promise<void>;
  update: () => void;
}) {
  let lastCheckpoint = 0;

  function checkpoint(media: PodcastMedia) {
    if (media.paused || !podcastCheckpointDue(lastCheckpoint)) return;
    const state = readPodcastPlaybackCheckpoint(currentEpisode(), media);
    if (!state) return;
    updatePodcastCheckpoint(podcastCheckpointStorageKey('audio'), state);
    lastCheckpoint = performance.now();
  }

  function videoEvent(event: PodcastMediaEvent) {
    const media = currentVideo();
    if (!media) return;
    if (event === 'play') start();
    if (event === 'pause') {
      stop();
      if (!media.ended) void save();
    }
    if (event === 'seeked') void save({ allowStart: true });
    if (event === 'timeupdate') checkpoint(media);
    if (event === 'ended') void finish();
    update();
  }

  return { checkpoint, videoEvent };
}

function podcastCheckpointStorageKey(mode: 'audio' | 'video') {
  try {
    const session = window.AGAPAYDonorSession?.session();
    const email = session?.email.trim().toLowerCase();
    return session?.token && email ? `agapay:podcast-progress:v1:${mode}:${email}` : '';
  } catch {
    return '';
  }
}

function readPodcastCheckpoints(key: string): PodcastCheckpoint[] {
  if (!key) return [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    const items: unknown[] = Array.isArray(saved) ? saved : [];
    return items.filter((item): item is PodcastCheckpoint => {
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

function updatePodcastCheckpoint(key: string, checkpoint: PodcastCheckpoint, acknowledged = false) {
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
    if (acknowledged) {
      const legacyKey = podcastCheckpointStorageKey('video');
      const legacy = readPodcastCheckpoints(legacyKey);
      const otherEpisodes = legacy.filter((item) => item.episodeKey !== checkpoint.episodeKey);
      if (legacy.length !== otherEpisodes.length) localStorage.setItem(legacyKey, JSON.stringify(otherEpisodes));
    }
  } catch {
    // Server-side saves can continue if this device cannot write to storage.
  }
}

function podcastCheckpointTime(value?: string) {
  // The server stores UTC timestamps in SQLite's date-time format.
  const timestamp = value?.includes(' ') ? value.replace(' ', 'T') + 'Z' : value;
  return Date.parse(timestamp || '') || 0;
}

function podcastResumePosition(episodeKey: string, saved?: PodcastCheckpoint) {
  const previousVideo = readPodcastCheckpoints(podcastCheckpointStorageKey('video')).find(
    (item) => item.episodeKey === episodeKey
  );
  // Versions with separate video progress saved it only on this device.
  if (previousVideo && podcastCheckpointTime(previousVideo.updatedAt) > podcastCheckpointTime(saved?.updatedAt))
    return previousVideo.positionSeconds;
  return saved?.positionSeconds || 0;
}

function mergePodcastCheckpoints(items: PodcastCheckpoint[]) {
  const saved = new Map(items.map((item) => [item.episodeKey, item]));
  for (const item of readPodcastCheckpoints(podcastCheckpointStorageKey('audio'))) {
    if (podcastCheckpointTime(item.updatedAt) < podcastCheckpointTime(saved.get(item.episodeKey)?.updatedAt)) continue;
    if (item.completed) saved.delete(item.episodeKey);
    else saved.set(item.episodeKey, item);
  }
  return [...saved.values()].sort((a, b) => podcastCheckpointTime(b.updatedAt) - podcastCheckpointTime(a.updatedAt));
}
