// Generated from src/browser/attribution-core.ts by npm run build:browser. Do not edit.
const UTM_FIELDS = ['source', 'medium', 'campaign', 'content', 'term'];
function cleanText(value, limit = 200) {
  return typeof value === 'string'
    ? value
        .replace(/[\u0000-\u001f\u007f<>]/g, '')
        .trim()
        .slice(0, limit)
    : '';
}
function cleanUrl(value) {
  try {
    const url = new URL(cleanText(value, 4096));
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    return `${url.origin}${url.pathname}`.slice(0, 1024);
  } catch {
    return '';
  }
}
function host(value) {
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}
function normalizeSource(source, medium, referrer = '') {
  const name = cleanText(source).toLowerCase();
  const domain = host(name || referrer);
  const matches = (...names) => names.some((item) => domain === item || domain.endsWith(`.${item}`));
  if (/^(email|e-mail|newsletter)$/.test(cleanText(medium).toLowerCase()) || /^(email|newsletter)$/.test(name))
    return 'Email';
  if (matches('chatgpt.com', 'chat.openai.com') || name === 'chatgpt') return 'ChatGPT / Organic AI';
  if (matches('facebook.com', 'instagram.com', 'fb.com') || /^(facebook|instagram|meta|fb|ig)$/.test(name)) {
    return /^(paid|paid_social|paid-social|paidsocial|cpc|ppc|cpm)$/i.test(medium) ? 'Meta / Paid' : 'Meta / Organic';
  }
  const paid = /^(paid|cpc|ppc|paid_search|display)$/i.test(medium);
  if (
    matches('perplexity.ai', 'claude.ai', 'gemini.google.com', 'copilot.microsoft.com') ||
    /^(perplexity|claude|gemini|copilot)$/.test(name)
  )
    return 'Other AI Referral';
  if (name === 'google' || matches('google.com') || /(^|\.)google\.(co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(domain))
    return paid ? 'Other' : 'Google / Organic';
  if (name === 'bing' || matches('bing.com')) return paid ? 'Other' : 'Bing / Organic';
  if ((!name && !referrer) || /^(direct|\(direct\))$/.test(name)) return 'Direct';
  return (!name && referrer) || domain.includes('.') || /^(referral|organic)$/i.test(medium) ? 'Referral' : 'Other';
}
function readUtms(url) {
  try {
    const params = new URL(url).searchParams;
    return Object.fromEntries(UTM_FIELDS.map((key) => [key, cleanText(params.get(`utm_${key}`))]));
  } catch {
    return {};
  }
}
function isOrganicSearch(category) {
  return category === 'Google / Organic' || category === 'Bing / Organic';
}
function sanitizeTouch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const touch = Object.fromEntries(UTM_FIELDS.map((key) => [key, cleanText(value[key])]));
  touch.rawReferrer = cleanUrl(value.rawReferrer);
  touch.page = cleanUrl(value.page);
  const time = typeof value.timestamp === 'string' ? Date.parse(value.timestamp) : NaN;
  touch.timestamp = Number.isFinite(time) && time <= Date.now() + 3e5 ? new Date(time).toISOString() : '';
  if (!touch.page || !touch.timestamp) return null;
  touch.category = normalizeSource(touch.source, touch.medium, touch.rawReferrer);
  touch.currentUtms = Object.fromEntries(UTM_FIELDS.map((key) => [key, cleanText(value.currentUtms?.[key])]));
  touch.referringUrl = cleanUrl(value.referringUrl);
  return touch;
}
function sanitizeAttribution(value, submittedAt = /* @__PURE__ */ new Date().toISOString()) {
  try {
    const firstTouch = sanitizeTouch(value?.firstTouch);
    const lastTouch = sanitizeTouch(value?.lastTouch);
    if (!firstTouch && !lastTouch) return null;
    if (lastTouch) lastTouch.timestamp = submittedAt;
    return { version: 1, firstTouch, lastTouch };
  } catch {
    return null;
  }
}
function captureTouch(url, referrer, timestamp) {
  if (!cleanUrl(url)) return null;
  let external = cleanUrl(referrer);
  try {
    if (new URL(url).origin === new URL(external).origin) external = '';
  } catch {}
  const utms = readUtms(url);
  const params = new URL(url).searchParams;
  const paidSearch = ['gclid', 'gbraid', 'wbraid', 'msclkid'].some((key) => params.get(key));
  return sanitizeTouch({
    ...utms,
    medium: paidSearch ? 'cpc' : utms.medium,
    source: utms.source || host(external),
    rawReferrer: external,
    referringUrl: referrer,
    page: url,
    timestamp,
    currentUtms: utms,
  });
}
export {
  UTM_FIELDS,
  captureTouch,
  cleanText,
  cleanUrl,
  isOrganicSearch,
  normalizeSource,
  readUtms,
  sanitizeAttribution,
  sanitizeTouch,
};
