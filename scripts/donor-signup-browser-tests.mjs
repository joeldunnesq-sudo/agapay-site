import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  let response = { status: 409, body: { error: 'A donor account already exists for this email. Please log in.' } };
  let requests = 0;
  let lastSignup;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'signup.test') return route.abort();
    if (url.pathname === '/api/donor/signup') {
      requests++;
      lastSignup = route.request().postDataJSON();
      return route.fulfill({ status: response.status, json: response.body });
    }
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: url.pathname.includes('security') ? { enabled: false } : { parishes: [] } });
    const pages = {
      '/myagapay/signup': '/myagapay/signup.html',
      '/tithing': '/tithing.html',
      '/give': '/give/index.html',
    };
    const path = pages[url.pathname] || url.pathname;
    try {
      const body = await readFile(resolve('public', '.' + path));
      return route.fulfill({
        body,
        contentType:
          { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }[extname(path)] ||
          'application/octet-stream',
      });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('https://signup.test/tithing', { referer: 'https://www.google.com/' });
  await page.waitForFunction(() => Boolean(window.getAgapaySignupLanding?.()));
  await page.locator('main a[href="/give"]').first().click();
  await page.getByRole('link', { name: 'Create My AGAPAY account' }).first().click();
  await page.waitForFunction(() => Boolean(window.getAgapaySignupLanding?.()));
  await page.locator('#signupSubmit').click();
  assert.match(await page.locator('#signupStatus').textContent(), /required fields/);
  for (const [id, value] of Object.entries({
    donorName: 'Synthetic Person',
    donorEmail: 'synthetic@example.test',
    donorPassword: 'synthetic-password',
    addressLine1: '1 Test St',
    city: 'Test',
    state: 'TX',
    postalCode: '79401',
    country: 'US',
  }))
    await page.locator('#' + id).fill(value);
  await page.locator('#agreeTerms').check();
  await page.locator('#signupSubmit').click();
  await page.waitForFunction(() => document.getElementById('signupAccountActions').hidden === false);
  assert.equal(requests, 1);
  assert.equal(lastSignup.signupLanding.page, 'https://signup.test/tithing');
  assert.equal(lastSignup.signupLanding.rawReferrer, 'https://www.google.com');
  assert.match(await page.locator('#signupStatus').textContent(), /already exists/);
  assert.equal(await page.locator('#signupAccountActions').isVisible(), true);
  assert.equal(await page.locator('#signupSubmit').isEnabled(), true);
  response = { status: 403, body: { error: 'Security check is required. Please refresh and try again.' } };
  await page.locator('#signupSubmit').click();
  await page.waitForFunction(() => document.getElementById('signupStatus').textContent.includes('security challenge'));
  assert.equal(await page.locator('#signupSubmit').isEnabled(), true);
  assert.equal(await page.locator('#signupAccountActions').isVisible(), false);
  response = { status: 200, body: { donor: { email: 'synthetic@example.test' } } };
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('Storage blocked');
    };
  });
  await page.locator('#signupSubmit').click();
  await page.waitForFunction(() => document.getElementById('signupStatus').textContent.includes('Account created'));
  assert.equal(await page.locator('#signupNextStep').isVisible(), true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('https://signup.test/give?gclid=test-ad', { referer: 'https://www.google.com/' });
  await page.waitForFunction(() => typeof window.getAgapaySignupLanding === 'function');
  await page.getByRole('link', { name: 'Create My AGAPAY account' }).first().click();
  await page.waitForFunction(() => typeof window.getAgapaySignupLanding === 'function');
  assert.equal(await page.evaluate(() => window.getAgapaySignupLanding()), null);
  console.log('PASS - signup feedback and preservation of organic attribution across marketing pages');
} finally {
  await browser.close();
}
