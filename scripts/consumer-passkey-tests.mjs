import { readBrowserContractSourceSync } from './lib/browser-typescript.mjs';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { readWorkerCompositionSource } from './lib/worker-composition-source.mjs';
import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';
import { handleConsumerEmailSignIn } from '../src/handlers/consumer-passkeys.js';
import { saveDonor } from '../src/lib/donor-repository.js';

import {
  beginConsumerPasskeyAuthentication,
  beginConsumerPasskeyRegistration,
  deleteConsumerPasskey,
  listConsumerPasskeys,
  migrateConsumerPasskeyEmail,
  renameConsumerPasskey,
} from '../src/lib/consumer-passkeys.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dirname, '..');

function makeD1Env() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(path.join(root, 'migrations', '0107_consumer_passkeys.sql'), 'utf8'));
  function wrap(sql) {
    return {
      params: [],
      bind(...params) {
        this.params = params;
        return this;
      },
      async first() {
        const row = db.prepare(sql).get(...this.params);
        return row === undefined ? null : row;
      },
      async all() {
        return { results: db.prepare(sql).all(...this.params), success: true };
      },
      async run() {
        const info = db.prepare(sql).run(...this.params);
        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
      },
    };
  }
  return {
    db,
    env: {
      AGAPAY_APP_URL: 'https://agapay.app',
      AGAPAY_DB: { prepare: (sql) => wrap(sql) },
    },
  };
}

let passed = 0;
async function test(name, run) {
  try {
    await run();
    passed += 1;
    console.log(`PASS - ${name}`);
  } catch (error) {
    console.error(`FAIL - ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

await test('consumer passkeys use a separate account, credential, and one-time challenge schema', async () => {
  const { db } = makeD1Env();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => row.name);
  assert.ok(tables.includes('consumer_passkey_accounts'));
  assert.ok(tables.includes('consumer_webauthn_credentials'));
  assert.ok(tables.includes('consumer_passkey_transactions'));
  assert.ok(!tables.includes('privileged_mfa_profiles'));
});

await test('registration requires a discoverable, user-verifying credential and stores only a hashed transaction token', async () => {
  const { env, db } = makeD1Env();
  const donor = { email: 'member@example.com', emailVerifiedAt: new Date().toISOString(), donorName: 'Parish Member' };
  const flow = await beginConsumerPasskeyRegistration(
    env,
    new Request('https://agapay.app/api/donor/passkeys/registration/options'),
    donor
  );
  assert.equal(flow.options.authenticatorSelection.residentKey, 'required');
  assert.equal(flow.options.authenticatorSelection.userVerification, 'required');
  assert.equal(flow.options.user.name, donor.email);
  assert.ok(flow.pendingToken.includes('.'));
  const transaction = db.prepare('SELECT * FROM consumer_passkey_transactions').get();
  assert.equal(transaction.purpose, 'registration');
  assert.notEqual(transaction.token_hash, flow.pendingToken.split('.')[1]);
  assert.equal(transaction.webauthn_challenge, flow.options.challenge);
});

await test('passwordless authentication is account-neutral and eligible for conditional passkey autofill', async () => {
  const { env, db } = makeD1Env();
  const flow = await beginConsumerPasskeyAuthentication(
    env,
    new Request('https://agapay.app/api/donor/passkeys/authentication/options')
  );
  assert.equal(flow.options.userVerification, 'required');
  assert.ok(!flow.options.allowCredentials || flow.options.allowCredentials.length === 0);
  const transaction = db.prepare('SELECT * FROM consumer_passkey_transactions').get();
  assert.equal(transaction.purpose, 'authentication');
  assert.equal(transaction.account_id, null);
});

await test('passkey management is scoped to the authenticated consumer account', async () => {
  const { env, db } = makeD1Env();
  const donor = { email: 'owner@example.com', emailVerifiedAt: new Date().toISOString() };
  await beginConsumerPasskeyRegistration(env, new Request('https://agapay.app'), donor);
  const account = db.prepare('SELECT * FROM consumer_passkey_accounts WHERE donor_email = ?').get(donor.email);
  db.prepare(
    `INSERT INTO consumer_webauthn_credentials
    (credential_id, account_id, credential_public_key, label, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))`
  ).run('credential-owner', account.id, 'AA', 'My phone');
  assert.equal((await listConsumerPasskeys(env, donor.email))[0].label, 'My phone');
  assert.equal(await renameConsumerPasskey(env, 'other@example.com', 'credential-owner', 'Stolen'), false);
  assert.equal(await deleteConsumerPasskey(env, 'other@example.com', 'credential-owner'), false);
  assert.equal(await renameConsumerPasskey(env, donor.email, 'credential-owner', 'My iPhone'), true);
  assert.equal((await listConsumerPasskeys(env, donor.email))[0].label, 'My iPhone');
  assert.equal(await deleteConsumerPasskey(env, donor.email, 'credential-owner'), true);
  assert.deepEqual(await listConsumerPasskeys(env, donor.email), []);
});

await test('a verified donor email change preserves the stable passkey account', async () => {
  const { env, db } = makeD1Env();
  const donor = { email: 'before@example.com', emailVerifiedAt: new Date().toISOString() };
  await beginConsumerPasskeyRegistration(env, new Request('https://agapay.app'), donor);
  const before = db.prepare('SELECT * FROM consumer_passkey_accounts').get();
  const result = await migrateConsumerPasskeyEmail(env, donor.email, 'after@example.com');
  const after = db.prepare('SELECT * FROM consumer_passkey_accounts').get();
  assert.equal(result.changed, true);
  assert.equal(after.id, before.id);
  assert.equal(after.donor_email, 'after@example.com');
});

await test('My AGAPAY automatically unlocks the installed app and keeps email recovery', async () => {
  const login = readFileSync(path.join(root, 'public', 'myagapay', 'login.html'), 'utf8');
  const account = readFileSync(path.join(root, 'public', 'myagapay', 'account.html'), 'utf8');
  const client = readFileSync(path.join(root, 'public', 'scripts', 'consumer-passkeys.js'), 'utf8');
  const worker = readWorkerCompositionSource(root);
  assert.doesNotMatch(login, /id="donorPasskeyLogin"|Use my passkey/);
  assert.doesNotMatch(login, /First time using passkeys\?/);
  assert.match(login, /Email sign-in/);
  assert.match(login, /biometric sign-in is unavailable/i);
  assert.match(login, /autocomplete="username webauthn"/);
  assert.match(login, /Create your passkey/);
  assert.match(login, /Create passkey on this device/);
  assert.match(account, /Sign-in &amp; security/);
  assert.match(account, /automatically when it opens/i);
  assert.match(account, /verified email and password remain available for recovery/i);
  assert.match(login, /isConditionalMediationAvailable/);
  assert.match(login, /mediation: "conditional"|mediation === "conditional"/);
  assert.match(client, /navigator\.credentials\.get/);
  assert.match(worker, /handleConsumerPasskeyAuthenticationVerify/);
  assert.match(worker, /handleConsumerPasskeyRegistrationVerify/);
});

await test('installed app starts one automatic required passkey request with email fallback', async () => {
  const login = readFileSync(path.join(root, 'public', 'myagapay', 'login.html'), 'utf8');
  const client = readFileSync(path.join(root, 'public', 'scripts', 'consumer-passkeys.js'), 'utf8');
  assert.match(
    login,
    /if \(donorSession\.installedApp\) \{[\s\S]*if \(email && token\) return openDestination\(\);[\s\S]*signInWithPasskey\(\{ signal:[\s\S]*await conditionalPasskeyPromise;[\s\S]*return;/
  );
  assert.doesNotMatch(login, /passkeyLoginButton|donorPasskeyLogin/);
  assert.match(login, /await stopConditionalPasskey\(\)/);
  assert.match(login, /Biometric sign-in was not completed/);
  assert.match(login, /recovery path/);
  assert.match(
    client,
    /friendly\.code = operation === 'registration' \? 'passkey_setup_not_completed' : 'passkey_not_selected'/
  );
  assert.doesNotMatch(client, /Passkey use was cancelled or timed out/);
  const pwaInstall = readFileSync(path.join(root, 'public', 'donor', 'pwa-install.js'), 'utf8');
  assert.doesNotMatch(pwaInstall, /redirectAuthenticatedPwaDonor|window\.location\.replace\("\/myagapay\/"\)/);
});

await test('switching apps preserves the session while unauthorized responses still require sign-in', async () => {
  const shell = readBrowserContractSourceSync('public/myagapay-shell.js');
  for (const installed of [true, false]) {
    let now = 1000;
    const values = new Map([
      ['agapayDonorEmail', 'member@example.com'],
      ['agapayDonorToken', 'valid-session'],
    ]);
    const empty = new Map();
    const store = (data) => ({
      getItem: (key) => data.get(key) || null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    });
    const listeners = new Map();
    const redirects = [];
    const document = {
      documentElement: { hasAttribute: () => false },
      visibilityState: 'visible',
      addEventListener(type, handler) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(handler);
      },
    };
    const window = {
      fetch: async () => ({ ok: true }),
      navigator: { standalone: installed },
      matchMedia: () => ({ matches: installed }),
      sessionStorage: store(installed ? values : empty),
      location: {
        pathname: '/myagapay/parish-life',
        search: '?week=2026-09-11',
        origin: 'https://agapay.test',
        href: 'https://agapay.test/myagapay/parish-life?week=2026-09-11',
        replace: (url) => redirects.push(url),
      },
      addEventListener() {},
    };
    const sessionSource = readFileSync(path.join(root, 'public/donor/session.js'), 'utf8');
    vm.runInNewContext(`${sessionSource}\n${shell}`, {
      window,
      document,
      URL,
      Date: { now: () => now },
      localStorage: store(installed ? empty : values),
    });
    for (const awayMs of [5000, 31000, 5 * 60 * 1000, 60 * 60 * 1000]) {
      document.visibilityState = 'hidden';
      for (const handler of listeners.get('visibilitychange') || []) handler();
      now += awayMs;
      document.visibilityState = 'visible';
      for (const handler of listeners.get('visibilitychange') || []) handler();
      assert.equal(values.get('agapayDonorToken'), 'valid-session');
      assert.equal(redirects.length, 0, 'resuming must not force biometric sign-in');
    }
    assert.equal(window.MyAgapayShell.handleUnauthorized({ status: 200 }), false);
    assert.equal(window.MyAgapayShell.handleUnauthorized({ status: 401 }), true);
    assert.equal(window.MyAgapayShell.handleUnauthorized({ status: 401 }), true);
    assert.equal(redirects.length, 1, 'parallel unauthorized responses trigger only one login navigation');
    assert.equal(values.has('agapayDonorToken'), false);
    const loginUrl = new URL(redirects[0]);
    assert.equal(loginUrl.searchParams.get('reason'), 'session-expired');
    assert.equal(loginUrl.searchParams.get('next'), '/myagapay/parish-life?week=2026-09-11');
  }
});

await test('verified My AGAPAY accounts receive styled one-time codes that sign in without a password', async () => {
  const { env, db } = makeD1Env();
  for (const migration of ['0001_production_records', '0137_consumer_email_codes']) {
    db.exec(readFileSync(path.join(root, 'migrations', migration + '.sql'), 'utf8'));
  }
  env.AGAPAY_RATE_LIMITER = memoryRateLimiter();
  env.RESEND_API_KEY = 'synthetic-key';
  env.AGAPAY_MFA_ENCRYPTION_KEY = 'synthetic-email-code-hmac-key';
  const email = 'member@example.test';
  await saveDonor(env, { email, emailVerifiedAt: new Date().toISOString() });
  const post = (body) =>
    handleConsumerEmailSignIn(
      new Request('https://agapay.app/api/donor/email-sign-in', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      env
    );
  const originalFetch = globalThis.fetch;
  const messages = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    messages.push(JSON.parse(options.body));
    return Response.json({ id: 'synthetic-delivery' });
  };
  try {
    const unregistered = await post({ email: 'unknown@example.test', action: 'send' });
    const sent = await post({ email, action: 'send' });
    assert.deepEqual(await unregistered.json(), await sent.json());
    await post({ email, action: 'send' });
    assert.equal(messages.length, 1, 'duplicate requests are throttled');
    assert.equal(messages[0].to, email);
    assert.match(messages[0].subject, /My AGAPAY/);
    const code = messages[0].text.match(/\b(\d{6})\b/)[1];
    assert.match(messages[0].html, /border:2px solid #c9a25b/);
    assert.ok(messages[0].html.includes(`>${code}</td>`));
    assert.notEqual(db.prepare('SELECT code_hash FROM consumer_email_codes').get().code_hash, code);
    const proof = { email, action: 'verify', code };
    const responses = await Promise.all([post(proof), post(proof)]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 401]);
    const session = await responses.find((response) => response.ok).json();
    assert.equal(session.authMethod, 'email');
    assert.equal(session.donor.email, email);
    assert.ok(session.token);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

if (!process.exitCode) console.log(`\n${passed} consumer sign-in tests passed.`);
