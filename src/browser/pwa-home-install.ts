(function () {
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function isLegacyHomepageLaunch() {
    const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
    return isStandalone() && ['/', '/index', '/index.html'].includes(pathname);
  }

  const installer = document.getElementById('appInstaller');
  // Older home-screen shortcuts and browsers that save the installer URL
  // should still open the same login route as the My AGAPAY manifest.
  if (isLegacyHomepageLaunch() || (installer && isStandalone())) {
    window.location.replace('/myagapay/login?source=pwa');
    return;
  }
  if (!installer) return;

  const button = document.querySelector<HTMLButtonElement>('#appInstallButton');
  const status = document.getElementById('appInstallStatus');
  const guide = document.getElementById('appInstallGuide');
  const browserNote = document.getElementById('installBrowserNote');
  if (!button || !status || !guide || !browserNote) return;

  const { userAgent, platform, maxTouchPoints } = navigator;
  const isIos = /iphone|ipad|ipod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const isAndroid = /android/i.test(userAgent);
  const device = isIos ? 'ios' : isAndroid ? 'android' : 'desktop';
  const instructions = guide.querySelector<HTMLDetailsElement>(`[data-install-device="${device}"]`);
  if (instructions) {
    guide.querySelectorAll('details[open]').forEach((entry) => entry.removeAttribute('open'));
    guide.prepend(instructions);
    instructions.open = true;
  }

  const isInAppBrowser = /FBAN|FBAV|Instagram|GSA\/|; wv\)/i.test(userAgent);
  const isIosSafari = /Version\/.*Safari\//i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
  if (isIos && (!isIosSafari || isInAppBrowser)) {
    browserNote.textContent = 'Open this page in Safari to follow the iPhone and iPad steps.';
  } else if (isInAppBrowser) {
    browserNote.textContent = 'Use this browser’s menu to open this page in Chrome or your usual browser.';
  }
  browserNote.hidden = !browserNote.textContent;

  const transfer = document.getElementById('installTransfer');
  if (transfer && device !== 'desktop') transfer.hidden = true;
  const shareLink = document.querySelector<HTMLButtonElement>('#installShareLink');
  const copyLink = document.querySelector<HTMLButtonElement>('#installCopyLink');
  const transferStatus = document.getElementById('installTransferStatus');
  const installUrl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  if (device === 'desktop' && installUrl && shareLink && copyLink && transferStatus) {
    const shareData = { title: 'Get My AGAPAY', url: installUrl };
    if (navigator.canShare?.(shareData)) {
      shareLink.hidden = false;
      shareLink.addEventListener('click', async () => {
        transferStatus.textContent = '';
        try {
          await navigator.share(shareData);
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'AbortError')) {
            transferStatus.textContent = 'You can still scan the code, email the link, or copy it.';
          }
        }
      });
    }
    if (navigator.clipboard) {
      copyLink.hidden = false;
      copyLink.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(installUrl);
          transferStatus.textContent = 'Link copied.';
        } catch {
          transferStatus.textContent = installUrl;
        }
      });
    }
  }

  let deferredInstallPrompt: AgapayInstallPromptEvent | null = null;
  let installed = false;
  const androidDialog = document.querySelector<HTMLDialogElement>('#androidInstallDialog');
  const androidButton = document.querySelector<HTMLButtonElement>('#androidInstallButton');

  window.addEventListener('beforeinstallprompt', (event) => {
    if (installed) return;
    event.preventDefault();
    deferredInstallPrompt = event;
    button.hidden = false;
    browserNote.hidden = true;
    if (androidButton) androidButton.textContent = 'Install My AGAPAY';
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredInstallPrompt = null;
    button.hidden = true;
    if (androidDialog?.open) androidDialog.close();
    status.textContent = 'My AGAPAY is installed. Open it from its app icon.';
  });

  const requestInstall = async () => {
    if (androidDialog?.open) androidDialog.close();
    const prompt = deferredInstallPrompt;
    if (!prompt) {
      instructions?.querySelector('summary')?.focus();
      return;
    }
    deferredInstallPrompt = null;
    button.disabled = true;
    status.textContent = '';

    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (!installed) {
        status.textContent =
          choice.outcome === 'accepted'
            ? 'Open My AGAPAY when its app icon appears.'
            : 'You can also install My AGAPAY from your browser menu using the steps below.';
      }
    } catch {
      if (!installed) status.textContent = 'Use the steps below to install My AGAPAY from your browser menu.';
    } finally {
      button.disabled = false;
      button.hidden = !deferredInstallPrompt;
    }
  };

  button.addEventListener('click', requestInstall);
  androidButton?.addEventListener('click', requestInstall);
  if (isAndroid && !isInAppBrowser && window.self === window.top) androidDialog?.showModal?.();
})();
