import { SUPPORT_POLICY, supportResponseDueAt } from './support-policy.js';
import type { EmailEnv } from './email.js';
export type SupportTicketEnv = EmailEnv & {
  AGAPAY_SUPPORT_EMAIL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
};
export interface SupportTicket {
  id: string;
  status: string;
  type: string;
  source: string;
  subject: string;
  message: string;
  parishId: string;
  parishName: string;
  submittedBy: string;
  page: string;
  path: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
  adminNote: string;
  updatedBy: string;
  responseDueAt: string;
  firstResponseAt: string;
  firstResponseBy: string;
  supportPolicyVersion: string;
  email: { status: string; sentAt: string } | null;
}
export interface SupportTicketInput {
  message?: unknown;
  type?: unknown;
  source?: unknown;
  subject?: unknown;
  submittedBy?: unknown;
  page?: unknown;
  path?: unknown;
  status?: unknown;
  note?: unknown;
  responded?: unknown;
  replyPush?: unknown;
}

import { d1, d1All, d1First, d1Run, d1SetSetting, generateSecret, listKvKeys } from './core.js';
import { agapayEmailHtml, sendEmail } from './email.js';
import { htmlEscape } from './format.js';
import { normalizePushSubscription, pushConfigured, sendWebPush } from './push-notifications.js';

const PREFIX = '__agapay_parish_support_ticket:';
const STATUSES = new Set(['new', 'in_progress', 'resolved', 'closed']);
const clean = (value: unknown, limit = 500) =>
  String(value || '')
    .trim()
    .slice(0, limit);
const key = (id: string) => `${PREFIX}${id}`;
const SUPPORT_ADMIN_PUSH = '__agapay_support_push_admin:';
const SUPPORT_REPLY_PUSH = '__agapay_support_push_reply:';

export function supportPushConfig(env: SupportTicketEnv) {
  return { publicKey: d1(env) && pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY) : '' };
}

function supportPushDevice(input: unknown) {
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

export async function setAdminSupportPush(env: SupportTicketEnv, input: unknown, enabled: boolean) {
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

async function sendSupportPush(
  env: SupportTicketEnv,
  row: { key: string; value: string },
  notification: Parameters<typeof sendWebPush>[2]
) {
  try {
    const subscription = supportPushDevice(JSON.parse(row.value));
    const result = await sendWebPush(env, subscription, notification, {
      fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(5000) }),
    });
    if (result.status === 404 || result.status === 410)
      await d1Run(env, 'DELETE FROM app_settings WHERE key = ?', row.key);
  } catch {
    // Ticket email and storage continue when a notification cannot be sent.
  }
}

async function notifySupportAdmins(env: SupportTicketEnv, ticket: SupportTicket) {
  if (!supportPushConfig(env).publicKey) return;
  const devices = await d1All<{ key: string; value: string }>(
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

async function notifySupportSubmitter(env: SupportTicketEnv, ticket: SupportTicket) {
  if (!supportPushConfig(env).publicKey) return;
  const storageKey = SUPPORT_REPLY_PUSH + ticket.id;
  const device = await d1First<{ key: string; value: string }>(
    env,
    'DELETE FROM app_settings WHERE key = ? RETURNING key, value',
    storageKey
  );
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
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSupportTicket(value: unknown): value is SupportTicket {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    TICKET_STRING_FIELDS.every((field) => typeof value[field] === 'string') &&
    (value.email === null ||
      (isRecord(value.email) && typeof value.email.status === 'string' && typeof value.email.sentAt === 'string'))
  );
}

const parse = (value: unknown, expectedId: string): SupportTicket | null => {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if (!isRecord(parsed)) return null;
    // Older tickets may omit later-added display/admin fields and email metadata.
    const candidate: Record<string, unknown> = { ...parsed };
    for (const field of TICKET_STRING_FIELDS) {
      if (candidate[field] === undefined) candidate[field] = field === 'status' ? 'new' : '';
    }
    if (candidate.email === undefined) candidate.email = null;
    else if (isRecord(candidate.email) && candidate.email.sentAt === undefined) {
      candidate.email = { ...candidate.email, sentAt: '' };
    }
    return isSupportTicket(candidate) && candidate.id === expectedId ? candidate : null;
  } catch {
    return null;
  }
};

async function save(env: SupportTicketEnv, ticket: SupportTicket) {
  const raw = JSON.stringify(ticket);
  if (env.AGAPAY_REGISTRATIONS) await env.AGAPAY_REGISTRATIONS.put(key(ticket.id), raw);
  if (d1(env)) await d1SetSetting(env, key(ticket.id), raw);
  return ticket;
}

export async function getParishSupportTicket(env: SupportTicketEnv, id: string) {
  const ticketId = clean(id, 120);
  if (!ticketId) return null;
  if (d1(env)) {
    const row = await d1First<{ value: string }>(env, 'SELECT value FROM app_settings WHERE key = ?1', key(ticketId));
    if (row) return parse(row.value, ticketId);
  }
  return env.AGAPAY_REGISTRATIONS ? parse(await env.AGAPAY_REGISTRATIONS.get(key(ticketId)), ticketId) : null;
}

export async function listParishSupportTickets(env: SupportTicketEnv, { limit = 200 }: { limit?: number } = {}) {
  const records = new Map<string, SupportTicket>();
  const canonicalIds = new Set<string>();
  const bounded = Math.max(1, Math.min(500, Number(limit || 200)));
  if (d1(env)) {
    const rows = await d1All<{ key: string; value: string }>(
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
    const values = await Promise.all(keys.map((item) => env.AGAPAY_REGISTRATIONS!.get(item.name)));
    values.forEach((value, index) => {
      const id = keys[index]!.name.slice(PREFIX.length);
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

export async function submitParishSupportTicket(
  env: SupportTicketEnv,
  request: Request,
  parish: Record<string, unknown> = {},
  body: SupportTicketInput = {}
) {
  const message = clean(body.message, 2400);
  if (message.length < 8)
    return { ok: false, status: 400, error: 'Please include a little more detail so we can help.' };
  const type = ['question', 'issue', 'help', 'feature'].includes(clean(body.type, 30).toLowerCase())
    ? clean(body.type, 30).toLowerCase()
    : 'help';
  const source = clean(body.source, 30).toLowerCase() === 'myagapay' ? 'myagapay' : 'parish_dashboard';
  const sourceLabel = source === 'myagapay' ? 'My AGAPAY' : 'Parish dashboard';
  const now = new Date().toISOString();
  const ticket: SupportTicket = {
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
    } catch {
      // A rejected device must not prevent someone from sending a ticket.
    }
  }
  const adminPush = notifySupportAdmins(env, ticket).catch(() => {});
  const recipient = env.AGAPAY_SUPPORT_EMAIL || SUPPORT_POLICY.email;
  const appUrl = env.AGAPAY_APP_URL || new URL(request.url).origin;
  let email: { status?: string };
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
      text: `New ${sourceLabel} ${type}\n\nParish: ${ticket.parishName || ticket.parishId}\nSubject: ${ticket.subject}\nArea: ${ticket.page || 'Not specified'}\nReply to: ${ticket.submittedBy || 'Not provided'}\n\n${ticket.message}\n\nFirst response due: ${ticket.responseDueAt} (${SUPPORT_POLICY.hoursLabel}; 16 business hours).`,
    });
  } catch {
    email = { status: 'failed' };
  }
  ticket.email = { status: email.status || 'unknown', sentAt: email.status === 'sent' ? now : '' };
  await save(env, ticket);
  await adminPush;
  return { ok: true, ticket, replyPushEnabled };
}

export async function updateParishSupportTicket(
  env: SupportTicketEnv,
  adminContext: { actor?: string },
  id: string,
  body: SupportTicketInput = {}
) {
  const ticket = await getParishSupportTicket(env, id);
  if (!ticket) return { ok: false, status: 404, error: 'Support ticket not found.' };
  const status = clean(body.status, 40).toLowerCase();
  if (!STATUSES.has(status)) return { ok: false, status: 400, error: 'Ticket status was invalid.' };
  const updated = {
    ...ticket,
    status,
    adminNote: body.note === undefined ? ticket.adminNote : clean(body.note, 1000),
    updatedAt: new Date().toISOString(),
    updatedBy: adminContext.actor || 'Admin',
    firstResponseAt: ticket.firstResponseAt || (body.responded === true ? new Date().toISOString() : ''),
    firstResponseBy: ticket.firstResponseBy || (body.responded === true ? adminContext.actor || 'Admin' : ''),
  };
  await save(env, updated);
  if (body.responded === true && !ticket.firstResponseAt) await notifySupportSubmitter(env, updated).catch(() => {});
  return { ok: true, ticket: updated };
}
