// Generated from src/browser/give/checkout-attempt.ts by npm run build:browser. Do not edit.
const givingCheckoutAttempts = /* @__PURE__ */ new Map();
function givingCheckoutStorageKey(scope) {
  return `agapay.giving.checkout.${scope}`;
}
function givingCheckoutHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}
function newGivingCheckoutId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = givingCheckoutHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
async function givingCheckoutRequest(scope, gift, headers = {}) {
  const payload = JSON.stringify(gift);
  const digest = window.isSecureContext
    ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
    : null;
  const fingerprint = digest ? givingCheckoutHex(new Uint8Array(digest)) : payload;
  const storageKey = givingCheckoutStorageKey(scope);
  let attempt = givingCheckoutAttempts.get(scope);
  if (digest) {
    try {
      attempt ??= JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    } catch {}
  }
  if (attempt?.fingerprint !== fingerprint || Date.now() - attempt.startedAt >= 23 * 60 * 60 * 1e3) {
    attempt = { fingerprint, id: newGivingCheckoutId(), startedAt: Date.now() };
  }
  givingCheckoutAttempts.set(scope, attempt);
  if (digest) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    } catch {}
  }
  return {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Idempotency-Key': attempt.id,
    },
    body: JSON.stringify({ ...gift, ...window.agapaySecurityPayload?.() }),
  };
}
function finishGivingCheckout(scope) {
  givingCheckoutAttempts.delete(scope);
  try {
    sessionStorage.removeItem(givingCheckoutStorageKey(scope));
  } catch {}
}
async function submitDonorGivingCheckout(scope, gift, signal) {
  const data = await donorApi('/api/create-checkout-session', {
    ...(await givingCheckoutRequest(scope, gift, donorAuthHeaders())),
    signal,
  });
  if (data.url) finishGivingCheckout(scope);
  return data;
}
Object.assign(window, { submitDonorGivingCheckout });
