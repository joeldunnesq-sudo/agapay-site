import type { PasskeyAuthenticationInput, PasskeyRegistrationInput } from '../lib/consumer-passkeys.js';
import {
  d1First,
  d1Run,
  json,
  loadDonor,
  normalizeEmail,
  publicDonor,
  rateLimit,
  rateLimitByKey,
  secureCompare,
  unauthorized,
} from '../lib/core.js';
import { emailCodeHash, generateEmailCode, sendSignInCodeEmail, type MfaEnvironment } from '../lib/mfa.js';
import {
  beginConsumerPasskeyAuthentication,
  beginConsumerPasskeyRegistration,
  deleteConsumerPasskey,
  findConsumerPasskeyAccount,
  listConsumerPasskeys,
  renameConsumerPasskey,
  verifyConsumerPasskeyAuthentication,
  verifyConsumerPasskeyRegistration,
} from '../lib/consumer-passkeys.js';
import { recordAuditEvent } from '../lib/audit-log.js';
import { issueDonorSession } from './donor.js';
import { requireDonor } from './parish.js';

function passkeyError(error: unknown, status: number = 400) {
  return json(
    {
      error: String((error as { message?: unknown } | null)?.message || error || 'Passkey request failed.'),
      code: 'consumer_passkey_error',
    },
    { status }
  );
}

async function requestBody<Body = { label?: unknown }>(request: Request) {
  try {
    return (await request.json()) as Body;
  } catch {
    return null;
  }
}

export async function handleConsumerEmailSignIn(request: Request, env: MfaEnvironment) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  const limited = await rateLimit(request, env, 'consumer-email-sign-in', { limit: 25, windowSeconds: 300 });
  if (limited) return limited;
  const body = await requestBody<{ email?: unknown; action?: unknown; code?: unknown }>(request);
  const email = normalizeEmail(typeof body?.email === 'string' ? body.email : '');
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || email.length > 320)
    return json({ error: 'Enter a valid email address.' }, { status: 400 });
  const action = body?.action;
  if (action !== 'send' && action !== 'verify') return json({ error: 'Choose a sign-in action.' }, { status: 400 });
  const accountLimited = await rateLimitByKey(request, env, `consumer-email-${action}-account`, email, {
    limit: action === 'send' ? 4 : 10,
    windowSeconds: 300,
  });
  if (accountLimited) return accountLimited;
  if (!env.AGAPAY_DB || !String(env.AGAPAY_MFA_ENCRYPTION_KEY || '').trim() || !String(env.RESEND_API_KEY || '').trim())
    return json({ error: 'Email sign-in is temporarily unavailable.' }, { status: 503 });
  const now = Date.now();
  if (action === 'send') {
    const accepted = { ok: true, message: 'If this email is verified in My AGAPAY, a code is on its way.' };
    const donor = await loadDonor(env, email);
    if (!donor?.emailVerifiedAt || donor.accountDeletionRequestedAt) return json(accepted);
    const challenge = crypto.randomUUID();
    const code = generateEmailCode();
    const hash = await emailCodeHash(env, `consumer:${challenge}`, code);
    await d1Run(env, 'DELETE FROM consumer_email_codes WHERE expires_at <= ?1', now);
    const saved = await d1Run(
      env,
      `INSERT INTO consumer_email_codes (email, challenge, code_hash, sent_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(email) DO UPDATE SET challenge = excluded.challenge, code_hash = excluded.code_hash,
         sent_at = excluded.sent_at, expires_at = excluded.expires_at, attempts = 0
       WHERE consumer_email_codes.sent_at <= ?6`,
      email,
      challenge,
      hash,
      now,
      now + 300_000,
      now - 30_000
    );
    if (saved?.meta.changes === 1) await sendSignInCodeEmail(env, email, code, 'My AGAPAY');
    return json(accepted);
  }

  const invalid = () =>
    json({ error: 'That code is invalid or expired. Try again or request a new code.' }, { status: 401 });
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) return invalid();
  const pending = await d1First<{ challenge: string; code_hash: string }>(
    env,
    `UPDATE consumer_email_codes SET attempts = attempts + 1
     WHERE email = ?1 AND expires_at > ?2 AND attempts < 5 RETURNING challenge, code_hash`,
    email,
    now
  );
  if (!pending || !secureCompare(pending.code_hash, await emailCodeHash(env, `consumer:${pending.challenge}`, code)))
    return invalid();
  const donor = await loadDonor(env, email);
  if (!donor?.emailVerifiedAt || donor.accountDeletionRequestedAt) return invalid();
  const consumed = await d1Run(
    env,
    'DELETE FROM consumer_email_codes WHERE email = ?1 AND challenge = ?2 AND expires_at > ?3',
    email,
    pending.challenge,
    Date.now()
  );
  if (consumed?.meta.changes !== 1) return invalid();
  const session = await issueDonorSession(env, donor);
  return json({ ok: true, token: session.token, donor: publicDonor(session.donor), authMethod: 'email' });
}

export async function handleConsumerPasskeyAuthenticationOptions(request: Request, env: Partial<Env>) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  const limited = await rateLimit(request, env, 'consumer-passkey-auth-options', { limit: 30, windowSeconds: 300 });
  if (limited) return limited;
  try {
    return json({ ok: true, ...(await beginConsumerPasskeyAuthentication(env, request)) });
  } catch (error) {
    return passkeyError(error, 503);
  }
}

export async function handleConsumerPasskeyAuthenticationVerify(request: Request, env: Partial<Env>) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  const limited = await rateLimit(request, env, 'consumer-passkey-auth-verify', { limit: 20, windowSeconds: 300 });
  if (limited) return limited;
  const body = await requestBody<PasskeyAuthenticationInput>(request);
  if (!body) return json({ error: 'Invalid JSON body' }, { status: 400 });
  try {
    const verified = await verifyConsumerPasskeyAuthentication(env, request, body);
    const accountLimited = await rateLimitByKey(request, env, 'consumer-passkey-auth-account', verified.account.id, {
      limit: 20,
      windowSeconds: 300,
    });
    if (accountLimited) return accountLimited;
    const donor = await loadDonor(env, verified.account.donor_email);
    if (!donor?.emailVerifiedAt || donor.accountDeletionRequestedAt) return unauthorized();
    const session = await issueDonorSession(env, donor);
    await recordAuditEvent(env, request, {
      action: 'consumer_passkey.authentication_succeeded',
      actorUserId: verified.account.id,
      actorType: 'donor',
      targetType: 'consumer_passkey',
      targetId: verified.credential.id,
    });
    return json({ ok: true, token: session.token, donor: publicDonor(session.donor), authMethod: 'passkey' });
  } catch (error) {
    return passkeyError(error, 401);
  }
}

export async function handleConsumerPasskeyRegistrationOptions(request: Request, env: Partial<Env>) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  const donor = await requireDonor(request, env);
  if (!donor) return unauthorized();
  const limited = await rateLimitByKey(request, env, 'consumer-passkey-registration-options', donor.email, {
    limit: 12,
    windowSeconds: 300,
  });
  if (limited) return limited;
  try {
    return json({ ok: true, ...(await beginConsumerPasskeyRegistration(env, request, donor)) });
  } catch (error) {
    return passkeyError(error);
  }
}

export async function handleConsumerPasskeyRegistrationVerify(request: Request, env: Partial<Env>) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  const donor = await requireDonor(request, env);
  if (!donor) return unauthorized();
  const limited = await rateLimitByKey(request, env, 'consumer-passkey-registration-verify', donor.email, {
    limit: 12,
    windowSeconds: 300,
  });
  if (limited) return limited;
  const body = await requestBody<PasskeyRegistrationInput>(request);
  if (!body) return json({ error: 'Invalid JSON body' }, { status: 400 });
  try {
    const result = await verifyConsumerPasskeyRegistration(env, request, donor, body);
    await recordAuditEvent(env, request, {
      action: 'consumer_passkey.created',
      actorUserId: result.account.id,
      actorType: 'donor',
      targetType: 'consumer_passkey',
      targetId: result.passkeys.at(-1)?.id || '',
      metadata: { passkeyCount: result.passkeys.length },
    });
    return json({ ok: true, passkeys: result.passkeys });
  } catch (error) {
    return passkeyError(error);
  }
}

export async function handleConsumerPasskeys(request: Request, env: Partial<Env>, credentialId: string = '') {
  const donor = await requireDonor(request, env);
  if (!donor) return unauthorized();
  const account = await findConsumerPasskeyAccount(env, donor.email);

  if (!credentialId && request.method === 'GET') {
    return json({
      ok: true,
      supported: true,
      passkeys: await listConsumerPasskeys(env, donor.email),
      recoveryMethod: 'verified_email',
    });
  }
  if (!credentialId) return json({ error: 'Method not allowed' }, { status: 405 });

  const limited = await rateLimitByKey(request, env, 'consumer-passkey-manage', donor.email, {
    limit: 20,
    windowSeconds: 300,
  });
  if (limited) return limited;
  if (request.method === 'PATCH') {
    const body = await requestBody(request);
    if (!body) return json({ error: 'Invalid JSON body' }, { status: 400 });
    try {
      if (!(await renameConsumerPasskey(env, donor.email, credentialId, body.label))) {
        return json({ error: 'Passkey not found' }, { status: 404 });
      }
      await recordAuditEvent(env, request, {
        action: 'consumer_passkey.renamed',
        actorUserId: account?.id || '',
        actorType: 'donor',
        targetType: 'consumer_passkey',
        targetId: credentialId,
      });
      return json({ ok: true, passkeys: await listConsumerPasskeys(env, donor.email) });
    } catch (error) {
      return passkeyError(error);
    }
  }
  if (request.method === 'DELETE') {
    if (!(await deleteConsumerPasskey(env, donor.email, credentialId))) {
      return json({ error: 'Passkey not found' }, { status: 404 });
    }
    const passkeys = await listConsumerPasskeys(env, donor.email);
    await recordAuditEvent(env, request, {
      action: 'consumer_passkey.deleted',
      actorUserId: account?.id || '',
      actorType: 'donor',
      targetType: 'consumer_passkey',
      targetId: credentialId,
      metadata: { passkeyCount: passkeys.length },
    });
    return json({ ok: true, passkeys });
  }
  return json({ error: 'Method not allowed' }, { status: 405 });
}
