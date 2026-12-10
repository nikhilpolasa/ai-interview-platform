# Dependency-aware delivery roadmap

## Architecture 3.0 gates

| Gate | Qualification boundary |
| --- | --- |
| A — Reliability | One-command disposable development, automatic processing and local managed-provider controls. Production-wide policy, separate deployment supervision and operator authorization/audit remain open. |
| B — Candidate experience | Practice, Mock Interview and Improve, verified with the authenticated Ready and immersive workflow in Chromium. See the current [architecture qualification](ARCHITECTURE_3_QUALIFICATION.md). |
| C — Performance and AI quality | Trace the existing contract path and qualify concurrent local sessions with scripted substitutes. Establish independently reviewed evidence, live-provider latency and production transport capacity before setting an external objective. |
| D — Technical learning loop | Improve existing workspaces and link report evidence to focused practice. Rich editor features, longitudinal skill comparison and separately qualified execution remain future work. |
| E — Release | Confirm production TLS, backups, retention, erasure/export, operator security, provider spend/recovery, accessibility and concurrency limits. Gate E remains open. |

Integrated MVP checkpoint, 14 November 2026 — **READY WITH LIMITATIONS for configured local use**. [MVP_READINESS](MVP_READINESS.md) consolidates functionality, exact changed files, startup prerequisites, tests and release gates. Phase 3B's scoped JS/TS MVP is functionally complete: the unchanged guarded PostgreSQL harness passed all DB suites (419 validated captures), and the full Chromium authenticated journey passed 18 tests with 85 validated captures and owned-cluster cleanup. Corrected v2 UNAVAILABLE metadata without enabling server execution; fixed persisted JSONB argument ordering, semantic pair checks and coding receipt-version synchronization. Existing voice was reused and pause/reconnect capture plus device errors improved; controlled browser speech integration passed. Backend 81 Node and Python 42 tests passed; frontend builds/tests and runtime checks are recorded in TESTING. No dependency/schema/migration/provider account was introduced. Linux CI, actual AI/speech/mail, physical devices, privacy/erasure, TLS, monitoring, human calibration and manual accessibility remain explicit external/production gates. Earlier pending checkpoints below are historical, not current blockers to the verified local JS/TS scope.

Phase 3B Linux CI preparation, 14 November 2026 — **qualification pending**. [PHASE3B_CI](PHASE3B_CI.md) provides one standard Ubuntu Actions job using the existing guarded PostgreSQL provisioner and authenticated browser harness. Added coverage includes real JS/TS browser runs, reload/pause/resume, ownership/category denial, exact artifact/attempt association, immutable report display and advisory-scoring independence. Local safety/contract checks (9) and Chromium runtime checks (5) passed; authenticated DB tests remain blocked locally by Windows restricted-token creation. No remote run can use the uncommitted local tree under the no-publish boundary. The Task 13 version-1 fixture guard also rejects Phase 3B version-2 legacy unavailable attempts (reproduced without execution); it is explicitly unfixed under this task's Task 13 boundary. No Linux result or release-readiness advance is claimed.

Phase 3B coding workspace checkpoint, 14 November 2026 — **partial; not release complete**. [CODING_WORKSPACE](CODING_WORKSPACE.md) adds a professional multi-language source editor/problem presentation, public-case browser execution for JavaScript and TypeScript only, bounded worker timeout/output/cancellation, owner-scoped persisted observations stamped `BROWSER_REPORTED_UNTRUSTED`, and report evidence linked to the submitted artifact revision. Python, Java, C and C++ remain explicitly unavailable. Browser memory has no hard quota, authenticated PostgreSQL persistence/report journey could not be run in this environment, and browser observations cannot support trusted grading. No Prisma migration, provider call, Task 13 change, deployment or commit. Verified so far: frontend build, 49 frontend tests, backend typecheck, relevant contract tests, and five Chromium runtime tests. Disposable database provisioning failed closed at Windows `initdb` restricted-token creation; no development DB was used. Next: establish a supported disposable Postgres execution environment, run the authenticated persistence/report journey, perform accessibility/browser compatibility review, and decide whether best-effort browser code execution is acceptable or should remain disabled until a separate isolated runner is verified.

Phase 3A, 7 November 2026 â€” implemented and verified: [SQL_WORKSPACE](SQL_WORKSPACE.md) adds optional SQLite WASM practice in an opaque-origin browser worker for SQL Only / SQL-containing Custom. It includes versioned public tasks, query/save/reset/submit, bounded execution, row comparison, owner-scoped revisions/attempts and immutable browser-reported evidence. Existing SQL discussion stays the default. No SQL reaches PostgreSQL for execution, no schema migration, no Task 13 change and no paid provider call. Backend, frontend and Python checks passed; 123 disposable-PostgreSQL scenarios, 17 browser tests and 5 genuine Chromium/WASM execution tests passed. Exact commands, an observed 1502.5 ms timeout and remaining gates are recorded in [TESTING](TESTING.md). Human-reviewed semantic quality, other browser engines and production deployment hardening remain open.

Phase 2A, 7 November 2026: [ADAPTIVE_INTELLIGENCE](ADAPTIVE_INTELLIGENCE.md) implements opt-in adaptive-text-v2 on the durable engine: advisory evidence interpretations, bounded targeted probes/difficulty/topic rotation, Practice REVIEW/hints/explicit retries with saved attempts, and Full Mock feedback withholding. No migrations, live provider calls or Task 13 changes. Verified: backend typecheck/build, 80 Node tests, 42 Python tests, frontend build/46 tests, full disposable-database regression (113 child scenarios / 121 records; 418 captured requests validated), and 15 Chromium journeys / 16 records / 77 validated captures. Both final harnesses stopped/removed their owned clusters. TESTING records the initial browser assertion race and corrected passing rerun. Next: independent human adjudication and, only if separately approved, a small provider comparison of adaptive question/feedback quality. Calibration, privacy/erasure, TLS, monitoring, accessibility and sandbox release gates remain open.

Phase 1 readiness checkpoint, 7 November 2026: [PHASE1_QUALITY_REVIEW](PHASE1_QUALITY_REVIEW.md) records completed automated review and three reproduced/corrected defects (null topic expansion, JD starvation and known false SQL execution claims). Verified: builds/typecheck, 75 Node / 39 Python / 43 frontend tests, 101 database child scenarios / 341 validated captures, and 13 Chromium journeys / 71 validated captures, with disposable-cluster cleanup. Added all-mode resume/probe negatives, optional personalization, score/duration checks and preservation of existing preparation sources across the unchanged migration. The versioned seed set is 22 author-engineering-checked cases across 11 scenarios, **zero independent human approvals**; it is offline and not injected into runtime. The optional Gemini diagnostic defaults to no-call dry run; its bounded three-call pipeline is mock-tested but no real-provider run occurred. Next: two independent case/output reviews, explicit single-case provider opt-in if approved, then adjudication and readiness decision. Semantic/provider quality, production gates and Task 13 execution remain unapproved; automated passes do not close them.

Phase 1 quality review, 7 November 2026: [PHASE1_QUALITY_REVIEW](PHASE1_QUALITY_REVIEW.md) supplies a six-mode human matrix, 22 versioned synthetic strong/partial seed references, a default-dry-run/explicit-opt-in Gemini diagnostic and non-destructive rollout review. Three reproduced defects corrected: explicit null topics broadening scope, long resume claims starving JD context, and known false SQL execution assertions. Verified: 75 Node tests, 39 Python tests, 43 frontend tests, builds and 101 database child scenarios / 341 captured contracts. All-mode pause/resume, adversarial probe recovery, optional personalization, score integrity and migration-source preservation now have targeted coverage; browser final results are in TESTING. **Human reviews: 0; semantic/provider readiness remains pending**, not approved by synthetic tests. Seeds remain offline references pending independent review. Next: two independent seed/output reviews and an explicitly authorized single-case provider diagnostic, then adjudicate disagreements before runtime seed promotion. Task 13 remains blocked/unchanged; no SQL or candidate code execution was enabled.

Phase 1 configurable modes, 6 November 2026: **implemented and automatically verified**. [INTERVIEW_MODES](INTERVIEW_MODES.md) records the source audit and incremental policy/UI/API implementation. Six modes, source-optional idempotent creation, explicit categories/topics/difficulty, existing duration budgets, text/optional voice and SQL-specific evidence evaluation extend the existing engine. The current catalog limits coding/design to one distinct primary per selected round, with bounded probes; mixed sessions allocate extra primaries to conversational categories. New source-optional constraint migration preserves old migrations and data. Verified: 71 Node, 35 Python, 43 frontend tests, 99 database child scenarios and 13 browser journeys, with builds and captured Pydantic contracts passing; details and earlier failures are in TESTING. Migration was applied only in disposable databases. Provider semantic quality and production gates remain open. Recommended next: human/provider review of category/topic relevance and SQL prompts/rubrics, then richer versioned problem/topic coverage. Task 13 remains blocked and unchanged; no execution-enabled milestone is complete.

Baseline design: 27 October 2026, with verified TASK 002-006 progress below. [PRODUCT_SPEC](PRODUCT_SPEC.md) owns requirements; [target architecture](architecture/TARGET_ARCHITECTURE.md) owns contracts/invariants; [AS_IS](architecture/AS_IS.md) is the original audit and links later implementation evidence. Each milestone is a reviewable vertical slice with explicit exit evidence. Existing local code must be retained and incrementally hardened.

## Dependency graph and priorities

TASK 13 current gate (6 November 2026): **BLOCKED, not ready for integration.** Previous-boot kernel soft lockups/RCU stalls are observed; a fresh idle 50 ms sleep took 2268.734 ms (60 samples totaled 7310.453 ms). Stop candidate qualification until VM scheduling is repaired. Current exact-worker/policy reconciliation confirms none remain; prior exit-124 inspection did not establish cleanup. New timing/transport/recovery regressions do not close runtime isolation acceptance. Images retained and application execution UNAVAILABLE. [Qualification](SANDBOX_QUALIFICATION.md) records current evidence, superseding earlier access/cleanup checkpoints below. Next: infrastructure scheduling remediation, focused timeout verification, full adversarial matrix, then durable integration.

TASK 13 follow-up (3 November 2026): corrected the staged bind-source permissions (0700 prevented control UID 65532 from finding the existing qualifier), introduced a shared launch/readability gate and retained built images/config. A genuine valid VM report records five JavaScript passes on Node 24.22.2, followed by a failed wall-timeout probe with cleanup confirmed; Python was not reached. Evidence is preserved in `backend/tests/security/qualification-task13-mount-fixed-20261103.json`. **M5 remains blocked.** Focused timeout diagnostics/regressions must identify and fix the attach/stop/shutdown root cause before another full qualification run. JSON validity, successful cleanup and prior smoke tests are not successful timeout enforcement or production approval.

Timeout follow-up: input fencing now precedes cancellation, and cleanup preserves failure diagnostics. A 46.2-second result exceeded the wall-time limit. Owned-container reconciliation established eventual absence. The focused lifecycle probe must pass before the full matrix or application integration.

Latest measured outcome remains RELEASE-BLOCKING: start ACK 609 ms, watchdog callback 149219 ms, subsequent stop deadline and unverified cleanup (154262 ms overall). This identifies a controller/VM timer-enforcement failure before kill, without establishing its lower-level cause. Final sources are synchronized and 61 Node tests pass, but the measured VM failure is not resolved. Reconcile the new failed run's owned containers, establish stable VM/control-plane scheduling and repeat only the focused timing probe before considering the full matrix. The earlier clean diagnostic does not cover this later run. Do not weaken budgets or relabel TIME_LIMIT/cleanup as a security pass.

TASK 13 continuation (3 November 2026): the operator-only supervisor adds effective-policy verification, pinned runtime images, bounded cancellation, and owned-container reconciliation. [Sandbox qualification](SANDBOX_QUALIFICATION.md) records the partial evidence. **M5 execution remains blocked.**

Next: finish/review manual VM probes, synchronize reviewed current source after the staged invocation, verify remaining CPU/tmpfs/syscall/host-egress and real crash/cleanup controls, then build durable execution admission/results and real-runner browser journeys. Keep execution unavailable until mandatory controls pass. Existing human calibration, image provenance/security, voice, privacy, TLS/operations and accessibility gates remain open.

TASK 12 (2 November 2026): [SANDBOX](SANDBOX.md) implements safe prerequisites only: separate-host gVisor development policy/preflight, strict digest/version configuration, pure versioned suite preparation/semantic comparison, artifact-integrity checks and fingerprinted UNAVAILABLE receipts. Docker/Podman/nerdctl/runsc are absent; WSL reports not installed. No system runtime was installed or host virtualization changed. M5 secure execution remains **BLOCKED**. No worker, runtime image/harness, actual execution verdict, resource measurement, execution cancellation/crash recovery or successful-execution browser flow is claimed. All delivered review/design/browser contracts are preserved.

Verified TASK 12: 41 Node tests, 31 Python tests, 37 frontend tests, backend typecheck/build and frontend build, all 87 database child scenarios (93 records), all 12 Chromium journeys (13 records), and both dependency audits with zero advisories. Database/browser clusters were provisioned, identity checked and removed. New actual-HTTP tests cover duplicated concurrent unavailable runs, one event per receipt, suite/artifact identity, null metrics and rejection of client-supplied verdicts. Policy tests use synthetic daemon metadata; they do not close runtime security gates. See TESTING for commands and initial restricted-token/audit failures.

Recommended Task 13: authorize/provision the separate Linux qualification host, implement audited digest-pinned runtime images and supervisor, execute the SANDBOX adversarial matrix, then integrate durable execution admission/results/cancellation and browser journeys against real sandbox verdicts. Acceptance requires both languages, real resource/escape/cleanup evidence, hidden-output protection, concurrency and process-crash recovery, immutable result provenance and human-reviewed artifact evaluation. Retain UNAVAILABLE until all required controls are evidenced. Existing privacy, live-voice, TLS/monitoring/restore and manual accessibility gates remain mandatory.

TASK 11 (2 November 2026): [INTERACTIVE_ROUNDS](INTERACTIVE_ROUNDS.md) progresses M5's review/editor and M6's diagram/discussion slices. Delivered: versioned public problems, private suite separation, code/language drafts and immutable revisions, role/difficulty-aware design prompts, live editable canvas with keyboard alternatives, mixed durable/adaptive rounds and artifact-linked reports. Native controls/SVG require no added dependencies; existing event/command/job infrastructure requires no migration. **M5 secure execution is BLOCKED and is not marked complete**: neither Docker nor Podman was available for isolation qualification; Run Code remains UNAVAILABLE with null verdict/output/metrics. No unsafe local fallback or mock test pass was substituted.

Recommended Task 12: provision a separate reviewed execution environment and verify networking/filesystem/UID/cgroup/PID/CPU/memory/wall/output limits, image/toolchain versions, bounded concurrency, cancellation/restart and cleanup with adversarial tests. Only then integrate durable execution jobs and public/hidden verdicts; retain UNAVAILABLE until evidence passes. Also human-review the new artifact rubric and semantic feedback. Keep live voice/acoustic qualification, privacy/account-erasure/export/retention, TLS/monitoring/restore, manual accessibility and delivery-aware timing open. Existing camera/coding/system-design scope is preserved; this review-only coding slice does not complete executable coding requirements.

TASK 10 (2 November 2026): [Prisma 7.10.1 security remediation](PRISMA_UPGRADE.md) passed a fresh isolated install/generation and disposable migration/workflow rehearsal before working installation. Full and production backend audits and frontend audit now report zero. Driver/config/entrypoint changes retain CommonJS APIs and existing data; a newly enforced no-diff check aligned pre-existing preparation schema annotations to their actual migrations without altering a database. Windows generation completed without a reproduced DLL lock or process killing. [Live qualification](VOICE_QUALIFICATION.md) has an explicit executable browser driver and safe check, but live provider, physical microphone and acoustic/cost evidence remain pending. Dependency gate is resolved; production release remains blocked by the independently listed evidence gates.

Recommended Task 11: execute the authorized physical-provider/device/acoustic qualification and close privacy/account-erasure/export/retention, TLS/WSS/remote-DB pooling, monitoring/restore and manual accessibility gates; commission independent human interview/evaluation review. Record actual p50/p95/p99, speech error, audible-stop and billed usage under declared conditions. Resolve delivery-aware timing before strict timed voice interviews; retain one media/API process until shared coordination is justified/tested. Do not begin unrelated features or deploy based on synthetic evidence. Legacy-generator migration is a nonblocking maintenance follow-up.

TASK 9 (2 November 2026): [dependency remediation](DEPENDENCY_SECURITY.md) removed six reported nodes including the critical proxy finding; three high Prisma-chain nodes remain explicitly release-blocking, including in the production audit. [Voice hardening/qualification](VOICE_QUALIFICATION.md) adds bounded pending work, cancellation/final-write fencing, attempted-stream budgets, malformed/empty/excessive provider guards, single-process startup assertion, draft redaction, stage instrumentation and a manual evidence collector. Regression and simulated browser evidence are in TESTING; physical microphone, real-provider quality/cost/latency and independent human calibration remain **pending**, not completed milestones.

Recommended Task 10: resolve the remaining Prisma advisory through a separately rehearsed supported upgrade/backport, including generated-client, schema, migration-preservation and runtime compatibility checks on disposable data. Then execute the documented authorized physical-device/provider qualification and close privacy/account-erasure/retention/export, TLS/WSS/proxy/mail, monitoring/restore, delivery-aware timing and manual accessibility gates with evidence. Do not deploy, add unsupported media replicas or treat synthetic benchmark agreement as human calibration. All original camera/coding/system-design/product obligations below remain in scope.

TASK 8 (1 November 2026): implemented the [streaming voice gateway and browser controls](VOICE.md) on the durable interview engine. Same-origin WebSockets, server-side STT/TTS, microphone consent, partial/final separation, reviewed or automatic idempotent answer submission, playback epochs/barge-in, reconnect and text fallback are covered by deterministic tests. No schema migration; raw recording/camera remain unimplemented. This progresses M4's implementation slice, **not** its real-device/provider/privacy/performance exit gate. No provider credential was available; neither physical microphone nor real speech-provider operation is verified. The existing server response timer includes voice playout and needs delivery-aware timing before strict timed voice assessments. Multi-instance media requires shared leases/admission; current gateway is single-process.

Recommended Task 9: voice qualification and production security/privacy hardening. Acceptance: resolve audited dependency advisories (currently nine, including one critical); verify real dedicated provider credentials, scope, region, retention and cost; measure microphone/STT/TTS/barge-in/reconnect on declared devices/networks with p50/p95/p99 and transcription error; test delivery-aware timing; add shared media leases if scaling; verify TLS/proxy/cookies, privacy/export/deletion, monitoring/budget alerts and manual accessibility. Independently human-review the TASK 7 calibration set and provider semantics; record disagreements against predeclared gates. No deterministic fixture result completes these release gates. Camera, code execution, system design and all original future milestone scope below remain required.

TASK 7 (1 November 2026): professional text dialogue, bounded attributed memory, explicit intents, shared clarification/rephrase budget, round-specific versioned anchors, uncertainty and compatible evidence reports are implemented. [INTERVIEW_INTELLIGENCE](INTERVIEW_INTELLIGENCE.md) owns contracts and benchmark/review procedures. M2 policy and M3 quality tooling have progressed; human calibration and production readiness remain incomplete. The 120-case scripted benchmark verifies guards; human-reviewed cases remain zero. All original milestone scope below remains required.

Recommended Task 8: release-readiness and independently reviewed evaluation pilot. Dependencies: TASK 7 benchmark and authenticated workflows. Acceptance: two independent authorized reviews per case, third-person adjudication of disagreements, approved minimized offline provider captures, per-round/dimension disagreement and output-specific grounding metrics against predeclared thresholds; privacy/retention/deletion/export review; controlled TLS/proxy/cookie/mail verification; redacted queue/latency/cost alerts and recovery drills; manual keyboard/screen-reader review. Record evidence and owners for remaining gates before production or live media rollout. Fixture agreement cannot complete this milestone.

```mermaid
flowchart TD
  M0[M0 Baseline and invariant harness] --> M1[M1 Secure text interview]
  M1 --> M2[M2 Durable adaptive conversation]
  M2 --> M3[M3 Full preparation, formats and reports]
  M3 --> M4[M4 Duplex voice and speech metrics]
  M3 --> M5[M5 Secure coding interviews]
  M3 --> M6[M6 System-design workspace]
  M4 --> M7[M7 Optional camera metrics]
  M5 --> M8[M8 Complete mixed simulation and longitudinal plans]
  M6 --> M8
  M7 --> M8
  M8 --> M9[M9 Production release gate]
```

M0–M2 are P0: stop exposure/data loss and establish a complete safe text loop. M3 is P1: make personalization, formats and reports defensible. M4–M8 are P1 required product completion, sequenced by dependencies; teams may later work on independent branches without changing shared state contracts. M9 is the production gate. Security, accessibility, privacy, tests and operations begin in M0/M1 and deepen throughout; they are not deferred to M9. No dates or staffing are assumed.

## M0 — Reproducible baseline and invariants

Verified TASK 002 progress (27 October 2026): [test commands, safety design and results](TESTING.md) are available. Existing TypeScript typecheck/build and five adaptive tests pass; database-free Node checks pass (5), Python discovery passes (12 total), and a provisioned PostgreSQL 16 cluster successfully applies both existing migrations. The integration command passes 17 workflow scenarios (18 Node tests including the parent) and validates 72 captured requests plus shared responses against current Pydantic contracts. Controlled start/prepare/first-question/answer races, stale-result writes, scoring bounds, relational associations and cursor rollback are covered. Three reproduced race defects were narrowly fixed. The temporary clusters were stopped/removed; no development database or real provider was used.

M0 remains partial: legacy-data audit fixtures/backfill rehearsal, exhaustive runtime schema parity, CI wiring, provider compatibility smoke evidence and durable job/idempotency behavior are not complete. This TASK 002 checkpoint is historical; TASK 003 authenticated/owner-access progress is recorded under M1 below. No production concurrency guarantee is claimed.

Depends on: none. Initial harness is verified as described above. Remaining M0 tasks are legacy-data audit fixtures/backfill rehearsal, runtime-contract hardening and CI wiring; TASK 003 has since completed the authentication/owner-access portion of M1; remaining account and deployment gates still apply before public exposure.

Scope: inventory existing local endpoints and migration history; retain the five adaptive tests; add runtime contract fixtures, bootstrap/config separation for testability, lifecycle invariants and data audit queries. Plan additive migration/backfill against synthetic legacy data. Record provider/model/SDK compatibility through a separately authorized opt-in smoke test, never as an ordinary unit test. Define prompt/rubric/contract versions and failure taxonomy.

Acceptance and verification:

- Existing TypeScript no-emit check and five adaptive tests remain green. New tests exercise duplicate preparation, duplicate first generation, answer overwrite prevention, out-of-order decisions and malformed/mismatched score payloads; failing current risks are explicitly captured without declaring them fixed.
- Disposable PostgreSQL can apply both existing migrations on an empty database; legacy fixture audit flags null/duplicate sequences, inconsistent state and cross-session parent links. No developer database is migrated.
- Tests use no real credentials/provider network; fixtures contain no personal data. CI-safe commands and expected outcomes are documented. Dependency/runtime versions and migration-client mismatch risks are recorded.
- Exit evidence: test logs, fixture inventory and reviewed migration/contract plan. Implementation work must be separately authorized after this documentation task.

## M1 — Secure account-to-first-answer text slice

Verified TASK 003 progress (27 October 2026): local registration/login/logout/me, native scrypt hashes, eight-hour hashed opaque sessions, expiry/revocation, session rotation, Origin/CORS/CSRF controls, bounded auth rate limits and owner-scoped database predicates are implemented. All six existing interview operations require real authenticated cookies/CSRF in tests; cross-user and in-flight concurrent attempts are rejected. The additive credential/session migration preserves synthetic case-colliding legacy users and interview/question/answer/evaluation snapshots. Typecheck/build pass, Node checks pass (8), integration passes 26 scenarios (27 including parent), 82 captured AI requests pass Pydantic validation, and Python passes 12 tests. See [authentication design](AUTHENTICATION.md) and [test guide](TESTING.md).

Verified TASK 004 progress: new registrations require email verification; expiry/resend and single-use hash-only password reset are implemented, with fixed-origin explicit-confirmation pages and a PostgreSQL mail worker. Reset revokes all account sessions and fences stale login/mail work. Public recovery requests have uniform processing acknowledgments; gateway failure is recorded without claiming delivery. Restricted legacy intake records a manual-review request and cannot change credentials. The additive migration preserves legacy users and existing credentialed accounts/sessions without silently locking them out. Typecheck/build, 10 Node tests, 26 workflow scenarios, 14 recovery scenarios, 82 Pydantic request checks and 12 Python tests pass. See [email/recovery design and limitations](EMAIL_RECOVERY.md).

TASK 006 delivers the authenticated accessible text UI and browser journeys described under M2 and in [WEB_APP](WEB_APP.md). M1 remains partial: account deletion/export, manual legacy identity approval/provisioning, cleanup/monitoring and production delivery/DNS remain open. Per-process limits and local browser tests do not establish distributed abuse defense or production TLS behavior. No development migration, real Gemini call or deployment was performed.

Depends on: M0. Covers ACCT, initial INPUT/SETUP/TEXT/EVAL/PRIV/OPS.

Scope: local credential identity (optional managed identity later), owner context, safe sessions/recovery/logout; authenticated profile; paste resume text and role; minimal accessible setup/interview UI; persist plan, first question and accepted answer/evaluation through existing useful services. Introduce version/idempotency receipts and durable answer acceptance; protect legacy routes with the same ownership logic. Exact-origin/CSRF controls, quotas, body bounds, secret-safe diagnostics, initial consent/policy and account deletion/export foundation ship here. Do not expose unauthenticated legacy behavior.

Acceptance and verification:

- A new verified user can sign in, prepare, answer one question, refresh and see committed answer/evaluation; another user cannot read or mutate any resource by ID, including legacy endpoints and operation URLs.
- Session expiry/revocation, CSRF, malicious origin, guessed IDs and client userId substitution tests pass. Sign-out invalidates server session. No credentials/content in captured logs.
- Concurrent identical answer commands return the same durable operation, different payload under same key conflicts, and stale versions return 412. Provider timeout leaves visible pending/retryable state with preserved answer.
- Keyboard and screen-reader users can complete the slice; mic/camera are unnecessary. Account export/deletion request is traceable and removes live artifacts in test fixtures.
- Exit evidence: browser journey, owner-access matrix, contract tests and concurrency tests using disposable DB/fake provider; no external deployment until critical auth findings are resolved.

## M2 — Durable complete adaptive text conversation

Verified continuation / TASK 005 backend progress: opt-in owner-scoped command receipts, optimistic versions, durable events, leased PREPARE/GENERATE/EVALUATE/ADVANCE jobs, immutable accepted answers, evaluated follow-up/clarification chains, section progression, pause/resume/skip, server response budgets, finish/cancel and deterministic partial/completion summaries are implemented. Legacy sessions remain intact and cannot mix synchronous writes with managed commands. The additive fifth migration preserves existing snapshots; 11 new orchestration scenarios pass alongside the previous 26 workflow and 14 recovery scenarios. Node checks pass (13), Python checks pass (13), and 150 AI requests across six endpoints pass actual Pydantic validation. A non-UTC lease/timer bug was reproduced and fixed in interview comparisons and the existing mail lease predicate. See [workflow API/state/recovery design](INTERVIEW_WORKFLOW.md) and [verification details](TESTING.md).

TASK 006 adds [the authenticated web app](WEB_APP.md): real account/session/verification flows, owner-only history and setup, durable conversational room, persisted adaptive follow-ups/clarifications, repeat/rephrase requests, section transitions, pause/resume/skip/finish/cancel and saved feedback. The typed cookie/CSRF client reconciles ordered events and ambiguous submissions with stable command envelopes. A sixth constraint-only migration permits REPHRASE jobs without replacing Prisma model types or rewriting data. Browser, contract and regression evidence is recorded in [TESTING](TESTING.md).

M2 remains partial: full candidate-introduction dialogue, conversational clarification intent beyond rewording/adaptive clarification questions, hints, factual memory summaries, transcript/evaluation revisions, calibrated rich reports and real-time transport remain open. Creation and unmanaged compatibility mutations remain non-idempotent. Production worker deployment, hard process/network chaos, load/billing guarantees, manual assistive-technology review and production operation remain unverified. No production milestone is declared complete. The following grounded-preparation task delivers the next feature slice under M3; the current Task 7 recommendation is rubric/grounding calibration and privacy/operational hardening.

Depends on: M1. Covers CONV, ADAPT, TEXT, EVAL, initial REPORT and OPS.

Scope: implement state machine, transactional jobs/leases/events, introduction/readiness, primary and follow-up persistence/evaluation, candidate clarification/repeat/rephrase/hint/skip, bounded memory, section transitions, timing, pause/resume/finish and closing. Preserve deterministic Python adaptive logic while enriching policy with coverage/time. Add full-session detail/history and basic immutable report. Replace read-only decision endpoint behavior with domain orchestration; retain compatibility adapters where useful.

Acceptance and verification:

- Candidate completes a multi-section session from introduction to report; strong answers advance, partial answers probe, weak answers clarify, exhausted budgets transition. Follow-ups have valid same-session lineage and cannot exceed root cap. Clarification messages are not scored answers.
- Two prepare requests cannot overwrite installed context; late AI results after pause/finish/revision cannot alter current turn. Concurrent answer/finish/advance gives one consistent outcome. Expired leases recover without duplicate committed questions/evaluations.
- Restart API/worker during every job phase and replay lost/duplicated events: accepted answers survive, one active question remains and UI restores pending state. Provider repair/retry is bounded; failed evaluation never receives a fabricated score.
- Server timer excludes preparation/provider waits, survives refresh and honors pause/accommodations. Completion and partial-session reports show actual coverage and assistance.
- Exit evidence: transition/property tests, DB concurrency/fault-injection suite and text browser journey using deterministic adapters.

## M3 — Reviewed personalization, type-specific assessment and useful reports

Depends on: M2. Covers full INPUT/JD/SETUP, technical/behavioral/project TYPES, EVAL, REPORT, ACCT/history and PRIV.

Scope: secure PDF upload/parser jobs, source-linked extraction review and corrections, multiple resume/JD versions, role/skills/gap mapping and editable section/time plans. Preserve all existing resume fields and avoid regex link replacement data loss. Detect scanned PDFs and offer paste-text fallback; add optional isolated OCR only after quality/resource review. Add type-specific rubrics, assistance-aware scores, evidence-linked reports, prioritized exercises, improvement plans, history/filter/export/deletion and compatible-version comparisons.

Grounded-preparation TASK 6 progress (1 November 2026): [implemented contracts and decisions](GROUNDED_PREPARATION.md) cover owner-scoped bounded PDF/text/JD ingestion, resource-limited native extraction, durable analysis, immutable reviewed versions, explicit inference attestation, literal source comparison, selected input snapshots, deterministic role/JD/project/behavioral coverage and persisted evidence-linked reports. Earlier reviewed versions remain selectable when a new draft is pending. Raw PDF expiry and library deletion retain existing interview/report integrity. Existing text-only creation and synchronous compatibility boundaries remain intact; no media work was added. Exact executed results are recorded in [TESTING](TESTING.md).

This task delivers the requested controlled upload-to-report feature slice; it does not complete all M3 production quality gates. Open M3 work includes human-reviewed extraction/relationship and rubric calibration, comprehensive format/seniority benchmark, assisted-answer/versioned reevaluation policy, richer longitudinal plans, export/account/history deletion and production retention/backup assurance. Optional OCR remains conditional future scope; unavailable scanned extraction has a tested paste-text fallback. Recommended Task 7: calibrate type-specific rubrics and grounded question/report quality against the >=100-case reviewed benchmark, exercise semantic injection/association errors, and close privacy/worker-supervision/CI release gates before voice integration.

Acceptance and verification:

- PDF, pasted resume, JD-only and resume-only journeys succeed with explicit personalization limits; profile edits create versions, and active sessions keep original snapshots. Spoofed/oversized/malformed/encrypted PDFs are rejected safely; scanned files get a useful fallback, never invented extraction.
- Fixtures cover education/grades, professional/volunteer separation, projects/concepts, certifications, achievements/participation and non-GitHub links. Users can correct every extracted fact used for personalization.
- Technical, behavioral and project sessions select appropriate rubric anchors; scores cite actual answer evidence, and totals/weights/uncertainty are deterministic. Prompt-injection and hallucinated-experience fixtures cannot alter policy or create unsupported resume facts.
- Initial quality gate: >=100 synthetic/consented answer cases across three formats and seniorities; two human reviewers adjudicate anchors, >=80% criterion ratings within one rubric point, and zero critical invented personal claims in release set. Record disagreement, dataset limits and model versions; revise targets openly if evidence requires.
- Reports include actionable skill exercises and traceable resources; correction/reevaluation creates new versions and labels stale reports. Live deletion tests cover resumes, jobs, transcripts and blobs; access/export scope tests pass.
- Exit evidence: dataset/results, adversarial tests, parser limits tests and accessible browser journeys. No blanket accuracy claim from this small benchmark.

## M4 — Real-time duplex voice and speech delivery feedback

Depends on: M3. Covers VOICE, AUDIO, CONV/PRIV media handling and reconnect OPS.

Scope: benchmark streaming STT/TTS providers for supported languages/privacy/cost; implement WebRTC signaling/TURN, captions, VAD/manual turn completion, mute/device controls, barge-in cancellation, transcript revision, reconnect replay and text fallback. Separate processing and recording consent; no raw retention by default. Add well-defined speech metrics with quality context and timestamps.

Acceptance and verification:

- A voice session completes using the same state engine as text. Candidate interrupts interviewer speech; playback stops and old-epoch audio/results cannot return. System records heard-through boundary and never evaluates duplicate final transcripts.
- Test thought pauses, background noise, silence, denied permissions, device switching, echo, accents, stutter and manual submit. Transcript correction preserves lineage and triggers appropriate reevaluation; failures do not lower knowledge scores.
- Inject packet loss, TURN-only path, expired grants, socket loss and provider outage. Reconnect restores committed turn/pending work without replaying old input; clear text fallback and pause behavior work.
- Staging gate: under declared supported networks/devices, voice p95 first audio <2.5 s, interruption stop <250 ms; report STT error and cost by language/condition. Filler/rate/pause/latency fixtures validate formulas and exclude network silence.
- Revocation stops capture/processing; recording requires independent grant and expires by policy. Captions, keyboard controls and screen-reader status pass manual checks.
- Exit evidence: deterministic media fault suite, measured real-device/provider benchmark and consent/retention tests.

## M5 — Secure coding interview slice

Depends on: M3; independent of M4/M6 after shared contracts stabilize. Covers coding TYPES, CODE, EVAL/REPORT.

Scope: accessible editor with plain-text alternative, curated versioned problems, language selection, visible/hidden tests, run/submit, autosave and explanation dialogue. Isolated runner adapter, queued/cancelable submissions, deterministic verdicts, complexity assessment and report evidence. Start with one validated language; add others through identical gates.

Acceptance and verification:

- Candidate completes coding question, runs visible tests, submits hidden evaluation, discusses approach and sees deterministic results plus separate rubric feedback. Refresh restores promised draft; concurrent stale edits/submissions surface conflicts.
- Runner has no app/provider credentials, network access or shared writable storage. Fork bombs, infinite loops, memory/disk/output exhaustion, process escapes and cross-run file reads fail within configured limits; full process tree terminated on cancel.
- Hidden tests and expected outputs never appear in browser/model/logs. Submission/test/image hashes bind results; duplicate retries create one committed verdict. Worker crash yields retriable infrastructure failure rather than wrong answer.
- Accessibility checks cover editor alternative and error/test results. Security review approves isolation boundary before any external untrusted code use.
- Exit evidence: escape/resource/cancellation suite, deterministic language fixtures, browser journey and signed security review.

## M6 — System-design interview workspace

Depends on: M3. Covers system-design TYPES, CONV and EVAL/REPORT artifacts.

Scope: requirements/constraints dialogue, estimates, API/data/architecture discussion, text and diagram workspace, versioned autosave and evidence-linked design rubric. Reuse project/technical context with explicitly hypothetical framing.

Acceptance and verification:

- Candidate clarifies requirements, records assumptions, draws or describes architecture, discusses scaling/failure/trade-offs and receives criterion evidence linked to artifact versions and turns. Alternate valid designs accepted; no single reference architecture treated as mandatory.
- Keyboard-only/text-only journey is equivalent in assessment. Refresh and concurrent save tests preserve revisions and show conflicts. Diagram payloads cannot run scripts or fetch arbitrary remote resources.
- Human-reviewed design fixture set validates requirements, estimates, trade-offs and reliability anchors; model version changes run regression set and report disagreement.
- Exit evidence: artifact contract/security tests, accessible browser journey and reviewer calibration results.

## M7 — Optional defensible camera metrics

Depends on: M4 plus privacy foundations. Covers CAMERA, related AUDIO/REPORT timelines and PRIV.

Scope: separately consented camera preflight, browser MediaPipe calibration/quality filtering, documented observables, optional OpenCV batch validation path, aggregate timelines and independent recording policy. No identity/emotion/confidence/honesty/competence inference or score contribution.

Acceptance and verification:

- Validate face presence, head orientation, calibrated gaze regions, blink frequency/duration and upper-body movement/posture changes on annotated samples. Publish per-metric error, coverage, device/lighting and demographic/accessibility limitations; metrics failing predeclared usefulness criteria remain unavailable, not silently removed from scope.
- Before evaluation, define tolerances per metric: presence agreement, pose/gaze error, blink event precision/recall and movement annotation agreement. At least two reviewers approve protocol; no universal accuracy claim based on one camera or population.
- Poor lighting, occlusion, glasses, multiple faces and failed calibration produce unavailable/low-quality windows. All charts show valid denominators and method version. Automated regression proves camera settings/metrics cannot change content scores.
- No raw frame uploads/storage under processing-only consent. Revocation stops browser tracks/workers and server ingestion; permission denial leaves full interview usable. Independent recording opt-in/expiry/deletion verified end to end.
- Exit evidence: consent tests, annotated benchmark/results, browser resource measurements and reviewed report language. A failed metric gate blocks that metric's release while its roadmap obligation remains open.

## M8 — Full mixed simulation and longitudinal improvement

Depends on: M4–M7 and M3. Covers complete TYPES/CONV/ADAPT/REPORT and cross-modal UX.

Scope: combined technical/behavioral/project/coding/system-design sessions with shared budgets, natural transitions, persistent context and closing; synchronized transcripts/artifacts/optional metrics; personalized practice queues, history comparisons and improvement-plan progress.

Acceptance and verification:

- Complete one mixed session spanning all five formats using text or voice, optional camera and accommodations. No module resets memory, creates duplicate active turns or loses committed work during modality switches/reconnect.
- Coverage/time budget exhaustion yields coherent closing and partial/missing-evidence labels. Hints, skips, failures, transcript corrections and design/code artifacts are represented accurately in the final report.
- Plan prioritizes evidenced gaps with measurable exercises and follow-up practice; history compares only compatible versions and discloses changes. No improvement claim derives from camera metrics or incompatible scoring versions.
- Export reconstructs evidence/version lineage; deletion covers every artifact/media/job/provider reference. Accessibility review spans whole mixed journey.
- Exit evidence: cross-format browser/fault suite, content review and complete requirement traceability review.

## M9 — Production deployment, scale and operational readiness

Depends on: M8; rehearsals begin earlier. Covers all nonfunctional requirements and OPS/PRIV.

Scope: container/CI/CD hardening, private networking, managed data/storage, quotas, dashboards, alerts, incident/restore/deletion runbooks and canary rollback. Confirm regional/provider retention terms, supported devices/languages and final retention policy. Resolve remaining audit risks or explicitly block release.

Acceptance and verification:

- CI enforces unit/contracts/integration/migration/browser suites and dependency/secret/image scans; no unresolved critical security findings. Reviewed least-privilege and sandbox threat model; session/owner/media/upload attack tests pass.
- Load test 100 active mixed sessions including representative voice concurrency; meet PRODUCT_SPEC latency targets, report hardware/provider/region, queue age and cost. Overload produces bounded admission/backpressure rather than memory collapse; enforce daily quotas and budget alarms.
- Kill workers, interrupt provider/network and simulate DB failover; durable answers and exactly-one committed state transition invariants hold. Notifications recover through replay and stuck jobs are observable.
- Restore drill demonstrates RPO <=15 min/RTO <=4 h; replay deletion tombstones and verify private media expiry. Production migration rehearsal audits legacy data and rollback-compatible application rollout without resets.
- Automated accessibility checks plus manual keyboard/screen-reader review meet WCAG target for core tasks. Privacy/retention/subprocessor review and operational on-call ownership recorded; SLO/error-budget and incident alerts demonstrated.
- Exit evidence: release dossier with test logs, benchmark, security/privacy/accessibility approvals, restore report, runbooks and remaining noncritical limitations. Production publish/deploy requires separate authorization.

## Coverage ledger

| Product requirement | Primary milestones |
| --- | --- |
| ACCT | M1 identity/privacy; M3 history/export; M9 operational assurance |
| INPUT / JD | M1 text input; M3 full extraction/review/versioning/JD/OCR decision |
| SETUP / TEXT | M1 initial UI; M2 lifecycle; M3 full configuration; M8 mixed UX |
| CONV / ADAPT | M2 complete text policy; M3 typed rubrics; M4 voice; M6 design dialogue; M8 mixed continuity |
| TYPES | M3 technical/behavioral/project; M5 coding; M6 system design; M8 mixed |
| VOICE / AUDIO | M4 full duplex/STT/TTS/VAD/interrupt/reconnect and speech metrics; M8 integration |
| CAMERA | M7 all observable metrics/consent/calibration; M8 timelines |
| CODE | M5 runner/editor/tests/evaluation; M8 mixed integration; M9 isolation operations |
| EVAL / REPORT | M1 first answer; M2 complete baseline; M3 calibrated reports/plans; M5–M8 specialized and longitudinal evidence |
| PRIV | M1 account/ownership/consent/deletion base; M3 full data lifecycle; M4/M7 media; M9 policy/restore assurance |
| OPS / nonfunctional | M0 harness; M1 access/bounds; M2 durable jobs; M4 media targets; M5 isolation; M9 production gates |

## Open decisions and blockers

No blocker prevents these documentation deliverables. Implementation requires decisions/evidence, not assumptions: identity and speech providers, supported languages/devices, runner isolation vendor/runtime, actual database migration state, achievable live model latency and cost, camera metric validation thresholds, final retention jurisdiction/policy and operational budget. Resolve each at its milestone gate; provider availability is not proven by source code. Never drop a required capability because its first experiment fails: keep it visible with a revised plan and release limitation.
