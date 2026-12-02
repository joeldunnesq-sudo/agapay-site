import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { openParishFixture, origin } from './lib/parish-browser-fixture.mjs';
const browser = await chromium.launch({ headless: true });
let verified = 0;
const fixture = await openParishFixture(browser, undefined, {
  '/api/mfa/parish-authenticator': {
    body: { mfaRequired: true, enrollmentRequired: true, methods: ['totp'], pendingToken: 'synthetic-pending' },
  },
  '/api/mfa/enrollment/options': (request) => {
    assert.equal(request.postDataJSON().method, 'totp');
    return { body: { secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/AGAPAY?secret=JBSWY3DPEHPK3PXP' } };
  },
  '/api/mfa/enrollment/verify': (request) => {
    assert.equal(request.postDataJSON().code, '123456');
    verified++;
    return { body: { ok: true } };
  },
});
try {
  await fixture.open();
  await fixture.page.locator('#nav-settings').click();
  const button = fixture.page.getByRole('button', { name: 'Add authenticator app', exact: true });
  await button.click();
  await fixture.page.locator('#agapayMfaCode').waitFor();
  assert.equal(await fixture.page.locator('.agapay-mfa-secret strong').textContent(), 'JBSWY3DPEHPK3PXP');
  assert.equal(await fixture.page.locator('[data-mfa-action="passkey"]').count(), 0);
  await fixture.page.getByRole('button', { name: 'Cancel setup', exact: true }).click();
  await fixture.page.waitForFunction(() => !document.getElementById('agapayMfaDialog').open);
  assert.equal(verified, 0);
  await button.click();
  await fixture.page.locator('#agapayMfaCode').fill('123456');
  await fixture.page.getByRole('button', { name: 'Verify and continue', exact: true }).click();
  await fixture.page.waitForFunction(() =>
    document.getElementById('parishAuthenticatorStatus').textContent.includes('Authenticator added')
  );
  assert.equal(verified, 1);
  assert.equal(await button.isEnabled(), true);
  await fixture.page.evaluate(() => {
    // Platform admin enrollment options can omit the list of sign-in methods.
    window.AgapayMfa.runFlow(
      { mfaRequired: true, enrollmentRequired: true, pendingToken: 'synthetic-pending' },
      { enrollmentMethod: 'totp', required: false }
    ).catch(() => {});
  });
  await fixture.page.locator('#agapayMfaCode').waitFor();
  await fixture.page.getByRole('button', { name: 'Cancel setup', exact: true }).click();
  fixture.assertClean();
  console.log('PASS - Settings authenticator enrollment, cancellation, retry, and completion');
} finally {
  await fixture.close();
}

try {
  for (const width of [1280, 390]) {
    let sends = 0;
    let confirmations = 0;
    const login = await openParishFixture(browser, undefined, {
      '/api/parish/dashboard/synthetic-parish/session': {
        body: {
          mfaRequired: true,
          pendingToken: 'synthetic-email-pending',
          methods: ['email', 'passkey', 'totp', 'recovery'],
          emailHint: 'f•••@example.test',
        },
      },
      '/api/mfa/email/send': (request) => {
        assert.deepEqual(request.postDataJSON(), { pendingToken: 'synthetic-email-pending' });
        sends++;
        return { body: { ok: true } };
      },
      '/api/mfa/verify': (request) => {
        assert.deepEqual(request.postDataJSON(), {
          pendingToken: 'synthetic-email-pending',
          method: 'email',
          code: '123456',
        });
        confirmations++;
        return { body: { ok: true, token: 'verified-email-session' } };
      },
    });
    try {
      const { page } = login;
      await page.setViewportSize({ width, height: 844 });
      await page.goto(origin + '/give/login');
      await page.locator('#parishId').fill('synthetic-parish');
      await page.locator('#parishToken').fill('synthetic-password');
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      const emailButton = page.locator('[data-mfa-action="email"]');
      await emailButton.waitFor();
      assert.equal(await page.locator('[data-mfa-action]').first().getAttribute('data-mfa-action'), 'email');
      assert.match(await emailButton.getAttribute('class'), /agapay-mfa-primary/);
      assert.equal(await page.locator('[data-mfa-action="passkey"]').isVisible(), true);
      assert.equal(await page.locator('[data-mfa-action="totp"]').isVisible(), true);
      assert.equal(sends, 0);
      await emailButton.click();
      const codeInput = page.getByRole('textbox', { name: 'Emailed code' });
      await codeInput.waitFor();
      const dialog = await page.getByRole('dialog').boundingBox();
      assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= width);
      assert.equal(await codeInput.getAttribute('autocomplete'), 'one-time-code');
      assert.equal(await codeInput.evaluate((input) => input === document.activeElement), true);
      await page.getByRole('button', { name: 'Resend code' }).click();
      await page.getByText('Check your email for the new code.', { exact: true }).waitFor();
      assert.equal(sends, 2);
      await codeInput.fill('123456');
      const dashboardUrl = origin + '/parish/dashboard?parish=synthetic-parish';
      await page.route(dashboardUrl, (route) => route.fulfill({ status: 204 }));
      const dashboardRequest = page.waitForRequest(dashboardUrl);
      await page.getByRole('button', { name: 'Verify and continue' }).click();
      await dashboardRequest;
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem('agapay_parish_session_token')),
        'verified-email-session'
      );
      assert.equal(confirmations, 1);
      login.assertClean();
      console.log(`PASS - Parish email code sign-in at ${width}px`);
    } finally {
      await login.close();
    }

    const installed = width === 390;
    const myAgapay = await openParishFixture(browser, undefined, {
      '/api/donor/passkeys/authentication/options': {
        body: { options: { challenge: 'dGVzdA', userVerification: 'required' }, pendingToken: 'synthetic-passkey' },
      },
      '/api/donor/email-sign-in': (request) => {
        const { action, email, code } = request.postDataJSON();
        assert.equal(email, 'member@example.test');
        if (action === 'send') {
          assert.equal(code, undefined);
          return { body: { ok: true, message: 'If this email is verified in My AGAPAY, a code is on its way.' } };
        }
        assert.equal(action, 'verify');
        assert.equal(code, '123456');
        return { body: { ok: true, donor: { email }, token: 'synthetic-consumer-email-session' } };
      },
    });
    try {
      const { page } = myAgapay;
      await page.setViewportSize({ width, height: 844 });
      await page.route(origin + '/myagapay/login', async (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: await readFile(new URL('../public/myagapay/login.html', import.meta.url), 'utf8'),
        })
      );
      await page.route('https://unpkg.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
      await page.addInitScript((standalone) => {
        Object.defineProperty(navigator, 'standalone', { value: standalone });
        PublicKeyCredential.isConditionalMediationAvailable = async () => true;
        navigator.credentials.get = async (options) => {
          window.testMediation = options.mediation || 'device prompt';
          window.testUserVerification = options.publicKey.userVerification;
          throw new DOMException('Synthetic cancellation', 'NotAllowedError');
        };
      }, installed);
      await page.goto(origin + '/myagapay/login');
      await page.waitForFunction(() => window.testMediation);
      assert.equal(await page.evaluate(() => window.testMediation), installed ? 'device prompt' : 'conditional');
      assert.equal(await page.evaluate(() => window.testUserVerification), 'required');
      assert.equal(await page.getByRole('heading', { name: 'Email sign-in' }).isVisible(), true);
      await page.locator('#donorEmail').fill('member@example.test');
      await page.getByRole('button', { name: 'Email me a code' }).click();
      await page.getByRole('textbox', { name: 'Six-digit code' }).fill('123456');
      const destination = origin + '/myagapay/';
      await page.route(destination, (route) => route.fulfill({ status: 204 }));
      const opened = page.waitForRequest(destination);
      await page.getByRole('button', { name: 'Verify and sign in' }).click();
      await opened;
      const token = 'synthetic-consumer-email-session';
      assert.deepEqual(
        await page.evaluate(() => [
          sessionStorage.getItem('agapayDonorToken'),
          localStorage.getItem('agapayDonorToken'),
        ]),
        installed ? [token, null] : [null, token]
      );
      myAgapay.assertClean();
      console.log(`PASS - My AGAPAY passkey prompt and passwordless email sign-in at ${width}px`);
    } finally {
      await myAgapay.close();
    }
  }
} finally {
  await browser.close();
}
