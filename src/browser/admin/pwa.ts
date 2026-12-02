import type { AdminAppBindings } from './app.js';
declare const authHeaders: AdminAppBindings['authHeaders'];

(function () {
  let deferredInstallPrompt: AgapayInstallPromptEvent | null = null;

  function adminInstallButtons() {
    return Array.from(document.querySelectorAll('.admin-install-btn'));
  }

  function setInstallButtonsVisible(visible: boolean) {
    adminInstallButtons().forEach((button) => button.classList.toggle('hidden', !visible));
  }

  function showInstallGuide() {
    let guide = document.querySelector<HTMLDialogElement>('#adminInstallGuide');
    if (!guide) {
      guide = document.createElement('dialog');
      guide.id = 'adminInstallGuide';
      guide.className = 'admin-install-guide';
      guide.setAttribute('aria-labelledby', 'adminInstallGuideTitle');
      guide.innerHTML = `<h2 id="adminInstallGuideTitle">Install AGAPAY Admin</h2>
        <p>On Android Chrome, open the browser menu (⋮), then choose <strong>Install and create shortcut</strong> or <strong>Add to Home screen</strong>. Tap <strong>Install</strong> where available.</p>
        <p>On iPhone in Safari, open Share and choose <strong>Add to Home Screen</strong>.</p>
        <form method="dialog"><button class="secondary btn-sm" type="submit" autofocus>Close</button></form>`;
      document.body.append(guide);
    }
    if (!guide.open) guide.showModal();
  }

  async function promptInstall() {
    const prompt = deferredInstallPrompt;
    if (!prompt) {
      showInstallGuide();
      return;
    }
    deferredInstallPrompt = null;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      showInstallGuide();
    }
  }

  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  adminInstallButtons().forEach((button) => button.addEventListener('click', promptInstall));
  setInstallButtonsVisible(!standalone);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    setInstallButtonsVisible(false);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-admin-support-push]').forEach((button) => {
    button.addEventListener('click', async () => {
      const status = document.getElementById('adminSupportPushStatus');
      if (!status) return;
      const enabled = button.dataset.adminSupportPush === 'enable';
      const path = '/api/admin/parish-support-tickets?view=push';
      button.disabled = true;
      status.textContent = 'Updating support alerts…';
      try {
        const moduleUrl = '/scripts/support-push.js';
        const { supportPushSubscription } = (await import(moduleUrl)) as typeof import('../support-push.js');
        const subscription = await supportPushSubscription(path, authHeaders(), enabled);
        if (subscription) {
          const response = await fetch(path, {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ subscription, enabled }),
          });
          const result = (await response.json().catch(() => ({}))) as { error?: string };
          if (!response.ok) throw new Error(result.error || 'Could not update support alerts.');
        }
        status.textContent = enabled
          ? 'Support alerts enabled on this device.'
          : 'Support alerts turned off on this device.';
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Could not update support alerts.';
      } finally {
        button.disabled = false;
      }
    });
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    });
  }
})();
