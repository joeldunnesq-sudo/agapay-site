import assert from 'node:assert/strict';
import { transformSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import * as dashboard from '../src/handlers/parish-dashboard-handler.js';
import { handleDonorBookstore, handleDonorBookstoreRequestFeature } from '../src/handlers/donor-bookstore.js';
import { handleDonorParishCalendar } from '../src/handlers/donor-parish-calendar.js';
import * as parishFacade from '../src/handlers/parish.js';
import { issueParishDashboardSession, verifyParishDashboardPassword, parishIdIndexKey } from '../src/lib/core.js';
import { issueDonorSession } from '../src/lib/donor-sessions.js';
import { recordParishFeatureRequest } from '../src/lib/parish-feature-requests.js';
import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';
import { directoryImportFixture } from './directory-import-fixture.mjs';

class MemoryKV {
  values = new Map();
  async get(key) {
    return this.values.get(key) ?? null;
  }
  async put(key, value) {
    this.values.set(key, String(value));
  }
  async delete(key) {
    this.values.delete(key);
  }
  async list({ prefix = '' } = {}) {
    return {
      keys: [...this.values.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    };
  }
}
async function fixture(overrides = {}, sessionOptions = {}) {
  const registration = {
    reference: 'REG-A',
    parishId: 'a',
    parishName: 'Parish A',
    communityType: 'parish',
    subscriptionTier: 'giving',
    subscriptionStatus: 'active',
    givingStatus: 'hidden',
    funds: [{ id: 'general', name: 'General Operating Fund', isDefault: true, restrictionType: 'unrestricted' }],
    campaigns: [],
    feastCampaigns: [],
    priestEmail: 'priest@example.test',
    taxLegalName: 'Legal A',
    ...overrides,
  };
  const session = await issueParishDashboardSession(registration, sessionOptions);
  const env = {
    AGAPAY_ENVIRONMENT: 'test',
    AGAPAY_REGISTRATIONS: new MemoryKV(),
    AGAPAY_RATE_LIMITER: memoryRateLimiter(),
  };
  await env.AGAPAY_REGISTRATIONS.put('REG-A', JSON.stringify(session.registration));
  await env.AGAPAY_REGISTRATIONS.put(parishIdIndexKey('a'), 'REG-A');
  const saved = async () => JSON.parse(await env.AGAPAY_REGISTRATIONS.get('REG-A'));
  const call = (method = 'GET', body, token = session.token, parishId = 'a', handlers = dashboard) =>
    handlers.handleParishDashboard(
      new Request(`https://example.test/api/parish/${parishId}/dashboard`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
      env,
      parishId
    );
  return { env, session, saved, call };
}
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error('Unexpected external network access in dashboard fixture');
};
try {
  for (const name of [
    'handleParishDashboard',
    'handleParishFeatureRequestDismiss',
    'parishDashboardPayload',
    'normalizeSacramentPriests',
    'givingCatalogChanged',
    'summarizeCharges',
  ])
    assert.equal(parishFacade[name], dashboard[name], `${name} compatibility export`);
  const f = await fixture({ parishDashboardToken: 'private-legacy-token', stripeCustomerId: 'cus_a' });
  const before = await f.saved();
  const customQr = await fixture();
  const churchUrl = 'https://church.example.test/give?source=bulletin';
  for (const invalid of [
    'javascript:alert(1)',
    'http://church.example.test',
    'https://user:pass@church.example.test',
  ]) {
    assert.equal((await customQr.call('PATCH', { givingQrDestination: invalid })).status, 422);
  }
  assert.equal((await customQr.call('PATCH', { givingQrDestination: churchUrl })).status, 200);
  assert.equal((await (await customQr.call()).json()).parish.givingQrDestination, churchUrl);
  assert.equal((await customQr.call('PATCH', { givingQrDestination: '' })).status, 200);
  assert.equal((await customQr.saved()).givingQrDestination, '');

  assert.equal((await f.call('GET', undefined, 'invalid')).status, 401);
  assert.equal((await f.call('GET', undefined, f.session.token, 'b')).status, 404);
  assert.equal((await f.call('DELETE')).status, 405);
  assert.equal((await f.call('PATCH', '{broken')).status, 400);
  assert.equal((await f.call('POST', 'null')).status, 400);
  assert.equal((await f.call('POST', { message: 'short' })).status, 400);
  assert.equal((await f.call('PATCH', { newDashboardPassword: 'short' })).status, 400);
  assert.deepEqual(await f.saved(), before, 'rejected requests do not persist changes');
  const response = await f.call();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.parish.parishId, 'a');
  assert.equal(body.parish.subscriptionMonthlyCents, 7900);
  assert.equal(body.parish.directoryEnabled, false);
  assert.equal(body.parish.parishLifeAvailable, true);
  assert.equal(body.parish.parishPricingUsage.trackingAvailable, false);
  assert.equal(body.accountingCatalogConnected, false);
  assert.ok(body.parish.onboarding);
  assert.doesNotMatch(JSON.stringify(body), /private-legacy-token|tokenHash|sessionSalt|parishDashboardSessions/);
  const { db: central, env: centralEnv } = directoryImportFixture();
  try {
    for (const migration of ['0021_accounting_control_plane.sql', '0059_parish_feature_requests.sql']) {
      central.exec(readFileSync(new URL('../migrations/' + migration, import.meta.url), 'utf8'));
    }
    central.exec(`
      INSERT INTO accounting_entities(id, parish_id, entity_status) VALUES ('entity-a', 'a', 'ready');
      INSERT INTO accounting_databases(id, accounting_entity_id, environment, database_identifier, provisioning_status, health_status)
      VALUES ('registry-a', 'entity-a', 'test', 'dashboard-books', 'ready', 'healthy');
      WITH RECURSIVE sequence(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM sequence WHERE n < 1000)
      INSERT INTO directory_people(id, created_by_parish_id, preferred_name, created_at, updated_at)
      SELECT 'person-' || n, 'a', 'Synthetic person', 0, 0 FROM sequence;
      INSERT INTO directory_parish_affiliations(id, person_id, parish_id, status, created_at, updated_at)
      SELECT 'affiliation-' || id, id, 'a', 'member', 0, 0 FROM directory_people;
      INSERT INTO directory_person_links(id, person_id, link_type, external_id, created_at, updated_at)
      SELECT 'link-' || id, id, 'platform_user', 'user-' || id, 0, 0 FROM directory_people;
    `);
    const connected = await fixture();
    Object.assign(connected.env, {
      AGAPAY_DB: centralEnv.AGAPAY_DB,
      ACCOUNTING_DATABASE_BINDINGS: JSON.stringify({ 'dashboard-books': 'TEST_BOOKS' }),
      TEST_BOOKS: { prepare: () => assert.fail('Dashboard startup must not query parish books') },
    });
    const result = await connected.call();
    assert.equal(result.status, 200);
    const payload = await result.json();
    assert.equal(payload.accountingCatalogConnected, true);
    assert.equal(payload.parish.parishPricingUsage.representedHouseholds, 1000);
  } finally {
    central.close();
  }
  const savedResponse = await f.call('PATCH', {
    parishName: ' New A ',
    timezone: 'not/a-zone',
    patronalFeastDate: '2026-06-15',
    sacramentPriests: [
      {
        name: ' Priest ',
        email: ' priest@example.test ',
        serviceTypes: ['wedding', 'unknown', 'wedding'],
        customServices: [{ id: ' House Blessing! ', label: ' Bless house ', mode: 'schedule' }],
      },
    ],
  });
  assert.equal(savedResponse.status, 200);
  const saved = await f.saved();
  assert.equal(saved.parishName, 'New A');
  assert.equal(saved.timezone, '');
  assert.equal(saved.patronalFeastDate, '06-15');
  assert.deepEqual(saved.sacramentPriests[0], {
    name: 'Priest',
    email: 'priest@example.test',
    serviceTypes: ['wedding'],
    customServices: [{ id: 'houseblessing', label: 'Bless house', mode: 'schedule' }],
  });
  assert.equal(saved.taxLegalName, before.taxLegalName);
  assert.deepEqual(saved.funds, before.funds);
  const julian = await fixture({ liturgicalCalendar: 'julian' });
  assert.equal(
    (
      await julian.call('PATCH', {
        patronalFeastName: 'Custom saint',
        patronalFeastChurchDate: '11-25',
        patronalFeastDate: '11-25',
      })
    ).status,
    200
  );
  assert.equal(
    (await julian.saved()).patronalFeastDate,
    '12-08',
    'server computes civil date rather than trusting the client'
  );
  assert.equal((await julian.saved()).patronalFeastChurchDate, '11-25');
  assert.equal((await (await julian.call()).json()).parish.patronalFeastChurchDate, '11-25');
  const validFeast = await julian.saved();
  assert.equal((await julian.call('PATCH', { patronalFeastChurchDate: '02-30' })).status, 422);
  assert.deepEqual(await julian.saved(), validFeast);
  assert.equal((await julian.call('PATCH', { liturgicalCalendar: 'gregorian' })).status, 200);
  assert.equal((await julian.saved()).patronalFeastDate, '11-25');
  const calendarBefore = await f.saved();
  assert.equal((await f.call('PATCH', { koinoniaCalendarUrl: 'http://127.0.0.1/private' })).status, 422);
  assert.deepEqual(await f.saved(), calendarBefore);

  const starter = await fixture({ subscriptionTier: 'starter' });
  assert.equal((await starter.call('PATCH', { campaigns: [] })).status, 403);
  assert.equal((await starter.call('PATCH', { funds: [] })).status, 422);
  const reserved = await fixture({ communityType: 'business' });
  assert.equal((await reserved.call('PATCH', { funds: [] })).status, 403);
  const onboarding = await fixture({ onboardingWorkflowVersion: 1, onboardingState: 'CONFIGURING' });
  assert.equal((await onboarding.call('PATCH', { givingStatus: 'active' })).status, 409);
  assert.equal((await onboarding.saved()).givingStatus, 'hidden');

  const linked = await fixture({
    funds: [{ id: 'general', name: 'General Operating Fund', accountingFundId: 'fund_general' }],
  });
  const linkedBefore = await linked.saved();
  const unavailable = await linked.call('PATCH', { funds: [{ ...linkedBefore.funds[0], name: 'Changed' }] });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error, 'accounting_catalog_unavailable');
  assert.deepEqual(await linked.saved(), linkedBefore, 'failed Accounting sync prevents registration persistence');
  const preserved = await linked.call('PATCH', {
    funds: [{ ...linkedBefore.funds[0], name: 'Ignored' }],
    givingCatalogChanged: false,
  });
  assert.equal(preserved.status, 200);
  assert.deepEqual((await linked.saved()).funds, linkedBefore.funds);

  const handlerUrl = new URL('../src/handlers/parish-dashboard-handler.js', import.meta.url);
  const compiled = transformSync(readFileSync(handlerUrl, 'utf8'), { format: 'cjs', target: 'es2022' }).code;
  const dependencies = new Map();
  for (const [, specifier] of compiled.matchAll(/require\("([^"]+)"\)/g))
    dependencies.set(specifier, await import(new URL(specifier, handlerUrl)));
  let syncCalls = 0,
    failSync = false;
  const wiring = dependencies.get('../accounting/source-wiring.js');
  dependencies.set('../accounting/source-wiring.js', {
    ...wiring,
    synchronizeGivingCatalogWithAccounting: async (env, parishId, registration) => {
      syncCalls++;
      return failSync
        ? { available: false }
        : {
            available: true,
            synchronized: 1,
            funds: registration.funds.map((fund) => ({ ...fund, accountingFundId: 'fund_general' })),
            campaigns: registration.campaigns,
            feastCampaigns: registration.feastCampaigns,
          };
    },
  });
  dependencies.set('../lib/accounting-availability.js', {
    ...dependencies.get('../lib/accounting-availability.js'),
    accountingCatalogRequiredForParish: async () => true,
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(
    (specifier) => dependencies.get(specifier),
    module,
    module.exports
  );
  const unlinked = await fixture({ subscriptionTier: 'parish' });
  assert.equal(
    (await unlinked.call('PATCH', { parishName: 'Saved settings' }, unlinked.session.token, 'a', module.exports))
      .status,
    200
  );
  assert.equal(
    (await unlinked.saved()).funds[0].accountingFundId,
    'fund_general',
    'ordinary settings saves repair missing Accounting links'
  );
  assert.equal(syncCalls, 1);
  assert.equal(
    (
      await unlinked.call(
        'PATCH',
        { givingSetupReviewed: true, givingCatalogChanged: false },
        unlinked.session.token,
        'a',
        module.exports
      )
    ).status,
    200
  );
  assert.equal(syncCalls, 2, 'unchanged giving reviews still synchronize the Accounting mapping');
  failSync = true;
  const unchanged = await unlinked.saved();
  assert.equal(
    (await unlinked.call('PATCH', { givingSetupReviewed: true }, unlinked.session.token, 'a', module.exports)).status,
    503
  );
  assert.deepEqual(await unlinked.saved(), unchanged, 'failed synchronization cannot persist an unverified mapping');

  const password = await fixture({ parishDashboardToken: 'old-token' });
  const rotation = await password.call('PATCH', { newDashboardPassword: 'new-test-password-123' });
  assert.equal(rotation.status, 200);
  const rotated = await rotation.json();
  assert.ok(rotated.token);
  assert.equal((await password.call('GET', undefined, password.session.token)).status, 401);
  assert.equal((await password.call('GET', undefined, rotated.token)).status, 200);
  const secured = await password.saved();
  assert.equal(await verifyParishDashboardPassword(secured, 'new-test-password-123'), true);
  assert.equal(secured.parishDashboardToken, '');
  assert.equal(secured.parishDashboardSessions.length, 1);
  assert.equal(secured.parishDashboardSessions[0].mfaVerifiedAt, '', 'unverified rotation cannot create MFA assurance');

  for (const accessType of ['primary_parish', 'staff']) {
    const mfaVerifiedAt = new Date(Date.now() - 60_000).toISOString();
    const verified = await fixture({}, { mfaVerifiedAt, accessType });
    const response = await verified.call('PATCH', { newDashboardPassword: 'verified-rotation-password-123' });
    assert.equal(response.status, 200);
    const { token } = await response.json();
    assert.equal((await verified.call('GET', undefined, verified.session.token)).status, 401);
    assert.equal((await verified.call('GET', undefined, token)).status, 200);
    const sessions = (await verified.saved()).parishDashboardSessions;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].mfaVerifiedAt, mfaVerifiedAt, 'rotation preserves the original MFA timestamp');
    assert.equal(sessions[0].accessType, accessType, 'rotation cannot promote staff access to primary parish');
  }

  const interest = await fixture({ subscriptionTier: 'starter' });
  const shopper = await issueDonorSession(interest.env, {
    email: 'shopper@example.test',
    emailVerifiedAt: new Date().toISOString(),
    defaultParishId: 'a',
  });
  const requestBookstore = (parishId, token = shopper.token) =>
    handleDonorBookstoreRequestFeature(
      new Request('https://example.test/api/donor/bookstore/request-feature', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'X-AGAPAY-Donor-Email': shopper.donor.email },
        body: JSON.stringify({ parishId }),
      }),
      interest.env
    );
  const getBookstore = async (session = shopper) =>
    (
      await handleDonorBookstore(
        new Request('https://example.test/api/donor/bookstore', {
          headers: { authorization: `Bearer ${session.token}`, 'X-AGAPAY-Donor-Email': session.donor.email },
        }),
        interest.env
      )
    ).json();
  assert.equal((await getBookstore()).featureRequestSent, false);
  assert.equal((await requestBookstore('a', 'invalid')).status, 401);
  assert.equal((await requestBookstore('b')).status, 409);
  assert.equal((await requestBookstore('a')).status, 201);
  assert.deepEqual(await (await requestBookstore('a')).json(), { ok: true, alreadySent: true });
  assert.equal((await getBookstore()).featureRequestSent, true);
  const otherShopper = await issueDonorSession(interest.env, {
    email: 'other-shopper@example.test',
    emailVerifiedAt: new Date().toISOString(),
    defaultParishId: 'a',
  });
  assert.equal((await getBookstore(otherShopper)).featureRequestSent, false);
  const guestBookstore = await handleDonorBookstore(new Request('https://example.test/bookstore'), interest.env, 'a');
  assert.equal(Object.hasOwn(await guestBookstore.json(), 'featureRequestSent'), false);
  for (const featureId of ['ministry-service', 'pledge-tracker', 'giving-plus', 'unknown'])
    await recordParishFeatureRequest(interest.env, { parishId: 'a', featureId, donorEmail: 'person@example.test' });
  const requests = (await (await interest.call()).json()).featureRequests;
  assert.equal(requests.find((item) => item.featureId === 'bookstore')?.count, 1);
  assert.deepEqual(requests.map((item) => item.featureId).sort(), [
    'bookstore',
    'giving-plus',
    'ministry-service',
    'pledge-tracker',
  ]);
  const dismiss = (method, token, feature) =>
    dashboard.handleParishFeatureRequestDismiss(
      new Request('https://example.test/dismiss', { method, headers: { authorization: `Bearer ${token}` } }),
      interest.env,
      'a',
      feature
    );
  assert.equal((await dismiss('GET', interest.session.token, 'giving-plus')).status, 405);
  assert.equal((await dismiss('POST', 'wrong', 'giving-plus')).status, 401);
  assert.equal((await dismiss('POST', interest.session.token, 'unknown')).status, 404);
  assert.equal((await dismiss('POST', interest.session.token, 'giving-plus')).status, 200);
  assert.equal((await dismiss('POST', interest.session.token, 'bookstore')).status, 200);
  assert.equal((await getBookstore()).featureRequestSent, true);
  assert.equal(
    (await (await interest.call()).json()).featureRequests.some((item) =>
      ['giving-plus', 'bookstore'].includes(item.featureId)
    ),
    false
  );
  const calendarUrl = 'https://calendar.example.test/parish.ics';
  await interest.env.AGAPAY_REGISTRATIONS.put(
    'REG-A',
    JSON.stringify({ ...(await interest.saved()), koinoniaCalendarUrl: calendarUrl, timezone: 'UTC' })
  );
  const firstDay = new Date().toISOString().slice(0, 7).replace('-', '') + '01';
  const fixtureFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, calendarUrl);
    return new Response(
      `BEGIN:VCALENDAR\nX-WR-TIMEZONE:America/Chicago\nBEGIN:VEVENT\nDTSTART:${firstDay}T000000Z\nSUMMARY:Monthly Divine Liturgy\nEND:VEVENT\nEND:VCALENDAR`
    );
  };
  try {
    const calendar = async (query) =>
      (
        await handleDonorParishCalendar(
          new Request('https://example.test/api/donor/parish-calendar' + query, {
            headers: { authorization: `Bearer ${shopper.token}`, 'X-AGAPAY-Donor-Email': shopper.donor.email },
          }),
          interest.env
        )
      ).json();
    assert.deepEqual((await calendar('')).events, []);
    assert.equal((await calendar('')).timezone, 'UTC');
    assert.deepEqual(
      (await calendar('?view=month')).events.map(({ title }) => title),
      ['Monthly Divine Liturgy']
    );
    await interest.env.AGAPAY_REGISTRATIONS.put(
      'REG-A',
      JSON.stringify({ ...(await interest.saved()), timezone: 'not-a-time-zone' })
    );
    assert.equal((await calendar('?view=month')).timezone, 'America/Chicago');
  } finally {
    globalThis.fetch = fixtureFetch;
  }

  assert.equal(
    dashboard.givingCatalogChanged(
      { campaigns: [{ id: 'a', goalCents: 0, coverPhotoUrl: '', giftCount: 12, visibility: { current: true } }] },
      { campaigns: [{ id: 'a' }] }
    ),
    false
  );
  assert.equal(
    dashboard.givingCatalogChanged({ campaigns: [{ id: 'a', name: 'changed' }] }, { campaigns: [{ id: 'a' }] }),
    true
  );
  assert.equal(dashboard.normalizeSacramentPriests({ priestFirst: 'First', priestLast: 'Last' })[0].name, 'First Last');
  const charge = {
    id: 'ch_1',
    metadata: { agapay_payment_class: 'qualifying_donation' },
    status: 'succeeded',
    paid: true,
    created: Date.UTC(new Date().getUTCFullYear(), 0, 15) / 1000,
    amount: 10000,
    balance_transaction: { fee: 300, net: 9700 },
    billing_details: { email: 'a@example.test' },
  };
  const summary = dashboard.summarizeCharges([charge, { ...charge, id: 'ch_failed', status: 'failed' }]);
  assert.equal(summary.ytdCents, 9700);
  assert.equal(summary.giftCount, 1);
  assert.equal(summary.monthly[0].amountCents, 9700);
  assert.equal(summary.feesAbsorbedCents, 300);
  console.log('Dashboard handler TypeScript regressions passed.');
} finally {
  globalThis.fetch = originalFetch;
}
