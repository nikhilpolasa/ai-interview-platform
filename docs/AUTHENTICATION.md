# Authentication and owner authorization

TASK 003 implementation decision, 27 October 2026. This supersedes the proposed managed-identity choice for the current backend. Source: `backend/src/auth/{passwords,security,routes}.ts`, `backend/src/app.ts`, `backend/src/routes/interviews.ts`, Prisma schema and migration `20261027000100_password_sessions`.

TASK 004 extends this design with [email verification and recovery](EMAIL_RECOVERY.md), a hash-only token/mail queue, restricted legacy-review intake and explicit confirmation pages. The current API requires verification for new accounts before interview access; existing credentialed accounts are grandfathered without falsely marking their email verified.

TASK 005 [durable workflow routes](INTERVIEW_WORKFLOW.md) inherit the same authentication, verification, Origin/CSRF and ownership boundary. Commands, snapshots, events, operation reads and reports are tested against foreign, unauthenticated and unverified identities. Managed sessions reject the older synchronous mutations; existing unmanaged sessions retain them.

## Design and security boundary

Use local password credentials and opaque, PostgreSQL-backed sessions for this stage. A single authority provides expiry/revocation and ownership without JWT signing/refresh-token complexity or an OAuth dependency. No new dependency was added. Future external identity can map onto stable User IDs; it must not silently claim a legacy account by email alone.

Passwords use Node's maintained `crypto.scrypt` implementation, N=131072, r=8, p=1, random 16-byte salts and 64-byte keys. The serialized hash includes algorithm/work factors. This matches an OWASP scrypt configuration; the native asynchronous implementation avoids a new package. Unknown, legacy and corrupt credential records perform the same KDF work and return the same login error. Comparisons use constant-time primitives. Four concurrent password operations per process are admitted; additional work fails 503 without an unbounded queue. Each derivation allows 192 MiB maximum allocation; benchmark memory/concurrency on deployment hardware before rollout. Passwords are 12–128 JavaScript string code units, at most 512 UTF-8 bytes, not all whitespace; whitespace/case are never stripped from passwords. Sources: [Node crypto](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback), [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

Session credentials are random 32-byte base64url values. Only SHA-256 token hashes are stored, with userId, creation time, fixed eight-hour expiry and optional revocation timestamp. The raw credential appears only in the HttpOnly cookie, not JSON or database rows. No JWT or persistent browser local-storage token is used. Login/registration always generate a new credential; when a validly shaped old cookie is supplied, its session is revoked atomically with installing the new session. Separate-device logins remain independent. Logout revokes the presented session server-side and clears the cookie. Every subsequent protected request rechecks persisted expiry/revocation and a credentialed user record. Already-admitted work is not canceled by later logout/expiry; ownership is rechecked at database writes. A future durable cancellation design must define stronger in-flight revocation semantics.

The API has no credential/token/body query logging; Prisma SQL logging is disabled. Authentication errors are safe JSON without exception/DB internals. Public `/health` checks DB availability without user counts or raw errors. Private responses use `Cache-Control: no-store`. Cookies and CSRF credentials still require normal browser/XSS protections; authentication is not a guarantee against compromised clients or servers.

## API contracts

All mutation requests require `Content-Type: application/json` and an exact allowed `Origin`, including command-line clients. Normalized emails are trimmed/lowercased, bounded to 254 characters and checked for practical ASCII email syntax. Unicode/internationalized email support is not implemented. A successful auth response contains `{user:{id,email,name,emailVerifiedAt,emailVerificationRequired},csrfToken}` plus Set-Cookie. Registration also returns a QUEUED verification-delivery indicator, not a promise of delivery.

| Method/path | Body / required credentials | Result |
| --- | --- | --- |
| POST `/auth/register` | `{email,password,name?}`; trusted Origin | 201 plus limited session and queued verification; 400 invalid fields; 409 unavailable email; 429 rate limit; 503 capacity/database failure. Client IDs/roles are not used. |
| POST `/auth/login` | `{email,password}`; trusted Origin | 200 plus new session; 400 invalid format; 401 `Invalid email or password` for incorrect, absent or legacy credentials; 429/503 as above. |
| GET `/auth/me` | Session cookie | 200 public user plus current session CSRF token; 401 absent/invalid/expired/revoked session. An untrusted supplied Origin is rejected. |
| POST `/auth/logout` | Session cookie, trusted Origin, `X-CSRF-Token` | 200, server revocation and matching-scope cookie deletion; 401 invalid session; 403 missing/wrong CSRF or untrusted/missing Origin. Replayed logged-out cookies fail. |
| POST `/interviews` | Session/CSRF/Origin; `{jobTitle,resumeText}` | 201 interview owned by verified user. Supplying `userId` returns 400; identity in query strings/headers/unknown fields cannot select an owner. |
| POST `/interviews/:id/start` | Session/CSRF/Origin | Owned session only; original lifecycle conflicts preserved. |
| POST `/interviews/:id/prepare` | Session/CSRF/Origin; `{experienceLevel}` | Owned session only, including conditional install after remote work. |
| POST `/interviews/:id/questions/first` | Session/CSRF/Origin | Owned session, existing transactional cursor/question invariants preserved. |
| POST `/interviews/:id/questions/:questionId/answer` | Session/CSRF/Origin; `{answer}` | Owned session and associated question, including post-evaluation session lock and conditional answer write. |
| POST `/interviews/:id/questions/:questionId/decision` | Session/CSRF/Origin | Owned session/question and owner-scoped child count. Remains advisory, not follow-up execution. |

Foreign and absent interviews return the same 404 response for valid requests from an eligible account. TASK 004 adds a fresh verification-state check before every interview route: new unverified accounts receive 403. There are no existing interview GET/PATCH/PUT/DELETE routes in the discovered source; the entire `/interviews` mount is protected for every method, so future routes inherit authentication, verification eligibility and mutation CSRF protection. Ownership still must be implemented in every future database query. All interview reads, conditional session updates, question reads/counts and conditional answer updates carry verified owner predicates. Question creation occurs only after the transaction's owner-scoped session update succeeds. Cross-session question IDs cannot be substituted even when the caller owns the supplied interview.

## Cookie, CSRF and Origin policy

Development: cookie `interview_session`, HttpOnly, SameSite=Lax, Path=/, host-only, eight-hour Max-Age, without Secure so loopback HTTP is usable. Production: `__Host-interview_session` with Secure plus the same flags and no Domain. Duplicate/malformed/oversized cookie credentials are rejected. Login does not accept caller-selected session IDs. Bearer tokens and `X-User-Id` are not authentication mechanisms.

Authenticated mutations require a CSRF token returned by auth endpoints. It is HMAC-SHA256 of a fixed version label keyed by the raw session credential, so it is bound to that session without storing another bearer secret. A different user's CSRF value, malformed encoding or missing token is rejected before route work. GET `/auth/me` restores this token after reload; the browser must use credentialed fetch. Registration/login are protected against login CSRF by strict Origin, Fetch Metadata and JSON requirements rather than requiring a pre-auth session.

`APP_ORIGINS` is a comma-separated list of exact origins: no wildcard, credentials, path or trailing slash. Production startup fails if unset or if any entry is not HTTPS. Default development origins: localhost and 127.0.0.1 on ports 3000 and 5000. Set the variable for another port. Disallowed Origins receive 403 before CORS; CORS reflects only approved origins with credentials enabled. Missing Origin is permitted on safe reads, rejected on mutations. `Sec-Fetch-Site: cross-site` mutations are rejected even with a supplied allowed Origin. Preflight is handled by standard CORS middleware. Production adds HSTS; TLS termination is an infrastructure obligation, not proven by loopback tests.

For local frontend/API use the same hostname consistently (both localhost or both 127.0.0.1); different ports are supported with `credentials: 'include'`. Deliberately cross-site frontends are not supported by SameSite=Lax. For a same-site deployment set `APP_ORIGINS` to the real HTTPS frontend and any browser-facing API origin as required. No proxy headers are trusted automatically.

## Rate limits

Registration and login each have independent fixed 15-minute buckets: 20 requests per socket IP and 10 per normalized-email hash. All attempts, including invalid fields/successes, count. Case variants share an account bucket. Buckets expire lazily, have a 10,000-key cap and fail closed at capacity; 429 returns Retry-After 900. Password KDF concurrency is separately bounded. Forwarded IP headers cannot bypass the limit because the socket peer is used.

These limits are per process, reset on restart and can be conservative for shared NAT/proxy peers. They are not a distributed credential-stuffing defense. Before multi-instance/public deployment, add shared/edge enforcement with a reviewed proxy trust configuration and measured limits; do not enable unconditional Express `trust proxy`. Neither limits nor dummy verification promise constant network timing or full resistance to account enumeration (registration still reports unavailable email).

## Migration and legacy-user policy

The additive SQL migration adds nullable `User.passwordHash`, nullable unique `User.normalizedEmail`, and `AuthSession` with a user foreign key plus user/expiry indexes. Existing `email`, IDs, interview ownership, questions, answers and evaluations are unchanged. No legacy rows are normalized, merged, backfilled with passwords or transferred to another account. NULL normalized emails allow existing case-colliding emails to survive the new unique index.

Legacy users cannot authenticate because they have no password hash/normalized login identity. Register refuses any case-insensitive match to an existing email, so attackers cannot claim old interviews by registering the same address. A future recovery flow must verify control through a trusted channel, explicitly resolve ambiguous case-colliding identities, install a user-selected hash and normalized login identity transactionally, and revoke outstanding sessions. There are no default passwords, email-only claims or automatic data reassignment. Do not fix legacy access by editing hashes manually or generating temporary passwords.

Tests first apply the two pre-auth migrations to an identity-verified disposable PostgreSQL cluster, insert two synthetic case-colliding users plus an interview/question/answer/evaluation, snapshot their data, apply the auth migration, and compare the preserved snapshot. All credential fields remain NULL on legacy rows; new registration races are protected by the normalized unique index. This proves the synthetic rehearsal, not every possible development-data migration scenario. Production/development rollout still needs backup/review and normal approved migration deployment. No migration was run against development data during this task; only the local generated Prisma client was refreshed.

After changing schema or preparing a checkout, generate the client (does not apply migrations or contact the DB):

```powershell
Push-Location backend
node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma
Pop-Location
```

The existing CLI may report loading local environment configuration during generation; never print its contents. Applying the migration to a real environment is a separate authorized operational step. An unmigrated developer database will not support the new auth API; the test runner never substitutes that database.

## Verification and remaining scope

See [TESTING](TESTING.md). TASK 003: typecheck/build passed; database-free Node tests 8 passed; integration 26 scenarios passed (27 including parent); 82 captured AI requests validated against unchanged Pydantic models; Python tests 12 passed. Authentication uses real HTTP and real scrypt/Prisma; AI is stubbed. No middleware bypass/test-only auth path was introduced. Controlled cross-user mutations were denied during owner AI work and concurrent starts, and original lifecycle concurrency tests now use registered session cookies and CSRF tokens. All owned temporary clusters were removed.

Not verified: real-browser cookie persistence, production TLS/proxy/CORS deployment, distributed abuse defense, KDF load/capacity behavior, stolen-cookie/XSS mitigation, comprehensive penetration testing or live-provider behavior. The Python service remains private and stateless; service-to-service authentication/public FastAPI hardening is not included. TASK 004 implements verification/reset and restricted manual legacy intake as described in [EMAIL_RECOVERY](EMAIL_RECOVERY.md); manual identity approval/provisioning is not automated. Production mail/DNS, authenticated password-change UX, MFA, account deletion/export and scheduled cleanup remain open. The TASK 003 test counts above are historical; current results are in [TESTING](TESTING.md).


TASK 006 browser update: [WEB_APP](WEB_APP.md) documents the same-origin /api facade, in-memory CSRF and protected UI. Real Chromium requests now verify registration/email confirmation, restoration, login/logout, expiry, CSRF rejection and foreign-resource denial against disposable PostgreSQL. Earlier no-browser statements above are historical. Production TLS/proxy, other browsers, manual screen-reader and external mail guarantees remain unverified; see current [TESTING](TESTING.md).
