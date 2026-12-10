import { includesJavaScriptFragment } from './lib/javascript-source-contract.mjs';
import { readParishDashboardSource } from './lib/parish-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  isOcaJurisdiction,
  parseParishBlogFeed,
  resolveParishBlogFeed,
  validateParishBlogUrl,
} from '../src/handlers/parish-blog.js';

assert.throws(() => validateParishBlogUrl('http://example.org/feed'), /public HTTPS/);
assert.throws(() => validateParishBlogUrl('https://localhost/feed'), /public HTTPS/);
assert.throws(() => validateParishBlogUrl('https://192.168.1.10/feed'), /public HTTPS/);
assert.equal(validateParishBlogUrl('https://father.example.org/blog'), 'https://father.example.org/blog');

const rss = `<?xml version="1.0"?><rss><channel><item>
  <title><![CDATA[A Pastoral Reflection]]></title>
  <link>https://father.example.org/reflection</link>
  <description><![CDATA[<p>Grace &amp; peace.</p><script>bad()</script>]]></description>
  <enclosure url="http://images.example.org/pastoral-reflection.jpg" type="image/jpeg" />
  <pubDate>Fri, 31 Jul 2026 12:00:00 GMT</pubDate>
</item></channel></rss>`;
const parsed = parseParishBlogFeed(rss, 'https://father.example.org/feed.xml');
assert.deepEqual(parsed, [
  {
    title: 'A Pastoral Reflection',
    url: 'https://father.example.org/reflection',
    imageUrl: 'https://images.example.org/pastoral-reflection.jpg',
    excerpt: 'Grace & peace.',
    publishedAt: '2026-07-31T12:00:00.000Z',
  },
]);
const unsafeImage = parseParishBlogFeed(
  `<?xml version="1.0"?><rss><channel><item>
  <title>Safe article</title><link>https://father.example.org/safe</link>
  <description><![CDATA[<img src="javascript:alert(1)">Text]]></description>
</item></channel></rss>`,
  'https://father.example.org/feed.xml'
);
assert.equal(unsafeImage[0].imageUrl, '', 'unsafe image schemes must never reach Koinonia cards');

const fetched = [];
const fetcher = async (url) => {
  fetched.push(url);
  if (url === 'https://father.example.org/blog') {
    return new Response(
      '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>',
      {
        headers: { 'content-type': 'text/html' },
      }
    );
  }
  return new Response(rss, { headers: { 'content-type': 'application/rss+xml' } });
};
const resolved = await resolveParishBlogFeed('https://father.example.org/blog', fetcher);
assert.equal(resolved.feedUrl, 'https://father.example.org/feed.xml');
assert.equal(resolved.posts[0].title, 'A Pastoral Reflection');
assert.deepEqual(fetched, ['https://father.example.org/blog', 'https://father.example.org/feed.xml']);

const rssWithoutImage = `<?xml version="1.0"?><rss><channel><item>
  <title>Article with page metadata</title>
  <link>https://news.example.org/article</link>
</item></channel></rss>`;
const enrichedFetched = [];
const enrichedFetcher = async (url) => {
  enrichedFetched.push(url);
  if (url === 'https://news.example.org/article') {
    return new Response(
      '<html><head><meta property="og:image" content="http://images.example.org/article-main.jpg"></head></html>',
      {
        headers: { 'content-type': 'text/html' },
      }
    );
  }
  return new Response(rssWithoutImage, { headers: { 'content-type': 'application/rss+xml' } });
};
const enriched = await resolveParishBlogFeed('https://news.example.org/feed.xml', enrichedFetcher, {
  enrichImages: true,
});
assert.equal(
  enriched.posts[0].imageUrl,
  'https://images.example.org/article-main.jpg',
  'article metadata should supply the main photo when the feed omits it'
);
assert.deepEqual(enrichedFetched, ['https://news.example.org/feed.xml', 'https://news.example.org/article']);

assert.equal(isOcaJurisdiction('OCA'), true);
assert.equal(isOcaJurisdiction('Orthodox Church in America · Diocese of the South'), true);
assert.equal(isOcaJurisdiction('Antiochian Orthodox Christian Archdiocese'), false);

const [
  migration,
  preferencesMigration,
  uojAmericaMigration,
  workerRoot,
  donorRoutes,
  dashboard,
  parishApp,
  landing,
  newsPage,
  newsScript,
  blogHandler,
  donorStyle,
] = await Promise.all([
  readFile(new URL('../migrations/0076_parish_blog_feeds.sql', import.meta.url), 'utf8'),
  readFile(new URL('../migrations/0077_donor_news_source_subscriptions.sql', import.meta.url), 'utf8'),
  readFile(new URL('../migrations/0145_add_news_sources.sql', import.meta.url), 'utf8'),
  readFile(new URL('../src/worker.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/routes/donor.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/parish/dashboard.html', import.meta.url), 'utf8'),
  readParishDashboardSource(),
  readFile(new URL('../public/myagapay/parish-life.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/myagapay/news.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/myagapay/news.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/handlers/parish-blog.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/donor/style.css', import.meta.url), 'utf8'),
]);
const worker = `${workerRoot}\n${donorRoutes}`;
assert.ok(includesJavaScriptFragment(migration, 'CREATE TABLE IF NOT EXISTS parish_blog_feeds'));
assert.ok(includesJavaScriptFragment(migration, 'CREATE TABLE IF NOT EXISTS donor_external_feed_subscriptions'));
assert.ok(
  includesJavaScriptFragment(preferencesMigration, 'CREATE TABLE IF NOT EXISTS donor_news_source_subscriptions')
);
assert.ok(includesJavaScriptFragment(preferencesMigration, 'CREATE TABLE IF NOT EXISTS donor_custom_news_feeds'));
for (const sourceKey of ['parish_blog', 'oca', 'orthochristian', 'spzh', 'orthodoxtimes', 'orthodoxethos']) {
  assert.ok(preferencesMigration.includes(`'${sourceKey}'`), `news preferences must allow ${sourceKey}`);
}
const preferencesDb = new DatabaseSync(':memory:');
preferencesDb.exec(migration);
preferencesDb.exec(preferencesMigration);
assert.equal(
  preferencesDb.prepare('SELECT COUNT(*) AS count FROM donor_news_source_subscriptions').get().count,
  0,
  'a new donor must start with no selected news sources'
);
const savePreference = (source, subscribed) =>
  preferencesDb
    .prepare(
      'INSERT INTO donor_news_source_subscriptions (donor_id, source_key, subscribed, updated_at) VALUES (?, ?, ?, ?)'
    )
    .run('donor@example.test', source, subscribed, '2026-11-01 12:34:56');
savePreference('spzh', 1);
savePreference('oca', 0);
preferencesDb.exec(uojAmericaMigration);
assert.deepEqual(
  preferencesDb
    .prepare('SELECT source_key, subscribed, updated_at FROM donor_news_source_subscriptions ORDER BY source_key')
    .all()
    .map(Object.values),
  [
    ['oca', 0, '2026-11-01 12:34:56'],
    ['spzh', 1, '2026-11-01 12:34:56'],
  ],
  'the upgrade must preserve existing follow and unfollow preferences with their timestamps'
);
assert.equal(savePreference('uoj_america', 1).changes, 1);
assert.equal(savePreference('tjp_press', 1).changes, 1);
assert.throws(
  () =>
    preferencesDb
      .prepare('INSERT INTO donor_news_source_subscriptions (donor_id, source_key, subscribed) VALUES (?, ?, 1)')
      .run('donor@example.test', 'unapproved'),
  /CHECK constraint failed/,
  'the schema must reject unknown built-in sources'
);
assert.match(worker, /['"]\/api\/donor\/blog['"][\s\S]*handleDonorBlog/);
assert.match(worker, /['"]\/api\/donor\/oca-news['"][\s\S]*handleDonorOcaNews/);
assert.match(worker, /['"]\/api\/donor\/external-feeds\/['"][\s\S]*handleDonorExternalFeed/);
assert.match(worker, /['"]\/api\/donor\/custom-news-feeds['"][\s\S]*handleDonorCustomNewsFeeds/);
assert.match(dashboard, /id="parishBlogEnabled"[\s\S]*id="parishBlogSourceUrl"/);
assert.match(parishApp, /saveParishBlogSettings[\s\S]*communicationsApi\('\/blog'\)/);
assert.ok(
  includesJavaScriptFragment(dashboard, '<span class="nav-label">Parish Life</span>'),
  'the parish dashboard sidebar should show Parish Life'
);
assert.ok(dashboard.includes('<h1>Parish Life</h1>'));
assert.match(dashboard, /class="mobile-tab-link"[^>]*data-nav-tab="communications"[^>]*>\s*<span>Parish Life<\/span>/);
assert.match(dashboard, /aria-label="Parish Life workspace"/);
assert.match(
  dashboard,
  /data-koinonia-view="overview"[\s\S]*data-koinonia-view="content"[\s\S]*data-koinonia-view="bulletins"[\s\S]*data-koinonia-view="ministries"[\s\S]*data-koinonia-view="prayers"[\s\S]*data-koinonia-view="connections"/,
  'Parish Life should give content, bulletins, ministries, prayer requests, and configuration distinct navigation entries'
);
const contentWorkspace = dashboard.match(/<section[^>]*data-koinonia-panel="content"[\s\S]*?<\/section>/)?.[0];
assert.ok(contentWorkspace, 'Parish Life should retain a dedicated content library');
for (const channel of ['announcements', 'audio', 'video']) {
  assert.ok(
    contentWorkspace.includes(`openKoinoniaComposer('${channel}')`),
    `the content library should retain access to the ${channel} channel`
  );
}
const connectionsWorkspace = dashboard.match(
  /<section[^>]*data-koinonia-panel="connections"[\s\S]*?(?=<section[^>]*data-koinonia-panel=)/
)?.[0];
assert.ok(
  connectionsWorkspace?.includes("setKoinoniaStudioView('news')"),
  'Connections & settings should retain access to the priest blog and news feeds'
);
assert.match(
  dashboard,
  /koinoniaPublishedTotal[\s\S]*koinoniaDraftTotal[\s\S]*koinoniaChannelTotal/,
  'the studio overview should expose live published, draft, and channel summaries'
);
assert.ok(includesJavaScriptFragment(parishApp, 'function setKoinoniaStudioView'));
assert.ok(includesJavaScriptFragment(parishApp, 'function renderKoinoniaOverview'));
assert.match(
  parishApp,
  /async function refreshParishLifeSources[\s\S]*?renderKoinoniaOverview\(\);/,
  'loaded content should refresh the studio overview'
);
assert.ok(includesJavaScriptFragment(landing, 'Recent news'));
assert.match(
  landing,
  /post\.imageUrl[\s\S]*class=['"]parish-life-blog-image['"][\s\S]*loading=['"]lazy['"][\s\S]*referrerpolicy=['"]no-referrer['"]/,
  'Koinonia Recent News should render lazy, privacy-conscious article images when feeds provide them'
);
assert.ok(
  includesJavaScriptFragment(landing, 'class="parish-life-blog-source">${parishLifeEscape(post.source)}'),
  'Koinonia Recent News should identify the source of every article'
);
assert.ok(
  includesJavaScriptFragment(landing, '.slice(0, 4)'),
  'Koinonia home should show only the four newest combined articles'
);
assert.match(landing, /Choose your news sources[\s\S]*Nothing appears until you follow/);
assert.ok(
  landing.indexOf('aria-labelledby="yourMinistriesHeading"') < landing.indexOf('aria-labelledby="listenHeading"'),
  'ministries should appear above the unified listening section and video on Koinonia home'
);
assert.match(newsPage, /News Feeds[\s\S]*Choose your sources[\s\S]*Follow another RSS feed/);
assert.match(
  newsScript,
  /Priest’s Blog[\s\S]*OCA News[\s\S]*OrthoChristian[\s\S]*SPZH[\s\S]*Orthodox Times[\s\S]*Orthodox Ethos/
);
assert.match(newsScript, /toggleNewsSource[\s\S]*\/api\/donor\/external-feeds\//);
assert.match(newsScript, /addCustomNewsSource[\s\S]*\/api\/donor\/custom-news-feeds/);
assert.match(newsScript, /Your news feed is empty[\s\S]*will not add news without your choice/);
assert.match(
  donorStyle,
  /donor-calendar-page, \.donor-news-page[\s\S]*--k-gold:[\s\S]*\.parish-life-feed-toggle[\s\S]*background: #b88f42/,
  'News must inherit Koinonia theme variables and render a visible Follow button'
);
assert.ok(includesJavaScriptFragment(blogHandler, 'const SPZH_FEED_URL = "https://spzh.eu/en/rss";'));
assert.ok(
  includesJavaScriptFragment(blogHandler, 'const ORTHODOX_TIMES_FEED_URL = "https://orthodoxtimes.com/feed/";')
);
assert.ok(
  includesJavaScriptFragment(
    blogHandler,
    'const ORTHODOX_ETHOS_FEED_URL = "https://www.orthodoxethos.com/blog-feed.xml";'
  )
);
assert.ok(includesJavaScriptFragment(blogHandler, 'const UOJ_AMERICA_FEED_URL = "https://uoj.news/rss/";'));
assert.ok(includesJavaScriptFragment(blogHandler, 'const TJP_PRESS_FEED_URL = "https://tjppress.org/rss.xml";'));
assert.match(
  blogHandler,
  /media:\(content\|thumbnail\)[\s\S]*enclosure\|link[\s\S]*<img/,
  'news parsing should support Media RSS, image enclosures, Atom enclosures, and embedded article images'
);
assert.match(
  blogHandler,
  /og:image[\s\S]*twitter:image[\s\S]*enrichParishBlogPostImages/,
  "news parsing should fall back to an article's social metadata for its main photo"
);
assert.ok(
  includesJavaScriptFragment(blogHandler, 'if (!subscribed) return json({ ...basePayload, posts: [] })'),
  'built-in feeds must return no articles until the donor follows them'
);
assert.match(
  blogHandler,
  /validateParishBlogUrl\(input\.url\)[\s\S]*resolveParishBlogFeed\(sourceUrl\)/,
  'custom feeds must use the existing public-HTTPS validation and feed discovery'
);
assert.ok(includesJavaScriptFragment(worker, '"/myagapay/news", "/myagapay/news.html"'));

console.log('PASS - donor-curated news sources, custom RSS, main-photo enrichment, and four-article Koinonia preview');
