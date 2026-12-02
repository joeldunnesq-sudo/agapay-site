type PushEnv = Partial<Env> & { DB?: D1Database; VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string };
type PushTopic = 'updates' | 'calendar' | 'media' | 'audio' | 'fasts';
interface PushPreferences {
  updates: boolean;
  calendar: boolean;
  media: boolean;
  fasts: boolean;
}
interface PushPreferenceRow {
  notify_updates: number;
  notify_calendar: number;
  notify_media: number | null;
  notify_fasts: number;
}
interface PushSubscriptionRow {
  id: string;
  parish_id: string;
  donor_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
interface PushInput {
  endpoint?: unknown;
  p256dh?: unknown;
  auth?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
  subscription?: PushInput;
  preferences?: unknown;
}
interface PushNotification {
  title: string;
  body: string;
  url: string;
  tag: string;
  ttl?: number;
}
type PushDependencies = { fetchImpl?: typeof fetch; buildPayload?: typeof buildPushPayload };
interface PushMessage {
  id?: string;
  body?: unknown;
  messageType?: string;
}
import { encryptNotification, type PushSubscription } from '@block65/webcrypto-web-push';
import { Buffer } from 'node:buffer';
import { createPrivateKey, sign } from 'node:crypto';
import {
  generateSecret,
  hasProductionStore,
  json,
  missingProductionStoreResponse,
  normalizeEmail,
  unauthorized,
} from './core.js';
import { requireDonor } from '../handlers/parish.js';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  Vary: 'Authorization, X-AGAPAY-Donor-Email',
};
const VAPID_SUBJECT = 'mailto:support@agapay.app';
const EXPIRY_STATUSES = new Set([404, 410]);

function privateJson(payload: unknown, init: ResponseInit & { headers?: Record<string, string> } = {}) {
  return json(payload, { ...init, headers: { ...PRIVATE_HEADERS, ...(init.headers || {}) } });
}

function database(env: PushEnv) {
  return (env.AGAPAY_DB || env.DB || null)!;
}

function cleanBase64Url(value: unknown, name: string, { min = 16, max = 200 } = {}) {
  const cleaned = String(value || '').trim();
  if (cleaned.length < min || cleaned.length > max || !/^[A-Za-z0-9_-]+$/.test(cleaned)) {
    throw new Error(`Invalid push subscription ${name}.`);
  }
  return cleaned;
}

function cleanEndpoint(value: unknown) {
  const endpoint = String(value || '').trim();
  if (!endpoint || endpoint.length > 2048) throw new Error('Invalid push subscription endpoint.');
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error('Invalid push subscription endpoint.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    throw new Error('Invalid push subscription endpoint.');
  }
  return parsed.toString();
}

export function pushConfigured(env: PushEnv) {
  return Boolean(String(env?.VAPID_PUBLIC_KEY || '').trim() && String(env?.VAPID_PRIVATE_KEY || '').trim());
}

export function normalizePushSubscription(input: PushInput = {}) {
  const source = input.subscription && typeof input.subscription === 'object' ? input.subscription : input;
  return {
    endpoint: cleanEndpoint(source.endpoint),
    p256dh: cleanBase64Url(source.keys?.p256dh ?? source.p256dh, 'p256dh', { min: 40 }),
    auth: cleanBase64Url(source.keys?.auth ?? source.auth, 'auth'),
  };
}

export async function savePushSubscription(
  env: PushEnv,
  { parishId, donorId, subscription }: { parishId: string; donorId: string; subscription: PushInput }
) {
  const normalized = normalizePushSubscription(subscription);
  const supplied = subscription.preferences;
  const preferences = supplied == null ? null : (supplied as Partial<PushPreferences>);
  if (
    preferences !== null &&
    (typeof preferences.updates !== 'boolean' ||
      typeof preferences.calendar !== 'boolean' ||
      typeof preferences.media !== 'boolean' ||
      (preferences.fasts !== undefined && typeof preferences.fasts !== 'boolean'))
  )
    throw new Error('Invalid notification preferences.');
  const row = await database(env)
    .prepare(
      `
    INSERT INTO push_subscriptions
      (id, parish_id, donor_id, endpoint, p256dh, auth, notify_updates, notify_calendar, notify_media, notify_fasts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      id = CASE WHEN push_subscriptions.donor_id <> excluded.donor_id
        THEN excluded.id ELSE push_subscriptions.id END,
      parish_id = excluded.parish_id,
      donor_id = excluded.donor_id,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      notify_updates = CASE WHEN ? = 1 OR push_subscriptions.donor_id <> excluded.donor_id
        THEN excluded.notify_updates ELSE push_subscriptions.notify_updates END,
      notify_calendar = CASE WHEN ? = 1 OR push_subscriptions.donor_id <> excluded.donor_id
        THEN excluded.notify_calendar ELSE push_subscriptions.notify_calendar END,
      notify_media = CASE WHEN ? = 1 OR push_subscriptions.donor_id <> excluded.donor_id
        THEN excluded.notify_media ELSE push_subscriptions.notify_media END,
      notify_fasts = CASE WHEN ? = 1 OR push_subscriptions.donor_id <> excluded.donor_id
        THEN excluded.notify_fasts ELSE push_subscriptions.notify_fasts END
    RETURNING notify_updates, notify_calendar, notify_media, notify_fasts
  `
    )
    .bind(
      generateSecret('push_subscription'),
      parishId,
      normalizeEmail(donorId),
      normalized.endpoint,
      normalized.p256dh,
      normalized.auth,
      Number(preferences?.updates ?? true),
      Number(preferences?.calendar ?? false),
      preferences ? Number(preferences.media) : null,
      Number(preferences?.fasts ?? false),
      Number(Boolean(preferences)),
      Number(Boolean(preferences)),
      Number(Boolean(preferences)),
      Number(preferences?.fasts !== undefined)
    )
    .first<PushPreferenceRow>();
  return {
    ...normalized,
    preferences: {
      updates: row?.notify_updates === 1,
      calendar: row?.notify_calendar === 1,
      media: row?.notify_media === 1,
      fasts: row?.notify_fasts === 1,
    },
  };
}

export async function removePushSubscription(
  env: PushEnv,
  { parishId, donorId, endpoint }: { parishId: string; donorId: string; endpoint: unknown }
) {
  const normalizedEndpoint = cleanEndpoint(endpoint);
  const result = await database(env)
    .prepare(
      `
    DELETE FROM push_subscriptions
    WHERE parish_id = ? AND donor_id = ? AND endpoint = ?
  `
    )
    .bind(parishId, normalizeEmail(donorId), normalizedEndpoint)
    .run();
  return Number(result?.meta?.changes || 0) > 0;
}

export async function listParishPushSubscriptions(
  env: PushEnv,
  parishId: string,
  { excludePersonId = '', topic }: { excludePersonId?: string; topic?: PushTopic } = {}
) {
  const exclusion = excludePersonId
    ? `
    AND NOT EXISTS (
      SELECT 1 FROM platform_users user
      JOIN directory_person_links link
        ON link.link_type = 'platform_user' AND link.external_id = user.id AND link.active = 1
      WHERE user.email = push.donor_id AND user.status = 'active' AND link.person_id = ?
    )`
    : '';
  const topicFilter = topic
    ? {
        updates: 'push.notify_updates = 1',
        calendar: 'push.notify_calendar = 1',
        media: 'push.notify_media = 1',
        audio: 'COALESCE(push.notify_media, push.notify_updates) = 1',
        fasts: 'push.notify_fasts = 1',
      }[topic]
    : '';
  const currentParish = topic
    ? `AND EXISTS (
    SELECT 1 FROM donors d WHERE d.email = push.donor_id AND d.default_parish_id = push.parish_id
  ) AND ${topicFilter}`
    : '';
  const mediaAccess =
    topic === 'media' || topic === 'audio'
      ? `AND EXISTS (
    SELECT 1 FROM platform_users u
    JOIN directory_person_links l ON l.external_id = u.id AND l.link_type = 'platform_user' AND l.active = 1
    JOIN directory_people p ON p.id = l.person_id AND p.active = 1
    JOIN directory_parish_affiliations a ON a.person_id = p.id AND a.parish_id = push.parish_id
      AND a.active = 1 AND a.status <> 'former_member'
    JOIN directory_household_members m ON m.person_id = p.id AND m.active = 1
    JOIN directory_households h ON h.id = m.household_id AND h.parish_id = push.parish_id AND h.active = 1
    JOIN directory_household_verifications v ON v.household_id = h.id AND v.parish_id = h.parish_id
      AND v.verification_status = 'current' AND v.verification_due_at >= ?
    WHERE u.email = push.donor_id AND u.status = 'active'
  )`
      : '';
  const result = await database(env)
    .prepare(
      `
    SELECT push.id, push.parish_id, push.donor_id, push.endpoint, push.p256dh, push.auth
    FROM push_subscriptions push
    WHERE push.parish_id = ?${exclusion} ${currentParish} ${mediaAccess}
  `
    )
    .bind(parishId, ...(excludePersonId ? [excludePersonId] : []), ...(mediaAccess ? [Date.now()] : []))
    .all<PushSubscriptionRow>();
  return result.results || [];
}

export async function listGroupPushSubscriptions(
  env: PushEnv,
  { parishId, ministryId, authorPersonId }: { parishId: string; ministryId: string; authorPersonId: string }
) {
  const result = await database(env)
    .prepare(
      `
    SELECT DISTINCT ps.id, ps.parish_id, ps.donor_id, ps.endpoint, ps.p256dh, ps.auth
    FROM push_subscriptions ps
    JOIN platform_users u
      ON u.email = ps.donor_id AND u.status = 'active'
    JOIN directory_person_links l
      ON l.link_type = 'platform_user' AND l.external_id = u.id AND l.active = 1
    JOIN directory_people p
      ON p.id = l.person_id AND p.active = 1
    WHERE ps.parish_id = ?
      AND p.id <> ?
      AND (
        EXISTS (
          SELECT 1 FROM directory_ministry_participants mp
          WHERE mp.parish_id = ? AND mp.ministry_id = ?
            AND mp.person_id = p.id AND mp.status = 'active'
        )
        OR EXISTS (
          SELECT 1 FROM directory_ministry_leaders ml
          WHERE ml.parish_id = ? AND ml.ministry_id = ?
            AND ml.person_id = p.id AND ml.active = 1
        )
      )
  `
    )
    .bind(parishId, authorPersonId, parishId, ministryId, parishId, ministryId)
    .all<PushSubscriptionRow>();
  return result.results || [];
}

export async function listPersonPushSubscriptions(
  env: PushEnv,
  { parishId, personId }: { parishId: string; personId: string }
) {
  const result = await database(env)
    .prepare(
      `
    SELECT DISTINCT ps.id, ps.parish_id, ps.donor_id, ps.endpoint, ps.p256dh, ps.auth
    FROM push_subscriptions ps
    JOIN platform_users user
      ON user.email = ps.donor_id AND user.status = 'active'
    JOIN directory_person_links link
      ON link.link_type = 'platform_user' AND link.external_id = user.id AND link.active = 1
    WHERE ps.parish_id = ? AND link.person_id = ?
  `
    )
    .bind(parishId, personId)
    .all<PushSubscriptionRow>();
  return result.results || [];
}

async function buildPushPayload(
  message: { data: string; options: { ttl: number; urgency: string } },
  subscription: PushSubscription,
  vapid: { subject: string; publicKey: string; privateKey: string }
) {
  const point = Buffer.from(vapid.publicKey, 'base64url');
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33, 65).toString('base64url'),
      d: vapid.privateKey,
    },
  });
  // Sign only the RFC 8292 claims to keep the request compatible across push services.
  const protectedHeader = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const claims = Buffer.from(
    JSON.stringify({
      aud: new URL(subscription.endpoint).origin,
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
      sub: vapid.subject,
    })
  ).toString('base64url');
  const signingInput = `${protectedHeader}.${claims}`;
  const signature = sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return {
    method: 'POST',
    headers: {
      authorization: `vapid t=${signingInput}.${signature}, k=${vapid.publicKey}`,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(message.options.ttl),
      urgency: message.options.urgency,
    },
    body: await encryptNotification(subscription, new TextEncoder().encode(message.data)),
  };
}

export async function sendWebPush(
  env: PushEnv,
  subscription: Pick<PushSubscriptionRow, 'endpoint' | 'p256dh' | 'auth'>,
  notification: PushNotification,
  { fetchImpl = fetch, buildPayload = buildPushPayload }: PushDependencies = {}
) {
  if (!pushConfigured(env)) return { status: 503, configured: false };
  const request = await buildPayload(
    {
      data: JSON.stringify(notification),
      options: { ttl: notification.ttl ?? 60 * 60 * 24, urgency: 'normal' },
    },
    {
      endpoint: subscription.endpoint,
      expirationTime: null,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    },
    {
      subject: VAPID_SUBJECT,
      publicKey: String(env.VAPID_PUBLIC_KEY).trim(),
      privateKey: String(env.VAPID_PRIVATE_KEY).trim(),
    }
  );
  const response = await fetchImpl(subscription.endpoint, { ...request, redirect: 'manual' });
  return { status: response.status, configured: true };
}

async function deleteExpiredSubscription(env: PushEnv, endpoint: string) {
  await database(env).prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
}

export async function deliverPushNotifications(
  env: PushEnv,
  subscriptions: readonly PushSubscriptionRow[],
  notification: PushNotification,
  dependencies: PushDependencies = {}
) {
  const summary = { attempted: subscriptions.length, sent: 0, expired: 0, failed: 0 };
  for (let offset = 0; offset < subscriptions.length; offset += 20) {
    const batch = subscriptions.slice(offset, offset + 20);
    await Promise.all(
      batch.map(async (subscription) => {
        try {
          const result = await sendWebPush(env, subscription, notification, dependencies);
          if (result.status >= 200 && result.status < 300) {
            summary.sent += 1;
            return;
          }
          if (EXPIRY_STATUSES.has(result.status)) {
            await deleteExpiredSubscription(env, subscription.endpoint);
            summary.expired += 1;
            return;
          }
          summary.failed += 1;
        } catch (error) {
          summary.failed += 1;
          console.error('push_delivery_failed', (error as Error | null)?.message || String(error));
        }
      })
    );
  }
  return summary;
}

function notificationExcerpt(value: unknown, max = 160) {
  const text = String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[#*_>`~\[\]()!-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export async function sendAnnouncementPush(
  env: PushEnv,
  {
    parishId,
    parishName,
    announcement,
  }: { parishId: string; parishName: string; announcement: { id: string; title?: unknown; body?: unknown } },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listParishPushSubscriptions(env, parishId, { topic: 'updates' });
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New from ${String(parishName || 'your parish').trim()}`,
      body: notificationExcerpt(announcement.title || announcement.body) || 'A new parish announcement is ready.',
      url: '/myagapay/feed',
      tag: `announcement-${announcement.id}`,
    },
    dependencies
  );
}

export async function sendTeachingPush(
  env: PushEnv,
  {
    parishId,
    parishName,
    teaching,
  }: {
    parishId: string;
    parishName: string;
    teaching: { id: string; title?: unknown; body?: unknown; audioUrl?: string };
  },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listParishPushSubscriptions(env, parishId, {
    topic: teaching.audioUrl ? 'audio' : 'updates',
  });
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New teaching from ${String(parishName || 'your parish').trim()}`,
      body: teaching.audioUrl
        ? 'A new recording is available in My AGAPAY.'
        : notificationExcerpt(teaching.title || teaching.body) || 'New teaching is available.',
      url: '/myagapay/teaching',
      tag: `teaching-${teaching.id}`,
    },
    dependencies
  );
}

export async function sendParishFeedPush(
  env: PushEnv,
  parishId: string,
  topic: 'calendar' | 'media',
  notification: PushNotification,
  dependencies: PushDependencies = {}
) {
  if (!pushConfigured(env)) return { attempted: 0, sent: 0, expired: 0, failed: 0 };
  return deliverPushNotifications(
    env,
    await listParishPushSubscriptions(env, parishId, { topic }),
    notification,
    dependencies
  );
}

export async function sendGroupMessagePush(
  env: PushEnv,
  {
    parishId,
    ministryId,
    ministryName,
    authorPersonId,
    authorName,
    message,
  }: {
    parishId: string;
    ministryId: string;
    ministryName: string;
    authorPersonId: string;
    authorName: string;
    message: PushMessage;
  },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listGroupPushSubscriptions(env, { parishId, ministryId, authorPersonId });
  const excerpt = groupMessagePushExcerpt(message);
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New message in ${String(ministryName || 'your group').trim()}`,
      body: `${String(authorName || 'A parish member').trim()}: ${excerpt}`,
      url: `/myagapay/groups?group=${encodeURIComponent(ministryId)}`,
      tag: `group-${ministryId}`,
    },
    dependencies
  );
}

export function groupMessagePushExcerpt(message: PushMessage = {}) {
  return (
    notificationExcerpt(message.body) ||
    (message.messageType === 'voice'
      ? '🎤 Voice message'
      : message.messageType === 'image'
        ? '📷 Photo'
        : 'New message')
  );
}

export async function sendSignupPublishedPush(
  env: PushEnv,
  {
    parishId,
    publishedByPersonId,
    sheetId,
    sheetTitle,
    ministryName,
  }: { parishId: string; publishedByPersonId: string; sheetId: string; sheetTitle: string; ministryName?: string },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listParishPushSubscriptions(env, parishId, { excludePersonId: publishedByPersonId });
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New in Parish Signups${ministryName ? ` · ${String(ministryName).trim()}` : ''}`,
      body: String(sheetTitle || 'A new parish signup is ready.').trim(),
      url: `/myagapay/signups?sheet=${encodeURIComponent(sheetId)}`,
      tag: `signup-published-${sheetId}`,
    },
    dependencies
  );
}

export async function sendExchangeListingPush(
  env: PushEnv,
  {
    parishId,
    publishedByPersonId,
    listingId,
    listingTitle,
    listingType,
  }: { parishId: string; publishedByPersonId: string; listingId: string; listingTitle: string; listingType: string },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listParishPushSubscriptions(env, parishId, { excludePersonId: publishedByPersonId });
  const action = listingType === 'request' ? 'requested' : 'offered';
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New ${listingType === 'request' ? 'request' : 'offer'} in Parish Exchange`,
      body: `${String(listingTitle || 'A parish item').trim()} was ${action}.`,
      url: `/myagapay/exchange?listing=${encodeURIComponent(listingId)}`,
      tag: `exchange-listing-${listingId}`,
    },
    dependencies
  );
}

export async function sendSignupReminderPush(
  env: PushEnv,
  {
    parishId,
    personId,
    sheetId,
    sheetTitle,
    slotLabel,
    slotDate,
    ministryName,
    reminderLabel = '',
  }: {
    parishId: string;
    personId: string;
    sheetId: string;
    sheetTitle: string;
    slotLabel: string;
    slotDate?: string | number | null;
    ministryName?: string;
    reminderLabel?: string;
  },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listPersonPushSubscriptions(env, { parishId, personId });
  const when =
    slotDate == null
      ? ''
      : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(
          new Date(slotDate)
        );
  const detail = [String(slotLabel || 'Your signup').trim(), when].filter(Boolean).join(' · ');
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `${reminderLabel ? String(reminderLabel).trim() : 'Signup confirmed'}${ministryName ? ` · ${String(ministryName).trim()}` : ''}`,
      body: `${String(sheetTitle || 'Parish signup').trim()}: ${detail}`,
      url: `/myagapay/signups?sheet=${encodeURIComponent(sheetId)}`,
      tag: `signup-${sheetId}-${personId}`,
    },
    dependencies
  );
}

export async function sendExchangeMessagePush(
  env: PushEnv,
  {
    parishId,
    recipientPersonId,
    senderName,
    listingId,
    listingTitle,
    threadId,
    message,
  }: {
    parishId: string;
    recipientPersonId: string;
    senderName: string;
    listingId: string;
    listingTitle: string;
    threadId: string;
    message?: PushMessage;
  },
  dependencies: PushDependencies = {}
) {
  const subscriptions = await listPersonPushSubscriptions(env, { parishId, personId: recipientPersonId });
  return deliverPushNotifications(
    env,
    subscriptions,
    {
      title: `New Parish Exchange message from ${String(senderName || 'a parish member').trim()}`,
      body: `${String(listingTitle || 'Parish Exchange listing').trim()}: ${notificationExcerpt(message?.body) || 'New message'}`,
      url: `/myagapay/exchange?listing=${encodeURIComponent(listingId)}&thread=${encodeURIComponent(threadId)}`,
      tag: `exchange-thread-${threadId}`,
    },
    dependencies
  );
}

export async function handleDonorPush(request: Request, env: PushEnv, action = '') {
  if (!hasProductionStore(env) || !database(env)) return missingProductionStoreResponse();
  const donor = await requireDonor(request, env);
  if (!donor?.email) return unauthorized();
  const parishId = String(donor.defaultParishId || '').trim();
  if (!parishId)
    return privateJson({ error: 'Choose your home parish before enabling notifications.' }, { status: 422 });
  const donorId = normalizeEmail(donor.email);

  if (action === 'config' && request.method === 'GET') {
    return privateJson({
      configured: pushConfigured(env),
      publicKey: pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY).trim() : '',
    });
  }

  if (action === 'subscribe' && request.method === 'POST') {
    if (!pushConfigured(env)) return privateJson({ error: 'Push notifications are not configured.' }, { status: 503 });
    try {
      const subscription = await savePushSubscription(env, {
        parishId,
        donorId,
        subscription: (await request.json().catch(() => ({}))) as PushInput,
      });
      return privateJson(
        { ok: true, endpoint: subscription.endpoint, preferences: subscription.preferences },
        { status: 201 }
      );
    } catch (error) {
      return privateJson({ error: (error as Error).message || 'Invalid push subscription.' }, { status: 422 });
    }
  }

  if (action === 'unsubscribe' && request.method === 'POST') {
    try {
      const input = (await request.json().catch(() => ({}))) as PushInput;
      const removed = await removePushSubscription(env, { parishId, donorId, endpoint: input.endpoint });
      return privateJson({ ok: true, removed });
    } catch (error) {
      return privateJson({ error: (error as Error).message || 'Invalid push subscription.' }, { status: 422 });
    }
  }

  return privateJson({ error: 'Method not allowed' }, { status: 405 });
}
