import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
await context.addInitScript(() => {
  if (!location.pathname.startsWith('/give/embed/')) return;
  Object.defineProperty(window, 'isSecureContext', { value: false });
  Object.defineProperty(crypto, 'subtle', { value: undefined });
  Object.defineProperty(crypto, 'randomUUID', { value: undefined });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const files = new Map([
  ['/giving-box.js', ['public/giving-box.js', 'text/javascript']],
  ['/give/embed/test', ['public/give/embed.html', 'text/html']],
  ['/give/embed/general-only', ['public/give/embed.html', 'text/html']],
  ['/give/embed.css', ['public/give/embed.css', 'text/css']],
  ['/give/embed.js', ['public/give/embed.js', 'text/javascript']],
  ['/give/checkout-attempt.js', ['public/give/checkout-attempt.js', 'text/javascript']],
]);
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === 'website.test') {
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><style>
      .custom { --agapay-giving-primary: #345678; --agapay-giving-background: #182028;
        --agapay-giving-surface: #283038; --agapay-giving-text: #eeeeee;
        --agapay-giving-font: Arial, sans-serif; --agapay-giving-heading-font: Georgia, serif;
        --agapay-giving-accent: #aabbcc; }
      </style><div class="custom" data-agapay-giving="test" data-loading="eager"></div>
      <div data-agapay-giving="general-only" data-loading="eager"></div>
      <script src="https://localhost/giving-box.js"></script>`,
    });
  }
  if (url.hostname === 'localhost' && files.has(url.pathname)) {
    const [path, contentType] = files.get(url.pathname);
    return route.fulfill({ contentType, body: await readFile(new URL(`../${path}`, import.meta.url)) });
  }
  if (url.hostname === 'localhost' && url.pathname === '/api/parishes') {
    const id = url.searchParams.get('id');
    return route.fulfill({
      json: {
        parish: {
          id,
          name: 'Test Parish',
          designatedFundsEnabled: id === 'test',
          funds: [
            { id: 'benevolence', name: 'Benevolence Fund' },
            { id: 'general', name: 'General Operating Fund' },
            { code: 'building', name: 'Building Fund' },
            { id: 'vigil', reportCode: 'candle', name: 'Vigil Lights' },
            { id: 'inactive', name: 'Inactive Fund', active: false },
            { id: 'disabled', name: 'Disabled Fund', enabled: false },
          ],
        },
      },
    });
  }
  if (url.hostname === 'localhost' && url.pathname === '/api/create-checkout-session') {
    return route.fulfill({ json: { message: 'Checkout intercepted by test.' } });
  }
  return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
});

try {
  await page.goto('https://website.test');
  const custom = page.frameLocator('iframe').nth(0);
  const defaults = page.frameLocator('iframe').nth(1);
  await custom.locator('#continueButton:enabled').waitFor();
  await defaults.locator('#continueButton:enabled').waitFor();
  // Theme messages and CSS transitions complete asynchronously, especially in CI.
  const assertCss = async (locator, property, expected) => {
    const deadline = Date.now() + 5000;
    let actual;
    do {
      actual = await locator.evaluate((node, prop) => getComputedStyle(node)[prop], property);
      if (actual === expected) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (Date.now() < deadline);
    assert.equal(actual, expected, `Expected final ${property}`);
  };
  await assertCss(custom.locator('.giving-box'), 'backgroundColor', 'rgb(24, 32, 40)');
  await assertCss(custom.locator('[data-amount="50"]'), 'backgroundColor', 'rgb(52, 86, 120)');
  await assertCss(custom.locator('#continueButton'), 'backgroundColor', 'rgb(170, 187, 204)');
  await assertCss(custom.locator('#customAmount'), 'fontFamily', 'Arial, sans-serif');
  await assertCss(defaults.locator('[data-amount="50"]'), 'backgroundColor', 'rgb(7, 26, 42)');
  const fund = custom.getByRole('combobox', { name: 'Fund', exact: true });
  assert.deepEqual(await fund.locator('option').allTextContents(), [
    'General Operating Fund',
    'Benevolence Fund',
    'Building Fund',
  ]);
  assert.deepEqual(await defaults.locator('#fundSelect option').allTextContents(), ['General Operating Fund']);
  assert.equal(await fund.inputValue(), '');
  await assertCss(fund, 'backgroundColor', 'rgb(40, 48, 56)');
  await custom.locator('#continueButton').click();
  await custom.locator('#firstName').waitFor();
  assert.equal(await custom.locator('#summaryFund').textContent(), 'General Operating Fund');
  await assertCss(custom.locator('#firstName'), 'backgroundColor', 'rgb(40, 48, 56)');
  await assertCss(custom.locator('#detailsStepTitle'), 'fontFamily', 'Georgia, serif');
  await page.evaluate(() => {
    document.querySelector('.custom').style.setProperty('--agapay-giving-primary', '#123456');
    window.AGAPAYGivingBox.refreshTheme();
  });
  await custom.locator('#backButton').click();
  await assertCss(custom.locator('[data-amount="50"]'), 'backgroundColor', 'rgb(18, 52, 86)');
  // Invalid color values cannot introduce arbitrary CSS; unlisted properties are ignored.
  await page.evaluate(() =>
    document.querySelector('iframe').contentWindow.postMessage(
      {
        type: 'agapay:giving-box-theme',
        theme: { primary: 'red; display:none', display: 'none', font: 'url(https://bad.test/font)' },
      },
      'https://localhost'
    )
  );
  await custom.locator('#continueButton').click();
  await assertCss(custom.locator('#detailsStepTitle'), 'color', 'rgb(7, 26, 42)');
  assert.equal(await custom.locator('#donorForm').isVisible(), true);

  for (const { width, fundId, fundName, frequency } of [
    { width: 1280, fundId: 'building', fundName: 'Building Fund', frequency: 'monthly' },
    { width: 375, fundId: 'benevolence', fundName: 'Benevolence Fund', frequency: 'once' },
    { width: 375, fundId: '', fundName: 'General Operating Fund', frequency: 'once' },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await custom.locator('#backButton').click();
    await fund.selectOption(fundId);
    await custom.locator(`[data-frequency="${frequency}"]`).click();
    await custom.locator('#continueButton').click();
    assert.equal(await custom.locator('#summaryFund').textContent(), fundName);
    await custom.locator('#backButton').click();
    assert.equal(await fund.inputValue(), fundId);
    assert.equal(
      await fund.evaluate((node) => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      'The embed must fit its iframe width'
    );
    await custom.locator('#continueButton').click();
    await custom.locator('#firstName').fill('Test');
    await custom.locator('#email').fill('giver@example.com');
    const [request] = await Promise.all([
      page.waitForRequest((candidate) => new URL(candidate.url()).pathname === '/api/create-checkout-session'),
      custom.locator('#checkoutButton').click(),
    ]);
    const payload = request.postDataJSON();
    assert.match(request.headers()['idempotency-key'], /^[a-f0-9-]{36}$/);
    assert.equal(payload.giftType, fundId ? 'fund' : 'stewardship');
    assert.equal(payload.fundId, fundId);
    assert.equal(payload.fund, fundId ? fundName : '');
    assert.equal(payload.frequency, frequency);
    assert.equal(payload.source, 'embed');
    await custom.getByText('Checkout intercepted by test.').waitFor();
    assert.equal(
      await custom.locator('#checkoutButton').evaluate(() => sessionStorage.getItem('agapay.giving.checkout.embed')),
      null,
      'a context without SubtleCrypto keeps gift details out of browser storage'
    );
  }

  // Exercise the actual dashboard dialog and copied snippet without backend fixtures.
  await page.setViewportSize({ width: 1280, height: 900 });
  const dashboard = await readFile(new URL('../public/parish/dashboard.html', import.meta.url), 'utf8');
  assert.match(dashboard, /openGivingEmbedTheme\(\)/);
  await page.setContent('<main></main>');
  for (const file of ['style.css', 'redesign.css']) {
    await page.addStyleTag({ content: await readFile(new URL(`../public/parish/${file}`, import.meta.url), 'utf8') });
  }
  await page.evaluate(() => {
    window.dedicatedGivingEmbedUrl = () => 'https://localhost/give/embed/test?preview=parish';
    window.givingEmbedSnippet = () =>
      '<div data-agapay-giving="test"></div><script src="https://localhost/giving-box.js"></script>';
    window.setStatus = () => {};
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.copiedSnippet = value;
        },
      },
    });
  });
  await page.addScriptTag({
    content: await readFile(new URL('../public/parish/features/giving/embed-theme.js', import.meta.url), 'utf8'),
  });
  await page.evaluate(() => openGivingEmbedTheme());
  await page.frameLocator('#givingThemePreview').locator('#continueButton').waitFor();
  if (process.env.GIVING_THEME_SCREENSHOT) await page.screenshot({ path: process.env.GIVING_THEME_SCREENSHOT });
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(
    await page.locator('#givingThemeDialog').evaluate((node) => node.scrollWidth <= node.clientWidth),
    true,
    'Mobile editor must not overflow horizontally'
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page
    .locator('#givingThemeCss')
    .fill('--agapay-giving-primary: #345678;\n--agapay-giving-font: Arial, sans-serif;');
  await page.getByRole('button', { name: 'Copy styled embed code' }).click();
  const snippet = await page.evaluate(() => window.copiedSnippet);
  assert.match(snippet, /\.parish-giving-embed \{/);
  assert.match(snippet, /--agapay-giving-primary: #345678/);
  assert.match(snippet, /class="parish-giving-embed" data-agapay-giving="test"/);
  await page.locator('#givingThemeCss').fill('display: none;');
  await page.getByRole('button', { name: 'Update preview' }).click();
  assert.match(await page.locator('#givingThemeStatus').textContent(), /Use only the listed/);
  assert.deepEqual(errors, []);
  console.log(
    'Giving embed browser tests passed: cross-origin themes, desktop and mobile fund checkout, validation, dashboard copy.'
  );
} finally {
  await browser.close();
}
