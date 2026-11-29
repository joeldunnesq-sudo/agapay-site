import { parishAppScriptPaths } from './lib/parish-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');

function createPage() {
  const elements = new Map();
  const storage = new Map();
  const document = {
    getElementById: (id) => elements.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const context = vm.createContext({
    document,
    console,
    URL,
    URLSearchParams,
    Date,
    Map,
    Set,
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    localStorage: { getItem: () => null },
    location: {
      href: 'https://parish.test/parish/login',
      search: '',
      hash: '',
      pathname: '/parish/login',
      replace() {},
    },
    navigator: {},
    setTimeout() {},
    clearTimeout() {},
    requestAnimationFrame() {},
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    scrollTo() {},
    fetch: () => {
      throw new Error('Unexpected network request during script initialization');
    },
  });
  context.window = context;
  elements.set('parishToken', { value: 'test-parish-token' });
  elements.set('parishId', { value: 'test-parish' });
  const run = (source) => vm.runInContext(source, context);
  const load = (file) => vm.runInContext(read(file), context, { filename: file });
  return { context, elements, storage, run, load };
}

// Login deliberately loads no dashboard features: shared auth must remain usable.
const login = createPage();
for (const source of parishAppScriptPaths()) login.load(source);
assert.equal(login.run('authHeaders().Authorization'), 'Bearer test-parish-token');
assert.equal(login.run('accountingStaffSession()'), null);
assert.equal(login.run('isParishPlusActive()'), false, 'login entitlement checks must work without the registry');
login.run("currentParish = { parishId: 'test-parish' }");
login.storage.set(
  'agapay.accountingStaff.test-parish',
  JSON.stringify({
    profile: { id: 'treasurer' },
    token: 'test-accounting-token',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  })
);
assert.equal(login.run("authHeaders()['X-AGAPAY-Accounting-Token']"), 'test-accounting-token');
assert.equal(login.run("authHeaders()['X-AGAPAY-Accounting-Profile']"), 'treasurer');

// Execute eager scripts first, then deferred classic scripts in their HTML order.
const dashboard = createPage();
const dashboardHtml = read('public/parish/dashboard.html');
function classicScripts(html) {
  return [
    ...html.matchAll(
      /<script src="(\/parish\/(?:diagnostics|dashboard-runtime|feature-registry|features\/[^"?]+|app(?:-[^/"?]+)?)\.js)\?[^\"]+"><\/script>/g
    ),
  ].map((match) => `public${match[1]}`);
}
const eagerScripts = classicScripts(dashboardHtml.replace(/<template\b[^>]*>[\s\S]*?<\/template>/g, ''));
const deferredScripts = [...dashboardHtml.matchAll(/<template\b[^>]*>([\s\S]*?)<\/template>/g)].flatMap(([, content]) =>
  classicScripts(content)
);
const scripts = [...eagerScripts, ...deferredScripts];
for (const file of eagerScripts) dashboard.load(file);
assert.equal(dashboard.run('typeof loadAccountingTab'), 'undefined');
assert.equal(dashboard.run("restrictionLabel('board_designated')"), 'Board designated');
for (const file of deferredScripts) dashboard.load(file);
for (const feature of dashboard.context.ParishFeatureRegistry.list()) {
  await dashboard.run(`loadRegisteredParishFeature('${feature.id}')`);
}
assert.equal(dashboard.run('authHeaders().Authorization'), 'Bearer test-parish-token');

// Shared navigation reads legacy add-on status through the registered feature,
// while the server-computed entitlement remains authoritative when present.
dashboard.run("currentParish = { parishId: 'test-parish', subscriptionTier: 'giving' }");
dashboard.run('stewardshipState.stewardship = { legacyAddOnActive: true }');
assert.equal(dashboard.run('isParishPlusActive()'), true);
dashboard.run('currentParish.entitlements = { parishPlusActive: false }');
assert.equal(dashboard.run('isParishPlusActive()'), false);
dashboard.run('stewardshipState.loaded = true');
dashboard.run("ParishFeatureRegistry.get('stewardship').invalidate()");
assert.equal(dashboard.run('stewardshipState.loaded'), false);
assert.equal(dashboard.run("ParishFeatureRegistry.get('stewardship').getStatus().legacyAddOnActive"), true);
dashboard.run('currentParish = null; stewardshipState.stewardship = null');

// Giving's registry owns dispatch and refresh scheduling without changing the
// existing cache behavior or eagerly reading the core during script loading.
const giving = createPage();
for (const file of scripts) giving.load(file);
const givingCalls = [];
for (const name of [
  'loadGivingHistory',
  'renderGiversPanel',
  'renderGivingOptionsEditor',
  'loadSettlementProfilesPanel',
  'loadReconciliation',
]) {
  giving.context[name] = () => givingCalls.push(name);
}
giving.run("currentParish = { parishId: 'test-parish' }");
await giving.run("loadRegisteredParishFeature('giving', 'options')");
assert.deepEqual(givingCalls.splice(0), [
  'loadGivingHistory',
  'renderGivingOptionsEditor',
  'loadSettlementProfilesPanel',
]);
giving.run('allGifts = [{}]');
await giving.run("loadRegisteredParishFeature('giving', 'givers')");
assert.deepEqual(givingCalls.splice(0), ['renderGiversPanel']);
await giving.run("loadRegisteredParishFeature('giving', 'history')");
assert.deepEqual(givingCalls, []);
await giving.run("loadRegisteredParishFeature('giving', 'reconcile')");
assert.deepEqual(givingCalls.splice(0), ['loadReconciliation']);
const givingDelays = [];
giving.context.setTimeout = (_callback, delay) => givingDelays.push(delay);
giving.run("activeTab = 'giving'; ParishFeatureRegistry.get('giving').refresh()");
assert.deepEqual(givingDelays.splice(0), [250, 350, 500, 750, 1000, 1250]);
assert.deepEqual(givingCalls, []);
giving.run("activeTab = 'history'; ParishFeatureRegistry.get('giving').refresh()");
assert.deepEqual(givingDelays.splice(0), [250, 350, 500, 750, 1000]);
assert.deepEqual(givingCalls.splice(0), ['loadGivingHistory']);
giving.run("activeTab = 'reconcile'; ParishFeatureRegistry.get('giving').refresh()");
assert.deepEqual(givingDelays.splice(0), [250, 350, 500, 750, 1000, 1250]);
assert.deepEqual(givingCalls.splice(0), ['loadReconciliation']);

// Exercise the real parent lifecycle and navigation with leaf loaders observed.
// This protects tier defaults, old links, and Events/Meals dispatch when products
// are added beneath Commerce without making network requests in the test.
const calls = [];
const commercePanels = ['overview', 'bookstore', 'events', 'meals'].map((name) => ({
  dataset: { commercePanel: name },
  classList: { toggle() {} },
}));
dashboard.context.document.querySelectorAll = (selector) =>
  selector === '.commerce-workspace-panel' ? commercePanels : [];
dashboard.elements.set('commerceOverviewBody', {
  set innerHTML(_value) {
    calls.push(['overview']);
  },
});
const selectedProduct = () => commercePanels.find((panel) => !panel.hidden)?.dataset.commercePanel;
assert.equal(dashboard.run('typeof switchCommerceProduct'), 'undefined');
assert.equal(dashboard.run('typeof ParishDashboardFeatures'), 'undefined');
dashboard.context.loadEventsOversightPanel = (kind) => calls.push(['offering', kind]);
dashboard.context.loadBookstoreCatalogTab = (force) => calls.push(['catalog', force]);
dashboard.context.moduleIncluded = () => true;
await dashboard.run("loadRegisteredParishFeature('commerce')");
assert.equal(selectedProduct(), 'overview');
assert.deepEqual(calls.splice(0), [['overview'], ['catalog', false]]);
for (const [product, kind] of [
  ['events', 'event'],
  ['meals', 'meal'],
]) {
  dashboard.run(`ParishFeatureRegistry.get('commerce').selectProduct('${product}')`);
  assert.equal(selectedProduct(), product);
  assert.deepEqual(calls.splice(0), [['offering', kind]]);
}
dashboard.run("ParishFeatureRegistry.get('commerce').selectProduct('bookstore')");
await dashboard.run("ParishFeatureRegistry.get('commerce').refresh()");
assert.equal(selectedProduct(), 'bookstore', 'refresh must preserve the selected product');
assert.deepEqual(calls.splice(0), [['catalog', true]]);
for (const product of ['retreats', 'camp', 'tuition']) {
  assert.match(read('public/parish/dashboard.html'), new RegExp(`disabled data-commerce-product="${product}"`));
  dashboard.run(`ParishFeatureRegistry.get('commerce').selectProduct('${product}')`);
  assert.equal(selectedProduct(), 'overview', 'unimplemented products must remain unavailable');
}
calls.length = 0;
dashboard.elements.set('tab-bookstore', { classList: { add() {} } });
dashboard.elements.set('topbarTitle', { textContent: '' });
for (const fullSuite of [true, false]) {
  dashboard.context.moduleIncluded = (id) => id !== 'commerceSuite' || fullSuite;
  for (const alias of ['commerce', 'bookstore', 'parishplus']) {
    dashboard.run(`switchTab('${alias}')`);
    assert.equal(selectedProduct(), fullSuite ? 'overview' : 'bookstore');
    assert.equal(dashboard.run('activeTab'), 'bookstore');
    assert.deepEqual(calls.splice(0), fullSuite ? [['overview'], ['catalog', false]] : [['catalog', false]]);
  }
}
dashboard.run("ParishFeatureRegistry.get('commerce').selectProduct('events')");
assert.equal(selectedProduct(), 'bookstore', 'bookstore-only tiers cannot select Events');
assert.deepEqual(calls, []);

// Real Koinonia loading should cache data, refresh on demand, and keep the
// selected publishing channel. Responses stay entirely within this test.
const requests = [];
dashboard.context.AbortSignal = AbortSignal;
dashboard.run(
  "currentParish = { parishId: 'test-parish', parishLifeAvailable: true, communicationsEnabled: true, accountingAvailable: true }"
);
dashboard.context.fetch = async (url) => {
  requests.push(url);
  return { ok: true, status: 200, json: async () => ({}) };
};
await dashboard.run("loadRegisteredParishFeature('koinonia')");
assert.deepEqual(
  requests.splice(0),
  ['', '/teaching', '/video', '/blog'].map((path) => '/api/parish/dashboard/test-parish/communications' + path)
);
assert.equal(dashboard.run('communicationsState.loaded'), true);
await dashboard.run("loadRegisteredParishFeature('koinonia')");
assert.equal(requests.length, 0, 'loaded Koinonia content should be cached');
dashboard.run("setKoinoniaStudioView('audio')");
await dashboard.run("ParishFeatureRegistry.get('koinonia').refresh()");
assert.equal(requests.length, 4);
assert.equal(dashboard.run('koinoniaStudioView'), 'audio');

// A locked Accounting workspace must still render named-staff access after
// the parallel workspace requests, rather than failing due to a missing global.
const accountingPane = { dataset: {}, innerHTML: '', closest: () => null };
dashboard.elements.set('accountingPane', accountingPane);
dashboard.run("activeTab = 'accounting'");
dashboard.context.ParishFeatureRegistry = {
  ...dashboard.context.ParishFeatureRegistry,
  // The VM already executed the deferred scripts above. Chromium verifies the actual downloads.
  loadAssets: async (id) => assert.equal(id, 'parish-accounting-workspace-assets'),
};
dashboard.context.fetch = async (url) => ({
  ok: !url.endsWith('/accounting/setup'),
  status: url.endsWith('/accounting/setup') ? 401 : 200,
  json: async () =>
    url.endsWith('/accounting-access/activation')
      ? { status: 'ready', completed: true }
      : url.endsWith('/accounting-access/profiles')
        ? { profiles: [{ id: 'staff', displayName: 'Test Treasurer', roleTemplate: 'treasurer' }] }
        : {},
});
await dashboard.run("loadRegisteredParishFeature('accounting')");
assert.match(accountingPane.innerHTML, /Who is using Accounting\?/);
assert.match(accountingPane.innerHTML, /Test Treasurer/);
assert.match(accountingPane.innerHTML, /verifyAccountingStaff\(event\)/);

// An entitled parish without books needs an accurate setup state, not the
// demo-only preview, a second upgrade, or a staff PIN that cannot open books.
dashboard.run('accountingActivation.complete = false');
for (const id of ['accountingTierLabel', 'accountingTierCopy', 'accountingParishName'])
  dashboard.elements.set(id, { textContent: '' });
dashboard.context.fetch = async (url) => ({
  ok: !url.endsWith('/accounting/setup'),
  status: url.endsWith('/accounting/setup') ? 401 : 200,
  json: async () =>
    url.endsWith('/accounting-access/activation')
      ? { status: 'not_started', available: true, completed: false }
      : url.endsWith('/accounting-access/profiles')
        ? { accounting: { status: 'setup_required', ready: false }, profiles: [] }
        : {},
});
await dashboard.run("loadRegisteredParishFeature('accounting')");
assert.match(accountingPane.innerHTML, /Create my parish’s books/);
assert.match(accountingPane.innerHTML, /Aplos or QuickBooks/);
assert.doesNotMatch(accountingPane.innerHTML, /St\. Fiacre|Beta|\$84,260|bootstrapAccountingStaff/);
assert.equal(accountingPane.dataset.loaded, 'activation');

// Platform users get the same state from the capability-protected setup API.
dashboard.run('accountingActivation.complete = true');
dashboard.context.fetch = async () => ({
  ok: false,
  status: 409,
  json: async () => ({ accounting: { status: 'setup_required', ready: false } }),
});
await dashboard.run("loadRegisteredParishFeature('accounting')");
assert.match(accountingPane.innerHTML, /no additional upgrade is required/);
console.log('PASS - classic-script startup, login and staff authentication, Commerce tiers, and Koinonia load/refresh');
