import type { FeeCoverageBackfillOptions } from '../accounting/integrations/fee-coverage.js';
import type { AccountingHttpDatabase, AccountingHttpError } from './accounting-http-contracts.js';
import {
  findStripePayoutLedgerAlerts,
  getIntegrationSettings,
  processAccountingSourceEvent,
} from '../accounting/integrations/service.js';
import { givingFeeCoverageBackfill } from '../accounting/integrations/fee-coverage.js';
import { json, rateLimitByKey } from '../lib/core.js';
import { prepareReconciliationReport } from './parish-reconciliation-shared.js';
import type { ReconciliationRegistration } from './reconciliation-contracts.js';
import { parishReportingTimezone } from '../lib/fund-reporting.js';
import type { StripeRequestEnv } from '../lib/stripe-connect.js';
import { listStripePayoutsForPeriod, reconciliationPeriod } from './parish-reconciliation.js';
import { listBankTransfers, recordBankTransfer } from '../accounting/ledger/service.js';
import {
  listCommercePostings,
  processCommerceSourceEvent,
  updateCommercePostingMapping,
} from '../accounting/commerce/service.js';
import {
  commitBankImport,
  commerceOverview,
  commerceReportCsv,
  completeReconciliation,
  configureCommerceItem,
  confirmReconciliationMatch,
  createBankAccount,
  createReconciliation,
  eligibleLedgerItems,
  integrationOverview,
  listBankAccounts,
  postReconciliationAdjustment,
  previewBankCsv,
  previewCommerceBackfill,
  previewIntegrationBackfill,
  reconciliationCsv,
  reopenReconciliation,
  salesTaxLiabilityReport,
  stripeClearingValidation,
  suggestMatches,
  updateBankAccount,
  updateIntegrationSettings,
  validateReconciliation,
} from '../accounting/index.js';
import { accountingContext } from './accounting-ledger.js';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'Authorization' };
const reply = (payload: unknown, status: number = 200) => json(payload, { status, headers: HEADERS });
const serviceTier = (tier: unknown) => (tier === 'advanced_operations' ? 'parish' : 'mission');
const today = () => new Date().toISOString().slice(0, 10);
const yearStart = () => `${new Date().getUTCFullYear()}-01-01`;
const rows = async (db: AccountingHttpDatabase, sql: string, ...params: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...params)
      .all()
  ).results || [];

function capability(path: string, method: string) {
  if (path.startsWith('/integrations/service-invoices/') && method !== 'GET') return 'accounting.integrations.review';
  if (path.startsWith('/bank/accounts'))
    return method === 'GET' ? 'accounting.bank_accounts.view' : 'accounting.bank_accounts.manage';
  if (path === '/bank/transfers')
    return method === 'GET' ? 'accounting.bank_accounts.view' : 'accounting.journals.post';
  if (path.startsWith('/bank/imports')) return 'accounting.bank_imports.manage';
  if (path.endsWith('/complete')) return 'accounting.reconciliation.complete';
  if (path.endsWith('/reopen')) return 'accounting.reconciliation.reopen';
  if (path.endsWith('/adjustments')) return 'accounting.reconciliation.adjust';
  if (path.endsWith('/matches')) return 'accounting.reconciliation.match';
  if (path === '/bank/reconciliations' && method === 'POST') return 'accounting.reconciliation.create';
  if (path.startsWith('/bank/')) return 'accounting.reconciliation.view';
  if (path.includes('/settings') && method !== 'GET') return 'accounting.integrations.configure';
  if (path.startsWith('/integrations'))
    return path.includes('backfill') ? 'accounting.integrations.backfill' : 'accounting.integrations.view';
  if (path === '/commerce/items') return 'accounting.commerce.configure';
  if (path === '/commerce/postings') return 'accounting.commerce.view';
  if (path.startsWith('/commerce/postings/'))
    return path.endsWith('/mapping') ? 'accounting.commerce.configure' : 'accounting.commerce.review';
  if (path === '/commerce/backfill-preview') return 'accounting.commerce.backfill';
  return 'accounting.commerce.reports.view';
}

export async function handleAccountingReconciliationCommerce(
  request: Request,
  env: Partial<Env> & StripeRequestEnv,
  parishId: string
) {
  const url = new URL(request.url),
    base = `/api/parish/dashboard/${encodeURIComponent(parishId)}/accounting`;
  if (!url.pathname.startsWith(base)) return null;
  let path = url.pathname.slice(base.length),
    csv = false;
  if (path.endsWith('.csv')) {
    csv = true;
    path = path.slice(0, -4);
  }
  if (!path.startsWith('/bank') && !path.startsWith('/integrations') && !path.startsWith('/commerce')) return null;
  try {
    const ctx = await accountingContext(request, env, parishId, capability(path, request.method));
    if (!ctx) return reply({ error: 'Unauthorized' }, 401);
    if (ctx.error) return ctx.error;
    const invoiceMatch = path.match(/^\/integrations\/service-invoices\/([^/]+)\/post$/);
    if (request.method === 'POST' && invoiceMatch) {
      const sourceId = decodeURIComponent(invoiceMatch[1]);
      const source = await ctx.db
        .prepare(
          "SELECT id FROM accounting_integration_source_events WHERE id=? AND source_type='agapay_subscription_paid'"
        )
        .bind(sourceId)
        .first();
      if (!source) return reply({ error: 'Invoice not found' }, 404);
      const result = await processAccountingSourceEvent(ctx.db, {
        actor: ctx.actor,
        entitlementTier: serviceTier(ctx.tier),
        sourceEventId: sourceId,
        approve: true,
      });
      return reply(
        { ok: result!.status === 'posted', invoice: result, message: result!.exceptionMessage },
        result!.status === 'posted' ? 200 : 409
      );
    }
    const tier = serviceTier(ctx.tier),
      body = request.method === 'GET' ? {} : ((await request.json().catch(() => ({}))) as Record<string, unknown>);
    if (request.method === 'GET' && path === '/bank/transfers')
      return reply(await listBankTransfers(ctx.db, ctx.actor, Number(url.searchParams.get('offset') || 0)));
    if (request.method === 'POST' && path === '/bank/transfers')
      return reply({ ok: true, entry: await recordBankTransfer(ctx.db, { actor: ctx.actor, input: body }) }, 201);
    if (request.method === 'GET' && path === '/bank/accounts')
      return reply({ ok: true, accounts: await listBankAccounts(ctx.db, { actor: ctx.actor, entitlementTier: tier }) });
    if (request.method === 'POST' && path === '/bank/accounts')
      return reply(
        {
          ok: true,
          account: await createBankAccount(ctx.db, { actor: ctx.actor, entitlementTier: tier, input: body }),
        },
        201
      );
    const bankAccount = path.match(/^\/bank\/accounts\/([^/]+)$/);
    if (request.method === 'PATCH' && bankAccount)
      return reply({
        ok: true,
        account: await updateBankAccount(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          bankAccountId: decodeURIComponent(bankAccount[1]),
          expectedVersion: body.expectedVersion,
          patch: body.patch || {},
        }),
      });
    if (request.method === 'POST' && path === '/bank/imports/preview')
      return reply({ ok: true, preview: await previewBankCsv({ ...body, actor: ctx.actor, entitlementTier: tier }) });
    if (request.method === 'POST' && path === '/bank/imports/commit')
      return reply({
        ok: true,
        result: await commitBankImport(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          bankAccountId: body.bankAccountId,
          preview: body.preview,
        }),
      });
    if (request.method === 'GET' && path === '/bank/reconciliations' && url.searchParams.get('summary') === '1') {
      if (
        !ctx.actor.capabilities.some((item) =>
          [
            'accounting.reconciliation.match',
            'accounting.reconciliation.adjust',
            'accounting.reconciliation.complete',
          ].includes(item)
        )
      )
        return reply({ exceptions: 0 });
      const [result] = await rows(
        ctx.db,
        `SELECT COUNT(*) AS exceptions FROM accounting_reconciliation_sessions s
        WHERE s.status IN ('in_progress','reopened') AND (s.difference != 0 OR EXISTS (
          SELECT 1 FROM accounting_bank_transactions t WHERE t.bank_account_id = s.bank_account_id
            AND t.status = 'imported' AND t.unmatched_amount > 0
            AND t.posted_date BETWEEN s.statement_start_date AND s.statement_end_date
        ))`
      );
      return reply({ exceptions: result.exceptions });
    }
    if (request.method === 'GET' && path === '/bank/reconciliations')
      return reply({
        ok: true,
        sessions: await rows(
          ctx.db,
          `SELECT s.id,s.bank_account_id bankAccountId,b.name bankAccountName,s.statement_start_date startDate,s.statement_end_date endDate,s.statement_beginning_balance beginningBalance,s.statement_ending_balance endingBalance,s.difference,s.status,s.version FROM accounting_reconciliation_sessions s JOIN accounting_bank_accounts b ON b.id=s.bank_account_id ORDER BY s.statement_end_date DESC`
        ),
      });
    if (request.method === 'POST' && path === '/bank/reconciliations')
      return reply(
        {
          ok: true,
          reconciliation: await createReconciliation(ctx.db, { actor: ctx.actor, entitlementTier: tier, input: body }),
        },
        201
      );
    const match = path.match(
      /^\/bank\/reconciliations\/([^/]+)(?:\/(suggestions|matches|complete|reopen|eligible-items|adjustments))?$/
    );
    if (match) {
      const reconciliationId = decodeURIComponent(match[1]),
        action = match[2];
      if (request.method === 'GET' && action === 'suggestions' && url.searchParams.get('review') === '1') {
        const review = await suggestMatches(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          reconciliationId,
          includeReview: true,
        });
        return reply({ ok: true, ...(review as Record<string, unknown>) });
      }
      if (request.method === 'GET' && action === 'suggestions')
        return reply({
          ok: true,
          suggestions: await suggestMatches(ctx.db, { actor: ctx.actor, entitlementTier: tier, reconciliationId }),
        });
      if (request.method === 'POST' && action === 'matches')
        return reply({
          ok: true,
          reconciliation: await confirmReconciliationMatch(ctx.db, {
            ...body,
            actor: ctx.actor,
            entitlementTier: tier,
            reconciliationId,
          }),
        });
      if (request.method === 'POST' && action === 'complete')
        return reply({
          ok: true,
          reconciliation: await completeReconciliation(ctx.db, {
            actor: ctx.actor,
            entitlementTier: tier,
            reconciliationId,
            expectedVersion: body.expectedVersion,
          }),
        });
      if (request.method === 'POST' && action === 'reopen')
        return reply({
          ok: true,
          reconciliation: await reopenReconciliation(ctx.db, {
            actor: ctx.actor,
            entitlementTier: tier,
            reconciliationId,
            expectedVersion: body.expectedVersion,
            reason: body.reason,
          }),
        });
      if (request.method === 'GET' && action === 'eligible-items')
        return reply({
          ok: true,
          items: await eligibleLedgerItems(ctx.db, { actor: ctx.actor, entitlementTier: tier, reconciliationId }),
        });
      if (request.method === 'POST' && action === 'adjustments')
        return reply(
          {
            ok: true,
            adjustment: await postReconciliationAdjustment(ctx.db, {
              actor: ctx.actor,
              entitlementTier: tier,
              reconciliationId,
              date: body.date,
              description: body.description,
              amount: body.amount,
              direction: body.direction,
              offsetAccountId: body.offsetAccountId,
              fundId: body.fundId,
              reason: body.reason,
              idempotencyKey: body.idempotencyKey,
            }),
          },
          201
        );
      if (request.method === 'GET' && !action) {
        const summary = await validateReconciliation(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          reconciliationId,
        });
        if (csv)
          return new Response(reconciliationCsv(summary), {
            headers: {
              ...HEADERS,
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename=agapay-bank-reconciliation.csv',
            },
          });
        return reply({ ok: true, reconciliation: summary });
      }
    }
    if (request.method === 'GET' && path === '/integrations/give-stripe/settings')
      return reply({
        ok: true,
        settings: await getIntegrationSettings(ctx.db, { actor: ctx.actor, entitlementTier: tier }),
      });
    if (request.method === 'PATCH' && path === '/integrations/give-stripe/settings')
      return reply({
        ok: true,
        settings: await updateIntegrationSettings(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          expectedVersion: body.expectedVersion,
          patch: body.patch,
        }),
      });
    if (request.method === 'GET' && path === '/integrations/give-stripe/overview')
      return reply({
        ok: true,
        overview: await integrationOverview(ctx.db, { actor: ctx.actor, entitlementTier: tier }),
      });
    if (request.method === 'GET' && path === '/integrations/give-stripe/clearing')
      return reply({
        ok: true,
        clearing: await stripeClearingValidation(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          startDate: url.searchParams.get('startDate') || yearStart(),
          endDate: url.searchParams.get('endDate') || today(),
        }),
      });
    if (request.method === 'GET' && path === '/integrations/give-stripe/payout-alerts') {
      const settings = await getIntegrationSettings(ctx.db, { actor: ctx.actor, entitlementTier: tier });
      const stripeAccountId = ctx.registration.stripeAccountId;
      if (typeof stripeAccountId !== 'string' || !stripeAccountId || !settings?.stripePostingEnabled) {
        return reply({ available: false, reason: 'Connect Stripe and enable Stripe posting to check payouts.' });
      }
      const timezone = ctx.registration.timezone;
      const period = reconciliationPeriod(
        url.searchParams.get('month'),
        new Date(),
        parishReportingTimezone({ timezone: typeof timezone === 'string' ? timezone : undefined })
      );
      // Keep below D1's statement binding limit and identify incomplete results.
      const payouts = await listStripePayoutsForPeriod(env, stripeAccountId, period, 75);
      if (!payouts.ok) return reply({ error: 'Could not verify payouts with Stripe. Try again.' }, 502);
      const report = await findStripePayoutLedgerAlerts(ctx.db, payouts.body.data || []);
      return reply({ available: true, month: period.month, complete: !payouts.body.truncated, ...report });
    }
    if (request.method === 'POST' && path === '/integrations/give-stripe/fee-coverage-backfill')
      return reply({
        ok: true,
        feeCoverage: await givingFeeCoverageBackfill(env, ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          parishId,
          year: body.year as FeeCoverageBackfillOptions['year'],
          afterId: body.afterId as string | undefined,
          apply: body.apply === true,
          expectedAdditions: body.expectedAdditions as FeeCoverageBackfillOptions['expectedAdditions'],
        }),
      });
    if (request.method === 'POST' && path === '/integrations/give-stripe/gift-payout-backfill') {
      if (typeof body?.month !== 'string' || !body.month)
        return reply({ error: 'Choose a completed payout month.' }, 422);
      const limited = await rateLimitByKey(request, env, 'gift-payout-backfill', parishId, {
        limit: 24,
        windowSeconds: 300,
      });
      if (limited) return limited;
      try {
        return await prepareReconciliationReport(
          env,
          parishId,
          ctx.registration as ReconciliationRegistration,
          new URLSearchParams({ month: body.month }),
          'gift-payout-backfill'
        );
      } catch {
        return reply(
          { error: 'The payout month could not be saved. Resume when Stripe and giving records are available.' },
          503
        );
      }
    }
    if (request.method === 'POST' && path === '/integrations/give-stripe/backfill-preview')
      return reply({
        ok: true,
        preview: await previewIntegrationBackfill(ctx.db, { ...body, actor: ctx.actor, entitlementTier: tier }),
      });
    if (request.method === 'GET' && path === '/commerce/overview')
      return reply({
        ok: true,
        overview: await commerceOverview(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          startDate: url.searchParams.get('startDate') || yearStart(),
          endDate: url.searchParams.get('endDate') || today(),
        }),
      });
    if (request.method === 'GET' && path === '/commerce/postings') {
      const channel = url.searchParams.get('channel') || '';
      const status = url.searchParams.get('status') || 'review';
      const offset = Number(url.searchParams.get('offset') || 0);
      if (
        !['', 'bookstore', 'events'].includes(channel) ||
        !['all', 'review', 'posted'].includes(status) ||
        !Number.isSafeInteger(offset) ||
        offset < 0
      )
        return reply({ error: 'Invalid Commerce filters.' }, 422);
      return reply(
        await listCommercePostings(ctx.db, { actor: ctx.actor, entitlementTier: tier, channel, status, offset })
      );
    }
    const commercePosting = path.match(/^\/commerce\/postings\/([^/]+)\/(mapping|preview|post)$/);
    if (request.method === 'POST' && commercePosting) {
      const sourceEventId = decodeURIComponent(commercePosting[1]);
      const options = { actor: ctx.actor, entitlementTier: tier, sourceEventId };
      if (commercePosting[2] === 'mapping') {
        const expectedVersion = Number(body.expectedVersion);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
          return reply({ error: 'Reload the Commerce item before saving its mapping.' }, 422);
        await updateCommercePostingMapping(ctx.db, {
          ...options,
          expectedVersion,
          listingId: String(body.listingId || ''),
          revenueAccountId: String(body.revenueAccountId || ''),
          fundId: String(body.fundId || ''),
        });
        return reply({ ok: true });
      }
      const approve = commercePosting[2] === 'post';
      const expectedProposalHash = approve ? String(body.proposalHash || '') : undefined;
      if (approve && !/^[a-f0-9]{64}$/.test(expectedProposalHash || ''))
        return reply({ error: 'Preview the current entry before posting.' }, 422);
      const source = await processCommerceSourceEvent(ctx.db, {
        ...options,
        approve,
        expectedProposalHash,
        reviewOnly: !approve,
      });
      const ok = source?.status === 'posted' || (!approve && source?.status === 'waiting_for_review');
      return reply({ ok, source, message: source?.exceptionMessage }, ok ? 200 : 409);
    }
    if (request.method === 'POST' && path === '/commerce/items')
      return reply(
        {
          ok: true,
          item: await configureCommerceItem(ctx.db, { actor: ctx.actor, entitlementTier: tier, input: body }),
        },
        201
      );
    if (request.method === 'POST' && path === '/commerce/backfill-preview')
      return reply({
        ok: true,
        preview: await previewCommerceBackfill(ctx.db, {
          actor: ctx.actor,
          entitlementTier: tier,
          startDate: body.startDate,
          endDate: body.endDate,
        }),
      });
    if (request.method === 'GET' && path === '/commerce/sales-tax') {
      const report = await salesTaxLiabilityReport(ctx.db, {
        actor: ctx.actor,
        entitlementTier: tier,
        startDate: url.searchParams.get('startDate') || yearStart(),
        endDate: url.searchParams.get('endDate') || today(),
      });
      if (csv)
        return new Response(commerceReportCsv(report), {
          headers: {
            ...HEADERS,
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename=agapay-commerce-sales-tax.csv',
          },
        });
      return reply({ ok: true, report });
    }
    return reply({ error: 'Not found' }, 404);
  } catch (error) {
    const conflict = Boolean((error as AccountingHttpError | null)?.details?.conflict);
    return reply(
      {
        error: conflict ? 'conflict' : 'accounting_request_failed',
        message: (error as AccountingHttpError | null)?.message || 'Accounting request failed.',
      },
      conflict ? 409 : 400
    );
  }
}
