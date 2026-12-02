// Generated from src/lib/parish-support-tickets.ts by npm run build:server. Do not edit.
import { SUPPORT_POLICY, supportResponseDueAt } from './support-policy.js';
import { d1, d1All, d1First, d1Run, d1SetSetting, generateSecret, listKvKeys } from './core.js';
import { agapayEmailHtml, sendEmail } from './email.js';
import { htmlEscape } from './format.js';
import { normalizePushSubscription, pushConfigured, sendWebPush } from './push-notifications.js';
const PREFIX = '__agapay_parish_support_ticket:';
const STATUSES = /* @__PURE__ */ new Set(['new', 'in_progress', 'resolved', 'closed']);
const clean = (value, limit = 500) =>
  String(value || '')
    .trim()
    .slice(0, limit);
const key = (id) => `${PREFIX}${id}`;
const SUPPORT_ADMIN_PUSH = '__agapay_support_push_admin:';
const SUPPORT_REPLY_PUSH = '__agapay_support_push_reply:';
function supportPushConfig(env) {
  return { publicKey: d1(env) && pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY) : '' };
}
function supportPushDevice(input) {
  if (!input || typeof input !== 'object') throw new Error('A valid push subscription is required.');
  const subscription = normalizePushSubscription(input);
  const endpoint = new URL(subscription.endpoint);
  const host = endpoint.hostname;
  if (
    endpoint.port ||
    !(
      host === 'fcm.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com')
    )
  )
    throw new Error('Unsupported browser push service.');
  return subscription;
}
async function setAdminSupportPush(env, input, enabled) {
  if (!supportPushConfig(env).publicKey) throw new Error('Support push is not configured.');
  const device = supportPushDevice(input);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(device.endpoint));
  const id = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const storageKey = SUPPORT_ADMIN_PUSH + id;
  if (enabled) await d1SetSetting(env, storageKey, JSON.stringify(device));
  else await d1Run(env, 'DELETE FROM app_settings WHERE key = ?', storageKey);
  return { ok: true, enabled };
}
async function sendSupportPush(env, row, notification) {
  try {
    const subscription = supportPushDevice(JSON.parse(row.value));
    const result = await sendWebPush(env, subscription, notification, {
      fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(5e3) }),
    });
    if (result.status === 404 || result.status === 410)
      await d1Run(env, 'DELETE FROM app_settings WHERE key = ?', row.key);
  } catch {}
}
async function notifySupportAdmins(env, ticket) {
  if (!supportPushConfig(env).publicKey) return;
  const devices = await d1All(
    env,
    'SELECT key, value FROM app_settings WHERE key GLOB ? ORDER BY updated_at DESC LIMIT 20',
    SUPPORT_ADMIN_PUSH + '*'
  );
  await Promise.all(
    devices.map((device) =>
      sendSupportPush(env, device, {
        title: 'New AGAPAY support request',
        body: 'Open the Admin support inbox to review it.',
        url: '/admin?tab=support',
        tag: 'support-new-' + ticket.id,
      })
    )
  );
}
async function notifySupportSubmitter(env, ticket) {
  if (!supportPushConfig(env).publicKey) return;
  const storageKey = SUPPORT_REPLY_PUSH + ticket.id;
  const device = await d1First(env, 'DELETE FROM app_settings WHERE key = ? RETURNING key, value', storageKey);
  if (!device) return;
  await sendSupportPush(env, device, {
    title: 'AGAPAY replied to your request',
    body: 'Check the email you used to contact support.',
    url: ticket.source === 'myagapay' ? '/myagapay/' : '/parish/dashboard',
    tag: 'support-reply-' + ticket.id,
  });
}
const TICKET_STRING_FIELDS = [
  'status',
  'type',
  'source',
  'subject',
  'message',
  'parishId',
  'parishName',
  'submittedBy',
  'page',
  'path',
  'userAgent',
  'createdAt',
  'updatedAt',
  'adminNote',
  'updatedBy',
  'responseDueAt',
  'firstResponseAt',
  'firstResponseBy',
  'supportPolicyVersion',
];
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isSupportTicket(value) {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    TICKET_STRING_FIELDS.every((field) => typeof value[field] === 'string') &&
    (value.email === null ||
      (isRecord(value.email) && typeof value.email.status === 'string' && typeof value.email.sentAt === 'string'))
  );
}
const parse = (value, expectedId) => {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!isRecord(parsed)) return null;
    const candidate = { ...parsed };
    for (const field of TICKET_STRING_FIELDS) {
      if (candidate[field] === void 0) candidate[field] = field === 'status' ? 'new' : '';
    }
    if (candidate.email === void 0) candidate.email = null;
    else if (isRecord(candidate.email) && candidate.email.sentAt === void 0) {
      candidate.email = { ...candidate.email, sentAt: '' };
    }
    return isSupportTicket(candidate) && candidate.id === expectedId ? candidate : null;
  } catch {
    return null;
  }
};
async function save(env, ticket) {
  const raw = JSON.stringify(ticket);
  if (env.AGAPAY_REGISTRATIONS) await env.AGAPAY_REGISTRATIONS.put(key(ticket.id), raw);
  if (d1(env)) await d1SetSetting(env, key(ticket.id), raw);
  return ticket;
}
async function getParishSupportTicket(env, id) {
  const ticketId = clean(id, 120);
  if (!ticketId) return null;
  if (d1(env)) {
    const row = await d1First(env, 'SELECT value FROM app_settings WHERE key = ?1', key(ticketId));
    if (row) return parse(row.value, ticketId);
  }
  return env.AGAPAY_REGISTRATIONS ? parse(await env.AGAPAY_REGISTRATIONS.get(key(ticketId)), ticketId) : null;
}
async function listParishSupportTickets(env, { limit = 200 } = {}) {
  const records = /* @__PURE__ */ new Map();
  const canonicalIds = /* @__PURE__ */ new Set();
  const bounded = Math.max(1, Math.min(500, Number(limit || 200)));
  if (d1(env)) {
    const rows = await d1All(
      env,
      'SELECT key, value FROM app_settings WHERE key LIKE ?1 ORDER BY updated_at DESC LIMIT ?2',
      `${PREFIX}%`,
      bounded
    );
    for (const row of rows) {
      if (!row.key.startsWith(PREFIX)) continue;
      const id = row.key.slice(PREFIX.length);
      canonicalIds.add(id);
      const ticket = parse(row.value, id);
      if (ticket) records.set(id, ticket);
    }
  }
  if (env.AGAPAY_REGISTRATIONS) {
    const keys = await listKvKeys(env, { prefix: PREFIX, limit: bounded });
    const values = await Promise.all(keys.map((item) => env.AGAPAY_REGISTRATIONS.get(item.name)));
    values.forEach((value, index) => {
      const id = keys[index].name.slice(PREFIX.length);
      if (canonicalIds.has(id)) return;
      const ticket = parse(value, id);
      if (ticket) records.set(id, ticket);
    });
  }
  return [...records.values()]
    .sort((a, b) => {
      if ((a.status || 'new') !== (b.status || 'new')) return (a.status || 'new') === 'new' ? -1 : 1;
      return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    })
    .slice(0, bounded);
}
async function submitParishSupportTicket(env, request, parish = {}, body = {}) {
  const message = clean(body.message, 2400);
  if (message.length < 8)
    return { ok: false, status: 400, error: 'Please include a little more detail so we can help.' };
  const type = ['question', 'issue', 'help', 'feature'].includes(clean(body.type, 30).toLowerCase())
    ? clean(body.type, 30).toLowerCase()
    : 'help';
  const source = clean(body.source, 30).toLowerCase() === 'myagapay' ? 'myagapay' : 'parish_dashboard';
  const sourceLabel = source === 'myagapay' ? 'My AGAPAY' : 'Parish dashboard';
  const now = /* @__PURE__ */ new Date().toISOString();
  const ticket = {
    id: generateSecret('parish_support'),
    status: 'new',
    type,
    source,
    subject:
      clean(body.subject, 160) ||
      `${type === 'issue' ? 'Issue' : type === 'question' ? 'Question' : type === 'feature' ? 'Feature request' : 'Help request'} from ${clean(parish.parishName, 160) || 'My AGAPAY'}`,
    message,
    parishId: clean(parish.parishId, 160),
    parishName: clean(parish.parishName, 160),
    submittedBy: clean(body.submittedBy || parish.priestEmail || parish.email, 180),
    page: clean(body.page, 80),
    path: clean(body.path, 240),
    userAgent: clean(request.headers.get('user-agent'), 240),
    createdAt: now,
    updatedAt: now,
    adminNote: '',
    updatedBy: '',
    responseDueAt: supportResponseDueAt(now),
    firstResponseAt: '',
    firstResponseBy: '',
    supportPolicyVersion: SUPPORT_POLICY.version,
    email: null,
  };
  await save(env, ticket);
  let replyPushEnabled = false;
  if (body.replyPush && supportPushConfig(env).publicKey) {
    try {
      const device = supportPushDevice(body.replyPush);
      await d1SetSetting(env, SUPPORT_REPLY_PUSH + ticket.id, JSON.stringify(device));
      replyPushEnabled = true;
    } catch {}
  }
  const adminPush = notifySupportAdmins(env, ticket).catch(() => {});
  const recipient = env.AGAPAY_SUPPORT_EMAIL || SUPPORT_POLICY.email;
  const appUrl = env.AGAPAY_APP_URL || new URL(request.url).origin;
  let email;
  try {
    email = await sendEmail(env, {
      from: env.AGAPAY_FROM_EMAIL || 'AGAPAY <hello@agapay.app>',
      to: [recipient],
      reply_to: ticket.submittedBy || env.AGAPAY_REPLY_TO_EMAIL || 'support@agapay.app',
      subject: `[${sourceLabel} ${type}] ${ticket.parishName || ticket.parishId}: ${ticket.subject}`,
      html: agapayEmailHtml(
        appUrl,
        `New ${sourceLabel} support ticket`,
        `<p><strong>${htmlEscape(ticket.parishName || ticket.parishId)}</strong> submitted a ${htmlEscape(type)} from ${htmlEscape(sourceLabel)}.</p><p><strong>Subject:</strong> ${htmlEscape(ticket.subject)}</p><p><strong>App area:</strong> ${htmlEscape(ticket.page || 'Not specified')}</p><p style="white-space:pre-wrap">${htmlEscape(ticket.message)}</p><p><strong>Reply to:</strong> ${htmlEscape(ticket.submittedBy || 'Not provided')}</p><p><strong>First response due:</strong> ${htmlEscape(ticket.responseDueAt)} (${htmlEscape(SUPPORT_POLICY.hoursLabel)}; 16 business hours).</p>`
      ),
      text: `New ${sourceLabel} ${type}

Parish: ${ticket.parishName || ticket.parishId}
Subject: ${ticket.subject}
Area: ${ticket.page || 'Not specified'}
Reply to: ${ticket.submittedBy || 'Not provided'}

${ticket.message}

First response due: ${ticket.responseDueAt} (${SUPPORT_POLICY.hoursLabel}; 16 business hours).`,
    });
  } catch {
    email = { status: 'failed' };
  }
  ticket.email = { status: email.status || 'unknown', sentAt: email.status === 'sent' ? now : '' };
  await save(env, ticket);
  await adminPush;
  return { ok: true, ticket, replyPushEnabled };
}
async function updateParishSupportTicket(env, adminContext, id, body = {}) {
  const ticket = await getParishSupportTicket(env, id);
  if (!ticket) return { ok: false, status: 404, error: 'Support ticket not found.' };
  const status = clean(body.status, 40).toLowerCase();
  if (!STATUSES.has(status)) return { ok: false, status: 400, error: 'Ticket status was invalid.' };
  const updated = {
    ...ticket,
    status,
    adminNote: body.note === void 0 ? ticket.adminNote : clean(body.note, 1e3),
    updatedAt: /* @__PURE__ */ new Date().toISOString(),
    updatedBy: adminContext.actor || 'Admin',
    firstResponseAt:
      ticket.firstResponseAt || (body.responded === true ? /* @__PURE__ */ new Date().toISOString() : ''),
    firstResponseBy: ticket.firstResponseBy || (body.responded === true ? adminContext.actor || 'Admin' : ''),
  };
  await save(env, updated);
  if (body.responded === true && !ticket.firstResponseAt) await notifySupportSubmitter(env, updated).catch(() => {});
  return { ok: true, ticket: updated };
}
export {
  getParishSupportTicket,
  listParishSupportTickets,
  setAdminSupportPush,
  submitParishSupportTicket,
  supportPushConfig,
  updateParishSupportTicket,
};
