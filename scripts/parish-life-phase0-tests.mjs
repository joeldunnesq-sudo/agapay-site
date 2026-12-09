import { readBrowserContractSourceSync } from './lib/browser-typescript.mjs';
import { readServerContractSourceSync } from './lib/server-typescript.mjs';
import { readParishDashboardSource } from './lib/parish-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../src/worker.js';
import { parishLifeAvailableFor } from '../src/lib/parish-life-access.js';

assert.equal(parishLifeAvailableFor(), false, 'an unset environment must fail closed');
assert.equal(parishLifeAvailableFor({ AGAPAY_ENVIRONMENT: 'production' }), false);
assert.equal(
  parishLifeAvailableFor({ AGAPAY_ENVIRONMENT: 'production', AGAPAY_PARISH_LIFE_ENABLED: 'true' }),
  true,
  'production must support an explicit Koinonia release flag'
);
for (const environment of ['development', 'test', 'staging', 'preview', ' STAGING ']) {
  assert.equal(
    parishLifeAvailableFor({ AGAPAY_ENVIRONMENT: environment }),
    true,
    `${environment} should enable Parish Life`
  );
}

const gatedApiPaths = [
  '/api/donor/feed',
  '/api/donor/feed/announcement-one/read',
  '/api/donor/groups',
  '/api/donor/groups/activity',
  '/api/donor/groups/ministry-one/messages',
  '/api/donor/digest/subscription',
  '/api/donor/digest/unsubscribe',
  '/api/admin/communications/send-weekly-digest',
  '/api/parish/dashboard/parish-one/communications',
  '/api/parish/dashboard/parish-one/communications/announcement-one/readers',
];
const executionContext = { waitUntil() {} };
for (const environment of [undefined, 'production']) {
  for (const pathname of gatedApiPaths) {
    const response = await worker.fetch(
      new Request(`https://agapay.test${pathname}`),
      { AGAPAY_ENVIRONMENT: environment },
      executionContext
    );
    assert.equal(response.status, 404, `${pathname} must be unavailable in ${environment || 'an unset environment'}`);
    assert.deepEqual(await response.json(), { error: 'Not found' });
  }
}

for (const pathname of ['/api/donor/feed', '/api/donor/groups', '/api/donor/groups/activity']) {
  const response = await worker.fetch(
    new Request(`https://agapay.test${pathname}`),
    { AGAPAY_ENVIRONMENT: 'staging' },
    executionContext
  );
  assert.notEqual(response.status, 404, `${pathname} must pass the environment gate on staging`);
}

const assetEnv = (environment) => ({
  AGAPAY_ENVIRONMENT: environment,
  ASSETS: {
    fetch: async () =>
      new Response('<!doctype html><title>Parish Life</title>', { headers: { 'Content-Type': 'text/html' } }),
  },
});
const productionLanding = await worker.fetch(
  new Request('https://agapay.test/myagapay/parish-life'),
  assetEnv('production'),
  executionContext
);
assert.equal(productionLanding.status, 200, 'the shared Today/Koinonia landing must remain reachable in production');
for (const pathname of ['/myagapay/feed', '/myagapay/groups']) {
  const production = await worker.fetch(
    new Request(`https://agapay.test${pathname}`),
    assetEnv('production'),
    executionContext
  );
  assert.equal(production.status, 404, `${pathname} must remain unavailable in production`);
  const staging = await worker.fetch(
    new Request(`https://agapay.test${pathname}`),
    assetEnv('staging'),
    executionContext
  );
  assert.equal(staging.status, 200, `${pathname} must remain reachable on staging`);
}
const enabledProductionAssetEnv = { ...assetEnv('production'), AGAPAY_PARISH_LIFE_ENABLED: 'true' };
for (const pathname of ['/myagapay/feed', '/myagapay/groups', '/myagapay/teaching', '/myagapay/media']) {
  const production = await worker.fetch(
    new Request(`https://agapay.test${pathname}`),
    enabledProductionAssetEnv,
    executionContext
  );
  assert.equal(production.status, 200, `${pathname} must be reachable when Koinonia is released in production`);
}

const [hub, hubScript, shell, parishDashboard, parishApp, groupHandler, workerSource] = await Promise.all([
  readFile(new URL('../public/myagapay/parish-life.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/myagapay/parish-life.js', import.meta.url), 'utf8'),
  Promise.resolve(readBrowserContractSourceSync('public/myagapay-shell.js')),
  readFile(new URL('../public/parish/dashboard.html', import.meta.url), 'utf8'),
  readParishDashboardSource(),
  readServerContractSourceSync('src/handlers/donor-groups.js'),
  readFile(new URL('../src/worker.js', import.meta.url), 'utf8'),
]);
assert.match(hub, /class="cal-hero parish-life-liturgical-hero refined-liturgical-hero"/);
assert.match(hub, />This Week in the Church</);
assert.match(
  hub,
  /id="parishLifeTierSections">[\s\S]*data-parish-life-structure-loading[\s\S]*Loading parish sections…/,
  'the initial DOM must show an honest structural loading state instead of a blank gap'
);
assert.doesNotMatch(
  hub.match(/id="parishLifeTierSections">[\s\S]*?<\/div>/)?.[0] || '',
  /Pinned Announcements|Your Ministries|Recent Audio/,
  'the initial DOM must not guess tier-gated section shells'
);
assert.match(hubScript, /parishLifeFetch\(['"]\/api\/donor\/feed['"]/);
assert.match(hubScript, /parishLifeFetch\(['"]\/api\/donor\/groups['"]/);
assert.match(hubScript, /if \(!hasKoinoniaAccess\)[\s\S]*return;/);
assert.match(
  groupHandler,
  /export async function listGroupActivity[\s\S]*getReadContentIds[\s\S]*messages\.slice\(0, 10\)/
);
assert.match(shell, /parishLifeAvailable/);
assert.match(parishDashboard, /id="nav-communications" hidden/);
assert.match(
  parishDashboard,
  /id="nav-tier-giving-plus"[\s\S]*id="nav-directory"[\s\S]*id="nav-communications"[\s\S]*id="nav-bookstore"[\s\S]*id="nav-tier-parish"[\s\S]*id="nav-sacraments"[\s\S]*id="nav-accounting"[\s\S]*id="nav-text"/,
  'Koinonia must sit after Directory and before Accounting'
);
assert.match(
  parishApp,
  /tabs: \['campaigns', 'stewardship', 'accounting-reports', 'directory', 'library', 'communications', 'bookstore'\]/,
  'runtime navigation ordering must keep Library after Directory and Koinonia before Accounting'
);
assert.match(parishApp, /communicationsNav\.hidden = !parishLifeAvailable/);
assert.match(workerSource, /parishLifeApiRoute[\s\S]*status: 404/);

console.log('PASS - Parish Life landing stays universal while communications APIs and spokes fail closed');
