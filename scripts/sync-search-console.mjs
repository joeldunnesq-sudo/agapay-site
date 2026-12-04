import { fetchSearchConsoleReport, SEARCH_CONSOLE_REPORT_KEY } from '../src/lib/admin-search-console.js';

const googleToken = process.env.SEARCH_CONSOLE_ACCESS_TOKEN;
const cloudflareToken = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const database = process.env.SEARCH_CONSOLE_D1_DATABASE_ID;
if (!googleToken || !cloudflareToken || !account || !database) {
  throw new Error('Search Console sync is missing Google or Cloudflare configuration');
}

const now = new Date();
const report = await fetchSearchConsoleReport('sc-domain:agapay.app', googleToken, now);
const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/d1/database/${encodeURIComponent(database)}/query`;
const response = await fetch(endpoint, {
  method: 'POST',
  headers: { Authorization: `Bearer ${cloudflareToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    sql: `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          WHERE excluded.updated_at >= app_settings.updated_at`,
    params: [SEARCH_CONSOLE_REPORT_KEY, JSON.stringify(report), now.toISOString()],
  }),
  redirect: 'error',
  signal: AbortSignal.timeout(10000),
});
if (!response.ok) throw new Error(`Publishing Search Console data to D1 returned HTTP ${response.status}`);
const result = await response.json();
if (!result.success || !result.result?.[0]?.success) throw new Error('D1 rejected the Search Console report');
console.log(`Saved Google Search Console data for ${report.startDate} through ${report.endDate}.`);
