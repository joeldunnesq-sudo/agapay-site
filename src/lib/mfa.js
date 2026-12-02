// Generated from src/lib/mfa.ts by npm run build:server. Do not edit.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  d1,
  d1All,
  d1First,
  d1Run,
  generateSecret,
  hashSessionToken,
  privilegedMfaRequired,
  secureCompare,
  sha256Hex,
} from './core.js';
import { base64UrlToBytes, bytesToBase64Url, opaqueWebauthnUserId, safeJson, webauthnRpContext } from './webauthn.js';
import { MfaServiceError } from './mfa-diagnostics.js';
import { sendEmail } from './email.js';
import { normalizeEmail } from './normalize-email.js';
const MFA_TRANSACTION_TTL_MS = 5 * 60 * 1e3;
const MFA_STEP_UP_TTL_MS = 15 * 60 * 1e3;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1;
const RECOVERY_CODE_COUNT = 10;
const EMAIL_CODE_RESEND_MS = 3e4;
const MFA_MAX_ATTEMPTS = 10;
const MFA_PRINCIPAL_TYPES = /* @__PURE__ */ new Set(['platform_admin', 'parish_admin', 'platform_user']);
function freshMfaAt(value, nowMs = Date.now()) {
  const verifiedMs = Date.parse(String(value || ''));
  return Number.isFinite(verifiedMs) && nowMs - verifiedMs <= MFA_STEP_UP_TTL_MS;
}
function nowIso() {
  return /* @__PURE__ */ new Date().toISOString();
}
function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}
function parishDashboardMfaEmail(...addresses) {
  return addresses.map(normalizeEmail).find((address) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address)) || '';
}
function platformAdminMfaEmail(env) {
  return parishDashboardMfaEmail(env.AGAPAY_ADMIN_MFA_EMAIL);
}
function emailDeliveryConfigured(env) {
  return Boolean(String(env.RESEND_API_KEY || '').trim() && String(env.AGAPAY_MFA_ENCRYPTION_KEY || '').trim());
}
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}
function base32Decode(value) {
  const normalized = String(value || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) continue;
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(output);
}
async function encryptionKey(env) {
  const material = String(env?.AGAPAY_MFA_ENCRYPTION_KEY || '').trim();
  if (!material) throw new MfaServiceError('totp_key_unconfigured');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`agapay-mfa:v1:${material}`));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptTotpSecret(env, secret) {
  try {
    const iv = randomBytes(12);
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await encryptionKey(env),
      new TextEncoder().encode(secret)
    );
    return { ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)), iv: bytesToBase64Url(iv) };
  } catch (error) {
    if (error instanceof MfaServiceError) throw error;
    throw new MfaServiceError('totp_encrypt_failed');
  }
}
async function decryptTotpSecret(env, profile) {
  if (!profile?.totp_secret_ciphertext || !profile?.totp_secret_iv) return '';
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(profile.totp_secret_iv) },
      await encryptionKey(env),
      base64UrlToBytes(profile.totp_secret_ciphertext)
    );
    return new TextDecoder().decode(plaintext);
  } catch (error) {
    if (error instanceof MfaServiceError) throw error;
    throw new MfaServiceError('totp_decrypt_failed');
  }
}
async function mfaReadiness(env) {
  const required = privilegedMfaRequired(env);
  try {
    const secret = base32Encode(randomBytes(20));
    const encrypted = await encryptTotpSecret(env, secret);
    const decrypted = await decryptTotpSecret(env, {
      totp_secret_ciphertext: encrypted.ciphertext,
      totp_secret_iv: encrypted.iv,
    });
    const atMs = Date.now();
    const code = await hotp(secret, Math.floor(atMs / 1e3 / TOTP_PERIOD_SECONDS));
    const ok = decrypted === secret && (await verifyTotpCode(decrypted, code, atMs));
    return { required, ok, ...(!ok ? { error: 'totp_crypto_failed' } : {}) };
  } catch (error) {
    return { required, ok: false, error: error instanceof MfaServiceError ? error.reason : 'totp_crypto_failed' };
  }
}
function normalizePrincipal(principalType, principalId) {
  const type = String(principalType || '').trim();
  const id = String(principalId || '').trim();
  if (!MFA_PRINCIPAL_TYPES.has(type) || !id || id.length > 240) return null;
  return { principalType: type, principalId: id };
}
async function loadMfaProfile(env, principalType, principalId) {
  const principal = normalizePrincipal(principalType, principalId);
  if (!principal || !d1(env)) return null;
  return d1First(
    env,
    'SELECT * FROM privileged_mfa_profiles WHERE principal_type = ?1 AND principal_id = ?2',
    principal.principalType,
    principal.principalId
  );
}
async function listPasskeys(env, principalType, principalId) {
  const principal = normalizePrincipal(principalType, principalId);
  if (!principal || !d1(env)) return [];
  return d1All(
    env,
    `SELECT * FROM privileged_webauthn_credentials
     WHERE principal_type = ?1 AND principal_id = ?2 ORDER BY created_at ASC`,
    principal.principalType,
    principal.principalId
  );
}
async function mfaStatus(env, principalType, principalId) {
  const [profile, passkeys] = await Promise.all([
    loadMfaProfile(env, principalType, principalId),
    listPasskeys(env, principalType, principalId),
  ]);
  const recoveryHashes = safeJson(profile?.recovery_code_hashes_json, []);
  const methods = [];
  if (passkeys.length) methods.push('passkey');
  if (profile?.totp_confirmed_at) methods.push('totp');
  if (Array.isArray(recoveryHashes) && recoveryHashes.length) methods.push('recovery');
  return {
    enrolled: methods.includes('passkey') || methods.includes('totp'),
    methods,
    passkeys: passkeys.map((row) => ({
      id: row.credential_id,
      label: row.label || 'Passkey',
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || '',
      backedUp: Boolean(row.backed_up),
    })),
    totpEnabled: Boolean(profile?.totp_confirmed_at),
    recoveryCodesRemaining: Array.isArray(recoveryHashes) ? recoveryHashes.length : 0,
  };
}
async function saveTransaction(
  env,
  { principalType, principalId, purpose, challenge = '', method = '', metadata = {} }
) {
  const principal = normalizePrincipal(principalType, principalId);
  if (!principal || !d1(env)) throw new Error('MFA storage is unavailable.');
  const id = generateSecret('mfatx');
  const secret = generateSecret('mfapending');
  const salt = generateSecret('mfasalt');
  const tokenHash = await hashSessionToken(secret, salt);
  const expiresAt = new Date(Date.now() + MFA_TRANSACTION_TTL_MS).toISOString();
  await d1Run(
    env,
    `INSERT INTO privileged_mfa_transactions
       (id, principal_type, principal_id, purpose, token_hash, token_salt,
        webauthn_challenge, selected_method, metadata_json, attempts, expires_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11)`,
    id,
    principal.principalType,
    principal.principalId,
    purpose,
    tokenHash,
    salt,
    challenge,
    method,
    JSON.stringify(metadata || {}),
    expiresAt,
    nowIso()
  );
  return { pendingToken: `${id}.${secret}`, expiresAt };
}
async function loadMfaTransaction(env, pendingToken, { consumeAttempt = false } = {}) {
  if (!d1(env)) return null;
  const [id, secret] = String(pendingToken || '').split('.', 2);
  if (!id || !secret) return null;
  const row = await d1First(env, 'SELECT * FROM privileged_mfa_transactions WHERE id = ?1', id);
  if (
    !row ||
    row.consumed_at ||
    Date.parse(row.expires_at || '') <= Date.now() ||
    Number(row.attempts || 0) >= MFA_MAX_ATTEMPTS
  )
    return null;
  const submitted = await hashSessionToken(secret, row.token_salt || '');
  if (!secureCompare(submitted, row.token_hash || '')) return null;
  if (consumeAttempt) {
    const claimed = await d1Run(
      env,
      `UPDATE privileged_mfa_transactions SET attempts = attempts + 1
       WHERE id = ?1 AND consumed_at IS NULL AND expires_at > ?2 AND attempts < ?3`,
      id,
      nowIso(),
      MFA_MAX_ATTEMPTS
    );
    if (Number(claimed?.meta?.changes || 0) !== 1) return null;
  }
  return { ...row, metadata: safeJson(row.metadata_json, {}) };
}
async function updateTransactionChallenge(env, transactionId, challenge, method) {
  await d1Run(
    env,
    `UPDATE privileged_mfa_transactions
     SET webauthn_challenge = ?2, selected_method = ?3 WHERE id = ?1 AND consumed_at IS NULL`,
    transactionId,
    challenge,
    method
  );
}
async function consumeMfaTransaction(env, transactionId) {
  const result = await d1Run(
    env,
    'UPDATE privileged_mfa_transactions SET consumed_at = ?2 WHERE id = ?1 AND consumed_at IS NULL',
    transactionId,
    nowIso()
  );
  return Number(result?.meta?.changes || 0) === 1;
}
function emailMfaAllowed(transaction) {
  return Boolean(
    transaction.metadata?.emailRecipient &&
    (transaction.purpose === 'login' || transaction.purpose === 'step_up') &&
    (transaction.principal_type === 'parish_admin' ||
      (transaction.principal_type === 'platform_user' && transaction.metadata.parishId) ||
      (transaction.principal_type === 'platform_admin' &&
        transaction.principal_id === 'platform' &&
        transaction.purpose === 'login'))
  );
}
async function emailCodeHash(env, transactionId, code) {
  const secret = String(env.AGAPAY_MFA_ENCRYPTION_KEY || '').trim();
  if (!secret) throw new MfaServiceError('email_delivery_failed');
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(`agapay-mfa-email:v1:${transactionId}:${code}`));
  return bytesToBase64Url(new Uint8Array(digest));
}
function generateEmailCode() {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0] >= 4294e6);
  return String(value[0] % 1e6).padStart(6, '0');
}
async function sendMfaEmailCode(env, transaction) {
  if (!emailMfaAllowed(transaction)) throw new Error('Email verification is unavailable for this sign-in.');
  if (!emailDeliveryConfigured(env)) throw new MfaServiceError('email_delivery_failed');
  const now = Date.now();
  const code = generateEmailCode();
  const hash = await emailCodeHash(env, transaction.id, code);
  const reserved = await d1Run(
    env,
    `UPDATE privileged_mfa_transactions
     SET metadata_json = json_set(metadata_json, '$.emailCodeHash', ?2, '$.emailCodeSentAt', ?3)
     WHERE id = ?1 AND consumed_at IS NULL AND expires_at > ?4 AND attempts < ?5
       AND COALESCE(json_extract(metadata_json, '$.emailCodeSentAt'), 0) <= ?6`,
    transaction.id,
    hash,
    now,
    new Date(now).toISOString(),
    MFA_MAX_ATTEMPTS,
    now - EMAIL_CODE_RESEND_MS
  );
  if (Number(reserved?.meta?.changes || 0) !== 1)
    throw new Error('Wait 30 seconds before requesting another code. If your sign-in expired, sign in again.');
  const surface = transaction.principal_type === 'platform_admin' ? 'AGAPAY Admin' : 'Parish Dashboard';
  const result = await sendSignInCodeEmail(env, transaction.metadata.emailRecipient, code, surface);
  if (result.status !== 'sent') throw new MfaServiceError('email_delivery_failed');
}
function sendSignInCodeEmail(env, recipient, code, product) {
  const label = product === 'Parish Dashboard' ? 'AGAPAY parish dashboard' : product;
  return sendEmail(env, {
    from: env.AGAPAY_FROM_EMAIL || 'AGAPAY <onboarding@agapay.app>',
    to: recipient,
    subject: `Your ${label} code`,
    text: `Your ${label} verification code is ${code}. Use it before your five-minute verification window ends. If you did not request this code, you can ignore this email.`,
    html: `
      <div style="background:#f4f0e6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#061522;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fffdf8;">
          <tr>
            <td bgcolor="#061522" style="background:#061522;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:bold;">
              <img src="https://agapay.app/mark.png" alt="" width="32" height="32" style="vertical-align:middle;margin-right:8px;" />AGAPAY
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:16px;line-height:1.5;">
              <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">Verify your sign-in</h1>
              <p style="margin:0 0 20px;">Enter this code to finish signing in to ${product === 'Parish Dashboard' ? 'your Parish Dashboard' : product}.</p>
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border:2px solid #c9a25b;border-radius:8px;background:#fff9eb;padding:10px 16px;color:#061522;font-family:monospace;font-size:30px;font-weight:bold;letter-spacing:0.12em;">${code}</td>
                </tr>
              </table>
              <p style="margin:20px 0 0;">Your sign-in window lasts five minutes. If you didn’t request this code, you can ignore this email.</p>
            </td>
          </tr>
        </table>
      </div>
    `,
  });
}
async function consumeMfaEmailCode(env, transaction, code) {
  if (!emailMfaAllowed(transaction)) return false;
  const submitted = typeof code === 'string' ? code.trim() : '';
  const expected = transaction.metadata?.emailCodeHash;
  if (!/^\d{6}$/.test(submitted) || typeof expected !== 'string') return false;
  if (!secureCompare(await emailCodeHash(env, transaction.id, submitted), expected)) return false;
  const now = nowIso();
  const consumed = await d1Run(
    env,
    `UPDATE privileged_mfa_transactions SET consumed_at = ?3
     WHERE id = ?1 AND consumed_at IS NULL AND expires_at > ?3
       AND json_extract(metadata_json, '$.emailCodeHash') = ?2`,
    transaction.id,
    expected,
    now
  );
  return Number(consumed?.meta?.changes || 0) === 1;
}
async function beginMfaAuthentication(env, request, { principalType, principalId, purpose = 'login', metadata = {} }) {
  const status = await mfaStatus(env, principalType, principalId);
  const transactionMetadata =
    principalType === 'platform_admin' && (!status.enrolled || !emailDeliveryConfigured(env))
      ? { ...metadata, emailRecipient: '' }
      : metadata;
  const emailEligible = emailMfaAllowed({
    principal_type: principalType,
    principal_id: principalId,
    purpose,
    metadata: transactionMetadata,
  });
  const offerEmail = emailEligible && (emailDeliveryConfigured(env) || !status.enrolled);
  const [localPart, domain] = offerEmail ? transactionMetadata.emailRecipient.split('@') : [];
  const transaction = await saveTransaction(env, {
    principalType,
    principalId,
    purpose,
    metadata: transactionMetadata,
  });
  let passkeyOptions = null;
  if (status.methods.includes('passkey')) {
    const passkeys = await listPasskeys(env, principalType, principalId);
    const { rpID } = webauthnRpContext(request, env);
    passkeyOptions = await generateAuthenticationOptions({
      rpID,
      allowCredentials: passkeys.map((row) => ({
        id: row.credential_id,
        transports: safeJson(row.transports_json, []),
      })),
      userVerification: 'required',
      timeout: MFA_TRANSACTION_TTL_MS,
    });
    await updateTransactionChallenge(env, transaction.pendingToken.split('.')[0], passkeyOptions.challenge, 'passkey');
  }
  return {
    mfaRequired: true,
    enrollmentRequired: !status.enrolled && !emailEligible && purpose !== 'step_up',
    pendingToken: transaction.pendingToken,
    expiresAt: transaction.expiresAt,
    methods: offerEmail ? ['email', ...status.methods] : status.methods,
    ...(offerEmail ? { emailHint: `${localPart.slice(0, 1)}•••@${domain}` } : {}),
    passkeyOptions,
  };
}
async function beginAdminMfaManagement(env, sessionId, enrollmentMethod) {
  return saveTransaction(env, {
    principalType: 'platform_admin',
    principalId: 'platform',
    purpose: 'manage',
    metadata: { sessionId, enrollmentMethod },
  });
}
function isAdminManagement(transaction, adminSessionId) {
  const managing = transaction.purpose === 'manage' && transaction.principal_type === 'platform_admin';
  if (managing && (!adminSessionId || transaction.metadata?.sessionId !== adminSessionId))
    throw new Error('MFA setup expired. Please sign in again.');
  return managing;
}
async function upsertProfile(env, principalType, principalId, fields = {}) {
  const current = await loadMfaProfile(env, principalType, principalId);
  const timestamp = nowIso();
  const pick = (key, column, fallback = null) =>
    Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : (current?.[column] ?? fallback);
  await d1Run(
    env,
    `INSERT INTO privileged_mfa_profiles
       (principal_type, principal_id, totp_secret_ciphertext, totp_secret_iv,
        totp_confirmed_at, recovery_code_hashes_json, recovery_codes_generated_at,
        required_at, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
     ON CONFLICT(principal_type, principal_id) DO UPDATE SET
       totp_secret_ciphertext = excluded.totp_secret_ciphertext,
       totp_secret_iv = excluded.totp_secret_iv,
       totp_confirmed_at = excluded.totp_confirmed_at,
       recovery_code_hashes_json = excluded.recovery_code_hashes_json,
       recovery_codes_generated_at = excluded.recovery_codes_generated_at,
       required_at = excluded.required_at,
       updated_at = excluded.updated_at`,
    principalType,
    principalId,
    pick('totpSecretCiphertext', 'totp_secret_ciphertext'),
    pick('totpSecretIv', 'totp_secret_iv'),
    pick('totpConfirmedAt', 'totp_confirmed_at'),
    pick('recoveryCodeHashesJson', 'recovery_code_hashes_json', '[]'),
    pick('recoveryCodesGeneratedAt', 'recovery_codes_generated_at'),
    pick('requiredAt', 'required_at', timestamp),
    current?.created_at || timestamp
  );
}
async function beginMfaEnrollment(
  env,
  request,
  pendingToken,
  { method, adminSessionId, displayName = 'AGAPAY administrator', credentialLabel = 'Passkey' }
) {
  const transaction = await loadMfaTransaction(env, pendingToken);
  if (!transaction) throw new Error('MFA setup expired. Please sign in again.');
  const adminManagement = isAdminManagement(transaction, adminSessionId);
  if (!['login', 'invitation', 'manage'].includes(transaction.purpose))
    throw new Error('This MFA transaction cannot enroll a new method.');
  const currentStatus = await mfaStatus(env, transaction.principal_type, transaction.principal_id);
  if ((currentStatus.enrolled || emailMfaAllowed(transaction)) && transaction.purpose !== 'manage') {
    throw new Error('Verify an existing MFA method before adding another one.');
  }
  if (
    transaction.purpose === 'manage' &&
    (transaction.metadata?.enrollmentMethod !== method || (method === 'totp' && currentStatus.methods.includes('totp')))
  )
    throw new Error('This setup cannot replace an existing authenticator or add a different method.');
  if (method === 'totp') {
    const secret = base32Encode(randomBytes(20));
    const encrypted = await encryptTotpSecret(env, secret);
    try {
      if (!adminManagement)
        await upsertProfile(env, transaction.principal_type, transaction.principal_id, {
          totpSecretCiphertext: encrypted.ciphertext,
          totpSecretIv: encrypted.iv,
          totpConfirmedAt: null,
        });
    } catch {
      throw new MfaServiceError('totp_profile_write_failed');
    }
    try {
      await updateTransactionChallenge(env, transaction.id, adminManagement ? JSON.stringify(encrypted) : '', 'totp');
    } catch {
      throw new MfaServiceError('totp_transaction_write_failed');
    }
    const issuer = 'AGAPAY';
    const label = `${issuer}:${displayName}`;
    return {
      method: 'totp',
      secret,
      otpauthUri: `otpauth://totp/${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`,
    };
  }
  if (method !== 'passkey') throw new Error('Unsupported MFA method.');
  const passkeys = await listPasskeys(env, transaction.principal_type, transaction.principal_id);
  const { rpID } = webauthnRpContext(request, env);
  const options = await generateRegistrationOptions({
    rpName: 'AGAPAY',
    rpID,
    userID: await opaqueWebauthnUserId(transaction.principal_type, transaction.principal_id),
    userName: transaction.principal_id,
    userDisplayName: displayName,
    attestationType: 'none',
    excludeCredentials: passkeys.map((row) => ({
      id: row.credential_id,
      transports: safeJson(row.transports_json, []),
    })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    supportedAlgorithmIDs: [-7, -257],
    timeout: MFA_TRANSACTION_TTL_MS,
  });
  await updateTransactionChallenge(
    env,
    transaction.id,
    options.challenge,
    `passkey:${String(credentialLabel || 'Passkey').slice(0, 80)}`
  );
  return { method: 'passkey', options };
}
async function hotp(secret, counter) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ]);
  const counterBytes = new Uint8Array(8);
  let value = BigInt(counter);
  for (let index = 7; index >= 0; index -= 1) {
    counterBytes[index] = Number(value & 255n);
    value >>= 8n;
  }
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}
async function verifyTotpCode(secret, code, nowMs = Date.now()) {
  const submitted = String(code || '').replace(/\D/g, '');
  if (submitted.length !== TOTP_DIGITS) return false;
  const currentCounter = Math.floor(nowMs / 1e3 / TOTP_PERIOD_SECONDS);
  for (let offset = -TOTP_WINDOW; offset <= TOTP_WINDOW; offset += 1) {
    if (secureCompare(await hotp(secret, currentCounter + offset), submitted)) return true;
  }
  return false;
}
async function recoveryHash(principalType, principalId, code) {
  const normalized = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return sha256Hex(`mfa-recovery:v1:${principalType}:${principalId}:${normalized}`);
}
async function createRecoveryCodes(env, principalType, principalId) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(8)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  const hashes = await Promise.all(codes.map((code) => recoveryHash(principalType, principalId, code)));
  const generatedAt = nowIso();
  await upsertProfile(env, principalType, principalId, {
    recoveryCodeHashesJson: JSON.stringify(hashes),
    recoveryCodesGeneratedAt: generatedAt,
    requiredAt: generatedAt,
  });
  return codes;
}
async function ensureRecoveryCodes(env, principalType, principalId) {
  const profile = await loadMfaProfile(env, principalType, principalId);
  const hashes = safeJson(profile?.recovery_code_hashes_json, []);
  return Array.isArray(hashes) && hashes.length ? [] : createRecoveryCodes(env, principalType, principalId);
}
async function verifyMfaEnrollment(env, request, pendingToken, { method, code, credential, adminSessionId } = {}) {
  const transaction = await loadMfaTransaction(env, pendingToken, { consumeAttempt: true });
  if (!transaction) throw new Error('MFA setup expired. Please sign in again.');
  const adminManagement = isAdminManagement(transaction, adminSessionId);
  if (!['login', 'invitation', 'manage'].includes(transaction.purpose))
    throw new Error('This MFA transaction cannot enroll a new method.');
  if (transaction.purpose === 'manage' && transaction.metadata?.enrollmentMethod !== method)
    throw new Error('This setup cannot add a different method.');
  const currentStatus = await mfaStatus(env, transaction.principal_type, transaction.principal_id);
  if (transaction.purpose === 'manage' && method === 'totp' && currentStatus.methods.includes('totp'))
    throw new Error('This setup cannot replace an existing authenticator.');
  if ((currentStatus.enrolled || emailMfaAllowed(transaction)) && transaction.purpose !== 'manage') {
    throw new Error('Verify an existing MFA method before adding another one.');
  }
  if (method === 'totp') {
    if (transaction.selected_method !== 'totp') throw new Error('Authenticator setup was not started.');
    const pending = safeJson(transaction.webauthn_challenge, {});
    const profile = adminManagement
      ? { totp_secret_ciphertext: pending.ciphertext, totp_secret_iv: pending.iv }
      : await loadMfaProfile(env, transaction.principal_type, transaction.principal_id);
    const secret = await decryptTotpSecret(env, profile);
    if (!secret || !(await verifyTotpCode(secret, code))) throw new Error('That authenticator code is not valid.');
    if (adminManagement) {
      const result = await d1Run(
        env,
        `UPDATE privileged_mfa_profiles
        SET totp_secret_ciphertext = ?3, totp_secret_iv = ?4, totp_confirmed_at = ?5, updated_at = ?5
        WHERE principal_type = ?1 AND principal_id = ?2 AND totp_confirmed_at IS NULL`,
        transaction.principal_type,
        transaction.principal_id,
        pending.ciphertext,
        pending.iv,
        nowIso()
      );
      if (Number(result?.meta?.changes || 0) !== 1)
        throw new Error('This setup cannot replace an existing authenticator.');
    } else {
      await upsertProfile(env, transaction.principal_type, transaction.principal_id, {
        totpConfirmedAt: nowIso(),
        requiredAt: nowIso(),
      });
    }
  } else if (method === 'passkey') {
    if (!transaction.selected_method?.startsWith('passkey:') || !transaction.webauthn_challenge || !credential)
      throw new Error('Passkey setup was not started.');
    const { origin, rpID } = webauthnRpContext(request, env);
    const verification = await verifyRegistrationResponse({
      response: credential,
      expectedChallenge: transaction.webauthn_challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: [-7, -257],
    });
    if (!verification.verified || !verification.registrationInfo) throw new Error('The passkey could not be verified.');
    const info = verification.registrationInfo;
    const saved = info.credential;
    const label = String(transaction.selected_method || '').replace(/^passkey:/, '') || 'Passkey';
    await d1Run(
      env,
      `INSERT INTO privileged_webauthn_credentials
         (credential_id, principal_type, principal_id, credential_public_key, counter,
          transports_json, device_type, backed_up, label, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      saved.id,
      transaction.principal_type,
      transaction.principal_id,
      bytesToBase64Url(saved.publicKey),
      Number(saved.counter || 0),
      JSON.stringify(saved.transports || credential.response?.transports || []),
      info.credentialDeviceType || '',
      info.credentialBackedUp ? 1 : 0,
      label.slice(0, 80),
      nowIso()
    );
    if (!adminManagement)
      await upsertProfile(env, transaction.principal_type, transaction.principal_id, { requiredAt: nowIso() });
  } else {
    throw new Error('Unsupported MFA method.');
  }
  const recoveryCodes = adminManagement
    ? []
    : await ensureRecoveryCodes(env, transaction.principal_type, transaction.principal_id);
  await consumeMfaTransaction(env, transaction.id);
  return { transaction, recoveryCodes, verifiedAt: nowIso() };
}
async function consumeRecoveryCode(env, transaction, code) {
  const profile = await loadMfaProfile(env, transaction.principal_type, transaction.principal_id);
  const hashes = safeJson(profile?.recovery_code_hashes_json, []);
  if (!Array.isArray(hashes) || !hashes.length) return false;
  const submitted = await recoveryHash(transaction.principal_type, transaction.principal_id, code);
  const index = hashes.findIndex((hash) => secureCompare(hash, submitted));
  if (index < 0) return false;
  const next = hashes.filter((_, candidateIndex) => candidateIndex !== index);
  const result = await d1(env)
    .prepare(
      `UPDATE privileged_mfa_profiles SET recovery_code_hashes_json = ?3, updated_at = ?4
     WHERE principal_type = ?1 AND principal_id = ?2 AND recovery_code_hashes_json = ?5`
    )
    .bind(transaction.principal_type, transaction.principal_id, JSON.stringify(next), nowIso(), JSON.stringify(hashes))
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}
async function verifyMfaAuthentication(env, request, pendingToken, { method, code, credential } = {}) {
  const transaction = await loadMfaTransaction(env, pendingToken, { consumeAttempt: true });
  if (!transaction || (transaction.purpose === 'manage' && transaction.principal_type === 'platform_admin'))
    throw new Error('MFA verification expired. Please sign in again.');
  if (method === 'email') {
    if (!(await consumeMfaEmailCode(env, transaction, code)))
      throw new Error('That emailed code is invalid or has expired.');
    return { transaction, recoveryCodes: [], verifiedAt: nowIso(), method: 'email' };
  }
  if (method === 'totp') {
    const profile = await loadMfaProfile(env, transaction.principal_type, transaction.principal_id);
    if (!profile?.totp_confirmed_at || !(await verifyTotpCode(await decryptTotpSecret(env, profile), code))) {
      throw new Error('That authenticator code is not valid.');
    }
  } else if (method === 'recovery') {
    if (!(await consumeRecoveryCode(env, transaction, code)))
      throw new Error('That recovery code is invalid or has already been used.');
  } else if (method === 'passkey') {
    if (!transaction.webauthn_challenge || !credential?.id) throw new Error('Passkey verification was not started.');
    const saved = await d1First(
      env,
      `SELECT * FROM privileged_webauthn_credentials
       WHERE credential_id = ?1 AND principal_type = ?2 AND principal_id = ?3`,
      credential.id,
      transaction.principal_type,
      transaction.principal_id
    );
    if (!saved) throw new Error('That passkey is not registered for this account.');
    const { origin, rpID } = webauthnRpContext(request, env);
    const verification = await verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: transaction.webauthn_challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: saved.credential_id,
        publicKey: base64UrlToBytes(saved.credential_public_key),
        counter: Number(saved.counter || 0),
        transports: safeJson(saved.transports_json, []),
      },
      requireUserVerification: true,
    });
    if (!verification.verified) throw new Error('The passkey could not be verified.');
    await d1Run(
      env,
      `UPDATE privileged_webauthn_credentials
       SET counter = ?2, backed_up = ?3, last_used_at = ?4 WHERE credential_id = ?1`,
      saved.credential_id,
      Number(verification.authenticationInfo.newCounter || 0),
      verification.authenticationInfo.credentialBackedUp ? 1 : 0,
      nowIso()
    );
  } else {
    throw new Error('Choose a passkey, authenticator code, or recovery code.');
  }
  if (!(await consumeMfaTransaction(env, transaction.id)))
    throw new Error('MFA verification expired. Please sign in again.');
  return { transaction, recoveryCodes: [], verifiedAt: nowIso() };
}
export {
  MFA_PRINCIPAL_TYPES,
  beginAdminMfaManagement,
  beginMfaAuthentication,
  beginMfaEnrollment,
  consumeMfaTransaction,
  emailCodeHash,
  freshMfaAt,
  generateEmailCode,
  listPasskeys,
  loadMfaProfile,
  loadMfaTransaction,
  mfaReadiness,
  mfaStatus,
  parishDashboardMfaEmail,
  platformAdminMfaEmail,
  privilegedMfaRequired,
  sendMfaEmailCode,
  sendSignInCodeEmail,
  verifyMfaAuthentication,
  verifyMfaEnrollment,
  verifyTotpCode,
};
