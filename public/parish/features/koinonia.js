// Generated from src/browser/parish/features/koinonia.ts by npm run build:browser. Do not edit.
'use strict';
const KOINONIA_NATIVE_VIDEO_UPLOADS_VISIBLE = false;
let communicationsState = {
  loaded: false,
  announcements: [],
  teaching: [],
  videos: [],
  youtube: [],
  youtubeChannel: null,
  blog: null,
  readers: {},
};
const parishLifeSources = {
  announcements: { path: '', label: 'Announcements' },
  teaching: { path: '/teaching', label: 'Audio and teaching' },
  video: { path: '/video', label: 'Video' },
  blog: { path: '/blog', label: 'Parish blog settings' },
};
const parishLifeUnavailable = /* @__PURE__ */ new Set();
let parishLifeLoading = null;
function syncKoinoniaVideoAdminAvailability() {
  document.querySelectorAll('[data-native-video-upload]').forEach((element) => {
    element.hidden = !KOINONIA_NATIVE_VIDEO_UPLOADS_VISIBLE;
  });
  const management = document.querySelector('[data-native-video-management]');
  if (management) {
    management.hidden = !KOINONIA_NATIVE_VIDEO_UPLOADS_VISIBLE && !(communicationsState.videos || []).length;
    management.classList.toggle('is-list-only', !KOINONIA_NATIVE_VIDEO_UPLOADS_VISIBLE);
  }
}
let koinoniaMinistriesState = {
  loaded: false,
  ministries: [],
  selectedId: '',
  editingId: '',
  people: [],
};
let prayerAdminState = {
  loaded: false,
  requests: [],
  settings: null,
  metrics: {},
  filter: 'review',
  selectedId: '',
};
const koinoniaMinistryImageUrls = /* @__PURE__ */ new Map();
let koinoniaStudioView = 'overview';
let koinoniaMinistriesView = 'this-week';
function rememberParishLifeView() {
  const url = new URL(window.location.href);
  if (url.searchParams.get('tab') !== 'communications') return;
  url.searchParams.set('view', koinoniaStudioView);
  if (koinoniaStudioView === 'ministries') url.searchParams.set('ministry', koinoniaMinistriesView);
  else url.searchParams.delete('ministry');
  if (koinoniaStudioView !== 'ministries' || koinoniaMinistriesView !== 'this-week') {
    url.searchParams.delete('week');
    url.searchParams.delete('day');
  }
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
}
function setKoinoniaMinistriesView(view = koinoniaMinistriesView, recordHistory = true) {
  if (!currentParish?.parishLifeAvailable || !moduleIncluded('communications')) return;
  koinoniaMinistriesView = view;
  if (recordHistory) rememberParishLifeView();
  document.querySelectorAll('[data-ministries-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.ministriesPanel !== view;
  });
  document.querySelectorAll('[data-ministries-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.ministriesView === view));
  });
  return view === 'teams' ? loadKoinoniaMinistries() : window.ParishFeatureRegistry?.get('this-week')?.load();
}
function communicationsApi(path = '') {
  return '/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId) + '/communications' + path;
}
function prayerAdminApi(path = '') {
  return '/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId) + '/prayer-requests' + path;
}
function announcementStatusLabel(status) {
  return status === 'published' ? 'Published' : status === 'archived' ? 'Archived' : 'Draft';
}
function contentCategoryLabel(category) {
  return String(category || '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
function setKoinoniaStudioView(view = 'overview', recordHistory = true) {
  const allowed = /* @__PURE__ */ new Set([
    'overview',
    'content',
    'connections',
    'bulletins',
    'announcements',
    'audio',
    'video',
    'ministries',
    'prayers',
    'news',
  ]);
  koinoniaStudioView = allowed.has(view) ? view : 'overview';
  if (recordHistory) rememberParishLifeView();
  showKoinoniaStudioView();
  if (koinoniaStudioView === 'ministries') return setKoinoniaMinistriesView(koinoniaMinistriesView, false);
  if (koinoniaStudioView === 'prayers') return loadParishPrayerRequests();
}
function showKoinoniaStudioView() {
  document.querySelectorAll('[data-koinonia-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.koinoniaPanel !== koinoniaStudioView;
  });
  document.querySelectorAll('[data-koinonia-view]').forEach((button) => {
    const active =
      button.dataset.koinoniaView === koinoniaStudioView ||
      (button.dataset.koinoniaView === 'content' &&
        ['announcements', 'audio', 'video', 'news'].includes(koinoniaStudioView));
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  });
  if (koinoniaStudioView === 'overview') renderKoinoniaOverview();
  if (koinoniaStudioView === 'content') renderKoinoniaContentLibrary();
  if (koinoniaStudioView === 'bulletins') void loadBulletins();
}
async function loadCommunicationsTab(force = false) {
  syncKoinoniaVideoAdminAvailability();
  if (!currentParish) return;
  if (!currentParish.parishLifeAvailable) return;
  const included = moduleIncluded('communications');
  const workspace = document.getElementById('communicationsWorkspace');
  const paywall = document.getElementById('communicationsPaywall');
  const disabledNotice = document.getElementById('communicationsDisabledNotice');
  const badge = document.getElementById('communicationsNavBadge');
  const toggle = document.getElementById('communicationsEnabledSwitch');
  if (included && !document.getElementById('parishLifeSourceIssues')) {
    workspace?.insertAdjacentHTML(
      'beforebegin',
      '<div id="parishLifeSourceIssues" class="communications-paywall koinonia-studio-notice" aria-live="polite" hidden></div>'
    );
  }
  const issues = document.getElementById('parishLifeSourceIssues');
  const enabled = Boolean(currentParish.communicationsEnabled);
  if (workspace) workspace.hidden = !included;
  if (paywall) paywall.hidden = included;
  if (disabledNotice) disabledNotice.hidden = !included || enabled;
  if (badge) badge.hidden = included;
  if (issues) issues.hidden = !included || !parishLifeUnavailable.size;
  if (toggle) {
    toggle.checked = enabled;
    toggle.disabled = !included;
    const label = toggle.closest('label')?.querySelector('em');
    if (label) label.textContent = enabled ? 'On' : 'Off';
  }
  [
    ['signupsEnabledSwitch', 'signupsEnabled'],
    ['exchangeEnabledSwitch', 'exchangeEnabled'],
    ['prayerRequestsEnabledSwitch', 'prayerRequestsEnabled'],
  ].forEach(([id, field]) => {
    const input = document.getElementById(id);
    if (!input) return;
    const subfeatureEnabled = Boolean(currentParish[field]);
    input.checked = subfeatureEnabled;
    input.disabled = !included || !enabled;
    const label = input.closest('label')?.querySelector('em');
    if (label) label.textContent = subfeatureEnabled ? 'On' : 'Off';
  });
  syncModuleStatusNavigation('communications', included, enabled);
  if (included && !force) {
    const location = new URLSearchParams(window.location.search);
    koinoniaMinistriesView = location.get('ministry') === 'teams' ? 'teams' : 'this-week';
    const view = location.get('view') || 'overview';
    if (view !== 'overview' || communicationsState.loaded) void setKoinoniaStudioView(view, false);
  }
  if (!included || (communicationsState.loaded && !force)) return;
  if (force && parishLifeLoading) await parishLifeLoading;
  return loadParishLifeSources(Object.keys(parishLifeSources));
}
function loadParishLifeSources(sources) {
  if (parishLifeLoading) return parishLifeLoading;
  if (!currentParish?.parishLifeAvailable || !moduleIncluded('communications')) return;
  parishLifeLoading = refreshParishLifeSources(sources).finally(() => {
    parishLifeLoading = null;
  });
  return parishLifeLoading;
}
async function refreshParishLifeSources(sources) {
  const parishId = currentParish?.parishId;
  const results = await Promise.allSettled(
    sources.map(async (source) => {
      const response = await fetch(communicationsApi(parishLifeSources[source].path), {
        headers: authHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(1e4),
      });
      if (!response.ok) throw new Error('Parish Life source unavailable');
      return await response.json();
    })
  );
  if (currentParish?.parishId !== parishId || !moduleIncluded('communications')) return;
  results.forEach((result, index) => {
    const source = sources[index];
    if (result.status === 'rejected' || !result.value || typeof result.value !== 'object') {
      parishLifeUnavailable.add(source);
      return;
    }
    parishLifeUnavailable.delete(source);
    const data = result.value;
    if (source === 'announcements') communicationsState.announcements = data.announcements || [];
    if (source === 'teaching') communicationsState.teaching = data.posts || [];
    if (source === 'video') {
      communicationsState.videos = data.videos || [];
      communicationsState.youtube = data.youtube || [];
      communicationsState.youtubeChannel = data.youtubeChannel || null;
    }
    if (source === 'blog') communicationsState.blog = data.blog || null;
  });
  communicationsState.loaded = true;
  const issues = document.getElementById('parishLifeSourceIssues');
  if (issues) {
    issues.hidden = !parishLifeUnavailable.size;
    issues.innerHTML = [...parishLifeUnavailable]
      .map(
        (source) =>
          `<p>${parishLifeSources[source].label} could not refresh. <button type="button" class="btn btn-ghost btn-sm" data-source-retry="${source}">Retry ${parishLifeSources[source].label.toLowerCase()}</button></p>`
      )
      .join('');
    issues.querySelectorAll('[data-source-retry]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await loadParishLifeSources([button.dataset.sourceRetry]);
        } finally {
          button.disabled = false;
        }
      });
    });
  }
  syncKoinoniaVideoAdminAvailability();
  const youtubeChannelUrl = document.getElementById('youtubeChannelUrl');
  if (youtubeChannelUrl && sources.includes('video') && !parishLifeUnavailable.has('video'))
    youtubeChannelUrl.value = communicationsState.youtubeChannel?.channelUrl || '';
  const blogEnabled = document.getElementById('parishBlogEnabled');
  const blogSourceUrl = document.getElementById('parishBlogSourceUrl');
  const blogFeedStatus = document.getElementById('parishBlogFeedStatus');
  if (sources.includes('blog') && !parishLifeUnavailable.has('blog')) {
    if (blogEnabled) blogEnabled.checked = Boolean(communicationsState.blog?.enabled);
    if (blogSourceUrl) blogSourceUrl.value = communicationsState.blog?.sourceUrl || '';
  }
  if (blogFeedStatus)
    blogFeedStatus.textContent = parishLifeUnavailable.has('blog')
      ? 'Blog settings unavailable.'
      : communicationsState.blog?.feedUrl
        ? `Validated feed: ${communicationsState.blog.feedUrl}`
        : 'No blog feed configured.';
  renderCommunicationsList();
  renderTeachingAdminList();
  renderVideoAdminList();
  renderYouTubeAdminList();
  renderKoinoniaOverview();
  if (koinoniaStudioView === 'ministries' && koinoniaMinistriesView === 'teams') loadKoinoniaMinistries(true);
  if (koinoniaStudioView === 'prayers') loadParishPrayerRequests(true);
}
async function saveParishBlogSettings(event) {
  event.preventDefault();
  if (!currentParish || !moduleIncluded('communications')) return;
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  if (button) {
    button.disabled = true;
    button.classList.add('loading');
  }
  try {
    const response = await fetch(communicationsApi('/blog'), {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: Boolean(document.getElementById('parishBlogEnabled')?.checked),
        sourceUrl: document.getElementById('parishBlogSourceUrl')?.value.trim() || '',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to save the priest’s blog.');
    communicationsState.loaded = false;
    await loadCommunicationsTab(true);
    setStatus(
      data.blog?.enabled
        ? 'The priest’s newest blog posts will appear in Parish Life.'
        : 'The priest’s blog is hidden from Parish Life.',
      'success'
    );
  } catch (error) {
    setStatus(error.message || 'Unable to save the priest’s blog.', 'error');
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove('loading');
    }
  }
}
async function toggleCommunicationsFeature(input) {
  if (!currentParish || !moduleIncluded('communications')) return;
  const enabled = Boolean(input?.checked);
  const previous = Boolean(currentParish.communicationsEnabled);
  if (input) input.disabled = true;
  try {
    const response = await fetch('/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId), {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ communicationsEnabled: enabled }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || payload.detail || 'Unable to update Parish Life.');
    currentParish = { ...currentParish, ...(payload.parish || {}) };
    currentParish.communicationsEnabled = Boolean(payload.parish?.communicationsEnabled ?? enabled);
    communicationsState.loaded = false;
    setStatus(
      currentParish.communicationsEnabled
        ? 'Parish publishing is live in Parish Life.'
        : 'Parish publishing is hidden; the Parish Life calendar remains available.',
      'success'
    );
    await loadCommunicationsTab(true);
  } catch (error) {
    currentParish.communicationsEnabled = previous;
    if (input) input.checked = previous;
    setStatus(error.message, 'error');
    await loadCommunicationsTab();
  } finally {
    if (input) input.disabled = false;
  }
}
async function toggleKoinoniaSubfeature(feature, input) {
  const fields = {
    signups: 'signupsEnabled',
    exchange: 'exchangeEnabled',
    prayers: 'prayerRequestsEnabled',
  };
  const labels = { signups: 'Parish Signups', exchange: 'Parish Exchange', prayers: 'Prayer Requests' };
  const field = fields[feature];
  if (!field || !currentParish || !moduleIncluded('communications')) return;
  const previous = Boolean(currentParish[field]);
  if (!currentParish.communicationsEnabled) {
    if (input) input.checked = previous;
    setStatus(`Turn on Parish Life before enabling ${labels[feature]}.`, 'error');
    return;
  }
  const enabled = Boolean(input?.checked);
  if (input) input.disabled = true;
  try {
    const response = await fetch('/api/parish/dashboard/' + encodeURIComponent(currentParish.parishId), {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: enabled }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || payload.detail || `Unable to update ${labels[feature]}.`);
    currentParish = {
      ...currentParish,
      ...(payload.parish || {}),
      [field]: Boolean(payload.parish?.[field] ?? enabled),
    };
    setStatus(`${labels[feature]} ${currentParish[field] ? 'is available' : 'is hidden'} in Parish Life.`, 'success');
    await loadCommunicationsTab();
  } catch (error) {
    currentParish[field] = previous;
    if (input) input.checked = previous;
    setStatus(error.message, 'error');
    await loadCommunicationsTab();
  } finally {
    if (input) input.disabled = false;
  }
}
window.ParishFeatureRegistry.register('koinonia', {
  load: () => {
    if (koinoniaStudioView === 'ministries') void setKoinoniaMinistriesView();
    return loadCommunicationsTab();
  },
  refresh: () => loadCommunicationsTab(true),
});
