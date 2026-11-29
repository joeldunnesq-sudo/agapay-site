interface AppHeaderParish {
  id: string;
  name: string;
  city?: string;
  state?: string;
  communicationsEnabled?: boolean;
}
interface AppHeaderDonorProfile {
  [key: string]: unknown;
  email?: string;
  defaultParishId?: string;
  defaultParish?: AppHeaderParish | null;
}
interface AppHeaderPayload {
  donor?: AppHeaderDonorProfile;
  parishes?: AppHeaderParish[];
  cursor?: string | null;
  error?: string;
}
interface WindowEventMap {
  'myagapay:parish-context': CustomEvent<AppHeaderParish | null>;
}
(function () {
  'use strict';

  const titles: Readonly<Record<string, string>> = {
    account: 'Account',
    bookstore: 'Parish Bookstore',
    directory: 'Directory',
    events: 'Meals & Events',
    exchange: 'Parish Exchange',
    feed: 'Announcements',
    groups: 'Ministries',
    giving: 'Giving',
    library: 'Parish Library',
    media: 'Video Library',
    news: 'Parish News',
    'parish-life': 'Home',
    'prayer-requests': 'Prayer Requests',
    sacraments: 'Sacraments & Services',
    signups: 'Parish Signups',
    teaching: 'Audio Library',
    watch: 'Watch',
    'giving/history': 'Giving History',
    'giving/calendar': 'Calendar',
    'giving/give': 'Make a Gift',
  };
  const descriptions: Readonly<Record<string, string>> = {
    account: 'Manage your profile and preferences.',
    events: 'Gather for meals and parish events.',
    exchange: 'Share useful items with your parish community.',
    feed: 'Updates and announcements from your parish.',
    groups: 'Find fellowship in your parish groups.',
    media: 'Explore videos shared by your parish.',
    news: 'Stay connected with news from your parish.',
    'parish-life': 'Prayer, fellowship, and parish life together.',
    'prayer-requests': 'Share a prayer request and pray for others.',
    sacraments: 'Request sacraments, services, and prayers.',
    signups: 'Find opportunities to serve your parish.',
    teaching: 'Listen to teachings shared by your parish.',
    watch: 'Watch services and videos from your parish.',
    'giving/history': 'View your gifts and giving statements.',
    'giving/calendar': 'Services, feast days, and parish events.',
    'giving/give': 'Support the life and work of your parish.',
  };
  const route = location.pathname
    .replace(/^\/myagapay\/?/, '')
    .replace(/\.html$/, '')
    .replace(/\/$/, '');
  const aliases: Readonly<Record<string, string>> = {
    '': 'parish-life',
    calendar: 'giving/calendar',
    services: 'sacraments',
    'media/watch': 'watch',
    dashboard: 'giving',
    index: 'giving',
    'giving/offerings': 'giving/history',
    settings: 'account',
  };
  const key = aliases[route] ?? route;
  if (!titles[key]) return;

  const switchIcon =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7h11l-3-3M16 17H5l3 3M19 7l-3 3M5 17l3-3"/></svg>';
  let parish: AppHeaderParish | null = null;
  let header: HTMLElement;
  let dialog: HTMLDialogElement;
  let churches: AppHeaderParish[] = [];
  let switching = false;

  function updateParish(value: AppHeaderParish | null | undefined) {
    if (!header) return;
    parish = value || null;
    const name = header.querySelector<HTMLElement>('[data-app-church-name]')!;
    name.textContent = value?.name || 'Choose a church';
    name.title = [value?.name, value?.city, value?.state].filter(Boolean).join(', ') || 'Choose a church';
  }

  async function request(
    url: string,
    options: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
  ): Promise<AppHeaderPayload> {
    const response = await fetch(url, {
      ...options,
      headers: window.AGAPAYDonorSession.authHeaders({ 'Content-Type': 'application/json', ...options.headers }),
    });
    if (window.MyAgapayShell!.handleUnauthorized(response)) throw new Error('Please sign in again.');
    const payload: AppHeaderPayload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Unable to complete the request.');
    return payload;
  }

  function renderChurches() {
    const query = dialog.querySelector('input')!.value.trim().toLowerCase();
    const list = dialog.querySelector<HTMLElement>('[data-app-churches]')!;
    list.replaceChildren();
    churches
      .filter((entry) => [entry.name, entry.city, entry.state].join(' ').toLowerCase().includes(query))
      .forEach((entry) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.disabled = switching;
        button.className = 'app-church-option';
        if (entry.id === parish?.id) button.setAttribute('aria-current', 'true');
        const name = document.createElement('strong');
        name.textContent = entry.name;
        const place = document.createElement('span');
        place.textContent = [entry.city, entry.state].filter(Boolean).join(', ');
        button.append(name, place);
        button.addEventListener('click', () => switchChurch(entry));
        list.append(button);
      });
    if (!list.children.length) list.textContent = 'No churches match your search.';
  }

  async function switchChurch(entry: AppHeaderParish) {
    if (switching) return;
    if (entry.id === parish?.id) {
      dialog.close();
      return;
    }
    switching = true;
    renderChurches();
    const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
    status.textContent = 'Switching churches…';
    try {
      const result = await request('/api/donor/dashboard', {
        method: 'PATCH',
        body: JSON.stringify({ defaultParishId: entry.id }),
      });
      window.AGAPAYDonorSession.setProfile({
        ...window.AGAPAYDonorSession.profile(),
        ...result.donor,
        defaultParishId: entry.id,
        defaultParish: entry,
      });
      // Reload parish-owned data and re-evaluate access before showing the new church.
      location.reload();
    } catch (error) {
      status.textContent = (error as Error).message;
      switching = false;
      renderChurches();
    }
  }

  async function openChurches() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'app-church-dialog';
      dialog.setAttribute('aria-labelledby', 'appChurchDialogTitle');
      dialog.innerHTML =
        '<div class="app-church-dialog-heading"><h2 id="appChurchDialogTitle">Switch churches</h2><button type="button" aria-label="Close church picker">×</button></div><p data-app-current-church></p><label>Find a church<input type="search" placeholder="Church name, city, or state"></label><p role="status" aria-live="polite"></p><div data-app-churches></div>';
      document.body.append(dialog);
      dialog.querySelector('button')!.addEventListener('click', () => dialog.close());
      dialog.querySelector('input')!.addEventListener('input', renderChurches);
      dialog.addEventListener('close', () => header.querySelector<HTMLElement>('[data-app-switch-church]')?.focus());
    }
    dialog.querySelector<HTMLElement>('[data-app-current-church]')!.textContent = parish
      ? [parish.name, [parish.city, parish.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
      : 'Choose your church';
    dialog.showModal();
    dialog.querySelector('input')!.focus();
    if (churches.length) {
      renderChurches();
      return;
    }
    const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
    status.textContent = 'Loading churches…';
    try {
      const loaded: AppHeaderParish[] = [];
      let cursor = '';
      do {
        const params = new URLSearchParams({ limit: '250' });
        if (cursor) params.set('cursor', cursor);
        const payload = await request('/api/parishes?' + params);
        loaded.push(...(payload.parishes || []));
        cursor = payload.cursor || '';
      } while (cursor);
      churches = loaded;
      status.textContent = '';
      renderChurches();
    } catch (error) {
      status.textContent = (error as Error).message;
    }
  }

  function buildHeader() {
    const main = document.querySelector<HTMLElement>('main.content, main.directory-main, main');
    if (!main || document.querySelector('.app-page-header')) return;
    document.body.classList.add('app-shared-header-page');
    header = document.createElement('header');
    header.className = 'app-page-header';
    header.innerHTML = `<div class="app-header-bar koinonia-mobile-appbar"><a class="app-header-brand" href="/myagapay/"><img src="/images/app/icon-192.png" alt=""><span>MY AGAPAY<small data-app-church-name>Loading your church…</small></span></a><div class="app-header-tools"><div class="app-header-switch"><button type="button" data-app-switch-church aria-label="Switch churches">${switchIcon}</button></div><button class="app-header-menu-button" type="button" data-myagapay-app-menu-toggle aria-label="Open My AGAPAY navigation">${window.MyAgapayShell!.icons.menu}</button></div></div><nav id="appHeaderNavigation" class="koinonia-mobile-menu" data-myagapay-app-menu aria-label="My AGAPAY navigation" hidden></nav><div class="app-header-body"><div class="app-header-title-row"><h1 data-app-page-title></h1><div class="app-header-actions"></div></div></div>`;
    const headerBody = header.querySelector<HTMLElement>('.app-header-body')!;
    const pageTitle = header.querySelector<HTMLElement>('[data-app-page-title]')!;
    if (key === 'giving') {
      header.classList.add('app-giving-header');
      pageTitle.remove();
    } else pageTitle.textContent = titles[key];
    if (key === 'parish-life') {
      header.classList.add('app-home-header');
      if (navigator.standalone === true) {
        const statusStrip = document.createElement('div');
        statusStrip.className = 'app-home-status-strip';
        statusStrip.setAttribute('aria-hidden', 'true');
        document.body.prepend(statusStrip);
      }
      main.prepend(header);
    } else {
      header.classList.add('app-page-header--full-width');
      main.parentElement!.prepend(header);
    }

    const description = document.createElement('p');
    description.className = 'app-header-description';
    description.textContent = descriptions[key];
    if (
      [
        'feed',
        'news',
        'groups',
        'teaching',
        'media',
        'media/watch',
        'watch',
        'signups',
        'exchange',
        'prayer-requests',
        'events',
        'giving/calendar',
        'library',
      ].includes(key)
    ) {
      const back = document.createElement('a');
      back.className = 'app-header-back';
      back.href = '/myagapay/';
      back.textContent = '← Home';
      back.setAttribute('data-parish-life-back', '');
      header.querySelector<HTMLElement>('.app-header-title-row')!.before(back);
    }
    if (key === 'library') main.querySelector('.library-page-heading')?.classList.add('app-header-replaced');

    const actions = header.querySelector<HTMLElement>('.app-header-actions')!;
    const actionSelectors =
      key === 'bookstore'
        ? ['.boutique-bag']
        : key === 'giving'
          ? ['.topbar-actions > [data-auth-guest]']
          : ['.topbar-actions > #todayGiveLink', '.koinonia-page-action', '.prayer-new-request'];
    actionSelectors.forEach((selector) => main.querySelectorAll(selector).forEach((action) => actions.append(action)));
    if (key === 'bookstore') {
      const nativePicker = main.querySelector('.bookstore-parish-switcher');
      if (nativePicker) header.querySelector<HTMLElement>('.app-header-switch')!.replaceChildren(nativePicker);
    } else header.querySelector<HTMLElement>('[data-app-switch-church]')!.addEventListener('click', openChurches);

    // Hide old navigation shells, retaining their data-bound elements and notices.
    main
      .querySelectorAll(
        '.topbar, .koinonia-mobile-appbar, .prayer-mobile-appbar, .library-mobile-appbar, [data-myagapay-app-menu], .bookstore-store-context, .koinonia-parish-context, [data-parish-life-back]'
      )
      .forEach((element) => {
        if (!header.contains(element)) element.classList.add('app-header-replaced');
      });
    main.querySelectorAll('.koinonia-page-heading, .prayer-page-heading').forEach((element) => {
      element.classList.add('app-header-old-heading');
      element.querySelectorAll('h1').forEach((title) => title.classList.add('app-header-old-title'));
      element.querySelectorAll('.koinonia-page-title-row p, .prayer-page-title-row p').forEach((copy) => {
        description.textContent = copy.textContent;
        copy.classList.add('app-header-replaced');
      });
    });
    if (description.textContent) headerBody.append(description);
    if (key !== 'parish-life') main.prepend(headerBody);
    window.MyAgapayShell!.initializeMobileAppMenus(header);
    const menu = header.querySelector<HTMLElement>('[data-myagapay-app-menu]')!;
    menu?.addEventListener('click', (event) => {
      if ((event.target as Element).closest('[data-app-support]')) {
        menu.hidden = true;
        header.querySelector<HTMLElement>('[data-myagapay-app-menu-toggle]')!.setAttribute('aria-expanded', 'false');
        window.MyAgapayShell!.openSupportDialog();
      }
      if ((event.target as Element).closest('[data-app-log-out]')) {
        window.AGAPAYDonorSession.clearSession();
        location.assign('/myagapay/login');
      }
    });
    menu?.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') header.querySelector<HTMLElement>('[data-myagapay-app-menu-toggle]')!.focus();
    });
    updateParish(window.AGAPAYDonorSession.profile()?.defaultParish);
  }

  window.addEventListener('myagapay:parish-context', (event) => updateParish(event.detail));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildHeader);
  else buildHeader();
})();
