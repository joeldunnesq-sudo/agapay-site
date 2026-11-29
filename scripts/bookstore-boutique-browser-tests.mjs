import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const donor = { email: 'bookstore@example.test', donorName: 'Bookstore Member', defaultParishId: 'parish-a' };
const parishes = [
  { id: 'parish-a', name: 'Holy Trinity', city: 'Chicago', state: 'IL' },
  { id: 'parish-b', name: 'Saint Nicholas', city: 'Madison', state: 'WI' },
];
const product = (id, name, category, price, extra = {}) => ({
  id,
  variantId: `variant-${id}`,
  name,
  category,
  categoryLabel: category,
  description: 'Chosen with care by your parish.',
  priceCents: price,
  regularPriceCents: price,
  stockQuantity: 4,
  trackInventory: true,
  fulfillmentType: 'physical_pickup',
  ...extra,
});
let sale = true;
let bookstoreEnabled = true;
let activeParish = parishes[0];
const products = () => [
  product('book', 'Daily Prayers', 'book', sale ? 1800 : 2400, {
    regularPriceCents: 2400,
    onSale: sale,
    savingsPercent: 25,
    imageUrl: '/images/app/bookstore-still-life.png',
    unitsSold: 12,
  }),
  product('icon', 'Christ Pantocrator', 'icon', 3800),
  product('rope', 'Prayer Rope', 'prayer_rope', 1800),
  product('candle', 'Beeswax Candles', 'candle', 1600, { stockQuantity: 0 }),
];
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, serviceWorkers: 'block' });
  const checkout = [];
  const guestCheckout = [];
  const catalogParishes = [];
  const isbnLookups = [];
  const featureRequests = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'agapay.test') return route.fulfill({ status: 204, body: '' });
    if (url.pathname.startsWith('/api/')) {
      let payload = {};
      if (url.pathname === '/api/donor/dashboard') {
        if (route.request().method() === 'PATCH')
          activeParish = parishes.find((p) => p.id === route.request().postDataJSON().defaultParishId);
        payload = { donor: { ...donor, defaultParishId: activeParish.id }, parish: activeParish };
      }
      if (url.pathname.includes('/parishes')) payload = { parishes };
      if (url.pathname === '/api/public/bookstore/parish-a') {
        if (route.request().method() === 'POST') {
          guestCheckout.push(route.request().postDataJSON());
          return route.fulfill({ status: 422, json: { error: 'Guest checkout captured by test.' } });
        }
        return route.fulfill({ json: { available: true, parish: { name: 'Holy Trinity' }, products: products() } });
      }
      if (url.pathname === '/api/donor/bookstore/isbn-lookup') {
        isbnLookups.push([url.searchParams.get('isbn'), route.request().headers()['x-agapay-parish-id']]);
        payload = { found: true, product: product('b-book', 'Saint Nicholas Book', 'book', 1200) };
      }
      if (url.pathname === '/api/donor/bookstore/request-feature') {
        featureRequests.push(route.request().postDataJSON());
        if (featureRequests.length === 1) {
          return route.fulfill({ status: 503, json: { error: 'Unable to send your request. Please try again.' } });
        }
        return route.fulfill({ status: 201, json: { ok: true, alreadySent: false } });
      }
      if (url.pathname === '/api/donor/bookstore') {
        if (route.request().method() === 'POST') {
          checkout.push(route.request().postDataJSON());
          payload = { message: 'Checkout captured by test; no payment created.' };
        } else {
          const parishId = route.request().headers()['x-agapay-parish-id'];
          catalogParishes.push(parishId);
          payload = {
            available: bookstoreEnabled,
            featureRequestSent: featureRequests.length > 1 && parishId === 'parish-a',
            products: !bookstoreEnabled
              ? []
              : parishId === 'parish-b'
                ? [product('b-book', 'Saint Nicholas Book', 'book', 1200)]
                : products(),
            orders: [],
          };
        }
      }
      return route.fulfill({ json: payload });
    }
    let filename = url.pathname === '/parish-a/bookstore' ? '/bookstore/index.html' : url.pathname;
    if (!filename.split('/').at(-1).includes('.')) filename += '.html';
    try {
      return route.fulfill({
        body: await readFile(new URL(`../public${filename}`, import.meta.url)),
        contentType: filename.endsWith('.js')
          ? 'text/javascript'
          : filename.endsWith('.css')
            ? 'text/css'
            : filename.endsWith('.png')
              ? 'image/png'
              : filename.endsWith('.webp')
                ? 'image/webp'
                : 'text/html',
      });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  const page = await context.newPage();
  const assertCentered = async (selector) => {
    const bounds = await page.locator(selector).boundingBox();
    const viewport = page.viewportSize();
    assert.ok(
      bounds && Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) < 2,
      `${selector} horizontally centered`
    );
    assert.ok(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) < 2, `${selector} vertically centered`);
  };
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  await page.addInitScript(
    ({ donor }) => {
      localStorage.setItem('agapayDonorEmail', donor.email);
      localStorage.setItem('agapayDonorToken', 'test-session');
      localStorage.setItem('agapayDonorProfile', JSON.stringify(donor));
    },
    { donor }
  );
  await page.goto('https://agapay.test/myagapay/bookstore');
  const catalog = page.locator('#bookstoreProductCatalog');
  const hero = page.locator('.boutique-editorial');
  const exploreIcons = hero.getByRole('button', { name: 'Explore icons' });
  await mkdir('output', { recursive: true });
  await catalog.getByText('Daily Prayers', { exact: true }).waitFor();
  await exploreIcons.waitFor({ state: 'visible' });
  assert.equal(await catalog.locator('.bookstore-sale-ribbon').textContent(), 'Sale · 25% off');
  assert.equal(await catalog.locator('del').textContent(), '$24.00');
  assert.equal(await catalog.locator('.bookstore-price-sale strong').textContent(), '$18.00');
  assert.equal(await catalog.locator('.is-unavailable button.bookstore-product-add').isDisabled(), true);
  await page.screenshot({ path: 'output/bookstore-integrated-sale.png', fullPage: true });
  await page.locator('.bookstore-category-toggle').click();
  await assertCentered('#bookstoreCategoryDialog');
  await page.locator('#bookstoreCategoryFilters').getByRole('button', { name: /Sale/ }).click();
  assert.equal(await catalog.locator('article').count(), 1);
  await catalog.getByRole('button', { name: 'View details for Daily Prayers' }).click();
  const detail = page.locator('#bookstoreDetail');
  await assertCentered('#bookstoreDetail');
  assert.match(await detail.textContent(), /Sale · 25% off/);
  await detail.getByRole('button', { name: 'Add to your cart' }).click();
  assert.equal(await page.locator('#bookstoreBagCount').textContent(), '1');
  assert.equal(await page.locator('#bookstoreCartTotal').textContent(), '$18.00');
  const confirmation = page.locator('#bookstoreItemsInHand');
  const checkoutButton = page.getByRole('button', { name: 'Checkout all items' });
  await checkoutButton.click();
  assert.equal(await confirmation.evaluate((input) => input.validity.valueMissing), true);
  assert.equal(checkout.length, 0);
  await confirmation.check();
  await page.locator('#bookstoreCoverFees').uncheck();
  await checkoutButton.click();
  await page.waitForFunction(() => document.querySelector('#donorStatus').textContent.includes('captured'));
  assert.equal(checkout[0].parishId, 'parish-a');
  assert.deepEqual(checkout[0].items, [{ productId: 'book', variantId: 'variant-book', quantity: 1 }]);
  assert.equal(checkout[0].coverFees, false);
  assert.equal(checkout[0].itemsInHand, true);
  await catalog.getByRole('button', { name: 'Save Daily Prayers' }).click();
  await page.locator('#bookstoreSavedToggle').click();
  assert.equal(await catalog.locator('article').count(), 1);
  await page.locator('#bookstoreSavedToggle').click();
  await page.locator('.bookstore-category-toggle').click();
  await page.locator('#bookstoreCategoryFilters').getByRole('button', { name: /^All / }).click();
  await page.locator('#bookstoreSort').selectOption('high');
  assert.match(await catalog.locator('article').first().textContent(), /Christ Pantocrator/);
  await page.locator('#bookstoreProductSearch').fill('rope');
  assert.equal(await catalog.locator('article').count(), 1);
  await page.locator('#bookstoreProductSearch').fill('');
  // End a sale in the backing fixture, then verify a fresh fetch removes the discount.
  sale = false;
  await page.reload();
  await catalog.getByText('Daily Prayers', { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('#bookstoreProductCatalog .bookstore-sale-ribbon'));
  assert.equal(await catalog.locator('del').count(), 0);
  assert.equal(await page.locator('#bookstoreCategoryFilters').getByRole('button', { name: /Sale/ }).count(), 0);
  await mkdir('output', { recursive: true });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: 'output/bookstore-integrated-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await catalog.getByRole('button', { name: 'View details for Daily Prayers' }).click();
  await assertCentered('#bookstoreDetail');
  await detail.getByRole('button', { name: 'Add to your cart' }).click();
  await page.locator('#bookstoreMobileCartBar').click();
  assert.equal(await page.locator('#bookstoreCartPanel').evaluate((el) => el.inert), false);
  await checkoutButton.click();
  assert.equal(await confirmation.evaluate((input) => input.validity.valueMissing), true);
  assert.equal(checkout.length, 1);
  await confirmation.check();
  await checkoutButton.click();
  await page.waitForFunction(() => document.querySelector('#donorStatus').textContent.includes('captured'));
  assert.equal(checkout[1].itemsInHand, true);
  await page.getByRole('button', { name: 'Close cart', exact: true }).first().click();
  assert.equal(await page.locator('#bookstoreCartPanel').evaluate((el) => el.inert), true);
  await page.locator('#bookstoreParishTrigger').click();
  await page
    .locator('#bookstoreParishOptions')
    .getByRole('option', { name: /Saint Nicholas/ })
    .click();
  await catalog.getByText('Saint Nicholas Book', { exact: true }).waitFor();
  assert.equal(await page.locator('#bookstoreBagCount').textContent(), '0');
  assert.equal(await catalog.getByText('Daily Prayers', { exact: true }).count(), 0);
  assert.ok(catalogParishes.includes('parish-b'));
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  assert.equal(await page.locator('.bookstore-orders-card').isVisible(), true);
  assert.equal(await catalog.isVisible(), false);
  await page.getByRole('button', { name: 'Shop', exact: true }).click();
  await page.locator('.bookstore-manual-panel summary').click();
  await page.locator('#bookstoreCategory').selectOption('other');
  await page.locator('#bookstoreField_description').fill('Parish prayer booklet');
  await page.locator('#bookstorePrice').fill('8');
  await page.getByRole('button', { name: 'Add item to cart', exact: true }).click();
  assert.equal(await page.locator('#bookstoreBagCount').textContent(), '1');
  assert.equal(await page.locator('#bookstoreCartTotal').textContent(), '$8.00');
  await page.locator('.boutique-bag').click();
  assert.equal(await page.locator('#bookstoreCartPanel').evaluate((el) => el.inert), false);
  await page.getByRole('button', { name: 'Close cart', exact: true }).first().click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: 'output/bookstore-integrated-mobile.png', fullPage: true });
  await page.evaluate(() => {
    Object.defineProperty(window, 'BarcodeDetector', { configurable: true, value: undefined });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').fillRect(0, 0, 10, 10);
      return canvas.captureStream(1);
    };
    HTMLMediaElement.prototype.play = async () => {};
    window.ZXing = {
      BrowserMultiFormatReader: class {
        async decodeFromStream(stream, video, callback) {
          if (!stream.active) throw new Error('Expected an active scanner stream');
          video.srcObject = stream;
          callback({ getText: () => '0123456789012' });
          callback({ getText: () => '9780140449136' });
        }
        reset() {}
      },
    };
  });
  await page.getByRole('button', { name: 'Scan book barcode' }).click();
  await page.locator('#donorStatus').filter({ hasText: 'Saint Nicholas Book found in the parish catalog' }).waitFor();
  assert.deepEqual(isbnLookups, [['9780140449136', 'parish-b']]);
  assert.equal(await page.locator('#bookstoreScannerOverlay').isVisible(), false);
  assert.equal(await page.locator('#bookstoreScannerVideo').evaluate((video) => video.srcObject), null);
  assert.equal(await page.locator('#bookstoreBagCount').textContent(), '2');

  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  assert.equal(await hero.isVisible(), false);
  bookstoreEnabled = false;
  await page.getByRole('button', { name: 'Change church bookstore' }).click();
  await page.getByRole('option', { name: /Holy Trinity/ }).click();
  const setup = page.locator('#bookstoreUnavailableNotice');
  const unavailable = setup.getByText('Bookstore checkout isn’t enabled for this parish.', { exact: true });
  const cart = page.locator('.app-header-actions').getByRole('button', { name: 'Open shopping cart' });
  const search = page.getByRole('searchbox', { name: 'Search parish bookstore' });
  const scan = page.getByRole('button', { name: 'Scan book barcode' });
  const requestCheckout = page.getByRole('button', { name: 'Ask parish to enable Bookstore' });
  await unavailable.waitFor();
  assert.equal(await hero.isVisible(), true);
  assert.equal(await page.locator('.bookstore-orders-card').isVisible(), false);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await unavailable.waitFor();
    await hero.getByRole('heading', { name: 'Your prayer corner starts here.' }).waitFor();
    assert.equal(await hero.evaluate((section) => getComputedStyle(section).backgroundColor), 'rgb(232, 238, 241)');
    assert.equal(await exploreIcons.isVisible(), false);
    assert.equal(await page.locator('#bookstoreForm').isVisible(), false);
    assert.equal(await setup.locator('img, button').count(), 0);
    assert.equal(await requestCheckout.isVisible(), true);
    const buttonBounds = await requestCheckout.boundingBox();
    const noticeBounds = await setup.boundingBox();
    assert.ok(buttonBounds.y >= noticeBounds.y + noticeBounds.height);
    assert.ok(Math.abs(buttonBounds.x + buttonBounds.width / 2 - noticeBounds.x - noticeBounds.width / 2) < 2);
    assert.ok(buttonBounds.height >= 44);
    for (const control of [cart, search, scan]) {
      assert.equal(await control.isVisible(), true);
      assert.equal(await control.isDisabled(), true);
    }
    assert.equal(await page.getByRole('button', { name: 'Change church bookstore' }).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.waitForFunction(() => document.documentElement.dataset.myagapayPageReady === 'true');
    await page.screenshot({ path: `output/bookstore-unavailable-${width}.png` });

    const guest = await context.newPage();
    await guest.setViewportSize({ width, height: 900 });
    await guest.goto('https://agapay.test/parish-a/bookstore');
    await guest
      .locator('#products')
      .getByRole('button', { name: /Daily Prayers/ })
      .click();
    await guest.getByLabel('Name', { exact: true }).fill('Guest Shopper');
    await guest.getByLabel('Email for receipt').fill('guest@example.test');
    const guestConfirmation = guest.getByRole('checkbox', { name: /I have all the items with me/ });
    const guestCheckoutButton = guest.getByRole('button', { name: /Continue to secure checkout/ });
    const checkoutCount = guestCheckout.length;
    await guestCheckoutButton.click();
    assert.equal(await guestConfirmation.evaluate((input) => input.validity.valueMissing), true);
    assert.equal(guestCheckout.length, checkoutCount);
    await guestConfirmation.check();
    await guestCheckoutButton.click();
    await guest.getByText('Guest checkout captured by test.').waitFor();
    assert.equal(guestCheckout.at(-1).itemsInHand, true);
    await guest.close();
  }
  await requestCheckout.click();
  await page.getByText('Unable to send your request. Please try again.', { exact: true }).waitFor();
  assert.equal(await requestCheckout.isEnabled(), true);
  await requestCheckout.click();
  await page.getByText('Your parish will see your request in its dashboard.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Request sent' }).isDisabled(), true);
  await page.reload();
  await page.getByRole('button', { name: 'Request sent' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Request sent' }).isDisabled(), true);
  assert.deepEqual(featureRequests, [{ parishId: 'parish-a' }, { parishId: 'parish-a' }]);
  bookstoreEnabled = true;
  await page.getByRole('button', { name: 'Change church bookstore' }).click();
  await page.getByRole('option', { name: /Saint Nicholas/ }).click();
  await catalog.getByText('Saint Nicholas Book', { exact: true }).waitFor();
  assert.equal(await exploreIcons.isVisible(), true);
  assert.equal(await setup.isVisible(), false);
  assert.equal(await page.locator('#bookstoreFeatureRequest').isVisible(), false);
  for (const control of [cart, search, scan]) assert.equal(await control.isEnabled(), true);
  assert.deepEqual(errors, []);
  console.log(
    'PASS - integrated bookstore sale display, details, saved items, sorting, search, checkout payload, sale removal, mobile cart and parish isolation'
  );
} finally {
  await browser.close();
}
