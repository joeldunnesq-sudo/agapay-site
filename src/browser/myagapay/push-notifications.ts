// Contracts for the existing browser push APIs and authenticated configuration response.
interface Navigator {
  readonly standalone?: boolean;
}
interface DonorPushResponse {
  configured?: boolean;
  publicKey?: string;
  error?: string;
  preferences?: PushPreferences;
}
type PushPreference = 'updates' | 'calendar' | 'media' | 'fasts';
type PushPreferences = Partial<Record<PushPreference, boolean>>;
(function () {
  'use strict';

  function authHeaders() {
    return window.MyAgapayShell?.authHeaders({ 'Content-Type': 'application/json' }) || {};
  }

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  // Ported from /donor/pwa-install.js so iPadOS desktop-class user agents
  // receive the same install guidance as iPhone and iPad user agents.
  function isIosDevice() {
    const ua = window.navigator.userAgent.toLowerCase();
    return /iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function base64UrlBytes(value: string) {
    const padding = '='.repeat((4 - (value.length % 4)) % 4);
    const raw = atob(`${value.replaceAll('-', '+').replaceAll('_', '/')}${padding}`);
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  }

  async function pushApi(path: string, options: RequestInit = {}): Promise<DonorPushResponse | null> {
    const response = await fetch(path, {
      ...options,
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return null;
    const data: DonorPushResponse = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to update notification settings.');
    return data;
  }

  function setStatus(card: HTMLElement, message: string, tone = '') {
    const status = card.querySelector<HTMLElement>('[data-push-status]');
    if (!status) return;
    status.textContent = message;
    status.dataset.tone = tone;
  }

  function renderButtons(card: HTMLElement, subscription: PushSubscription | null) {
    const enable = card.querySelector<HTMLButtonElement>('[data-push-enable]');
    const disable = card.querySelector<HTMLButtonElement>('[data-push-disable]');
    card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
    if (enable) enable.hidden = Boolean(subscription);
    if (disable) disable.hidden = !subscription;
  }

  const masterPreferences = (enabled: boolean) => ({
    updates: enabled,
    calendar: enabled,
    media: enabled,
    ...(enabled ? {} : { fasts: false }),
  });

  async function syncSubscription(subscription: PushSubscription, preferences?: PushPreferences) {
    const result = await pushApi('/api/donor/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        ...subscription.toJSON(),
        ...(preferences && { preferences }),
      }),
    });
    if (!result) throw new Error('Sign in again to update notifications.');
    return result.preferences;
  }

  async function currentRegistration() {
    const existing = await navigator.serviceWorker.getRegistration('/');
    return existing?.active ? existing : navigator.serviceWorker.ready;
  }

  async function initializeCard(card: HTMLElement) {
    const enable = card.querySelector<HTMLButtonElement>('[data-push-enable]');
    const disable = card.querySelector<HTMLButtonElement>('[data-push-disable]');
    const guidance = card.querySelector<HTMLElement>('[data-push-ios-guidance]');
    const toggle = card.querySelector<HTMLButtonElement>('[data-push-toggle]');
    const fastOptIn = card.querySelector<HTMLInputElement>('[data-push-fast-opt-in]');
    let preferences: PushPreferences | undefined;
    function renderFastOptIn() {
      if (!fastOptIn) return;
      fastOptIn.checked = preferences?.fasts === true;
      fastOptIn.disabled = toggle?.getAttribute('aria-checked') !== 'true' || Notification.permission === 'denied';
    }

    if (isIosDevice() && !isStandalone()) {
      card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
      if (guidance) guidance.hidden = false;
      if (enable) enable.hidden = true;
      if (disable) disable.hidden = true;
      setStatus(card, 'Install My AGAPAY before enabling notifications on this device.', 'guidance');
      return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
      if (enable) enable.hidden = true;
      setStatus(card, 'Push notifications are not supported by this browser.', 'muted');
      return;
    }

    let config: DonorPushResponse | null;
    let registration: ServiceWorkerRegistration;
    let accountSubscription: PushSubscription | null = null;
    try {
      [config, registration] = await Promise.all([pushApi('/api/donor/push/config'), currentRegistration()]);
      if (!config) return;
      if (!config.configured || !config.publicKey) throw new Error('Push notifications are temporarily unavailable.');
      card.dataset.vapidPublicKey = config.publicKey;
      const subscription = await registration.pushManager.getSubscription();
      accountSubscription = subscription;
      preferences = subscription ? await syncSubscription(subscription) : undefined;
      const enabled = Boolean(subscription) && (!preferences || Object.values(preferences).some(Boolean));
      renderButtons(card, subscription);
      if (toggle) {
        toggle.setAttribute('aria-checked', String(enabled));
        toggle.disabled = Notification.permission === 'denied';
      }
      renderFastOptIn();
      if (subscription && (!toggle || enabled)) {
        setStatus(card, 'Notifications are enabled on this device.', 'success');
      } else if (subscription) {
        setStatus(card, 'Notifications are off on this device.');
      } else if (Notification.permission === 'denied') {
        if (enable) enable.disabled = true;
        setStatus(card, 'Notifications are blocked in your browser settings.', 'muted');
      } else {
        setStatus(card, 'Notifications stay off until you choose to enable them.');
      }
    } catch (caught) {
      const error = caught as Error;
      card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
      if (enable) enable.disabled = true;
      setStatus(card, error.message || 'Push notifications are temporarily unavailable.', 'error');
      return;
    }

    async function enableNotifications(button: HTMLButtonElement) {
      button.disabled = true;
      setStatus(card, 'Waiting for your permission…');
      let newSubscription: PushSubscription | undefined;
      try {
        // This permission request is deliberately inside the user click.
        const permission = await Notification.requestPermission();
        if (permission !== 'granted')
          throw new Error(
            permission === 'denied'
              ? 'Notifications were blocked. You can change this in browser settings.'
              : 'Notification permission was not granted.'
          );
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          newSubscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: base64UrlBytes(card.dataset.vapidPublicKey!),
          });
          subscription = newSubscription;
        }
        preferences = await syncSubscription(subscription, toggle ? masterPreferences(true) : undefined);
        accountSubscription = subscription;
        renderButtons(card, subscription);
        toggle?.setAttribute('aria-checked', 'true');
        renderFastOptIn();
        setStatus(card, 'Notifications are enabled on this device.', 'success');
      } catch (caught) {
        await newSubscription?.unsubscribe().catch(() => false);
        const error = caught as Error;
        setStatus(card, error.message || 'Unable to enable notifications.', 'error');
      } finally {
        button.disabled = Boolean(toggle && Notification.permission === 'denied');
      }
    }
    if (enable) enable.addEventListener('click', () => void enableNotifications(enable));

    async function disableNotifications(button: HTMLButtonElement) {
      button.disabled = true;
      setStatus(card, 'Turning notifications off…');
      try {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const result = await pushApi('/api/donor/push/unsubscribe', {
            method: 'POST',
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          });
          if (!result) return;
          await subscription.unsubscribe();
        }
        renderButtons(card, null);
        setStatus(card, 'Notifications are off on this device.');
      } catch (caught) {
        const error = caught as Error;
        setStatus(card, error.message || 'Unable to disable notifications.', 'error');
      } finally {
        button.disabled = false;
      }
    }
    if (disable) disable.addEventListener('click', () => void disableNotifications(disable));
    toggle?.addEventListener('click', async () => {
      if (!accountSubscription) {
        await enableNotifications(toggle);
        return;
      }
      toggle.disabled = true;
      if (fastOptIn) fastOptIn.disabled = true;
      try {
        const checked = toggle.getAttribute('aria-checked') !== 'true';
        preferences = await syncSubscription(accountSubscription, masterPreferences(checked));
        toggle.setAttribute('aria-checked', String(checked));
        setStatus(
          card,
          checked ? 'Notifications are enabled on this device.' : 'Notifications are off on this device.'
        );
      } catch (caught) {
        setStatus(card, (caught as Error).message || 'Unable to update notifications.', 'error');
      } finally {
        toggle.disabled = Notification.permission === 'denied';
        renderFastOptIn();
      }
    });
    fastOptIn?.addEventListener('change', async () => {
      if (!accountSubscription || !toggle) return;
      toggle.disabled = true;
      fastOptIn.disabled = true;
      try {
        preferences = await syncSubscription(accountSubscription, {
          updates: preferences?.updates ?? true,
          calendar: preferences?.calendar ?? true,
          media: preferences?.media ?? true,
          fasts: fastOptIn.checked,
        });
        setStatus(
          card,
          preferences?.fasts ? 'Fast reminders are enabled on this device.' : 'Fast reminders are off on this device.',
          'success'
        );
      } catch (caught) {
        setStatus(card, (caught as Error).message || 'Unable to update fast reminders.', 'error');
      } finally {
        renderFastOptIn();
        toggle.disabled = Notification.permission === 'denied';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll<HTMLElement>('[data-push-notifications]').forEach((card) => void initializeCard(card));
  });
})();
