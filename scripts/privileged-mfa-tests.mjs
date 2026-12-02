import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';
import { readParishDashboardSource } from './lib/parish-dashboard-source.mjs';
import { readAdminAppSource } from './lib/admin-dashboard-source.mjs';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  beginMfaAuthentication,
  beginMfaEnrollment,
  freshMfaAt,
  mfaReadiness,
  mfaStatus,
  verifyMfaAuthentication,
  verifyMfaEnrollment,
} from '../src/lib/mfa.js';
import {
  ADMIN_PASSWORD_KV_KEY,
  applyParishDashboardPassword,
  createPasswordRecord,
  issueAdminSession,
  issueParishDashboardSession,
  resolveParishDashboardSession,
} from '../src/lib/core.js';
import { setPlatformUserPassword } from '../src/lib/identity.js';
import {
  enforcePrivilegedMfa,
  handleMfaEnrollmentOptions,
  handleMfaEnrollmentVerify,
  handleParishAuthenticatorSetup,
} from '../src/handlers/mfa.js';
import worker from '../src/worker.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dirname, '..');

function makeD1Env() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(path.join(root, 'migrations', '0020_platform_identity.sql'), 'utf8'));
  db.exec(readFileSync(path.join(root, 'migrations', '0106_privileged_mfa.sql'), 'utf8'));
  db.exec(readFileSync(path.join(root, 'migrations', '0130_parish_mfa_activity.sql'), 'utf8'));
  db.exec(readFileSync(path.join(root, 'migrations', '0014_audit_log.sql'), 'utf8'));
  db.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)');
  db.exec(`CREATE TABLE registrations (
    reference TEXT PRIMARY KEY,
    parish_id TEXT,
    parish_name TEXT,
    community_type TEXT,
    stripe_account_id TEXT,
    stripe_subscription_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    received_at TEXT,
    updated_at TEXT NOT NULL,
    data TEXT NOT NULL
  )`);

  function wrap(sql) {
    return {
      _params: [],
      bind(...params) {
        this._params = params;
        return this;
      },
      async first() {
        const row = db.prepare(sql).get(...this._params);
        return row === undefined ? null : row;
      },
      async all() {
        return { results: db.prepare(sql).all(...this._params), success: true };
      },
      async run() {
        const info = db.prepare(sql).run(...this._params);
        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
      },
    };
  }

  return {
    db,
    env: {
      AGAPAY_RATE_LIMITER: memoryRateLimiter(),
      AGAPAY_DB: { prepare: (sql) => wrap(sql) },
      AGAPAY_APP_URL: 'https://agapay.app',
      AGAPAY_MFA_ENCRYPTION_KEY: 'test-only-mfa-encryption-key-that-is-not-used-in-production',
      PRIVILEGED_MFA_REQUIRED: 'true',
    },
  };
}

function decodeBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of String(value)
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '')) {
    buffer = (buffer << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function currentTotp(secret, atMs = Date.now()) {
  let counter = BigInt(Math.floor(atMs / 30_000));
  const message = Buffer.alloc(8);
  for (let index = 7; index >= 0; index -= 1) {
    message[index] = Number(counter & 255n);
    counter >>= 8n;
  }
  const digest = createHmac('sha1', decodeBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const value =
    ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(value % 1_000_000).padStart(6, '0');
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

await test('MFA migration adds encrypted profiles, passkeys, transactions, and session assurance', async () => {
  const { db } = makeD1Env();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => row.name);
  assert.ok(tables.includes('privileged_mfa_profiles'));
  assert.ok(tables.includes('privileged_webauthn_credentials'));
  assert.ok(tables.includes('privileged_mfa_transactions'));
  const columns = db
    .prepare('PRAGMA table_info(platform_users)')
    .all()
    .map((row) => row.name);
  assert.ok(columns.includes('session_mfa_verified_at'));
});

await test('MFA readiness exercises encryption without touching account storage', async () => {
  const { env } = makeD1Env();
  env.AGAPAY_DB = {
    prepare() {
      throw new Error('Readiness must not access account storage');
    },
  };
  assert.deepEqual(await mfaReadiness(env), { required: true, ok: true });
  for (const key of [undefined, '', ' \n ']) {
    assert.deepEqual(await mfaReadiness({ ...env, AGAPAY_MFA_ENCRYPTION_KEY: key }), {
      required: true,
      ok: false,
      error: 'totp_key_unconfigured',
    });
  }
});

await test('public health detects unavailable required MFA without exposing the encryption binding', async () => {
  const { env } = makeD1Env();
  env.AGAPAY_REGISTRATIONS = {
    async get() {
      return null;
    },
  };
  const request = new Request('https://agapay.app/api/health');
  const healthy = await worker.fetch(request, env, {});
  assert.equal(healthy.status, 200);
  const payload = await healthy.json();
  assert.deepEqual(payload.checks.mfa, { required: true, ok: true });
  assert.equal(JSON.stringify(payload).includes(env.AGAPAY_MFA_ENCRYPTION_KEY), false);
  delete env.AGAPAY_MFA_ENCRYPTION_KEY;
  const unavailable = await worker.fetch(request, env, {});
  assert.equal(unavailable.status, 503);
  const failed = await unavailable.json();
  assert.equal(failed.ok, false);
  assert.equal(failed.checks.mfa.error, 'totp_key_unconfigured');
  env.PRIVILEGED_MFA_REQUIRED = 'false';
  assert.equal((await worker.fetch(request, env, {})).status, 200);
});

async function enrollmentFailure(env, pendingToken) {
  const logs = [];
  const warn = console.warn;
  console.warn = (...args) => logs.push(args);
  try {
    const response = await handleMfaEnrollmentOptions(
      new Request('https://agapay.app/api/mfa/enrollment/options', {
        method: 'POST',
        body: JSON.stringify({ pendingToken, method: 'totp', displayName: 'Private administrator name' }),
      }),
      env
    );
    return { response, payload: await response.json(), logs };
  } finally {
    console.warn = warn;
  }
}

await test('missing encryption fails safely, preserves the transaction, and leaves passkeys available', async () => {
  const { env, db } = makeD1Env();
  const request = new Request('https://agapay.app/api/admin/session');
  const login = await beginMfaAuthentication(env, request, {
    principalType: 'parish_admin',
    principalId: 'test-parish',
  });
  delete env.AGAPAY_MFA_ENCRYPTION_KEY;
  const { response, payload, logs } = await enrollmentFailure(env, login.pendingToken);
  assert.equal(response.status, 503);
  assert.match(payload.error, /temporarily unavailable/);
  assert.match(payload.reference, /^[a-f0-9-]{36}$/);
  assert.deepEqual(logs, [
    [
      'mfa_request_failed',
      {
        operation: 'enrollment_options',
        reason: 'totp_key_unconfigured',
        status: 503,
        reference: payload.reference,
      },
    ],
  ]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM privileged_mfa_profiles').get().n, 0);
  const transaction = db.prepare('SELECT attempts, consumed_at FROM privileged_mfa_transactions').get();
  assert.deepEqual({ ...transaction }, { attempts: 0, consumed_at: null });
  const passkey = await beginMfaEnrollment(env, request, login.pendingToken, { method: 'passkey' });
  assert.equal(passkey.method, 'passkey');
  assert.equal(passkey.options.authenticatorSelection.userVerification, 'required');
});

await test('enrollment diagnostics distinguish storage failures without leaking raw errors or credentials', async () => {
  const { env } = makeD1Env();
  const request = new Request('https://agapay.app/api/admin/session');
  const login = await beginMfaAuthentication(env, request, {
    principalType: 'parish_admin',
    principalId: 'test-parish',
  });
  const originalDb = env.AGAPAY_DB;
  for (const [pattern, reason, status] of [
    [/INSERT INTO privileged_mfa_profiles/, 'totp_profile_write_failed', 503],
    [/UPDATE privileged_mfa_transactions\s+SET webauthn_challenge/, 'totp_transaction_write_failed', 503],
    [/SELECT \* FROM privileged_mfa_transactions/, 'unexpected_failure', 500],
  ]) {
    env.AGAPAY_DB = {
      prepare(sql) {
        if (pattern.test(sql))
          throw new Error('D1_ERROR: sensitive-setup-key sensitive-token private-email@example.test');
        return originalDb.prepare(sql);
      },
    };
    const result = await enrollmentFailure(env, login.pendingToken);
    assert.equal(result.response.status, status);
    assert.equal(result.logs[0][1].reason, reason);
    const exposed = JSON.stringify({ payload: result.payload, logs: result.logs });
    for (const secret of [
      'sensitive-setup-key',
      'sensitive-token',
      'private-email',
      'Private administrator name',
      login.pendingToken,
      env.AGAPAY_MFA_ENCRYPTION_KEY,
    ]) {
      assert.equal(exposed.includes(secret), false);
    }
  }
});

await test('expired enrollment keeps actionable instructions and a searchable error reference', async () => {
  const { env } = makeD1Env();
  const result = await enrollmentFailure(env, 'invalid-token');
  assert.equal(result.response.status, 400);
  assert.equal(result.payload.error, 'MFA setup expired. Please sign in again.');
  assert.equal(result.logs[0][1].reason, 'setup_expired');
  assert.equal(result.logs[0][1].reference, result.payload.reference);
});

await test('TOTP enrollment encrypts the secret and issues one-time recovery codes', async () => {
  const { env, db } = makeD1Env();
  const request = new Request('https://agapay.app/api/admin/session');
  const login = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
    metadata: { actor: 'Security Test' },
  });
  assert.equal(login.enrollmentRequired, true);

  const setup = await beginMfaEnrollment(env, request, login.pendingToken, {
    method: 'totp',
    displayName: 'Security Test',
  });
  assert.match(setup.secret, /^[A-Z2-7]+$/);
  const profileBefore = db
    .prepare('SELECT * FROM privileged_mfa_profiles WHERE principal_type = ? AND principal_id = ?')
    .get('platform_admin', 'platform');
  assert.notEqual(profileBefore.totp_secret_ciphertext, setup.secret);
  assert.equal(profileBefore.totp_confirmed_at, null);

  const verified = await verifyMfaEnrollment(env, request, login.pendingToken, {
    method: 'totp',
    code: currentTotp(setup.secret),
  });
  assert.equal(verified.recoveryCodes.length, 10);
  assert.equal(new Set(verified.recoveryCodes).size, 10);
  const status = await mfaStatus(env, 'platform_admin', 'platform');
  assert.deepEqual(status.methods, ['totp', 'recovery']);
  assert.equal(status.recoveryCodesRemaining, 10);
});

await test('TOTP login succeeds and a recovery code can only be used once', async () => {
  const { env } = makeD1Env();
  const request = new Request('https://agapay.app/api/admin/session');
  const enrollment = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  const setup = await beginMfaEnrollment(env, request, enrollment.pendingToken, { method: 'totp' });
  const enrolled = await verifyMfaEnrollment(env, request, enrollment.pendingToken, {
    method: 'totp',
    code: currentTotp(setup.secret),
  });

  const totpLogin = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  assert.equal(totpLogin.enrollmentRequired, false);
  const totpResult = await verifyMfaAuthentication(env, request, totpLogin.pendingToken, {
    method: 'totp',
    code: currentTotp(setup.secret),
  });
  assert.equal(totpResult.transaction.principal_id, 'platform');

  const recoveryLogin = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  await verifyMfaAuthentication(env, request, recoveryLogin.pendingToken, {
    method: 'recovery',
    code: enrolled.recoveryCodes[0],
  });
  const reusedLogin = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  await assert.rejects(
    verifyMfaAuthentication(env, request, reusedLogin.pendingToken, {
      method: 'recovery',
      code: enrolled.recoveryCodes[0],
    }),
    /invalid|already been used/i
  );
  assert.equal((await mfaStatus(env, 'platform_admin', 'platform')).recoveryCodesRemaining, 9);
});

await test('a password-authenticated login cannot register a replacement factor after enrollment', async () => {
  const { env } = makeD1Env();
  const request = new Request('https://agapay.app/api/admin/session');
  const firstLogin = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  const setup = await beginMfaEnrollment(env, request, firstLogin.pendingToken, { method: 'totp' });
  await verifyMfaEnrollment(env, request, firstLogin.pendingToken, { method: 'totp', code: currentTotp(setup.secret) });

  const passwordOnlyLogin = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  assert.equal(passwordOnlyLogin.enrollmentRequired, false);
  await assert.rejects(
    beginMfaEnrollment(env, request, passwordOnlyLogin.pendingToken, { method: 'passkey' }),
    /verify an existing MFA method/i
  );
});

await test('step-up assurance expires after fifteen minutes', async () => {
  const now = Date.now();
  assert.equal(freshMfaAt(new Date(now - 14 * 60_000).toISOString(), now), true);
  assert.equal(freshMfaAt(new Date(now - 16 * 60_000).toISOString(), now), false);
  assert.equal(freshMfaAt('', now), false);
});

await test('admin email MFA requires existing enrollment and the configured inbox', async () => {
  const { env, db } = makeD1Env();
  const password = 'synthetic-admin-password';
  const email = 'admin-owner@example.test';
  env.AGAPAY_ADMIN_MFA_EMAIL = email;
  env.RESEND_API_KEY = 'synthetic-provider-key';
  db.prepare('INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?)').run(
    ADMIN_PASSWORD_KV_KEY, JSON.stringify(await createPasswordRecord(password)), new Date().toISOString()
  );
  const inbox = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    inbox.push(JSON.parse(options.body));
    return Response.json({ id: 'synthetic-admin-code' });
  };
  const post = (path, data) => worker.fetch(new Request('https://agapay.app' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }), env);
  try {
    assert.equal((await post('/api/admin/session', { password: 'wrong' })).status, 401);
    const initial = await (await post('/api/admin/session', { password })).json();
    assert.equal(initial.enrollmentRequired, true);
    assert.ok(!initial.methods.includes('email'));
    assert.equal((await post('/api/mfa/email/send', { pendingToken: initial.pendingToken })).status, 400);
    db.prepare(`INSERT INTO privileged_webauthn_credentials
      (credential_id, principal_type, principal_id, credential_public_key) VALUES (?, ?, ?, ?)`)
      .run('YWRtaW4ta2V5', 'platform_admin', 'platform', 'synthetic-public-key');
    const challenge = await (await post('/api/admin/session', { password, email: 'attacker@example.test' })).json();
    assert.deepEqual(challenge.methods, ['email', 'passkey']);
    assert.equal(challenge.emailHint, 'a•••@example.test');
    assert.equal((await post('/api/mfa/email/send', { pendingToken: challenge.pendingToken, email: 'attacker@example.test' })).status, 200);
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].to, email);
    assert.match(inbox[0].text, /AGAPAY Admin/);
    const code = inbox[0].text.match(/\b(\d{6})\b/)[1];
    const proof = { pendingToken: challenge.pendingToken, method: 'email', code };
    env.AGAPAY_ADMIN_MFA_EMAIL = 'changed@example.test';
    assert.equal((await post('/api/mfa/verify', proof)).status, 400);
    env.AGAPAY_ADMIN_MFA_EMAIL = email;
    const confirmed = await post('/api/mfa/verify', proof);
    assert.equal(confirmed.status, 200);
    assert.ok((await confirmed.json()).token);
    assert.equal((await post('/api/mfa/verify', proof)).status, 400);
    const stepUp = await beginMfaAuthentication(env, new Request('https://agapay.app/admin'), {
      principalType: 'platform_admin', principalId: 'platform', purpose: 'step_up', metadata: { emailRecipient: email },
    });
    assert.ok(!stepUp.methods.includes('email'));
  } finally {
    globalThis.fetch = fetchOriginal;
    db.close();
  }
});

await test('parish login and named staff prefer an emailed code with one-time verification', async () => {
  const { env, db } = makeD1Env();
  const parishId = 'email-mfa-parish';
  const password = 'synthetic-parish-password';
  const staffEmail = 'staff@example.test';
  const staffUserId = 'staff-email-test';
  const financeEmail = 'finance@example.test';
  env.RESEND_API_KEY = 'synthetic-email-provider-key';
  const registration = await applyParishDashboardPassword(
    { parishId, parishName: 'Email MFA Parish', priestEmail: 'clergy@example.test', treasurerEmail: financeEmail },
    password
  );
  db.prepare('INSERT INTO registrations(reference,parish_id,updated_at,data) VALUES(?,?,?,?)').run(
    'email-mfa-registration',
    parishId,
    new Date().toISOString(),
    JSON.stringify(registration)
  );
  db.prepare('INSERT INTO platform_users(id,email) VALUES(?,?)').run(staffUserId, staffEmail);
  await setPlatformUserPassword(env, staffUserId, password);
  db.prepare('INSERT INTO parish_memberships(id,user_id,parish_id,status) VALUES(?,?,?,?)').run(
    'staff-email-membership',
    staffUserId,
    parishId,
    'active'
  );

  const deliveries = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    deliveries.push(JSON.parse(options.body));
    return Response.json({ id: 'synthetic-email' });
  };
  const post = (path, body, token) =>
    worker.fetch(
      new Request(`https://agapay.app${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
      env
    );
  const send = '/api/mfa/email/send';
  const verify = '/api/mfa/verify';
  const stored = () => JSON.parse(db.prepare('SELECT data FROM registrations WHERE parish_id = ?').get(parishId).data);
  try {
    const parishPath = `/api/parish/dashboard/${parishId}/session`;
    assert.equal((await post(parishPath, { password: 'wrong' })).status, 401);
    const login = await post(parishPath, { password, email: 'untrusted@example.test' });
    assert.equal(login.status, 200);
    const { pendingToken, methods, token, enrollmentRequired, emailHint } = await login.json();
    assert.equal(token, undefined);
    assert.deepEqual(methods, ['email']);
    assert.equal(emailHint, 'f•••@example.test');
    assert.equal(enrollmentRequired, false);
    assert.equal(deliveries.length, 0);
    assert.equal((await post('/api/mfa/enrollment/options', { pendingToken, method: 'totp' })).status, 400);
    assert.equal((await post(send, { pendingToken, email: 'untrusted@example.test' })).status, 200);
    assert.equal((await post(send, { pendingToken })).status, 400);
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].to, financeEmail);
    const code = deliveries[0].text.match(/\b(\d{6})\b/)[1];
    assert.match(deliveries[0].html, /Verify your sign-in/);
    assert.match(deliveries[0].html, /bgcolor="#061522"/);
    assert.match(deliveries[0].html, /border:2px solid #c9a25b/);
    assert.ok(deliveries[0].html.includes(`>${code}</td>`), 'the HTML and plain-text parts carry the same code');
    assert.equal((await post(verify, { pendingToken, method: 'email', code: 'invalid' })).status, 400);
    const transactionId = pendingToken.split('.')[0];
    const metadata = JSON.parse(
      db.prepare('SELECT metadata_json FROM privileged_mfa_transactions WHERE id = ?').get(transactionId).metadata_json
    );
    assert.match(metadata.emailCodeHash, /^[A-Za-z0-9_-]{43}$/);
    const proof = { pendingToken, method: 'email', code };
    const confirmations = await Promise.all([post(verify, proof), post(verify, proof)]);
    assert.deepEqual(confirmations.map((response) => response.status).sort(), [200, 400]);
    const parishSession = await confirmations.find((response) => response.ok).json();
    assert.ok((await resolveParishDashboardSession(stored(), parishSession.token)).mfaVerifiedAt);
    assert.equal((await post(send, { pendingToken })).status, 400);

    // A parish with a passkey from before the rollout can switch on its next login.
    db.prepare(
      `INSERT INTO privileged_webauthn_credentials
        (credential_id, principal_type, principal_id, credential_public_key) VALUES (?, ?, ?, ?)`
    ).run('c2F2ZWQ', 'parish_admin', parishId, 'saved-public-key');
    const returning = await (await post(parishPath, { password })).json();
    assert.deepEqual(returning.methods, ['email', 'passkey']);
    assert.equal(returning.enrollmentRequired, false);
    assert.equal(returning.passkeyOptions.allowCredentials[0].id, 'c2F2ZWQ');
    assert.equal((await post(send, { pendingToken: returning.pendingToken })).status, 200);
    const returningCode = deliveries.at(-1).text.match(/\b(\d{6})\b/)[1];
    const switched = await post(verify, { pendingToken: returning.pendingToken, method: 'email', code: returningCode });
    assert.equal(switched.status, 200);
    assert.ok((await resolveParishDashboardSession(stored(), (await switched.json()).token)).mfaVerifiedAt);
    assert.deepEqual((await mfaStatus(env, 'parish_admin', parishId)).methods, ['passkey']);

    const staffLogin = await post('/api/identity/login', { email: staffEmail, password, parishId });
    assert.equal(staffLogin.status, 200);
    const staff = await staffLogin.json();
    assert.deepEqual(staff.methods, ['email']);
    assert.equal((await post(send, { pendingToken: staff.pendingToken })).status, 200);
    assert.equal(deliveries.at(-1).to, staffEmail);
    const staffCode = deliveries.at(-1).text.match(/\b(\d{6})\b/)[1];
    const confirmed = await post(verify, { pendingToken: staff.pendingToken, method: 'email', code: staffCode });
    assert.equal(confirmed.status, 200);
    const { parishToken } = await confirmed.json();
    assert.equal((await resolveParishDashboardSession(stored(), parishToken)).staffUserId, staffUserId);
    const startStepUp = await post(
      '/api/mfa/step-up',
      { principalType: 'parish_admin', principalId: parishId },
      parishToken
    );
    assert.equal(startStepUp.status, 200);
    const stepUp = await startStepUp.json();
    assert.deepEqual(stepUp.methods, ['email']);
    assert.equal((await post(send, { pendingToken: stepUp.pendingToken })).status, 200);
    assert.equal(deliveries.at(-1).to, staffEmail);
    const stepUpProof = {
      pendingToken: stepUp.pendingToken,
      method: 'email',
      code: deliveries.at(-1).text.match(/\b(\d{6})\b/)[1],
    };
    db.prepare('UPDATE parish_memberships SET status = ? WHERE user_id = ?').run('revoked', staffUserId);
    assert.equal((await post(verify, stepUpProof)).status, 400);
    db.prepare('UPDATE parish_memberships SET status = ? WHERE user_id = ?').run('active', staffUserId);
    const refreshed = await post(verify, stepUpProof);
    assert.equal(refreshed.status, 200);
    const assurance = await refreshed.json();
    assert.equal(assurance.token, undefined);
    assert.equal((await resolveParishDashboardSession(stored(), parishToken)).mfaVerifiedAt, assurance.mfaVerifiedAt);

    delete env.RESEND_API_KEY;
    const fallback = await (await post(parishPath, { password })).json();
    assert.deepEqual(fallback.methods, ['passkey']);
    db.prepare('DELETE FROM privileged_webauthn_credentials WHERE principal_id = ?').run(parishId);
    const offline = await (await post(parishPath, { password })).json();
    assert.equal(offline.enrollmentRequired, false);
    assert.equal((await post(send, { pendingToken: offline.pendingToken })).status, 503);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

await test("adding an authenticator requires the primary parish's fresh MFA and preserves passkeys and recovery codes", async () => {
  const { env, db } = makeD1Env();
  const parishId = 'authenticator-test';
  db.exec(
    "INSERT INTO privileged_webauthn_credentials(credential_id,principal_type,principal_id,credential_public_key) VALUES('c2F2ZWQ','parish_admin','authenticator-test','saved-public-key')"
  );
  db.exec(
    `INSERT INTO privileged_mfa_profiles(principal_type,principal_id,recovery_code_hashes_json) VALUES('parish_admin','authenticator-test','["saved-hash"]')`
  );
  async function issue(options) {
    const issued = await issueParishDashboardSession({ parishId }, options);
    db.prepare('INSERT OR REPLACE INTO registrations(reference,parish_id,updated_at,data) VALUES(?,?,?,?)').run(
      'authenticator-registration',
      parishId,
      new Date().toISOString(),
      JSON.stringify(issued.registration)
    );
    return issued.token;
  }
  const request = (token, id = parishId) =>
    new Request('https://agapay.app/api/mfa/parish-authenticator', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ parishId: id }),
    });
  assert.equal((await handleParishAuthenticatorSetup(request('invalid'), env)).status, 401);
  const stale = await issue({ mfaVerifiedAt: new Date(Date.now() - 16 * 60_000).toISOString() });
  assert.equal((await handleParishAuthenticatorSetup(request(stale), env)).status, 428);
  const staff = await issue({ mfaVerifiedAt: new Date().toISOString(), accessType: 'staff' });
  assert.equal((await handleParishAuthenticatorSetup(request(staff), env)).status, 401);
  const fresh = await issue({ mfaVerifiedAt: new Date().toISOString() });
  assert.equal((await handleParishAuthenticatorSetup(request(fresh, 'another-parish'), env)).status, 401);
  const response = await handleParishAuthenticatorSetup(request(fresh), env);
  assert.equal(response.status, 200);
  const flow = await response.json();
  await assert.rejects(
    beginMfaEnrollment(env, request(fresh), flow.pendingToken, { method: 'passkey' }),
    /different method/
  );
  const setup = await beginMfaEnrollment(env, request(fresh), flow.pendingToken, { method: 'totp' });
  const completed = await handleMfaEnrollmentVerify(
    new Request('https://agapay.app/api/mfa/enrollment/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pendingToken: flow.pendingToken, method: 'totp', code: currentTotp(setup.secret) }),
    }),
    env
  );
  assert.equal(completed.status, 200);
  const verified = await completed.json();
  assert.equal(verified.token, undefined, 'adding an authenticator preserves the current session');
  assert.deepEqual(verified.recoveryCodes, []);
  assert.equal(db.prepare('SELECT count(*) n FROM privileged_webauthn_credentials').get().n, 1);
  assert.equal(
    db.prepare('SELECT recovery_code_hashes_json FROM privileged_mfa_profiles').get().recovery_code_hashes_json,
    '["saved-hash"]'
  );
  assert.equal((await handleParishAuthenticatorSetup(request(fresh), env)).status, 409);
});

await test('admin settings adds an authenticator alongside a passkey with a verified session', async () => {
  const { env, db } = makeD1Env();
  db.exec(`INSERT INTO privileged_mfa_profiles (principal_type, principal_id) VALUES ('platform_admin', 'platform');
    INSERT INTO privileged_webauthn_credentials
      (credential_id, principal_type, principal_id, credential_public_key)
    VALUES ('dGVzdC1wYXNza2V5', 'platform_admin', 'platform', 'dGVzdA');`);
  const post = (path, body, token) =>
    worker.fetch(
      new Request(`https://agapay.app${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }),
      env
    );
  const management = '/api/admin/mfa/management';
  const options = '/api/mfa/enrollment/options';
  const verify = '/api/mfa/enrollment/verify';
  const verifiedAt = new Date().toISOString();
  const admin = await issueAdminSession(env, 'Test Admin', { mfaVerifiedAt: verifiedAt });
  const other = await issueAdminSession(env, 'Other Session', { mfaVerifiedAt: verifiedAt });
  const stale = await issueAdminSession(env, 'Stale Admin', {
    mfaVerifiedAt: new Date(Date.now() - 16 * 60_000).toISOString(),
  });

  assert.equal((await post(management, {})).status, 401);
  assert.equal((await post(management, { method: 'totp' }, stale.token)).status, 428);
  const started = await post(management, { method: 'totp' }, admin.token);
  assert.equal(started.status, 200);
  const { pendingToken } = await started.json();

  assert.equal((await post(options, { pendingToken, method: 'totp' })).status, 400);
  const setupResponse = await post(options, { pendingToken, method: 'totp' }, admin.token);
  assert.equal(setupResponse.status, 200);
  const setup = await setupResponse.json();
  assert.deepEqual((await mfaStatus(env, 'platform_admin', 'platform')).methods, ['passkey']);
  const profile = db.prepare('SELECT totp_secret_ciphertext FROM privileged_mfa_profiles').get();
  assert.equal(profile.totp_secret_ciphertext, null);
  const confirmation = { pendingToken, method: 'totp', code: currentTotp(setup.secret) };
  assert.equal((await post(verify, confirmation, other.token)).status, 400);
  assert.equal((await post('/api/mfa/verify', confirmation, admin.token)).status, 400);

  const added = await post(verify, confirmation, admin.token);
  assert.equal(added.status, 200);
  const payload = await added.json();
  assert.equal(payload.token, undefined);
  assert.deepEqual(payload.status.methods, ['passkey', 'totp']);
  assert.equal(db.prepare('SELECT action FROM audit_log').get().action, 'mfa.method_added');
  assert.equal((await post(verify, confirmation, admin.token)).status, 400);

  assert.equal((await post(management, { method: 'totp' }, admin.token)).status, 409);
  const next = await (await post(management, { method: 'passkey' }, admin.token)).json();
  const passkeyOptions = await post(options, { ...next, method: 'passkey' }, admin.token);
  assert.equal(passkeyOptions.status, 200);
  assert.equal((await passkeyOptions.json()).options.excludeCredentials[0].id, 'dGVzdC1wYXNza2V5');
  const request = new Request('https://agapay.app/api/admin/session');
  const signIn = await beginMfaAuthentication(env, request, {
    principalType: 'platform_admin',
    principalId: 'platform',
  });
  assert.deepEqual(signIn.methods, ['passkey', 'totp']);
  assert.ok(signIn.passkeyOptions.challenge);
  await verifyMfaAuthentication(env, request, signIn.pendingToken, { method: 'totp', code: currentTotp(setup.secret) });
});

await test('the Worker gate rejects legacy privileged sessions and steps up stale ones', async () => {
  const { env } = makeD1Env();
  const legacy = await issueAdminSession(env, 'Legacy Admin');
  const legacyRequest = new Request('https://agapay.app/api/admin/registrations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${legacy.token}` },
  });
  const legacyGate = await enforcePrivilegedMfa(legacyRequest, env, new URL(legacyRequest.url));
  assert.equal(legacyGate.status, 401);
  assert.equal((await legacyGate.json()).code, 'mfa_relogin_required');

  const stale = await issueAdminSession(env, 'Stale Admin', {
    mfaVerifiedAt: new Date(Date.now() - 16 * 60_000).toISOString(),
  });
  const staleRequest = new Request('https://agapay.app/api/admin/registrations', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${stale.token}` },
  });
  const staleGate = await enforcePrivilegedMfa(staleRequest, env, new URL(staleRequest.url));
  assert.equal(staleGate.status, 428);
  assert.equal((await staleGate.json()).code, 'mfa_step_up_required');

  const fresh = await issueAdminSession(env, 'Fresh Admin', { mfaVerifiedAt: new Date().toISOString() });
  const freshRequest = new Request('https://agapay.app/api/admin/registrations', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${fresh.token}` },
  });
  assert.equal(await enforcePrivilegedMfa(freshRequest, env, new URL(freshRequest.url)), null);
});

await test('routine parish changes reuse a verified session while sensitive actions require fresh MFA', async () => {
  const { env, db } = makeD1Env();
  const parishId = 'refresh-safe-parish';
  const issued = await issueParishDashboardSession(
    { parishId },
    {
      mfaVerifiedAt: new Date(Date.now() - 16 * 60_000).toISOString(),
    }
  );
  db.prepare(
    `INSERT INTO registrations
    (reference, parish_id, status, received_at, updated_at, data)
    VALUES (?, ?, 'verified', ?, ?, ?)`
  ).run(
    'refresh-safe-registration',
    parishId,
    new Date().toISOString(),
    new Date().toISOString(),
    JSON.stringify(issued.registration)
  );
  const headers = { Authorization: `Bearer ${issued.token}` };

  for (const route of ['subscription-refresh', 'stripe-refresh']) {
    const request = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/${route}`, {
      method: 'POST',
      headers,
    });
    assert.equal(await enforcePrivilegedMfa(request, env, new URL(request.url)), null);
  }

  const writeRequest = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/demo-tier`, {
    method: 'POST',
    headers,
  });
  assert.equal(await enforcePrivilegedMfa(writeRequest, env, new URL(writeRequest.url)), null);
  for (const [route, method, body] of [
    ['communications', 'POST'],
    ['sacraments/example', 'PATCH'],
    ['directory/admin/households', 'POST'],
    ['', 'PATCH', { parishName: 'Updated parish', newDashboardPassword: '' }],
  ]) {
    const request = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/${route}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(await enforcePrivilegedMfa(request, env, new URL(request.url)), null, route);
  }
  for (const [route, method, body] of [
    ['onboarding', 'POST'],
    ['accounting-access/activation/start', 'POST'],
    ['accounting-access/bootstrap', 'POST'],
    ['stripe-onboarding', 'POST'],
    ['subscription-checkout', 'POST'],
    ['subscription-portal', 'POST'],
    ['settlement-profiles/example', 'PATCH'],
    ['memberships/invitations', 'POST'],
    ['memberships/invitations/example', 'DELETE'],
    ['giving-statements/preview', 'GET'],
    ['', 'PATCH', { newDashboardPassword: 'new-password' }],
  ]) {
    const request = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/${route}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const gate = await enforcePrivilegedMfa(request, env, new URL(request.url));
    assert.equal(gate?.status, 428, route);
    assert.equal((await gate.json()).code, 'mfa_step_up_required');
  }
  const ping = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/session-activity`, {
    method: 'POST',
    headers,
  });
  assert.equal((await enforcePrivilegedMfa(ping, env, new URL(ping.url))).status, 204);
  assert.equal(db.prepare('SELECT last_activity_ms = verified_at_ms AS idle FROM parish_mfa_activity').get().idle, 1);
  db.exec('UPDATE parish_mfa_activity SET last_activity_ms = verified_at_ms + 120000');
  assert.equal((await enforcePrivilegedMfa(ping, env, new URL(ping.url))).status, 204);
  assert.ok(
    db.prepare('SELECT last_activity_ms FROM parish_mfa_activity').get().last_activity_ms > Date.now() - 10_000
  );
  for (const route of ['onboarding', 'accounting-access/activation/start', 'accounting-access/bootstrap']) {
    const request = new Request(`https://agapay.app/api/parish/dashboard/${parishId}/${route}`, {
      method: 'POST',
      headers,
    });
    assert.equal(await enforcePrivilegedMfa(request, env, new URL(request.url)), null, route);
  }
});

await test('admin and parish clients load the mandatory MFA experience', async () => {
  for (const file of [
    'public/admin/login.html',
    'public/admin.html',
    'public/parish/login.html',
    'public/parish/dashboard.html',
  ]) {
    const source = readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /privileged-mfa\.js/);
    assert.match(source, /privileged-mfa\.css/);
  }
  assert.match(readAdminAppSource(), /AgapayMfa\.runFlow/);
  assert.match(readParishDashboardSource(), /AgapayMfa\.runFlow/);
});

if (!process.exitCode) console.log(`\n${passed} privileged MFA tests passed.`);
