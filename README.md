# agapay-site
AGAPAY website files.

## Local development and shared assets

Use Node 24 and `npm ci`, then `npm run dev` for the local app. Shared My AGAPAY
scripts and styles use content hashes in their URLs. `npm run dev`, `npm start`,
and Wrangler's custom build synchronize these references automatically. After
editing a shared asset, run `npm run assets:version` before checking or committing
the changes. `npm run assets:check` and the quality gate reject stale references.
The asset list lives in `scripts/lib/app-asset-versions.mjs`; generated versions
are stable across Windows and Linux line endings.

`npm run test:changed` selects conservative suites for uncommitted changes.
My AGAPAY changes include calendar, session, and mobile-browser coverage;
accounting migrations include the accounting and release-gate suites. Shared
tooling, test-file changes, and unmapped executable files run the full manifest.
Use `npm run check` for the full release check, including committed changes.

## Google Search reach in Admin

Enable the Google Search Console API in a Google Cloud project and grant its
service account read access to the AGAPAY Search Console property. Store the
service account JSON in the Worker secret `AGAPAY_SEARCH_CONSOLE_SERVICE_ACCOUNT`.
The default property is `sc-domain:agapay.app`. For a different property, set
`AGAPAY_SEARCH_CONSOLE_PROPERTY` to its Search Console property ID.

Admin Today shows finalized web search data for 28 days ending three Pacific
calendar days ago. The Worker requests the read-only Search Console scope and
caches the report for one hour in the existing KV binding.

## Quality checks

- **Local checks** (syntax, route-map integrity, platform/Learn assertions, hardening tests):
  `npm run check`
- **Route-map integrity only** (fails if a Worker route points at a file
  that doesn't exist under `public/` — see `scripts/route-map-integrity.mjs`):
  `node scripts/route-map-integrity.mjs`
- **Soft-launch readiness checks** (worker syntax, static branding/route
  assertions, and optionally a handful of live checks against a real
  deployment): `npm run prelaunch`
  - Add `AGAPAY_BASE_URL` to also exercise `/`, `/give`, `/marketplace`,
    `/directory`, `/vision`, `/onboarding`, `/register`, and
    `/api/security/config` against a live deployment:
    - bash: `AGAPAY_BASE_URL=https://agapay.app npm run prelaunch`
    - PowerShell: `$env:AGAPAY_BASE_URL="https://agapay.app"; npm run prelaunch`
- **Production smoke checks** (comprehensive — covers Odyssey dashboard/
  login/activate, My AGAPAY tabs, admin/parish/donor auth surfaces,
  `/api/health`, and more; see `scripts/smoke-live.mjs` for the full list):
  `node scripts/smoke-live.mjs https://agapay.app`
  - Defaults to `https://agapay.app` if no URL is given as the first argument.

See `docs/SOFT_LAUNCH_READINESS.md` for the full soft-launch hardening
tracker and `docs/launch-incident-runbook.md` for what to check first
during an incident.

Security vulnerabilities should be reported privately according to our
[security policy](SECURITY.md).
