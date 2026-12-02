import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mock } from 'node:test';
import { handleDonorFastReminder, handleParishFastReminders } from '../src/handlers/fast-reminders.js';
import { issueDonorSession } from '../src/lib/donor-sessions.js';
import { fastReminderOccurrence } from '../src/lib/fast-reminder-calendar.js';
import { issueParishDashboardSession } from '../src/lib/parish-sessions.js';
import { runFastReminders } from '../src/operations/fast-reminders.js';
import { verifyBarriers } from '../src/portability/closure.js';
import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';

const sendTime = Date.parse('2026-11-15T00:00:00Z');
const revised = fastReminderOccurrence('nativity-fast-begins', 'gregorian', 'America/Chicago', 18, sendTime);
assert.equal(revised.fastDate, '2026-11-15');
assert.equal(revised.scheduledAt, sendTime);
assert.equal(
  fastReminderOccurrence('nativity-fast-begins', 'julian', 'America/Chicago', 18, sendTime).fastDate,
  '2026-11-28'
);
assert.equal(
  fastReminderOccurrence(
    'apostles-fast-start',
    'gregorian',
    'America/Chicago',
    18,
    Date.parse('2024-01-01')
  ).fastDate.slice(0, 4),
  '2025'
);

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON; CREATE TABLE parish_data_closures (parish_id TEXT PRIMARY KEY, state TEXT);');
for (const name of [
  '0001_production_records',
  '0069_push_subscriptions',
  '0139_myagapay_push_preferences',
  '0143_fast_almsgiving_reminders',
]) {
  sqlite.exec(readFileSync(new URL('../migrations/' + name + '.sql', import.meta.url), 'utf8'));
}
const db = {
  prepare(sql) {
    let params = [];
    let orderedParams = [];
    const prepared = sqlite.prepare(
      sql.replace(/\?(\d+)/g, (_, index) => {
        orderedParams.push(Number(index) - 1);
        return '?';
      })
    );
    const bindings = () => (orderedParams.length ? orderedParams.map((index) => params[index]) : params);
    return {
      bind(...values) {
        params = values;
        return this;
      },
      first() {
        return prepared.get(...bindings()) || null;
      },
      all() {
        return { results: prepared.all(...bindings()) };
      },
      run() {
        return { success: true, meta: { changes: prepared.run(...bindings()).changes } };
      },
      fields: prepared.columns().length,
    };
  },
  async batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const result = statements.map((statement) => (statement.fields ? statement.all() : statement.run()));
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
};
const env = {
  AGAPAY_DB: db,
  AGAPAY_RATE_LIMITER: memoryRateLimiter(),
  VAPID_PUBLIC_KEY: 'test',
  VAPID_PRIVATE_KEY: 'test',
};
let now = sendTime - 60_000;
const dateMock = mock.method(Date, 'now', () => now);
try {
  await verifyBarriers(
    db,
    [
      'parish_fast_reminders',
      'parish_fast_reminder_runs',
      'parish_fast_reminder_deliveries',
      'parish_fast_reminder_responses',
    ].map((name) => ({ name }))
  );
  let staff = await issueParishDashboardSession({
    parishId: 'parish-a',
    parishName: 'Sample Parish',
    status: 'verified',
    givingStatus: 'active',
    subscriptionTier: 'parish',
    subscriptionStatus: 'active',
    timezone: 'America/Chicago',
    liturgicalCalendar: 'gregorian',
    funds: [{ id: 'benevolence-fund', name: 'Benevolence Fund', enabled: true }],
  });
  sqlite
    .prepare('INSERT INTO registrations(reference,parish_id,updated_at,data) VALUES(?,?,?,?)')
    .run('reg-a', 'parish-a', new Date(now).toISOString(), JSON.stringify(staff.registration));
  const donors = {};
  for (const [email, parish] of [
    ['opted@example.test', 'parish-a'],
    ['declined@example.test', 'parish-a'],
    ['elsewhere@example.test', 'parish-b'],
  ]) {
    const { token } = await issueDonorSession(env, {
      email,
      defaultParishId: parish,
      emailVerifiedAt: new Date(now).toISOString(),
    });
    donors[email] = token;
    sqlite
      .prepare(
        `INSERT INTO push_subscriptions (id,parish_id,donor_id,endpoint,p256dh,auth,notify_fasts)
      VALUES (?,?,?,?,?,?,?)`
      )
      .run(
        email,
        'parish-a',
        email,
        'https://push.example.test/' + email,
        'x',
        'y',
        Number(email !== 'declined@example.test')
      );
  }
  const staffApi = (method, body, parish = 'parish-a') =>
    handleParishFastReminders(
      new Request('https://test.invalid/dashboard', {
        method,
        headers: { Authorization: 'Bearer ' + staff.token },
        body: body && JSON.stringify(body),
      }),
      env,
      parish
    );
  const config = {
    fastId: 'nativity-fast-begins',
    hour: 18,
    enabled: true,
    fundId: 'benevolence-fund',
    note: 'Help stock the parish food pantry.',
    showSignups: false,
  };
  assert.equal((await staffApi('PUT', { ...config, fundId: 'missing' })).status, 422);
  assert.equal((await staffApi('PUT', config)).status, 200);
  assert.equal((await staffApi('GET', undefined, 'parish-b')).status, 401);

  const pushed = [];
  const deliver = async (_env, subscriptions, notification) => {
    pushed.push({ subscriptions, notification });
    return { sent: 1 };
  };
  await runFastReminders(env, now, deliver);
  assert.equal(pushed.length, 0);
  now = sendTime;
  await runFastReminders(env, now, deliver);
  await runFastReminders(env, now, deliver);
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].subscriptions[0].donor_id, 'opted@example.test');
  assert.equal(pushed[0].notification.ttl, 6 * 60 * 60);
  const id = new URL(pushed[0].notification.url, 'https://test.invalid').searchParams.get('fastReminder');
  const donorApi = (email, action) =>
    handleDonorFastReminder(
      new Request('https://test.invalid/donor', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + donors[email], 'X-AGAPAY-Donor-Email': email },
        body: JSON.stringify({ id, action }),
      }),
      env
    );
  now += 3_600_000;
  assert.equal((await donorApi('elsewhere@example.test', 'open')).status, 404);
  await donorApi('declined@example.test', 'open');
  const reminder = await (await donorApi('opted@example.test', 'open')).json();
  assert.equal(new URL(reminder.give, 'https://test.invalid').searchParams.get('fund'), 'benevolence-fund');
  assert.match(reminder.note, /food pantry/);
  await donorApi('opted@example.test', 'open');
  await donorApi('opted@example.test', 'give');

  now = sendTime + 2 * 86_400_000;
  staff = await issueParishDashboardSession(staff.registration);
  sqlite
    .prepare('UPDATE registrations SET data=? WHERE parish_id=?')
    .run(JSON.stringify(staff.registration), 'parish-a');
  for (const [id, email, offset, amount, status, fundId] of [
    ['before', 'opted@example.test', -2, 5000, 'paid', config.fundId],
    ['after', 'opted@example.test', 2, 12000, 'paid', config.fundId],
    ['organic', 'declined@example.test', 4, 3000, 'paid', config.fundId],
    ['too-early', 'opted@example.test', 0.5, 1000, 'paid', config.fundId],
    ['refunded', 'opted@example.test', 6, 8000, 'refunded', config.fundId],
    ['outside-window', 'opted@example.test', 49, 9000, 'paid', config.fundId],
    ['other-fund', 'opted@example.test', 8, 8000, 'paid', 'other'],
  ]) {
    const date = new Date(sendTime + offset * 3_600_000).toISOString();
    sqlite
      .prepare(
        'INSERT INTO donor_offerings(id,donor_email,parish_id,payment_status,created_at,updated_at,data) VALUES(?,?,?,?,?,?,?)'
      )
      .run(id, email, 'parish-a', status, date, date, JSON.stringify({ giftAmountCents: amount, fundId }));
  }
  const dashboardResponse = await staffApi('GET');
  assert.equal(dashboardResponse.status, 200);
  const dashboard = await dashboardResponse.json();
  assert.equal(dashboard.subscribers, 1);
  assert.equal(dashboard.runs.length, 1);
  const [run] = dashboard.runs;
  assert.deepEqual({ ...run.delivery }, { eligible: 1, sent: 1, failed: 0, skipped: 0, attempting: 0 });
  assert.deepEqual({ ...run.responses }, { opens: 1, give_clicks: 1, serve_clicks: 0 });
  assert.deepEqual(
    { ...run.alms },
    { before_cents: 5000, after_cents: 16000, after_gifts: 3, matched_cents: 12000, matched_gifts: 1 }
  );
  assert.equal(run.elapsed, 2 * 86_400_000);
  assert.doesNotMatch(JSON.stringify(dashboard), /opted@example\.test/);
} finally {
  dateMock.mock.restore();
  sqlite.close();
}
console.log('PASS - fast-reminder calendars, scoped opt-in delivery, repeat sends, and aggregate almsgiving metrics');
