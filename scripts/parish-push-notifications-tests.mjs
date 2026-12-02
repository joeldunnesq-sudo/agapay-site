import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deliverPushNotifications,
  listGroupPushSubscriptions,
  listParishPushSubscriptions,
  savePushSubscription,
  sendExchangeListingPush,
  sendSignupPublishedPush,
  sendTeachingPush,
  sendWebPush,
} from '../src/lib/push-notifications.js';
import {
  setAdminSupportPush,
  submitParishSupportTicket,
  updateParishSupportTicket,
} from '../src/lib/parish-support-tickets.js';
import { parishCalendarChanged } from '../src/operations/parish-push-feeds.js';
import { readWorkerCompositionSource } from './lib/worker-composition-source.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE platform_users (id TEXT PRIMARY KEY, email TEXT NOT NULL, status TEXT NOT NULL);
  CREATE TABLE donors (email TEXT PRIMARY KEY, default_parish_id TEXT NOT NULL);
  CREATE TABLE directory_people (id TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE directory_person_links (
    id TEXT PRIMARY KEY, person_id TEXT NOT NULL, link_type TEXT NOT NULL,
    external_id TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE directory_ministry_participants (
    id TEXT PRIMARY KEY, parish_id TEXT NOT NULL, ministry_id TEXT NOT NULL,
    person_id TEXT NOT NULL, status TEXT NOT NULL
  );
  CREATE TABLE directory_ministry_leaders (
    id TEXT PRIMARY KEY, parish_id TEXT NOT NULL, ministry_id TEXT NOT NULL,
    person_id TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
`);
sqlite.exec(readFileSync(path.join(root, 'migrations', '0069_push_subscriptions.sql'), 'utf8'));
sqlite.exec(readFileSync(path.join(root, 'migrations', '0139_myagapay_push_preferences.sql'), 'utf8'));
sqlite.exec(readFileSync(path.join(root, 'migrations', '0143_fast_almsgiving_reminders.sql'), 'utf8'));

const db = {
  prepare(sql) {
    return {
      parameters: [],
      bind(...parameters) {
        this.parameters = parameters;
        return this;
      },
      async first() {
        return sqlite.prepare(sql).get(...this.parameters) || null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...this.parameters) };
      },
      async run() {
        const result = sqlite.prepare(sql).run(...this.parameters);
        return { success: true, meta: { changes: result.changes } };
      },
    };
  },
};
const env = {
  AGAPAY_DB: db,
  VAPID_PUBLIC_KEY: 'public-test-key',
  VAPID_PRIVATE_KEY: 'private-test-key',
};

const people = [
  ['person-author', 'user-author', 'author@example.test'],
  ['person-participant', 'user-participant', 'participant@example.test'],
  ['person-leader', 'user-leader', 'leader@example.test'],
  ['person-withdrawn', 'user-withdrawn', 'withdrawn@example.test'],
  ['person-other-parish', 'user-other', 'other@example.test'],
];
for (const [personId, userId, email] of people) {
  sqlite.prepare('INSERT INTO directory_people (id, active) VALUES (?, 1)').run(personId);
  sqlite.prepare("INSERT INTO platform_users (id, email, status) VALUES (?, ?, 'active')").run(userId, email);
  sqlite
    .prepare(
      "INSERT INTO directory_person_links (id, person_id, link_type, external_id, active) VALUES (?, ?, 'platform_user', ?, 1)"
    )
    .run(`link-${personId}`, personId, userId);
}

sqlite
  .prepare('INSERT INTO directory_ministry_participants VALUES (?, ?, ?, ?, ?)')
  .run('participant-active', 'parish-one', 'ministry-one', 'person-participant', 'active');
sqlite
  .prepare('INSERT INTO directory_ministry_leaders VALUES (?, ?, ?, ?, ?)')
  .run('leader-active', 'parish-one', 'ministry-one', 'person-leader', 1);
sqlite
  .prepare('INSERT INTO directory_ministry_participants VALUES (?, ?, ?, ?, ?)')
  .run('participant-withdrawn', 'parish-one', 'ministry-one', 'person-withdrawn', 'withdrawn');
sqlite
  .prepare('INSERT INTO directory_ministry_participants VALUES (?, ?, ?, ?, ?)')
  .run('participant-other', 'parish-two', 'ministry-one', 'person-other-parish', 'active');

for (const [index, [, , email]] of people.entries()) {
  const parishId = email === 'other@example.test' ? 'parish-two' : 'parish-one';
  sqlite.prepare('INSERT INTO donors VALUES (?, ?)').run(email, parishId);
  sqlite
    .prepare(
      `
    INSERT INTO push_subscriptions (id, parish_id, donor_id, endpoint, p256dh, auth)
    VALUES (?, ?, ?, ?, ?, ?)
  `
    )
    .run(`push-${index}`, parishId, email, `https://push.example.test/${index}`, `p256dh-${index}`, `auth-${index}`);
}

const parishSubscriptions = await listParishPushSubscriptions(env, 'parish-one');
assert.equal(
  parishSubscriptions.length,
  4,
  'announcement pushes must select only subscriptions from the publishing parish'
);
assert.ok(parishSubscriptions.every((row) => row.parish_id === 'parish-one'));

const subscription = {
  endpoint: 'https://push.example.test/device',
  keys: { p256dh: 'a'.repeat(65), auth: 'b'.repeat(22) },
};
const owner = { parishId: 'parish-one', donorId: 'author@example.test' };
const prefs = { updates: false, calendar: true, media: false, fasts: true };
assert.deepEqual(
  (await savePushSubscription(env, { ...owner, subscription: { ...subscription, preferences: prefs } })).preferences,
  prefs
);
assert.deepEqual((await savePushSubscription(env, { ...owner, subscription })).preferences, prefs);
assert.deepEqual(
  (
    await savePushSubscription(env, {
      ...owner,
      subscription: { ...subscription, preferences: { updates: false, calendar: true, media: false } },
    })
  ).preferences,
  prefs
);
assert.equal((await listParishPushSubscriptions(env, 'parish-one', { topic: 'fasts' })).length, 1);
assert.equal((await listParishPushSubscriptions(env, 'parish-one', { topic: 'calendar' })).length, 1);
sqlite.prepare('UPDATE donors SET default_parish_id = ? WHERE email = ?').run('parish-two', owner.donorId);
assert.equal((await listParishPushSubscriptions(env, 'parish-one', { topic: 'calendar' })).length, 0);
sqlite.prepare('UPDATE donors SET default_parish_id = ? WHERE email = ?').run('parish-one', owner.donorId);
sqlite.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(subscription.endpoint);

const now = Date.parse('2026-11-29T18:00:00Z');
const liturgy = { id: 'liturgy', title: 'Divine Liturgy', startsAt: '2026-12-06T15:00:00Z', location: 'Church' };
const before = { source: 'calendar', through: Date.parse('2026-12-29T18:00:00Z'), entries: [liturgy] };
assert.equal(parishCalendarChanged(null, before, now), false);
assert.equal(parishCalendarChanged(before, { ...before, source: 'different-calendar' }, now), false);
assert.equal(parishCalendarChanged(before, { ...before, entries: [{ ...liturgy, location: 'Chapel' }] }, now), true);
assert.equal(parishCalendarChanged(before, { ...before, entries: [] }, now), true);
assert.equal(parishCalendarChanged(before, { ...before, entries: [] }, Date.parse('2026-12-07T12:00Z')), false);
assert.equal(
  parishCalendarChanged(
    before,
    {
      ...before,
      through: Date.parse('2026-12-30T18:00:00Z'),
      entries: [liturgy, { ...liturgy, startsAt: '2026-12-30T15:00:00Z' }],
    },
    now
  ),
  false
);

const teachingPayloads = [];
const signingKey = createECDH('prime256v1');
const encryptionKey = createECDH('prime256v1');
const vapidPublicKey = signingKey.generateKeys().toString('base64url');
const wireResult = await sendWebPush(
  { VAPID_PUBLIC_KEY: vapidPublicKey, VAPID_PRIVATE_KEY: signingKey.getPrivateKey().toString('base64url') },
  {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test',
    p256dh: encryptionKey.generateKeys().toString('base64url'),
    auth: Buffer.alloc(16, 1).toString('base64url'),
  },
  { title: 'Parish test', body: 'An example update', tag: 'test-update', url: '/myagapay/feed' },
  {
    fetchImpl: async (url, request) => {
      const headers = new Headers(request.headers);
      assert.equal(headers.get('content-encoding'), 'aes128gcm');
      const auth = headers.get('authorization').match(/^vapid t=([^,]+), k=(.+)$/);
      assert.ok(auth);
      assert.equal(auth[2], vapidPublicKey);
      const claims = JSON.parse(Buffer.from(auth[1].split('.')[1], 'base64url').toString());
      assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'sub']);
      assert.equal(claims.aud, new URL(url).origin);
      assert.ok(claims.exp > Math.floor(Date.now() / 1000));
      return new Response(null, { status: 201 });
    },
  }
);
assert.equal(wireResult.status, 201);

sqlite.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)');
const supportEnv = {
  ...env,
  VAPID_PUBLIC_KEY: vapidPublicKey,
  VAPID_PRIVATE_KEY: signingKey.getPrivateKey().toString('base64url'),
};
const supportDevice = (name) => ({
  endpoint: 'https://fcm.googleapis.com/fcm/send/' + name,
  p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
  auth: Buffer.alloc(16, 2).toString('base64url'),
});
const supportAdmin = supportDevice('support-admin');
const supportReply = supportDevice('support-reply');
await assert.rejects(
  setAdminSupportPush(supportEnv, { ...supportAdmin, endpoint: 'https://example.test/not-a-push-service' }, true),
  /Unsupported browser push service/
);
const seenSupportPushes = [];
const savedSupportFetch = globalThis.fetch;
globalThis.fetch = async (url, request) => {
  assert.equal(new Headers(request.headers).get('content-encoding'), 'aes128gcm');
  seenSupportPushes.push(url);
  return new Response(null, { status: 201 });
};
try {
  await setAdminSupportPush(supportEnv, supportAdmin, true);
  const submission = await submitParishSupportTicket(supportEnv, new Request('https://agapay.app/admin'), {
    parishId: 'parish-one',
  }, { message: 'A synthetic feature request.', replyPush: supportReply });
  assert.equal(submission.ok, true);
  assert.equal(submission.replyPushEnabled, true);
  assert.doesNotMatch(JSON.stringify(submission.ticket), /support-reply|p256dh/);
  assert.deepEqual(seenSupportPushes, [supportAdmin.endpoint]);
  const reply = { status: 'in_progress', responded: true };
  await updateParishSupportTicket(supportEnv, { actor: 'Test Admin' }, submission.ticket.id, reply);
  await updateParishSupportTicket(supportEnv, { actor: 'Test Admin' }, submission.ticket.id, reply);
  assert.deepEqual(seenSupportPushes, [supportAdmin.endpoint, supportReply.endpoint]);
  await setAdminSupportPush(supportEnv, supportAdmin, false);
  await submitParishSupportTicket(supportEnv, new Request('https://agapay.app/admin'), {}, { message: 'No push for this ticket.' });
  assert.equal(seenSupportPushes.length, 2);
} finally {
  globalThis.fetch = savedSupportFetch;
}

const teachingDependencies = {
  buildPayload: async ({ data }) => {
    teachingPayloads.push(JSON.parse(data));
    return { method: 'POST', headers: new Headers(), body: 'encrypted' };
  },
  fetchImpl: async () => new Response(null, { status: 201 }),
};
const teaching = { id: 'teaching-one', title: '**Sunday reflection**', body: 'Listen with the heart.' };
const firstTeachingSummary = await sendTeachingPush(
  env,
  {
    parishId: 'parish-one',
    parishName: 'St. Fiacre Orthodox Church',
    teaching,
  },
  teachingDependencies
);
assert.deepEqual(firstTeachingSummary, { attempted: 4, sent: 4, expired: 0, failed: 0 });
assert.equal(teachingPayloads.length, 4, 'a published teaching must notify every subscribed donor in its parish');
assert.deepEqual(teachingPayloads[0], {
  title: 'New teaching from St. Fiacre Orthodox Church',
  body: 'Sunday reflection',
  url: '/myagapay/teaching',
  tag: 'teaching-teaching-one',
});
await sendTeachingPush(
  env,
  {
    parishId: 'parish-one',
    parishName: 'St. Fiacre Orthodox Church',
    teaching,
  },
  teachingDependencies
);
assert.ok(
  teachingPayloads.every((payload) => payload.tag === 'teaching-teaching-one'),
  'repeated delivery of the same teaching must preserve its notification tag for browser-level deduplication'
);

const publicationPayloads = [];
const publicationDependencies = {
  buildPayload: async ({ data }) => {
    publicationPayloads.push(JSON.parse(data));
    return { method: 'POST', headers: new Headers(), body: 'encrypted' };
  },
  fetchImpl: async () => new Response(null, { status: 201 }),
};
await sendSignupPublishedPush(
  env,
  {
    parishId: 'parish-one',
    publishedByPersonId: 'person-author',
    sheetId: 'sheet-one',
    sheetTitle: 'Coffee hour helpers',
    ministryName: 'Hospitality',
  },
  publicationDependencies
);
await sendExchangeListingPush(
  env,
  {
    parishId: 'parish-one',
    publishedByPersonId: 'person-author',
    listingId: 'listing-one',
    listingTitle: 'Dining table',
    listingType: 'offer',
  },
  publicationDependencies
);
assert.equal(
  publicationPayloads.length,
  6,
  'new signup forms and Exchange posts must push to every other subscribed parish device'
);
assert.deepEqual(publicationPayloads[0], {
  title: 'New in Parish Signups · Hospitality',
  body: 'Coffee hour helpers',
  url: '/myagapay/signups?sheet=sheet-one',
  tag: 'signup-published-sheet-one',
});
assert.deepEqual(publicationPayloads[3], {
  title: 'New offer in Parish Exchange',
  body: 'Dining table was offered.',
  url: '/myagapay/exchange?listing=listing-one',
  tag: 'exchange-listing-listing-one',
});

const groupSubscriptions = await listGroupPushSubscriptions(env, {
  parishId: 'parish-one',
  ministryId: 'ministry-one',
  authorPersonId: 'person-author',
});
assert.deepEqual(
  groupSubscriptions.map((row) => row.donor_id).sort(),
  ['leader@example.test', 'participant@example.test'],
  'group push recipients must be active leaders/participants in the parish and must exclude the author'
);

const expiring = groupSubscriptions[0];
const summary = await deliverPushNotifications(
  env,
  [expiring],
  {
    title: 'Test',
    body: 'Expiry pruning',
    url: '/myagapay/groups',
  },
  {
    buildPayload: async () => ({ method: 'POST', headers: new Headers(), body: 'encrypted' }),
    fetchImpl: async () => new Response(null, { status: 410 }),
  }
);
assert.deepEqual(summary, { attempted: 1, sent: 0, expired: 1, failed: 0 });
assert.equal(
  sqlite.prepare('SELECT COUNT(*) AS count FROM push_subscriptions WHERE endpoint = ?').get(expiring.endpoint).count,
  0,
  'a 404/410 push response must delete the expired subscription'
);

const workerSource = readWorkerCompositionSource(root);
const serviceWorker = readFileSync(path.join(root, 'public', 'service-worker.js'), 'utf8');
const pushUi = readFileSync(path.join(root, 'public', 'myagapay', 'push-notifications.js'), 'utf8');
const feedHtml = readFileSync(path.join(root, 'public', 'myagapay', 'feed.html'), 'utf8');
const groupsHtml = readFileSync(path.join(root, 'public', 'myagapay', 'groups.html'), 'utf8');

assert.match(workerSource, /url\.pathname\.startsWith\("\/api\/donor\/push\/"\)/);
assert.match(serviceWorker, /addEventListener\(['"]push['"]/);
assert.match(serviceWorker, /addEventListener\(['"]notificationclick['"]/);
assert.match(
  pushUi,
  /async function enableNotifications\(button\) \{[\s\S]*Notification\.requestPermission\(\)[\s\S]*enable\.addEventListener\(["']click["'], \(\) => void enableNotifications\(enable\)\)/,
  'notification permission must only be requested from the explicit enable click'
);
assert.match(pushUi, /isIosDevice\(\) && !isStandalone\(\)/);
assert.match(feedHtml, /Add to Home Screen/);
assert.match(groupsHtml, /Add to Home Screen/);
for (const [name, html] of [
  ['feed', feedHtml],
  ['groups', groupsHtml],
]) {
  assert.match(
    html,
    /class="push-notification-actions" aria-busy="true"/,
    `${name} push actions must honestly report that device state is still loading`
  );
  assert.match(
    html,
    /data-push-enable hidden>Enable notifications/,
    `${name} must not show Enable before the subscription check resolves`
  );
  assert.match(
    html,
    /data-push-disable hidden>Disable notifications/,
    `${name} must not show Disable before the subscription check resolves`
  );
}

console.log(
  'PASS - push delivery covers published Community Tools and teaching, is parish-scoped, excludes group authors, prunes expired endpoints, and requires explicit opt-in'
);
