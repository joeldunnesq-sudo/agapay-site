export type GiftPayoutLink = {
  giftId: string;
  payoutId: string;
  balanceTransactionId: string;
  netCents: number;
};

function giftPayoutMonthKey(parishId: string, stripeAccountId: string, month: string) {
  return `giving-payout-backfill:${parishId}:${stripeAccountId}:${month}`;
}

export async function completedGiftPayoutMonth(
  db: D1Database,
  parishId: string,
  stripeAccountId: string,
  month: string
) {
  return db
    .prepare(`SELECT json_extract(value,'$.links') links FROM app_settings WHERE key=?`)
    .bind(giftPayoutMonthKey(parishId, stripeAccountId, month))
    .first<{ links: number }>();
}

export async function recordGiftPayoutLinks(
  db: D1Database,
  parishId: string,
  month: string,
  links: GiftPayoutLink[],
  completedStripeAccountId = ''
) {
  const writes: D1PreparedStatement[] = [];
  if (links.length) {
    writes.push(
      db
        .prepare(
          `INSERT INTO giving_payout_gifts
       (parish_id, gift_id, payout_id, balance_transaction_id, report_month, net_cents)
       SELECT ?1, json_extract(value,'$.giftId'), json_extract(value,'$.payoutId'),
              json_extract(value,'$.balanceTransactionId'), ?2, json_extract(value,'$.netCents')
       FROM json_each(?3) WHERE true
       ON CONFLICT(parish_id,gift_id,payout_id,balance_transaction_id) DO UPDATE SET
         report_month=excluded.report_month, net_cents=excluded.net_cents
       WHERE report_month<>excluded.report_month OR net_cents<>excluded.net_cents`
        )
        .bind(parishId, month, JSON.stringify(links))
    );
  }
  if (completedStripeAccountId) {
    writes.push(
      db
        .prepare(
          `INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`
        )
        .bind(
          giftPayoutMonthKey(parishId, completedStripeAccountId, month),
          JSON.stringify({ parishId, links: links.length }),
          new Date().toISOString()
        )
    );
  }
  if (writes.length === 1) await writes[0].run();
  else if (writes.length > 1) await db.batch(writes);
}
