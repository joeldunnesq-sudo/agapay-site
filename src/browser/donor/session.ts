(function () {
  'use strict';

  const storageKeys = Object.freeze({
    email: 'agapayDonorEmail',
    token: 'agapayDonorToken',
    profile: 'agapayDonorProfile',
    learnPlan: 'agapay.learn.plan',
    parishCapabilities: 'agapay.parishCapabilities.v1',
    navigationTransition: 'agapay.navigationTransition.v1',
  });

  // The native wrappers identify their launch page by URL. Keep that context
  // through ordinary links, including links from My AGAPAY to Learn.
  const appContextKey = 'agapay.myagapay.appContext';
  const pathname = window.location?.pathname || '';
  const appLaunch =
    /^\/myagapay\/login(?:\.html|\/)?$/.test(pathname) &&
    ['pwa', 'ios-app', 'play-app'].includes(new URLSearchParams(window.location.search).get('source') || '');
  const standalone =
    /^\/myagapay(?:\/|$)/.test(pathname) &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true);
  const installedApp = Boolean(appLaunch || standalone || window.sessionStorage?.getItem(appContextKey));
  const credentials = installedApp ? window.sessionStorage : localStorage;
  if (installedApp && !credentials.getItem(appContextKey)) credentials.setItem(appContextKey, '1');

  function session() {
    return {
      email: credentials.getItem(storageKeys.email) || '',
      token: credentials.getItem(storageKeys.token) || '',
    };
  }

  function profile() {
    try {
      return JSON.parse(credentials.getItem(storageKeys.profile) || '{}') as AppHeaderDonorProfile;
    } catch {
      return {};
    }
  }

  function setProfile(donor: AppHeaderDonorProfile | null | undefined) {
    if (!donor) return;
    credentials.setItem(storageKeys.profile, JSON.stringify(donor));
    if (donor.email) credentials.setItem(storageKeys.email, donor.email);
  }

  function clearSession() {
    const email = String(session().email || profile()?.email || '')
      .trim()
      .toLowerCase();
    const {
      token,
      profile: profileKey,
      email: emailKey,
      learnPlan,
      parishCapabilities,
      navigationTransition,
    } = storageKeys;
    [token, profileKey, emailKey].forEach((key) => credentials.removeItem(key));
    [learnPlan, parishCapabilities, navigationTransition].forEach((key) => localStorage.removeItem(key));
    // Clear this account's personalized response caches, not unrelated app
    // settings or downloaded audio. Do not remove keys while enumerating them.
    const cachedKeys: string[] = [];
    if (email) {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(`agapayDonorCache:${email}:`)) cachedKeys.push(key);
      }
    }
    cachedKeys.forEach((key) => localStorage.removeItem(key));
  }

  function saveSession(
    payload: { token?: string; donor?: AppHeaderDonorProfile } | null | undefined,
    fallbackEmail: string = ''
  ) {
    const email = payload?.donor?.email || fallbackEmail;
    const previousEmail = session().email;
    if (email && previousEmail && email.trim().toLowerCase() !== previousEmail.trim().toLowerCase()) clearSession();
    if (payload?.token) credentials.setItem(storageKeys.token, payload.token);
    if (email) credentials.setItem(storageKeys.email, email);
    if (payload?.donor) setProfile({ ...payload.donor, ...(email ? { email } : {}) });
  }

  function authHeaders(extra: Record<string, string> = {}) {
    const current = session();
    const headers: Record<string, string> = { Accept: 'application/json', ...extra };
    if (current.token) headers.Authorization = `Bearer ${current.token}`;
    if (current.email) headers['X-AGAPAY-Donor-Email'] = current.email;
    return headers;
  }

  // Loading or resuming a page never changes a session. Sign-in, sign-out,
  // and server rejection are the only callers that should mutate it.
  window.AGAPAYDonorSession = Object.freeze({
    installedApp,
    storageKeys,
    session,
    profile,
    setProfile,
    saveSession,
    clearSession,
    authHeaders,
  });
})();
