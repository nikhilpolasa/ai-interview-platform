# Durable interview backend

## Prepared question and immersive start

New interviews configured in the browser request `prepareFirstQuestion`. PREPARE commits the plan and enqueues first-question generation under the existing interview lease and provider budget. The generation job saves the first question and its interactive problem metadata before setting READY. The question stays out of the authenticated snapshot, event stream, and workspaces until Start. Cancelling at READY discards the unasked question from the session and report.

Start publishes the saved question and sets the response timer in the same owner-scoped transaction. It enqueues no generation work on this path. Existing sessions created with the plan-only policy retain their original Start behavior. In provider mode, the approved budget must therefore cover first-question generation during Prepare.

The Start button requests browser fullscreen from the original user gesture. The active room has no fullscreen toggle. Escape, refresh, and fullscreen denial leave the server workflow and timing intact. Completed reports return to the standard application layout. See [assessment integrity qualification](ASSESSMENT_INTEGRITY_QUALIFICATION.md) for saved-answer lineage, simulated assessments and recovery verification.

Use the disposable offline runbook below for acceptance. From the repository root, run `npm.cmd run build --prefix frontend`, then run `node tests/run-integration.cjs --web-only` from `backend`. The harness checks the disposable database identity and uses deterministic loopback AI and speech fixtures.

## Supervised local interview processing

From the repository root, run `npm.cmd --prefix backend run dev:offline`. This builds the production-shaped SPA, provisions and identifies a fresh loopback PostgreSQL cluster, starts the real Express API, deterministic private AI substitute, and automatic interview/document/mail processing, and prints the login URL. Existing Node, Python virtual environment, PostgreSQL tools and installed dependencies are prerequisites. PostgreSQL 16 tools default to the standard Windows installation, or set `PG_BIN`.

Open the printed URL. Use the public synthetic fixture login `practice@aperture.invalid` with the fixture passphrase documented in [offline-dev.cjs](../backend/tests/offline-dev.cjs). Use synthetic data with this stack. The fixture listens on loopback and reserves no real provider work. Voice stays unavailable. Stop from the same terminal with Ctrl+C to stop and remove the cluster owned by this invocation. An abrupt process kill can leave the disposable cluster behind. Only remove a leftover after proving ownership and identity with the integration runbook.

Run `npm.cmd --prefix backend run dev:offline -- --browser-smoke` for a Chromium smoke of this exact entry point that exits after a persisted report. Run `node tests/run-integration.cjs --load-only` from `backend` for the separate 30-session concurrent API measurement.

The backend owns one local interview supervisor when an operator explicitly configures it. PostgreSQL holds an advisory leadership lock on a dedicated connection. Losing the connection stops new claims and sends the supervisor back through acquisition. The existing job leases and workflow-version checks fence commits. A successful command wakes the worker after commit, with a 650 ms polling fallback. The scope applies to both claims and timer expiry.

| Mode | Behavior |
| --- | --- |
| `maintenance` (default) | Backend and browser can serve saved work. The interview supervisor stays disabled. The private AI service blocks model calls unless explicitly enabled in its own process. |
| `offline` | Available under `NODE_ENV=test` with a scoped disposable database and a deterministic loopback substitute. The private AI service rejects requests bearing the offline marker. |
| `provider` | Requires a local database, one explicitly authorized owner, eligible interview IDs or an admission time, a private service token, a UTC expiry, and session, account and installation caps. The worker verifies private admission readiness before claiming jobs. |

The request budget is reserved in the job record before network I/O. It persists across jobs, explicit retries and restarts. Caps count operations reserved by this supervisor. Set future authorization amounts with prior one-shot usage in mind. The operation count includes private AI endpoint calls, including deterministic plan and decision requests. The outbound allowance is reserved for model-bearing operations. The private AI transport permits at most one Gemini HTTPS POST per admitted operation and blocks redirects and automatic retries. An expired lease without an outbound reservation can be recovered. A lease lost after reservation is settled as failed without automatically repeating the request. Timeouts consume the reservation because billing may be uncertain. An explicit retry must still fit within the interview’s remaining budget. No schema migration is needed.

### Run locally

Run each block from the repository root in a separate PowerShell terminal. Keep the PostgreSQL instance and the existing private configuration. Use the same browser origin in backend and frontend.

```powershell
# Backend in maintenance mode
Set-Location backend
$env:APP_ORIGINS = 'http://localhost:3000'
$env:PUBLIC_APP_ORIGIN = 'http://localhost:3000'
$env:INTERVIEW_LOCAL_MODE = 'maintenance'
npm.cmd run dev
```

```powershell
# Frontend
Set-Location frontend
npm.cmd run dev
```

Open `http://localhost:3000`. Check `http://localhost:5000/health/interview-worker` for heartbeat, queue-poll time, leadership status and private service readiness. The main `/health` still reports database connectivity. A healthy private admission check verifies local configuration and connectivity. Gemini quota, billing and key validity require a separately authorized live operation.

For an offline browser run, build from `frontend` with `npm.cmd run build`, then run `node tests/run-integration.cjs --web-only --workflow-only` from `backend`. That harness starts its own PostgreSQL and loopback substitutes and verifies their identity before accepting work.

**After explicit provider approval**, start the private AI process on loopback. Enter a private shared token of at least 24 printable ASCII characters into both terminals without printing it. The existing Gemini key stays in the private service configuration.

```powershell
# Private AI terminal
Set-Location ai-service
$providerToken = Read-Host 'Private interview service token' -AsSecureString
$env:INTERVIEW_PROVIDER_TOKEN = [System.Net.NetworkCredential]::new('', $providerToken).Password
$env:INTERVIEW_PROVIDER_MODE = 'provider'
$env:INTERVIEW_TRACE = '1'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

```powershell
# Backend terminal, after stopping the maintenance instance
Set-Location backend
$env:APP_ORIGINS = 'http://localhost:3000'
$env:PUBLIC_APP_ORIGIN = 'http://localhost:3000'
$env:AI_SERVICE_URL = 'http://127.0.0.1:8000'
$env:INTERVIEW_LOCAL_MODE = 'provider'
$providerToken = Read-Host 'Same private interview service token' -AsSecureString
$env:INTERVIEW_PROVIDER_TOKEN = [System.Net.NetworkCredential]::new('', $providerToken).Password
$env:INTERVIEW_LOCAL_OWNER_ID = Read-Host 'Authorized owner UUID'
$env:INTERVIEW_LOCAL_INTERVIEW_IDS = Read-Host 'Authorized interview UUIDs, comma separated'
$env:INTERVIEW_LOCAL_MAX_OPERATIONS = Read-Host 'Authorized operations per interview'
$env:INTERVIEW_LOCAL_MAX_REQUESTS = Read-Host 'Authorized outward requests per interview'
$env:INTERVIEW_LOCAL_ACCOUNT_MAX_REQUESTS = Read-Host 'Authorized cumulative outward requests for the account'
$env:INTERVIEW_LOCAL_GLOBAL_MAX_REQUESTS = Read-Host 'Authorized cumulative outward requests for the installation'
$env:INTERVIEW_LOCAL_POLICY_EXPIRES_AT = Read-Host 'Authorized expiry as a UTC ISO-8601 timestamp ending in Z'
$env:INTERVIEW_TRACE = '1'
npm.cmd run dev
```

For regular managed operation, have the operator provision these values with a private process supervisor or secret store. Keep the shared token out of shell history and process arguments. Account and installation counters cover the lifetime of retained supervised reservation records. Budget changes need operator authorization and a controlled worker restart. The worker stops paid dispatch at expiry.

From `backend`, the operator can run `node scripts/interview-status.cjs` without an interview ID for read-only queue counts, oldest pending work, expired leases, failure codes and reserved operations. `/health` checks database readiness and `/health/interview-worker` checks worker and private service readiness. Inspect the detailed runbook only for incident-specific work. Candidate credentials provide no access to operator tools.

For new interviews under an explicitly approved owner, set `INTERVIEW_LOCAL_ADMIT_AFTER` to the approved UTC instant in ISO 8601 format ending in `Z`. In that case, omit the ID setting unless specific older interviews are also approved. Admission uses the durable preparation record’s UTC creation time. The legacy `interviews:work` and `interviews:once` launchers exit with setup guidance. The independent document worker retains its own operator startup. On the private service, separately authorized document analysis requires `APERTURE_PRIVATE_COMPATIBILITY_PROVIDER=1`.

With `INTERVIEW_TRACE=1`, the backend emits content-free events for creation, durable command receipts, job claims, AI round trips, validation and commits. The AI service logs bounded dispatch timing by job ID. Chromium emits an `aperture:interview-render` event with timing fields and IDs. The browser uses a 420 ms interval while healthy processing is pending and a slower interval during idle or unavailable states. The timer uses server elapsed time and a local monotonic estimate between snapshots.

Phase 2A [adaptive intelligence](ADAPTIVE_INTELLIGENCE.md) adds explicitly opted-in `prepare.intelligenceMode:'adaptive-v2'`. Coaching sessions commit EVALUATING → REVIEW; owner-scoped `hint`, `retry_answer` and `continue` use existing receipt/version/lease machinery. REVIEW supports pause/resume and keeps the active response clock stopped. Only AWAITING_ANSWER advances the clock. Continue and Retry resume the clock when the next answering phase opens. Retries preserve prior evidence and share root quotas. Full Mock bypasses REVIEW, prohibits coaching and hides live evaluation until terminal. No new migration or independent engine; previous payloads/plans remain unchanged.

Phase 1 [configurable modes](INTERVIEW_MODES.md) extends prepare payloads and pins deterministic category/topic/difficulty policy in existing jobs/blueprints. All progression still uses these commands/events/leases. No resume/JD is required for explicitly marked general practice. SQL is a scoped conversational round; coding retains UNAVAILABLE execution. Old mode-less payloads/plans remain compatible; new mode fields cannot be combined with legacy `rounds`.

TASK 11: optional controller-owned `prepare.rounds` selects CODING/SYSTEM_DESIGN alongside existing text rounds. `save_artifact`, fail-closed `run_code` and artifact-linked `answer` reuse the same receipts, workflow versions, ownership, event ordering and state machine; no parallel engine was added. [INTERACTIVE_ROUNDS](INTERACTIVE_ROUNDS.md) owns limits, frozen problem/revision contracts, canonical answer construction and per-answer rubric/report semantics. Execution is unavailable and never inferred from AI review.

Aperture 4.0 extends [voice processing](VOICE.md) through the existing interview state machine. The answer command accepts a validated `transcriptEventId` and records corrections. The candidate confirms the final draft in the answer editor before evaluation. Voice delivery uses the server response clock, one bounded first-reading allowance per question and a receipt tied to the media and playback epoch. Default offline development leaves voice disabled. `npm.cmd --prefix backend run dev:offline -- --browser-voice` runs the isolated Chromium journey with controlled speech. [Aperture 4.0 qualification](APERTURE_4_QUALIFICATION.md)

TASK 7 adds opt-in professional dialogue and `clarify` through existing jobs, state and receipts. [INTERVIEW_INTELLIGENCE](INTERVIEW_INTELLIGENCE.md) specifies intents, limits, memory and compatibility. Lifecycle, lease fencing, ownership and terminal snapshots remain authoritative; language models cannot choose transitions or quotas.

Continuation / TASK 005 backend slice, 27 October 2026. Source: `backend/src/interviews/{contracts,service,worker,routes,run-worker}.ts`, existing interview routes/AI client, migration `20261027000300_durable_interviews`. [Product requirements](PRODUCT_SPEC.md) remain the full scope; this implements durable text-interview progression, not every M2 conversation feature or a production release.

## Compatibility and ownership

Create sessions through the existing authenticated `POST /interviews` with `{jobTitle,resumeText}`. That creation endpoint is still non-idempotent. A fresh PENDING session enters durable mode when its first `prepare` command commits. It must have no saved profile, blueprint or questions; existing history is not guessed, rewritten or adopted automatically. Existing sessions remain in their original mode and keep their data and synchronous APIs.

Once `workflowManaged=true`, the legacy start/prepare/first-question/answer/decision mutations reject the session with 409. Their final database predicates also require unmanaged mode, so requests admitted before a mode change cannot write afterward. Durable commands have one policy authority. This is an explicit compatibility boundary, not a claim that the old workflow has been fully migrated to asynchronous jobs; a future reviewed migration can retire the compatibility path.

All new routes inherit cookie authentication, verified-account eligibility, no-store responses and Origin controls. POSTs also require CSRF. Owner identity comes from authenticated context. Interview row locks, reads and writes include ownership; job/command composite foreign keys bind their owner to the interview owner. A question ID from another interview cannot be substituted. Worker inputs are internal references, never caller-selected owners or provider-returned resource IDs.

## Command protocol

`POST /interviews/:id/commands` accepts `{type,payload?}` with strict fields. Required headers are `Idempotency-Key` (8–128 ASCII letters/digits/`._:-`) and `If-Match` (current integer workflow version, preferably quoted). Obtain the version from `GET /interviews/:id`, which returns an ETag and `workflowVersion`.

| Type | Payload | Preconditions / result |
| --- | --- | --- |
| `prepare` | `{experienceLevel,durationMinutes?,maxFollowups?}` | Fresh unprepared PENDING session, role >=3 characters, resume >=50. Duration 10–90 minutes (default 30), follow-ups 0–2 (default 1). 202 creates durable PREPARE job. |
| `start` | `{}` | READY; 202 saves introduction event and queues first primary question. |
| `answer` | `{questionId,answer}` | Current AWAITING_ANSWER, active and within time budget; 1–5000 trimmed characters. 202 persists text and evaluation-job intent in one transaction before any AI call. |
| `repeat` | `{questionId}` | Same owned active unanswered turn; at most three committed requests per question. 200 records candidate request and interviewer repetition from persisted content, without AI or scoring changes. |
| `rephrase` | `{questionId}` | Same turn; at most two committed requests per question. 202 records intent, freezes response time and creates REPHRASE job. Success records new wording as an event and restores AWAITING_ANSWER on the original question. |
| `skip` | `{questionId}` | Same active-turn requirements; 202 advances without fabricating answer/evaluation/score. |
| `pause` | `{}` | Active AWAITING_ANSWER with no pending job; 200 freezes response-time accumulation. Pending AI work must settle first. |
| `resume` | `{}` | PAUSED; 200 restarts response timing on the same question. |
| `finish` | `{}` | IN_PROGRESS or PAUSED. 200 completes partial summary, except an accepted answer currently being evaluated: 202 records finishRequested and waits for its evaluation. |
| `cancel` | `{}` | Any nonterminal managed session; 200 ABORTED, cancels pending work and retains submitted data with an explicit partial summary. |
| `retry` | `{jobId}` | Current pending operation is FAILED and phase JOB_FAILED; 202 creates a new bounded-attempt job from the same immutable references. The old failure remains auditable. |

Accepted responses are `{interviewId,version,operationId,eventCursor}`. Async acceptance is 202, not a claim that a question/evaluation/report already exists. Poll the snapshot or operation endpoint. Replaying the same normalized command/key returns the original status/body, including after worker progress; `X-Idempotent-Replay: true` identifies replay. It does not return a newly generated result or repeat a paid provider request. The receipt version/cursor are the original acceptance values; read the current snapshot afterward.

Within an owner-locked interview transaction, an existing receipt is checked before the version/terminal-state precondition. Same key with different normalized input returns 409. A distinct command with a stale version returns 412. Missing/malformed precondition headers return 428 (invalid key/range returns 400); invalid fields return 400, invalid state 409, missing/foreign resource 404. Successful commands atomically write state, receipt, events and any next job. Failed commands leave no partial state or receipt.

Example flow, after normal sign-in and email verification:

1. Create an interview and read its snapshot (initial version 0).
2. Submit `prepare` with a unique command key and `If-Match: "0"`.
3. Poll until READY, then submit `start` using the newly read version.
4. Poll until AWAITING_ANSWER; submit the current question's answer with another unique key/current version.
5. Repeat snapshot/answer until COMPLETED, or use pause/skip/finish/cancel. Request `/report` only when terminal.

The worker changes the domain version on committed progress/errors, so clients must refresh it before a new command. Claims and clock metadata can change without a domain version change; snapshots are explicitly no-store, not a cache protocol. There is no anonymous operation polling, owner header override or test-only bypass.

## Read/recovery contracts

| GET endpoint | Result |
| --- | --- |
| `/interviews/:id` | Repeatable-read snapshot: mode, status/phase/version, current question, ordered questions/answers/evaluations/decisions, blueprint, time budget, event cursor and safe pending-job metadata. Resume text/contact profile and lease credentials are omitted. Legacy sessions are readable with managed=false, without invented turn reconstruction. |
| `/interviews/:id/jobs/:jobId` | Owner/session-scoped kind/status/attempts/error/available time and timestamps; no raw job input, owner selector or lease token. |
| `/interviews/:id/events?after=N` | Ordered durable events, up to 100 per page, nextCursor/latestCursor. Continue while nextCursor < latestCursor. Invalid cursor returns 400; cursor beyond the current snapshot returns 409 and requires resnapshot. Replaying a page is safe; deduplicate by event ID/sequence. |
| `/interviews/:id/report` | Immutable deterministic completion/cancellation summary or 409 if not ready. Foreign/missing interview returns 404. |

Events include command acceptance, introduction, section transition, question readiness, answer acceptance, evaluation readiness, committed decision, retry/failure and closing. Sequences are allocated under the session row lock and committed atomically, with a database unique constraint. Failed notifications do not lose state: this version uses polling, and later push transports can replay the same event log. No WebSocket/media transport is claimed here.

## State and work ownership

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> PREPARING: prepare command opts in
  PREPARING --> READY: valid profile and plan
  READY --> IN_PROGRESS: start
  IN_PROGRESS --> PAUSED: pause while awaiting response
  PAUSED --> IN_PROGRESS: resume
  IN_PROGRESS --> COMPLETED: coverage / time / finish
  PAUSED --> COMPLETED: finish
  PREPARING --> ABORTED: cancel
  READY --> ABORTED: cancel
  IN_PROGRESS --> ABORTED: cancel
  PAUSED --> ABORTED: cancel
```

Active phases: GENERATING → AWAITING_ANSWER → EVALUATING → DECIDING. A decision commits a bounded FOLLOW_UP/CLARIFICATION, queues the next primary, or completes. PREPARING/READY and terminal phases are explicit. Permanent/exhausted job failure sets JOB_FAILED while retaining lifecycle status, pending job reference and every accepted answer. The user can retry, cancel, or finish an active failed session with unscored evidence disclosed.

Each session has one pending operation. Jobs are PREPARE, GENERATE, EVALUATE or ADVANCE, claimed through `FOR UPDATE SKIP LOCKED` with a 120-second lease and random fencing token. A session epoch and pendingJobId bind results to the intended workflow. Result commit obtains the owner-scoped session lock followed by the job lock and checks lease token/expiry, epoch, phase, mode and status. An expired/stale/cancelled result cannot commit. Cancellation/terminal completion increments the epoch and cancels pending/running jobs. Workers never hold a DB transaction while calling Python/model services.

Domain version and epoch have different jobs: version orders user commands/progress; epoch invalidates work on termination. FinishRequested may increment the version without invalidating the pending evaluation, allowing an accepted answer to finish safely. Pause is intentionally limited to response phases; arbitrary mid-generation suspension is not implemented.

Provider calls use 30-second deadlines (at most two sequential calls per job) and a 2 MiB JSON response bound. Network errors, HTTP 429/5xx and interruptions retry at most three attempts with jittered exponential backoff; Retry-After is honored up to 15 minutes. Malformed/semantically invalid outputs fail without fabricated scores or unbounded repair loops. Expired crash leases can be reclaimed; exhausting three attempts exposes LEASE_EXHAUSTED without another provider call. Explicit user retry starts a new job/attempt budget; it is not automatic endless retry. Paid calls can duplicate after ambiguous worker/network failure; one committed outcome is guaranteed only under the tested database invariants, not exactly-once billing.

Both interview and mail workers compare Prisma's UTC `timestamp without time zone` values to `timezone('UTC', NOW())` in raw SQL. The first new suite exposed that plain NOW() incorrectly interpreted leases/backoff on a non-UTC database session, repeatedly reclaiming jobs and rejecting valid commits. That fix also applies to the existing mail lease predicate. Tests now deliberately configure PostgreSQL Asia/Kolkata and verify unexpired leases cannot be reclaimed, expired leases can, and late workers cannot overwrite the winner. Existing timestamps/data were not converted or rewritten.

## Adaptive policy, data and time

Retain existing Python resume analysis, deterministic planner, question generation, scoring and adaptive engine. Node runtime contracts check full required resume-profile shapes, blueprint section counts/totals, bounded fields, question section/difficulty, exact normalized duplicates, score bounds/sums and adaptive-policy boundaries. Shared fixtures check Python and Node agreement at 4/5/8 score boundaries, blank focus and follow-up caps. This is compatibility validation, not an AI accuracy benchmark.

Primaries use their one-based blueprint position; section selection respects each section's question_count. Question.sequence is the global presentation ordinal, including probes, distinct from currentPrimaryIndex. Follow-ups/clarifications inherit the root primary index, section/difficulty, rootPrimaryId and immediate parentQuestionId. They consume the root's cap across the chain and are answered/evaluated through the same durable path. Questions/answers/evaluations/decisions remain persisted. The generator receives bounded recent history; Node also rejects exact duplicates against all session questions. No model result selects resource IDs or lifecycle state.

Preparation and generation reuse immutable context guarded by mode/state; accepted answers cannot be overwritten. Job input stores references/parameters rather than another plaintext copy of the answer or resume. This is not yet a generalized revisioned Answer/Evaluation/Memory model; transcript correction and versioned reevaluation remain later work.

Only active AWAITING_ANSWER time consumes the 10–90 minute budget. Pause excludes time; provider/preparation waits are excluded. The timer begins when a question is committed, so text transport/client delivery delay is not separately measured. Workers expire overdue response phases; answers received after the budget reject, and the worker completes a TIME_LIMIT summary. An answer accepted before finish is evaluated before its summary; failure is explicit and retry/partial finish remains possible. Accurate media playout/turn timing, presentation acknowledgment and reconnect grace are future real-time work.

Summary v1 reports planned/asked primaries, asked/answered/evaluated/unscored questions, evidence IDs and a disclosed unweighted mean of evaluated question scores, including probes. Skips, missing answers, failed evaluations and cancelled work do not become zero scores. Terminal summary creation is atomic with closing state/events. It is a technical-practice summary, not the later calibrated multi-format report, personalized improvement plan or employability judgment.

## Running, migration and verification

Generate the updated Prisma client using the existing documented command. The fifth migration is additive: legacy mode stays false, new pointers stay null, existing user/auth/interview/question/answer/evaluation snapshots remain intact. No backfill guesses which legacy question is active. New job/command composite owner foreign keys, event/receipt uniqueness, metadata/range checks and nullable question metadata are added. Current-question/root pointers and semantic state combinations are application-enforced; this migration does not pretend to repair every legacy database integrity risk.

```powershell
Push-Location backend
npm.cmd run interviews:once
# Or supervise separately alongside the API and mail worker:
npm.cmd run interviews:work
Pop-Location
```

These commands use the configured DATABASE_URL/AI_SERVICE_URL. They were not run against development data in this task. Tests import the worker with a verified disposable database and loopback AI service. Run/supervise the worker for async commands and time expiry; without it acceptance remains pending. CLI output contains counters only. Production needs queue-age/error/cost alerts, service authentication/private networking, shared quotas, retention/deletion of jobs/events/receipts and load testing. No production deployment or live Gemini call was performed.

TASK 005 historical checkpoint: the integration harness applied five migrations, verified old snapshots/default mode, and ran the original auth/workflow and recovery suites plus durable scenarios. Verification covers command replay/conflict/stale versions, complete multi-section sessions, follow-up and clarification lineage/evaluation, immutable concurrent answers, timers/pause/skip, finish/cancel races, transient and invalid upstream recovery, crash lease reclaim/exhaustion and owner/auth/verification/CSRF checks. Cross-service captures include `/interview/follow-up` and are validated against actual Pydantic models. See [TESTING](TESTING.md) for current commands/results.

Verified results: typecheck/build, 13 Node tests, 51 integration scenarios (26 workflow + 14 recovery + 11 durable), 150 captured request contracts and 13 Python tests pass. Windows EPERM still blocks a clean Prisma native-DLL overwrite; generated metadata was read back successfully and the existing DLL matches the installed engine byte-for-byte. No process was stopped to force replacement. All owned disposable clusters were removed and development data was untouched.

TASK 006 adds the accessible [web client](WEB_APP.md), owned history API and repeat/rephrase commands above. REPHRASE is now a fifth leased job kind; it temporarily enters REPHRASING, preserves the original question/answer association, validates new wording against section/difficulty and normalized duplicates, and appends an interviewer.rephrase event before restoring response timing. Failed/retried/cancelled rephrasing uses the same fencing/epoch/pending-job rules as other jobs. The per-question request cap counts accepted intent, including failed attempts, while retry reuses the existing job input. Python preserves original topic/section/difficulty; semantic equivalence still needs live/human quality evaluation.

The sixth migration expands only the existing InterviewJob kind check. Current tests apply six migrations and validate seven private AI request contracts, including /interview/rephrase. New owner-only history pagination and app transport decisions are in WEB_APP; current verification is in TESTING. Full candidate introductions, hints, factual summaries, transcript revisions, calibrated improvement plans and media remain open. Session creation remains non-idempotent and legacy history is not silently migrated.

## Grounded preparation extension

The subsequent grounded-preparation task adds [reviewed resume/JD version snapshots and evidence reports](GROUNDED_PREPARATION.md). New `POST /api/preparation/interviews` is retry-safe; compatibility `POST /interviews` remains non-idempotent. A fresh bound session follows the same managed `prepare` command. Optional `primaryQuestions` is 3–15 (default 10), allowed only with a reviewed-input binding; role, experience, duration and follow-up caps retain existing validation. Node enforces the exact returned quota and technical/project/behavioral coverage. Later library edits/deletion do not change the frozen binding.

Managed PREPARE reuses the reviewed profile instead of invoking resume analysis again, and passes compact source-aware JD/candidate claims to the private deterministic planner and question service. Grounded evaluation uses the additive `/interview/evaluate-grounded` contract with validated answer quotes and rubric dimensions. The existing evaluation/advance/follow-up policy is unchanged. Completion snapshots actual question/answer/evaluation event IDs into optional `summary.detail`; no report regeneration occurs on GET. Terminal report and preparation snapshot immutability are now also enforced by DB triggers.

The current harness applies seven migrations and validates nine JSON request contracts plus real multipart PDF extraction. Preparation jobs have their own bounded leased worker (`preparation:work`); interview workers retain their existing scheduling responsibility. Earlier verification/DLL-limit statements above are historical; see TESTING for the successful current generation and suites. Voice, camera, broader memory, human rubric calibration and generalized report revisions remain future scope.
