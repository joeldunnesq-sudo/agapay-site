import type { DatabaseReadEnv } from './database-reads.js';
export interface FeatureRequestEnv extends DatabaseReadEnv {
  AGAPAY_REGISTRATIONS: Pick<KVNamespace, 'get' | 'put'>;
}
export interface FeatureRequestEntry {
  count?: unknown;
  firstRequestedAt?: string | null;
  lastRequestedAt?: string | null;
  requestors?: unknown;
  dismissedAt?: string | null;
}
interface FeatureRequestStore {
  version: number;
  features: Record<string, FeatureRequestEntry>;
}
interface FeatureRequestRow {
  feature_id: string;
  count?: unknown;
  first_requested_at?: string | null;
  last_requested_at?: string | null;
}
export interface FeatureRequestInput {
  parishId: string;
  featureId: string;
  donorEmail: string;
}

import { d1, d1All, d1First, d1GetSetting, d1Run, d1SetSetting, sha256Hex } from './core.js';

const FEATURE_REQUEST_PREFIX = 'parish-feature-requests:';

function featureRequestKey(parishId: string) {
  return `${FEATURE_REQUEST_PREFIX}${String(parishId || '')
    .trim()
    .toLowerCase()}`;
}

function isFeatureRequestRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFeatureRequestEntry(value: unknown): value is FeatureRequestEntry {
  if (!isFeatureRequestRecord(value)) return false;
  for (const field of ['firstRequestedAt', 'lastRequestedAt', 'dismissedAt']) {
    if (value[field] !== undefined && value[field] !== null && typeof value[field] !== 'string') return false;
  }
  // Preserve legacy numeric strings and omitted counts, but never coerce objects or non-finite values.
  if (value.count !== undefined && value.count !== null) {
    if (typeof value.count !== 'number' && typeof value.count !== 'string') return false;
    if (!Number.isFinite(Number(value.count))) return false;
  }
  return (
    value.requestors === undefined ||
    value.requestors === null ||
    (Array.isArray(value.requestors) && value.requestors.every((requestor: unknown) => typeof requestor === 'string'))
  );
}

async function readFeatureRequestStore(
  env: Partial<FeatureRequestEnv>,
  parishId: string,
  forWrite = false
): Promise<FeatureRequestStore> {
  const key = featureRequestKey(parishId);
  const raw = d1(env) ? await d1GetSetting(env, key) : await env.AGAPAY_REGISTRATIONS?.get(key);
  if (raw === null || raw === undefined) return { version: 1, features: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const record = isFeatureRequestRecord(parsed) ? parsed : null;
  const features = record?.features === undefined ? {} : record.features;
  const validContainer = record !== null && isFeatureRequestRecord(features);
  const entries = isFeatureRequestRecord(features) ? Object.entries(features) : [];
  const validEntries = entries.filter((entry): entry is [string, FeatureRequestEntry] =>
    isFeatureRequestEntry(entry[1])
  );
  // A projected read may omit a malformed entry. Never persist that projection and lose its raw data.
  if (forWrite && (!validContainer || validEntries.length !== entries.length)) {
    throw new Error('Feature request data requires review before updating');
  }
  return { ...record, version: 1, features: Object.fromEntries(validEntries) };
}

async function writeFeatureRequestStore(env: FeatureRequestEnv, parishId: string, store: FeatureRequestStore) {
  const key = featureRequestKey(parishId);
  const value = JSON.stringify(store);
  if (d1(env)) return d1SetSetting(env, key, value);
  return env.AGAPAY_REGISTRATIONS.put(key, value);
}

function publicFeatureRequest(featureId: string, entry: FeatureRequestEntry = {}) {
  return {
    featureId,
    count: Math.max(0, Number(entry.count || 0)),
    firstRequestedAt: entry.firstRequestedAt || '',
    lastRequestedAt: entry.lastRequestedAt || '',
  };
}

export async function recordParishFeatureRequest(
  env: FeatureRequestEnv,
  { parishId, featureId, donorEmail }: FeatureRequestInput
) {
  const donorHash = await sha256Hex(
    String(donorEmail || '')
      .trim()
      .toLowerCase()
  );
  const now = new Date().toISOString();

  if (d1(env)) {
    const result = await d1Run(
      env,
      `INSERT OR IGNORE INTO parish_feature_requests
         (parish_id, feature_id, donor_hash, created_at)
       VALUES (?, ?, ?, ?)`,
      parishId,
      featureId,
      donorHash,
      now
    );
    const duplicate = Number(result?.meta?.changes || 0) === 0;
    if (!duplicate) {
      await d1Run(
        env,
        'DELETE FROM parish_feature_request_dismissals WHERE parish_id = ? AND feature_id = ?',
        parishId,
        featureId
      );
    }
    const aggregate = await d1First<FeatureRequestRow>(
      env,
      `SELECT COUNT(*) AS count, MIN(created_at) AS first_requested_at, MAX(created_at) AS last_requested_at
       FROM parish_feature_requests WHERE parish_id = ? AND feature_id = ?`,
      parishId,
      featureId
    );
    return {
      duplicate,
      request: publicFeatureRequest(featureId, {
        count: aggregate?.count,
        firstRequestedAt: aggregate?.first_requested_at,
        lastRequestedAt: aggregate?.last_requested_at,
      }),
    };
  }

  const store = await readFeatureRequestStore(env, parishId, true);
  const current = Object.hasOwn(store.features, featureId) ? store.features[featureId] : {};
  const requestors = Array.isArray(current.requestors) ? current.requestors : [];
  const duplicate = requestors.includes(donorHash);

  if (!duplicate) {
    Object.defineProperty(store.features, featureId, {
      enumerable: true,
      configurable: true,
      writable: true,
      value: {
        ...current,
        count: Math.max(0, Number(current.count || 0)) + 1,
        requestors: [...requestors, donorHash].slice(-500),
        firstRequestedAt: current.firstRequestedAt || now,
        lastRequestedAt: now,
        dismissedAt: '',
      },
    });
    await writeFeatureRequestStore(env, parishId, store);
  }

  return {
    duplicate,
    request: publicFeatureRequest(
      featureId,
      Object.hasOwn(store.features, featureId) ? store.features[featureId] : current
    ),
  };
}

export async function hasParishFeatureRequest(
  env: Partial<FeatureRequestEnv>,
  { parishId, featureId, donorEmail }: FeatureRequestInput
) {
  const donorHash = await sha256Hex(
    String(donorEmail || '')
      .trim()
      .toLowerCase()
  );
  if (d1(env)) {
    return Boolean(
      await d1First(
        env,
        'SELECT 1 AS found FROM parish_feature_requests WHERE parish_id = ? AND feature_id = ? AND donor_hash = ? LIMIT 1',
        parishId,
        featureId,
        donorHash
      )
    );
  }
  const store = await readFeatureRequestStore(env, parishId);
  const entry = Object.hasOwn(store.features, featureId) ? store.features[featureId] : undefined;
  return Array.isArray(entry?.requestors) && entry.requestors.includes(donorHash);
}

export async function loadPendingParishFeatureRequests(env: FeatureRequestEnv, parishId: string) {
  if (d1(env)) {
    const rows = await d1All<FeatureRequestRow>(
      env,
      `SELECT r.feature_id, COUNT(*) AS count,
              MIN(r.created_at) AS first_requested_at,
              MAX(r.created_at) AS last_requested_at
       FROM parish_feature_requests r
       LEFT JOIN parish_feature_request_dismissals d
         ON d.parish_id = r.parish_id AND d.feature_id = r.feature_id
       WHERE r.parish_id = ? AND d.dismissed_at IS NULL
       GROUP BY r.feature_id`,
      parishId
    );
    return rows.map((row) =>
      publicFeatureRequest(row.feature_id, {
        count: row.count,
        firstRequestedAt: row.first_requested_at,
        lastRequestedAt: row.last_requested_at,
      })
    );
  }
  const store = await readFeatureRequestStore(env, parishId);
  return Object.entries(store.features)
    .filter(([, entry]) => Number(entry?.count || 0) > 0 && !entry?.dismissedAt)
    .map(([featureId, entry]) => publicFeatureRequest(featureId, entry));
}

export async function dismissParishFeatureRequest(env: FeatureRequestEnv, parishId: string, featureId: string) {
  if (d1(env)) {
    const existing = await d1First(
      env,
      'SELECT 1 AS found FROM parish_feature_requests WHERE parish_id = ? AND feature_id = ? LIMIT 1',
      parishId,
      featureId
    );
    if (!existing) return false;
    await d1Run(
      env,
      `INSERT INTO parish_feature_request_dismissals (parish_id, feature_id, dismissed_at)
       VALUES (?, ?, ?)
       ON CONFLICT(parish_id, feature_id) DO UPDATE SET dismissed_at = excluded.dismissed_at`,
      parishId,
      featureId,
      new Date().toISOString()
    );
    return true;
  }
  const store = await readFeatureRequestStore(env, parishId, true);
  const current = Object.hasOwn(store.features, featureId) ? store.features[featureId] : undefined;
  if (!current) return false;
  store.features[featureId] = { ...current, dismissedAt: new Date().toISOString() };
  await writeFeatureRequestStore(env, parishId, store);
  return true;
}
