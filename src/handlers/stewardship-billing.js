// Generated from src/handlers/stewardship-billing.ts by npm run build:server. Do not edit.
import { hasProductionStore, json, missingProductionStoreResponse, unauthorized } from '../lib/core.js';
import '../lib/entitlements.js';
import { absoluteWebsiteUrl } from './parish.js';
import { requireAdmin } from './admin.js';
import '../lib/core.js';
import { PARISH_BILLING_SETTINGS_PATH } from './stewardship-http.js';
import './stewardship-packet-presentation.js';
import './stewardship-financials.js';
import './stewardship-communications.js';
import {
  STEWARDSHIP_COMP_PROMO_CODE,
  STEWARDSHIP_COMP_PROMO_LIMIT,
  STEWARDSHIP_COMP_PROMO_KV_KEY,
} from './stewardship-shared.js';
import { requireParishContext, requireParishApiContext } from './stewardship-shared.js';
import './stewardship.js';
import './stewardship-meeting-api.js';
import './stewardship-meeting-pages.js';
import './stewardship-metrics-page.js';
import './stewardship-meeting-storage.js';
async function handleAdminGrantStewardshipComp(request, env) {
  if (!(await requireAdmin(request, env))) return unauthorized();
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  return json(
    { error: 'Separate Stewardship grants are retired. Feature access follows the parish’s current plan.' },
    { status: 410 }
  );
}
async function handleAdminStewardshipCompStatus(request, env) {
  if (!(await requireAdmin(request, env))) return unauthorized();
  if (!hasProductionStore(env)) return missingProductionStoreResponse();
  const currentCountRaw = await env.AGAPAY_REGISTRATIONS.get(STEWARDSHIP_COMP_PROMO_KV_KEY);
  const claimed = parseInt(currentCountRaw || '0', 10) || 0;
  return json({
    code: STEWARDSHIP_COMP_PROMO_CODE,
    limit: STEWARDSHIP_COMP_PROMO_LIMIT,
    claimed,
    remaining: Math.max(0, STEWARDSHIP_COMP_PROMO_LIMIT - claimed),
  });
}
async function handleParishStewardshipSubscribe(request, env, parishId) {
  const ctx = await requireParishApiContext(request, env, parishId);
  if (!ctx.ok) return ctx.response;
  return json(
    {
      error:
        'Separate Stewardship subscriptions have been retired. Stewardship Health is included in Give + and Parish. Choose a current plan in parish dashboard settings.',
      code: 'subscription_option_retired',
    },
    { status: 410 }
  );
}
async function handleParishStewardshipBillingPortal(request, env, parishId) {
  const ctx = await requireParishApiContext(request, env, parishId);
  if (!ctx.ok) return ctx.response;
  return json(
    {
      error: 'Manage the parish subscription in Plan & billing.',
      code: 'subscription_option_retired',
      settingsUrl: PARISH_BILLING_SETTINGS_PATH,
    },
    { status: 410 }
  );
}
async function handleStewardshipSubscribe(request, env) {
  const ctx = await requireParishContext(request, env);
  if (!ctx.ok) return ctx.response;
  return json(
    {
      error:
        'Separate Stewardship subscriptions have been retired. Stewardship Health is included in Give + and Parish. Choose a current plan in parish dashboard settings.',
      code: 'subscription_option_retired',
    },
    { status: 410 }
  );
}
async function handleStewardshipBilling(_request, env) {
  return Response.redirect(absoluteWebsiteUrl(env.AGAPAY_PUBLIC_URL) + PARISH_BILLING_SETTINGS_PATH, 303);
}
const handleStewardshipBillingPortal = handleStewardshipBilling;
export {
  handleAdminGrantStewardshipComp,
  handleAdminStewardshipCompStatus,
  handleParishStewardshipBillingPortal,
  handleParishStewardshipSubscribe,
  handleStewardshipBilling,
  handleStewardshipBillingPortal,
  handleStewardshipSubscribe,
};
