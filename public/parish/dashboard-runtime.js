// Generated from src/browser/parish/dashboard-runtime.ts by npm run build:browser. Do not edit.
'use strict';
function emptyBookstoreCatalog() {
  return { loaded: false, products: [], lowStockProducts: [], countSessions: [], starterCatalog: [] };
}
let bookstoreCatalogState = emptyBookstoreCatalog();
let bookstoreLowStockOnly = false;
function syncBookstoreLowStockNavigation() {
  const badge = document.getElementById('bookstoreLowStockNavBadge');
  if (!badge) return;
  const count = (bookstoreCatalogState.lowStockProducts || []).length;
  badge.hidden = count === 0;
  badge.textContent = count ? `${count} item${count === 1 ? '' : 's'} low on stock` : '';
}
async function loadBookstoreLowStockBadge() {
  const parish = currentParish;
  if (!parish || isStarterTier() || !moduleIncluded('bookstore')) return;
  try {
    const res = await fetch(
      '/api/parish/dashboard/' + encodeURIComponent(parish.parishId) + '/bookstore/products/low-stock',
      { headers: authHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to load low-stock items.');
    if (currentParish !== parish || bookstoreCatalogState.loaded) return;
    bookstoreCatalogState.lowStockProducts = data.products || [];
    syncBookstoreLowStockNavigation();
    window.ParishFeatureRegistry?.get('commerce')?.renderOverview();
  } catch (error) {
    console.warn('Unable to load bookstore low-stock badge.', error);
  }
}
function setDashboardBootMessage(title, message) {
  const titleEl = document.getElementById('dashboardBootTitle');
  const messageEl = document.getElementById('dashboardBootMessage');
  if (titleEl && title) titleEl.textContent = title;
  if (messageEl && message) messageEl.textContent = message;
}
function openParishSections() {
  const dialog = document.getElementById('parishSectionsDialog');
  if (!dialog || dialog.open) return;
  dialog.querySelectorAll('[data-nav-tab]').forEach((button) => {
    if (button.querySelector('svg')) return;
    const icon = document
      .getElementById('nav-' + button.dataset.navTab)
      ?.querySelector('svg')
      ?.cloneNode(true);
    if (icon instanceof SVGElement) {
      icon.setAttribute('aria-hidden', 'true');
      button.prepend(icon);
    }
  });
  dialog.showModal();
  dialog.querySelector('[aria-current="page"]:not([hidden])')?.focus();
}
function finishDashboardBoot() {
  document.body.classList.remove('dashboard-booting', 'dashboard-load-failed');
  document.body.classList.add('dashboard-ready');
  document.querySelector('.app')?.setAttribute('aria-busy', 'false');
  document.getElementById('dashboardBootRetry')?.setAttribute('hidden', '');
  document.getElementById('dashboardBootRecovery')?.setAttribute('hidden', '');
}
function failDashboardBoot(message) {
  setDashboardBootMessage('We could not open the dashboard', message || 'Please sign in again and retry.');
  document.body.classList.add('dashboard-load-failed');
  document.querySelector('.app')?.setAttribute('aria-busy', 'false');
  document.getElementById('dashboardBootRetry')?.removeAttribute('hidden');
  document.getElementById('dashboardBootRecovery')?.removeAttribute('hidden');
}
function setDashboardRefreshing(refreshing) {
  document.body.classList.toggle('dashboard-refreshing', refreshing);
  document.querySelector('.app')?.setAttribute('aria-busy', refreshing ? 'true' : 'false');
}
async function loadDashboard(btn) {
  if (dashboardLoadPromise) return dashboardLoadPromise;
  dashboardLoadPromise = loadDashboardInner(btn);
  try {
    return await dashboardLoadPromise;
  } finally {
    dashboardLoadPromise = null;
  }
}
async function loadDashboardInner(btn) {
  const parishId = document.getElementById('parishId').value.trim();
  const previousParish = currentParish;
  const initialLoad = !previousParish;
  if (!parishId || !document.getElementById('parishToken').value.trim()) {
    if (initialLoad) failDashboardBoot('Your parish session has expired. Please sign in again.');
    setStatus('Enter the parish ID and password.', 'error');
    return;
  }
  if (initialLoad) {
    setDashboardBootMessage('Preparing your parish workspace', 'Loading your parish, plan, and available tools.');
    document.querySelector('.app')?.setAttribute('aria-busy', 'true');
    document.body.classList.remove('dashboard-load-failed');
    document.getElementById('dashboardBootRecovery')?.setAttribute('hidden', '');
  } else {
    setDashboardRefreshing(true);
  }
  if (btn) {
    btn.classList.add('loading');
    btn.disabled = true;
  }
  const loadBtn = document.getElementById('loadBtn');
  if (loadBtn) {
    loadBtn.classList.add('loading');
    loadBtn.disabled = true;
  }
  try {
    const readDashboard = async () => {
      const headers = authHeaders();
      const early =
        initialLoad && !headers['X-AGAPAY-Accounting-Token']
          ? await window.takeParishDashboardResponse?.(parishId, headers.Authorization.slice('Bearer '.length))
          : void 0;
      const res =
        early && early.status !== 428
          ? early
          : await fetch('/api/parish/dashboard/' + encodeURIComponent(parishId), { headers });
      if (!res.ok) throw Object.assign(new Error('Dashboard request failed'), { status: res.status });
      const data2 = await res.json();
      if (!data2.parish || typeof data2.parish !== 'object' || Array.isArray(data2.parish) || !data2.parish.parishId) {
        throw new TypeError('Dashboard response is missing its parish');
      }
      return data2;
    };
    const returnUrl = new URL(window.location.href);
    const subscriptionReturn = initialLoad && returnUrl.searchParams.has('subscription_return');
    const stripeReturn = initialLoad && returnUrl.searchParams.has('stripe_return');
    let data = await readDashboard();
    currentParish = data.parish;
    if (subscriptionReturn) {
      const previousStatus = currentParish.subscriptionStatus;
      await refreshSubscriptionStatus({ quiet: true });
      if (currentParish.subscriptionStatus !== previousStatus) {
        data = await readDashboard();
        currentParish = data.parish;
      }
    }
    const deferStatus = initialLoad && !subscriptionReturn && !stripeReturn;
    if (!deferStatus) {
      await Promise.all([
        subscriptionReturn ? void 0 : refreshSubscriptionStatus({ quiet: true }),
        refreshStripeStatus({ quiet: true, force: stripeReturn }),
      ]);
    }
    bookstoreCatalogState = emptyBookstoreCatalog();
    bookstoreLowStockOnly = false;
    saveSession();
    renderDashboard();
    syncBookstoreLowStockNavigation();
    setTimeout(() => loadBookstoreLowStockBadge(), 150);
    const googleCalendarResult = new URLSearchParams(window.location.search).get('googleCalendar');
    if (googleCalendarResult) {
      await switchTab('sacraments');
      if (activeTab === 'sacraments') {
        setSacramentsDashboardTab('calendar');
        setStatus(
          googleCalendarResult === 'connected'
            ? 'Google Calendar connected. Scheduled requests for this priest will now sync automatically.'
            : returnUrl.searchParams.get('message') || 'Google Calendar could not be connected.',
          googleCalendarResult === 'connected' ? 'success' : 'error'
        );
        returnUrl.searchParams.delete('googleCalendar');
        returnUrl.searchParams.delete('message');
        returnUrl.searchParams.set('tab', 'sacraments');
        window.history.replaceState(null, '', returnUrl);
      }
    } else if (initialLoad) {
      if (subscriptionReturn || stripeReturn) {
        returnUrl.searchParams.delete('subscription_return');
        returnUrl.searchParams.delete('stripe_return');
        window.history.replaceState(null, '', returnUrl);
      }
      const tab = new URLSearchParams(window.location.search).get('tab');
      const nav = tab ? parishDashboardNavigationItem(tab) : null;
      if (tab && nav) await switchTab(tab, false);
    }
    parishFeatureRequests = data.featureRequests || [];
    showParishFeatureRequestPopup(data.featureRequests || []);
    updateStewardshipBadges(isParishPlusActive(), { renderPanel: false });
    window.ParishFeatureRegistry?.get('giving')?.refresh();
    window.ParishFeatureRegistry?.get('stewardship')?.invalidate();
    if (activeTab === 'stewardship') loadRegisteredParishFeature('stewardship', true);
    if (activeTab === 'accounting-reports' && !parishReportingAvailable())
      await switchTab(accountingReportsAvailable() ? 'accounting-reports' : 'giving');
    if (activeTab === 'communications') loadRegisteredParishFeature('koinonia');
    if (initialLoad) finishDashboardBoot();
    void refreshParishLibraryNavigationStatus();
    if (deferStatus) {
      const parish = currentParish;
      void Promise.all([refreshSubscriptionStatus({ quiet: true }), refreshStripeStatus({ quiet: true })])
        .then((updated) => {
          if (currentParish === parish && updated.some(Boolean)) renderDashboard();
        })
        .catch((error) => window.AgapayDiagnostics?.report(error, 'dashboard.status-refresh'));
    }
  } catch (err) {
    currentParish = previousParish;
    const message =
      window.AgapayDiagnostics?.report(err, 'dashboard.load') || 'Unable to load the dashboard. Please try again.';
    if (initialLoad) failDashboardBoot(message);
    setStatus(message, 'error');
  } finally {
    if (!initialLoad) setDashboardRefreshing(false);
    if (btn) {
      btn.classList.remove('loading');
      btn.disabled = false;
    }
    if (loadBtn) {
      loadBtn.classList.remove('loading');
      loadBtn.disabled = false;
    }
  }
}
document.getElementById('openParishSections')?.addEventListener('click', openParishSections);
function parishDashboardNavigationItem(tab) {
  return document.getElementById(
    'nav-' +
      (['accounting-reports-books', 'accounting-reports-council', 'accounting-reports-congregation'].includes(tab)
        ? 'accounting-reports'
        : tab)
  );
}
window.addEventListener('popstate', () => {
  if (!currentParish) return;
  const tab = new URLSearchParams(window.location.search).get('tab') || 'giving';
  const available = parishDashboardNavigationItem(tab);
  if (available && !available.hidden) switchTab(tab, false);
  else if (activeTab !== 'giving') switchTab('giving', false);
});
