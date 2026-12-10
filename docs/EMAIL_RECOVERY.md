# Email verification and account recovery

TASK 004, 27 October 2026. This extends [authentication](AUTHENTICATION.md) without replacing password hashing, cookie sessions or owner-scoped interview operations. Implementation: `backend/src/auth/recovery.ts`, `link-pages.ts`, existing auth routes/security, `backend/src/mail/{delivery,worker}.ts` and migration `20261027000200_email_recovery`. No dependencies were added.

Later TASK 005 evidence: the mail worker's raw expired-lease comparison now explicitly uses UTC, matching timestamp columns when PostgreSQL session time zone is non-UTC. The recovery suite now also proves a second worker cannot reclaim an unexpired lease. This is a separate reproduced bug/fix from the earlier queue-fixture issue recorded below. Current totals and [durable interview progress](INTERVIEW_WORKFLOW.md) are in [TESTING](TESTING.md); TASK 004 counts below are historical.

## Account states and compatibility

New registrations set `emailVerificationRequired=true` and `emailVerifiedAt=null`. The registration transaction creates the user, limited session and verification job atomically. The response explicitly says `verificationDelivery: QUEUED`, not delivered. The limited session supports `/auth/me`, logout, verification resend and verification delivery status. All interview methods reject a new unverified account with 403; after email confirmation the existing session can use them normally. Login is permitted for unverified users so they can recover/resend a verification email.

The additive migration defaults `emailVerificationRequired=false` for all existing rows; it does not mark those addresses verified, rewrite credentials, revoke sessions, merge users or alter interview data. Existing credentialed accounts retain access and can verify voluntarily. Legacy rows without credentials remain unable to log in. A successful password reset also establishes mailbox possession, fills `emailVerifiedAt` when absent and revokes all of that account's sessions.

Public user objects now include `emailVerifiedAt` and `emailVerificationRequired` alongside id/email/name. Existing clients must tolerate those fields. No verification/reset bearer credential is returned in API JSON, stored in a mail job or written to application logs.

## API and link contracts

All POSTs require the existing exact trusted Origin and JSON content type. Recovery confirmation uses possession of an email token as its authorization, so an existing session/CSRF token is not required; this also allows recovery after losing a session. Authenticated resend uses the normal session-bound CSRF control. Extra identity selectors in recovery bodies are rejected; query strings/headers cannot select a target account.

| Endpoint | Request | Behavior |
| --- | --- | --- |
| POST `/auth/email-verification/resend` | `{}`, session and CSRF | 202 processing acknowledgment; queues verification for the authenticated account if eligible. Cannot choose another recipient. Already-verified requests are ignored by the worker. |
| POST `/auth/email-verification/confirm` | `{token}` | 200 on first valid redemption; 400 for malformed, expired, used, revoked, wrong-purpose or superseded tokens. |
| GET `/auth/email/status` | Session | Most recent own verification job's status/failure code/timestamps, no IDs, recipient, token or link. `SENT` means gateway acceptance, not inbox delivery. |
| POST `/auth/password-reset/request` | `{email}` | Same 202 body for credentialed, unknown and legacy addresses; no recipient-specific delivery status or job ID is exposed. Invalid email format/extra fields return 400 consistently. |
| POST `/auth/password-reset/confirm` | `{token,password}` | 200 only once; changes the token-bound user's password, increments credential version and revokes all target sessions and other tokens atomically. Does not auto-login or alter a different logged-in account. Password policy remains unchanged. |
| POST `/auth/legacy-recovery/request` | `{email}` | Same 202 manual-review acknowledgment for every valid address. Records only an email digest and review status. Never sends a claim token or changes credentials. |
| GET `/verify-email`, `/reset-password` | Browser link fragment | Minimal explicit-confirmation forms; a GET/scanner visit never mutates account state. Missing/invalid fragments cannot submit a valid token. |

Verification tokens expire 24 hours after worker issuance; reset tokens expire after 30 minutes. Both are random 32-byte canonical base64url values. Only SHA-256 hashes are persisted. Database records bind purpose, user, job, credential version and sequence, with expiry, delivered, used and revoked timestamps. A reset token cannot verify an email, and a verification token cannot change a password. A link cannot be redirected to a chosen account with `userId`/email fields. Possession of a token inherently authorizes its bound action; keep mailbox/link access private.

Links use only `PUBLIC_APP_ORIGIN` plus a fixed route and `#token=…`. Incoming Host, forwarded-host, return URL and Origin values are never used to construct them. Production requires an exact HTTPS origin, also listed in `APP_ORIGINS`; development defaults to `http://localhost:5000`. A custom local port needs explicit matching configuration. Route the fixed origin's link pages and `/auth` requests to this backend, or supply an equivalent same-origin frontend consumer.

The included forms read only the fragment, remove it from browser history, and POST after explicit confirmation. They never render request parameters or tokens into server-generated HTML. Headers disable caching/referrers/framing and use a per-response CSP script nonce. Response messages use textContent. This reduces URL/referrer/scanner leakage; real-browser, extension, TLS and reverse-proxy behavior is not verified by the HTTP test suite.

## Queue and delivery semantics

```mermaid
flowchart LR
  API[Registration / recovery request] --> Q[(PostgreSQL PENDING job)]
  Q --> Claim[Worker claims lease]
  Claim --> Token[Create hash; keep raw token in memory]
  Token --> Send[Configured mail gateway]
  Send -->|Receipt| Sent[SENT + activate delivered token]
  Send -->|Failure| Fail[FAILED + revoke attempt token]
  Claim -->|Unknown / legacy / stale| Ignore[IGNORED; no message]
```

Every valid reset request writes a job, including unknown/legacy addresses with a null recipient reference. Public responses acknowledge processing without waiting for mail and explicitly disclaim delivery confirmation. This separates account existence from provider failures. It does not claim constant network timing, and the preserved registration API still returns 409 for unavailable emails.

Run the worker separately from the API. It claims jobs using short PostgreSQL `FOR UPDATE SKIP LOCKED` transactions, two-minute leases, fencing IDs and bounded batches. User/token/database locks are never held over provider calls. Jobs older than one hour or with outdated credential versions are ignored; the user must request a new link. Expired crash leases can be reclaimed, at most three attempts; exhausted leases become FAILED. Ordinary gateway rejection becomes FAILED immediately; a new resend/reset request creates a fresh job. There is no automatic infinite retry loop.

Raw tokens exist only in worker memory and the outbound email. Crash recovery generates a fresh token/hash rather than persisting a reusable plaintext email payload. Ambiguous gateway acceptance may therefore cause duplicate emails; expired leases cannot reactivate stale tokens. Idempotency keys distinguish leased attempts. This is at-least-once delivery attempt behavior, not exactly-once inbox delivery.

A newer successfully accepted message supersedes older tokens of the same purpose. Failed delivery revokes only its attempt and preserves an earlier usable link. Per-user sequence checks prevent out-of-order completion from reviving an older link. Redemption locks the user before claiming the token. Password reset increments credentialVersion under the same lock used when login installs a session, so a login that verified an old password cannot create a new session after reset. Older queued mail jobs cannot create new usable links after that reset. Verification redemptions are also single-use under concurrency.

Already-admitted interview work is not canceled by a subsequent password reset; later requests fail their revoked session checks. Strong cancellation semantics remain part of future durable interview orchestration.

## Delivery configuration and local operation

`EMAIL_DELIVERY=http` selects a small transactional gateway adapter. Required worker variables:

| Variable | Purpose |
| --- | --- |
| `PUBLIC_APP_ORIGIN` | Exact fixed link origin; mandatory HTTPS in production. Must also be an allowed application Origin. |
| `EMAIL_DELIVERY` | `http`; no production console/no-op delivery mode exists. |
| `EMAIL_HTTP_URL` | Gateway POST endpoint. HTTPS required in production; nonproduction also permits HTTP loopback capture gateways. URL credentials, query strings and fragments are rejected. |
| `EMAIL_HTTP_TOKEN` | Gateway bearer credential supplied through environment/secret management; never hardcoded or printed. |
| `EMAIL_FROM` | Authorized sender address supplied by configuration. |

The configured gateway accepts JSON `{from,to,subject,text}`, an Authorization header and an Idempotency-Key header, and returns a successful HTTP status with a JSON receipt containing a bounded `id`. Redirects, non-success status, invalid/oversized receipts, connection errors and ten-second deadlines are failures. The receipt proves gateway acceptance only. An actual provider must expose this contract directly or through a reviewed adapter; this task does not claim a specific provider integration.

```powershell
Push-Location backend
npm.cmd run mail:once
# Or run continuously as a separate supervised process:
npm.cmd run mail:work
Pop-Location
```

Only run those operational commands against an explicitly configured environment. They use the configured database, so they were not run against development data during this task. Tests import the worker against the disposable database instead. The worker validates configuration, exits nonzero on invalid configuration or one-shot delivery failure, and emits counts only. Continuous supervision must alert on failed counts, queue age and worker exit; an unattended/unconfigured worker leaves jobs PENDING rather than pretending success. Authenticated users can inspect verification failure through `/auth/email/status`; anonymous reset users receive no account-specific status to preserve enumeration protection.

Local/tests can use the explicit in-process `MemoryDelivery` mailbox, or a separately configured HTTP loopback capture gateway. No application HTTP endpoint exposes mailbox contents and no token is printed to the console. MemoryDelivery is not an environment-selectable production transport. The tests use both approaches, including the actual configured HTTP adapter through the database worker.

## Restricted legacy recovery

Ordinary registration and reset never claim credential-less legacy identities. Case-colliding legacy emails survive migration, and mailbox possession alone cannot identify which historical User ID should receive access. The new public intake is deliberately non-actuating: only `LegacyRecoveryReview(emailHash,status,createdAt)` is recorded. Unknown addresses get the same acknowledgment. There is no public approval/provisioning endpoint or default password.

Restricted staff review must independently establish original account ownership, resolve ambiguous legacy records, obtain explicit authorization and preserve an audit record. An email match or a supplied user ID is insufficient evidence. Only after that review may a separately authorized, audited provisioning process establish a user-chosen credential on the original User ID, resolve normalized-email uniqueness, establish verification and invalidate sessions/tokens. That approval/provisioning process is not automated by this task. Do not work around it through ordinary reset, temporary default passwords or silent account reassignment. Manual identity verification remains an explicit unresolved operational requirement.

## Limits, verification and next slice

Recovery operations inherit JSON/Origin protection and bounded rate state. Each operation allows 20 requests per socket peer and 10 per normalized email/token digest per 15 minutes; resend additionally allows five per authenticated user. Forwarded headers and case/trailing-slash aliases do not create new buckets. Limits remain per process and need shared/edge enforcement before public scale. Email jobs/tokens/review records need a retention/purge policy and operational monitoring before production; no scheduler or deletion service is claimed here.

All four migrations were applied only to disposable PostgreSQL, with snapshot checks preserving pre-auth case-colliding users, an existing credentialed user/session and interview/question/answer/evaluation data. Existing workflow fixtures now complete email verification through actual HTTP rather than bypassing the gate. Verified checks: typecheck/build, 10 database-free Node tests, 26 original workflow scenarios, 14 recovery scenarios, 82 captured Pydantic request validations and all 12 Python tests. Worker tests cover concurrent redemption, stale login, out-of-order delivery and lease reclaim. The initially failing lease test was corrected to drain earlier queued fixtures before assuming the next claim belonged to its test account; it was not evidence of a production lease failure.

Production provider acceptance, actual inbox delivery, sender-domain/DNS (including SPF/DKIM/DMARC), bounce/complaint handling and real TLS/proxy/browser behavior are explicitly UNVERIFIED. No production mail was sent, no secrets were edited, and no development migration/reset/data change was performed. The remaining manual legacy approval is not represented as completed automated recovery. Next backend milestone: durable adaptive interview orchestration with persisted progression/follow-ups, idempotent commands and failure recovery; M1 browser/privacy/operational gates remain separately open.
