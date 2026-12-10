# Local interview workflow incident — 15 November 2026

**The existing interview is preserved and can continue. It has not been processed. Real interview delivery remains blocked until new provider authorization permits starting the interview worker.** No Gemini/Deepgram request, development-job retry, new local account/interview, data reset or migration was performed during this investigation.

## Confirmed current state

Read-only configured-loopback database inspection and authenticated HTTP reads agree:

| Field | Value |
| --- | --- |
| Interview | `<interview-id>` |
| Status / workflow phase | `PREPARING` / `PREPARING` |
| Workflow version / event sequence | `1` / `1` |
| Mode / answer mode | `FULL_MOCK` / `TEXT` |
| Response budget | 600 seconds; not started |
| Questions / current primary index | 0 / 0 |
| Pending job | `<prepare-job-id>` |
| Job kind / status / attempts | `PREPARE` / `PENDING` / 0 |
| Job creation / eligibility | `Eligible at inspection` |
| Lease / error / completion | None / none / none |
| Plan | Not prepared yet; null blueprint is valid at this stage |
| Source binding | General practice; no resume or JD attached |
| Events | One `command.prepare`; no generated-question/evaluation events |

No interview worker or document-preparation worker process was running. Backend, Vite frontend, private AI service and local mail worker processes were present. The source-preparation queue uses `PreparationVersion` records, not an additional `PreparationJob` table; it had no pending source work. The existing session needs the **interview** worker to process its PREPARE job; optional-context omission does not require a resume-analysis worker.

The final read-only diagnostic reconfirmed version 1, event sequence 1, pending PREPARE, attempts 0 and no lease/questions. Nothing was resubmitted. The newly authenticated diagnostic browser rendered the delayed-worker explanation with zero alerts, no voice panel and zero microphone requests. Private screenshot: `<private-local-artifact>`.

## Root causes and limits of the evidence

1. **Unprocessed durable work:** the required interview worker was intentionally stopped when earlier provider authorization ended. Saving/preparing an interview enqueues work; Express does not execute that work inline. The application previously displayed indefinite preparation without explaining that the job had never been claimed. A frozen 10-minute response budget is expected before question delivery, not evidence that AI is currently processing.
2. **Misclassified transport errors:** the exact observed “unexpected response … try again” text originates in JSON decoding, not the separate structured-response validation branch. Safe summaries of existing Vite console output contained four `ECONNREFUSED`, one `ECONNRESET` and five proxy-error markers. Current actual snapshot/events responses return 200 and pass the frontend schemas. This supports a transient backend/proxy interruption; the original failed response body/timestamp was not retained, so a precise historical request cannot be identified. A non-JSON 503 reproduces the misleading generic error deterministically. No current frontend/backend state disagreement was found.
3. **Wrong pre-plan voice UI:** the room formerly treated any session without an explicit prepared-plan TEXT field as voice-enabled. During PREPARING the plan is null, even though the pending job correctly specifies TEXT. This exposed microphone controls on a text interview.
4. **Voice state resurrection:** failed voice startup already called cleanup, but `VoicePanel.enable()` subsequently called `setQuestion()` on that stopped client. With no question, it emitted `thinking`, replacing `unavailable`; it could also re-enable stopped track flags. A related explicit `PROVIDER_UNAVAILABLE` termination was absent from the client's termination whitelist and could trigger transport-style automatic readmission. Both are corrected.

The original user's browser/device stream cannot be inspected from a separate headless browser. Do not claim that physical microphone indicator was observed off. Tests verify track stop/context cleanup and no resurrection/readmission; a fresh real-session browser made zero microphone requests. Reload the existing tab to discard its old client; if its browser capture indicator remains, close that Aperture tab and reopen the same saved session.

## Corrections

- `backend/src/interviews/operation-status.ts`: read-only job observations distinguish queued, delayed-unclaimed, running lease, expired lease, scheduled retry and failure. A pending eligible job unclaimed for 15 seconds becomes `DELAYED_UNCLAIMED`. This is **not** a heartbeat or proof that a worker is dead: the worker may be stopped or busy. No claim/lease/retry is performed by a GET.
- `backend/src/interviews/routes.ts`: the owner-scoped snapshot exposes those observations, public job timestamps, requested answer mode from the pending prepare envelope, and a boolean configured-voice capability. Never returns raw job input or provider credentials. Voice configuration does not prove external-provider liveness. No schema migration or workflow-version increment is needed for these additive read fields.
- `frontend/src/api.ts`: non-JSON upstream failures now identify API/backend unavailability, retain safe status/retry behavior and avoid exposing gateway contents. Strict successful-response schema validation remains intact. Interrupted commands retain their exact idempotency envelopes.
- `frontend/src/Room.tsx`: delayed preparation, missing jobs, scheduled retries and expired leases have explicit explanations and a read-only Refresh status action. The unprepared plan is labeled correctly; the timer is a budget that has not started. Voice appears only for an explicitly requested VOICE session, including before its plan is available. Existing lifecycle version/receipt handling is preserved.
- `frontend/src/VoicePanel.tsx` and `voice-client.ts`: configured-unavailable voice never offers capture controls, has explicit text fallback, stops local resources and cannot be reset to thinking by later room updates. Voice admission waits for an actual answerable question and consent. Explicit server termination releases the microphone/playback and does not automatically readmit; unexpected transport disconnects retain existing bounded reconnection.
- `backend/scripts/interview-status.cjs`: operator-only, loopback-development diagnostic with an explicitly read-only transaction. Reports identifiers/state/queue metadata only; never imports workers or prints source text, answers, connection strings, tokens or credentials.

Authentication, owner-scoped reads, CSRF, idempotency, state transitions, scoring and immutable reports are unchanged. Browser execution remains untrusted; Task 13 remains disabled.

## Operating the real local application

For an explicitly authorized source-free text acceptance interview still at version 1
and epoch 0, the scoped runner can process its exact PREPARE job, issue one authenticated
Begin command, and process its first GENERATE job. From `backend`:

```powershell
node scripts/start-scoped-interview.cjs --one-gemini-request-authorized <interview-id> <prepare-job-id> <acceptance-fixture-folder>
```

The runner uses the existing private account fixture from `.local/`, skips the global
expiry sweep, and stops after confirming the saved question in Chromium or on any failure.
It uses a dedicated Gemini transport with a single outbound dispatch. A failure or timeout
ends the run and any additional provider request requires separate authorization.

Required for general text interviews: PostgreSQL → private AI service → backend → frontend, plus an authorized **interview worker**. Account creation additionally needs the configured capture/gateway and mail worker. PDF/JD extraction additionally needs the **preparation worker**. Voice is optional and is currently configured off; text does not depend on Deepgram.

Use the complete launch/configuration instructions in [LOCAL_MVP_OPERATIONS](LOCAL_MVP_OPERATIONS.md). Do not run migrations again for this fix. Before starting any provider-consuming worker, inspect eligible work and obtain new explicit authorization covering its possible requests/retries. Current authorization is exhausted.

Safe status check now, from `backend`:

```powershell
node scripts/interview-status.cjs <interview-id>
```

The diagnostic fails closed outside a loopback development datasource and uses `SET TRANSACTION READ ONLY`. It can be rerun without provider requests. Read-only HTTP equivalents, through the authenticated browser, are `/api/interviews/:id`, `/api/interviews/:id/events` and `/api/interviews/:id/jobs/:jobId`.

On Windows, inspect provider-worker process IDs without printing command lines or environment values:

```powershell
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'src[/\\](interviews|preparation)[/\\]run-worker' } |
  Select-Object ProcessId, ParentProcessId
```

If process inspection is denied, use the worker's own terminal or Task Manager; do not infer an active worker from `/health`. Health only proves API/database connectivity. An absent process plus attempts 0 and a long-unclaimed job explains this incident. A valid lease means a job is held, not guaranteed provider progress. An expired lease must be recovered by an authorized worker; never manually clear it in development data.

### Resume this exact session, only after new authorization

1. Keep the existing database, account and interview. Confirm the existing job remains pending with the command above.
2. Confirm the existing private AI service is listening on `127.0.0.1:8000`, backend on 5000 and frontend on 3000, with the existing private `GEMINI_API_KEY`, `AI_SERVICE_URL` and datasource configuration. Never print their values. Keep `VOICE_ENABLED=false` for this text acceptance.
3. **Only after approval**, follow the [supervised worker startup instructions](INTERVIEW_WORKFLOW.md#supervised-local-interview-processing) with the exact interview ID and approved budget, or use the scoped one-shot runner above for the first question only.
4. Open `http://localhost:3000/interview/<interview-id>`. Refresh status performs only reads. The existing job should transition to READY when preparation commits. Click Begin interview once to enqueue question generation. Answer/evaluation, follow-ups, clarification/rephrase and manual Retry processing can initiate additional model work when the worker runs. Finish/cancel and pause/resume themselves follow deterministic commands; an already running provider request may still finish.
5. If an action's acknowledgment was lost, use **Confirm last request**, preserving its saved key/version. Do not manufacture a new request or edit session storage. If the server reports a stale version, refresh the snapshot rather than resubmitting different input. Do not retry failed provider jobs until their cost/authorization is reviewed.
6. Monitor status/attempts with the read-only diagnostic. If a worker is intentionally stopped, leave the saved job intact; stop its own terminal gracefully, allowing in-flight work to settle. Do not kill unrelated processes. Confirm no provider-consuming worker is left running when its authorization ends.

Until step 3 is authorized, the correct behavior is the explicit waiting screen, not fabricated questions or a claim of a working real-provider interview.

## Verification

All mutation fixtures use the existing guarded disposable PostgreSQL harness, deterministic loopback AI/mail/speech providers and real HTTP/browser interactions. The development session was only read; automatic test account/interview creation is confined to disposable databases.

- Backend `npm.cmd run typecheck` and `npm.cmd run build`: passed.
- Backend `node --test tests/durable-contracts.test.cjs tests/auth-security.test.cjs`: **7 passed**. Job classification includes delayed work, eligibility-clock boundary, retries, valid/expired leases and failure. Existing credential/CSRF/command guards remain tested.
- Frontend `npm.cmd run build`: passed; existing optional TypeScript-runtime chunk-size warning remains.
- Frontend `npm.cmd test`: **60 passed across 13 files**, including failed-admission cleanup, no post-stop thinking/capture resurrection, no automatic readmission after explicit provider termination, configured-unavailable controls, delayed TEXT preparation and non-JSON proxy errors.
- Backend `node tests/run-integration.cjs --web-only --workflow-only`: **6 passed, zero failed, 14 intentionally skipped**, **65.4 seconds** test duration. **16 captured requests** validated against actual Python/Pydantic request contracts. Owned PostgreSQL cluster stopped and removed.
- That browser run covers source-free creation and preparation, stopped-worker notification with unchanged version/zero attempts, non-JSON proxy outage/recovery, first question, answer/evaluation, adaptive follow-up, lost pause acknowledgment with identical replay, refresh/resume, two saved evaluations and evidence-linked report refresh. It also covers configured-unavailable voice with zero getUserMedia calls, functional text answers in a VOICE-selected session, controlled streaming/interruption and denied-microphone fallback. No synthetic result is a live-provider/device claim.
- An initial new browser test reloaded before the pause receipt was confirmed and correctly encountered the existing pending-command barrier. The test was improved to deliberately lose/replay the pause acknowledgment and assert exactly one saved pause command. Its focused contract-coverage flag was also corrected to require the endpoints actually exercised, while validating every captured request against its unchanged model. Initial failure was not counted as a pass; its disposable cluster was cleaned.
- Actual local authenticated browser: preserved session rendered `DELAYED_UNCLAIMED`, TEXT, voice configured false, zero alerts and zero microphone requests. Version 1 and attempts 0 remained unchanged. This validates the corrected waiting/error UI, **not** real question delivery.

Remaining limits: no real-provider retry or real interview completion was performed here; original physical-device capture state is unobservable; worker-age observations do not replace production process supervision/heartbeats. No new dependencies, migration, reset, commit, push or deployment.
