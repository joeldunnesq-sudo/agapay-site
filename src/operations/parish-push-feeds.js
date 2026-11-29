// Generated from src/operations/parish-push-feeds.ts by npm run build:server. Do not edit.
import { parseKoinoniaCalendarIcs } from '../handlers/donor-parish-calendar.js';
import { loadPublishedCommerceCalendarEvents } from '../handlers/parish-events.js';
import { findRegistrationByParishId } from '../handlers/parish.js';
import { fetchLatestYouTubeChannelVideo, getYouTubeChannel } from '../handlers/parish-video.js';
import { communicationsEnabledFor } from '../lib/entitlements.js';
import { fetchKoinoniaCalendarIcs, normalizeKoinoniaCalendarUrl } from '../lib/koinonia-calendar.js';
import { pushConfigured, sendParishFeedPush } from '../lib/push-notifications.js';
const DAY = 864e5;
function eventStarts(event) {
  return Date.parse(event.startsAt);
}
function parishCalendarChanged(previous, current, now) {
  if (!previous || previous.source !== current.source) return false;
  const cutoff = Math.min(previous.through, current.through);
  const upcoming = (snapshot) =>
    new Set(
      snapshot.entries
        .filter(
          (event) =>
            eventStarts(event) >= (event.allDay ? Math.floor(now / DAY) * DAY : now) && eventStarts(event) < cutoff
        )
        .map(({ id, title, startsAt, endsAt, location }) => JSON.stringify([id, title, startsAt, endsAt, location]))
    );
  const before = upcoming(previous);
  const after = upcoming(current);
  return before.size !== after.size || [...before].some((event) => !after.has(event));
}
function videoChanged(previous, current) {
  return Boolean(
    previous &&
    previous.channelId === current.channelId &&
    previous.videoId !== current.videoId &&
    Date.parse(current.publishedAt) > Date.parse(previous.publishedAt)
  );
}
async function runParishPushFeeds(env, now = Date.now()) {
  const db = env.AGAPAY_DB;
  if (!db || !pushConfigured(env)) return;
  const { results } = await db
    .prepare(
      `
    SELECT p.parish_id, MAX(p.notify_calendar) AS wants_calendar, MAX(COALESCE(p.notify_media, 0)) AS wants_media
    FROM push_subscriptions p
    JOIN donors d ON d.email = p.donor_id AND d.default_parish_id = p.parish_id
    LEFT JOIN parish_push_feed_checks c ON c.parish_id = p.parish_id
    WHERE (p.notify_calendar = 1 OR p.notify_media = 1) AND COALESCE(c.next_check_at, 0) <= ?
    GROUP BY p.parish_id ORDER BY COALESCE(c.next_check_at, 0), p.parish_id LIMIT 8
  `
    )
    .bind(now)
    .all();
  await Promise.all(
    results.map(async ({ parish_id: parishId, wants_calendar: calendar, wants_media: media }) => {
      const row = await db
        .prepare(
          `
      INSERT INTO parish_push_feed_checks (parish_id, next_check_at) VALUES (?, ?)
      ON CONFLICT (parish_id) DO UPDATE SET next_check_at = excluded.next_check_at
        WHERE parish_push_feed_checks.next_check_at <= ?
      RETURNING calendar_snapshot, youtube_snapshot
    `
        )
        .bind(parishId, now + 10 * 6e4, now)
        .first();
      if (!row) return;
      const found = await findRegistrationByParishId(env, parishId);
      if (!found) return;
      if (calendar) {
        try {
          const rawUrl = found.registration.koinoniaCalendarUrl;
          const source = rawUrl ? normalizeKoinoniaCalendarUrl(rawUrl) : '';
          const through = now + 30 * DAY;
          const from = new Date(now - DAY);
          const entries = await loadPublishedCommerceCalendarEvents(env, parishId, found.registration, {
            from: from.toISOString().slice(0, 10),
            through: new Date(through).toISOString().slice(0, 10),
          });
          const external = source
            ? parseKoinoniaCalendarIcs(await fetchKoinoniaCalendarIcs(source), from, new Date(through))
            : [];
          const snapshot = {
            source,
            through,
            entries: [...entries, ...external].map(({ id, title, startsAt, endsAt, location, allDay }) => ({
              id,
              title,
              startsAt,
              endsAt,
              location,
              allDay,
            })),
          };
          await db
            .prepare('UPDATE parish_push_feed_checks SET calendar_snapshot = ? WHERE parish_id = ?')
            .bind(JSON.stringify(snapshot), parishId)
            .run();
          if (parishCalendarChanged(row.calendar_snapshot ? JSON.parse(row.calendar_snapshot) : null, snapshot, now)) {
            await sendParishFeedPush(env, parishId, 'calendar', {
              title: 'Parish calendar updated',
              body: 'Check the latest schedule before heading to church.',
              url: '/myagapay/calendar',
              tag: `parish-calendar-${parishId}`,
            });
          }
        } catch (error) {
          console.warn('parish_calendar_push_check_failed', parishId, error.name);
        }
      }
      if (media && communicationsEnabledFor(found.registration)) {
        try {
          const channel = await getYouTubeChannel(db, parishId);
          if (!channel) return;
          const latest = await fetchLatestYouTubeChannelVideo(channel, (url, init) =>
            fetch(url, { ...init, signal: AbortSignal.timeout(8e3) })
          );
          if (!latest?.id || !latest.publishedAt) return;
          const snapshot = { channelId: channel.channelId, videoId: latest.id, publishedAt: latest.publishedAt };
          await db
            .prepare('UPDATE parish_push_feed_checks SET youtube_snapshot = ? WHERE parish_id = ?')
            .bind(JSON.stringify(snapshot), parishId)
            .run();
          if (videoChanged(row.youtube_snapshot ? JSON.parse(row.youtube_snapshot) : null, snapshot)) {
            await sendParishFeedPush(env, parishId, 'media', {
              title: 'New parish video',
              body: 'A new video from your parish is available in My AGAPAY.',
              url: `/myagapay/media?youtube=${encodeURIComponent(latest.id)}`,
              tag: latest.id,
            });
          }
        } catch (error) {
          console.warn('parish_youtube_push_check_failed', parishId, error.name);
        }
      }
    })
  );
}
export { parishCalendarChanged, runParishPushFeeds };
