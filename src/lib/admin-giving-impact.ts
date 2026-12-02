import { d1, d1All, type DatabaseReadEnv } from './database-reads.js';
import type {
  AdminChurchGivingComparison,
  AdminGivingFunnel,
  AdminGivingImpact,
  AdminPaymentAttention,
  AdminParishGivingMetrics,
  AdminRecurringGivingMetrics,
  ReportedOutsideGiving,
} from './admin-giving-impact-contracts.js';
import { OUTSIDE_SELECT } from './outside-gift-reads.js';
import { recurringExpectedDays } from './recurring-health.js';
import { csvCell } from './monthly-giving-csv.js';

type GivingImpactRow = {
  month: string | null;
  parishId: string | null;
  name: string | null;
  cents: number;
  giftCount: number;
  giverCount: number | null;
};

const ONLINE_GIFTS_SQL = `
      SELECT parish_id, offering.id AS gift_id,
        COALESCE(NULLIF(json_extract(data, '$.paidAt'), ''),
                 NULLIF(json_extract(data, '$.completedAt'), ''), created_at) AS paid_at,
        NULLIF(lower(trim(donor_email)), '') AS giver,
        NULLIF(trim(json_extract(data, '$.campaign')), '') AS campaign,
        NULLIF(json_extract(data, '$.parishName'), '') AS parish_name,
        CAST(COALESCE(json_extract(data, '$.giftAmountCents'),
                      json_extract(data, '$.amountCents'), 0) AS INTEGER)
          - MAX(0, CAST(COALESCE(json_extract(data, '$.refundedCents'), 0) AS INTEGER)) AS cents
      FROM donor_offerings AS offering
      WHERE COALESCE(parish_id, '') <> ''
        AND COALESCE(NULLIF(payment_status, ''), status)
          IN ('paid', 'succeeded', 'complete', 'completed', 'partially_refunded')
        AND COALESCE(json_extract(data, '$.recordType'), '') <> 'subscription_setup'
        AND COALESCE(json_extract(data, '$.source'), '') <> 'outside'
        AND lower(COALESCE(json_extract(data, '$.currency'), 'usd')) = 'usd'
        AND COALESCE(json_extract(data, '$.stripeLivemode'), 1) <> 0
        AND id NOT GLOB 'demo_*' AND id NOT GLOB 'fiacre-don-*'
        AND id NOT IN ('off_jul_stew_2026', 'off_jul_campaign_2026', 'off_jul_candle_2026')
        AND COALESCE(payment_intent_id, '') NOT GLOB 'pi_demo_*'
        AND COALESCE(payment_intent_id, '') NOT GLOB 'pi_fiacre_*'
        AND id NOT GLOB 'cs_test_*'
        AND COALESCE(checkout_session_id, '') NOT GLOB 'cs_test_*'
        AND NOT EXISTS (
          SELECT 1 FROM donor_offerings AS setup
          WHERE setup.stripe_subscription_id = offering.stripe_subscription_id
            AND setup.stripe_subscription_id <> ''
            AND setup.checkout_session_id GLOB 'cs_test_*'
        )
`;

function monthlyGivingSeries(now: Date, months: number) {
  return Array.from({ length: months }, (_, index) => ({
    month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1) + index, 1))
      .toISOString()
      .slice(0, 7),
    cents: 0,
    giftCount: 0,
  }));
}

export async function loadAdminGivingImpact(env: DatabaseReadEnv, now = new Date()): Promise<AdminGivingImpact | null> {
  if (!d1(env)) return null;
  const monthly = monthlyGivingSeries(now, 12);

  // Keep donor emails inside the database. The platform count deduplicates
  // across parishes, while the parish counts deduplicate within each parish.
  const rows = await d1All<GivingImpactRow>(
    env,
    `
    WITH gifts AS (${ONLINE_GIFTS_SQL}), positive_gifts AS (
      SELECT *, strftime('%Y-%m', paid_at) AS month FROM gifts WHERE cents > 0
    ), parish_names AS (
      SELECT parish_id, MAX(parish_name) AS name
      FROM registrations WHERE COALESCE(parish_id, '') <> '' GROUP BY parish_id
    ), parish_totals AS (
      SELECT parish_id, MAX(parish_name) AS name, SUM(cents) AS cents,
        COUNT(*) AS giftCount, COUNT(DISTINCT giver) AS giverCount
      FROM positive_gifts GROUP BY parish_id
    ), parishes AS (
      SELECT parish_id FROM parish_names UNION SELECT parish_id FROM parish_totals
    )
    SELECT NULL AS month, NULL AS parishId, NULL AS name, COALESCE(SUM(cents), 0) AS cents,
      COUNT(*) AS giftCount, COUNT(DISTINCT giver) AS giverCount
    FROM positive_gifts
    UNION ALL
    SELECT NULL, parishes.parish_id, COALESCE(NULLIF(parish_names.name, ''), parish_totals.name, parishes.parish_id),
      COALESCE(parish_totals.cents, 0), COALESCE(parish_totals.giftCount, 0),
      COALESCE(parish_totals.giverCount, 0)
    FROM parishes
    LEFT JOIN parish_names USING (parish_id)
    LEFT JOIN parish_totals USING (parish_id)
    UNION ALL
    SELECT month, NULL, NULL, SUM(cents), COUNT(*), NULL
    FROM positive_gifts WHERE month BETWEEN ?1 AND ?2 GROUP BY month
    ORDER BY cents DESC, name, parishId
  `,
    monthly[0].month,
    monthly[11].month
  );

  const total = rows.find((row) => row.parishId === null && row.month === null);
  if (!total) return null;
  const monthlyTotals = new Map(rows.filter((row) => row.month).map((row) => [row.month, row]));
  for (const entry of monthly) {
    const totals = monthlyTotals.get(entry.month);
    if (totals) {
      entry.cents = totals.cents;
      entry.giftCount = totals.giftCount;
    }
  }
  const parishes = rows
    .filter((row) => row.parishId !== null)
    .map(({ parishId, name, cents, giftCount, giverCount }) => ({
      parishId: parishId!,
      name: name || parishId!,
      cents,
      giftCount,
      giverCount: giverCount ?? 0,
    }));
  return { cents: total.cents, giftCount: total.giftCount, giverCount: total.giverCount ?? 0, parishes, monthly };
}

export async function loadAdminParishGivingMetrics(
  env: DatabaseReadEnv,
  parishId: string,
  now = new Date()
): Promise<AdminParishGivingMetrics | null> {
  if (!d1(env) || !parishId) return null;
  const year = now.getUTCFullYear();
  const yearStart = `${year}-01-01`;
  const monthly = monthlyGivingSeries(now, 6);
  const trendStart = `${monthly[0].month}-01`;
  const asOf = now.toISOString();
  const rows = await d1All<{
    month: string | null;
    cents: number;
    giftCount: number;
    giverCount: number;
    repeatGiverCount: number;
    lastGiftAt: string | null;
    campaign: string | null;
  }>(
    env,
    `WITH gifts AS (${ONLINE_GIFTS_SQL} AND parish_id = ?1),
      dated_gifts AS (
        SELECT cents, giver, campaign, strftime('%Y-%m-%dT%H:%M:%fZ', paid_at) AS paid_at
        FROM gifts
        WHERE cents > 0
      ), reporting_gifts AS (
        SELECT *, substr(paid_at, 1, 7) AS month
        FROM dated_gifts WHERE paid_at >= MIN(?2, ?3) AND paid_at <= ?4
      ), year_gifts AS (
        SELECT * FROM reporting_gifts WHERE paid_at >= ?2
      ), top_campaigns AS (
        SELECT campaign, SUM(cents) AS cents, COUNT(*) AS giftCount FROM year_gifts
        WHERE campaign IS NOT NULL GROUP BY campaign
        ORDER BY cents DESC, campaign LIMIT 5
      )
      SELECT NULL AS month, NULL AS campaign, COALESCE(SUM(cents), 0) AS cents, COUNT(*) AS giftCount,
        COUNT(DISTINCT giver) AS giverCount, MAX(paid_at) AS lastGiftAt,
        (SELECT COUNT(*) FROM (
          SELECT giver FROM year_gifts WHERE giver IS NOT NULL GROUP BY giver HAVING COUNT(*) > 1
        )) AS repeatGiverCount
      FROM year_gifts
      UNION ALL
      SELECT month, NULL, SUM(cents), COUNT(*), 0, NULL, 0
      FROM reporting_gifts WHERE paid_at >= ?3 GROUP BY month
      UNION ALL
      SELECT NULL, campaign, cents, giftCount, 0, NULL, 0 FROM top_campaigns`,
    parishId,
    yearStart,
    trendStart,
    asOf
  );
  const totals = rows.find((row) => row.month === null && row.campaign === null);
  if (!totals) return null;
  const byMonth = new Map(rows.filter((row) => row.month).map((row) => [row.month, row]));
  return {
    asOf,
    year,
    cents: totals.cents,
    giftCount: totals.giftCount,
    giverCount: totals.giverCount,
    repeatGiverCount: totals.repeatGiverCount,
    lastGiftAt: totals.lastGiftAt,
    monthly: monthly.map((entry) => {
      const totals = byMonth.get(entry.month);
      return totals ? { ...entry, cents: totals.cents, giftCount: totals.giftCount } : entry;
    }),
    campaigns: rows
      .filter((row) => row.campaign !== null)
      .map((row) => ({ name: row.campaign!, cents: row.cents, giftCount: row.giftCount })),
  };
}

export async function loadAdminChurchGivingComparison(
  env: DatabaseReadEnv,
  now = new Date()
): Promise<AdminChurchGivingComparison | null> {
  if (!d1(env)) return null;
  const year = now.getUTCFullYear();
  const yearStart = `${year}-01-01`;
  const [previous, latest] = monthlyGivingSeries(now, 3);
  const asOf = now.toISOString();
  const [online, outside] = await Promise.all([
    d1All<Omit<AdminChurchGivingComparison['churches'][number], 'outsideCents'>>(
      env,
      `WITH gifts AS (${ONLINE_GIFTS_SQL}
        AND parish_id IN (SELECT parish_id FROM registrations WHERE parish_id <> '')
      ), dated_gifts AS (
        SELECT parish_id, cents, giver, strftime('%Y-%m-%dT%H:%M:%fZ', paid_at) AS paid_at
        FROM gifts WHERE cents > 0
      )
      SELECT parish_id AS parishId,
        SUM(CASE WHEN paid_at >= ?1 THEN cents ELSE 0 END) AS cents,
        SUM(CASE WHEN paid_at >= ?1 THEN 1 ELSE 0 END) AS giftCount,
        COUNT(DISTINCT CASE WHEN paid_at >= ?1 THEN giver END) AS giverCount,
        SUM(CASE WHEN substr(paid_at, 1, 7) = ?3 THEN cents ELSE 0 END) AS latestMonthCents,
        SUM(CASE WHEN substr(paid_at, 1, 7) = ?2 THEN cents ELSE 0 END) AS previousMonthCents
      FROM dated_gifts
      WHERE paid_at >= MIN(?1, ?2 || '-01') AND paid_at <= ?4
      GROUP BY parish_id`,
      yearStart,
      previous.month,
      latest.month,
      asOf
    ),
    loadReportableOutsideTotals(env, asOf).catch((error: unknown) => {
      console.error('Admin outside giving comparison failed', error);
      return null;
    }),
  ]);
  const churches = new Map(online.map((row) => [row.parishId, { ...row, outsideCents: 0 }]));
  for (const row of outside ?? []) {
    const current = churches.get(row.parishId);
    if (current) current.outsideCents = row.cents;
    else
      churches.set(row.parishId, {
        parishId: row.parishId,
        cents: 0,
        giftCount: 0,
        giverCount: 0,
        latestMonthCents: 0,
        previousMonthCents: 0,
        outsideCents: row.cents,
      });
  }
  return {
    asOf,
    year,
    latestMonth: latest.month,
    previousMonth: previous.month,
    outsideAvailable: outside !== null,
    churches: [...churches.values()],
  };
}

function loadReportableOutsideTotals(env: DatabaseReadEnv, asOf: string, parishId = '') {
  return d1All<{ parishId: string; cents: number; giftCount: number }>(
    env,
    `SELECT parish_id AS parishId, SUM(amount_cents) AS cents, COUNT(*) AS giftCount
     FROM (${OUTSIDE_SELECT})
     WHERE entry_date >= ?1 AND entry_date <= ?2 AND record_state = 'active'
       AND contribution_eligible = 1 AND amount_cents > 0
       AND (?3 = '' OR parish_id = ?3)
       AND parish_id IN (SELECT parish_id FROM registrations WHERE parish_id <> '')
     GROUP BY parish_id`,
    `${asOf.slice(0, 4)}-01-01`,
    asOf.slice(0, 10),
    parishId
  );
}

export async function loadAdminReportedOutsideGiving(
  env: DatabaseReadEnv,
  parishId: string,
  now = new Date()
): Promise<ReportedOutsideGiving | null> {
  if (!d1(env) || !parishId) return null;
  const asOf = now.toISOString();
  const [totals] = await loadReportableOutsideTotals(env, asOf, parishId);
  return { asOf, cents: totals?.cents ?? 0, giftCount: totals?.giftCount ?? 0 };
}

export async function loadAdminGivingFunnel(
  env: DatabaseReadEnv,
  parishId: string,
  now = new Date()
): Promise<AdminGivingFunnel | null> {
  if (!d1(env) || !parishId) return null;
  const rows = await d1All<{
    campaign: string | null;
    giverCount: number;
    fullWindow: number;
    madeSecondGift: number;
  }>(
    env,
    `WITH gifts AS (${ONLINE_GIFTS_SQL} AND parish_id = ?1),
      dated_gifts AS (
        SELECT giver, campaign, gift_id, julianday(paid_at) AS gift_day
        FROM gifts WHERE cents > 0 AND giver IS NOT NULL AND julianday(paid_at) <= julianday(?3)
      ), ordered_gifts AS (
        SELECT campaign, gift_day,
          ROW_NUMBER() OVER plan AS receipt,
          LEAD(gift_day) OVER plan AS next_gift_day
        FROM dated_gifts WINDOW plan AS (PARTITION BY giver ORDER BY gift_day, gift_id)
      ), first_gifts AS (
        SELECT campaign, gift_day, next_gift_day FROM ordered_gifts
        WHERE receipt = 1 AND gift_day >= julianday(?2)
      ), campaigns AS (
        SELECT campaign, COUNT(*) AS giverCount FROM first_gifts
        WHERE campaign IS NOT NULL GROUP BY campaign ORDER BY giverCount DESC, campaign LIMIT 5
      )
      SELECT NULL AS campaign, COUNT(*) AS giverCount,
        COUNT(CASE WHEN gift_day <= julianday(?3) - 30 THEN 1 END) AS fullWindow,
        COUNT(CASE WHEN gift_day <= julianday(?3) - 30 AND next_gift_day <= gift_day + 30 THEN 1 END) AS madeSecondGift
      FROM first_gifts
      UNION ALL
      SELECT campaign, giverCount, 0, 0 FROM campaigns`,
    parishId,
    `${now.getUTCFullYear()}-01-01`,
    now.toISOString()
  );
  const totals = rows.find((row) => row.campaign === null);
  if (!totals) return null;
  return {
    firstTimeGivers: totals.giverCount,
    observedThirtyDays: totals.fullWindow,
    madeSecondGiftWithinThirtyDays: totals.madeSecondGift,
    firstGiftCampaigns: rows
      .filter((row) => row.campaign !== null)
      .map((row) => ({ name: row.campaign!, giverCount: row.giverCount })),
  };
}

export async function loadAdminRecurringGivingMetrics(
  env: DatabaseReadEnv,
  parishId: string,
  now = new Date()
): Promise<AdminRecurringGivingMetrics | null> {
  if (!d1(env) || !parishId) return null;
  const latestPlans = await d1All<{ state: string; frequency: string; date: string }>(
    env,
    `WITH records AS (
       SELECT id, stripe_subscription_id,
         COALESCE(NULLIF(payment_status, ''), status) AS state,
         COALESCE(json_extract(data, '$.frequency'), '') AS frequency,
         COALESCE(NULLIF(json_extract(data, '$.paidAt'), ''),
           NULLIF(json_extract(data, '$.completedAt'), ''),
           NULLIF(json_extract(data, '$.failedAt'), ''), created_at) AS date
       FROM donor_offerings
       WHERE parish_id = ?1 AND stripe_subscription_id <> ''
         AND COALESCE(json_extract(data, '$.stripeLivemode'), 1) <> 0
         AND COALESCE(checkout_session_id, '') NOT GLOB 'cs_test_*'
         AND stripe_subscription_id NOT GLOB 'sub_demo_*'
         AND ID NOT GLOB 'demo_*' AND ID NOT GLOB 'fiacre-don-*'
     ), ranked AS (
       SELECT *, ROW_NUMBER() OVER (
         PARTITION BY stripe_subscription_id
         ORDER BY julianday(date) DESC,
           CASE WHEN state IN ('cancelled', 'canceled') THEN 0
                WHEN state IN ('paid', 'succeeded', 'complete', 'completed', 'partially_refunded') THEN 1
                ELSE 2 END,
           id
       ) AS position
       FROM records WHERE julianday(date) <= julianday(?2)
     )
     SELECT state, frequency, date FROM ranked WHERE position = 1`,
    parishId,
    now.toISOString()
  );
  const year = now.getUTCFullYear();
  const summary = { active: 0, paymentNeeded: 0, unconfirmed: 0, cancelledThisYear: 0 };
  for (const plan of latestPlans) {
    const date = new Date(plan.date);
    if (['canceled', 'cancelled'].includes(plan.state)) {
      if (date.getUTCFullYear() === year) summary.cancelledThisYear += 1;
    } else if (['failed', 'payment_failed', 'past_due'].includes(plan.state)) {
      summary.paymentNeeded += 1;
    } else if (
      ['paid', 'succeeded', 'complete', 'completed', 'partially_refunded'].includes(plan.state) &&
      now.getTime() - date.getTime() <= recurringExpectedDays(plan.frequency) * 86400000
    ) {
      summary.active += 1;
    } else {
      summary.unconfirmed += 1;
    }
  }
  return summary;
}

export async function loadAdminPaymentAttention(
  env: DatabaseReadEnv,
  now = new Date()
): Promise<AdminPaymentAttention | null> {
  if (!d1(env)) return null;
  const asOf = now.toISOString();
  const failedSince = new Date(now.getTime() - 30 * 86400000).toISOString();
  const churches = await d1All<AdminPaymentAttention['churches'][number]>(
    env,
    `WITH records AS (
      SELECT parish_id, COALESCE(NULLIF(payment_status, ''), status) AS state,
         COALESCE(NULLIF(json_extract(data, '$.failedAt'), ''), created_at) AS failed_at
      FROM donor_offerings
      WHERE parish_id IN (SELECT parish_id FROM registrations WHERE parish_id <> '')
        AND COALESCE(json_extract(data, '$.stripeLivemode'), 1) <> 0
        AND COALESCE(json_extract(data, '$.source'), '') <> 'outside'
        AND COALESCE(json_extract(data, '$.recordType'), '') <> 'subscription_setup'
        AND COALESCE(checkout_session_id, '') NOT GLOB 'cs_test_*'
        AND COALESCE(payment_intent_id, '') NOT GLOB 'pi_demo_*'
        AND COALESCE(payment_intent_id, '') NOT GLOB 'pi_fiacre_*'
        AND id NOT GLOB 'demo_*' AND id NOT GLOB 'fiacre-don-*'
    )
    SELECT parish_id AS parishId,
      COUNT(CASE WHEN state IN ('failed','payment_failed','past_due')
        AND julianday(failed_at) BETWEEN julianday(?1) AND julianday(?2) THEN 1 END) AS failedGifts,
      COUNT(CASE WHEN state = 'disputed' THEN 1 END) AS openDisputes
    FROM records GROUP BY parish_id HAVING failedGifts > 0 OR openDisputes > 0`,
    failedSince,
    asOf
  );
  return { asOf, failedSince, churches };
}

export function validGivingReportDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

export async function buildChurchGivingCsv(env: DatabaseReadEnv, start: string, end: string, parishId: string) {
  if (!d1(env)) return null;
  const rows = await d1All<{
    parishId: string;
    parishName: string;
    platformCents: number;
    platformGifts: number;
    platformGivers: number;
    outsideCents: number;
    outsideGifts: number;
  }>(
    env,
    `WITH churches AS (
        SELECT parish_id, MAX(parish_name) AS parish_name FROM registrations
        WHERE parish_id <> '' AND (?3 = '' OR parish_id = ?3) GROUP BY parish_id
      ), platform_gifts AS (
        ${ONLINE_GIFTS_SQL} AND parish_id IN (SELECT parish_id FROM churches)
      ), platform_totals AS (
        SELECT parish_id, SUM(cents) AS cents, COUNT(*) AS gifts, COUNT(DISTINCT giver) AS givers
        FROM platform_gifts WHERE cents > 0 AND date(paid_at) BETWEEN ?1 AND ?2 GROUP BY parish_id
      ), outside_totals AS (
        SELECT parish_id, SUM(amount_cents) AS cents, COUNT(*) AS gifts FROM (${OUTSIDE_SELECT})
        WHERE entry_date BETWEEN ?1 AND ?2 AND record_state = 'active'
          AND contribution_eligible = 1 AND amount_cents > 0 AND parish_id IN (SELECT parish_id FROM churches)
        GROUP BY parish_id
      )
      SELECT churches.parish_id AS parishId, COALESCE(churches.parish_name, churches.parish_id) AS parishName,
        COALESCE(platform_totals.cents, 0) AS platformCents, COALESCE(platform_totals.gifts, 0) AS platformGifts,
        COALESCE(platform_totals.givers, 0) AS platformGivers, COALESCE(outside_totals.cents, 0) AS outsideCents,
        COALESCE(outside_totals.gifts, 0) AS outsideGifts
      FROM churches LEFT JOIN platform_totals USING (parish_id) LEFT JOIN outside_totals USING (parish_id)
      ORDER BY parishName COLLATE NOCASE, parishId`,
    start,
    end,
    parishId
  );
  const header = [
    'Church',
    'Parish ID',
    'Period start (UTC)',
    'Period end (UTC)',
    'Platform gifts USD after refunds',
    'Reported outside giving USD',
    'Platform gift count',
    'Recorded outside gift count',
    'Unique platform givers',
    'Platform share of recorded giving percent',
  ];
  const data = rows.map((row) => [
    row.parishName,
    row.parishId,
    start,
    end,
    (row.platformCents / 100).toFixed(2),
    (row.outsideCents / 100).toFixed(2),
    row.platformGifts,
    row.outsideGifts,
    row.platformGivers,
    row.platformCents + row.outsideCents
      ? ((100 * row.platformCents) / (row.platformCents + row.outsideCents)).toFixed(2)
      : '',
  ]);
  return {
    matched: rows.length,
    csv: '\uFEFF' + [header, ...data].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n',
  };
}
