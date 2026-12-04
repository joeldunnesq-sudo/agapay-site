type YoutubePodcastEpisode = import('./teaching-contracts.js').TeachingEpisode;
type YoutubePodcastVideo = import('./teaching-contracts.js').TeachingEpisodeVideo;

function podcastYoutubeChannelId(value: string) {
  const url = podcastVideoUrl(value, location.href);
  if (url?.protocol !== 'https:' || !['youtube.com', 'www.youtube.com'].includes(url.hostname)) return '';
  return /^\/channel\/(UC[\w-]{22})\/?$/.exec(url.pathname)?.[1] || '';
}

function defaultPodcastYoutubeChannel(episode: YoutubePodcastEpisode) {
  if (episode.youtubeChannel && /^UC[\w-]{22}$/.test(episode.youtubeChannel)) return episode.youtubeChannel;
  const feed = podcastVideoUrl(episode.xmlUrl, location.href);
  const feedPath = feed?.pathname.replace(/\/$/, '');
  if (feed?.hostname === 'feeds.megaphone.fm' && feedPath === '/thispastweekend') return 'UC5AQEUAwCh1sGDvkQtkDWUQ';
  if (feed?.hostname === 'audioboom.com' && feedPath === '/channels/5093219.rss') return 'UC4woSp8ITBoYDmjkukhEhxg';
  if (feed?.hostname === 'anchor.fm' && feedPath === '/s/114dd2538/podcast/rss') return 'UCtCTSf3UwRU14nYWr_xm-dQ';
  return '';
}

function podcastYoutubeVideoFromNotes(description: string, feedUrl: string): YoutubePodcastVideo | null {
  // Only use links identified by the publisher as the corresponding video.
  const labeledLink = /(?:^|\n)[ \t]*(?:youtube version|original video):[ \t]*(?:\n[ \t]*)?(https:\/\/[^\s<>"']+)/gi;
  const videos = new Set<string>();
  for (const match of description.matchAll(labeledLink)) {
    const url = podcastVideoUrl(match[1], feedUrl);
    if (url && podcastVideoEmbed(url)?.label === 'YouTube') videos.add(url.href);
  }
  const [url] = videos;
  return videos.size === 1 ? { url, kind: 'external' } : null;
}

function podcastYoutubeTitle(title: string, show: string) {
  const normalize = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const episode = title.replace(/^\s*(?:episode\s*|ep\.?\s*|#\s*)?\d+\s*[-–:]\s*/i, '').replace(/#\s*\d+\b/g, '');
  const normalizedTitle = normalize(episode);
  const normalizedShow = normalize(show);
  if (normalizedShow && normalizedTitle.endsWith(' ' + normalizedShow)) {
    return normalizedTitle.slice(0, -normalizedShow.length).trimEnd();
  }
  return normalizedTitle;
}

function matchPodcastYoutubeVideo(
  xml: string,
  channelId: string,
  episode: YoutubePodcastEpisode
): YoutubePodcastVideo | null {
  const feed = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  const atom = 'http://www.w3.org/2005/Atom';
  const youtube = 'http://www.youtube.com/xml/schemas/2015';
  if (feed.localName !== 'feed' || feed.namespaceURI !== atom) return null;
  const episodeTitle = podcastYoutubeTitle(episode.title, episode.show || '');
  const episodeNumber = /^\d+$/.test(episode.episodeNumber || '')
    ? episode.episodeNumber
    : /^\s*(?:#\s*|(?:ep\.?|episode)\s*)?(\d+)\s*[-–:]/i.exec(episode.title)?.[1];
  const published = Date.parse(episode.date || '');
  if (!episodeTitle || (!episodeNumber && !Number.isFinite(published))) return null;

  const matches = new Set<string>();
  for (const entry of feed.getElementsByTagNameNS(atom, 'entry')) {
    if (entry.getElementsByTagNameNS(youtube, 'channelId')[0]?.textContent?.trim() !== channelId) continue;
    const title = entry.getElementsByTagNameNS(atom, 'title')[0]?.textContent || '';
    const videoNumber = /#\s*(\d+)\s*$/.exec(title)?.[1];
    if (episodeNumber && videoNumber && videoNumber !== episodeNumber) continue;
    const uploaded = Date.parse(entry.getElementsByTagNameNS(atom, 'published')[0]?.textContent || '');
    if (Number.isFinite(published) && !(Math.abs(uploaded - published) <= 14 * 86_400_000)) continue;
    if (!Number.isFinite(published) && videoNumber !== episodeNumber) continue;
    if (podcastYoutubeTitle(title, episode.show || '') !== episodeTitle) continue;
    const videoId = entry.getElementsByTagNameNS(youtube, 'videoId')[0]?.textContent?.trim() || '';
    if (/^[\w-]{11}$/.test(videoId)) matches.add(videoId);
  }
  const [videoId] = matches;
  return matches.size === 1 ? { url: 'https://www.youtube.com/watch?v=' + videoId, kind: 'external' } : null;
}

function bindPodcastYoutubeMatching(
  currentEpisode: () => YoutubePodcastEpisode | null,
  refreshVideo: (episode: YoutubePodcastEpisode) => void,
  closeActions: () => void
) {
  const action = document.getElementById('koinoniaPodcastYoutubeAction') as HTMLButtonElement | null;
  const dialog = document.getElementById('koinoniaPodcastYoutubeDialog') as HTMLDialogElement | null;
  const form = dialog?.querySelector('form');
  const input = form?.querySelector('input');
  const message = form?.querySelector('[role="status"]');
  let editingEpisode: YoutubePodcastEpisode | null = null;

  function storageKey(episode: YoutubePodcastEpisode) {
    const session = window.AGAPAYDonorSession?.session();
    const email = session?.email.trim().toLowerCase();
    return session?.token && email && episode.xmlUrl
      ? 'agapay:podcast-youtube-channel:v1:' + email + ':' + episode.xmlUrl
      : '';
  }

  function channelForEpisode(episode: YoutubePodcastEpisode) {
    try {
      const key = storageKey(episode);
      const channel = key && localStorage.getItem(key);
      if (channel && /^UC[\w-]{22}$/.test(channel)) return channel;
    } catch {
      // Publisher channels can still be used when device storage is unavailable.
    }
    return defaultPodcastYoutubeChannel(episode);
  }

  action?.addEventListener('click', () => {
    const episode = currentEpisode();
    if (!episode?.xmlUrl || !dialog || !input || !message) return;
    closeActions();
    editingEpisode = episode;
    const channel = channelForEpisode(episode);
    input.value = channel ? 'https://www.youtube.com/channel/' + channel : '';
    input.setCustomValidity('');
    message.textContent = '';
    dialog.showModal();
  });
  input?.addEventListener('input', () => input.setCustomValidity(''));
  dialog?.querySelector('[data-close-youtube-dialog]')?.addEventListener('click', () => dialog.close());
  dialog?.addEventListener('close', () => document.getElementById('koinoniaPodcastActionsToggle')?.focus());
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editingEpisode || !dialog || !input || !message) return;
    const channel = podcastYoutubeChannelId(input.value.trim());
    if (input.value.trim() && !channel) {
      input.setCustomValidity('Enter an official youtube.com/channel/… URL.');
      input.reportValidity();
      return;
    }
    try {
      const key = storageKey(editingEpisode);
      if (!key) throw new Error('No active podcast session');
      if (channel) localStorage.setItem(key, channel);
      else localStorage.removeItem(key);
    } catch {
      message.textContent = 'The channel link couldn’t be saved on this device.';
      return;
    }
    dialog.close();
    if (editingEpisode === currentEpisode()) refreshVideo(editingEpisode);
  });

  return {
    async find(episode: YoutubePodcastEpisode) {
      const channel = channelForEpisode(episode);
      if (!channel) return null;
      try {
        const source = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + channel;
        const response = await fetch('/api/listen/rss?url=' + encodeURIComponent(source), {
          signal: AbortSignal.timeout(7000),
        });
        if (!response.ok) return null;
        const xml = await response.text();
        return channel === channelForEpisode(episode) ? matchPodcastYoutubeVideo(xml, channel, episode) : null;
      } catch {
        return null;
      }
    },
  };
}
