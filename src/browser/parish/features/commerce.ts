'use strict';

// Parish dashboard commerce: commerce.
// Classic script; preserve global names used by the dashboard and inline actions.

let bookstoreCatalogState: ParishBookstoreCatalogState = {
  loaded: false,
  products: [],
  lowStockProducts: [],
  countSessions: [],
  starterCatalog: [],
};

let bookstoreLowStockOnly = false;

(function registerCommerceWorkspace() {
  let commerceProductState = 'overview';

  function switchCommerceProduct(product: string, focus: boolean = true) {
    const fullSuite = moduleIncluded('commerceSuite');
    const allowed = fullSuite ? new Set(['overview', 'bookstore', 'events', 'meals']) : new Set(['bookstore']);
    commerceProductState = allowed.has(product) ? product : fullSuite ? 'overview' : 'bookstore';
    document.querySelectorAll<HTMLElement>('.commerce-product-tab').forEach((tab) => {
      const fullSuiteOnly = tab.dataset.commerceProduct !== 'bookstore';
      tab.hidden = fullSuiteOnly && !fullSuite;
      const active = tab.dataset.commerceProduct === commerceProductState;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active && focus) tab.focus({ preventScroll: true });
    });
    document.querySelectorAll<HTMLElement>('.commerce-workspace-panel').forEach((panel) => {
      const active = panel.dataset.commercePanel === commerceProductState;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });
    if (commerceProductState === 'overview') renderCommerceOverview();
    if (commerceProductState === 'events') loadEventsOversightPanel('event');
    if (commerceProductState === 'meals') loadEventsOversightPanel('meal');
  }

  function setCommerceOverviewRange(range: string) {
    bookstoreSalesState.range = ['30d', '90d', 'ytd', 'all'].includes(range) ? range : '90d';
    document.querySelectorAll('[data-commerce-range], .bk-range-btn').forEach((button) => {
      const active =
        button.getAttribute('data-commerce-range') === bookstoreSalesState.range ||
        button.getAttribute('data-range') === bookstoreSalesState.range;
      button.classList.toggle('is-active', active);
    });
    loadBookstoreSalesPanel(true);
  }

  function renderCommerceOverview() {
    const body = document.getElementById('commerceOverviewBody');
    if (!body) return;
    if (!moduleIncluded('commerceSuite')) {
      body.replaceChildren();
      return;
    }
    const sales = bookstoreSalesState.data;
    const catalogReady = bookstoreCatalogState.loaded;
    if (!sales || !catalogReady) {
      body.innerHTML = '<p class="sw-tool-loading">Loading Commerce activity…</p>';
      return;
    }

    const kpis = sales.kpis || {};
    const products = bookstoreCatalogState.products || [];
    const activeProducts = products.filter((product) => String(product.status || 'active').toLowerCase() === 'active');
    const lowStockCount = (bookstoreCatalogState.lowStockProducts || []).length;
    const orders = bookstoreSalesState.orders || [];
    const hasActivity = Number(kpis.orderCount || 0) > 0;
    const bookstoreState = currentParish?.bookstoreEnabled ? 'Live in My AGAPAY' : 'Hidden from My AGAPAY';

    body.innerHTML = `
      <section class="commerce-overview-kpis" aria-label="Commerce metrics">
        <article class="commerce-overview-kpi commerce-overview-kpi--primary">
          <span>Net revenue</span>
          <strong>${money(kpis.netCents || 0)}</strong>
          <small>After payment fees${kpis.taxCents ? ` · ${money(kpis.taxCents)} tax collected` : ''}</small>
        </article>
        <article class="commerce-overview-kpi">
          <span>Gross sales</span>
          <strong>${money(kpis.grossCents || 0)}</strong>
          <small>${Number(kpis.orderCount || 0)} order${Number(kpis.orderCount || 0) === 1 ? '' : 's'} across Commerce</small>
        </article>
        <article class="commerce-overview-kpi">
          <span>Customers</span>
          <strong>${Number(kpis.uniqueCustomers || 0)}</strong>
          <small>${Number(kpis.repeatCustomers || 0)} returning customer${Number(kpis.repeatCustomers || 0) === 1 ? '' : 's'}</small>
        </article>
        <article class="commerce-overview-kpi">
          <span>Active offerings</span>
          <strong>${activeProducts.length}</strong>
          <small>${Number(kpis.unitsSold || 0)} item${Number(kpis.unitsSold || 0) === 1 ? '' : 's'} sold this period</small>
        </article>
      </section>

      <div class="commerce-overview-grid">
        <section class="commerce-overview-card commerce-product-summary">
          <header>
            <div><h2>Needs attention</h2></div>

          </header>
          <button class="commerce-product-summary-row" type="button" data-commerce-select="bookstore" data-commerce-stock="${lowStockCount > 0}">
            <span class="commerce-product-summary-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
            </span>
            <span class="commerce-product-summary-copy"><strong>${lowStockCount ? `${lowStockCount} low-stock ${lowStockCount === 1 ? 'item' : 'items'}` : 'Review bookstore inventory'}</strong><small>${escapeHtml(bookstoreState)} · ${activeProducts.length} active offering${activeProducts.length === 1 ? '' : 's'}${lowStockCount ? ` · ${lowStockCount} item${lowStockCount === 1 ? '' : 's'} low on stock` : ''}</small></span>
            <span class="commerce-product-summary-metrics">Review inventory</span>
            <span class="commerce-product-summary-arrow" aria-hidden="true">→</span>
          </button>
          <div class="commerce-quick-actions"><button class="btn btn-ghost" type="button" data-commerce-select="events">View events</button><button class="btn btn-ghost" type="button" data-commerce-select="meals">View meals</button></div>
        </section>

        <section class="commerce-overview-card commerce-recent-activity">
          <header>
            <div><span class="commerce-card-eyebrow">Latest</span><h2>Recent activity</h2></div>
            ${hasActivity ? `<button type="button" data-commerce-select="bookstore">View Bookstore</button>` : ''}
          </header>
          ${
            orders.length
              ? `<div class="commerce-activity-list">${orders
                  .slice(0, 5)
                  .map(
                    (order) => `
            <article>
              <span class="commerce-activity-avatar">${escapeHtml(bkInitials(order.donorName))}</span>
              <span class="commerce-activity-copy"><strong>${escapeHtml(order.donorName || 'Parishioner')}</strong><small>${escapeHtml(order.summary || 'Bookstore purchase')} · ${bkAgo(order.createdAt)}</small></span>
              <span class="commerce-activity-amount"><strong>${moneyFull(order.grossCents || 0)}</strong><small>Bookstore</small></span>
            </article>`
                  )
                  .join('')}</div>`
              : `<div class="commerce-overview-empty"><strong>No Commerce sales yet</strong><p>Orders from every active Commerce product will appear here as parishioners make purchases.</p><button type="button" data-commerce-select="bookstore">Set up Bookstore</button></div>`
          }
        </section>
      </div>`;
  }

  // Commerce owns every product: Bookstore, Events, Meals, and future offerings.
  // Retreats, Camp, and Tuition remain disabled until their implementations ship.
  function loadCommerceTab(force = false) {
    switchCommerceProduct(moduleIncluded('commerceSuite') ? 'overview' : 'bookstore', false);
    return loadBookstoreCatalogTab(force);
  }
  const panel = document.getElementById('tab-bookstore');
  panel?.addEventListener('click', (event) => {
    const control =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(
            'button[data-commerce-product], button[data-commerce-select], button[data-commerce-range], button[data-commerce-refresh]'
          )
        : null;
    if (!control || control.disabled) return;
    if (control.hasAttribute('data-commerce-refresh')) {
      loadBookstoreCatalogTab(true);
    } else if (control.dataset.commerceRange) {
      setCommerceOverviewRange(control.dataset.commerceRange);
    } else {
      const product = control.dataset.commerceSelect || control.dataset.commerceProduct;
      if (!product) return;
      switchCommerceProduct(product);
      if (control.dataset.commerceStock !== undefined) {
        setBookstoreLowStockFilter(control.dataset.commerceStock === 'true');
        document.getElementById('commerceInventory')?.scrollIntoView();
      }
    }
  });

  window.ParishFeatureRegistry.register('commerce', {
    selectProduct: switchCommerceProduct,
    syncProductAccess: () => switchCommerceProduct(commerceProductState, false),
    renderOverview: renderCommerceOverview,
    load: loadCommerceTab,
    refresh: () => loadBookstoreCatalogTab(true),
  });
})();
