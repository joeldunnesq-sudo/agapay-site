// Generated from src/handlers/parish-video.ts by npm run build:server. Do not edit.
import { getReadContentIds, getReadReceipts, markContentRead } from '../lib/content-reads.js';
import { communicationsEnabledFor } from '../lib/entitlements.js';
import {
  generateSecret,
  hasProductionStore,
  json,
  missingProductionStoreResponse,
  normalizeEmail,
  rateLimit,
} from '../lib/core.js';
import { renderBoundedRichText } from '../lib/rich-text.js';
import { sendParishFeedPush } from '../lib/push-notifications.js';
import { findRegistrationByParishId } from './parish.js';
import { verifiedHouseholdAccess } from './koinonia-access.js';
import { requireCommunicationsAdmin } from './parish-communications.js';
const CONTENT_TYPE = 'video';
const STREAM_API_ROOT = 'https://api.cloudflare.com/client/v4/accounts';
const VIDEO_ALLOWED_TAGS = Object.freeze(['strong', 'em', 'a', 'ul', 'li', 'br']);
const VIDEO_MAX_DURATION_SECONDS = 4 * 60 * 60;
function renderVideoDescription(value) {
  return renderBoundedRichText(value, VIDEO_ALLOWED_TAGS);
}
function videoFromRow(row = {}) {
  return {
    id: row.id || '',
    parishId: row.parish_id || '',
    title: row.title || '',
    description: row.description || '',
    descriptionHtml: renderVideoDescription(row.description || ''),
    streamVideoId: row.stream_video_id || '',
    status: row.status || 'draft',
    pinned: Boolean(row.pinned),
    publishedAt: row.published_at || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}
function youtubeFromRow(row = {}) {
  return {
    id: row.id || '',
    parishId: row.parish_id || '',
    youtubeUrl: row.youtube_url || '',
    title: row.title || '',
    thumbnailUrl: row.thumbnail_url || '',
    pinned: Boolean(row.pinned),
    addedBy: row.added_by || '',
    addedAt: row.added_at || '',
    external: true,
  };
}
function youtubeChannelFromRow(row = {}) {
  const channelId = String(row.channel_id || '');
  return {
    channelId,
    channelUrl: row.channel_url || '',
    channelTitle: row.channel_title || '',
    uploadsPlaylistId: channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : '',
    addedBy: row.added_by || '',
    addedAt: row.added_at || '',
    updatedAt: row.updated_at || '',
  };
}
function validateVideoInput(input = {}, { partial = false } = {}) {
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(input, 'title')) {
    result.title = String(input.title || '')
      .trim()
      .slice(0, 180);
    if (!result.title) throw new Error('Video title is required.');
  }
  if (!partial || Object.prototype.hasOwnProperty.call(input, 'description')) {
    result.description = String(input.description || '')
      .trim()
      .slice(0, 2e4);
  }
  if (!partial || Object.prototype.hasOwnProperty.call(input, 'pinned')) {
    result.pinned = input.pinned ? 1 : 0;
  }
  return result;
}
function streamConfiguration(env) {
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = String(env.CLOUDFLARE_STREAM_API_TOKEN || '').trim();
  if (!accountId || !apiToken) throw new Error('Cloudflare Stream is not configured.');
  return { accountId, apiToken };
}
async function callStreamApi(env, path, init = {}, fetchImpl = fetch) {
  const { accountId, apiToken } = streamConfiguration(env);
  const response = await fetchImpl(`${STREAM_API_ROOT}/${encodeURIComponent(accountId)}/stream${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    const message = payload.errors?.[0]?.message || `Cloudflare Stream request failed (${response.status}).`;
    const error = new Error(message);
    error.status = response.status || 502;
    throw error;
  }
  return payload.result;
}
function streamIsReady(details = {}) {
  return details.readyToStream === true && String(details.status?.state || '').toLowerCase() === 'ready';
}
function allowedOrigins(request, env) {
  const hosts = /* @__PURE__ */ new Set();
  for (const candidate of [request.url, env.AGAPAY_APP_URL, env.AGAPAY_PUBLIC_URL]) {
    try {
      hosts.add(new URL(candidate).hostname);
    } catch {}
  }
  return [...hosts].filter(Boolean);
}
async function createStreamUpload(
  env,
  { request, parishId, createdBy, maxDurationSeconds = VIDEO_MAX_DURATION_SECONDS },
  fetchImpl = fetch
) {
  return callStreamApi(
    env,
    '/direct_upload',
    {
      method: 'POST',
      body: JSON.stringify({
        maxDurationSeconds,
        expiry: new Date(Date.now() + 60 * 60 * 1e3).toISOString(),
        requireSignedURLs: true,
        allowedOrigins: allowedOrigins(request, env),
        creator: String(createdBy || parishId).slice(0, 64),
        meta: { parishId },
        thumbnailTimestampPct: 0.15,
      }),
    },
    fetchImpl
  );
}
async function createVideoDraft(db, { parishId, createdBy, streamVideoId, input }) {
  const fields = validateVideoInput(input);
  const id = generateSecret('video');
  await db
    .prepare(
      `
    INSERT INTO parish_video_posts (id, parish_id, title, description, stream_video_id, status, pinned, created_by)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)
  `
    )
    .bind(id, parishId, fields.title, fields.description, streamVideoId, fields.pinned, createdBy)
    .run();
  return videoFromRow(await db.prepare('SELECT * FROM parish_video_posts WHERE id = ?').bind(id).first());
}
async function updateVideoPost(db, { parishId, videoId, input, streamDetails = null, onPublished }) {
  const current = await db
    .prepare('SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ?')
    .bind(videoId, parishId)
    .first();
  if (!current) return null;
  if (current.status === 'archived') throw new Error('Archived videos cannot be edited.');
  const fields = validateVideoInput(input, { partial: true });
  const requestedStatus = Object.prototype.hasOwnProperty.call(input, 'status')
    ? String(input.status || '').toLowerCase()
    : current.status;
  if (!['draft', 'published'].includes(requestedStatus)) throw new Error('Invalid video status.');
  if (current.status === 'published' && requestedStatus === 'draft')
    throw new Error('Published videos cannot return to draft.');
  if (requestedStatus === 'published' && current.status !== 'published' && !streamIsReady(streamDetails || {})) {
    throw new Error('This video is still processing and cannot be published yet.');
  }
  const publishedAt =
    requestedStatus === 'published' ? current.published_at || /* @__PURE__ */ new Date().toISOString() : null;
  const result = await db
    .prepare(
      `
    UPDATE parish_video_posts SET title = ?, description = ?, pinned = ?, status = ?, published_at = ?, updated_at = datetime('now')
    WHERE id = ? AND parish_id = ? AND status = ?
  `
    )
    .bind(
      fields.title ?? current.title,
      fields.description ?? current.description,
      fields.pinned ?? current.pinned,
      requestedStatus,
      publishedAt,
      videoId,
      parishId,
      current.status
    )
    .run();
  const video = videoFromRow(await db.prepare('SELECT * FROM parish_video_posts WHERE id = ?').bind(videoId).first());
  if (result.meta?.changes && current.status === 'draft' && requestedStatus === 'published') onPublished?.(video);
  return video;
}
async function archiveVideoPost(db, { parishId, videoId }) {
  await db
    .prepare(
      "UPDATE parish_video_posts SET status = 'archived', updated_at = datetime('now') WHERE id = ? AND parish_id = ?"
    )
    .bind(videoId, parishId)
    .run();
  const row = await db
    .prepare('SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ?')
    .bind(videoId, parishId)
    .first();
  return row ? videoFromRow(row) : null;
}
async function listVideoPosts(db, parishId) {
  const result = await db
    .prepare('SELECT * FROM parish_video_posts WHERE parish_id = ? ORDER BY pinned DESC, updated_at DESC')
    .bind(parishId)
    .all();
  return Promise.all(
    (result.results || []).map(async (row) => {
      const post = videoFromRow(row);
      const receipts =
        post.status === 'published'
          ? await getReadReceipts(db, { parishId, contentType: CONTENT_TYPE, contentId: post.id })
          : [];
      return { ...post, watchCount: receipts.length };
    })
  );
}
async function getDonorVideoFeed(db, { parishId, donorId }) {
  const result = await db
    .prepare(
      `
    SELECT * FROM parish_video_posts WHERE parish_id = ? AND status = 'published'
    ORDER BY pinned DESC, published_at DESC, created_at DESC
  `
    )
    .bind(parishId)
    .all();
  const posts = (result.results || []).map(videoFromRow);
  const ids = posts.map(({ id }) => id);
  const watchedIds = await getReadContentIds(db, { parishId, contentType: CONTENT_TYPE, donorId, contentIds: ids });
  const watched = new Set(watchedIds);
  return Promise.all(
    posts.map(async (post) => {
      const receipts = await getReadReceipts(db, { parishId, contentType: CONTENT_TYPE, contentId: post.id });
      return { ...post, watched: watched.has(post.id), watchCount: receipts.length };
    })
  );
}
async function markVideoWatched(db, { parishId, videoId, donorId }) {
  const row = await db
    .prepare("SELECT id FROM parish_video_posts WHERE id = ? AND parish_id = ? AND status = 'published'")
    .bind(videoId, parishId)
    .first();
  if (!row) return false;
  await markContentRead(db, { parishId, contentType: CONTENT_TYPE, contentId: videoId, donorId });
  return true;
}
function signedAssetUrls(details, token) {
  const playback = new URL(details.playback?.hls || '');
  const host = `${playback.protocol}//${playback.host}`;
  return {
    hlsUrl: `${host}/${token}/manifest/video.m3u8`,
    thumbnailUrl: `${host}/${token}/thumbnails/thumbnail.jpg?height=720&fit=crop`,
    durationSeconds: Math.max(0, Number(details.duration) || 0),
  };
}
async function privateStreamAssets(env, streamVideoId, fetchImpl = fetch) {
  const [details, tokenResult] = await Promise.all([
    callStreamApi(env, `/${encodeURIComponent(streamVideoId)}`, {}, fetchImpl),
    callStreamApi(
      env,
      `/${encodeURIComponent(streamVideoId)}/token`,
      { method: 'POST', body: JSON.stringify({ exp: Math.floor(Date.now() / 1e3) + 60 * 60 }) },
      fetchImpl
    ),
  ]);
  if (!streamIsReady(details)) throw new Error('This video is still processing.');
  if (!details.requireSignedURLs) throw new Error('This video is not configured for private playback.');
  return { ...signedAssetUrls(details, tokenResult.token), streamState: details.status?.state || '' };
}
function normalizeYouTubeUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    throw new Error('Enter a valid YouTube video URL.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let videoId = '';
  if (host === 'youtu.be') videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  else if (['youtube.com', 'm.youtube.com'].includes(host)) {
    if (parsed.pathname === '/watch') videoId = parsed.searchParams.get('v') || '';
    else if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/live/'))
      videoId = parsed.pathname.split('/')[2] || '';
  }
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) throw new Error('Enter a direct YouTube video URL.');
  return `https://www.youtube.com/watch?v=${videoId}`;
}
async function resolveYouTubeVideo(value, fetchImpl = fetch) {
  const youtubeUrl = normalizeYouTubeUrl(value);
  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('url', youtubeUrl);
  endpoint.searchParams.set('format', 'json');
  const response = await fetchImpl(endpoint.toString(), { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.provider_name !== 'YouTube' || !payload.title || !payload.thumbnail_url) {
    throw new Error('YouTube could not resolve that embeddable video.');
  }
  return {
    youtubeUrl,
    title: String(payload.title).slice(0, 240),
    thumbnailUrl: String(payload.thumbnail_url).slice(0, 1e3),
  };
}
async function addYouTubeLink(db, { parishId, addedBy, value, pinned = false, fetchImpl = fetch }) {
  const resolved = await resolveYouTubeVideo(value, fetchImpl);
  const id = generateSecret('youtube');
  if (pinned) await db.prepare('UPDATE parish_youtube_links SET pinned = 0 WHERE parish_id = ?').bind(parishId).run();
  await db
    .prepare(
      `INSERT INTO parish_youtube_links (id, parish_id, youtube_url, title, thumbnail_url, pinned, added_by) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, parishId, resolved.youtubeUrl, resolved.title, resolved.thumbnailUrl, pinned ? 1 : 0, addedBy)
    .run();
  return youtubeFromRow(await db.prepare('SELECT * FROM parish_youtube_links WHERE id = ?').bind(id).first());
}
async function listYouTubeLinks(db, parishId) {
  const result = await db
    .prepare('SELECT * FROM parish_youtube_links WHERE parish_id = ? ORDER BY pinned DESC, added_at DESC')
    .bind(parishId)
    .all();
  return (result.results || []).map(youtubeFromRow);
}
async function donorVideoContext(request, env) {
  const access = await verifiedHouseholdAccess(request, env);
  if (access.response) return { error: access.response };
  const { donor, donorId, parishId } = access.context;
  const found = await findRegistrationByParishId(env, parishId);
  if (!found) return { error: json({ error: 'Your selected parish could not be found.' }, { status: 404 }) };
  if (!communicationsEnabledFor(found.registration)) return { disabled: true, parishId, found, donor };
  return { parishId, found, donor, donorId };
}
async function deleteVideoPost(db, env, { parishId, videoId }, fetchImpl = fetch) {
  const current = await db
    .prepare('SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ?')
    .bind(videoId, parishId)
    .first();
  if (!current) return null;
  try {
    await callStreamApi(env, `/${encodeURIComponent(current.stream_video_id)}`, { method: 'DELETE' }, fetchImpl);
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
  await db
    .prepare('DELETE FROM parish_content_reads WHERE parish_id = ? AND content_type = ? AND content_id = ?')
    .bind(parishId, CONTENT_TYPE, videoId)
    .run();
  await db.prepare('DELETE FROM parish_video_posts WHERE id = ? AND parish_id = ?').bind(videoId, parishId).run();
  return videoFromRow(current);
}
async function setYouTubeLinkPinned(db, { parishId, linkId, pinned }) {
  const current = await db
    .prepare('SELECT id FROM parish_youtube_links WHERE id = ? AND parish_id = ?')
    .bind(linkId, parishId)
    .first();
  if (!current) return null;
  if (pinned) await db.prepare('UPDATE parish_youtube_links SET pinned = 0 WHERE parish_id = ?').bind(parishId).run();
  await db
    .prepare('UPDATE parish_youtube_links SET pinned = ? WHERE id = ? AND parish_id = ?')
    .bind(pinned ? 1 : 0, linkId, parishId)
    .run();
  return youtubeFromRow(
    await db.prepare('SELECT * FROM parish_youtube_links WHERE id = ? AND parish_id = ?').bind(linkId, parishId).first()
  );
}
function decodeYouTubeHtml(value = '') {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}
function youtubeFeedValue(xml, tag) {
  return decodeYouTubeHtml(
    xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1] || ''
  ).trim();
}
function youtubeFeedVideo(entry) {
  const videoId = youtubeFeedValue(entry, 'yt:videoId');
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
  return {
    id: `youtube-channel-${videoId}`,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
    title: youtubeFeedValue(entry, 'title') || 'Latest parish video',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: youtubeFeedValue(entry, 'published'),
    external: true,
    channelUpload: true,
  };
}
function parseLatestYouTubeChannelVideo(xml = '') {
  return youtubeFeedVideo(String(xml).match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/i)?.[0] || '');
}
async function readYouTubeFeed(query, fetchImpl = fetch) {
  const response = await fetchImpl(`https://www.youtube.com/feeds/videos.xml?${query}`, {
    headers: { Accept: 'application/atom+xml, application/xml;q=0.9, text/xml;q=0.8' },
    cf: { cacheEverything: true, cacheTtl: 900 },
    signal: AbortSignal.timeout(7e3),
  });
  if (!response.ok) throw new Error("YouTube's feed is temporarily unavailable.");
  return (await response.text()).slice(0, 1e6);
}
async function fetchLatestYouTubeChannelVideo(channel, fetchImpl = fetch) {
  const channelId = String(channel?.channelId || '');
  if (!/^UC[A-Za-z0-9_-]{20,40}$/.test(channelId)) return null;
  return parseLatestYouTubeChannelVideo(
    await readYouTubeFeed(`channel_id=${encodeURIComponent(channelId)}`, fetchImpl)
  );
}
async function fetchStJonahStreams(fetchImpl = fetch) {
  const xml = await readYouTubeFeed('playlist_id=UULVVy3uIcJJhZ2MGNGFZJ2fag', fetchImpl);
  const videos = [];
  const seen = /* @__PURE__ */ new Set();
  for (const [entry] of xml.matchAll(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi)) {
    const video = youtubeFeedVideo(entry);
    if (!video || seen.has(video.id)) continue;
    videos.push(video);
    seen.add(video.id);
    if (videos.length === 5) break;
  }
  return videos;
}
async function resolveYouTubeChannel(value, fetchImpl = fetch) {
  const raw = String(value || '').trim();
  let channelId = /^UC[A-Za-z0-9_-]{20,40}$/.test(raw) ? raw : '';
  let pageUrl = channelId ? `https://www.youtube.com/channel/${channelId}` : '';
  if (!channelId) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error('Enter a valid YouTube channel URL or channel ID.');
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!['youtube.com', 'm.youtube.com'].includes(host)) throw new Error('Enter a YouTube channel URL.');
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'channel' && /^UC[A-Za-z0-9_-]{20,40}$/.test(parts[1] || '')) channelId = parts[1];
    if (!channelId && !/^@[A-Za-z0-9._-]{3,100}$/.test(parts[0] || '') && !['c', 'user'].includes(parts[0])) {
      throw new Error('Enter a YouTube channel URL, such as youtube.com/@yourparish.');
    }
    pageUrl = channelId
      ? `https://www.youtube.com/channel/${channelId}`
      : `https://www.youtube.com/${parts.slice(0, 2).join('/')}`;
  }
  const response = await fetchImpl(pageUrl, {
    headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; AGAPAY/1.0)' },
  });
  if (!response.ok) throw new Error('YouTube could not resolve that channel.');
  const html = (await response.text()).slice(0, 2e6);
  const resolvedId =
    channelId ||
    html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{20,40})"/)?.[1] ||
    html.match(/itemprop=["']channelId["'][^>]+content=["'](UC[A-Za-z0-9_-]{20,40})["']/i)?.[1] ||
    html.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,40})/)?.[1] ||
    '';
  if (!resolvedId) throw new Error('YouTube could not find a channel ID at that address.');
  const title = decodeYouTubeHtml(
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<title>([^<]+)<\/title>/i)?.[1] ||
      'YouTube channel'
  )
    .replace(/\s+-\s+YouTube\s*$/i, '')
    .trim()
    .slice(0, 240);
  return {
    channelId: resolvedId,
    channelUrl: `https://www.youtube.com/channel/${resolvedId}`,
    channelTitle: title || 'YouTube channel',
    uploadsPlaylistId: `UU${resolvedId.slice(2)}`,
  };
}
async function saveYouTubeChannel(db, { parishId, addedBy, value, fetchImpl = fetch }) {
  const channel = await resolveYouTubeChannel(value, fetchImpl);
  await db
    .prepare(
      `
    INSERT INTO parish_youtube_channels (parish_id, channel_id, channel_url, channel_title, added_by)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(parish_id) DO UPDATE SET
      channel_id = excluded.channel_id, channel_url = excluded.channel_url,
      channel_title = excluded.channel_title, added_by = excluded.added_by,
      updated_at = datetime('now')
  `
    )
    .bind(parishId, channel.channelId, channel.channelUrl, channel.channelTitle, addedBy)
    .run();
  return youtubeChannelFromRow(
    await db.prepare('SELECT * FROM parish_youtube_channels WHERE parish_id = ?').bind(parishId).first()
  );
}
async function getYouTubeChannel(db, parishId) {
  const row = await db.prepare('SELECT * FROM parish_youtube_channels WHERE parish_id = ?').bind(parishId).first();
  return row ? youtubeChannelFromRow(row) : null;
}
async function handleDonorVideo(request, env, videoId = '', action = '') {
  if (videoId === 'public-streams' && !action && request.method === 'GET') {
    try {
      return json({ videos: await fetchStJonahStreams() });
    } catch {
      return json({ error: 'St. Jonah’s broadcasts are temporarily unavailable.' }, { status: 503 });
    }
  }
  if (!hasProductionStore(env)) return missingProductionStoreResponse();
  const db = env.AGAPAY_DB || env.DB;
  const context = await donorVideoContext(request, env);
  if (context.error) return context.error;
  const parish = { id: context.parishId, name: context.found.registration.parishName || '' };
  if (context.disabled)
    return json({ available: false, parish, videos: [], youtube: [], youtubeChannel: null, youtubeLatest: null });
  try {
    if (!videoId && request.method === 'GET') {
      const [posts, youtube, youtubeChannel] = await Promise.all([
        getDonorVideoFeed(db, context),
        listYouTubeLinks(db, context.parishId),
        getYouTubeChannel(db, context.parishId),
      ]);
      let youtubeLatest = null;
      if (youtubeChannel) {
        try {
          youtubeLatest = await fetchLatestYouTubeChannelVideo(youtubeChannel);
        } catch (error) {
          console.warn('[koinonia-video] Unable to refresh latest YouTube upload', {
            parishId: context.parishId,
            error: error.message,
          });
        }
      }
      const videos = (
        await Promise.all(
          posts.map(async (post2) => {
            try {
              return { ...post2, ...(await privateStreamAssets(env, post2.streamVideoId)) };
            } catch {
              return null;
            }
          })
        )
      )
        .filter(Boolean)
        .map(({ hlsUrl, ...post2 }) => post2);
      return json({ available: true, parish, videos, youtube, youtubeChannel, youtubeLatest });
    }
    const post = await db
      .prepare("SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ? AND status = 'published'")
      .bind(videoId, context.parishId)
      .first();
    if (!post) return json({ error: 'Published video not found' }, { status: 404 });
    if (action === 'playback' && request.method === 'GET') {
      return json({
        ok: true,
        video: { ...videoFromRow(post), ...(await privateStreamAssets(env, post.stream_video_id)) },
      });
    }
    if (action === 'watch' && request.method === 'POST') {
      await markVideoWatched(db, { parishId: context.parishId, videoId, donorId: context.donorId });
      const receipts = await getReadReceipts(db, {
        parishId: context.parishId,
        contentType: CONTENT_TYPE,
        contentId: videoId,
      });
      return json({ ok: true, watchCount: receipts.length });
    }
    return json({ error: 'Method not allowed' }, { status: 405 });
  } catch (error) {
    return json({ error: error.message || 'Unable to load parish video.' }, { status: error.status || 502 });
  }
}
async function handleParishVideo(request, env, parishId, subpath = '', ctx = null) {
  if (!hasProductionStore(env)) return missingProductionStoreResponse();
  const limited =
    request.method === 'POST'
      ? await rateLimit(request, env, 'parish-video-write', { limit: 20, windowSeconds: 300 })
      : null;
  if (limited) return limited;
  const db = env.AGAPAY_DB || env.DB;
  const auth = await requireCommunicationsAdmin(request, env, parishId);
  if (auth.error) return auth.error;
  const notifyVideo = (id, url) => {
    if (!ctx?.waitUntil || !communicationsEnabledFor(auth.found.registration)) return;
    ctx.waitUntil(
      sendParishFeedPush(env, parishId, 'media', {
        title: 'New parish video',
        body: 'A new video is available in My AGAPAY.',
        tag: `media-${id}`,
        url,
      }).catch((error) => console.error('parish_video_push_failed', parishId, error.message))
    );
  };
  const createdBy =
    normalizeEmail(auth.found.registration.treasurerEmail || auth.found.registration.priestEmail) ||
    `parish:${parishId}`;
  const parts = String(subpath || '')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  try {
    if (!parts.length && request.method === 'GET') {
      const posts = await listVideoPosts(db, parishId);
      const videos = await Promise.all(
        posts.map(async (post) => {
          try {
            const details = await callStreamApi(env, `/${encodeURIComponent(post.streamVideoId)}`);
            return {
              ...post,
              streamState: details.status?.state || 'pending',
              readyToStream: streamIsReady(details),
              durationSeconds: Number(details.duration) || 0,
            };
          } catch (error) {
            return { ...post, streamState: 'unavailable', readyToStream: false, streamError: error.message };
          }
        })
      );
      const [youtube, youtubeChannel] = await Promise.all([
        listYouTubeLinks(db, parishId),
        getYouTubeChannel(db, parishId),
      ]);
      return json({ videos, youtube, youtubeChannel });
    }
    if (parts[0] === 'upload-url' && parts.length === 1 && request.method === 'POST') {
      const input = await request.json();
      const upload = await createStreamUpload(env, { request, parishId, createdBy });
      const post = await createVideoDraft(db, { parishId, createdBy, streamVideoId: upload.uid, input });
      return json({ ok: true, post, uploadUrl: upload.uploadURL }, { status: 201 });
    }
    if (parts[0] === 'youtube' && parts.length === 1 && request.method === 'POST') {
      const input = await request.json();
      const link = await addYouTubeLink(db, {
        parishId,
        addedBy: createdBy,
        value: input.youtubeUrl,
        pinned: Boolean(input.pinned),
      });
      notifyVideo(link.id, `/myagapay/media?youtube=${encodeURIComponent(link.id)}`);
      return json({ ok: true, link }, { status: 201 });
    }
    if (parts[0] === 'youtube' && parts.length === 2 && request.method === 'DELETE') {
      await db
        .prepare('DELETE FROM parish_youtube_links WHERE id = ? AND parish_id = ?')
        .bind(decodeURIComponent(parts[1]), parishId)
        .run();
      return json({ ok: true });
    }
    if (parts[0] === 'youtube' && parts.length === 3 && parts[2] === 'pin' && request.method === 'PATCH') {
      const input = await request.json();
      const link = await setYouTubeLinkPinned(db, {
        parishId,
        linkId: decodeURIComponent(parts[1]),
        pinned: Boolean(input.pinned),
      });
      return link ? json({ ok: true, link }) : json({ error: 'YouTube video not found' }, { status: 404 });
    }
    if (parts[0] === 'youtube-channel' && parts.length === 1 && request.method === 'POST') {
      const input = await request.json();
      return json({
        ok: true,
        channel: await saveYouTubeChannel(db, { parishId, addedBy: createdBy, value: input.channelUrl }),
      });
    }
    if (parts[0] === 'youtube-channel' && parts.length === 1 && request.method === 'DELETE') {
      await db.prepare('DELETE FROM parish_youtube_channels WHERE parish_id = ?').bind(parishId).run();
      return json({ ok: true });
    }
    if (parts.length === 1 && request.method === 'PATCH') {
      const id = decodeURIComponent(parts[0]);
      const current = await db
        .prepare('SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ?')
        .bind(id, parishId)
        .first();
      if (!current) return json({ error: 'Video not found' }, { status: 404 });
      const input = await request.json();
      const details =
        input.status === 'published'
          ? await callStreamApi(env, `/${encodeURIComponent(current.stream_video_id)}`)
          : null;
      return json({
        ok: true,
        post: await updateVideoPost(db, {
          parishId,
          videoId: id,
          input,
          streamDetails: details,
          onPublished: (post) => notifyVideo(post.id, `/myagapay/media/watch?video=${encodeURIComponent(post.id)}`),
        }),
      });
    }
    if (parts.length === 1 && request.method === 'DELETE') {
      const post = await deleteVideoPost(db, env, { parishId, videoId: decodeURIComponent(parts[0]) });
      return post ? json({ ok: true, post }) : json({ error: 'Video not found' }, { status: 404 });
    }
    if (parts.length === 2 && parts[1] === 'status' && request.method === 'GET') {
      const post = await db
        .prepare('SELECT * FROM parish_video_posts WHERE id = ? AND parish_id = ?')
        .bind(decodeURIComponent(parts[0]), parishId)
        .first();
      if (!post) return json({ error: 'Video not found' }, { status: 404 });
      const details = await callStreamApi(env, `/${encodeURIComponent(post.stream_video_id)}`);
      return json({
        ok: true,
        readyToStream: streamIsReady(details),
        streamState: details.status?.state || 'pending',
        pctComplete: details.status?.pctComplete || '',
        durationSeconds: Number(details.duration) || 0,
      });
    }
    if (parts.length === 2 && parts[1] === 'archive' && request.method === 'POST') {
      const post = await archiveVideoPost(db, { parishId, videoId: decodeURIComponent(parts[0]) });
      return post ? json({ ok: true, post }) : json({ error: 'Video not found' }, { status: 404 });
    }
    return json({ error: 'Method not allowed' }, { status: 405 });
  } catch (error) {
    return json(
      { error: error.message || 'Unable to manage parish video.' },
      {
        status: error.status === 401 || error.status === 403 ? 502 : error.status || 422,
      }
    );
  }
}
export {
  VIDEO_ALLOWED_TAGS,
  VIDEO_MAX_DURATION_SECONDS,
  addYouTubeLink,
  archiveVideoPost,
  callStreamApi,
  createStreamUpload,
  createVideoDraft,
  deleteVideoPost,
  fetchLatestYouTubeChannelVideo,
  fetchStJonahStreams,
  getDonorVideoFeed,
  getYouTubeChannel,
  handleDonorVideo,
  handleParishVideo,
  listVideoPosts,
  listYouTubeLinks,
  markVideoWatched,
  normalizeYouTubeUrl,
  parseLatestYouTubeChannelVideo,
  privateStreamAssets,
  renderVideoDescription,
  resolveYouTubeChannel,
  resolveYouTubeVideo,
  saveYouTubeChannel,
  setYouTubeLinkPinned,
  streamIsReady,
  updateVideoPost,
};
