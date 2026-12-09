// Generated from src/reports/diocesan-statistical-totals.ts by npm run build:server. Do not edit.
const SACRAMENTS = ['baptism', 'chrismation', 'wedding', 'funeral'];
const FIELDS = [...SACRAMENTS, 'catechumensMade', 'people', 'households'];
function validateStatisticalTotals(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Provide additional annual counts as an object.');
  }
  const totals = {};
  for (const [field, value] of Object.entries(input)) {
    if (field !== 'baptismChrismation' && !FIELDS.includes(field)) throw new Error('Unknown annual count.');
    if (value === null || value === '') continue;
    const maximum = field === 'baptismChrismation' ? 2e6 : 1e6;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
      throw new Error(`Additional counts must be whole numbers between 0 and ${maximum.toLocaleString('en-US')}.`);
    }
    totals[field] = value;
  }
  if (totals.baptismChrismation !== void 0 && (totals.baptism !== void 0 || totals.chrismation !== void 0)) {
    throw new Error('Enter one combined Baptisms/Chrismations count.');
  }
  return totals;
}
async function saveStatisticalTotals(env, parishId, year, input) {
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
async function applyStatisticalTotals(env, parishId, report) {
  const row = await env.AGAPAY_DB.prepare(
    `
    SELECT totals_json FROM parish_diocesan_statistical_totals
    WHERE parish_id = ? AND reporting_year = ?
  `
  )
    .bind(parishId, report.year)
    .first();
  const manualAdditions = row ? validateStatisticalTotals(JSON.parse(row.totals_json)) : {};
  const automaticTotals = {};
  for (const field of FIELDS) {
    const section = SACRAMENTS.includes(field) ? report.sacraments : report.membership;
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
export { applyStatisticalTotals, saveStatisticalTotals, validateStatisticalTotals };
