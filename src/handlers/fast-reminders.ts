import type { ParishRegistration } from './parish-operation-contracts.js';
import { requireActiveMembership } from '../lib/authorization.js';
import {
  getBearerToken,
  json,
  normalizeEmail,
  rateLimit,
  resolveParishDashboardSession,
  unauthorized,
} from '../lib/core.js';
import {
  FAST_IDS,
  FAST_NAMES,
  FAST_NOTIFICATION_BODY,
  FAST_REPORT_WINDOW,
  fastReminderOccurrence,
  type FastId,
} from '../lib/fast-reminder-calendar.js';
import { signupsEnabledFor } from '../lib/entitlements.js';
import { validTimeZone } from './parish-events-shared.js';
import {
  findRegistrationByParishId,
  isCandleGivingFund,
  isGeneralGivingFund,
  parishFromRegistration,
  requireDonor,
} from './parish.js';

export interface FastRule {
  parish_id: string;
  fast_id: FastId;
  enabled: number;
  send_hour: number;
  time_zone: string;
  note: string;
  fund_id: string;
  show_signups: number;
  check_at: number;
  revision: string;
}
export interface FastRun {
  id: string;
  parish_id: string;
  fast_id: FastId;
  fast_date: string;
  scheduled_at: number;
  send_until: number;
  fund_id: string;
  fund_name: string;
  note: string;
  show_signups: number;
}

const reply = (body: object, status = 200) =>
  json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' } });

export function fastReminderFunds(registration: ParishRegistration) {
  const parish = parishFromRegistration(registration);
  return (parish?.funds || []).flatMap((fund) => {
    const id = String(fund.id || fund.code || '');
    if (!id || isGeneralGivingFund(fund) || isCandleGivingFund(fund)) return [];
    return [{ id, name: String(fund.name || id) }];
  });
}

export function fastReminderContext(registration: ParishRegistration, override = '') {
  const timezone = String(override || registration.timezone || '').trim();
  const validTimezone = validTimeZone(timezone);
  return {
    timezone: validTimezone,
    calendar: String(registration.liturgicalCalendar || 'julian'),
    signups: signupsEnabledFor(registration),
    timezoneSet: Boolean(timezone && timezone === validTimezone),
  };
}

async function fastRunMetrics(db: D1Database, run: FastRun, now: number) {
  const elapsed = Math.min(FAST_REPORT_WINDOW, Math.max(0, now - run.scheduled_at));
  const from = new Date(run.scheduled_at - elapsed).toISOString();
  const midpoint = new Date(run.scheduled_at).toISOString();
  const until = new Date(run.scheduled_at + elapsed).toISOString();
  const [deliveries, responses, alms] = await db.batch([
    db
      .prepare(
        `SELECT
      COUNT(*) AS eligible,
      COUNT(*) FILTER (WHERE state='sent') AS sent,
      COUNT(*) FILTER (WHERE state='failed') AS failed,
      COUNT(*) FILTER (WHERE state='skipped') AS skipped,
      COUNT(*) FILTER (WHERE state='attempting') AS attempting
      FROM parish_fast_reminder_deliveries WHERE run_id=?`
      )
      .bind(run.id),
    db
      .prepare(
        `SELECT COUNT(opened_at) AS opens, COUNT(giving_at) AS give_clicks, COUNT(serving_at) AS serve_clicks
      FROM parish_fast_reminder_responses WHERE run_id=?`
      )
      .bind(run.id),
    db
      .prepare(
        `WITH gifts AS (
      SELECT donor_email,
        COALESCE(NULLIF(json_extract(data,'$.paidAt'),''), NULLIF(json_extract(data,'$.completedAt'),''), created_at) AS gift_at,
        COALESCE(json_extract(data,'$.giftAmountCents'), json_extract(data,'$.amountCents'), 0) AS cents
      FROM donor_offerings
      WHERE parish_id=?1 AND (payment_status IN ('paid','succeeded') OR status IN ('paid','complete','completed'))
        AND COALESCE(status,'') NOT IN ('refunded','partially_refunded','disputed','chargeback')
        AND COALESCE(payment_status,'') NOT IN ('refunded','partially_refunded','disputed','chargeback')
        AND COALESCE(json_extract(data,'$.recordType'),'') <> 'subscription_setup'
        AND LOWER(COALESCE(json_extract(data,'$.currency'),'usd'))='usd'
        AND (json_extract(data,'$.fundId')=?2 OR
          (COALESCE(json_extract(data,'$.fundId'),'')='' AND LOWER(TRIM(json_extract(data,'$.fund')))=LOWER(?3)))
    )
    SELECT
      COALESCE(SUM(cents) FILTER (WHERE julianday(gift_at)<julianday(?5)),0) AS before_cents,
      COALESCE(SUM(cents) FILTER (WHERE julianday(gift_at)>=julianday(?5)),0) AS after_cents,
      COUNT(*) FILTER (WHERE julianday(gift_at)>=julianday(?5)) AS after_gifts,
      COALESCE(SUM(cents) FILTER (WHERE giving_at IS NOT NULL AND
        julianday(gift_at)>=julianday(giving_at / 1000.0,'unixepoch')),0) AS matched_cents,
      COUNT(*) FILTER (WHERE giving_at IS NOT NULL AND
        julianday(gift_at)>=julianday(giving_at / 1000.0,'unixepoch')) AS matched_gifts
    FROM gifts LEFT JOIN parish_fast_reminder_responses ON run_id=?7 AND donor_id=donor_email
    WHERE julianday(gift_at)>=julianday(?4) AND julianday(gift_at)<julianday(?6)`
      )
      .bind(run.parish_id, run.fund_id, run.fund_name, from, midpoint, until, run.id),
  ]);
  return { ...run, elapsed, delivery: deliveries.results[0], responses: responses.results[0], alms: alms.results[0] };
}

export async function handleParishFastReminders(request: Request, env: Partial<Env>, parishId: string) {
  if (!['GET', 'PUT'].includes(request.method)) return reply({ error: 'Method not allowed.' }, 405);
  const db = env.AGAPAY_DB;
  if (!db) return reply({ error: 'Fast reminders are unavailable.' }, 503);
  const limited = await rateLimit(request, env, 'parish-dashboard', { limit: 80, windowSeconds: 300 });
  if (limited) return limited;
  const found = await findRegistrationByParishId<ParishRegistration>(env, parishId);
  if (!found) return unauthorized();
  const { registration } = found;
  const session = await resolveParishDashboardSession(registration, getBearerToken(request));
  const primary = session?.accessType === 'primary_parish' || session?.accessType === '';
  if (!primary) {
    const member = await requireActiveMembership(request, env, parishId);
    if (!member?.capabilities.includes('parish.manage')) return unauthorized();
  }
  const context = fastReminderContext(registration);
  const funds = fastReminderFunds(registration);
  const now = Date.now();
  if (request.method === 'PUT') {
    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object') return reply({ error: 'Enter reminder settings.' }, 422);
    const input = raw as Record<string, unknown>;
    const id = FAST_IDS.find((fast) => fast === input.fastId);
    const override = typeof input.timezone === 'string' ? input.timezone.trim() : '';
    if (
      !id ||
      typeof input.enabled !== 'boolean' ||
      typeof input.showSignups !== 'boolean' ||
      typeof input.hour !== 'number' ||
      !Number.isInteger(input.hour) ||
      input.hour < 16 ||
      input.hour > 21 ||
      typeof input.note !== 'string' ||
      input.note.length > 600 ||
      typeof input.fundId !== 'string' ||
      input.fundId.length > 180
    )
      return reply({ error: 'Check the reminder settings and try again.' }, 422);
    if (override && (override.length > 100 || validTimeZone(override) !== override))
      return reply({ error: 'Enter a valid time zone, such as America/Chicago.' }, 422);
    if (input.enabled && !fastReminderContext(registration, override).timezoneSet)
      return reply({ error: 'Enter the parish’s time zone before enabling a reminder.' }, 422);
    if (input.enabled && !funds.some(({ id }) => id === input.fundId))
      return reply({ error: 'Choose an active designated almsgiving fund.' }, 422);
    if (input.enabled && input.showSignups && !context.signups)
      return reply({ error: 'Enable Parish Signups before adding the volunteer link.' }, 422);
    await db
      .prepare(
        `INSERT INTO parish_fast_reminders
      (parish_id,fast_id,enabled,send_hour,time_zone,note,fund_id,show_signups,revision,check_at)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(parish_id,fast_id) DO UPDATE SET
      enabled=excluded.enabled,send_hour=excluded.send_hour,time_zone=excluded.time_zone,note=excluded.note,fund_id=excluded.fund_id,
      show_signups=excluded.show_signups,revision=excluded.revision,check_at=excluded.check_at`
      )
      .bind(
        parishId,
        id,
        Number(input.enabled),
        input.hour,
        override,
        input.note.trim(),
        input.fundId,
        Number(input.showSignups),
        crypto.randomUUID(),
        now
      )
      .run();
    return reply({ ok: true });
  }
  const [rules, runs, subscribers] = await db.batch<FastRule & FastRun & { devices: number }>([
    db.prepare('SELECT * FROM parish_fast_reminders WHERE parish_id=?').bind(parishId),
    db
      .prepare('SELECT * FROM parish_fast_reminder_runs WHERE parish_id=? ORDER BY scheduled_at DESC LIMIT 12')
      .bind(parishId),
    db
      .prepare(
        `SELECT COUNT(*) AS devices FROM push_subscriptions p JOIN donors d ON d.email=p.donor_id
      WHERE p.parish_id=? AND d.default_parish_id=p.parish_id AND p.notify_fasts=1`
      )
      .bind(parishId),
  ]);
  return reply({
    ...context,
    funds,
    subscribers: subscribers.results[0]?.devices || 0,
    notificationBody: FAST_NOTIFICATION_BODY,
    fasts: FAST_IDS.map((id) => {
      const rule = rules.results.find((row) => row.fast_id === id);
      const occurrence = fastReminderOccurrence(
        id,
        context.calendar,
        rule?.time_zone || context.timezone,
        rule?.send_hour ?? 18,
        now
      );
      const alreadyScheduled = runs.results.some((run) => run.fast_id === id && run.fast_date === occurrence?.fastDate);
      return {
        id,
        name: FAST_NAMES[id],
        hour: rule?.send_hour ?? 18,
        timezone: rule?.time_zone || '',
        enabled: rule?.enabled === 1,
        note: rule?.note || '',
        fundId: rule?.fund_id || '',
        showSignups: rule?.show_signups === 1,
        fastDate: occurrence?.fastDate,
        alreadyScheduled,
      };
    }),
    runs: await Promise.all(runs.results.map((run) => fastRunMetrics(db, run, now))),
  });
}

export async function handleDonorFastReminder(request: Request, env: Partial<Env>) {
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const db = env.AGAPAY_DB;
  if (!db) return reply({ error: 'Fast reminders are unavailable.' }, 503);
  const limited = await rateLimit(request, env, 'donor-dashboard', { limit: 80, windowSeconds: 300 });
  if (limited) return limited;
  const donor = await requireDonor(request, env);
  if (!donor?.email || !donor.defaultParishId) return unauthorized();
  const raw: unknown = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object') return reply({ error: 'Reminder unavailable.' }, 404);
  const { id, action } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id) || !['open', 'give', 'serve'].includes(String(action)))
    return reply({ error: 'Reminder unavailable.' }, 404);
  const now = Date.now();
  const email = normalizeEmail(donor.email);
  const run = await db
    .prepare(
      `SELECT r.* FROM parish_fast_reminder_runs r
    WHERE r.id=? AND r.parish_id=? AND r.scheduled_at<=? AND r.scheduled_at>?`
    )
    .bind(id, donor.defaultParishId, now, now - FAST_REPORT_WINDOW)
    .first<FastRun>();
  if (!run) return reply({ error: 'This reminder has ended.' }, 404);
  const recipient = await db
    .prepare(
      `SELECT 1 FROM parish_fast_reminder_deliveries delivery
    JOIN push_subscriptions p ON p.id=delivery.subscription_id AND p.parish_id=delivery.parish_id
    WHERE delivery.run_id=? AND p.donor_id=? AND delivery.state IN ('sent','attempting') LIMIT 1`
    )
    .bind(id, email)
    .first();
  if (action === 'open') {
    if (recipient)
      await db
        .prepare(
          `INSERT INTO parish_fast_reminder_responses (parish_id,run_id,donor_id,opened_at)
      VALUES (?,?,?,?) ON CONFLICT DO NOTHING`
        )
        .bind(run.parish_id, id, email, now)
        .run();
    const found = await findRegistrationByParishId<ParishRegistration>(env, run.parish_id);
    const fund = found && fastReminderFunds(found.registration).find(({ id }) => id === run.fund_id);
    const signups = found && run.show_signups && signupsEnabledFor(found.registration);
    return reply({
      name: FAST_NAMES[run.fast_id],
      note: run.note,
      fund: fund?.name || '',
      give: fund
        ? '/myagapay/giving/give?' + new URLSearchParams({ parish: run.parish_id, giftType: 'fund', fund: fund.id })
        : '',
      serve: signups ? '/myagapay/signups' : '',
    });
  }
  const field = action === 'give' ? 'giving_at' : 'serving_at';
  if (recipient)
    await db
      .prepare(
        `UPDATE parish_fast_reminder_responses
    SET ${field}=COALESCE(${field},?) WHERE run_id=? AND donor_id=?`
      )
      .bind(now, id, email)
      .run();
  return reply({ ok: true });
}
