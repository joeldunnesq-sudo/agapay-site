import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { captureBrowserErrors } from './lib/browser-error-gate.mjs';

const origin = 'https://agapay.test';
const account = '/myagapay/account';
const login = `/myagapay/login?next=${encodeURIComponent(account)}`;
const donor = { email: 'member@example.test', donorName: 'Test Member' };
const browser = await chromium.launch({ headless: true });

async function testSession({ source, standalone = false, width = 393 }) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    isMobile: width < 600,
    serviceWorkers: 'block',
  });
  const installed = Boolean(source);
  const start = installed ? `${login}&source=${source}` : login;
  const expectedToken = installed ? 'app-session' : 'browser-session';
  let passkeyRequests = 0;
  let rejectSession = false;
  const headers = [];

  try {
    await context.addInitScript(
      ({ standalone, donor }) => {
        localStorage.setItem('agapayDonorEmail', donor.email);
        localStorage.setItem('agapayDonorToken', 'browser-session');
        if (standalone) Object.defineProperty(navigator, 'standalone', { value: true });
        window.PublicKeyCredential.isConditionalMediationAvailable = async () => false;
        Object.defineProperty(navigator, 'credentials', {
          value: {
            get: async () => {
              if (window.cancelPasskey) throw new DOMException('Cancelled', 'NotAllowedError');
              const bytes = new Uint8Array([1]).buffer;
              return {
                id: 'fixture',
                rawId: bytes,
                type: 'public-key',
                getClientExtensionResults: () => ({}),
                response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes },
              };
            },
          },
        });
      },
      { standalone, donor }
    );
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.fulfill({ status: 204 });
      if (url.pathname === '/api/donor/passkeys/authentication/options') {
        passkeyRequests++;
        return route.fulfill({ json: { options: { challenge: 'AQ' }, pendingToken: 'challenge' } });
      }
      if (url.pathname === '/api/donor/passkeys/authentication/verify') {
        assert.equal(route.request().postDataJSON().pendingToken, 'challenge');
        return route.fulfill({ json: { donor, token: 'app-session', authMethod: 'passkey' } });
      }
      if (url.pathname === '/api/donor/dashboard') {
        const authorization = route.request().headers().authorization;
        headers.push(authorization);
        return authorization === `Bearer ${expectedToken}` && !rejectSession
          ? route.fulfill({ json: { donor } })
          : route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
      const filename = [account, '/myagapay/login'].includes(url.pathname) ? `${url.pathname}.html` : url.pathname;
      try {
        const body = await readFile(new URL(`../public${filename}`, import.meta.url));
        const contentType = filename.endsWith('.js')
          ? 'text/javascript'
          : filename.endsWith('.css')
            ? 'text/css'
            : 'text/html';
        return route.fulfill({ body, contentType });
      } catch {
        return route.fulfill({ status: 404 });
      }
    });

    const page = await context.newPage();
    const errors = captureBrowserErrors(page);
    const waitForAccount = (target) =>
      target.waitForFunction(() => document.getElementById('settingsName')?.value === 'Test Member');
    await page.goto(origin + start);
    if (installed) {
      await waitForAccount(page);
      assert.equal(passkeyRequests, 1);
      assert.deepEqual(
        await page.evaluate(() => [
          localStorage.getItem('agapayDonorToken'),
          sessionStorage.getItem('agapayDonorToken'),
        ]),
        ['browser-session', 'app-session']
      );

      const devtools = await context.newCDPSession(page);
      await devtools.send('Page.setWebLifecycleState', { state: 'frozen' });
      await devtools.send('Page.setWebLifecycleState', { state: 'active' });
      await devtools.detach();
      assert.equal(await page.evaluate(() => window.AGAPAYDonorSession.session().token), expectedToken);
      await page.reload();
      await waitForAccount(page);
      await page.goto(origin + start);
      await waitForAccount(page);
      assert.equal(passkeyRequests, 1, 'Revisiting the launcher in the open app does not trigger MFA');

      await page.close();
      const freshPage = await context.newPage();
      const freshErrors = captureBrowserErrors(freshPage);
      await freshPage.goto(origin + (standalone ? account : start));
      await waitForAccount(freshPage);
      assert.equal(passkeyRequests, 2, 'A fresh app context requires a passkey even with a stored browser session');

      rejectSession = true;
      await freshPage.addInitScript(() => {
        window.cancelPasskey = true;
      });
      await freshPage.reload();
      await freshPage.waitForURL(/\/myagapay\/login\?.*reason=session-expired/);
      await freshPage.getByText(/Biometric sign-in was not completed/).waitFor();
      assert.equal(await freshPage.evaluate(() => window.AGAPAYDonorSession.session().token), '');
      assert.equal(await freshPage.getByRole('button', { name: 'Email me a code' }).isVisible(), true);
      freshErrors.assertClean();
    } else {
      assert.equal(await page.getByRole('button', { name: 'Email me a code' }).isVisible(), true);
      assert.equal(passkeyRequests, 0);
      await page.goto(origin + account);
      await waitForAccount(page);
    }
    assert.ok(headers.length > 0 && headers.every((header) => header === `Bearer ${expectedToken}`));
    errors.assertClean();
  } finally {
    await context.close();
  }
}

try {
  await testSession({ source: 'pwa', standalone: true });
  await testSession({ source: 'ios-app' });
  await testSession({ source: 'play-app' });
  await testSession({ width: 1440 });
  console.log(
    'PASS - installed My AGAPAY preserves the open session and prompts on a fresh launch, with browser sign-in intact'
  );
} finally {
  await browser.close();
}
