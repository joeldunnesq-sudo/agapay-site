CREATE TABLE IF NOT EXISTS giving_payout_gifts (
  parish_id TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  payout_id TEXT NOT NULL,
  balance_transaction_id TEXT NOT NULL,
  report_month TEXT NOT NULL,
  net_cents INTEGER NOT NULL,
  PRIMARY KEY (parish_id, gift_id, payout_id, balance_transaction_id)
);
