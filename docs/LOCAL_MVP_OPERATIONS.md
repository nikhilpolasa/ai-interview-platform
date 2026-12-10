# Local MVP unblock record — 15 November 2026

For current worker startup, see [Supervised local interview processing](INTERVIEW_WORKFLOW.md#supervised-local-interview-processing). The acceptance commands and process lists below describe the earlier qualification run.

Current incident/recovery: [INTERVIEW_WORKFLOW_RECOVERY](INTERVIEW_WORKFLOW_RECOVERY.md) records the preserved source-free session, confirmed stopped interview worker, corrected queue/transport/voice states, safe status command and conditional startup steps. Its job remains unprocessed; no additional paid operations are authorized.

**Verdict: BLOCKED for the complete requested acceptance journey.** Database and development-mail installation blockers are resolved. One actual browser account completed registration, verification, login, a real Gemini question, pause/refresh/resume, answer submission, a real Gemini evaluation, explicit finish and a persisted evidence-linked report. The adaptive follow-up was not generated before the authorized request allowance was exhausted. The operator subsequently stopped all further paid operations. Do not start provider-consuming workers or rerun the live driver under that revoked authorization.

This record supersedes the installation blockers in the earlier [local acceptance](LOCAL_MVP_ACCEPTANCE.md). It does not establish public-release readiness, real external email delivery, voice qualification, or human evaluation calibration.

## Database: authorized rollout completed

The configured datasource was checked internally as loopback PostgreSQL/public schema, with a non-production database name and environment. No connection string or password was printed. The initial two migration checksums matched disk; a disposable two-migration baseline showed no schema drift. The following existing migrations were inspected and rehearsed in dependency order:

| Migration | Preservation considerations |
| --- | --- |
| `20261027000100_password_sessions` | Nullable credential/normalized-email additions and sessions. Legacy users receive no default password and cannot be claimed through registration. |
| `20261027000200_email_recovery` | Verification/recovery/mail records with compatibility defaults; no credential backfill. |
| `20261027000300_durable_interviews` | Durable command/job/event records, constraints and opt-in workflow defaults; historical interviews remain compatible. |
| `20261027000400_rephrase_jobs` | Expands the allowed job-kind constraint. |
| `20261101000100_grounded_preparation` | Document/JD/version/preparation records, provenance and snapshot integrity constraints/triggers. |
| `20261106000100_general_practice` | Replaces the source-context constraint transactionally to allow explicit general-practice snapshots. |

`backend/scripts/prepare-local-upgrade.cjs` verifies the exact initial history, creates a custom-format backup, verifies its SHA256/catalog, restores it into an identity-guarded disposable PostgreSQL cluster, rehearses migrations using existing Prisma tooling, checks schema equivalence and compares legacy User/Interview/Question field hashes. It cleans up only its owned temporary cluster. It is deliberately specific to this upgrade, not a general migration bypass.

Executed from `backend`, before authorization:

```powershell
node scripts/prepare-local-upgrade.cjs --prepare
```

Verified backup: `<private-local-artifact>`.
The archive checksum was verified and retained locally.
Private preflight evidence: `<private-local-artifact>`.

After explicit operator approval, executed:

```powershell
node scripts/prepare-local-upgrade.cjs --apply-reviewed <private-local-artifact>
```

The apply path reverified the archive and fresh restore/rehearsal, compared live data against the backup, then applied only the six reviewed migrations. All eight migration records/checksums and final schema equivalence passed; original legacy fields were preserved. Both disposable clusters were stopped and removed. Private application evidence: `<private-local-artifact>`, including `liveLegacyDataPreserved`, `liveSchemaVerified`, `cleanupVerified`, all true. The later acceptance account/interview are intentional new local data. No reset, drop, truncate or overwrite of the configured database occurred.

**Do not rerun this baseline-specific upgrade command:** it now rejects the eight-migration database. Current read-only Prisma status command, from `backend`:

```powershell
node --require dotenv/config node_modules/prisma/build/index.js migrate status --config prisma.config.ts
Get-FileHash <private-local-artifact> -Algorithm SHA256
```

Recovery: stop owned API/workers, preserve the current database and private archive, and restore into a **new uniquely named local database**, never over the current one. Use the same PostgreSQL 16 tools and owner credentials, with password supplied through the process environment, not command arguments. This PowerShell example prompts locally without displaying a password:

```powershell
$pgTools='C:\Program Files\PostgreSQL\16\bin'
$env:PGHOST='127.0.0.1'
$env:PGPORT='5432' # use the reviewed datasource's actual local port
$env:PGUSER=Read-Host 'Local database owner'
$recoveryCredential=Get-Credential -UserName $env:PGUSER -Message 'Local PostgreSQL recovery only'
$env:PGPASSWORD=$recoveryCredential.GetNetworkCredential().Password
$recoveryDatabase='interview_recovery_'+(Get-Date -Format 'yyyyMMddHHmmss')
try {
  & "$pgTools\createdb.exe" --maintenance-db=postgres $recoveryDatabase
  if ($LASTEXITCODE -ne 0) { throw 'Create failed; stop without restoring' }
  & "$pgTools\pg_restore.exe" --no-owner --no-privileges --single-transaction --exit-on-error --dbname=$recoveryDatabase <private-local-artifact>
  if ($LASTEXITCODE -ne 0) { throw 'Restore failed; retain evidence and stop' }
} finally { Remove-Item Env:PGPASSWORD }
```

Run the recovery example from repository root after confirming local target/port. This manual recovery command was not executed against the configured database; actual isolated restore was verified twice by the helper. The archive contains the pre-upgrade schema: validate row counts/history and use compatible application code or a separately reviewed forward upgrade before switching datasource. `prisma migrate resolve` does not undo DDL. Never automatically mark a failed migration applied or change the datasource after a failure.

## Development email: actual capture, no external delivery

The existing authenticated HTTP gateway contract is unchanged. Added `backend/scripts/local-mail-capture.cjs` implements it in development only, binding `127.0.0.1:8025`. Production startup is refused. It generates an owner-private random bearer token, checks authorization/Origin, limits input/capacity and validates idempotency. Acknowledgments explicitly say `LOCAL_CAPTURE_ONLY`. The inbox contains real verification links produced by the application; no verification bypass or fake external-delivery receipt is used.

Messages are memory-only, bounded to 25, retained for 30 minutes and lost on restart. Private configuration is `<private-local-artifact>`; `.local/` is ignored by Git and these operational directories have owner-only Windows ACLs. Do not copy this configuration or inbox messages into reports/chat. The inbox UI at `http://127.0.0.1:8025` asks for the private token locally. This only establishes control of this operator's development inbox; it does not prove ownership of an external email address.

Required mail variables: `EMAIL_DELIVERY=http`, `EMAIL_HTTP_URL`, `EMAIL_HTTP_TOKEN`, `EMAIL_FROM`, `PUBLIC_APP_ORIGIN=http://localhost:3000`. The script supplies development values privately. Production still requires an approved HTTPS mail gateway, real sender/domain setup and verified delivery; none was tested here.

## Startup and currently running services

Use separate PowerShell terminals, starting from repository root. PostgreSQL was already running; no service installation/reset was needed. Existing private configuration supplies `DATABASE_URL` in backend and `GEMINI_API_KEY` in AI service. `AI_SERVICE_URL` must address the private loopback service. Never send these values to the browser.

```powershell
# Private AI, available but must receive no further provider operations for now
Set-Location ai-service
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log

# Backend (new terminal from repository root)
Set-Location backend
$env:NODE_ENV='development'
$env:VOICE_ENABLED='false'
$env:APP_ORIGINS='http://localhost:3000,http://127.0.0.1:3000,http://localhost:5000'
$env:PUBLIC_APP_ORIGIN='http://localhost:3000'
npm.cmd run dev

# Frontend (new terminal from repository root)
Set-Location frontend
npm.cmd run dev

# Local capture (new terminal from repository root)
Set-Location backend
$env:NODE_ENV='development'
node scripts/local-mail-capture.cjs --start

# Local email worker (new terminal from repository root)
Set-Location backend
$localMailConfig=Get-Content '<private-local-artifact>' -Raw | ConvertFrom-Json
foreach ($entry in $localMailConfig.PSObject.Properties) {
  [Environment]::SetEnvironmentVariable($entry.Name,[string]$entry.Value,'Process')
}
$env:NODE_ENV='development'
npm.cmd run mail:work
```

Frontend `http://localhost:3000/login`, backend `http://localhost:5000`, private AI `http://127.0.0.1:8000`, and capture `http://127.0.0.1:8025` all returned 200 at final check. Mail worker successfully captured the actual account verification message. `npm.cmd run preparation:once` ran with zero queued jobs and exited successfully; it proves DB-backed worker startup, not a real resume/provider preparation run.

**No continuous interview/preparation worker is running.** Once new provider usage is explicitly authorized, their existing commands from `backend` are `npm.cmd run interviews:work` and `npm.cmd run preparation:work`; these may consume any eligible queued work. Do not start them under the current stopped-provider instruction. The minimal acceptance used bounded invocations of the existing worker, not an alternate engine.

## Real browser/provider evidence and correction

`backend/scripts/accept-local-interview.cjs --live-authorized` used actual Chromium, real application HTTP/authentication, the configured database, real capture email and the existing durable worker/FastAPI/Gemini path. It has a cumulative six-operation allowance; an environment override cannot expand it. Its existing report has exhausted that allowance and cannot be resumed. Do not start a fresh run without new authorization.

Private evidence: `<private-local-artifact>`, `report.png`; generated test-account credentials are only in owner-private `account.json`. Exactly one local account and interview were used. Configuration: Technical Only, no resume/JD, adaptive intelligence enabled, one primary and at most one follow-up, coaching disabled.

| Operation | Actual result |
| --- | --- |
| First two dialogue attempts | Failed in restricted network context; no usable model response. |
| Third dialogue attempt | Real Gemini question returned successfully after normal-network service restart. |
| First two evaluation attempts | Failed; safe diagnostics confirmed provider HTTP 400 on the latter. |
| Sixth/final operation | Real Gemini evaluation returned successfully after serving-schema correction; persisted with evidence links. |

The original nested, tightly bounded evaluation serving schema was rejected with HTTP 400. Schema complexity is a documented [Gemini structured-output limitation](https://ai.google.dev/gemini-api/docs/structured-output). Reducing provider-grammar numeric/string/array bounds resolved the observed request; raw provider payloads were not recorded, so the exact internal provider rejection reason is not independently proven. Required fields/types/enums remain in the serving schema. All original application-side Pydantic bounds, evidence quote checks and deterministic total-score validation remain enforced; limits also remain in the prompt. Regression tests reject invalid scores and invented evidence.

Private AI errors now expose only a bounded classification header, never credential/prompt/provider text. The initial network issue was verified with certificate-validated TLS handshakes (no model request); no TLS check was disabled. Six counts are application operations, not an assertion about provider billing/retries or cost.

Actual browser stages passed: registration → captured verification email → verification → sign-in → dashboard → configuration/preparation → real question → pause → reload → resume → answer → real persisted evaluation. After paid operations stopped, the existing deterministic Finish command completed the interview without starting a worker or calling AI. Saved report API and browser refresh passed: **one evaluated answer, four evidence-linked claims, zero unscored questions, zero pending interview jobs**. Its persisted summary matched the report response. The full adaptive-follow-up acceptance stage remains incomplete; nothing was invented to fill it. Deepgram was not contacted.

## Focused checks executed

| Command | Result |
| --- | --- |
| Backend: `node --test tests/local-mail-capture.test.cjs tests/mail-security.test.cjs` | 3 passed: real loopback capture/gateway receipts, authentication/Origin, idempotency, retention, rejected delivery, production refusal. |
| AI service: `.venv/Scripts/python.exe -B -m unittest discover -s tests -p test_dialogue.py -v` | 8 passed, including compact schema strictness and sanitized failure metadata. SDK stubbed; no paid calls. |
| AI service: `.venv/Scripts/python.exe -B -m unittest discover -s tests -p test_contracts.py -v` | 8 passed; deterministic provider/HTTP contracts. Existing Starlette/httpx deprecation warning remains. |
| Backup/restore/rehearsal/live rollout | Passed as described above; owned disposable resources cleaned. |
| Actual browser acceptance/finalization | Real stages and missing follow-up described above; no mocked provider success. |

Full builds, all integration suites, SQL/coding and voice regressions were not rerun in this operational increment; see the dated earlier acceptance for their executed evidence. SQL/coding, server-runner configuration and scoring trust boundaries were not changed. Task 13 remains disabled; browser observations remain untrusted and cannot set authoritative rubric scores.

## Remaining actions and release gates

- No further paid request is authorized. The operator can inspect the existing saved report/account locally now. New adaptive real-provider verification requires a future explicit authorization; do not silently resume it.
- For other local users, keep the capture/mail worker running; each user verifies through the actual local inbox. A LAN/public invitation needs separate secure access/email configuration, not exposure of this private capture inbox.
- Real adaptive follow-up after the evaluation correction, all six modes with real provider semantics, live voice/device behavior and external email receipt remain unverified in this run.
- Public release remains blocked on TLS/WSS, privacy/retention/account erasure, monitoring/incident response, manual accessibility, human evaluation calibration and provider operational qualification. Browser worker memory exhaustion is not a hard isolated memory quota; public arbitrary coding execution is unsuitable without an explicitly accepted containment strategy. Task 13 cannot be enabled on the basis of browser execution or these tests.
- No commits, pushes, deployment, dependency installation or new migration was performed. Preserve the verified backup securely; it contains user data.
