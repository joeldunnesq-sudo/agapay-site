import { appAssetUrl } from './lib/app-asset-versions.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, iconSprite, pwaInstall, installer, embed] = await Promise.all([
  readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/styles/platform-preview.css', import.meta.url), 'utf8'),
  readFile(new URL('../public/images/icons/agapay-icons.svg', import.meta.url), 'utf8'),
  readFile(new URL('../public/pwa-home-install.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/myagapay/install.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/give/embed.html', import.meta.url), 'utf8'),
]);

assert.match(
  html,
  /Church management software <em>for Orthodox parishes\.<\/em>/,
  'homepage should lead with church management software for Orthodox parishes'
);
assert.match(
  html,
  /class="op-hero-actions">\s*<a[^>]+href="\/register"[^>]*>Register your parish<\/a>/,
  'homepage should offer parish registration as the first hero action'
);
assert.match(
  html,
  /Many companies can process a donation\. <span>AGAPAY understands how an Orthodox parish actually operates\.<\/span>/,
  'homepage should distinguish AGAPAY from donation-only products'
);
assert.match(
  html,
  /above all these things put on agapē, which is the bond of perfectness/,
  "homepage should connect AGAPAY's purpose to Colossians 3:14 using the requested transliteration"
);
assert.match(
  html,
  /<figcaption>Colossians 3:14<\/figcaption>/,
  'homepage should visibly attribute the scripture quotation'
);
assert.match(
  html,
  /All canonical jurisdictions supported:<\/strong> OCA, Greek, ROCOR, Serbian, Antiochian, Romanian, and more/,
  'homepage should communicate broad canonical-jurisdiction support'
);
assert.match(
  iconSprite,
  /id="orthodox-cross"[\s\S]*?<path d="M8 17l8 4"\/>/,
  'canonical Orthodox cross should use three bars with a slanted footbar'
);
assert.ok(
  html.indexOf('class="op-jurisdictions"') > html.indexOf('class="op-hero"') &&
    html.indexOf('class="op-jurisdictions"') < html.indexOf('id="pillars"') &&
    html.indexOf('id="pillars"') < html.indexOf('class="op-statement op-verse-band"'),
  'parish software should follow the hero and jurisdiction bar, before the scripture section'
);
assert.match(
  html,
  /data-src="\/images\/app\/screenshots\/preview\/bookstore\.jpg\?v=[a-f0-9]{12}"/,
  'homepage should defer the optimized Bookstore screenshot until its tab is shown'
);
assert.match(
  html,
  /data-src="\/images\/app\/screenshots\/preview\/sacraments\.jpg\?v=[a-f0-9]{12}"/,
  'homepage should defer the optimized Sacraments & Services screenshot until its tab is shown'
);
assert.ok(
  html.indexOf('class="op-statement op-verse-band"') < html.indexOf('id="connected-system"') &&
    html.indexOf('id="connected-system"') < html.indexOf('class="op-statement op-positioning"') &&
    html.indexOf('How Work Gets Done') < html.indexOf('id="giving-impact"') &&
    html.indexOf('id="giving-impact"') < html.indexOf('id="install-app"'),
  'connected system should follow scripture, with giving impact between ministry oversight and app installation'
);
assert.match(
  html,
  /One parish\. One connected system\./,
  'homepage should explain that every parish capability shares one system'
);
assert.match(
  html,
  /The Church deserves[\s\S]*one unified place for parish life\./,
  'connected-system copy should make the platform benefit clear'
);
assert.match(
  html,
  /Your parish,[\s\S]*connected\./,
  'connected-system section should express its shared foundation in parish-centered language'
);
assert.match(html, /Give · Serve · Love/, "connected-system center should express AGAPAY's parish-life actions");
for (const icon of ['heart-give', 'handshake', 'orthodox-cross', 'grid']) {
  assert.match(
    html,
    new RegExp(`/images/icons/agapay-icons\\.svg(?:\\?[^"#]+)?#${icon}`),
    `connected-system section should use the canonical ${icon} icon`
  );
}
for (const capability of ['Parish Life', 'Directory', 'Sacraments', 'Bookstore', 'sales tax', 'Accounting']) {
  assert.ok(html.includes(capability), `homepage should surface ${capability}`);
}
for (const room of ['give', 'home', 'directory', 'sacraments', 'bookstore']) {
  assert.match(
    html,
    new RegExp(`role="tab"[^>]+data-room="${room}"`),
    `homepage should expose an accessible ${room} room tab`
  );
  assert.match(
    html,
    new RegExp(`data-room="${room}"[^>]+(?:src|data-src)="/images/app/screenshots/[^\"]+\\.jpg\\?v=`),
    `homepage should show an optimized real ${room} app screen`
  );
}
assert.match(
  html,
  /target\.addEventListener\('load', showTarget, \{ once: true \}\)/,
  'inactive app screenshots should replace the visible screen only after loading'
);
const workflowCards = html.match(
  /<div class="op-workflows">([\s\S]*?)<div class="op-section-actions op-parish-management-actions">/
)[1];
assert.deepEqual(
  Array.from(workflowCards.matchAll(/<h3>([^<]+)<\/h3>/g), ([, heading]) => heading),
  ['Report on parish giving', 'Track stewardship trends', 'Manage parish households', 'Review sacrament requests']
);
assert.match(workflowCards, /src="\/images\/app\/screenshots\/parish-stewardship-health\.webp"/);
const expectedRoomOrder = ['home', 'give', 'bookstore', 'directory', 'sacraments'];
const roomTabPositions = expectedRoomOrder.map((room) =>
  html.indexOf(
    `role="tab" aria-selected="${room === 'home' ? 'true' : 'false'}" aria-controls="opPhoneScreen" data-room="${room}"`
  )
);
assert.ok(
  roomTabPositions.every((position, index) => position >= 0 && (index === 0 || position > roomTabPositions[index - 1])),
  'room tabs should mirror the app bottom navigation order'
);
assert.match(html, /Help your ministries serve together\./, 'homepage should introduce the ministry group workspace');
assert.doesNotMatch(html, /prices a feast-day dinner|guest QR checkout/i);
assert.match(
  html,
  /Every part of AGAPAY already knows what day it is in the Church\./,
  'homepage should explain shared liturgical awareness'
);
assert.match(
  html,
  /href="\/site-chrome\.css"/,
  'homepage should use the canonical shared navigation and footer styles'
);
assert.ok(
  html.includes('src="' + appAssetUrl('/site-chrome.js') + '"'),
  'homepage should use the canonical shared navigation and footer behavior'
);
assert.doesNotMatch(html, /data-no-site-chrome/, 'homepage should allow the canonical site chrome to render');
assert.match(
  html,
  /rel="canonical" href="https:\/\/agapay\.app\/"/,
  'platform homepage should publish the root canonical URL'
);
assert.match(
  html,
  /og:image" content="https:\/\/agapay\.app\/images\/app\/screenshots\/preview\/social\.jpg\?v=[a-f0-9]{12}"[\s\S]*?og:image:width" content="1200"[\s\S]*?og:image:height" content="630"/,
  'homepage should use a versioned landscape social sharing image with accurate dimensions'
);
assert.match(html, /href="\/give\/request-demo"/, 'homepage should route parish demo requests to the existing form');
assert.match(
  html,
  /op-hero-actions[\s\S]*?op-btn-gold" href="\/give"/,
  'homepage primary action should lead to the platform overview'
);
assert.match(
  html,
  /id="install-app"[\s\S]*?Parish life in your pocket[\s\S]*?One familiar place[\s\S]*?for your parishioners/,
  'homepage should lead with parishioner benefits'
);
assert.match(
  html,
  /href="\/myagapay\/install">Get the App<\/a>/,
  'homepage should link to the dedicated My AGAPAY installer'
);
assert.match(
  embed,
  /class="giving-app-link" href="\/myagapay\/install" target="_blank"/,
  'giving embed should open the dedicated installer outside the iframe'
);
assert.match(
  installer,
  /iPhone &amp; iPad[\s\S]*?Add to Home Screen[\s\S]*?Open as Web App[\s\S]*?Android[\s\S]*?Install app[\s\S]*?Computer[\s\S]*?Add to Dock/,
  'installer should explain iOS, Android, and desktop installation paths'
);
assert.ok(
  html.includes('src="' + appAssetUrl('/pwa-home-install.js') + '"') &&
    installer.includes('src="' + appAssetUrl('/pwa-home-install.js') + '"') &&
    installer.includes('href="' + appAssetUrl('/myagapay/manifest.webmanifest') + '"'),
  'homepage should preserve existing app launches and the installer should use the current My AGAPAY manifest'
);
assert.match(
  pwaInstall,
  /beforeinstallprompt[\s\S]*?event\.preventDefault\(\)[\s\S]*?deferredInstallPrompt = event/,
  'installer should capture the native browser prompt'
);
assert.match(
  pwaInstall,
  /prompt\.prompt\(\)[\s\S]*?userChoice/,
  'install button should open and resolve the native prompt when available'
);
assert.match(
  pwaInstall,
  /display-mode: standalone[\s\S]*?window\.navigator\.standalone/,
  'installer should recognize standalone launches on Android, desktop, and iOS'
);
assert.match(
  pwaInstall,
  /Open this page in Safari/,
  'installer should direct iOS browsers to Safari for the manual flow'
);
assert.match(
  html,
  /op-final-actions[\s\S]*?op-btn-gold" href="\/give"/,
  'final homepage action should lead to the platform overview'
);
assert.doesNotMatch(
  html,
  /<a[^>]+href="\/give"[^>]*>\s*Learn more\s*<\/a>/i,
  'homepage links should not use generic Lighthouse-unfriendly text'
);
assert.match(css, /@media \(max-width: 980px\)/, 'preview should include a tablet layout');
assert.match(css, /@media \(max-width: 620px\)/, 'preview should include a narrow-phone layout');
assert.match(
  css,
  /\.op-hero::after[\s\S]*?background: url\("\/mark\.png"\)[\s\S]*?opacity: \.07/,
  'hero should carry a restrained oversized AGAPAY mark'
);
assert.match(
  css,
  /\.op-oversight-step-mark svg[\s\S]*?left: 50%; top: 50%[\s\S]*?translate\(-50%, -50%\)/,
  'workflow checkmarks should be centered inside their circles'
);
assert.match(
  css,
  /@media \(max-width: 980px\)[\s\S]*?\.op-connector-copy \{ padding-inline: clamp\(1\.25rem, 4vw, 2\.5rem\); \}/,
  'The Thread copy should receive the mobile gutter without resizing its screenshot'
);
assert.match(
  html,
  /op-connector-shot[\s\S]*?data-koinonia-preview/,
  'homepage should show the scrolling Parish Life preview'
);
assert.match(css, /\.op-trust-grid[^\n]+padding-block:/, 'trust items should preserve the shared mobile gutters');
assert.match(
  css,
  /\.op-install-grid[\s\S]*?grid-template-columns:[^;]+;/,
  'PWA install section should use an app-like split layout on large screens'
);
assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'preview should respect reduced-motion preferences');

console.log(
  'PASS - product-first homepage presents the real app, shared liturgical context, ministry oversight, commerce, and accounting as one parish platform'
);
