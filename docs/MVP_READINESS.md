# MVP completion checkpoint

Latest local update, 15 November 2026: [LOCAL_MVP_OPERATIONS](LOCAL_MVP_OPERATIONS.md) supersedes the installation findings below. Six reviewed migrations applied after verified backup/restore and explicit approval; legacy data preserved. Actual captured verification, browser sign-in, real Gemini question/evaluation, pause/resume and persisted report passed. The real adaptive follow-up remains unverified; further paid operations were stopped by the operator. **Complete requested local acceptance: BLOCKED**. No public-release approval or live voice qualification is implied.

15 November 2026 local-installation acceptance: **NOT READY on the currently configured database/environment**. [LOCAL_MVP_ACCEPTANCE](LOCAL_MVP_ACCEPTANCE.md) records actual startup/browser checks: PostgreSQL is reachable but six authentication/workflow migrations are pending; email delivery is unconfigured; Gemini key presence was confirmed without a live request; voice is unconfigured. The earlier READY WITH LIMITATIONS verdict below describes the tested implementation in a fully provisioned disposable environment, not successful real usage of this machine's installation. No existing database was migrated or user data changed during acceptance.

14 November 2026. This is an integrated local-MVP checkpoint, not a deployment or a production security approval. The local working tree remains authoritative and unpublished. No real Gemini/Deepgram call, production migration, deployment, commit or push is part of this work.

## Integrated functionality

- Registration, verification, login/logout, cookie session restoration/revocation, CSRF/Origin validation, candidate-owned history, reset and restricted legacy recovery.
- Six interview modes with role, difficulty, duration, topic and text/voice configuration. Resume and JD are optional. Reviewed PDF/text profiles, source provenance and JD context remain available for personalization.
- One durable interview engine with professional introductions, one current question, bounded adaptive follow-ups/clarifications, Practice coaching/retries, Full Mock feedback withholding, pause/resume/reconnect and immutable completion reports.
- SQLite browser practice: schema/sample data, query/save/reset/submit, bounded real SQLite/WASM public-fixture execution and untrusted persisted observations.
- Coding practice: saved/versioned JS/TS/Python/Java/C/C++ source, problem statements, examples, constraints and public cases. JavaScript and TypeScript execute in disposable browser workers. The remaining four languages are explicitly unavailable for execution. Submit source plus reasoning through the existing answer command.
- Reports link questions, answers, evaluations, source revisions and browser observations. Browser pass/fail cannot set rubric scores or become server-verified execution. System-design artifacts and keyboard controls remain available.
- Existing optional English voice: explicit microphone-processing consent, PCM streaming/VAD, STT partial/final captions, review/edit or opt-in automatic submission, persisted final transcript/answer links, interviewer TTS playback, interruption/mute/repeat, device selection, bounded reconnect and text fallback. App raw-audio recording remains off. Voice is disabled unless an operator explicitly configures the existing provider.

## Corrections in this completion increment

1. Version-2 coding problems now produce legacy UNAVAILABLE attempt metadata. The unchanged `executionSuite` still rejects version 2 for Task 13 execution. Version-1 fingerprints remain unchanged; v2 metadata has its own versioned fingerprint. This is a data-only compatibility correction, not an execution enablement.
2. Browser function arguments follow the known problem signature rather than JSON object insertion order. The authenticated DB/browser test exposed JSONB reordering `target` before `values`; a real TypeScript solution then incorrectly returned null. Regression fixtures deliberately reverse object keys.
3. Pair-sum public checks accept alternative valid/reversed indices as the problem promises. Late worker results reject after the controller budget; source, output, case-count, origin and worker-termination limits remain.
4. Coding command receipts immediately advance both workspace and room workflow versions, avoiding stale version submissions after a save/run while polling catches up.
5. Voice pause disables capture tracks and suppresses stale listening acknowledgments/reconnect starts. Resume starts a fresh unfinished utterance. Permission denial, missing device, device-busy and insecure-context errors retain text fallback and provide specific actions.
6. The single Ubuntu CI job now includes Python and SQLite regressions plus the complete authenticated browser journey, which includes both coding languages. Linux execution remains pending publication/access; creation of YAML is not a passing CI result.

## Verification evidence

Provider semantics are tested with deterministic loopback AI/mail/speech stubs; browser SQLite/JavaScript/TypeScript execution, HTTP authentication and PostgreSQL persistence are real. Tests do not use private resumes or production data.

| Command and directory | Result |
| --- | --- |
| Backend: `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd test` | Passed; 81 Node tests, including authentication, provider/protocol, contract, safety and synthetic runner-control regressions. Synthetic control tests do not qualify a sandbox. |
| Frontend: `npm.cmd run build`, `npm.cmd test` | Final build passed; 12 frontend test files / 51 tests passed, including the two new pause/reconnect regressions. Focused voice suite also passed 12 tests. |
| AI service: `.venv/Scripts/python.exe -B -m unittest discover -s tests -v` | 42 passed. SDK/provider responses are stubbed; no live Gemini requests. Existing FastAPI/Starlette httpx deprecation warning remains nonblocking. |
| Backend: `node --test tests/sql-browser.test.cjs tests/code-browser.test.cjs` | Final combined run: 11 passed against actual Chromium workers (6 coding, 5 SQLite). Measured synthetic SQLite timeout was 1502 ms; not a production latency guarantee. |
| Backend: `npm.cmd run test:integration` | Passed all existing guarded DB suites: authentication, recovery, durable lifecycle, preparation, controlled voice, interactive rounds, modes and adaptive intelligence. Validated 419 private-service requests against real Pydantic contracts. Verified migration preservation/schema equivalence. Owned test cluster stopped/removed. |
| Backend: `node tests/run-integration.cjs --web-only` | Passed: 18 tests, no skips, 85 requests checked against Pydantic schemas; full run approximately 249.4 seconds. Includes text, ownership, resume/JD, SQL, coding, controlled voice, system design and immutable reports. Owned test cluster stopped/removed. The earlier focused run found the JSONB argument-order defect, which is now fixed. |
| Linux `.github/workflows/phase3b-integration.yml` | YAML preparation only; no Actions run URL or Linux result. |

Windows restricted-token execution previously prevented `initdb`. Running the identical identity-guarded harness under the normal authorized process context succeeded; no database safety guard, development DB URL or host security setting was changed. This is local Windows evidence, not Linux CI evidence. Every test cluster is created and removed by its owner-marked provisioner.

## Running the application

Prerequisites: Node 24+, the repository's locked Node dependencies, Python 3.13/environment dependencies, PostgreSQL compatible with the existing reviewed migrations, and an explicitly configured application database. Clean checkouts require Prisma Client generation with the existing schema before typecheck/build. No new dependency was added by this increment.

For a reviewed database, the operator must first confirm migration status and apply the repository's additive migrations under the documented backup/rollout procedure. The completion tests only migrated disposable databases; they did not modify an existing application database. Do not reset an existing database to start the MVP.

Configure through your private process environment or existing private environment mechanism:

- Backend `DATABASE_URL`, `AI_SERVICE_URL` (normally `http://127.0.0.1:8000`), exact `APP_ORIGINS` and fixed `PUBLIC_APP_ORIGIN`. For Vite development, use `http://localhost:3000` for both origins; API remains on port 5000. For backend-served frontend, use `http://localhost:5000` consistently.
- FastAPI `GEMINI_API_KEY`: required by the existing configured model adapter. No key or real-provider behavior was verified during this checkpoint.
- Account email gateway: existing `EMAIL_DELIVERY=http`, configured `EMAIL_HTTP_URL`, `EMAIL_HTTP_TOKEN`, `EMAIL_FROM`. Its bounded response must include a valid string `id`. Registration requires real verification delivery to proceed. `MemoryDelivery` is an in-process test mailbox, not a production mail service; tests passing does not establish inbox deliverability. See EMAIL_RECOVERY.
- Voice stays `VOICE_ENABLED=false` unless the operator elects to configure the existing Deepgram account/key and accepts provider usage/privacy terms. `DEEPGRAM_API_KEY` remains backend-only; no new service, provider account or payment was introduced. Production voice requires one backend process and `VOICE_TOPOLOGY=single-process`. No automated test enables a real provider.

Start each existing process from the indicated directory in its own terminal:

| Directory | Command | Responsibility |
| --- | --- | --- |
| `ai-service` | `.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` | Private AI API; on Linux use `.venv/bin/python` |
| `backend` | `npm run dev` | Authenticated API and same-process voice gateway |
| `backend` | `npm run interviews:work` | Durable question/evaluation/progression jobs |
| `backend` | `npm run preparation:work` | Resume/JD extraction/analysis jobs |
| `backend` | `npm run mail:work` | Verification/reset mail delivery |
| `frontend` | `npm run dev` | Browser app at `http://localhost:3000` with existing API/WebSocket proxy |

For a compiled local smoke test, run frontend/backend build commands and `npm start` in backend; it serves `frontend/dist`. Continue running the three workers and private AI process. Production needs supervised processes, TLS/WSS and a reverse proxy tested for cookies/Origin and WebSocket upgrades; this document does not deploy any of them.

## Remaining limits and release gates

Python/Java/C/C++ browser execution and Task 13 server execution remain unavailable. Browser execution has no hard per-worker memory quota, cannot provide trusted grading and is not a hardened sandbox. The lazy TypeScript compiler costs roughly 3.5 MB raw / 993 KB gzip on first use. One coding task per coding round is the existing scoped MVP behavior.

Real Gemini semantic quality, real Deepgram STT/TTS, physical microphone/speaker/device behavior, speech accuracy/acoustic latency, actual email/DNS delivery and Linux CI are external verification gaps. No mocked result is represented as a success in those environments. A running configured provider is required for an unscripted interview; tests do not make the app an offline AI model.

Public release also needs privacy/export/account-erasure and retention handling, HTTPS/WSS deployment, monitoring/backups, manual accessibility/device review and human evaluation calibration. The current voice topology is one API process; uncoordinated multi-instance voice is unsupported. Camera processing and raw recording are future scope, with separate consent and no visual inference contributing to content scores.

**Verdict: READY WITH LIMITATIONS for a configured local MVP.** Phase 3B is functionally complete for the JS/TS browser-preview MVP scope, including authenticated persistence/report assertions. A local MVP claim covers the implemented scope with the provider/configuration prerequisites above; it is not public-production readiness or real-provider qualification.

## Files changed in this completion increment

- `backend/src/exercises/execution.ts`: unavailable-attempt v2 metadata compatibility; qualified execution admission unchanged.
- `backend/tests/sandbox.test.cjs`: regression for v2 metadata, null verdicts and unchanged server-admission rejection.
- `frontend/src/code-execution.ts`: positional argument binding, semantic pair comparison and late-result rejection.
- `backend/tests/code-browser.test.cjs`: persisted/reordered fixture keys and alternate valid pair regression.
- `frontend/src/InteractiveWorkspace.tsx`, `frontend/src/Room.tsx`: receipt-version synchronization; safe syntax preview and clearer submission controls.
- `frontend/src/voice-client.ts`, `frontend/src/voice-client.test.ts`: pause/resume/reconnect microphone fencing and specific device errors, with two new regressions.
- `frontend/src/PracticeSetup.tsx`, `frontend/src/Reports.tsx`, `frontend/src/style.css`: accurate browser/server execution labels and bounded mobile code/output layout.
- `.github/workflows/phase3b-integration.yml`: Python/SQL regressions and all authenticated browser journeys in the existing single CI job.
- `docs/MVP_READINESS.md`, `docs/TESTING.md`, `docs/ROADMAP.md`, `docs/PHASE3B_CI.md`, `docs/CODING_WORKSPACE.md`, `docs/VOICE.md`, `docs/WEB_APP.md`: current verification, launch prerequisites and remaining boundaries.

Final `git diff --check` still reports only preserved pre-existing Prisma schema trailing whitespace at lines 145 and 152; that unrelated schema was not edited. Existing uncommitted work remains preserved. No application schema, migration, provider account, dependency or server-execution enablement was introduced. Test screenshots/build output are generated artifacts, not application-source changes.
