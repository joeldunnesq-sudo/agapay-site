import type { StewardshipEnvironment } from './stewardship-composition-contracts.js';

// src/handlers/stewardship.js
// AGAPAY Stewardship module — Parish-tier annual meeting packet builder.
// All routes live under /parish/stewardship/*.
// Parish auth is already verified by requireAdmin / requireParish helpers in parish.js
// before these handlers are called.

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
export async function handleAdminGrantStewardshipComp(request: Request, env: StewardshipEnvironment) {
  if (!(await requireAdmin(request, env))) return unauthorized();
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
  return json(
    { error: 'Separate Stewardship grants are retired. Feature access follows the parish’s current plan.' },
    { status: 410 }
  );
}

// GET /api/admin/stewardship/comp-status
// Returns how many of the 20 founding free-year grants have been claimed,
// for the admin dashboard.
export async function handleAdminStewardshipCompStatus(request: Request, env: StewardshipEnvironment) {
  if (!(await requireAdmin(request, env))) return unauthorized();
  if (!hasProductionStore(env)) return missingProductionStoreResponse();
  const currentCountRaw = await env.AGAPAY_REGISTRATIONS!.get(STEWARDSHIP_COMP_PROMO_KV_KEY);
  const claimed = parseInt(currentCountRaw || '0', 10) || 0;
  return json({
    code: STEWARDSHIP_COMP_PROMO_CODE,
    limit: STEWARDSHIP_COMP_PROMO_LIMIT,
    claimed,
    remaining: Math.max(0, STEWARDSHIP_COMP_PROMO_LIMIT - claimed),
  });
}

export async function handleParishStewardshipSubscribe(
  request: Request,
  env: StewardshipEnvironment,
  parishId: string
) {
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

export async function handleParishStewardshipBillingPortal(
  request: Request,
  env: StewardshipEnvironment,
  parishId: string
) {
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

// POST /parish/stewardship/subscribe
export async function handleStewardshipSubscribe(request: Request, env: StewardshipEnvironment) {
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

export async function handleStewardshipBilling(_request: Request, env: StewardshipEnvironment) {
  return Response.redirect(absoluteWebsiteUrl(env.AGAPAY_PUBLIC_URL) + PARISH_BILLING_SETTINGS_PATH, 303);
}

export const handleStewardshipBillingPortal = handleStewardshipBilling;
