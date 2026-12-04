import type { SearchConsoleReply, SearchConsoleReport } from './admin-search-console-contracts.js';
import { d1First, type DatabaseReadEnv } from './database-reads.js';

interface SearchConsoleRow {
  keys?: string[];
  clicks: number;
  impressions: number;
  position: number;
}

export const SEARCH_CONSOLE_REPORT_KEY = '__agapay_admin_search_console_report_v1';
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
  if (!response.ok) throw new Error(`Google Search Console ${dimension} query returned HTTP ${response.status}`);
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

export async function fetchSearchConsoleReport(
  property: string,
  token: string,
  now = new Date()
): Promise<SearchConsoleReport> {
  const end = pacificMidnightAsUtc(now) - DATA_LAG_DAYS * DAY;
  const endDate = searchDate(end);
  const start = end - (PERIOD_DAYS - 1) * DAY;
  const startDate = searchDate(start);
  const previousStartDate = searchDate(start - PERIOD_DAYS * DAY);
  const [rows, pageRows] = await Promise.all([
    querySearch(property, token, previousStartDate, endDate, 'date', PERIOD_DAYS * 2),
    querySearch(property, token, startDate, endDate, 'page', 5),
  ]);
  const current = rows.filter((row) => (row.keys?.[0] ?? '') >= startDate);
  const previous = rows.filter((row) => (row.keys?.[0] ?? '') < startDate);
  const byDay = new Map(current.map((row) => [row.keys?.[0], row]));
  return {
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
}

export async function loadAdminSearchConsole(env: DatabaseReadEnv): Promise<SearchConsoleReply> {
  const row = await d1First<{ value: string; updated_at: string }>(
    env,
    'SELECT value, updated_at FROM app_settings WHERE key = ?',
    SEARCH_CONSOLE_REPORT_KEY
  );
  if (!row) return { status: 'awaitingSync' };
  const report = JSON.parse(row.value) as SearchConsoleReport;
  return { status: 'ready', report, syncedAt: row.updated_at };
}
