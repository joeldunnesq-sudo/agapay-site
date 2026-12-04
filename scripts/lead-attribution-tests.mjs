import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import { contactTestStore } from './lib/contact-test-store.mjs';
import { memoryRateLimiter } from './lib/memory-rate-limiter.mjs';
import { handleContact } from '../src/handlers/contact.js';
import { handleDonorSignup } from '../src/handlers/donor-authentication.js';
import { handleDonorVerify, handleDonorVerifyPage } from '../src/handlers/donor-password-recovery.js';
import { loadDonor } from '../src/lib/core.js';
import * as attribution from '../public/attribution-core.js';
import { attributionEmail } from '../src/lib/lead-attribution.js';
import { sanitizePublicRegistrationInput } from '../src/lib/registration-intake.js';
import { sendAdminRegistrationNotice } from '../src/lib/parish-notifications.js';

const browserSource = transformSync(readFileSync('public/attribution.js', 'utf8'), {
  loader: 'js',
  format: 'cjs',
  target: 'es2022',
}).code;
function storage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) || null, setItem: (key, value) => data.set(key, value), data };
}
function page(url, referrer = '', localStorage = storage()) {
  const context = vm.createContext({
    URL,
    Date,
    module: { exports: {} },
    require(specifier) {
      assert.equal(specifier, './attribution-core.js');
      return attribution;
    },
    window: { location: new URL(url), localStorage },
    document: { referrer },
  });
  vm.runInContext(browserSource, context);
  return { ...context.module.exports.getAttribution(), signupLanding: context.window.getAgapaySignupLanding() };
}
const base = 'https://agapay.app';
const chatStore = storage();
const chat = page(`${base}/give?utm_source=chatgpt.com`, '', chatStore);
assert.equal(chat.firstTouch.category, 'ChatGPT / Organic AI');
assert.equal(chat.lastTouch.source, 'chatgpt.com');
const directReturn = page(`${base}/contact`, '', chatStore);
assert.equal(directReturn.firstTouch.timestamp, chat.firstTouch.timestamp);
assert.equal(directReturn.firstTouch.category, 'ChatGPT / Organic AI');
assert.equal(directReturn.lastTouch.category, 'Direct');
assert.equal(directReturn.lastTouch.page, `${base}/contact`);
const metaStore = storage();
const metaUrl = `${base}/give?utm_source=facebook&utm_medium=paid&utm_campaign=agapay-give&utm_content=video&utm_term=parish`;
const meta = page(metaUrl, 'https://www.facebook.com/posts/123?private=secret', metaStore);
page(`${base}/about`, metaUrl, metaStore);
const demo = page(`${base}/give/request-demo`, `${base}/about`, metaStore);
assert.equal(demo.firstTouch.category, 'Meta / Paid');
assert.equal(demo.lastTouch.category, 'Meta / Paid');
assert.equal(demo.lastTouch.campaign, 'agapay-give');
assert.equal(demo.lastTouch.term, 'parish');
assert.equal(demo.lastTouch.currentUtms.source, '');
assert.equal(demo.lastTouch.referringUrl, `${base}/about`);
assert.equal(demo.lastTouch.rawReferrer, 'https://www.facebook.com/posts/123');
const decorated = page(
  `${base}/contact?utm_source=facebook&utm_medium=paid&utm_campaign=agapay-give`,
  `${base}/about`,
  metaStore
);
assert.equal(decorated.lastTouch.rawReferrer, meta.firstTouch.rawReferrer);
assert.equal(page(`${base}/myagapay/signup`, `${base}/contact`, metaStore).signupLanding.campaign, 'agapay-give');
assert.equal(page(`${base}/myagapay/signup?utm_campaign=winter-email`).signupLanding.campaign, 'winter-email');
assert.equal(page(base, 'https://www.google.com/search?q=private').firstTouch.category, 'Google / Organic');
assert.equal(page(base).firstTouch.category, 'Direct');
assert.equal(page(base, 'https://www.oca.org/news').firstTouch.category, 'Referral');
assert.equal(page(`${base}?utm_source=outreach&utm_medium=email`).firstTouch.category, 'Email');
assert.equal(page(base, 'https://gemini.google.com/').firstTouch.category, 'Other AI Referral');
assert.equal(page(base, 'https://google.com.evil.example/').firstTouch.category, 'Referral');
const blocked = {
  getItem() {
    throw Error('blocked');
  },
  setItem() {
    throw Error('blocked');
  },
};
assert.equal(page(`${base}?utm_source=chatgpt.com`, '', blocked).firstTouch.category, 'ChatGPT / Organic AI');
const corrupt = storage();
corrupt.setItem('agapay.attribution.first.v1', 'not json');
assert.equal(page(base, '', corrupt).firstTouch.category, 'Direct');
const expired = storage();
expired.setItem(
  'agapay.attribution.first.v1',
  JSON.stringify({ ...chat.firstTouch, timestamp: '2000-01-01T00:00:00Z' })
);
assert.equal(page(base, '', expired).firstTouch.category, 'Direct');
assert.equal(attribution.cleanUrl('javascript:alert(1)'), '');
assert.equal(
  attribution.cleanUrl('https://user:password@example.com/page?email=private#token'),
  'https://example.com/page'
);
assert.equal(attribution.sanitizeAttribution({ firstTouch: { page: 'bad', timestamp: 'bad' } }), null);
const poisoned = attribution.sanitizeAttribution({
  firstTouch: { ...chat.firstTouch, category: 'Injected', campaign: '<img src=x>\nBcc:evil' },
  lastTouch: chat.lastTouch,
});
assert.equal(poisoned.firstTouch.category, 'ChatGPT / Organic AI');
assert.doesNotMatch(poisoned.firstTouch.campaign, /[<>\n]/);
assert.match(attributionEmail(poisoned).html, /Referral Attribution/);
assert.doesNotMatch(attributionEmail(poisoned).html, /<img/);
assert.doesNotMatch(attributionEmail(chat).text, /UTM Campaign:/);
assert.match(attributionEmail(demo).text, /UTM Campaign: agapay-give/);
assert.equal(attributionEmail(null).text, '');
assert.equal(sanitizePublicRegistrationInput({ attribution: demo }).attribution.firstTouch.category, 'Meta / Paid');
assert.equal(sanitizePublicRegistrationInput({ notes: 'Legacy' }).notes, 'Legacy');

// Exercise the actual exported handler, including validation, persistence and email.
const { db, env } = contactTestStore();
const emails = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (_url, options) => {
  emails.push(JSON.parse(options.body));
  return new Response('{"id":"local-test"}');
};
async function submit(value, bindings = env) {
  return handleContact(
    new Request(`${base}/api/contact`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Test',
        email: 'test@example.com',
        message: 'Demo please',
        submissionId: crypto.randomUUID(),
        ...value,
      }),
    }),
    bindings
  );
}
assert.equal((await submit({ attribution: demo })).status, 200);
const saved = JSON.parse(db.prepare('SELECT data FROM contact_leads').get().data);
assert.equal(saved.attribution.firstTouch.source, 'facebook');
assert.equal(saved.attribution.lastTouch.page, `${base}/give/request-demo`);
assert.equal(saved.attribution.lastTouch.timestamp, saved.submittedAt);
assert.ok(emails[0].to.includes('onboarding@agapay.app'));
assert.match(emails[0].text, /First touch: Meta \/ Paid/);
assert.match(emails[0].html, /Conversion page:/);
assert.equal((await submit({})).status, 200);
assert.equal((await submit({ attribution: { firstTouch: 'broken' } })).status, 200);
assert.equal((await submit({ attribution: directReturn }, { ...env, AGAPAY_DB: null })).status, 503);
try {
  let registrationEmail;
  globalThis.fetch = async (_url, options) => {
    registrationEmail = JSON.parse(options.body);
    return new Response('{"id":"local-test"}', { status: 200 });
  };
  await sendAdminRegistrationNotice(
    { RESEND_API_KEY: 'local-test', AGAPAY_REGISTRATION_NOTIFY_EMAIL: 'hello@agapay.app' },
    base,
    {
      reference: 'TEST',
      parishName: 'Test',
      subscriptionTier: 'starter',
      attribution: attribution.sanitizeAttribution(demo),
    }
  );
  assert.deepEqual(registrationEmail.to, ['hello@agapay.app', 'onboarding@agapay.app']);
  assert.match(registrationEmail.text, /First touch: Meta \/ Paid/);
  assert.match(registrationEmail.html, /Last touch: Meta \/ Paid/);
  await sendAdminRegistrationNotice({ RESEND_API_KEY: 'local-test' }, base, { reference: 'LEGACY' });
  assert.doesNotMatch(registrationEmail.text, /Referral Attribution/);
} finally {
  globalThis.fetch = originalFetch;
}
db.close();

const donorStore = new Map();
const donorEnv = {
  AGAPAY_TEST_MODE: '1',
  AGAPAY_RATE_LIMITER: memoryRateLimiter(),
  AGAPAY_REGISTRATIONS: {
    get: async (key) => donorStore.get(key) ?? null,
    put: async (key, value) => donorStore.set(key, value),
  },
};
const email = 'organic-signup@example.test';
const signup = await handleDonorSignup(
  new Request(`${base}/api/donor/signup`, {
    method: 'POST',
    body: JSON.stringify({
      email,
      donorName: 'Synthetic Member',
      password: 'synthetic-password',
      termsAccepted: true,
      signupLanding: {
        page: `${base}/tithing/?utm_term=example`,
        rawReferrer: 'https://www.google.com',
        timestamp: new Date().toISOString(),
      },
    }),
  }),
  donorEnv
);
assert.equal(signup.status, 201);
const signupBody = await signup.json();
assert.equal(signupBody.donor.organicSignup, undefined);
const donor = await loadDonor(donorEnv, email);
assert.deepEqual(donor.organicSignup, { landingPage: '/tithing', createdAt: donor.createdAt });
const verify = await handleDonorVerify(new Request(signupBody.verificationUrl), donorEnv);
assert.equal(verify.status, 200);
const verified = await loadDonor(donorEnv, email);
assert.ok(verified.emailVerifiedAt);
assert.deepEqual(verified.organicSignup, donor.organicSignup);

function taggedSignup(email, page, campaign) {
  return handleDonorSignup(
    new Request(`${base}/api/donor/signup`, {
      method: 'POST',
      body: JSON.stringify({
        email,
        donorName: 'Synthetic Member',
        password: 'synthetic-password',
        termsAccepted: true,
        signupLanding: { page, campaign, timestamp: new Date().toISOString() },
      }),
    }),
    donorEnv
  );
}
const taggedEmail = 'campaign-signup@example.test';
const tagged = await taggedSignup(taggedEmail, `${base}/myagapay/signup`, 'winter-email');
assert.equal(tagged.status, 201);
assert.equal((await tagged.json()).donor.signupCampaign, undefined);
assert.equal((await loadDonor(donorEnv, taggedEmail)).signupCampaign, 'winter-email');
assert.equal((await taggedSignup(taggedEmail, `${base}/myagapay/signup`, 'spring-email')).status, 201);
assert.equal((await loadDonor(donorEnv, taggedEmail)).signupCampaign, 'winter-email', 'Signup retries keep the original campaign');
const untrustedEmail = 'untrusted-campaign@example.test';
assert.equal((await taggedSignup(untrustedEmail, 'https://example.test/', 'winter-email')).status, 201);
assert.equal((await loadDonor(donorEnv, untrustedEmail)).signupCampaign, undefined);

const verificationEvents = [];
const verificationLinks = [];
const originalLog = console.log;
const recipient = 'verification-diagnostics@example.test';
try {
  console.log = (line) => {
    if (typeof line === 'string' && line.includes('donor.email_verification.')) {
      verificationEvents.push(JSON.parse(line));
    } else {
      originalLog(line);
    }
  };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const message = JSON.parse(options.body);
    assert.deepEqual(message.to, [recipient]);
    const link = message.html.match(/href="([^"]*\/myagapay\/verify\?[^"]+)"/);
    assert.ok(link);
    verificationLinks.push(new URL(link[1].replaceAll('&amp;', '&')));
    return Response.json({ id: `verification-message-${verificationLinks.length}` });
  };
  const verificationEnv = { ...donorEnv, RESEND_API_KEY: 'verification-test' };
  for (const address of [recipient, recipient.toUpperCase()]) {
    const request = new Request(`${base}/api/donor/signup`, {
      method: 'POST',
      body: JSON.stringify({
        email: address,
        donorName: 'Verification Test',
        password: 'test-password',
        termsAccepted: true,
      }),
    });
    assert.equal((await handleDonorSignup(request, verificationEnv)).status, 201);
  }

  const [oldLink, latestLink] = verificationLinks;
  assert.equal((await handleDonorVerifyPage(new Request(oldLink), verificationEnv)).status, 401);

  const verifyRequest = new Request(`${base}/api/donor/verify`, {
    method: 'POST',
    body: JSON.stringify({ email: recipient, token: latestLink.searchParams.get('token') }),
  });
  assert.equal((await handleDonorVerify(verifyRequest, verificationEnv)).status, 200);
  assert.equal((await handleDonorVerifyPage(new Request(latestLink), verificationEnv)).status, 200);

  const [firstSend, secondSend, staleCheck, latestCheck, repeatCheck] = verificationEvents.map(
    (entry) => entry.metadata
  );
  assert.deepEqual(
    verificationEvents.map((entry) => entry.eventType),
    ['send', 'send', 'check', 'check', 'check'].map((kind) => `donor.email_verification.${kind}`)
  );
  assert.deepEqual(
    [firstSend.providerMessageId, secondSend.providerMessageId],
    ['verification-message-1', 'verification-message-2']
  );
  assert.equal(firstSend.outcome, 'sent');
  assert.equal(firstSend.saved, true);
  assert.equal(staleCheck.outcome, 'link_mismatch');
  assert.equal(staleCheck.status, 401);
  assert.equal(latestCheck.outcome, 'verified');
  assert.equal(repeatCheck.outcome, 'already_verified');
  assert.match(firstSend.linkFingerprint, /^[a-f0-9]{64}$/);
  assert.notEqual(firstSend.linkFingerprint, secondSend.linkFingerprint);
  assert.equal(staleCheck.linkFingerprint, firstSend.linkFingerprint);
  assert.equal(latestCheck.linkFingerprint, secondSend.linkFingerprint);
  assert.equal(repeatCheck.linkFingerprint, secondSend.linkFingerprint);
  assert.match(firstSend.emailHash, /^[a-f0-9]{64}$/);
  assert.ok(verificationEvents.every(({ metadata }) => metadata.emailHash === firstSend.emailHash));

  const logText = JSON.stringify(verificationEvents);
  assert.ok(!logText.includes(recipient));
  for (const link of verificationLinks) {
    assert.ok(!logText.includes(link.searchParams.get('token')));
  }
} finally {
  globalThis.fetch = originalFetch;
  console.log = originalLog;
}
console.log(
  'PASS - attribution journeys, privacy, storage failures, normalization, legacy submissions, contact emails, verified signups, and verification diagnostics'
);
