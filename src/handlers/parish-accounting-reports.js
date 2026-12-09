// Generated from src/handlers/parish-accounting-reports.ts by npm run build:server. Do not edit.
import { assetRegister } from '../accounting/assets/service.js';
import { budgetVsActual, listBudgets } from '../accounting/budgets/service.js';
import { ledgerRegister } from '../accounting/index.js';
import { getAccountingSetupOverview } from '../accounting/setup/service.js';
import { getBearerToken, json, rateLimit, unauthorized } from '../lib/core.js';
import { accountingEnabledFor, accountingTierFor } from '../lib/entitlements.js';
import { resolveAccountingDatabaseForParish } from './accounting-ledger.js';
import { reportRequest } from './accounting-setup-reports.js';
import { findRegistrationByParishId, verifyParishDashboardBearer } from './parish.js';
const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'Authorization' };
const REPORT_PATHS = /* @__PURE__ */ new Set([
  '/setup',
  '/workspace-reference',
  '/general-ledger',
  '/assets',
  '/budgets',
]);
const BUDGET_VARIANCE = /^\/budgets\/([a-zA-Z0-9_-]+)\/variance$/;
const FINANCIAL_REPORT =
  /^\/reports\/(?:trial-balance|statement-of-activities|statement-of-financial-position|fund-activity|statement-of-cash-flows|statement-of-functional-expenses|net-asset-rollforward)$/;
const reply = (payload, status = 200) => json(payload, { status, headers: HEADERS });
async function handleParishAccountingReports(request, env, parishId, path) {
  if (request.method !== 'GET') return reply({ error: 'Report generation is read-only.' }, 405);
  const token = getBearerToken(request);
  if (!token) return unauthorized();
  const found = await findRegistrationByParishId(env, parishId);
  if (!found || !(await verifyParishDashboardBearer(found.registration, token))) return unauthorized();
  if (!accountingEnabledFor(found.registration))
    return reply({ error: 'Accounting is not included in this parish’s plan.' }, 403);
  const variance = path.match(BUDGET_VARIANCE);
  const financialReport = FINANCIAL_REPORT.test(path);
  if (!REPORT_PATHS.has(path) && !variance && !financialReport) return reply({ error: 'Report not found.' }, 404);
  const limited = await rateLimit(request, env, 'parish-accounting-reports', { limit: 240, windowSeconds: 300 });
  if (limited) return limited;
  const { entity, registry, db } = await resolveAccountingDatabaseForParish(env, parishId);
  if (
    !db ||
    entity?.entityStatus !== 'ready' ||
    entity.activationStatus !== 'active' ||
    registry?.provisioningStatus !== 'ready' ||
    registry.healthStatus !== 'healthy'
  ) {
    return reply({ error: 'Your Accounting books are not ready for reporting yet.' }, 409);
  }
  const actor = {
    id: found.key,
    type: 'parish_dashboard',
    capabilities: ['accounting.view', 'accounting.reports.view', 'budgets.view'],
  };
  const tier = accountingTierFor(found.registration);
  const url = new URL(request.url);
  try {
    if (financialReport) {
      return reply({ report: await reportRequest(path, url, db, actor) });
    }
    if (path === '/setup') {
      const { settings, currentFiscalYear } = await getAccountingSetupOverview(db, { actor, entitlementTier: tier });
      return reply({
        tier,
        overview: {
          currentFiscalYear,
          settings: settings && {
            baseCurrency: settings.baseCurrency,
            pledgeComparisonAccountId: settings.pledgeComparisonAccountId,
          },
        },
      });
    }
    if (path === '/workspace-reference') {
      const [accountQuery, fundQuery] = await Promise.all([
        db
          .prepare(
            `SELECT a.id,a.account_number AS accountNumber,a.name,t.category,a.is_active AS isActive
          FROM accounting_accounts a JOIN accounting_account_types t ON t.id=a.account_type_id
          WHERE a.is_posting_account=1 ORDER BY a.account_number`
          )
          .all(),
        db
          .prepare(
            `SELECT id,code,name,restriction_type AS restrictionType FROM accounting_funds
          WHERE is_active=1 AND archived_at IS NULL ORDER BY code`
          )
          .all(),
      ]);
      const accountCatalog = accountQuery.results || [];
      return reply({
        accounts: accountCatalog.filter((account) => account.isActive),
        accountCatalog,
        funds: fundQuery.results || [],
      });
    }
    if (path === '/assets') {
      return reply(
        await assetRegister(
          db,
          actor,
          url.searchParams.get('asOf') || /* @__PURE__ */ new Date().toISOString().slice(0, 10)
        )
      );
    }
    if (path === '/budgets' || variance) {
      if (tier !== 'advanced_operations') return reply({ error: 'Budget reports require Parish Accounting.' }, 403);
      const options = { actor, entitlementTier: 'parish' };
      const budgets = (
        await listBudgets(db, { ...options, fiscalYearId: url.searchParams.get('fiscalYearId') })
      ).filter((budget) => budget?.status === 'approved' || budget?.status === 'locked');
      if (!variance) {
        return reply({
          budgets: budgets.map((budget) => ({
            id: budget.id,
            fiscalYearId: budget.fiscalYearId,
            name: budget.name,
            status: budget.status,
            versionNumber: budget.versionNumber,
          })),
        });
      }
      const budgetId = variance[1];
      if (!budgets.some((budget) => budget?.id === budgetId))
        return reply({ error: 'Approved budget not found.' }, 404);
      return reply({
        report: await budgetVsActual(db, {
          ...options,
          budgetId,
          throughMonth: Number(url.searchParams.get('throughMonth') || 12),
        }),
      });
    }
    const rows = await ledgerRegister(db, {
      actor,
      dateFrom: url.searchParams.get('from') || '',
      dateTo: url.searchParams.get('to') || '',
    });
    return reply({ rows });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : 'Could not generate the report.' }, 422);
  }
}
export { handleParishAccountingReports };
