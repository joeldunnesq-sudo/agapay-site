'use strict';

/* global currentParish, moduleIncluded, authHeaders, isOverdue, escapeAttr, escapeHtml, setSacramentsDashboardTab, switchTab, activeTab, setParishPrayerFilter, setKoinoniaStudioView, setBookstoreOrderAttention, accountingReconciliationView:writable, openAccountingHomeTask, accountingOverviewBillFilter:writable, accountingPayablesView:writable, isStarterTier */
/* exported directoryAdminApi */

function directoryAdminApi(path = '') {
  if (!currentParish?.parishId) return '';
  return '/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId) + '/directory/admin' + path;
}

// Each summary uses the destination feature's existing access checks.
let parishOverviewTasksRequest = 0;
const parishTaskSnapshots = new Map();
let parishAttentionLoaded = false;

function syncParishStaffHome() {
  const parish = currentParish;
  const onboarding = parish?.onboarding;
  const available = Boolean(
    parish &&
      !isStarterTier() &&
      (onboarding?.state === 'LIVE' || (!onboarding?.enabled && parish.givingStatus === 'active')) &&
      ['directory', 'sacraments', 'communications', 'accounting'].some((module) => moduleIncluded(module))
  );
  if (available && !document.getElementById('nav-home')) {
    const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/></svg>';
    document.querySelector('.detail-wrap')?.insertAdjacentHTML('afterbegin', '<div class="tab-panel" id="tab-home"></div>');
    document.querySelector('.sidebar-nav')?.insertAdjacentHTML(
      'afterbegin',
      `<button type="button" class="sidebar-nav-item" id="nav-home" onclick="switchTab('home')">${icon}Parish Home</button>`
    );
    document.querySelector('.parish-mobile-bar')?.insertAdjacentHTML(
      'afterbegin',
      `<button type="button" data-section-shortcut="home" onclick="switchTab('home')">${icon}Home</button>`
    );
    document.querySelector('#parishSectionsDialog .parish-section-list')?.insertAdjacentHTML(
      'afterbegin',
      '<button class="mobile-tab-link" type="button" data-nav-tab="home" onclick="switchTab(\'home\')"><span>Parish Home</span></button>'
    );
  }
  const nav = document.getElementById('nav-home');
  if (nav) nav.hidden = !available;
  document.querySelectorAll('[data-section-shortcut="home"], [data-nav-tab="home"]').forEach((item) => {
    item.hidden = !available;
  });
  document.querySelector('.parish-mobile-bar')?.classList.toggle('has-staff-home', available);
  return available;
}

function openParishMinistriesWeek() {
  if (!currentParish?.parishLifeAvailable || !moduleIncluded('communications')) return;
  const url = new URL(window.location.href);
  url.searchParams.set('tab', 'communications');
  url.searchParams.set('view', 'ministries');
  url.searchParams.set('ministry', 'this-week');
  url.searchParams.delete('week');
  url.searchParams.delete('day');
  window.history.pushState(null, '', url);
  return switchTab('communications');
}

function refreshParishStaffHome() {
  if (!syncParishStaffHome()) return;
  const panel = document.getElementById('tab-home');
  if (!panel) return;
  if (!panel.firstElementChild) {
    panel.innerHTML = `
      <div class="parish-staff-home">
        <header class="parish-staff-home-header"><h1>Parish Home</h1><p id="parishHomeName"></p></header>
        <div class="parish-staff-home-grid">
          <section class="parish-staff-card" aria-label="Parish tasks">
            <div id="parishHomeTasks"></div>
            <p id="parishHomeTaskStatus" role="status">Checking for tasks…</p>
          </section>
          <section class="parish-staff-card" id="parishHomeWeek" aria-labelledby="parishHomeWeekTitle" hidden>
            <header>
              <h2 id="parishHomeWeekTitle">Coming up this week</h2>
              <button class="pdx-link-btn" type="button" onclick="openParishMinistriesWeek()">Open This Week</button>
            </header>
            <div id="parishHomeWeekPreview"></div>
          </section>
        </div>
      </div>`;
  }
  const name = document.getElementById('parishHomeName');
  if (name) name.textContent = currentParish.parishName || '';
  refreshParishAttention();
  const week = document.getElementById('parishHomeWeek');
  if (!week) return;
  week.hidden = !currentParish.parishLifeAvailable || !moduleIncluded('communications');
  if (!week.hidden) {
    const registry = window.ParishFeatureRegistry;
    const parishId = currentParish.parishId;
    registry
      ?.loadAssets('parish-week-assets')
      .then(() => {
        if (currentParish?.parishId === parishId && activeTab === 'home') return registry.get('this-week')?.preview();
      })
      .catch(() => {
        if (currentParish?.parishId !== parishId || activeTab !== 'home') return;
        document.getElementById('parishHomeWeekPreview').textContent = 'The parish week is unavailable. Try again in This Week.';
      });
  }
}

function syncParishAttentionBanner() {
  const banner = document.getElementById('parishAttentionBanner');
  const directory = document.getElementById('directoryReviewReminder');
  const tasks = document.getElementById('parishOverviewTasks');
  if (!banner) return;
  const directoryCount = directory?.hidden ? 0 : Number(directory?.dataset.pendingCount || 0);
  const total = directoryCount + Number(tasks?.dataset.pendingCount || 0);
  const stale = directory?.dataset.unavailable === 'true' || tasks?.dataset.unavailable === 'true';
  const badge = document.getElementById('parishAttentionCount');
  const status = document.getElementById('parishAttentionStatus');
  badge.textContent = String(total);
  badge.hidden = total === 0;
  badge.setAttribute(
    'aria-label',
    stale ? `${total} last reported` : total === 1 ? '1 task needs attention' : `${total} tasks need attention`
  );
  document.getElementById('parishAttentionTitle').textContent = total ? 'Needs attention' : 'Parish tasks';
  if (status) {
    status.hidden = !stale;
    status.textContent = stale ? 'Update unavailable' : '';
  }
  const recovery = document.getElementById('parishAttentionRecovery');
  if (recovery) recovery.hidden = !stale;
  banner.hidden = !total && !stale;
  const homeStatus = document.getElementById('parishHomeTaskStatus');
  if (homeStatus) {
    homeStatus.hidden = !banner.hidden;
    homeStatus.textContent = parishAttentionLoaded ? 'No tasks need attention right now.' : 'Checking for tasks…';
  }
}

async function refreshParishOverviewTasks() {
  const parishId = currentParish?.parishId;
  const request = ++parishOverviewTasksRequest;
  const cards = document.getElementById('parishOverviewTasks');
  if (!cards) return;
  if (cards.dataset.parishId !== parishId) {
    parishTaskSnapshots.clear();
    cards.replaceChildren();
    cards.dataset.pendingCount = '0';
    cards.dataset.unavailable = 'false';
    cards.dataset.parishId = parishId || '';
    syncParishAttentionBanner();
  }
  if (!parishId) return;
  const sources = [
    [
      'sacraments',
      '/sacraments',
      'sacraments',
      ({ awaitingReview, oldestAt }) => [
        [
          'sacraments',
          'Unacknowledged requests',
          awaitingReview,
          isOverdue({ status: 'requested', createdAt: oldestAt }) ? 'Oldest request has waited more than 48 hours' : '',
        ],
      ],
    ],
    [
      'accounting',
      '/accounting/payables/bills',
      'accounting',
      ({ approvals, overdue }) => [
        ['approvals', 'Bills awaiting approval', approvals],
        ['overdue', 'Overdue bills', overdue],
      ],
    ],
    [
      'accounting',
      '/accounting/bank/reconciliations',
      'accounting',
      ({ exceptions }) => [['banking', 'Reconciliation exceptions', exceptions]],
    ],
    [
      'communications',
      '/prayer-requests',
      'prayers',
      ({ awaitingReview }) => [['prayers', 'Prayer requests to review', awaitingReview]],
    ],
    [
      'bookstore',
      '/bookstore/sales',
      'bookstore',
      ({ inventory }) => [['inventory', 'Inventory exceptions', inventory]],
    ],
  ];
  const groups = {
    sacraments: ['Sacraments & Services', []],
    accounting: ['Accounting', []],
    prayers: ['Parish Life', []],
    bookstore: ['Bookstore', []],
  };
  const results = await Promise.allSettled(
    sources.map(async ([module, path, , read]) => {
      if (!moduleIncluded(module)) return null;
      const response = await fetch('/api/parish/dashboard/' + encodeURIComponent(parishId) + path + '?summary=1', {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if ([401, 403, 404].includes(response.status)) return null;
      if (!response.ok) throw new Error('Task count unavailable');
      const tasks = read(await response.json());
      if (!tasks.every(([, , count]) => Number.isSafeInteger(count) && count >= 0))
        throw new Error('Invalid task count');
      return tasks;
    })
  );
  if (request !== parishOverviewTasksRequest || currentParish?.parishId !== parishId) return;
  results.forEach((result, index) => {
    const [, path, group] = sources[index];
    if (result.status === 'fulfilled') {
      if (result.value) parishTaskSnapshots.set(path, result.value);
      else parishTaskSnapshots.delete(path);
    }
    groups[group][1].push(...(parishTaskSnapshots.get(path) || []).filter(([, , count]) => count > 0));
  });
  cards.dataset.unavailable = String(results.some((result) => result.status === 'rejected'));
  cards.dataset.pendingCount = String(
    Object.values(groups).reduce((total, [, tasks]) => total + tasks.reduce((sum, [, , count]) => sum + count, 0), 0)
  );
  cards.innerHTML = Object.values(groups)
    .map(([title, tasks]) =>
      tasks.length
        ? `<section class="pdx-attention-row pdx-overview-task-card" aria-label="${escapeAttr(title)}">
          <h3>${escapeHtml(title)}</h3>
          <ul>${tasks.map(([action, label, count, detail]) => `<li><button type="button" data-overview-task="${action}" onclick="openParishOverviewTask(this.dataset.overviewTask)"><span class="pdx-directory-reminder-badge">${count}</span><span>${escapeHtml(label)}</span><span aria-hidden="true">→</span></button>${detail ? `<p>${escapeHtml(detail)}</p>` : ''}</li>`).join('')}</ul>
      </section>`
        : ''
    )
    .join('');
  syncParishAttentionBanner();
}

async function openParishOverviewTask(action) {
  if (action === 'sacraments') {
    await switchTab('sacraments');
    if (activeTab !== 'sacraments') return;
    setSacramentsDashboardTab('requests');
    document.querySelector('[data-sac-tab="requests"]')?.focus();
  } else if (action === 'prayers') {
    await switchTab('communications');
    if (activeTab !== 'communications') return;
    setParishPrayerFilter('review', document.querySelector('[data-prayer-admin-filter="review"]'));
    setKoinoniaStudioView('prayers');
    document.querySelector('[data-prayer-admin-filter="review"]')?.focus();
  } else if (action === 'inventory') {
    await switchTab('bookstore');
    if (activeTab !== 'bookstore') return;
    window.ParishFeatureRegistry?.get('commerce')?.selectProduct('bookstore', false);
    await setBookstoreOrderAttention(action);
    if (activeTab === 'bookstore') document.getElementById('bookstoreSalesPanel')?.focus();
  } else if (['approvals', 'overdue', 'banking'].includes(action)) {
    await switchTab('accounting');
    if (activeTab !== 'accounting') return;
    if (action === 'banking') {
      accountingReconciliationView = 'bank';
      await openAccountingHomeTask('banking');
    } else {
      accountingOverviewBillFilter = action;
      accountingPayablesView = 'bills';
      await openAccountingHomeTask('payables');
    }
  }
}

function refreshParishAttention() {
  if (!document.getElementById('parishAttentionBanner')) {
    document.getElementById('pdxHero')?.insertAdjacentHTML(
      'beforebegin',
      `<details class="pdx-directory-reminder pdx-attention-banner" id="parishAttentionBanner" aria-labelledby="parishAttentionTitle" hidden>
          <summary class="pdx-attention-heading">
            <div class="pdx-directory-reminder-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></div>
            <span id="parishAttentionTitle">Needs attention</span>
            <span id="parishAttentionStatus" class="pdx-attention-status" role="status" hidden></span>
            <span class="pdx-directory-reminder-badge" id="parishAttentionCount" hidden></span>
            <svg class="pdx-attention-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>
          </summary>
          <div class="pdx-attention-list">
            <section class="pdx-attention-row" id="directoryReviewReminder" aria-labelledby="directoryReviewReminderTitle" hidden>
              <h3 id="directoryReviewReminderTitle">Directory</h3>
              <ul><li><button type="button" onclick="openDirectoryReviewQueue()">
                <span class="pdx-directory-reminder-badge" id="directoryReviewReminderBadge" aria-hidden="true" hidden></span>
                <span id="directoryReviewReminderCount" aria-live="polite"></span><span aria-hidden="true">→</span>
              </button></li></ul>
            </section>
            <div id="parishOverviewTasks" aria-live="polite"></div>
            <div class="pdx-attention-recovery" id="parishAttentionRecovery" hidden>
              <p>Some task counts are temporarily unavailable. Previously loaded counts may be out of date.</p>
              <button type="button" class="pdx-link-btn" onclick="refreshParishAttention()">Retry tasks</button>
            </div>
          </div>
        </details>`
    );
  }
  const banner = document.getElementById('parishAttentionBanner');
  const mount = document.getElementById('parishHomeTasks');
  const giving = document.getElementById('pdxHero');
  if (banner && activeTab === 'home' && mount && banner.parentElement !== mount) {
    mount.append(banner);
    banner.open = true;
  } else if (banner && activeTab === 'giving' && giving && banner.parentElement === mount) {
    giving.before(banner);
    banner.open = false;
  }
  const parishId = currentParish?.parishId;
  void Promise.all([refreshDirectoryReviewReminder(), refreshParishOverviewTasks()]).then(() => {
    if (currentParish?.parishId !== parishId) return;
    parishAttentionLoaded = true;
    syncParishAttentionBanner();
  });
}

let directoryReminderRequest = 0;

async function refreshDirectoryReviewReminder() {
  const reminder = document.getElementById('directoryReviewReminder');
  const parishId = currentParish?.parishId;
  const request = ++directoryReminderRequest;
  if (!reminder) return;
  if (reminder.dataset.parishId !== parishId) {
    reminder.hidden = true;
    reminder.dataset.parishId = parishId || '';
    reminder.dataset.pendingCount = '0';
    reminder.dataset.unavailable = 'false';
    syncParishAttentionBanner();
  }
  if (!parishId || !moduleIncluded('directory')) {
    reminder.hidden = true;
    reminder.dataset.unavailable = 'false';
    syncParishAttentionBanner();
    return;
  }
  try {
    const response = await fetch(directoryAdminApi('/queue?summary=1'), { headers: authHeaders() });
    if (![401, 403, 404].includes(response.status) && !response.ok) throw new Error('Directory queue unavailable');
    const summary = response.ok ? await response.json() : null;
    if (request !== directoryReminderRequest || currentParish?.parishId !== parishId) return;
    const count = summary?.awaitingReview;
    if (summary && (!Number.isSafeInteger(count) || count < 0)) throw new Error('Invalid directory count');
    reminder.dataset.unavailable = 'false';
    reminder.hidden = !Number.isSafeInteger(count) || count < 0;
    if (!reminder.hidden) {
      reminder.dataset.pendingCount = String(count);
      const badge = document.getElementById('directoryReviewReminderBadge');
      badge.textContent = String(count);
      badge.hidden = count === 0;
      document.getElementById('directoryReviewReminderCount').textContent =
        count === 0
          ? 'No directory submissions awaiting review'
          : count === 1
            ? '1 directory submission needs review'
            : `${count} directory submissions need review`;
    }
  } catch {
    if (request === directoryReminderRequest) reminder.dataset.unavailable = 'true';
  } finally {
    if (request === directoryReminderRequest) syncParishAttentionBanner();
  }
}

function openDirectoryReviewQueue() {
  const pane = document.getElementById('directoryAdminPane');
  if (pane) {
    delete pane.dataset.loaded;
    pane.dataset.focusQueue = 'true';
  }
  switchTab('directory');
}
