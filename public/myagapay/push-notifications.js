// Generated from src/browser/myagapay/push-notifications.ts by npm run build:browser. Do not edit.
(function () {
  'use strict';
  function authHeaders() {
    return window.MyAgapayShell?.authHeaders({ 'Content-Type': 'application/json' }) || {};
  }
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function isIosDevice() {
    const ua = window.navigator.userAgent.toLowerCase();
    return /iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function base64UrlBytes(value) {
    const padding = '='.repeat((4 - (value.length % 4)) % 4);
    const raw = atob(`${value.replaceAll('-', '+').replaceAll('_', '/')}${padding}`);
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  }
  async function pushApi(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return null;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to update notification settings.');
    return data;
  }
  function setStatus(card, message, tone = '') {
    const status = card.querySelector('[data-push-status]');
    if (!status) return;
    status.textContent = message;
    status.dataset.tone = tone;
  }
  function renderButtons(card, subscription) {
    const enable = card.querySelector('[data-push-enable]');
    const disable = card.querySelector('[data-push-disable]');
    card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
    if (enable) enable.hidden = Boolean(subscription);
    if (disable) disable.hidden = !subscription;
    const save = card.querySelector('[data-push-save]');
    if (save) save.hidden = !subscription;
    const toggle = card.querySelector('[data-push-toggle]');
    if (toggle) {
      const controls = Array.from(card.querySelectorAll('input[data-push-preference]'));
      if (!subscription) controls.forEach((control) => (control.checked = false));
      toggle.setAttribute('aria-checked', String(controls.some((control) => control.checked)));
      toggle.disabled = !subscription && Notification.permission === 'denied';
      const preferences = card.querySelector('[data-push-preferences]');
      if (preferences) preferences.disabled = !subscription;
    }
  }
  async function syncSubscription(card, subscription, savePreferences = false) {
    const preferences = Object.fromEntries(
      Array.from(card.querySelectorAll('input[data-push-preference]'), (control) => [
        control.dataset.pushPreference,
        control.checked,
      ])
    );
    const result = await pushApi('/api/donor/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        ...subscription.toJSON(),
        ...(savePreferences && Object.keys(preferences).length ? { preferences } : {}),
      }),
    });
    if (!result) throw new Error('Sign in again to update notifications.');
    if (result.preferences) {
      card.querySelectorAll('input[data-push-preference]').forEach((control) => {
        control.checked = result.preferences[control.dataset.pushPreference];
      });
    }
  }
  async function currentRegistration() {
    const existing = await navigator.serviceWorker.getRegistration('/');
    return existing?.active ? existing : navigator.serviceWorker.ready;
  }
  async function initializeCard(card) {
    const enable = card.querySelector('[data-push-enable]');
    const disable = card.querySelector('[data-push-disable]');
    const guidance = card.querySelector('[data-push-ios-guidance]');
    const toggle = card.querySelector('[data-push-toggle]');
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
    let config;
    let registration;
    let accountSubscription = null;
    try {
      [config, registration] = await Promise.all([pushApi('/api/donor/push/config'), currentRegistration()]);
      if (!config) return;
      if (!config.configured || !config.publicKey) throw new Error('Push notifications are temporarily unavailable.');
      card.dataset.vapidPublicKey = config.publicKey;
      const subscription = await registration.pushManager.getSubscription();
      accountSubscription = subscription;
      if (subscription) await syncSubscription(card, subscription);
      const preferences = card.querySelector('[data-push-preferences]');
      if (preferences) preferences.hidden = false;
      renderButtons(card, subscription);
      if (subscription && (!toggle || toggle.getAttribute('aria-checked') === 'true')) {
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
      const error = caught;
      card.querySelector('.push-notification-actions')?.removeAttribute('aria-busy');
      if (enable) enable.disabled = true;
      setStatus(card, error.message || 'Push notifications are temporarily unavailable.', 'error');
      return;
    }
    async function enableNotifications(button) {
      button.disabled = true;
      setStatus(card, 'Waiting for your permission…');
      const controls = Array.from(card.querySelectorAll('input[data-push-preference]'));
      const previous = controls.map((control) => control.checked);
      let newSubscription;
      try {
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
            applicationServerKey: base64UrlBytes(card.dataset.vapidPublicKey),
          });
          subscription = newSubscription;
        }
        if (toggle) controls.forEach((control) => (control.checked = true));
        await syncSubscription(card, subscription, true);
        accountSubscription = subscription;
        renderButtons(card, subscription);
        setStatus(card, 'Notifications are enabled on this device.', 'success');
      } catch (caught) {
        controls.forEach((control, index) => (control.checked = previous[index]));
        await newSubscription?.unsubscribe().catch(() => false);
        const error = caught;
        setStatus(card, error.message || 'Unable to enable notifications.', 'error');
      } finally {
        button.disabled = Boolean(toggle && Notification.permission === 'denied');
      }
    }
    if (enable) enable.addEventListener('click', () => void enableNotifications(enable));
    const save = card.querySelector('[data-push-save]');
    save?.addEventListener('click', async () => {
      save.disabled = true;
      if (toggle) toggle.disabled = true;
      try {
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) throw new Error('Turn on notifications on this device first.');
        await syncSubscription(card, subscription, true);
        renderButtons(card, subscription);
        setStatus(card, 'Notification preferences saved for this device.', 'success');
      } catch (caught) {
        setStatus(card, caught.message || 'Unable to save preferences.', 'error');
      } finally {
        save.disabled = false;
        if (toggle) toggle.disabled = false;
      }
    });
    async function disableNotifications(button) {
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
        const error = caught;
        setStatus(card, error.message || 'Unable to disable notifications.', 'error');
      } finally {
        button.disabled = false;
      }
    }
    if (disable) disable.addEventListener('click', () => void disableNotifications(disable));
    toggle?.addEventListener('click', async () => {
      toggle.disabled = true;
      if (save) save.disabled = true;
      const controls = Array.from(card.querySelectorAll('input[data-push-preference]'));
      const previous = controls.map((control) => control.checked);
      try {
        if (!accountSubscription) {
          await enableNotifications(toggle);
          return;
        }
        const checked = toggle.getAttribute('aria-checked') !== 'true';
        controls.forEach((control) => (control.checked = checked));
        await syncSubscription(card, accountSubscription, true);
        renderButtons(card, accountSubscription);
        setStatus(
          card,
          checked ? 'Notifications are enabled on this device.' : 'Notifications are off on this device.'
        );
      } catch (caught) {
        controls.forEach((control, index) => (control.checked = previous[index]));
        setStatus(card, caught.message || 'Unable to update notifications.', 'error');
      } finally {
        toggle.disabled = Notification.permission === 'denied';
        if (save) save.disabled = false;
      }
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-push-notifications]').forEach((card) => void initializeCard(card));
  });
})();
