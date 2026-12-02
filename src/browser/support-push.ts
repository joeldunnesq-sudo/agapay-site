export async function supportPushSubscription(
  configUrl: string,
  headers: HeadersInit,
  enabled = true
): Promise<PushSubscriptionJSON | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    throw new Error('This browser does not support push notifications.');
  if (enabled && (await Notification.requestPermission()) !== 'granted')
    throw new Error('Notification permission is required.');

  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!enabled) return (await registration?.pushManager.getSubscription())?.toJSON() ?? null;
  const response = await fetch(configUrl, { headers });
  const configuration = (await response.json().catch(() => ({}))) as { publicKey?: string };
  if (!response.ok || !configuration.publicKey) throw new Error('Support push is unavailable.');

  if (!registration) await navigator.serviceWorker.register('/service-worker.js');
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Could not start support push.')), 8000)
    ),
  ]);
  const current = await ready.pushManager.getSubscription();
  if (current) return current.toJSON();

  const encoded = configuration.publicKey.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '='));
  const applicationServerKey = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  const next = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  return next.toJSON();
}

export async function trySupportReplyPush(configUrl: string, headers: HeadersInit, optedIn: boolean) {
  if (!optedIn) return null;
  try {
    return await supportPushSubscription(configUrl, headers);
  } catch {
    return null;
  }
}
