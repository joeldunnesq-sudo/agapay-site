export type GiftPayoutLink = {
  giftId: string;
  payoutId: string;
  balanceTransactionId: string;
  netCents: number;
};

export async function recordGiftPayoutLinks(db: D1Database, parishId: string, month: string, links: GiftPayoutLink[]) {
  if (!links.length) return;
  await db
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
    .run();
}
