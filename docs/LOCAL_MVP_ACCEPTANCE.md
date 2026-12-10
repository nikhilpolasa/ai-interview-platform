# Final local MVP acceptance — 15 November 2026

**Update after operator-authorized unblock:** the six existing migrations were backed up, restored/rehearsed and applied successfully with legacy data preserved. Development-only capture email and a real verified browser account now work. Real Gemini question/evaluation and saved report passed; the adaptive follow-up remains unverified because the operator stopped further paid operations. Current verdict: **BLOCKED for the complete requested journey**. See [LOCAL_MVP_OPERATIONS](LOCAL_MVP_OPERATIONS.md) for current evidence, running services and exact commands. The sections below preserve the earlier pre-upgrade findings and must not be read as current migration/email status.

**Verdict: NOT READY for a real interview on the currently configured installation.** The implementation passes controlled acceptance tests, but this application's existing local database has six unapplied migrations and email delivery is unconfigured. Real Gemini requests have not been authorized; voice is disabled/unconfigured. The earlier implementation-level READY WITH LIMITATIONS checkpoint does not establish that this machine's runtime configuration is usable.

No application code, secret file, development database data, migration, dependency, commit, push or deployment was changed during this acceptance. Configuration probes printed only SET/MISSING or safe status classifications. Provider requests were not made. The existing database was checked read-only.

## Actual application started and checked

| Component | Actual observation |
| --- | --- |
| Configured PostgreSQL | Loopback connection succeeded with `SELECT 1`. Only `20260513111822_init` and `20261019061331_interview_session_tracking` are recorded as applied. |
| Backend | Started using `npm.cmd run dev` on port 5000 with process-only explicit local browser/link origins. `/health` returned 200. This endpoint verifies database connectivity, not schema/migration readiness. |
| Private FastAPI service | Started using the existing venv/Uvicorn on `127.0.0.1:8000`; `/health` returned 200. Existing Gemini key is present. Presence/startup does not validate key authorization, quota, billing or model behavior. |
| Frontend | Started using `npm.cmd run dev` on `http://localhost:3000`; root returned 200 and `/login` rendered in real headless Chromium. |
| Actual local authentication boundary | Unauthenticated `/api/auth/me`, interview options and history returned 401. Invalid login input returned 400; untrusted Origin returned 403. No real account/password was supplied or created on the configured database. |
| Actual login UX | Email/password/Sign in controls present; screenshots captured at desktop and 390×844 mobile widths. Mobile login had no horizontal overflow and was visually inspected. |
| Interview/preparation workers | Not started against the configured database: their job tables do not exist. Starting them could also process existing/new work into billable providers, which was not authorized. Their functions are exercised by the isolated acceptance harness. |
| Email worker/gateway | Not started. Existing `configuredDelivery()` validation returned `EMAIL_CONFIGURATION_INVALID`; no email was sent. |
| Voice | Existing configured-provider selector returned disabled/unconfigured. No real speech connection or microphone recording was initiated. |

`AuthSession`, `InterviewJob`, `PreparationJob` and `AccountMailJob` were confirmed absent through read-only schema inspection. Therefore neither sign-in/session restoration nor the required worker-backed real interview can be accepted on this installation yet. A green `/health` response alone is insufficient.

The six existing migrations awaiting an operator-reviewed application to this database are:

- `20261027000100_password_sessions`
- `20261027000200_email_recovery`
- `20261027000300_durable_interviews`
- `20261027000400_rephrase_jobs`
- `20261101000100_grounded_preparation`
- `20261106000100_general_practice`

They were applied and preservation-tested only on owned disposable databases by the acceptance harness. The configured database was not migrated/reset or populated with synthetic accounts. Review the target database, backup and migration rollout before authorizing an application to existing data. For an explicitly approved target, from `backend`, the existing config can be invoked with `node --require dotenv/config node_modules/prisma/build/index.js migrate deploy --config prisma.config.ts`; this command was **not executed on the configured database**.

## Exact local launch commands and URLs

Open separate PowerShell terminals. These commands reuse the existing installation and private configuration. Start workers after the database schema and email gateway have been prepared and provider usage is authorized.

```powershell
# Terminal 1: private AI service
Set-Location "<repository-root>/ai-service"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log

# Terminal 2: backend and same-process voice gateway
Set-Location "<repository-root>/backend"
$env:APP_ORIGINS='http://localhost:3000,http://127.0.0.1:3000,http://localhost:5000'
$env:PUBLIC_APP_ORIGIN='http://localhost:3000'
npm.cmd run dev

# Terminal 3: interview jobs (after prerequisites)
Set-Location "<repository-root>/backend"
npm.cmd run interviews:work

# Terminal 4: resume/JD jobs (after prerequisites)
Set-Location "<repository-root>/backend"
npm.cmd run preparation:work

# Terminal 5: account verification/reset email (after prerequisites)
Set-Location "<repository-root>/backend"
$env:PUBLIC_APP_ORIGIN='http://localhost:3000'
npm.cmd run mail:work

# Terminal 6: browser app
Set-Location "<repository-root>/frontend"
npm.cmd run dev
```

Actual user URL: `http://localhost:3000/login`; dashboard after sign-in: `http://localhost:3000/dashboard`; setup: `http://localhost:3000/practice/new`. Backend: `http://localhost:5000/health`; private service: `http://127.0.0.1:8000/health`. Keep FastAPI private. The first, second and sixth processes were started during acceptance and each returned HTTP 200 at the final health/browser check; worker launch remains blocked as described above. Avoid starting duplicate instances on the occupied ports.

For a durable handoff, run these commands in your own terminals and manage their lifecycle there. The tool-started processes were verified during this session; their survival across the coding session is not a deployment or service-supervision guarantee.

## Environment variable status and requirements

| Process | Variables | Current redacted observation / required action |
| --- | --- | --- |
| Backend and DB-backed workers | `DATABASE_URL` | SET; loopback reachable; schema incomplete. Keep value private. |
| Backend/interview/preparation workers | `AI_SERVICE_URL` | SET and matches the launched loopback port 8000. |
| FastAPI | `GEMINI_API_KEY` | SET; no live request or credential-validity check authorized/performed. |
| Backend | `APP_ORIGINS`, `PUBLIC_APP_ORIGIN` | Missing from persistent loaded settings; explicitly supplied only to the started backend process as above. Use matching exact local origins in your own terminal/settings. |
| Email worker | `EMAIL_DELIVERY=http`, `EMAIL_HTTP_URL`, `EMAIL_HTTP_TOKEN`, `EMAIL_FROM`, `PUBLIC_APP_ORIGIN` | Delivery variables MISSING. Configure a real approved HTTP mail gateway privately. Existing gateway contract expects a successful bounded JSON receipt with a valid string `id`; verification links use the fixed browser origin. No default credentials or fake successful delivery were added. |
| Optional voice backend | `VOICE_ENABLED`, `DEEPGRAM_API_KEY`, `VOICE_TOPOLOGY` | MISSING; voice currently disabled. Leave `VOICE_ENABLED=false` for text-only use. Explicit real-voice use requires approved provider configuration, microphone consent and usage authorization. Never set provider keys in Vite/browser variables. |
| Production voice | `VOICE_TOPOLOGY=single-process`, `WEB_CONCURRENCY=1` | Required for the existing supported topology when deploying voice; multi-instance coordination is not implemented. |
| Optional process defaults | `PORT`, `NODE_ENV` | Backend defaults to 5000; use development settings locally. Production requires HTTPS origins and Secure cookie behavior. |

Do not send secret values through chat or test output. No new provider or paid service was introduced. Missing Deepgram configuration does not prevent text practice once the other prerequisites are satisfied.

## Tests and journey evidence executed during this acceptance

| Executed command | Result / scope |
| --- | --- |
| Backend `node --test tests/sql-browser.test.cjs tests/code-browser.test.cjs tests/auth-security.test.cjs tests/artifact-contracts.test.cjs tests/voice-provider.test.cjs` | 26 passed. Actual browser SQLite/JS/TS execution; auth/password/cookie/contract checks; controlled speech-provider adapter tests. Synthetic SQLite timeout measured about 1502.3 ms, not a production/provider claim. |
| Backend `node tests/run-integration.cjs --modes-only` | 15 passed including all six modes, optional reviewed/pasted personalization, adaptive scope, pause/resume and reports. 98 private API captures validated against real Pydantic models. Owned disposable PostgreSQL cluster stopped and removed. |
| Backend `node tests/run-integration.cjs --web-only` | 18 passed, 0 skipped, about 245.5 seconds. 85 private-service captures validated against actual Pydantic schemas. Covered the complete integrated journey, including JS/TS observations, scoring independence and controlled voice. Owned disposable PostgreSQL cluster stopped and removed. |
| Actual local HTTP and Chromium probes | Frontend/API/FastAPI returned 200 at the URLs above; protected requests 401, invalid input 400 and hostile Origin 403. Login controls rendered on desktop/mobile; no mobile login overflow. |

The isolated browser harness uses the real Express app, Prisma/PostgreSQL, background processing, HTTP cookie authentication and browser editors. AI questions/evaluations, email and speech are deterministic loopback substitutes; finalized candidate inputs and reports are genuinely persisted in the disposable database. A simulated AI journey does not establish a working real Gemini interview on the configured application database.

It covers login/verification -> dashboard -> configuration -> start -> answer -> adaptive follow-up -> pause/reload/resume -> completion/report, SQL schema/editor/reset/results, JS/TS public runs, source/observation recovery, artifact/hash associations, untrusted report evidence, voice captions/playback/recovery, cross-user denial and mobile/accessibility checks. Scores remain advisory AI rubric assessments; browser observations retain `BROWSER_REPORTED_UNTRUSTED`, `authoritative:false` and cannot set those scores.

Screenshots are generated local test artifacts: `frontend/test-results/local-acceptance-login-desktop.png`, `local-acceptance-login-mobile.png` and the existing synthetic journey screenshots. No screenshot of a real user's private interview was captured. Earlier full Node/Python/frontend results remain recorded in MVP_READINESS/TESTING as prior evidence; they are not represented as rerun by this acceptance.

## Friends/local blockers versus public-release blockers

Before friends can register and complete a real local interview: review/authorize the six pending migrations, configure email delivery, verify a mailbox-based account, start the workers, and explicitly authorize a minimal Gemini smoke test with the already-present key. No passwords, legacy-account claims, verification bypasses or live-provider successes were invented. Optional real voice additionally needs the provider variables, secure microphone context and a physical-device qualification run. No complete real-provider interview has been performed.

Public release remains blocked by TLS/WSS and reverse-proxy qualification; privacy, deletion/export/retention and backups; content-free monitoring; manual accessibility/device testing; provider regional/retention/billing policy; human evaluation calibration; and supported voice topology. Browser coding has no hard memory quota and may exhaust the user's browser. It is unsuitable for advertising unrestricted secure public execution or trusted grading; keep it a clearly scoped local preview, disable it for an unreviewed public deployment, or qualify a stronger execution design separately. Task 13 server execution remains unavailable; Python/Java/C/C++ execution is unavailable. No public deployment readiness is claimed.

The next acceptance action is operator configuration followed by opening `/login` and completing one explicitly authorized real interview. Further infrastructure or feature expansion is not required to identify these blockers.
