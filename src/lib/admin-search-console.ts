import { sign } from 'node:crypto';
import type { SearchConsoleReply, SearchConsoleReport } from './admin-search-console-contracts.js';

export interface SearchConsoleEnvironment {
  AGAPAY_SEARCH_CONSOLE_SERVICE_ACCOUNT?: string;
  AGAPAY_SEARCH_CONSOLE_PROPERTY?: string;
  AGAPAY_REGISTRATIONS?: KVNamespace;
}

interface SearchConsoleRow {
  keys?: string[];
  clicks: number;
  impressions: number;
  position: number;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const PERIOD_DAYS = 28;
const DATA_LAG_DAYS = 3;
const DAY = 86400000;

function searchDate(epoch: number) {
  return new Date(epoch).toISOString().slice(0, 10);
}

function pacificMidnightAsUtc(now: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day);
}

async function requestSearchToken(secret: string, now: Date) {
  const account = JSON.parse(secret) as { client_email?: string; private_key?: string };
  if (!account?.client_email || !account.private_key) throw new Error('Missing Search Console service account fields');
  const issuedAt = Math.floor(now.getTime() / 1000);
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const claim = encode({
    iss: account.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600,
  });
  const input = `${encode({ alg: 'RS256', typ: 'JWT' })}.${claim}`;
  const signature = sign('sha256', Buffer.from(input), account.private_key).toString('base64url');
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${input}.${signature}`,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(7500),
  });
  if (!response.ok) throw new Error('Search Console token request failed');
  const { access_token: token } = (await response.json()) as { access_token?: string };
  if (!token) throw new Error('Search Console token was missing');
  return token;
}

async function querySearch(
  property: string,
  token: string,
  startDate: string,
  endDate: string,
  dimension: 'date' | 'page',
  rowLimit: number
): Promise<SearchConsoleRow[]> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate, endDate, dimensions: [dimension], rowLimit, type: 'web', dataState: 'final' }),
    redirect: 'error',
    signal: AbortSignal.timeout(7500),
  });
  if (!response.ok) throw new Error('Google Search Console query failed');
  const { rows } = (await response.json()) as { rows?: SearchConsoleRow[] };
  return rows ?? [];
}

function summarizeSearch(rows: readonly SearchConsoleRow[]): SearchConsoleReport['current'] {
  const stats = rows.reduce(
    (totals, row) => ({
      clicks: totals.clicks + row.clicks,
      impressions: totals.impressions + row.impressions,
      position: totals.position + row.position * row.impressions,
    }),
    { clicks: 0, impressions: 0, position: 0 }
  );
  return {
    ...stats,
    ctr: stats.impressions ? stats.clicks / stats.impressions : null,
    position: stats.impressions ? stats.position / stats.impressions : null,
  };
}

export async function loadAdminSearchConsole(
  env: SearchConsoleEnvironment,
  now = new Date()
): Promise<SearchConsoleReply> {
  const secret = env.AGAPAY_SEARCH_CONSOLE_SERVICE_ACCOUNT;
  if (!secret) return { status: 'notConfigured' };
  const property = env.AGAPAY_SEARCH_CONSOLE_PROPERTY?.trim() || 'sc-domain:agapay.app';
  const end = pacificMidnightAsUtc(now) - DATA_LAG_DAYS * DAY;
  const endDate = searchDate(end);
  const start = end - (PERIOD_DAYS - 1) * DAY;
  const startDate = searchDate(start);
  const previousStartDate = searchDate(start - PERIOD_DAYS * DAY);
  const cache = env.AGAPAY_REGISTRATIONS;
  const cacheKey = `__agapay_admin_search_console:v1:${property}:${endDate}`;
  const cached = await cache?.get<SearchConsoleReport>(cacheKey, 'json').catch(() => null);
  if (cached) return { status: 'ready', report: cached };

  const token = await requestSearchToken(secret, now);
  const [rows, pageRows] = await Promise.all([
    querySearch(property, token, previousStartDate, endDate, 'date', PERIOD_DAYS * 2),
    querySearch(property, token, startDate, endDate, 'page', 5),
  ]);
  const current = rows.filter((row) => (row.keys?.[0] ?? '') >= startDate);
  const previous = rows.filter((row) => (row.keys?.[0] ?? '') < startDate);
  const byDay = new Map(current.map((row) => [row.keys?.[0], row]));
  const report: SearchConsoleReport = {
    startDate,
    endDate,
    current: summarizeSearch(current),
    previous: summarizeSearch(previous),
    daily: Array.from({ length: PERIOD_DAYS }, (_, i) => {
      const date = searchDate(start + i * DAY);
      const row = byDay.get(date);
      return { date, clicks: row?.clicks ?? 0, impressions: row?.impressions ?? 0 };
    }),
    pages: pageRows.flatMap(({ keys, clicks, impressions }) =>
      keys?.[0] ? [{ url: keys[0], clicks, impressions }] : []
    ),
  };
  await cache?.put(cacheKey, JSON.stringify(report), { expirationTtl: 3600 }).catch(() => {});
  return { status: 'ready', report };
}
