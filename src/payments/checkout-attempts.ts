import { sha256Hex } from '../lib/core.js';

export const checkoutAttemptKeyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export interface CheckoutAttempt {
  request_hash: string;
  created_at: number;
  customer_id: string | null;
  checkout_session_id: string | null;
}

// Stripe can prune its idempotency keys after 24 hours. Leave a margin for
// in-flight requests and retain the local record so an old key stays closed.
export const checkoutAttemptLifetimeMs = 23 * 60 * 60 * 1000;

export async function reserveCheckoutAttempt(
  db: D1Database,
  id: string,
  parishId: string,
  stripeAccountId: string,
  form: URLSearchParams
) {
  const canonical = new URLSearchParams(form);
  canonical.sort();
  const hash = await sha256Hex(JSON.stringify([parishId, stripeAccountId, canonical.toString()]));
  const row = await db
    .prepare(
      `INSERT INTO giving_checkout_attempts(id, parish_id, request_hash, created_at)
       VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET id=excluded.id
       RETURNING request_hash, created_at, customer_id, checkout_session_id`
    )
    .bind(id, parishId, hash, Date.now())
    .first<CheckoutAttempt>();
  if (!row) throw new Error('Unable to reserve giving checkout.');
  return row.request_hash === hash ? row : null;
}

export async function pinCheckoutCustomer(db: D1Database, attemptId: string, customerId: string) {
  const pinned = await db
    .prepare(
      `UPDATE giving_checkout_attempts SET customer_id=COALESCE(customer_id, ?)
       WHERE id=? RETURNING customer_id`
    )
    .bind(customerId, attemptId)
    .first<{ customer_id: string }>();
  if (!pinned?.customer_id) throw new Error('Unable to save giving checkout customer.');
  return pinned.customer_id;
}

export async function saveCheckoutSession(db: D1Database, attemptId: string, sessionId: string) {
  const row = await db
    .prepare(
      `UPDATE giving_checkout_attempts SET checkout_session_id=COALESCE(checkout_session_id, ?)
       WHERE id=? RETURNING checkout_session_id`
    )
    .bind(sessionId, attemptId)
    .first<{ checkout_session_id: string }>();
  if (row?.checkout_session_id !== sessionId) throw new Error('Unable to confirm the giving checkout session.');
}
