CREATE TABLE donor_news_source_subscriptions_new (
  donor_id TEXT NOT NULL,
  source_key TEXT NOT NULL CHECK (source_key IN ('parish_blog', 'oca', 'orthochristian', 'spzh', 'uoj_america', 'tjp_press', 'orthodoxtimes', 'orthodoxethos')),
  subscribed INTEGER NOT NULL DEFAULT 0 CHECK (subscribed IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (donor_id, source_key)
);

INSERT INTO donor_news_source_subscriptions_new (donor_id, source_key, subscribed, updated_at)
SELECT donor_id, source_key, subscribed, updated_at FROM donor_news_source_subscriptions;

DROP TABLE donor_news_source_subscriptions;
ALTER TABLE donor_news_source_subscriptions_new RENAME TO donor_news_source_subscriptions;
