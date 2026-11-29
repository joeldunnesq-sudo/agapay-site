# Privileged multi-factor authentication

AGAPAY requires multi-factor authentication for platform administrators, legacy parish-dashboard administrators, and named parish staff accounts. The Parish Dashboard offers an emailed code first when an eligible address is on file. Named staff receive it at their verified sign-in address. Shared parish accounts use the treasurer's email, with the priest's email as the fallback. Platform administrators still see passkeys first, and the installed My AGAPAY app opens with a device-verified passkey prompt.

Enrolled passkeys, authenticator apps, and unused recovery codes are available as alternative methods for privileged sign-in.

Existing parishes can switch at their next sign-in by entering their current dashboard password, choosing **Email me a code**, and entering the code sent to the masked address shown on screen. The previous passkey stays available as a fallback, including when email delivery is unavailable.

## Security properties

- Password verification happens before an MFA challenge is issued.
- Passkey registration and authentication require user verification and accept ES256 or RS256 credentials.
- TOTP secrets are encrypted with AES-GCM before D1 storage. The encryption key is a Worker secret and is never stored in the repository.
- Pending MFA tokens are random, salted, hashed, single-use, limited to ten attempts, and expire after five minutes.
- Emailed codes use the same five-minute sign-in window. Only a keyed hash is stored, and sending another code invalidates the previous one. The code goes to the address on file.
- Recovery codes are shown once, stored only as scoped SHA-256 hashes, and removed atomically when used.
- Privileged sessions carry the time of the last successful MFA check. State-changing admin operations require a fresh check from the last fifteen minutes.
- MFA enrollment, authentication, and step-up completion are written to the central audit log.
- Resetting a password invalidates sessions and preserves enrolled MFA methods. On shared parish accounts, a contact who can receive both the password-reset link and the MFA code can complete both checks from the same inbox.

## Deployment prerequisites

Set a unique, high-entropy encryption secret in every Cloudflare environment before enabling the feature. Do not reuse an application password, Stripe secret, or Turnstile key.

```sh
npx wrangler secret put AGAPAY_MFA_ENCRYPTION_KEY
npx wrangler secret put AGAPAY_MFA_ENCRYPTION_KEY --env staging
```

Then apply `migrations/0106_privileged_mfa.sql` to each D1 database before deploying the Worker. `PRIVILEGED_MFA_REQUIRED` is enabled in both production and staging in `wrangler.toml`.

Email codes use the existing Resend configuration and MFA encryption secret. No additional migration or Worker binding is required. Verify that the environment can send mail before testing a parish account that relies on email.

Recommended release order:

1. Back up D1 and apply migration `0106_privileged_mfa.sql` in staging.
2. Configure `AGAPAY_MFA_ENCRYPTION_KEY` in staging.
3. Deploy staging and test email-code delivery with a controlled test inbox. Verify that a new code replaces the previous code.
4. Verify login with an enrolled authenticator, a recovery-code login, and a step-up challenge on a state-changing action.
5. Apply the production migration, configure the production secret, and deploy.

Never rotate `AGAPAY_MFA_ENCRYPTION_KEY` without first re-encrypting every stored TOTP secret. Passkeys and recovery codes do not depend on that key.

## Readiness and setup failures

`GET /api/health` includes `checks.mfa`. This encrypts and decrypts a disposable
in-memory setup key with the deployed encryption binding and verifies a TOTP
code. It never reads or writes an account, MFA profile, transaction, or recovery
code. If privileged MFA is required, a failed MFA readiness check makes health
return 503 so the existing production monitor and release smoke checks detect it.
This check does not prove enrollment persistence or validate an existing user's
stored secret.

Setup and verification errors include a reference number shown to the user.
Find the matching `mfa_request_failed` entry in Workers Logs. Entries contain
only the reference, operation, HTTP status, and a fixed failure category. Never
add raw exceptions, request bodies, setup keys, OTPs, or credential responses to
these logs. Categories distinguish missing encryption configuration, encryption
or decryption errors, profile writes, transaction writes, expired challenges,
and unexpected failures. Server failures return 5xx; known validation errors
retain their actionable 400 responses.

If investigating a report from before these diagnostics were deployed, the
historical HTTP status alone does not establish its cause. Do not reset an
existing passkey or rotate the encryption key just to reproduce the error.

## Lost-device recovery

Parish users who can still access their email on file can sign in with an emailed code. Administrators can also use a saved recovery code. If all available verification methods are inaccessible, AGAPAY support must verify the administrator through the parish authorization process before resetting the MFA profile directly.

Any support reset must be recorded in the audit log with the operator, parish, reason, verification evidence reference, and affected MFA profile. Issue a fresh password reset after the profile reset and require MFA at the next sign-in.

## Local verification

```sh
npm run test:mfa
npx wrangler deploy --dry-run
```

The test suite covers the D1 migration, AES-GCM-backed TOTP enrollment, authenticator login, one-time email and recovery codes, the fifteen-minute step-up window, and client integration on both privileged dashboards.
