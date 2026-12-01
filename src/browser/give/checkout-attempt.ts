interface GivingBrowserAttempt {
  fingerprint: string;
  id: string;
  startedAt: number;
}
interface Window {
  agapayGivingCheckoutAttempts?: Map<string, GivingBrowserAttempt>;
}

function givingCheckoutStorageKey(scope: string) {
  return `agapay.giving.checkout.${scope}`;
}

async function givingCheckoutRequest(
  scope: string,
  gift: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<RequestInit> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(gift)));
  const fingerprint = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  const attempts = (window.agapayGivingCheckoutAttempts ??= new Map());
  const storageKey = givingCheckoutStorageKey(scope);
  let attempt = attempts.get(scope);
  try {
    attempt ??= JSON.parse(sessionStorage.getItem(storageKey) || 'null') as GivingBrowserAttempt | undefined;
  } catch {
    // An embedded browser can block session storage.
  }
  if (attempt?.fingerprint !== fingerprint || Date.now() - attempt.startedAt >= 23 * 60 * 60 * 1000) {
    attempt = { fingerprint, id: crypto.randomUUID(), startedAt: Date.now() };
  }
  attempts.set(scope, attempt);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(attempt));
  } catch {
    // Keep the retry key in memory when storage is unavailable.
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
  window.agapayGivingCheckoutAttempts?.delete(scope);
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
