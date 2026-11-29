import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { appAssets, contentVersion, versionAppAssetReferences } from './lib/app-asset-versions.mjs';
import { parishStaticAssetVersions } from '../src/lib/parish-static-asset-versions.js';
import { serveParishStaticAsset } from '../src/lib/parish-static-assets.js';
import worker from '../src/worker.js';

assert.equal(contentVersion('a\r\nb\r\n'), contentVersion('a\nb\n'));
assert.notEqual(contentVersion('a'), contentVersion('b'));
const urls = new Map([['/donor/app.js', '/donor/app.js?v=abc123']]);
const html = `<script src="/donor/app.js?v=old" defer></script><script src='/donor/app.js'></script><a href="/donor/app.js?other=1&v=old#part"></a><script src="/other.js?v=old"></script>`;
const updated = versionAppAssetReferences(html, urls);
assert.equal(
  updated,
  `<script src="/donor/app.js?v=abc123" defer></script><script src='/donor/app.js?v=abc123'></script><a href="/donor/app.js?other=1&v=abc123#part"></a><script src="/other.js?v=old"></script>`
);
assert.equal(versionAppAssetReferences(updated, urls), updated, 'versioning is idempotent');
const serviceWorker = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const sandbox = { self: { location: { origin: 'https://agapay.test' } } };
const parsedWorker = ts.createSourceFile(
  'service-worker.js',
  serviceWorker,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS
);
const versionedAssetFunction = parsedWorker.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'isVersionedStaticAsset'
);
assert.ok(versionedAssetFunction, 'The Worker must define its versioned asset predicate');
vm.runInNewContext(versionedAssetFunction.getText(parsedWorker), sandbox);
for (const asset of appAssets) {
  assert.equal(
    sandbox.isVersionedStaticAsset({ method: 'GET' }, new URL(`${asset}?v=abc`, 'https://agapay.test')),
    true,
    `${asset} must retain PWA cache support`
  );
  assert.ok(
    headers.includes(`${asset}\n  Cache-Control: public, max-age=31536000, immutable`),
    `${asset} must have immutable caching`
  );
}
execFileSync(process.execPath, ['scripts/version-app-assets.mjs', '--check'], { stdio: 'inherit' });

const headerRules = readFileSync('public/_headers', 'utf8').split(/\r?\n(?=\/)/);
for (const path of ['/parish/*', '/myagapay/*']) {
  const rules = headerRules.filter((rule) => rule.split(/\r?\n/, 1)[0] === path);
  assert.equal(rules.length, 1, `Cloudflare keeps the last rule for ${path}`);
  assert.match(rules[0], /^  Cache-Control: no-store\r?$/m);
  assert.match(rules[0], /^  X-Robots-Tag: noindex, nofollow\r?$/m);
}

const origin = 'https://agapay.test';
const parishScript = '/parish/app.js';
const parishStyle = '/parish/style.css';
const validScript = `${parishScript}?v=${parishStaticAssetVersions[parishScript]}`;
const validStyle = `${parishStyle}?v=${parishStaticAssetVersions[parishStyle]}`;
const cacheControl = 'private, max-age=31536000, immutable';
const binding = (status = 200, type = 'text/javascript', extraHeaders = {}) => ({
  fetch: async () =>
    new Response(status === 304 ? null : 'asset', {
      status,
      headers: { 'Cache-Control': 'no-store', 'Content-Type': type, ...extraHeaders },
    }),
});
async function requestAsset(path, init, assetBinding) {
  const url = new URL(path, origin);
  return serveParishStaticAsset(new Request(url, init), url, assetBinding);
}
for (const [path, type] of [
  [validScript, 'application/javascript'],
  [validStyle, 'text/css'],
]) {
  const result = await requestAsset(path, {}, binding(200, type, { ETag: '"public-asset"' }));
  assert.equal(result.headers.get('Cache-Control'), cacheControl);
  assert.equal(result.headers.get('ETag'), '"public-asset"');
  assert.equal(await result.text(), 'asset');
}
assert.equal(
  (await requestAsset(validScript, { method: 'HEAD' }, binding())).headers.get('Cache-Control'),
  cacheControl
);
assert.equal((await requestAsset(validScript, {}, binding(304, ''))).headers.get('Cache-Control'), cacheControl);
for (const [path, init, assets] of [
  [parishScript, {}, binding()],
  [parishScript + '?v=old', {}, binding(200, 'text/javascript', { 'Cache-Control': 'public, max-age=0' })],
  [validScript + '&v=other', {}, binding()],
  [validScript + '&scope=admin', {}, binding()],
  [validScript, { headers: { Authorization: 'Bearer fixture' } }, binding()],
  [validScript, { headers: { Range: 'bytes=0-20' } }, binding(206)],
  [validScript, {}, binding(200, 'text/javascript', { 'Set-Cookie': 'fixture=1' })],
  [validScript, {}, binding(200, 'text/html')],
  [validScript, {}, binding(404)],
  [validScript, {}, binding(302)],
])
  assert.equal((await requestAsset(path, init, assets)).headers.get('Cache-Control'), 'no-store');
for (const [path, init] of [
  ['/parish/dashboard?v=anything', {}],
  ['/parish/login.html?v=anything', {}],
  ['/parish/unknown.js?v=anything', {}],
  ['/api/parish/dashboard/fixture?v=anything', {}],
  [validScript, { method: 'POST' }],
])
  assert.equal(await requestAsset(path, init, binding()), undefined);

const workerEnv = { ASSETS: binding(), AGAPAY_ENVIRONMENT: 'test' };
const workerContext = { waitUntil() {} };
assert.equal(
  (await worker.fetch(new Request(origin + validScript), workerEnv, workerContext)).headers.get('Cache-Control'),
  cacheControl
);
assert.match(
  (
    await worker.fetch(new Request(origin + '/api/parish/dashboard/fixture?v=anything'), workerEnv, workerContext)
  ).headers.get('Cache-Control'),
  /\bno-store\b/
);
console.log('PASS - content versions are deterministic and all shared app references are current');
