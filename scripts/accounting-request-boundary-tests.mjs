import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Execute the real HTTP dispatchers with authentication and service I/O isolated.
// Malicious JSON must never replace server-owned context at the service boundary.
const actor = { id: 'authenticated-treasurer', capabilities: ['accounting.journals.create'] };
const captured = [];
const service = async (options) => {
  captured.push(options);
  return {};
};
const dbService = async (_db, options) => service(options);
const context = async () => ({ actor, db: {}, tier: 'advanced_operations' });
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
function load(file, name, dependencies) {
  const source = readFileSync(new URL(`../src/handlers/${file}`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const node = ast.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert.ok(node, name);
  const dispatcher = node.getText(ast).replace('export async function', 'async function');
  return new Function(...Object.keys(dependencies), `${dispatcher}\nreturn ${name};`)(...Object.values(dependencies));
}
const ledger = load('accounting-ledger.js', 'handleAccountingLedger', {
  accountingContext: context,
  reply,
  recordSimpleDeposit: dbService,
  recordSplitDeposit: dbService,
  recordInKindGift: dbService,
  createJournalDraft: dbService,
  updateJournalDraft: dbService,
  postJournalEntry: dbService,
});
const hostile = {
  actor: { id: 'forged', capabilities: ['*'] },
  journalEntryId: 'other-journal',
  entitlementTier: 'parish',
  additionalStatements: [{ sql: 'untrusted' }],
  preFinalizationStatements: [{ sql: 'untrusted-before' }],
  expectedVersion: 1,
  idempotencyKey: 'post-1234',
  requestHash: 'hash',
};
const request = (path, method = 'POST', body = hostile) =>
  new Request(`https://agapay.app/api/parish/dashboard/parish-a/accounting${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
for (const [path, method] of [
  ['/simple/deposits', 'POST'],
  ['/simple/split-deposits', 'POST'],
  ['/simple/in-kind-gifts', 'POST'],
  ['/journals', 'POST'],
  ['/journals/url-journal', 'PATCH'],
  ['/journals/url-journal/post', 'POST'],
]) {
  const response = await ledger(request(path, method), {}, 'parish-a');
  assert.equal(response.status < 300, true, await response.text());
  const options = captured.at(-1);
  assert.equal(options.actor, actor);
  if (path.includes('url-journal')) assert.equal(options.journalEntryId, 'url-journal');
  if (path.endsWith('/post')) {
    assert.equal(options.additionalStatements, undefined);
    assert.equal(options.preFinalizationStatements, undefined);
  }
}
const close = load('accounting-close.js', 'handleAccountingClose', {
  accountingContext: context,
  reply,
  required: () => 'accounting.close.create',
  tierOf: () => 'mission',
  createCloseSession: dbService,
});
assert.equal((await close(request('/close/sessions'), {}, 'parish-a')).status, 201);
assert.equal(captured.at(-1).actor, actor);
assert.equal(captured.at(-1).entitlementTier, 'mission');
const banking = load('accounting-reconciliation-commerce.js', 'handleAccountingReconciliationCommerce', {
  accountingContext: context,
  reply,
  capability: () => 'accounting.view',
  serviceTier: () => 'mission',
  previewBankCsv: service,
  confirmReconciliationMatch: dbService,
  previewIntegrationBackfill: dbService,
});
for (const path of [
  '/bank/imports/preview',
  '/bank/reconciliations/url-reconciliation/matches',
  '/integrations/give-stripe/backfill-preview',
]) {
  const response = await banking(
    request(path, 'POST', { ...hostile, reconciliationId: 'other-reconciliation' }),
    {},
    'parish-a'
  );
  assert.equal(response.status, 200, await response.text());
  assert.equal(captured.at(-1).actor, actor);
  assert.equal(captured.at(-1).entitlementTier, 'mission');
  if (path.endsWith('/matches')) assert.equal(captured.at(-1).reconciliationId, 'url-reconciliation');
}
console.log(
  'PASS - hostile request bodies cannot replace authenticated actors, service tiers, URL IDs, or posting transaction statements'
);

let backfillArguments;
const stripeRegistration = { stripeAccountId: 'acct_authorized' };
const bankingCapability = load('accounting-reconciliation-commerce.js', 'capability', {});
const historicalPayouts = load('accounting-reconciliation-commerce.js', 'handleAccountingReconciliationCommerce', {
  accountingContext: async (_request, _env, parishId, required) => {
    assert.equal(parishId, 'parish-a');
    assert.equal(required, 'accounting.integrations.backfill');
    return { ...(await context()), registration: stripeRegistration };
  },
  reply,
  capability: bankingCapability,
  serviceTier: () => 'mission',
  rateLimitByKey: async (_request, _env, _bucket, parishId) => assert.equal(parishId, 'parish-a'),
  prepareReconciliationReport: async (...args) => {
    backfillArguments = args;
    return reply({ complete: true });
  },
});
const backfillPath = '/integrations/give-stripe/gift-payout-backfill';
const backfillEnv = {};
const backfillReply = await historicalPayouts(
  request(backfillPath, 'POST', { month: '2026-07', parishId: 'parish-b', stripeAccountId: 'acct_other' }),
  backfillEnv,
  'parish-a'
);
assert.equal(backfillReply.status, 200);
assert.deepEqual(backfillArguments, [
  backfillEnv,
  'parish-a',
  stripeRegistration,
  new URLSearchParams({ month: '2026-07' }),
  'gift-payout-backfill',
]);
assert.equal(
  (await historicalPayouts(request(backfillPath, 'POST', { month: {} }), backfillEnv, 'parish-a')).status,
  422
);

let periodCapability;
const setup = load('accounting-setup-reports.js', 'handleAccountingSetupReports', {
  accountingContext: async (...args) => {
    periodCapability = args[3];
    return context();
  },
  reply,
  openAccountingPeriod: dbService,
});
const periodResponse = await setup(
  request('/periods/open', 'POST', { ...hostile, periodId: 'period_fixture' }),
  {},
  'parish-a'
);
assert.equal(periodResponse.status, 200, await periodResponse.text());
assert.equal(periodCapability, 'accounting.configure');
assert.equal(captured.at(-1).actor, actor);
assert.equal(captured.at(-1).periodId, 'period_fixture');
console.log('PASS - opening a period requires the server-selected configuration capability and authenticated actor');

const readinessCalls = [];
const positional = async (...args) => {
  readinessCalls.push(args);
  return {};
};
const readiness = load('accounting-readiness.js', 'handleAccountingReadiness', {
  accountingContext: context,
  reply,
  saveDimension: positional,
  classifyJournalLine: positional,
  allocateDimensionBudget: positional,
  saveReportPackage: positional,
  generateReportPackage: positional,
});
for (const [path, method] of [
  ['/dimensions', 'POST'],
  ['/dimensions/transactions/url-line', 'PATCH'],
  ['/dimensions/budgets/url-budget/lines/url-line', 'POST'],
  ['/report-packages', 'POST'],
  ['/report-packages/url-package/generate', 'POST'],
]) {
  const response = await readiness(
    request(path, method, {
      ...hostile,
      lineId: 'forged',
      budgetId: 'selected-budget',
      packageId: 'forged',
      allocations: [],
      reportIds: ['activities'],
    }),
    {},
    'parish-a'
  );
  assert.equal(response.status, 200, await response.text());
  const args = readinessCalls.at(-1);
  assert.equal(args[1], actor);
  const input = args.at(-1);
  for (const key of ['actor', 'entitlementTier', 'additionalStatements', 'preFinalizationStatements'])
    assert.equal(input[key], undefined);
  if (path.includes('/transactions/')) assert.equal(args[2], 'url-line');
  if (path.includes('/budgets/')) {
    assert.equal(args[2], 'advanced_operations');
    assert.equal(args[3], 'url-budget');
    assert.equal(args[4], 'url-line');
  }
  if (path.endsWith('/generate')) {
    assert.equal(args[2], 'advanced_operations');
    assert.equal(args[3], 'url-package');
  }
}
console.log(
  'PASS - reporting metadata and council packages preserve authenticated actor, server tier and URL identities'
);

const reviewCalls = [];
const onboarding = load('accounting-setup-reports.js', 'handleAccountingSetupReports', {
  accountingContext: context,
  reply,
  saveOnboardingReview: async (...args) => {
    reviewCalls.push(args);
    return {};
  },
  accountingOnboardingJourney: async () => ({}),
});
const reviewResponse = await onboarding(
  request('/onboarding/reviews/fiscal', 'POST', {
    ...hostile,
    taskId: 'funds',
    choice: 'reviewed',
    note: 'Synthetic review',
    evidenceHash: 'hash',
  }),
  {},
  'parish-a'
);
assert.equal(reviewResponse.status, 200);
const reviewArgs = reviewCalls[0];
assert.equal(reviewArgs[1], actor);
assert.equal(reviewArgs[2], 'fiscal');
assert.equal(reviewArgs[3].actor, undefined);
assert.equal(reviewArgs[3].additionalStatements, undefined);
console.log('PASS guided setup binds the server actor and URL task and ignores privileged request fields');
