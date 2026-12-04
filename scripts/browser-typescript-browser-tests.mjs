import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { appAssetUrl } from './lib/app-asset-versions.mjs';
import {
  assertMyAgapayPodcastResume,
  assertMyAgapayPodcastVideo,
  servePodcastVideoFixture,
} from './lib/myagapay-podcast-video-browser.mjs';
import { repoRoot } from './lib/server-typescript.mjs';

const publicRoot = resolve(repoRoot, 'public');
const workerSource = await readFile(resolve(publicRoot, 'service-worker.js'), 'utf8');
const cacheName = workerSource.match(/const AGAPAY_CACHE = ['"]([^'"]+)['"]/)[1];
let previousRelease = true;
const requests = new Map();
const bookstoreUrl = appAssetUrl('/donor/bookstore-presentation.js');
const oldUrl = '/donor/bookstore-presentation.js?v=previous-release';
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  requests.set(req.url, (requests.get(req.url) || 0) + 1);
  res.setHeader('Cache-Control', 'no-store');
  if (url.pathname === '/__native_audio__') {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.end(Buffer.from([1, 2, 3, 4]));
    return;
  }
  if (url.pathname === '/service-worker.js') {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(previousRelease ? workerSource.replace(cacheName, `${cacheName}-typescript-old`) : workerSource);
    return;
  }
  if (url.pathname === '/__typescript_test__') {
    res.setHeader('Content-Type', 'text/html');
    res.end(
      `<!doctype html><title>Browser migration fixture</title><script src="${appAssetUrl('/donor/session.js')}"></script><script src="${bookstoreUrl}"></script>`
    );
    return;
  }
  if (url.pathname === '/__listen_typescript_test__') {
    res.setHeader('Content-Type', 'text/html');
    res.end(await readFile(resolve(publicRoot, 'listen/index.html'), 'utf8'));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    res.setHeader('Content-Type', 'application/json');
    res.end('{}');
    return;
  }
  let pathname = url.pathname;
  if (!pathname.split('/').at(-1).includes('.')) pathname += '.html';
  const file = resolve(publicRoot, `.${pathname}`);
  if (!file.startsWith(`${publicRoot}${sep}`)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const bytes = await readFile(file);
    res.setHeader(
      'Content-Type',
      file.endsWith('.js') || file.endsWith('.mjs')
        ? 'text/javascript'
        : file.endsWith('.css')
          ? 'text/css'
          : file.endsWith('.html')
            ? 'text/html'
            : 'application/octet-stream'
    );
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${origin}/admin/login.html`);
  assert.equal(await page.evaluate(() => window.money(2500)), '$25/mo');
  assert.equal(await page.evaluate(() => window.escapeHtml('<unsafe>')), '&lt;unsafe&gt;');
  assert.equal(await page.locator('#adminToken').count(), 1);

  await page.goto(`${origin}/__typescript_test__`);
  assert.equal(await page.evaluate(() => window.formatCentsAsDollars(1250)), '$12.50');
  assert.equal(await page.evaluate('BOOKSTORE_CATEGORY_LABELS.book'), 'Book');
  const native = await page.evaluate(async () => {
    const { ListenDB } = await import('/listen/db.js');
    const { AudioPlayer } = await import('/listen/player.js');
    const { exportOpml, importOpml } = await import('/listen/opml.js');
    const { parseDirectoryCsv, mapImportRows } = await import('/parish/directory-import-format.js');
    const { renderSanitizedMarkup } = await import('/learn/sanitized-render.js');
    const db = new ListenDB();
    await db.saveProgress('native-probe', 20, 300);
    const progress = await db.getProgress('native-probe');
    await db.downloadEpisode({ guid: 'native-probe', url: '/__native_audio__' });
    const blobUrl = await db.getDownload('native-probe');
    const bytes = Array.from(new Uint8Array(await (await fetch(blobUrl)).arrayBuffer()));
    URL.revokeObjectURL(blobUrl);
    const downloads = await db.getAllDownloads();
    await db.deleteDownload('native-probe');
    const removed = await db.getDownload('native-probe');
    const player = new AudioPlayer();
    player.setSpeed(1.25);
    const subscriptions = importOpml(exportOpml([{ title: 'Example', xmlUrl: 'https://example.test/feed' }]));
    const safeOpml = importOpml(
      '<?xml version="1.0"?><opml xmlns="" version="2.0"><body><outline text="Group"><outline type="rss" title="A &amp; B &lt;name&gt;" xmlUrl="https://example.test/feed?q=a&amp;b=2" htmlUrl="javascript:alert(1)" description="Episode: one &amp; two" onload="window.__opmlAttack=1"/><outline xmlUrl="javascript:alert(2)"/></outline><script>window.__opmlAttack=1</script></body></opml>'
    );
    const dtdOpml = importOpml(
      '<!DOCTYPE opml [<!ENTITY payload "injected">]><opml><body><outline xmlUrl="https://example.test/" title="&payload;"/></body></opml>'
    );
    const malformedOpml = importOpml(
      '<opml><body><outline xmlUrl="https://example.test/" title="unterminated></body></opml>'
    );
    const table = parseDirectoryCsv('name,email\nExample,person@example.test');
    const rows = mapImportRows(table, { name: 0, email: 1 });
    const target = document.createElement('div');
    renderSanitizedMarkup(target, '<b>Example</b><img src=x onerror=alert(1)><script>alert(1)</script>');
    return {
      position: progress.position,
      duration: progress.duration,
      bytes,
      downloadGuid: downloads[0].guid,
      removed,
      paused: player.paused,
      subscription: subscriptions[0].xmlUrl,
      safeOpml,
      dtdCount: dtdOpml.length,
      malformedCount: malformedOpml.length,
      opmlAttack: window.__opmlAttack || 0,
      email: rows[0].email,
      sanitized: target.innerHTML,
    };
  });
  assert.equal(native.position, 20);
  assert.equal(native.duration, 300);
  assert.deepEqual(native.bytes, [1, 2, 3, 4]);
  assert.equal(native.downloadGuid, 'native-probe');
  assert.equal(native.removed, null);
  assert.equal(native.paused, true);
  assert.equal(native.subscription, 'https://example.test/feed');
  assert.deepEqual(native.safeOpml, [
    {
      title: 'A & B name',
      xmlUrl: 'https://example.test/feed?q=a&b=2',
      htmlUrl: '',
      description: 'Episode: one & two',
    },
  ]);
  assert.equal(native.dtdCount, 0);
  assert.equal(native.malformedCount, 0);
  assert.equal(native.opmlAttack, 0);
  assert.equal(native.email, 'person@example.test');
  assert.doesNotMatch(native.sanitized, /<script|onerror=/i);
  assert.match(native.sanitized, /<b>Example<\/b>/);
  // Exercise the real Listen module graph and IndexedDB/Cache APIs with a deterministic media adapter.
  const listenContext = await browser.newContext({
    viewport: { width: 393, height: 873 },
    isMobile: true,
    serviceWorkers: 'block',
  });
  try {
    const listenPage = await listenContext.newPage(),
      listenErrors = [];
    listenPage.on('pageerror', (error) => listenErrors.push(error.message));
    await listenPage.addInitScript(
      ({ origin }) => {
        localStorage.setItem(
          'agp_eps',
          JSON.stringify([
            {
              guid: 'listen-ui-1',
              url: origin + '/__native_audio__',
              title: 'Migration Episode',
              show: 'Fixture Podcast',
              date: '2026-10-16',
              duration: 300,
              categories: ['Prayer'],
            },
          ])
        );
        HTMLMediaElement.prototype.play = function () {
          window.__listenPlayedSrc = this.src;
          this.dispatchEvent(new Event('playing'));
          return Promise.resolve();
        };
        HTMLMediaElement.prototype.pause = function () {
          this.dispatchEvent(new Event('pause'));
        };
        HTMLMediaElement.prototype.load = function () {
          queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')));
        };
        Object.defineProperty(HTMLMediaElement.prototype, 'duration', { configurable: true, get: () => 300 });
      },
      { origin }
    );
    await listenPage.goto(origin + '/__listen_typescript_test__');
    await listenPage.locator('.ep-like-btn').first().click();
    assert.deepEqual(await listenPage.evaluate(() => JSON.parse(localStorage.getItem('agp_liked'))), ['listen-ui-1']);
    await listenPage.locator('.ep-play-next-btn').first().click();
    assert.equal(await listenPage.evaluate(() => JSON.parse(localStorage.getItem('agp_queue'))[0].guid), 'listen-ui-1');
    await listenPage.locator('.ep-download-btn').first().click();
    await listenPage.waitForFunction(() =>
      JSON.parse(localStorage.getItem('agp_downloaded') || '[]').includes('listen-ui-1')
    );
    assert.deepEqual(
      await listenPage.evaluate(async () =>
        Array.from(
          new Uint8Array(
            await (
              await (await caches.open('agapay-listen-audio-v1')).match(location.origin + '/__native_audio__')
            ).arrayBuffer()
          )
        )
      ),
      [1, 2, 3, 4]
    );
    await listenPage.locator('.ep-tap').first().click();
    await listenPage.waitForFunction(() => localStorage.getItem('agp_current'));
    assert.equal(await listenPage.evaluate(() => JSON.parse(localStorage.getItem('agp_current')).guid), 'listen-ui-1');
    assert.ok(
      await listenPage.evaluate(() => window.__listenPlayedSrc.startsWith('blob:')),
      'downloaded audio uses the local Cache response'
    );
    assert.equal(await listenPage.evaluate(() => navigator.mediaSession.metadata.title), 'Migration Episode');
    await listenPage.locator('.play-pause').click();
    await listenPage.locator('.back-btn').click();
    await listenPage.locator('[data-nav="library"]').last().click();
    await listenPage.locator('[data-nav="profile"]').last().click();
    assert.ok((await listenPage.locator('#listen-app').innerText()).includes('Guest Listener'));
    assert.deepEqual(listenErrors, [], 'Listen helpers must boot and handle UI actions without runtime errors');
    console.log(
      'PASS - mobile Listen likes, queue, exact cached bytes, media-adapter playback, Media Session metadata and navigation'
    );
  } finally {
    await listenContext.close();
  }
  // Exercise both deferred Groups scripts with real page markup and synthetic authenticated APIs.
  const groupsUrl = appAssetUrl('/myagapay/groups-presentation.js');
  assert.equal(requests.get(groupsUrl) || 0, 0, 'Groups support stays out of the existing login/shell boot');
  const groupsContext = await browser.newContext({
    viewport: { width: 393, height: 873 },
    isMobile: true,
    serviceWorkers: 'block',
  });
  try {
    const groupsPage = await groupsContext.newPage(),
      groupsErrors = [],
      groupApi = [];
    const commerceWrites = [];
    const commerceItems = [
      {
        id: 'item',
        variantId: 'variant',
        name: "St. Mary's dinner",
        priceCents: 1800,
        eventDate: '2026-10-16',
        status: 'active',
        showOnCalendar: true,
      },
    ];
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=',
      'base64'
    );
    groupsPage.on('pageerror', (error) => groupsErrors.push(error.message));
    await groupsPage.addInitScript(() => {
      window.groupFixture = { unauthorized: 0, revoked: [] };
      window.MyAgapayShell = {
        authHeaders: (extra) => ({ ...extra, Authorization: 'Bearer groups-fixture' }),
        handleUnauthorized: (response) => {
          if (response.status !== 401) return false;
          window.groupFixture.unauthorized++;
          return true;
        },
      };
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url) => {
        window.groupFixture.revoked.push(url);
        revoke(url);
      };
      document.addEventListener('DOMContentLoaded', () =>
        document.documentElement.setAttribute('data-myagapay-page-ready', 'true')
      );
    });
    await groupsContext.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.resourceType() === 'script') {
        if (
          [
            '/myagapay/groups.js',
            '/myagapay/groups-presentation.js',
            '/myagapay/ministry-home.js',
            '/vendor/qrcode.js',
          ].includes(url.pathname)
        )
          return route.continue();
        return route.fulfill({ contentType: 'text/javascript', body: '' });
      }
      if (url.origin !== origin) return route.fulfill({ contentType: 'text/css', body: '' });
      if (!url.pathname.startsWith('/api/')) return route.continue();
      groupApi.push({
        path: url.pathname,
        method: request.method(),
        headers: request.headers(),
        bytes: request.postDataBuffer()?.length || 0,
      });
      const root = '/api/donor/groups/fixture-group';
      let body;
      if (url.pathname === '/api/donor/groups')
        body = { groups: [{ id: 'fixture-group', name: '<Fixture Ministry>', role: 'leader', unreadCount: 2 }] };
      else if (url.pathname === root + '/messages')
        body = {
          group: { id: 'fixture-group', name: '<Fixture Ministry>' },
          messages: [
            {
              id: 'text',
              messageType: 'text',
              authorName: 'Fixture Adult',
              body: '<img src=x onerror=alert(1)>',
              createdAt: '2026-10-16',
              read: false,
            },
            {
              id: 'photo',
              messageType: 'image',
              authorName: 'Fixture Adult',
              createdAt: '2026-10-16',
              read: false,
              attachmentUrl: root + '/private-photo',
            },
          ],
        };
      else if (url.pathname === root + '/private-photo') return route.fulfill({ contentType: 'image/png', body: png });
      else if (url.pathname.endsWith('/read') || url.pathname === root + '/messages/attachment') body = { ok: true };
      else if (url.pathname === root + '/overview') body = { myCommitments: [], coverageRequests: [] };
      else if (url.pathname === root + '/members')
        body = {
          members: [
            {
              personId: 'adult',
              name: 'Fixture Adult',
              displayName: 'Fixture Adult',
              role: 'leader',
              accountLinked: true,
              caughtUp: true,
              mine: true,
            },
          ],
        };
      else if (url.pathname === root + '/caught-up')
        body = {
          latestMessage: { id: 'text', createdAt: '2026-10-16' },
          members: [{ displayName: 'Fixture Adult', role: 'leader', accountLinked: true, caughtUp: true }],
          caughtUpCount: 1,
          memberCount: 1,
        };
      else if (url.pathname === '/api/donor/koinonia/signups')
        body = {
          sheets: [
            {
              id: 'fixture-sheet',
              title: 'Fixture signup',
              ministryId: 'fixture-group',
              status: 'draft',
              slotCount: 1,
              openingCount: 1,
            },
          ],
        };
      else if (url.pathname === '/api/donor/koinonia/signups/templates/fixture-group') body = { templates: [] };
      else if (url.pathname === '/api/donor/koinonia/signups/fixture-sheet')
        body = {
          sheet: { id: 'fixture-sheet', title: 'Fixture signup', status: 'draft', category: 'general' },
          slots: [{ id: 'slot', label: 'Bring bread', filledCount: 0, neededCount: 1 }],
        };
      else if (url.pathname === root + '/commerce' && request.method() === 'GET')
        body = { parishId: 'fixture-parish', canManage: true, items: commerceItems };
      else if (url.pathname === root + '/commerce' && request.method() === 'POST') {
        const fields = request.postDataJSON();
        commerceWrites.push(fields);
        const item = { ...fields, id: 'test-meal', variantId: 'test-meal-ticket' };
        commerceItems.push(item);
        body = { ok: true, id: item.id, variantId: item.variantId };
      } else if (url.pathname === root + '/commerce/test-meal' && request.method() === 'PATCH') {
        const fields = request.postDataJSON();
        commerceWrites.push(fields);
        Object.assign(
          commerceItems.find(({ id }) => id === 'test-meal'),
          fields
        );
        body = { ok: true };
      } else throw Error('Unexpected Groups fixture API ' + url.pathname);
      return route.fulfill({ json: body });
    });
    await groupsPage.goto(origin + '/myagapay/groups.html');
    await groupsPage.locator('.group-list-item').click();
    await groupsPage.locator('[data-group-tab="messages"]').click();
    await groupsPage.waitForFunction(() =>
      document.querySelector('[data-group-photo]')?.getAttribute('src')?.startsWith('blob:')
    );
    assert.ok((await groupsPage.locator('.group-message-list').innerText()).includes('<img src=x onerror=alert(1)>'));
    assert.equal(await groupsPage.locator('.group-message img[src="x"]').count(), 0);
    await groupsPage.getByRole('button', { name: 'Who’s caught up' }).click();
    await groupsPage.waitForFunction(() =>
      document.querySelector('.group-catch-up')?.textContent.includes('Caught up')
    );
    await groupsPage
      .locator('#groupPhotoInput')
      .setInputFiles({ name: '<img src=x onerror=window.__groupsAttack=1>&.png', mimeType: 'image/png', buffer: png });
    assert.equal(
      await groupsPage.locator('#groupAttachmentPreview strong').textContent(),
      '<img src=x onerror=window.__groupsAttack=1>&.png'
    );
    assert.equal(await groupsPage.locator('#groupAttachmentPreview img[src="x"]').count(), 0);
    assert.equal(await groupsPage.evaluate(() => window.__groupsAttack || 0), 0);
    await groupsPage.locator('#groupMessageBody').fill('Fixture caption');
    await groupsPage.locator('#groupMessageSubmit').click();
    await groupsPage.waitForFunction(() => document.querySelector('#groupAttachmentPreview')?.hidden);
    const upload = groupApi.find((r) => r.path === '/api/donor/groups/fixture-group/messages/attachment');
    assert.ok(upload, 'private image upload is submitted through the existing attachment route');
    assert.equal(upload.bytes, png.length);
    assert.equal(upload.headers['x-agapay-attachment-bytes'], String(png.length));
    await groupsPage.locator('[data-group-tab="signups"]').click();
    await groupsPage.locator('.group-signup-row').click();
    await groupsPage.locator('.group-signup-slot-editor form').first().waitFor({ state: 'attached' });
    assert.equal(await groupsPage.locator('.group-signup-slot-editor form').count(), 1);
    await groupsPage.locator('[data-group-tab="commerce"]').click();
    await groupsPage.getByText('Show payment QR code', { exact: true }).click();
    await groupsPage.locator('#commerceQr-variant svg').waitFor();
    const download = groupsPage.waitForEvent('download');
    await groupsPage.getByRole('button', { name: 'Download SVG' }).click();
    assert.equal((await download).suggestedFilename(), 'st-mary-s-dinner-qr.svg');
    await groupsPage.getByRole('button', { name: 'Duplicate for next year' }).click();
    assert.equal(await groupsPage.locator('#ministryCommerceCreateForm [name="eventDate"]').inputValue(), '');
    const commerceForm = groupsPage.locator('#ministryCommerceCreateForm');
    assert.equal(await commerceForm.getByRole('button', { name: 'Save draft' }).isVisible(), true);
    await commerceForm.getByRole('button', { name: 'Cancel' }).click();
    await groupsPage.getByText('Add a meal or event', { exact: true }).click();
    await commerceForm.getByLabel('Listing type').selectOption('meal');
    await commerceForm.getByLabel('Listing name').fill('Feast-day dinner');
    await commerceForm.getByLabel(/Price per plate/).fill('18.50');
    await commerceForm.getByLabel('Date', { exact: true }).fill('2027-01-03');
    await commerceForm.getByLabel(/Quantity available/).fill('60');
    await commerceForm.getByRole('button', { name: 'Save draft' }).click();
    const dinner = groupsPage.locator('.ministry-commerce-card').filter({ hasText: 'Feast-day dinner' });
    await dinner.getByRole('button', { name: 'Edit draft' }).waitFor();
    assert.equal(commerceWrites[0].status, 'draft');
    assert.equal(await dinner.getByText('Show payment QR code').count(), 0);
    assert.equal(await dinner.getByText(/On parish calendar/).count(), 0);
    await dinner.getByRole('button', { name: 'Edit draft' }).click();
    assert.equal(await commerceForm.getByLabel(/Price per plate/).inputValue(), '18.50');
    assert.equal(await commerceForm.getByLabel('Date', { exact: true }).inputValue(), '2027-01-03');
    await commerceForm.getByLabel(/Price per plate/).fill('20');
    await commerceForm.getByRole('button', { name: 'Publish listing' }).click();
    await groupsPage.locator('#commerceQr-test-meal-ticket svg').waitFor();
    assert.equal(commerceWrites[1].status, 'active');
    assert.equal(commerceWrites[1].priceCents, 2000);
    assert.equal(Object.hasOwn(commerceWrites[1], 'stockQuantity'), false);
    await groupsPage.setViewportSize({ width: 1440, height: 950 });
    await dinner.getByRole('button', { name: 'Edit listing' }).click();
    assert.equal(await commerceForm.getByRole('button', { name: 'Publish listing' }).count(), 0);
    await commerceForm.getByLabel('Location').fill('Parish Hall');
    await commerceForm.getByRole('button', { name: 'Save changes' }).click();
    await dinner.getByText(/Parish Hall/).waitFor();
    assert.equal(Object.hasOwn(commerceWrites[2], 'status'), false);
    await dinner.getByText('Show payment QR code').click();
    await groupsPage.locator('#commerceQr-test-meal-ticket svg').waitFor();
    assert.equal(await groupsPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await groupsPage.locator('.group-thread-back').click();
    assert.equal(new URL(groupsPage.url()).searchParams.has('group'), false);
    assert.ok(await groupsPage.evaluate(() => window.groupFixture.revoked.length > 0));
    assert.ok(groupApi.every((r) => r.headers.authorization === 'Bearer groups-fixture'));
    assert.deepEqual(groupsErrors, []);
    assert.equal(requests.get(groupsUrl), 1, 'one deferred support response is fetched on the Groups page');
    console.log(
      'PASS - Groups messages, private uploads, signup details, mobile Commerce drafts and QR publishing, desktop edits and stable listing identity'
    );
  } finally {
    await groupsContext.close();
  }

  const teachingUrl = appAssetUrl('/myagapay/teaching-presentation.js');
  const teachingContext = await browser.newContext({
    viewport: { width: 393, height: 873 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  try {
    const teachingErrors = [],
      teachingApi = [];
    teachingContext.on('page', (page) => page.on('pageerror', (error) => teachingErrors.push(error.message)));
    let position = 42,
      postRead = false,
      offlineMedia = false,
      blockProgressSync = false;
    const feedUrl = 'https://feed.test/show.xml';
    const longPodcastTitle =
      'On the road to Emmaus: finding prayer, hope, and hospitality in the ordinary parts of our lives';
    const longRadioTitle =
      'Orthodoxy Live: a conversation about the liturgical year, parish life, and the habit of daily prayer';
    const longParishTitle =
      'Parish homily: learning to give thanks in everyday life through patience, hospitality, and prayer';
    async function assertTitleScrolls(title) {
      const text = title.locator('span');
      await text.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
      const positions = await text.evaluate((element) => {
        const [animation] = element.getAnimations();
        if (!animation) return null;
        const duration = animation.effect.getComputedTiming().duration;
        const frame = element.parentElement.getBoundingClientRect();
        animation.pause();
        animation.currentTime = 2_000;
        const start = element.getBoundingClientRect();
        animation.currentTime = duration - 3_000;
        const moving = element.getBoundingClientRect();
        animation.currentTime = duration - 1_000;
        const end = element.getBoundingClientRect();
        animation.play();
        return { left: frame.left, right: frame.right, start: start.left, moving: moving.left, end: end.right };
      });
      assert.ok(positions, 'an overflowing title animates');
      assert.ok(Math.abs(positions.start - positions.left) <= 1, 'the beginning pauses in view');
      assert.ok(positions.moving < positions.start, 'the title moves right to left');
      assert.ok(Math.abs(positions.end - positions.right) <= 2, 'the last words pause in view');
    }
    const radioMetadata = new Map([
      [
        'https://ancientfaith.streamguys1.com/talk.xspf',
        {
          contentType: 'application/xspf+xml',
          body: `<playlist xmlns="http://xspf.org/ns/0/"><title/><trackList><track><title>${longRadioTitle}</title></track></trackList></playlist>`,
        },
      ],
      [
        'https://ancientfaith.streamguys1.com/music.xspf',
        {
          contentType: 'application/xspf+xml',
          body: '<playlist><trackList><track><title>Fixture choral recording</title></track></trackList></playlist>',
        },
      ],
      [
        'https://public.radio.co/stations/s36b8a688f/status',
        { json: { status: 'online', current_track: { title: 'Fixture Sentinel homily' } } },
      ],
      [
        'https://www.radiojar.com/api/stations/1y3w7fpx892vv/now_playing/',
        { json: { title: 'Fixture Athos chant', artist: 'Fixture monastery' } },
      ],
    ]);
    await teachingContext.addInitScript((origin) => {
      if (location.origin !== origin) return;
      if (!localStorage.getItem('agapayDonorToken')) {
        localStorage.setItem('agapayDonorToken', 'teaching-fixture');
        localStorage.setItem('agapayDonorEmail', 'listener@example.test');
      }
      window.teachingFixture = { played: [], unread: [] };
      window.MyAgapayShell = {
        authHeaders: (extra) => ({ ...extra, Authorization: 'Bearer teaching-fixture' }),
        handleUnauthorized: (response) => response.status === 401,
        setTeachingUnreadCount: (n) => window.teachingFixture.unread.push(n),
      };
      document.addEventListener('DOMContentLoaded', () =>
        document.documentElement.setAttribute('data-myagapay-page-ready', 'true')
      );
      const cast = (window.teachingFixture.cast = { prompts: 0, cancelled: [], setAvailability: () => {} });
      const remote = Object.assign(new EventTarget(), {
        state: 'disconnected',
        async watchAvailability(callback) {
          cast.setAvailability = callback;
          return 1;
        },
        async cancelWatchAvailability(id) {
          cast.cancelled.push(id);
        },
        async prompt() {
          cast.prompts++;
          this.state = 'connected';
          this.dispatchEvent(new Event('connect'));
        },
      });
      Object.defineProperty(HTMLVideoElement.prototype, 'remote', { get: () => remote });
      const positions = new WeakMap(),
        paused = new WeakMap(),
        sources = new WeakMap();
      Object.defineProperty(HTMLAudioElement.prototype, 'duration', { configurable: true, get: () => 300 });
      Object.defineProperty(HTMLAudioElement.prototype, 'readyState', { configurable: true, get: () => 1 });
      Object.defineProperty(HTMLAudioElement.prototype, 'paused', {
        configurable: true,
        get() {
          return paused.get(this) ?? true;
        },
      });
      Object.defineProperty(HTMLAudioElement.prototype, 'src', {
        configurable: true,
        get() {
          return sources.get(this) || '';
        },
        set(value) {
          sources.set(this, String(value));
        },
      });
      Object.defineProperty(HTMLAudioElement.prototype, 'currentTime', {
        configurable: true,
        get() {
          return positions.get(this) || 0;
        },
        set(value) {
          positions.set(this, Number(value));
          queueMicrotask(() => this.dispatchEvent(new Event('seeked')));
        },
      });
      window.teachingFixture.advanceAudio = (position, event) => {
        const audio = document.getElementById('koinoniaPodcastAudio');
        positions.set(audio, position);
        if (event) audio.dispatchEvent(new Event(event));
      };
      HTMLAudioElement.prototype.play = function () {
        if (window.teachingFixture.blockNextAudioPlay) {
          window.teachingFixture.blockNextAudioPlay = false;
          return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
        }
        paused.set(this, false);
        window.teachingFixture.played.push(this.src);
        this.dispatchEvent(new Event('play'));
        this.dispatchEvent(new Event('playing'));
        return Promise.resolve();
      };
      HTMLAudioElement.prototype.pause = function () {
        paused.set(this, true);
        this.dispatchEvent(new Event('pause'));
      };
      HTMLAudioElement.prototype.load = function () {
        queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')));
      };
    }, origin);
    await teachingContext.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const metadata = radioMetadata.get(url.href);
      if (metadata) return route.fulfill({ ...metadata, headers: { 'access-control-allow-origin': '*' } });
      if (url.hostname === 'www.youtube-nocookie.com') return route.fulfill({ contentType: 'text/html', body: '' });
      if (url.href === 'https://media.test/two.webm')
        return servePodcastVideoFixture(route, resolve(publicRoot, 'videos/design/the-elc.webm'));
      if (request.resourceType() === 'script') {
        if (
          [
            '/donor/session.js',
            '/myagapay/teaching.js',
            '/myagapay/teaching-presentation.js',
            '/myagapay/podcast-player-support.js',
          ].includes(url.pathname)
        )
          return route.continue();
        return route.fulfill({ contentType: 'text/javascript', body: '' });
      }
      if (url.origin !== origin) return route.fulfill({ contentType: 'text/css', body: '' });
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (offlineMedia) return route.abort('internetdisconnected');
      const body = request.postDataJSON();
      teachingApi.push({ path: url.pathname, method: request.method(), body, auth: request.headers().authorization });
      if (url.pathname === '/api/donor/teaching')
        return route.fulfill({
          json: {
            parish: { name: 'Fixture Parish' },
            posts: [
              {
                id: 'reflection',
                title: '<Reflection>',
                body: 'Safe reflection',
                bodyHtml: '<p>Safe reflection</p>',
                read: postRead,
              },
              { id: 'homily', title: longParishTitle, audioUrl: 'https://media.test/homily.mp3', read: true },
            ],
            unreadCount: postRead ? 0 : 1,
          },
        });
      if (url.pathname === '/api/donor/teaching/reflection/read') {
        postRead = true;
        return route.fulfill({ json: { ok: true } });
      }
      if (url.pathname === '/api/listen/progress') {
        if (blockProgressSync) return route.abort('internetdisconnected');
        if (request.method() === 'POST') {
          if (body?.episodeKey === 'episode-one' && typeof body.positionSeconds === 'number')
            position = body.positionSeconds;
          return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({
          json: {
            items: [
              {
                episodeKey: 'episode-one',
                feedUrl,
                showTitle: 'Fixture Podcast',
                episodeTitle: '<Episode>',
                positionSeconds: position,
                durationSeconds: 300,
              },
              {
                episodeKey: 'episode-two',
                feedUrl,
                showTitle: 'Fixture Podcast',
                episodeTitle: 'Second episode',
                positionSeconds: 30,
                durationSeconds: 300,
              },
            ],
            playbackRate: 1.25,
          },
        });
      }
      if (url.pathname === '/api/listen/subscriptions')
        return route.fulfill({ json: { subscriptions: [{ feedUrl, title: 'Fixture Podcast' }] } });
      if (url.pathname === '/api/listen/search')
        return route.fulfill({ json: { feeds: [{ url: feedUrl, title: 'Fixture Podcast' }] } });
      if (url.pathname === '/api/listen/rss')
        return route.fulfill({
          contentType: 'application/xml',
          body: `<rss xmlns:pod="https://podcastindex.org/namespace/1.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Fixture Podcast</title>
            <item><guid>episode-one</guid><title>&lt;Episode&gt;</title><pubDate>2026-10-16</pubDate><duration>300</duration><description>Fixture description</description><enclosure url="https://media.test/one.mp3" /></item>
            <item><guid>episode-two</guid><title>Second episode</title><pubDate>2026-10-15</pubDate><enclosure url="https://media.test/two.mp3" />
              <pod:alternateEnclosure type="video/webm"><pod:source uri="javascript:invalid"/><pod:source uri="https://media.test/two.webm"/></pod:alternateEnclosure></item>
            <item><guid>episode-three</guid><title>Third episode</title><pubDate>2026-10-14</pubDate><enclosure url="https://media.test/three.mp4" type="video/mp4" /></item>
            <item><guid>episode-four</guid><title>Fourth episode</title><pubDate>2026-10-13</pubDate><enclosure url="https://media.test/four.mp3" /><link>https://youtu.be/Abcdef12345</link></item>
            <item><guid>episode-five</guid><title>Fifth episode</title><pubDate>2026-10-12</pubDate><enclosure url="https://media.test/five.mp3" /><media:group><media:content medium="video" url="/five.webm" /></media:group></item>
            <item><guid>episode-six</guid><title>Sixth episode</title><pubDate>2026-10-11</pubDate><enclosure url="https://media.test/six.mp3" /></item>
            <item><guid>episode-long</guid><title>${longPodcastTitle}</title><pubDate>2026-10-10</pubDate><enclosure url="https://media.test/long.mp3" /></item>
          </channel></rss>`,
        });
      if (url.pathname === '/api/listen/audio')
        return route.fulfill({ contentType: 'audio/mpeg', body: Buffer.from([1, 2, 3, 4]) });
      throw Error('Unexpected Teaching fixture API ' + url.pathname);
    });
    const resumeUrl =
      '/myagapay/teaching.html?mode=podcasts&feed=' + encodeURIComponent(feedUrl) + '&episode=episode-one';
    let teachingPage = await teachingContext.newPage();
    await teachingPage.goto(origin + resumeUrl + '&player=full');
    await teachingPage.locator('#koinoniaPodcastPlayer.is-expanded').waitFor();
    await teachingPage.waitForFunction(() => navigator.mediaSession.metadata?.title === '<Episode>');
    assert.equal(await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.currentTime), 42);
    await assertMyAgapayPodcastVideo(teachingPage, origin + resumeUrl);
    await teachingPage.goto(origin + resumeUrl);
    await teachingPage.waitForFunction(() => navigator.mediaSession.metadata?.title === '<Episode>');
    assert.equal(await teachingPage.locator('#koinoniaPodcastPlayer.is-expanded').count(), 0);
    const miniTitle = teachingPage.locator('#koinoniaPodcastPlayerTitle');
    const fullTitle = teachingPage.locator('#koinoniaPodcastFullTitle');
    assert.equal(await miniTitle.locator('span').evaluate((span) => span.getAnimations().length), 0);
    await teachingPage.goto(origin + resumeUrl.replace('episode=episode-one', 'episode=episode-long'));
    await miniTitle.getByText(longPodcastTitle, { exact: true }).waitFor();
    await assertTitleScrolls(miniTitle);
    await teachingPage.locator('#koinoniaPodcastExpand').click();
    await assertTitleScrolls(fullTitle);
    await teachingPage.emulateMedia({ reducedMotion: 'reduce' });
    await teachingPage.waitForFunction(
      () => !document.querySelector('#koinoniaPodcastFullTitle span').getAnimations().length
    );
    assert.equal(await fullTitle.textContent(), longPodcastTitle);
    assert.ok(await fullTitle.evaluate((title) => title.scrollWidth <= title.clientWidth + 1));
    await teachingPage.emulateMedia({ reducedMotion: 'no-preference' });
    await teachingPage.goto(origin + '/myagapay/teaching.html');
    await teachingPage.locator('[data-teaching-id="reflection"] .feed-card-summary').click();
    await teachingPage.waitForFunction(() => document.querySelector('#teachingUnreadSummary')?.hidden);
    assert.ok((await teachingPage.locator('#teachingList').innerText()).includes('<Reflection>'));
    await teachingPage.locator('[data-audio-library-mode="podcasts"]').click();
    const continueListening = teachingPage.locator('#koinoniaContinueList');
    await continueListening.getByText('Show more', { exact: true }).waitFor();
    assert.equal(await continueListening.locator('.koinonia-continue-item:visible').count(), 1);
    await continueListening.getByText('Show more', { exact: true }).click();
    assert.equal(await continueListening.locator('.koinonia-continue-item:visible').count(), 2);
    await continueListening.getByText('Show fewer', { exact: true }).click();
    await teachingPage.locator('[onclick="playKoinoniaPodcastLatestEpisode(0)"]').click();
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastLatest strong').allTextContents(), [
      '<Episode>',
      'Second episode',
      'Third episode',
      'Fourth episode',
      'Fifth episode',
    ]);
    await teachingPage.waitForFunction(() => navigator.mediaSession.metadata?.title === '<Episode>');
    assert.equal(await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.currentTime), 42);
    assert.equal(await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.playbackRate), 1.25);

    await teachingPage.locator('#koinoniaPodcastExpand').click();
    const upNext = teachingPage.locator('#podcastUpNextTrack');
    assert.equal(await upNext.getByRole('button', { name: 'Add episodes to Up Next' }).count(), 3);
    const addTile = await upNext.getByRole('button', { name: 'Add episodes to Up Next' }).first().boundingBox();
    assert.ok(Math.abs(addTile.width - addTile.height) <= 1, 'empty queue tiles should be square');
    await upNext.getByRole('button', { name: 'Add episodes to Up Next' }).first().click();
    const picker = teachingPage.locator('#koinoniaPodcastEpisodePicker');
    await picker.getByRole('button', { name: 'Add Sixth episode to Up Next' }).waitFor();
    await picker.getByRole('button', { name: 'Add Second episode to Up Next' }).click();
    assert.equal(await picker.getByText('Added', { exact: true }).count(), 1);
    await picker.getByRole('button', { name: 'Close episode picker' }).click();
    assert.equal(await upNext.getByRole('button', { name: 'Play Second episode' }).count(), 1);
    const queuedTile = await upNext.getByRole('button', { name: 'Play Second episode' }).boundingBox();
    assert.ok(Math.abs(queuedTile.width - queuedTile.height) <= 1, 'queued episodes should use square tiles too');

    await upNext.getByRole('button', { name: 'Add episodes to Up Next' }).click();
    for (const title of ['Third episode', 'Fourth episode']) {
      await picker.getByRole('button', { name: `Add ${title} to Up Next` }).click();
    }
    await picker.getByRole('button', { name: 'Close episode picker' }).click();
    const queueTitles = () => upNext.locator('.podcast-up-next-tile strong').allTextContents();
    const queuePoint = async (title, fraction = 0.5) => {
      const box = await upNext.getByRole('button', { name: `Play ${title}`, exact: true }).boundingBox();
      return { x: Math.round(box.x + box.width * fraction), y: Math.round(box.y + box.height / 2) };
    };
    const trash = teachingPage.locator('#podcastUpNextTrash');
    const preview = teachingPage.locator('.podcast-up-next-drag-preview');
    const mouseTo = ({ x, y }) => teachingPage.mouse.move(x, y, { steps: 5 });

    await teachingPage.setViewportSize({ width: 1280, height: 900 });
    await mouseTo(await queuePoint('Second episode'));
    await teachingPage.mouse.down();
    await trash.waitFor({ state: 'visible' });
    await preview.waitFor({ state: 'visible' });
    assert.equal(
      await preview.evaluate((tile) => {
        tile.style.pointerEvents = 'auto';
        const { x, y, width, height } = tile.getBoundingClientRect();
        const abovePlayer = tile.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        tile.style.removeProperty('pointer-events');
        return abovePlayer;
      }),
      true
    );
    await mouseTo(await queuePoint('Third episode', 0.75));
    await teachingPage.mouse.up();
    await trash.waitFor({ state: 'hidden' });
    assert.deepEqual(await queueTitles(), ['Third episode', 'Second episode', 'Fourth episode']);

    await mouseTo(await queuePoint('Third episode'));
    await teachingPage.mouse.down();
    await trash.waitFor({ state: 'visible' });
    await teachingPage.keyboard.press('Escape');
    await teachingPage.mouse.up();
    assert.equal(await teachingPage.locator('#koinoniaPodcastPlayer.is-expanded').count(), 1);
    assert.deepEqual(await queueTitles(), ['Third episode', 'Second episode', 'Fourth episode']);

    await teachingPage.setViewportSize({ width: 393, height: 873 });
    const queueTouch = await teachingContext.newCDPSession(teachingPage);
    const touchQueue = (type, point) =>
      queueTouch.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    await touchQueue('touchStart', await queuePoint('Second episode'));
    await trash.waitFor({ state: 'visible' });
    await touchQueue('touchMove', await queuePoint('Third episode', 0.25));
    await touchQueue('touchEnd');
    assert.deepEqual(await queueTitles(), ['Second episode', 'Third episode', 'Fourth episode']);

    await touchQueue('touchStart', await queuePoint('Fourth episode'));
    await trash.waitFor({ state: 'visible' });
    const trashBox = await trash.boundingBox();
    await touchQueue('touchMove', {
      x: Math.round(trashBox.x + trashBox.width / 2),
      y: Math.round(trashBox.y + trashBox.height / 2),
    });
    await teachingPage.locator('#podcastUpNextTrash.is-over').waitFor();
    await touchQueue('touchEnd');
    await queueTouch.detach();
    await preview.waitFor({ state: 'hidden' });
    assert.deepEqual(await queueTitles(), ['Second episode', 'Third episode']);
    assert.deepEqual(
      await teachingPage.evaluate(() =>
        JSON.parse(localStorage.getItem('agapay:podcast-queue:v1:listener@example.test')).map(({ title }) => title)
      ),
      ['Second episode', 'Third episode']
    );
    assert.equal(await teachingPage.locator('#koinoniaPodcastPlayerTitle').textContent(), '<Episode>');

    await teachingPage.evaluate(() => {
      const key = 'agapay:podcast-queue:v1:listener@example.test';
      const [episode] = JSON.parse(localStorage.getItem(key));
      const stored = JSON.stringify(
        Array.from({ length: 12 }, (_, index) => ({
          ...episode,
          episodeKey: `saved-${index + 1}`,
          title: `Saved episode ${index + 1}`,
        }))
      );
      localStorage.setItem(key, stored);
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: stored, storageArea: localStorage }));
    });
    assert.equal(await upNext.locator('.podcast-up-next-tile').count(), 10);
    assert.equal(await upNext.locator('[data-open-podcast-picker]').count(), 0);
    assert.equal(await upNext.getByRole('button', { name: 'Play Saved episode 11', exact: true }).count(), 0);

    const trackBox = await upNext.boundingBox();
    await teachingPage.emulateMedia({ reducedMotion: 'reduce' });
    const scrollRight = teachingPage.getByRole('button', { name: 'Scroll Up Next right' });
    await scrollRight.click();
    await teachingPage.waitForFunction(() => document.getElementById('podcastUpNextTrack').scrollLeft > 0);
    const tenthTile = upNext.getByRole('button', { name: 'Play Saved episode 10', exact: true });
    await tenthTile.scrollIntoViewIfNeeded();
    const tenth = await tenthTile.boundingBox();
    assert.ok(tenth.x >= trackBox.x && tenth.x + tenth.width <= trackBox.x + trackBox.width + 1);
    await upNext.evaluate((track) => track.scrollTo({ left: 0, behavior: 'instant' }));
    await teachingPage.waitForFunction(() => document.getElementById('podcastUpNextTrack').scrollLeft <= 1);

    await mouseTo(await queuePoint('Saved episode 1'));
    await teachingPage.mouse.down();
    await trash.waitFor({ state: 'visible' });
    await mouseTo({ x: trackBox.x + trackBox.width - 5, y: trackBox.y + trackBox.height / 2 });
    await teachingPage.waitForFunction(() => document.getElementById('podcastUpNextTrack').scrollLeft > 160);
    await teachingPage.mouse.up();
    assert.notEqual((await queueTitles())[0], 'Saved episode 1');
    await upNext.evaluate((track) => track.scrollTo({ left: 0, behavior: 'instant' }));
    await teachingPage.waitForFunction(() => document.getElementById('podcastUpNextTrack').scrollLeft <= 1);

    const swipeFrom = {
      x: Math.round(trackBox.x + trackBox.width - 30),
      y: Math.round(trackBox.y + trackBox.height / 2),
    };
    const swipe = await teachingContext.newCDPSession(teachingPage);
    await swipe.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [swipeFrom] });
    for (const distance of [35, 110, 215]) {
      await swipe.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: swipeFrom.x - distance, y: swipeFrom.y }],
      });
    }
    await swipe.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await swipe.detach();
    await teachingPage.waitForFunction(() => document.getElementById('podcastUpNextTrack').scrollLeft > 0);
    assert.equal(await teachingPage.locator('#koinoniaPodcastPlayerTitle').textContent(), '<Episode>');

    await teachingPage.getByRole('button', { name: 'Edit queue' }).click();
    assert.equal(await teachingPage.locator('#koinoniaPodcastQueueList .podcast-queue-row').count(), 12);
    await teachingPage.locator('#koinoniaPodcastQueueDrawer').getByRole('button', { name: 'Clear' }).click();
    await teachingPage.getByRole('button', { name: 'Close Up Next' }).click();
    await teachingPage.getByRole('button', { name: 'Close full-screen player' }).click();

    const secondEpisode = teachingPage.locator('[onclick="playKoinoniaPodcastLatestEpisode(1)"]');
    await secondEpisode.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await secondEpisode.boundingBox();
    const point = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    const touch = await teachingContext.newCDPSession(teachingPage);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await teachingPage.waitForFunction(() => document.getElementById('koinoniaPodcastQueueSize')?.textContent === '1');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    assert.equal(await teachingPage.locator('#koinoniaPodcastPlayerTitle').textContent(), '<Episode>');
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastQueueList strong').allTextContents(), [
      'Second episode',
    ]);
    await teachingPage.locator('[data-audio-library-mode="radio"]').click();
    await teachingPage.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await teachingPage.locator('.audio-library-radio-icon').isVisible(), true);
    assert.equal(await teachingPage.locator('.audio-radio-card').count(), 3);
    assert.equal(await teachingPage.getByRole('heading', { name: 'Orthodox Christian Network' }).count(), 0);
    await teachingPage.getByRole('button', { name: 'Ancient Faith Radio · Talk' }).click();
    await teachingPage.locator('#koinoniaPodcastPlayer.is-live').waitFor();
    await miniTitle.getByText(longRadioTitle, { exact: true }).waitFor();
    await assertTitleScrolls(miniTitle);
    assert.equal(await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.playbackRate), 1);
    assert.equal(await teachingPage.locator('#koinoniaPodcastProgress').isVisible(), false);
    assert.equal(
      await teachingPage.getByRole('button', { name: 'Ancient Faith Radio · Talk' }).getAttribute('aria-pressed'),
      'true'
    );
    await teachingPage.locator('#koinoniaPodcastExpand').click();
    assert.equal(await upNext.isVisible(), false);
    const radioPlayer = teachingPage.getByRole('dialog', { name: 'Live Radio' });
    const onAir = radioPlayer.locator('#koinoniaRadioNowPlaying');
    await onAir.getByText(longRadioTitle, { exact: true }).waitFor();
    await assertTitleScrolls(onAir.locator('#koinoniaRadioProgramTitle'));
    for (const viewport of [
      { width: 393, height: 873 },
      { width: 320, height: 568 },
      { width: 1024, height: 844 },
    ]) {
      await teachingPage.setViewportSize(viewport);
      const play = await radioPlayer.locator('#koinoniaPodcastFullPlayToggle').boundingBox();
      const tools = await radioPlayer.locator('.koinonia-full-tools').boundingBox();
      const artwork = await radioPlayer.locator('.koinonia-full-art').boundingBox();
      const metadata = await onAir.boundingBox();
      const baseline = viewport.width < 820 ? viewport.height - 16 : artwork.y + artwork.height;
      assert.ok(Math.abs(tools.y + tools.height - baseline) < 3, 'Radio tools stay at the bottom of the player layout');
      const gap = tools.y - (play.y + play.height);
      assert.ok(gap >= 0 && gap <= 16, 'Radio controls stay together');
      if (viewport.width < 820) assert.ok(metadata.y > artwork.y + artwork.height);
      assert.ok(metadata.y + metadata.height < play.y, 'The live track stays above playback controls');
    }
    await teachingPage.setViewportSize({ width: 393, height: 873 });
    await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.dispatchEvent(new Event('ended')));
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastQueueList strong').allTextContents(), [
      'Second episode',
    ]);
    await teachingPage.getByRole('button', { name: 'Close full-screen player' }).click();
    for (const [stream, title] of [
      ['Orthodox Sentinel Radio · Listen live', 'Fixture Sentinel homily'],
      ['Mount Athos Chanting Radio · Listen live', 'Fixture Athos chant · Fixture monastery'],
      ['Ancient Faith Radio · Music', 'Fixture choral recording'],
    ]) {
      await teachingPage.getByRole('button', { name: stream, exact: true }).click();
      await teachingPage.locator('#koinoniaPodcastExpand').click();
      await onAir.getByText(title, { exact: true }).waitFor();
      await teachingPage.getByRole('button', { name: 'Close full-screen player' }).click();
    }
    await teachingPage.locator('[data-audio-library-mode="parish"]').click();
    await teachingPage.getByRole('button', { name: /Play Parish homily/ }).click();
    await teachingPage.waitForFunction((title) => navigator.mediaSession.metadata?.title === title, longParishTitle);
    await assertTitleScrolls(miniTitle);
    await teachingPage.locator('#koinoniaPodcastExpand').click();
    await assertTitleScrolls(fullTitle);
    assert.equal(await upNext.isVisible(), false);
    assert.equal(await teachingPage.locator('#koinoniaRadioNowPlaying').isVisible(), false);
    await teachingPage.setViewportSize({ width: 1024, height: 844 });
    assert.equal(await upNext.isVisible(), false);
    assert.equal(await teachingPage.getByRole('slider', { name: 'Episode progress' }).isVisible(), true);
    await teachingPage.setViewportSize({ width: 390, height: 844 });
    await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.dispatchEvent(new Event('ended')));
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastQueueList strong').allTextContents(), [
      'Second episode',
    ]);
    await teachingPage.getByRole('button', { name: 'Close full-screen player' }).click();
    await teachingPage.locator('[data-audio-library-mode="podcasts"]').click();
    await teachingPage.locator('[onclick="playKoinoniaPodcastLatestEpisode(0)"]').click();
    await teachingPage.locator('#koinoniaPodcastExpand').click();
    await upNext.getByRole('button', { name: 'Play Second episode' }).waitFor();
    await teachingPage.getByRole('button', { name: 'Close full-screen player' }).click();
    await teachingPage.locator('[data-podcast-library-view="queue"]').click();
    await teachingPage.locator('[data-podcast-library-pane="queue"]').getByRole('button', { name: 'Clear' }).click();
    await teachingPage.locator('[data-podcast-library-view="latest"]').click();
    await teachingPage.locator('[onclick="playKoinoniaPodcastLatestEpisode(0)"]').click();
    await teachingPage.waitForFunction(() => navigator.mediaSession.metadata?.title === '<Episode>');
    await teachingPage.locator('[onclick="queueKoinoniaPodcastLatestEpisode(0)"]').click();
    assert.ok((await teachingPage.locator('#koinoniaPodcastQueueCount').innerText()).includes('1 Up Next'));
    await teachingPage.locator('[onclick="queueKoinoniaPodcastLatestEpisode(1)"]').click();
    await teachingPage.locator('[data-podcast-library-view="queue"]').click();
    await teachingPage
      .getByRole('group', { name: 'Queue actions for Second episode' })
      .getByRole('button', { name: 'Play next' })
      .click();
    await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => {
      audio.currentTime = 80;
    });
    await teachingPage.waitForFunction(() =>
      document.querySelector('#koinoniaContinueList')?.textContent.includes('3:40 left')
    );
    await teachingPage.evaluate(() => window.toggleKoinoniaPodcastPlayerExpanded(true));
    await teachingPage.locator('#koinoniaPodcastActionsToggle').click();
    await teachingPage.locator('#koinoniaPodcastDownloadAction').click();
    await teachingPage.waitForFunction(async () =>
      Boolean(
        await (
          await caches.open('agapay-podcast-downloads-v1')
        ).match(location.origin + '/myagapay/offline-podcast?episode=episode-one')
      )
    );
    await teachingPage.waitForFunction(() => !document.getElementById('koinoniaPodcastDownloadAction').disabled);
    const downloadedBytes = await teachingPage.evaluate(async () => {
      const cache = await caches.open('agapay-podcast-downloads-v1');
      const response = await cache.match(location.origin + '/myagapay/offline-podcast?episode=episode-one');
      if (!response)
        throw Error('Missing fixture download: ' + (await cache.keys()).map((request) => request.url).join(','));
      return Array.from(new Uint8Array(await response.arrayBuffer()));
    });
    assert.deepEqual(downloadedBytes, [1, 2, 3, 4]);
    await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.pause());
    await teachingPage.close();
    teachingPage = await teachingContext.newPage();
    await teachingPage.goto(origin + '/myagapay/teaching.html?mode=podcasts');
    await teachingPage.waitForFunction(() =>
      document.querySelector('#koinoniaContinueList')?.textContent.includes('3:40 left')
    );
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastQueueList strong').allTextContents(), [
      'Second episode',
      '<Episode>',
    ]);
    await teachingPage.locator('[data-podcast-library-view="queue"]').click();
    await teachingPage
      .getByRole('group', { name: 'Queue actions for Second episode' })
      .getByRole('button', { name: 'Remove' })
      .click();
    await teachingPage.reload();
    assert.deepEqual(await teachingPage.locator('#koinoniaPodcastQueueList strong').allTextContents(), ['<Episode>']);
    await teachingPage.locator('[data-podcast-library-view="downloads"]').click();
    await teachingPage.locator('[onclick="playDownloadedKoinoniaPodcast(0)"]').waitFor();
    offlineMedia = true;
    await teachingPage.locator('[onclick="playDownloadedKoinoniaPodcast(0)"]').click();
    await teachingPage.waitForFunction(() => window.teachingFixture.played.at(-1)?.startsWith('blob:'));
    await teachingPage.locator('#koinoniaPodcastAudio').evaluate((audio) => audio.pause());
    assert.ok(teachingApi.some((r) => r.path === '/api/listen/progress' && r.body?.positionSeconds === 80));
    offlineMedia = false;
    blockProgressSync = true;
    await assertMyAgapayPodcastResume(teachingPage, origin + resumeUrl + '&player=full');
    assert.ok(
      teachingApi
        .filter((r) => r.path !== '/api/listen/rss' && r.path !== '/api/listen/search')
        .every((r) => r.auth === 'Bearer teaching-fixture')
    );
    assert.deepEqual(teachingErrors, []);
    console.log(
      'PASS - Teaching read state, RSS resume, live radio, Up Next mouse and touch drag, saved queue order, and offline playback'
    );
  } finally {
    await teachingContext.close();
  }

  await page.evaluate(
    async ({ cacheName, oldUrl }) => {
      window.AGAPAYDonorSession.saveSession({ token: 'migration-fixture', donor: { email: 'migration@example.test' } });
      await navigator.serviceWorker.register('/service-worker.js');

      const cache = await caches.open(`${cacheName}-typescript-old`);
      await cache.put(oldUrl, new Response('previous release cached asset'));
    },
    { cacheName, oldUrl }
  );
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  assert.equal(await page.evaluate(async (url) => (await fetch(url)).text(), oldUrl), 'previous release cached asset');
  const before = requests.get(bookstoreUrl) || 0;
  const expected = (await readFile(resolve(publicRoot, 'donor/bookstore-presentation.js'), 'utf8')).replaceAll(
    '\r\n',
    '\n'
  );
  const fetched = await page.evaluate(async (url) => (await fetch(url)).text(), bookstoreUrl);
  assert.equal(fetched.replaceAll('\r\n', '\n'), expected, 'new hash must not resolve to the old cached release');
  assert.equal(requests.get(bookstoreUrl), before + 1);
  await page.waitForFunction(async (url) => Boolean(await caches.match(url)), bookstoreUrl);
  await page.evaluate(async (url) => (await fetch(url)).text(), bookstoreUrl);
  assert.equal(requests.get(bookstoreUrl), before + 1, 'repeat requests use the exact cached version');

  previousRelease = false;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForFunction(async (cacheName) => {
    const names = await caches.keys();
    return names.includes(cacheName) && !names.includes(`${cacheName}-typescript-old`);
  }, cacheName);
  // Refill under the new worker, then verify a warm offline installation.
  await page.evaluate(async (url) => (await fetch(url)).text(), bookstoreUrl);
  await page.waitForFunction(async ({ cacheName, url }) => Boolean(await (await caches.open(cacheName)).match(url)), {
    cacheName,
    url: bookstoreUrl,
  });
  const groupsExpected = (await readFile(resolve(publicRoot, 'myagapay/groups-presentation.js'), 'utf8')).replaceAll(
    '\r\n',
    '\n'
  );
  await page.evaluate(async (url) => (await fetch(url)).text(), groupsUrl);
  await page.waitForFunction(async (url) => Boolean(await caches.match(url)), groupsUrl);
  const teachingExpected = (
    await readFile(resolve(publicRoot, 'myagapay/teaching-presentation.js'), 'utf8')
  ).replaceAll('\r\n', '\n');
  await page.evaluate(async (url) => (await fetch(url)).text(), teachingUrl);
  await page.waitForFunction(async (url) => Boolean(await caches.match(url)), teachingUrl);
  await context.setOffline(true);
  const offline = await page.evaluate(async (url) => (await fetch(url)).text(), bookstoreUrl);
  assert.equal(offline.replaceAll('\r\n', '\n'), expected);
  assert.equal(
    (await page.evaluate(async (url) => (await fetch(url)).text(), groupsUrl)).replaceAll('\r\n', '\n'),
    groupsExpected,
    'warm Groups support remains available offline by its exact content version'
  );
  assert.equal(
    (await page.evaluate(async (url) => (await fetch(url)).text(), teachingUrl)).replaceAll('\r\n', '\n'),
    teachingExpected,
    'warm Teaching support retains exact content bytes offline'
  );
  const vendorBytes = await readFile(resolve(publicRoot, 'vendor/dompurify.es.mjs'), 'utf8');
  assert.equal(
    (await page.evaluate(async () => (await fetch('/vendor/dompurify.es.mjs?v=3.4.17')).text())).replaceAll(
      '\r\n',
      '\n'
    ),
    vendorBytes.replaceAll('\r\n', '\n'),
    'The OPML sanitizer remains available offline after a normal worker update'
  );
  const offlineListen = await context.newPage();
  const listenResponse = await offlineListen.goto(`${origin}/listen.html`);
  assert.equal(listenResponse.status(), 200);
  assert.ok((await listenResponse.text()).includes('id="listen-app"'), 'Listen fallback must serve its own shell');
  await offlineListen.close();
  await context.setOffline(false);
  await page.reload();
  assert.equal(await page.evaluate(() => window.AGAPAYDonorSession.session().token), 'migration-fixture');
  assert.equal(await page.evaluate(() => window.AGAPAYDonorSession.session().email), 'migration@example.test');
  assert.equal(await page.evaluate(() => window.formatCentsAsDollars(1250)), '$12.50');
  assert.deepEqual(errors, []);
  console.log(
    'PASS - Admin page globals, old-cache/new-hash isolation, actual service-worker update, warm offline assets, and retained donor session'
  );
} finally {
  if (browser) await browser.close();
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}
