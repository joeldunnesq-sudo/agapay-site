interface GivingBrowserAttempt {
  fingerprint: string;
  id: string;
  startedAt: number;
}
const givingCheckoutAttempts = new Map<string, GivingBrowserAttempt>();

function givingCheckoutStorageKey(scope: string) {
  return `agapay.giving.checkout.${scope}`;
}

function givingCheckoutHex(bytes: Uint8Array) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

function newGivingCheckoutId() {
  // getRandomValues also works in a giving iframe embedded by an HTTP site.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = givingCheckoutHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function givingCheckoutRequest(
  scope: string,
  gift: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<RequestInit> {
  const payload = JSON.stringify(gift);
  const digest = window.isSecureContext
    ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
    : null;
  const fingerprint = digest ? givingCheckoutHex(new Uint8Array(digest)) : payload;
  const storageKey = givingCheckoutStorageKey(scope);
  let attempt = givingCheckoutAttempts.get(scope);
  if (digest) {
    try {
      attempt ??= JSON.parse(sessionStorage.getItem(storageKey) || 'null') as GivingBrowserAttempt | undefined;
    } catch {
      // An embedded browser can block session storage.
    }
  }
  if (attempt?.fingerprint !== fingerprint || Date.now() - attempt.startedAt >= 23 * 60 * 60 * 1000) {
    attempt = { fingerprint, id: newGivingCheckoutId(), startedAt: Date.now() };
  }
  givingCheckoutAttempts.set(scope, attempt);
  if (digest) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    } catch {
      // Keep the retry key in memory when storage is unavailable.
    }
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

function finishGivingCheckout(scope: string) {
  givingCheckoutAttempts.delete(scope);
  try {
    sessionStorage.removeItem(givingCheckoutStorageKey(scope));
  } catch {
    // There is no persisted key to remove when storage is unavailable.
  }
}

async function submitDonorGivingCheckout(scope: string, gift: Record<string, unknown>, signal?: AbortSignal) {
  const data = await donorApi('/api/create-checkout-session', {
    ...(await givingCheckoutRequest(scope, gift, donorAuthHeaders())),
    signal,
  });
  if (data.url) finishGivingCheckout(scope);
  return data;
}

Object.assign(window, { submitDonorGivingCheckout });
