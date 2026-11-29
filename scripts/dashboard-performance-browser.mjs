import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { parish } from './lib/parish-browser-fixture.mjs';
import { serveParishStaticAsset } from '../src/lib/parish-static-assets.js';

const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const assetCache = new Map();
const mediaTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const enabled = { included: true, enabled: true };
const dashboard = {
  ...parish,
  subscriptionTier: 'parish',
  subscriptionTierLabel: 'Parish',
  givingStatus: 'active',
  libraryEnabled: true,
  bookstoreEnabled: true,
  parishLifeAvailable: true,
  communicationsEnabled: true,
  onboarding: { enabled: true, state: 'LIVE', blockers: [], stripe: {} },
  entitlements: {
    modules: {
      library: enabled,
      commerceSuite: enabled,
      bookstore: enabled,
      directory: enabled,
      communications: enabled,
    },
  },
};
const apiBase = '/api/parish/dashboard/synthetic-parish';
const responses = new Map([
  [apiBase, { parish: dashboard }],
  [apiBase + '/library/settings', { settings: { enabled: true } }],
  [apiBase + '/directory/admin/people', { items: [] }],
  [apiBase + '/directory/admin/households', { items: [] }],
  [apiBase + '/bookstore/products', { products: [] }],
  [apiBase + '/bookstore/sales', { kpis: {}, orders: [] }],
]);
const latency = new Map([
  [apiBase, 80],
  [apiBase + '/library/settings', 300],
]);

// Serve the real deployable assets. This fixture keeps backend latency and test data repeatable.
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const { pathname } = url;
    if (pathname.startsWith('/api/')) {
      await delay(latency.get(pathname) || 0);
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return response.end(JSON.stringify(responses.get(pathname) || {}));
    }
    const asset = resolve(publicRoot, '.' + (pathname === '/parish/dashboard' ? '/parish/dashboard.html' : pathname));
    if (!asset.startsWith(resolve(publicRoot) + sep)) return response.writeHead(404).end();
    if (!assetCache.has(asset)) {
      const extension = extname(asset);
      const file = await readFile(asset);
      const compressed = ['.html', '.js', '.css'].includes(extension);
      const body = compressed ? gzipSync(file.toString().replace(/\r\n/g, '\n')) : file;
      assetCache.set(asset, {
        body,
        headers: {
          'Content-Type': mediaTypes[extension] || 'application/octet-stream',
          'Content-Length': body.length,
          ETag: '"' + createHash('sha256').update(body).digest('hex') + '"',
          ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
        },
      });
    }
    const { body, headers } = assetCache.get(asset);
    const outgoing = {
      ...headers,
      'Cache-Control': pathname.startsWith('/parish/') ? 'no-store' : 'public, max-age=0, must-revalidate',
    };
    const parishAsset = await serveParishStaticAsset(
      new Request(url, { method: request.method, headers: request.headers }),
      url,
      { fetch: async () => new Response(null, { headers: outgoing }) }
    );
    if (parishAsset) outgoing['Cache-Control'] = parishAsset.headers.get('Cache-Control');
    if (outgoing['Cache-Control'] !== 'no-store' && request.headers['if-none-match'] === headers.ETag) {
      return response.writeHead(304, { ETag: headers.ETag, 'Cache-Control': outgoing['Cache-Control'] }).end();
    }
    response.writeHead(200, outgoing);
    response.end(body);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(error.message);
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});

const profiles = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 393, height: 873, slow: true },
];
const measure = process.argv.includes('--measure');
const sampleCount = measure ? 3 : 1;
const startupBudget = { requests: 57, jsCssGzipBytes: 280_000, warmJsCssTransferBytes: 5_000, imageBytes: 48_000 };
const median = (values) => [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)];
const summarize = (rows) =>
  Object.fromEntries(Object.keys(rows[0]).map((key) => [key, median(rows.map((row) => row[key]))]));

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    args: [
      '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND, MAP cdn.jsdelivr.net ~NOTFOUND',
    ],
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = {};
  for (const { name, width, height, slow } of profiles) {
    const cold = [];
    const warm = [];
    for (let sample = 0; sample < sampleCount; sample++) {
      const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
      try {
        await context.addInitScript(() => {
          if (location.protocol === 'about:') return;
          sessionStorage.setItem('agapay_parish_id', 'synthetic-parish');
          sessionStorage.setItem('agapay_parish_session_token', 'synthetic-token');
          const observer = new MutationObserver(() => {
            if (!document.body?.classList.contains('dashboard-ready')) return;
            performance.mark('dashboard-ready');
            observer.disconnect();
          });
          observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        if (slow) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 100,
            downloadThroughput: 200_000,
            uploadThroughput: 90_000,
          });
        }

        async function openDashboard() {
          await page.goto(origin + '/parish/dashboard', { waitUntil: 'domcontentloaded' });
          await page.locator('body.dashboard-ready').waitFor();
          await page.waitForLoadState('load');
          return page.evaluate(() => {
            const ready = performance.getEntriesByName('dashboard-ready')[0].startTime;
            const resources = performance.getEntriesByType('resource');
            const assets = resources.filter(
              (resource) =>
                resource.responseEnd <= ready &&
                resource.name.startsWith(location.origin + '/') &&
                /\.(js|css)(\?|$)/.test(resource.name)
            );
            return {
              readyMs: Math.round(ready),
              requests: assets.length,
              imageBytes: resources
                .filter((resource) => resource.initiatorType === 'img' && resource.startTime < ready)
                .reduce((bytes, resource) => bytes + resource.encodedBodySize, 0),
              jsCssGzipBytes: assets.reduce((bytes, resource) => bytes + resource.encodedBodySize, 0),
              jsCssTransferBytes: assets.reduce((bytes, resource) => bytes + resource.transferSize, 0),
            };
          });
        }

        const initial = await openDashboard();
        for (const [tab, selector] of [
          ['directory', '#tab-directory.active'],
          ['bookstore', '#tab-bookstore.active [data-commerce-panel="overview"]:visible'],
          ['library', '#tab-library.active #plResourcesHeading'],
        ]) {
          const started = await page.evaluate((tab) => {
            const started = performance.now();
            window.switchTab(tab);
            return started;
          }, tab);
          await page.locator(selector).waitFor();
          initial[tab + 'Ms'] = await page.evaluate((started) => Math.round(performance.now() - started), started);
        }
        cold.push(initial);
        warm.push(await openDashboard());
        assert.deepEqual(errors, [], 'Unexpected browser errors');
      } finally {
        await context.close();
      }
    }
    results[name] = { cold: summarize(cold), warm: summarize(warm) };
  }
  console.log(JSON.stringify(results, null, 2));
  if (!measure) {
    for (const [profile, { cold, warm }] of Object.entries(results)) {
      assert.ok(
        cold.imageBytes > 0 && cold.imageBytes <= startupBudget.imageBytes,
        profile + ' startup image bytes outside the budget'
      );
      assert.ok(cold.requests <= startupBudget.requests, profile + ' startup asset count exceeded the budget');
      assert.ok(cold.jsCssGzipBytes <= startupBudget.jsCssGzipBytes, profile + ' initial JS/CSS exceeded the budget');
      assert.ok(
        warm.jsCssTransferBytes <= startupBudget.warmJsCssTransferBytes,
        profile + ' repeat startup JS/CSS exceeded the transfer budget'
      );
    }
  }
} finally {
  await browser?.close();
  server.close();
}
