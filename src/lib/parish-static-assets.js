// Generated from src/lib/parish-static-assets.ts by npm run build:server. Do not edit.
import { parishStaticAssetVersions } from './parish-static-asset-versions.js';
const immutable = 'private, max-age=31536000, immutable';
function serveParishStaticAsset(request, url, assets) {
  const version = parishStaticAssetVersions[url.pathname];
  if (!assets || !version || (request.method !== 'GET' && request.method !== 'HEAD')) return;
  return assets.fetch(request).then((response) => {
    const mime = response.headers.get('Content-Type') || '';
    const matchesAsset = url.pathname.endsWith('.css')
      ? /^text\/css\b/i.test(mime)
      : /^(?:text|application)\/(?:java|ecma)script\b/i.test(mime);
    const cacheable =
      (response.status === 304 || (response.status === 200 && matchesAsset)) &&
      url.search === '?v=' + version &&
      !request.headers.has('Authorization') &&
      !request.headers.has('Range') &&
      !response.headers.has('Set-Cookie');
    const asset = new Response(response.body, response);
    asset.headers.set('Cache-Control', cacheable ? immutable : 'no-store');
    return asset;
  });
}
export { serveParishStaticAsset };
