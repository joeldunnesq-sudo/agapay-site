import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Route every request locally: this test never submits a lead or sends real email.
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const submissions = [];
  let previewStyles = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/styles/koinonia-preview.css') previewStyles++;
  });
  let failSubmission = false;
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'agapay.test') return route.fulfill({ status: 204, body: '' });
    if (url.pathname === '/api/contact') {
      submissions.push(route.request().postDataJSON());
      return route.fulfill(failSubmission ? { status: 503, headers: { 'X-Request-ID': 'browser-failure-reference' }, contentType: 'application/json', body: '{"error":"Unable to save your message."}' } : { contentType: 'application/json', body: '{"ok":true}' });
    }
    let path = url.pathname;
    if (path === '/') path = '/index.html';
    else if (path === '/give' || path === '/give/') path = '/give/index.html';
    else if (!path.split('/').at(-1).includes('.')) path += '.html';
    try {
      return route.fulfill({ body: await readFile(`public${path}`), contentType:
        path.endsWith('.js') ? 'text/javascript' : path.endsWith('.html') ? 'text/html' :
          path.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
    } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  const ready = () => page.waitForFunction(() => typeof window.getAgapayAttribution === 'function');
  const contact = async (expected = /Message sent/) => {
    await page.locator('[name=name]').fill('Test User');
    await page.locator('[name=email]').fill('test@example.com');
    await page.locator('[name=topic]').selectOption({ index: 1 });
    await page.locator('[name=message]').fill('Test message');
    const response = page.waitForResponse('**/api/contact');
    await page.locator('button[type=submit]').click();
    await response;
    await page.locator('#formStatus.visible').waitFor();
    assert.match(await page.locator('#formStatus').textContent(), expected);
  };
  await page.goto('https://agapay.test/give?utm_source=facebook&utm_medium=paid&utm_campaign=agapay-give');
  await ready();
  assert.equal(previewStyles, 0, 'The preview stylesheet stays off the Give landing path');
  const preview = page.locator('[data-koinonia-preview]');
  await preview.scrollIntoViewIfNeeded();
  await preview.getByRole('button', { name: 'Next screen' }).click();
  assert.equal(previewStyles, 1);
  assert.match(await preview.locator('[data-koinonia-caption]').innerText(), /Community/);
  await page.evaluate(() => { location.href = '/about'; });
  await page.waitForURL('**/about');
  await ready();
  await page.evaluate(() => { location.href = '/give/request-demo'; });
  await page.waitForURL('**/give/request-demo');
  await ready();
  await page.locator('[name=name]').fill('Test User');
  await page.locator('[name=email]').fill('test@example.com');
  await page.locator('[name=parish]').fill('Test Parish');
  await page.locator('[name=role]').selectOption({ index: 1 });
  const demoResponse = page.waitForResponse('**/api/contact');
  await page.locator('button[type=submit]').click();
  await demoResponse;
  assert.equal(submissions[0].attribution.firstTouch.category, 'Meta / Paid');
  assert.equal(submissions[0].attribution.lastTouch.campaign, 'agapay-give');
  await page.goto('https://agapay.test/contact');
  await ready();
  await contact();
  assert.equal(submissions[1].attribution.firstTouch.category, 'Meta / Paid');
  assert.equal(submissions[1].attribution.lastTouch.category, 'Direct');
  await page.route('**/attribution.js', (route) => route.abort());
  await page.reload();
  await contact();
  assert.equal(submissions[2].attribution, null);
  await page.reload();
  failSubmission = true;
  await contact(/Reference: browser-failure-reference/);
  const failedKey = submissions.at(-1).submissionId;
  failSubmission = false;
  await contact();
  assert.equal(submissions.at(-1).submissionId, failedKey, 'network/server retries keep the same submission key');
  await page.goto('https://agapay.test/give/request-demo');
  await page.locator('[name=name]').fill('Test User');
  await page.locator('[name=email]').fill('test@example.com');
  await page.locator('[name=parish]').fill('Test Parish');
  await page.locator('[name=role]').selectOption({ index: 1 });
  failSubmission = true;
  const failureResponse = page.waitForResponse('**/api/contact');
  await page.locator('button[type=submit]').click();
  await failureResponse;
  await page.getByText(/Reference: browser-failure-reference/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('https://agapay.test/');
  const menu = page.getByRole('button', { name: 'Open navigation', exact: true });
  await menu.waitFor();
  await menu.press('Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('#mobileDrawer'))), false);
  await menu.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'drawerCloseBtn');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await page.evaluate(() => document.activeElement.closest('#mobileDrawer')));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'mobileMenuBtn');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await page.goto('https://agapay.test/give');
  assert.equal(await page.locator('#security').evaluate((section) => getComputedStyle(section).contentVisibility), 'auto');
  await page.goto('https://agapay.test/give?anchor=1#pricing');
  await page.waitForFunction(() => {
    const heading = document.getElementById('pricing-title')?.getBoundingClientRect();
    return heading && heading.top >= 0 && heading.top < innerHeight;
  });
  assert.equal(await page.locator('#pricing').evaluate((section) => getComputedStyle(section).contentVisibility), 'visible');
  assert.equal(await page.locator('#security').evaluate((section) => getComputedStyle(section).contentVisibility), 'visible');
  assert.equal(await page.locator('#koinonia').evaluate((section) => getComputedStyle(section).contentVisibility), 'visible');
  await page.locator('[data-koinonia-preview]').scrollIntoViewIfNeeded();
  await page.locator('[data-koinonia-preview]').getByRole('button', { name: 'Next screen' }).click();
  await page.goto('https://agapay.test/give/request-demo');
  const shortcut = page.getByRole('link', { name: 'Go to the demo form' });
  assert.ok((await shortcut.boundingBox()).y < 844, 'the shortcut is available before scrolling');
  await shortcut.press('Enter');
  await page.waitForURL('**/give/request-demo#demo-form');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'demo-form');
  console.log('PASS - Chromium attribution, blocked tracking, contact/demo failure references, and idempotent form retries');
} finally { await browser.close(); }
