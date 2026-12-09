export interface StatisticalTotalsEnvironment {
  AGAPAY_DB: D1Database;
}
export interface StatisticalReport {
  year: number;
  sacraments: {
    baptism: number;
    chrismation: number;
    wedding: number;
    funeral: number;
    total: number;
    [field: string]: unknown;
  };
  membership: { people: number; households: number; catechumensMade: number; [field: string]: unknown };
}
const SACRAMENTS = ['baptism', 'chrismation', 'wedding', 'funeral'];
const FIELDS = [...SACRAMENTS, 'catechumensMade', 'people', 'households'];

export function validateStatisticalTotals(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Provide additional annual counts as an object.');
  }
  const totals: Record<string, number> = {};
  for (const [field, value] of Object.entries(input)) {
    if (field !== 'baptismChrismation' && !FIELDS.includes(field)) throw new Error('Unknown annual count.');
    if (value === null || value === '') continue;
    const maximum = field === 'baptismChrismation' ? 2_000_000 : 1_000_000;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
      throw new Error(`Additional counts must be whole numbers between 0 and ${maximum.toLocaleString('en-US')}.`);
    }
    totals[field] = value;
  }
  if (totals.baptismChrismation !== undefined && (totals.baptism !== undefined || totals.chrismation !== undefined)) {
    throw new Error('Enter one combined Baptisms/Chrismations count.');
  }
  return totals;
}

export async function saveStatisticalTotals(
  env: StatisticalTotalsEnvironment,
  parishId: string,
  year: number,
  input: unknown
) {
  const totals = validateStatisticalTotals(input);
  await env.AGAPAY_DB.prepare(
    `
    INSERT INTO parish_diocesan_statistical_totals (parish_id, reporting_year, totals_json)
    VALUES (?, ?, ?)
    ON CONFLICT(parish_id, reporting_year) DO UPDATE SET
      totals_json = excluded.totals_json, updated_at = datetime('now')
  `
  )
    .bind(parishId, year, JSON.stringify(totals))
    .run();
  return totals;
}

export async function applyStatisticalTotals<TReport extends StatisticalReport>(
  env: StatisticalTotalsEnvironment,
  parishId: string,
  report: TReport
) {
  const row = await env.AGAPAY_DB.prepare(
    `
    SELECT totals_json FROM parish_diocesan_statistical_totals
    WHERE parish_id = ? AND reporting_year = ?
  `
  )
    .bind(parishId, report.year)
    .first<{ totals_json: string }>();
  const manualAdditions = row ? validateStatisticalTotals(JSON.parse(row.totals_json)) : {};
  const automaticTotals: Record<string, number> = {};
  for (const field of FIELDS) {
    const section = (SACRAMENTS.includes(field) ? report.sacraments : report.membership) as Record<string, number>;
    automaticTotals[field] = section[field];
    if (Object.hasOwn(manualAdditions, field)) section[field] += manualAdditions[field];
  }
  automaticTotals.baptismChrismation = automaticTotals.baptism + automaticTotals.chrismation;
  const baptismChrismation =
    report.sacraments.baptism + report.sacraments.chrismation + (manualAdditions.baptismChrismation ?? 0);
  const total = baptismChrismation + report.sacraments.wedding + report.sacraments.funeral;
  return {
    ...report,
    sacraments: { ...report.sacraments, baptismChrismation, total },
    automaticTotals,
    manualAdditions,
  };
}
