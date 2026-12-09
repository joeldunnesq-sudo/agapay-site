import { includesJavaScriptFragment } from './lib/javascript-source-contract.mjs';
import { appAssetUrl, pageAssets, appAssets } from './lib/app-asset-versions.mjs';
import { readParishDashboardSource } from './lib/parish-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [dashboard, app, directoryFeature, libraryFeature, sacramentsFeature, accountingBanking, style, stewardshipCss] =
  await Promise.all([
    readFile(new URL('../public/parish/dashboard.html', import.meta.url), 'utf8'),
    readParishDashboardSource(),
    readFile(new URL('../public/parish/features/directory.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/parish/features/library.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/parish/features/sacraments.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/parish/features/accounting/banking.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/parish/style.css', import.meta.url), 'utf8'),
    readFile(new URL('../public/styles/stewardship.css', import.meta.url), 'utf8'),
  ]);
const parishRuntime = [app, directoryFeature, libraryFeature, sacramentsFeature].join('\n');

const parishGroupStart = dashboard.indexOf('id="nav-tier-parish"');
const settingsStart = dashboard.indexOf('id="nav-settings"');
assert.ok(
  parishGroupStart > dashboard.indexOf('id="nav-bookstore"'),
  'the Parish tier group must follow the lower subscription tiers'
);
assert.ok(settingsStart > parishGroupStart, 'Settings must follow the Parish tier group');

const parishGroupSource = dashboard.slice(parishGroupStart, settingsStart);
const parishItems = [...parishGroupSource.matchAll(/class="sidebar-nav-item"[^>]*id="(nav-[^"]+)"/g)].map(
  (match) => match[1]
);
assert.deepEqual(
  parishItems,
  ['nav-sacraments', 'nav-accounting', 'nav-text'],
  'Parish-only tools stay in the Parish group'
);

assert.ok(
  includesJavaScriptFragment(
    app,
    "tabs: ['campaigns', 'stewardship', 'accounting-reports', 'directory', 'library', 'communications', 'bookstore']"
  ),
  'Give + groups community tools with Commerce last'
);
assert.ok(
  includesJavaScriptFragment(app, "tabs: ['giving', 'history', 'givers', 'reconcile', 'options', 'qr']"),
  'basic giving includes Givers and reconciliation in order'
);

const giverDirectoryStart = dashboard.indexOf('id="pdxGvDirectorySection"');
const monthlyGivingExportStart = dashboard.indexOf('class="giving-export-card"');
const outsideGivingStart = dashboard.indexOf('id="outsideGivingMount"');
const annualStatementsStart = dashboard.indexOf('id="pdxGsSection"');
assert.ok(
  giverDirectoryStart < monthlyGivingExportStart &&
    monthlyGivingExportStart < outsideGivingStart &&
    outsideGivingStart < annualStatementsStart,
  'monthly giving export and outside gifts must sit below the giver directory and directly before annual statements'
);
assert.match(
  dashboard,
  /Monthly giving export · every plan/,
  'Givers must describe the monthly CSV as an export, not reconciliation'
);
assert.match(
  dashboard,
  /Open Stripe payout reconciliation →/,
  'Givers must name the separate reconciliation workflow precisely'
);
assert.match(
  accountingBanking,
  />Stripe payouts &amp; funds<[^]*>Bank reconciliation</,
  'Accounting must distinguish Stripe payout review from ledger-to-bank reconciliation'
);

assert.match(
  dashboard,
  /<body class="dashboard-booting">[\s\S]*id="dashboardBootScreen"[\s\S]*<div class="app">/,
  'the gated dashboard must start behind a dedicated loading screen'
);
const featureAssetVersions = [
  '/parish/feature-registry.js',
  '/parish/features/directory.js',
  '/parish/features/library.js',
  '/parish/features/sacraments.js',
  '/parish/features/onboarding.js',
  '/parish/features/campaigns.js',
  '/parish/features/stewardship.js',
  '/parish/features/giving.js',
  '/parish/dashboard-runtime.js',
  '/parish/app.js',
];
for (const asset of featureAssetVersions) {
  assert.ok(
    dashboard.includes(
      [...pageAssets, ...appAssets].includes(asset) ? appAssetUrl(asset) : asset + '?v=20260930recovery1'
    ),
    asset + ' must use its current content version'
  );
}
assert.ok(
  dashboard.includes(appAssetUrl('/parish/style.css')) &&
    dashboard.includes(appAssetUrl('/parish/redesign.css')) &&
    dashboard.includes(appAssetUrl('/parish/library.css')) &&
    dashboard.includes('/styles/stewardship.css?v=20260902access1'),
  'the loading-state assets must use current, synchronized cache versions'
);
for (const feature of ['directory', 'library', 'sacraments']) {
  assert.ok(
    dashboard.indexOf(`/parish/features/${feature}.js?v=`) < dashboard.indexOf('/parish/app.js?v='),
    `${feature} must load before the dashboard core`
  );
}
assert.ok(
  app.includes("content?.classList.toggle('standalone-tab-active', panel?.parentElement === content)") &&
    /\.content\.standalone-tab-active > \.detail-wrap\s*\{\s*display:\s*none;\s*\}/.test(stewardshipCss),
  'direct-child Parish tier panels must remove the empty standard tab spacer before their hero'
);
assert.ok(
  stewardshipCss.includes('#tab-directory.parish-tier-panel.active') &&
    stewardshipCss.includes('#tab-library.parish-tier-panel.active') &&
    stewardshipCss.includes('#tab-library .parish-library-admin'),
  'Directory and Parish Library must use the shared full-width feature-page frame'
);
assert.match(
  style,
  /body\.dashboard-booting \.app \{ visibility: hidden; \}/,
  'the dashboard shell must stay hidden until parish entitlements are rendered'
);
assert.match(
  style,
  /body\.dashboard-refreshing::before/,
  'an in-place refresh must use a progress indicator without hiding the loaded dashboard'
);
// First-load/refresh distinction and reveal ordering are exercised against the
// real DOM in parish-dashboard-browser-tests.mjs, including failed-render retry.
assert.match(
  parishRuntime,
  /await Promise\.all\(\[\s*(?:subscriptionReturn \? (?:void 0|undefined) : )?refreshSubscriptionStatus[\s\S]*refreshStripeStatus[\s\S]*refreshParishLibraryNavigationStatus/,
  'independent status refreshes should run concurrently to reduce startup time'
);

console.log('PASS - Parish navigation keeps its tier order and does not flash gated features before entitlements load');
