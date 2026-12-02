import { fastReminderContext, fastReminderFunds, type FastRule, type FastRun } from '../handlers/fast-reminders.js';
import type { ParishRegistration } from '../handlers/parish-operation-contracts.js';
import { findRegistrationByParishId } from '../handlers/parish.js';
import { FAST_NAMES, FAST_NOTIFICATION_BODY, fastReminderOccurrence } from '../lib/fast-reminder-calendar.js';
import { deliverPushNotifications, pushConfigured } from '../lib/push-notifications.js';

type FastEnvironment = Parameters<typeof deliverPushNotifications>[0];
interface Delivery extends FastRun {
  subscription_id: string;
  donor_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const CHECK_INTERVAL = 6 * 60 * 60_000;

async function prepareRun(db: D1Database, env: FastEnvironment, rule: FastRule, now: number) {
  const found = await findRegistrationByParishId<ParishRegistration>(env, rule.parish_id);
  const context = found && fastReminderContext(found.registration, rule.time_zone);
  const occurrence = context?.timezoneSet
    ? fastReminderOccurrence(rule.fast_id, context.calendar, context.timezone, rule.send_hour, now)
    : null;
  const due = occurrence && occurrence.scheduledAt <= now;
  const checkAt = !occurrence || due ? now + CHECK_INTERVAL : Math.min(now + CHECK_INTERVAL, occurrence.scheduledAt);
  const nextCheck = db
    .prepare(
      `UPDATE parish_fast_reminders SET check_at=?
    WHERE parish_id=? AND fast_id=? AND revision=?`
    )
    .bind(checkAt, rule.parish_id, rule.fast_id, rule.revision);
  const fund = due && found && fastReminderFunds(found.registration).find(({ id }) => id === rule.fund_id);
  if (!occurrence || !fund) {
    await nextCheck.run();
    return;
  }
  const runId = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO parish_fast_reminder_runs
       (id,parish_id,fast_id,fast_date,scheduled_at,send_until,fund_id,fund_name,note,show_signups)
       SELECT ?,parish_id,fast_id,?,?,?,?,?,note,? FROM parish_fast_reminders
       WHERE parish_id=? AND fast_id=? AND revision=? AND enabled=1
       ON CONFLICT(parish_id,fast_id,fast_date) DO NOTHING`
      )
      .bind(
        runId,
        occurrence.fastDate,
        occurrence.scheduledAt,
        occurrence.sendUntil,
        fund.id,
        fund.name,
        Number(Boolean(rule.show_signups && context?.signups)),
        rule.parish_id,
        rule.fast_id,
        rule.revision
      ),
    db
      .prepare(
        `INSERT INTO parish_fast_reminder_deliveries (parish_id,run_id,subscription_id,state)
      SELECT r.parish_id,r.id,p.id,'pending' FROM parish_fast_reminder_runs r
      JOIN push_subscriptions p ON p.parish_id=r.parish_id AND p.notify_fasts=1
      JOIN donors d ON d.email=p.donor_id AND d.default_parish_id=r.parish_id
      WHERE r.id=?`
      )
      .bind(runId),
    nextCheck,
  ]);
}

export async function runFastReminders(
  env: FastEnvironment,
  now = Date.now(),
  deliver: typeof deliverPushNotifications = deliverPushNotifications
) {
  const db = env.AGAPAY_DB;
  if (!db || !pushConfigured(env)) return;
  const { results: rules } = await db
    .prepare(
      `SELECT rule.* FROM parish_fast_reminders rule
    WHERE rule.enabled=1 AND rule.check_at<=?
      AND NOT EXISTS (SELECT 1 FROM parish_data_closures c WHERE c.parish_id=rule.parish_id)
    ORDER BY rule.check_at,rule.parish_id LIMIT 16`
    )
    .bind(now)
    .all<FastRule>();
  for (const rule of rules) await prepareRun(db, env, rule, now);

  const { results: deliveries } = await db
    .prepare(
      `SELECT r.*,delivery.subscription_id,p.donor_id,p.endpoint,p.p256dh,p.auth
    FROM parish_fast_reminder_deliveries delivery
    JOIN parish_fast_reminder_runs r ON r.id=delivery.run_id
    JOIN parish_fast_reminders rule ON rule.parish_id=r.parish_id AND rule.fast_id=r.fast_id AND rule.enabled=1
    JOIN push_subscriptions p ON p.id=delivery.subscription_id AND p.parish_id=r.parish_id AND p.notify_fasts=1
    JOIN donors d ON d.email=p.donor_id AND d.default_parish_id=r.parish_id
    WHERE delivery.state='pending' AND r.send_until>?
      AND NOT EXISTS (SELECT 1 FROM parish_data_closures c WHERE c.parish_id=r.parish_id)
    ORDER BY r.send_until,delivery.subscription_id LIMIT 60`
    )
    .bind(now)
    .all<Delivery>();
  for (let offset = 0; offset < deliveries.length; offset += 10) {
    await Promise.all(
      deliveries.slice(offset, offset + 10).map(async (delivery) => {
        // Claim before contacting the push service. An interrupted request has unknown delivery
        // status and must not cause a second notification on the next cron invocation.
        const claimed = await db
          .prepare(
            `UPDATE parish_fast_reminder_deliveries SET state='attempting'
        WHERE run_id=? AND subscription_id=? AND state='pending'
          AND EXISTS (SELECT 1 FROM push_subscriptions p JOIN donors d ON d.email=p.donor_id
            WHERE p.id=subscription_id AND p.parish_id=parish_fast_reminder_deliveries.parish_id
              AND d.default_parish_id=p.parish_id AND p.notify_fasts=1)
          AND EXISTS (SELECT 1 FROM parish_fast_reminders rule WHERE rule.parish_id=?
            AND rule.fast_id=? AND rule.enabled=1)
        RETURNING state`
          )
          .bind(delivery.id, delivery.subscription_id, delivery.parish_id, delivery.fast_id)
          .first();
        if (!claimed) return;
        const result = await deliver(env, [{ ...delivery, id: delivery.subscription_id }], {
          title: FAST_NAMES[delivery.fast_id] + ' begins tomorrow',
          body: FAST_NOTIFICATION_BODY,
          url: '/myagapay/parish-life?fastReminder=' + delivery.id,
          tag: 'fast-reminder-' + delivery.id,
          ttl: Math.max(0, Math.floor((delivery.send_until - Math.max(now, Date.now())) / 1000)),
        });
        const state = result.sent ? 'sent' : result.expired ? 'skipped' : 'failed';
        await db
          .prepare('UPDATE parish_fast_reminder_deliveries SET state=? WHERE run_id=? AND subscription_id=?')
          .bind(state, delivery.id, delivery.subscription_id)
          .run();
      })
    );
  }
  await db
    .prepare(
      `UPDATE parish_fast_reminder_deliveries SET state='skipped' WHERE state='pending'
    AND run_id IN (SELECT r.id FROM parish_fast_reminder_runs r WHERE r.send_until<=?
      AND NOT EXISTS (SELECT 1 FROM parish_data_closures c WHERE c.parish_id=r.parish_id))`
    )
    .bind(now)
    .run();
}
