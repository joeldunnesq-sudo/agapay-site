// Generated from src/browser/give/checkout-attempt.ts by npm run build:browser. Do not edit.
function givingCheckoutStorageKey(scope) {
  return `agapay.giving.checkout.${scope}`;
}
async function givingCheckoutRequest(scope, gift, headers = {}) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(gift)));
  const fingerprint = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  const attempts = (window.agapayGivingCheckoutAttempts ??= /* @__PURE__ */ new Map());
  const storageKey = givingCheckoutStorageKey(scope);
  let attempt = attempts.get(scope);
  try {
    attempt ??= JSON.parse(sessionStorage.getItem(storageKey) || 'null');
  } catch {}
  if (attempt?.fingerprint !== fingerprint || Date.now() - attempt.startedAt >= 23 * 60 * 60 * 1e3) {
    attempt = { fingerprint, id: crypto.randomUUID(), startedAt: Date.now() };
  }
  attempts.set(scope, attempt);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(attempt));
  } catch {}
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
  window.agapayGivingCheckoutAttempts?.delete(scope);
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
