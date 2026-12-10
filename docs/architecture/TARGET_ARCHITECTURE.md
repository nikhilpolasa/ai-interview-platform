# Target architecture

## Architecture 3.0 decision records

| Decision | Status and consequence |
| --- | --- |
| Keep the React, Express, PostgreSQL and FastAPI boundaries | Accepted. Express owns authentication, admission, lifecycle and response timing. PostgreSQL owns durable interview state and the queue. FastAPI handles bounded language and evidence contracts. The offline development command exercises the same Express and database paths with deterministic HTTP and mail substitutes. |
| Keep leased PostgreSQL jobs | Accepted. Atomic job creation and completion use existing transactions. Claims use `SKIP LOCKED` for queue consumers only. Job epoch and lease token fence stale attempts. The current local supervisor holds one advisory lock. Horizontal consumers need a separate bound on in-flight work and tested lease renewal before production. [PostgreSQL locking reference](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE) |
| Reserve provider usage durably before dispatch | Accepted for the managed local interview supervisor. An operator configures scope, expiry and session, account and installation caps. A transaction serializes aggregate outbound reservations. Ambiguous outcomes consume their reservation. A restart preserves counters. Legacy compatibility, standalone preparation, speech and the historical scoped tool have separate boundaries and are excluded from this accounting. Require a unified admission and audit path before admitting paid production traffic. |
| Use authenticated snapshot and cursor polling for the local release | Accepted with a limit. The browser consults committed state and catches up on owner-scoped events. It polls more frequently during jobs and revalidates on reconnect or visibility. This works through existing HTTP infrastructure. Introduce SSE only after measuring traffic or delivery latency at the intended concurrency. With SSE, send committed cursor invalidations, reread authoritative state on reconnect, and bound connection lifetime, buffers and subscriptions. [MDN server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) |
| Keep evaluation and adaptive decision separate from model language generation | Accepted. Validated evaluation evidence feeds the deterministic director. A follow-up request uses the selected section, saved focus and bounded memory. Combining both provider calls could shorten wall time, but would require a versioned contract and shadow evaluation of precision, grounding, coverage and credit consumption. Existing Gemini structured output stays unchanged. |
| Link practice to saved evidence | Accepted narrowly. `competency-map-v1` links a rubric dimension, section category, topic, saved question and supporting claim in new compatible reports. Older reports and mixed interactive rubrics keep their existing rendering. Longitudinal tracking needs comparable rubric versions and a defined evidence window. |

### Production topology proposal

Serve the built React app and Express API behind a same-origin HTTPS edge. Run stateless API replicas with shared PostgreSQL-backed sessions. Run the durable interview, document and mail workers as independently supervised processes. Keep FastAPI on a private network with service identity, explicit request deadlines and restricted provider egress. Keep voice disabled in a scaled deployment until cross-instance media ownership and playout timing have been qualified. Browser code and SQL stay isolated practice previews. The server execution runner remains disabled.

Export OpenTelemetry traces and metrics for command acceptance, queue age, lease loss, provider reservation and latency, validation, commit and browser render. Use a correlation ID and approved low-cardinality labels. Keep content, access tokens and personal data out of logs and telemetry. Separate API liveness, database readiness, worker freshness and private-service admission checks. [OpenTelemetry documentation](https://opentelemetry.io/docs/)

Before rollout, implement role-bound operator controls, reviewable policy versions and audit events, retention and erasure workflows, tested backups, and pool/queue budgets. Provisional staging targets are p95 under 200 ms for Start-to-question API observation and p95 under 500 ms for committed state-to-render, with zero duplicate committed turns and zero provider overspend during fault tests. Measure real-provider and delivery timing separately before agreeing on external SLOs. Exercise restart, slow clients, long history, budget exhaustion, tenant isolation, privacy and accessibility.

Rollback starts with disabling paid admission and draining or fencing leases. Keep additive schema changes compatible with the previous process version and verify queue/state recovery before re-enabling work. Restore backups only through a separately authorized incident procedure. No production deployment is qualified by this record.

Phase 3A optional SQL practice uses [SQL_WORKSPACE](../SQL_WORKSPACE.md): local SQLite WASM in a disposable worker behind an opaque-origin, network-denied iframe. Query/attempt events use existing authenticated durable commands and immutable report lineage; outcomes are untrusted client observations. No runner service, database migration or Task 13 integration is added.

Phase 2A [adaptive intelligence](../ADAPTIVE_INTELLIGENCE.md) is opt-in `adaptive-text-v2` policy pinned in existing blueprint/job JSON. Server-derived advisory interpretations select evidence-focused actions, bounded difficulty and topics. Optional Practice REVIEW/hints/retries share existing receipts, locks, jobs and root budgets; Full Mock redacts active evaluation and cannot coach. No new service, migration, provider-selected transition or sandbox enable path. Old plans retain their policy. Roll out compatible API/worker/Python/UI together; drain opted-in sessions before rollback.

Phase 1 [interview modes](../INTERVIEW_MODES.md) adds deterministic `practice-modes-v1` policy to existing PREPARE jobs/JSON blueprints. Explicit categories/topics/difficulty constrain dialogue and evaluation in Express and FastAPI. Source-optional idempotent creation reuses InterviewPreparation with a general-practice marker and new constraint migration. Existing ownership, immutable snapshots, locks, leases and receipts remain. Mode-less sessions retain compatibility. No new engine/service or sandbox enable path is introduced.

TASK 13 runtime follow-up: the shared control launcher verifies bind-source readability as its actual non-root UID before loading the qualifier, correcting a staged mode-0700 directory defect without changing home/socket permissions. A retrieved partial VM report confirms five JavaScript probe passes but a timeout infrastructure failure; no execution adapter may be enabled. Detailed stop/attach lifecycle diagnostics and a single-timeout focus avoid conflating cleanup with enforced limits. See [qualification evidence](../SANDBOX_QUALIFICATION.md).

TASK 13's [local qualification implementation](../SANDBOX_QUALIFICATION.md) is a separate Linux-only supervisor with native Docker Unix-socket control, pre-start effective-policy verification, bounded attach/output, cancellation/watchdog and cleanup poisoning. A trusted management container avoids host Node installation; candidate gVisor containers have no management mounts/credentials/network. Explicit development-only immutable local image IDs support qualification without a registry; production digest/provenance requirements remain. No application runner adapter, job/result schema or enable path exists yet, and no completed real qualification report is available. VirtualBox remains development infrastructure.

TASK 12 adds [runner preparation](../SANDBOX.md) outside application services in `sandbox/`: read-only dedicated-Linux preflight and a fixed gVisor container specification, without a launcher or enable path. Backend suite/comparator preparation and unavailable attempt fingerprints remain pure data operations. Future execution must run on a separate host under a trusted supervisor with durable admission, lease/epoch-fenced results and private fixture snapshots. Those jobs, runtime images and tested enforcement are blocked by missing runtime provisioning, not represented as delivered architecture.

TASK 11 extends existing row-locked commands/events and leased evaluation/advance jobs with [interactive artifacts](../INTERACTIVE_ROUNDS.md). Frozen public problem snapshots, canonical source hashes and immutable revisions share interview ownership and receipt/version guards; no new database schema, service or client engine was introduced. Python has a strict artifact-review contract, not a code-execution endpoint. No candidate code runs on API/AI/application hosts. Secure runner availability is explicitly blocked in this environment and requires the separately verified execution boundary described in INTERACTIVE_ROUNDS before enabling verdicts.

TASK 10: [PRISMA_UPGRADE](../PRISMA_UPGRADE.md) documents the implemented 7.10.1 client/CLI/PostgreSQL adapter, explicit CLI config, bounded driver pool and environment initialization. CommonJS route/service boundaries and existing migration history remain. No new service or data migration was introduced. Schema status/equivalence and transactional workflows are tested on disposable PostgreSQL. Real remote TLS/pooler/load and live voice qualification remain release gates.

TASK 9: [VOICE_QUALIFICATION](../VOICE_QUALIFICATION.md) and [DEPENDENCY_SECURITY](../DEPENDENCY_SECURITY.md) document the current security boundary and open release gates. Voice final writes are fenced using row-locked media-connection events and input epochs; independent monitors and bounded pending work protect cleanup. These are not shared media leases. Production media is explicitly limited to one backend process. Only unsubmitted transcript drafts can be redacted by the new owner-scoped control; submitted evidence/report integrity is preserved. No migration or microservice was needed.

TASK 8 implementation decision: [VOICE](../VOICE.md) records a same-origin Express WebSocket media gateway with replaceable server-side Deepgram STT/TTS. This first voice slice uses PCM/Web Audio instead of the prospective WebRTC/TURN path below, reducing infrastructure while exposing TCP/bandwidth tradeoffs for measurement. Final transcript events and existing answer commands preserve deterministic state and provenance. No new database service or schema was introduced. Single-process gateway limits, response-timer playout accounting and real provider/device/TLS/privacy/accessibility gates are explicit.

TASK 7 extension: [interview intelligence](../INTERVIEW_INTELLIGENCE.md) documents implemented media-independent intents, bounded context, pinned prompt/rubric versions and offline human review. Express owns deterministic policy and authorization; private FastAPI generates constrained language/evidence. No new service, migration or browser interview engine was introduced. Historical sessions/reports retain their policy. Calibration, privacy, TLS, monitoring and manual accessibility gates remain open.

Status: proposed implementation design, 27 October 2026. Requirements live in [PRODUCT_SPEC](../PRODUCT_SPEC.md); source evidence and current risks live in [AS_IS](AS_IS.md). This document defines how to build the full product while retaining useful local code.

TASK 003 implementation update: local password authentication, opaque revocable sessions and owner-scoped current APIs are implemented and tested. See [authentication decisions/contracts](../AUTHENTICATION.md); the remaining architecture is still a target. This replaces the original managed-identity-first proposal for the current slice.

TASK 004 adds [email verification/recovery](../EMAIL_RECOVERY.md), a PostgreSQL account-mail queue and explicit confirmation pages. TASK 005 now implements [durable interview commands/jobs/events](../INTERVIEW_WORKFLOW.md) for fresh opt-in sessions, with follow-up progression and completion. The remaining full conversation/media/report architecture is still a target. Legacy synchronous sessions remain an explicit compatibility boundary, not silently migrated history.

## System boundaries and decisions

Use a modular Express application as the sole public application authority, PostgreSQL/Prisma as the source of truth and FastAPI as a private typed AI/analysis service. Add a browser client, a worker process from the same backend codebase, private object storage and an isolated code runner. Avoid independent domain microservices. WebRTC/media integration is a transport adapter, not a second owner of interview policy.

```mermaid
flowchart LR
  UI[Accessible browser client] --> API[Express platform API and event gateway]
  UI <--> MEDIA[WebRTC media adapter]
  API --> DB[(PostgreSQL)]
  API --> OBJ[Private object storage]
  WORK[Backend job worker] <--> DB
  WORK --> AI[Private FastAPI]
  AI --> MODEL[Model provider adapter]
  MEDIA --> SPEECH[Streaming STT and TTS adapters]
  MEDIA <--> API
  WORK --> RUN[Isolated coding runner]
```

| Decision | Rationale and consequence |
| --- | --- |
| Retain Express + FastAPI | Existing routes, schemas, extraction, planner, evaluator and adaptive functions are useful. Node owns authentication, transactions and policy; Python owns stateless typed computation. No direct browser access to Python or provider credentials. |
| PostgreSQL-backed jobs initially | Transactional job insertion eliminates dual-write loss without adding Redis/Kafka. Workers claim short leases using `FOR UPDATE SKIP LOCKED`, bounded concurrency and heartbeats; never lock rows across remote work. Add Redis only for measured fan-out/rate-limit needs, never authoritative session state. |
| Durable events plus snapshots | Append sequence-numbered domain events alongside mutable relational state for recovery and audit. This is not full event sourcing: normalized tables remain authoritative and snapshots avoid replaying all content. |
| Explicit lifecycle policy | LLMs generate/evaluate bounded content; deterministic code chooses state transitions, time budgets, limits and persisted decisions. Model output cannot modify ownership, consent, tests or scores directly. |
| WebRTC for duplex audio | Better browser media transport, congestion behavior and echo handling than a custom raw audio WebSocket protocol. Authenticated WebSocket handles control/events and resumable signaling. STUN/TURN and transport/provider cost require staging validation. Text is always available. |
| Camera processing local by default | Browser MediaPipe landmarks and quality checks minimize uploads; OpenCV in an isolated Python batch worker only for separately consented recording analysis/validated needs. A validation spike must establish equivalence and limits before metrics ship. |
| Separate hardened runner | Untrusted compilation/execution cannot share API/AI privileges. Use a managed isolated execution service or hardened microVM-backed workers after escape/resource testing; ordinary Docker alone is not sufficient trust isolation. |
| Local password sessions and single-region start | TASK 003 uses native scrypt and PostgreSQL-backed opaque sessions, avoiding premature OAuth complexity. Preserve stable User IDs; optional OIDC later requires a verified identity-linking policy. Start with managed PostgreSQL, object storage and container platform; scale processes when workload warrants. |

## Module ownership

Suggested boundaries within existing `backend/src` (future files, not created by this task):

- `identity`: local credentials, server sessions, owner context, CSRF and verified account lifecycle; optional OIDC adapter later. Current implementation lives in `backend/src/auth`. No caller-supplied ownership authority.
- `profiles`: resume upload lifecycle, extraction versions, reviewed profile facts and JD versions; coordinates private storage and parser jobs.
- `interviews`: configuration snapshots, blueprint validation, lifecycle commands, timers, current turn, coverage and bounded memory. Domain functions accept explicit state and return proposed state/events; repository layer commits them.
- `conversation`: introductions, acknowledgments, repeat/rephrase, candidate clarification, primary/probe/transition/closing messages. Speech renders the same committed messages as text.
- `assessment`: per-type rubric versions, answer revision acceptance, evaluation validation, deterministic aggregation, calibration metadata and disputes.
- `realtime`: connection auth, media grants, event replay, heartbeat and transport epochs. It forwards recognized final input into interview commands and cannot advance state independently.
- `coding`: problem/test versions, artifacts, submission jobs, runner adapter and verdicts. `system-design`: versioned diagram/text artifacts and evidence adapters.
- `reports`: immutable report versions, improvement plans, history, export and comparisons.
- `privacy`: consent ledger, retention/deletion jobs and audit. `jobs/platform`: leases, idempotency, outbox delivery, provider budgets, redacted telemetry.

FastAPI retains `schemas` and `services` separation. Keep existing deterministic planner and adaptive engine as initial policy functions, but add role/JD/format/time inputs and explicit version identifiers. Extract shared model adapter for deadlines, model configuration, structured validation, retention configuration and cost metadata. PDF parsing runs in a constrained worker, not the async request loop. Python never writes platform tables or independently decides session progression.

## Data model and invariants

Preserve existing IDs and data; evolve additively. JSON is appropriate for immutable schema-versioned provider artifacts, not lifecycle state or ownership. Every user artifact has `ownerId`; nested objects are accessed through owned parents.

| Entity | Essential fields / constraints |
| --- | --- |
| User / AuthSession | Existing User ID; nullable normalized email/password hash for safe legacy preservation, emailVerifiedAt, verification-required compatibility flag and credential/token sequence versions. Preferences/disabled/deletion and optional unique `(issuer,subject)` mapping remain planned. AuthSession stores hash of opaque token, expiry, revocation; never raw tokens. |
| AccountEmailToken / AccountMailJob / LegacyRecoveryReview | TASK 004 implements purpose/user/version-bound hashed expiring tokens, leased mail delivery state with no stored raw email token payload, and non-actuating manual-review intake. The account worker is separate from future interview orchestration. |
| InterviewCommand / InterviewJob / InterviewEvent | TASK 005 stores immutable command receipts, owner-bound leased jobs and sequence-unique events. Sessions have workflowVersion, work-invalidating epoch, one pending/current pointer, response budgets and a deterministic summary. Semantic pointers/state combinations are application-enforced; legacy history is not backfilled. |
| Resume / ResumeVersion | Owner, private object key, content hash, MIME/size, scan state; immutable version of extracted text/profile, schema/parser versions, status, corrections, source evidence references and timestamps. Do not duplicate contact data in interview context. |
| JobDescriptionVersion | Owner, title, source text, structured requirements, version/hash and extraction provenance. No automatic URL fetch. |
| Interview / InterviewSection | Existing Interview ID/user relation; input version references, format/config snapshot, status enum, version integer, currentTurnId, active time/budgets, pause/reconnect timestamps, completion reason. Sections have stable IDs, order, type, difficulty, question/time budgets and coverage. |
| Question | Retain existing content/metadata. Add section ID, required session-wide ordinal, primary ordinal, typed kind, root primary ID, parent ID and generation artifact reference. Unique `(interviewId,ordinal)`; unique primary ordinal for primaries only. Child must belong to same interview; cycle/depth checks in transactional policy with DB constraint/trigger where justified. |
| Turn / Message | Turn actor/type/state, question/root ID, transcript/text revisions, heard-through offset, timestamps, transport epoch. Messages include introductions, clarifications, transitions and closing without requiring fake Question rows. Unique `(interviewId,eventOrdinal)` where appropriate. |
| AnswerRevision / Evaluation | Immutable accepted answer text/artifact hash, revision, assistance and timing metadata; evaluation status, rubric/model/prompt/schema versions, criterion values, deterministic total, evidence references and uncertainty. Unique `(answerRevisionId,rubricVersion,evaluationVersion)`. One accepted answer command per active question; corrections explicitly create revisions. |
| AdaptiveDecision / MemorySnapshot | Input evaluation IDs, policy version, action, focus, follow-up count and remaining budget; memory stores bounded facts with source turn IDs and coverage. Versioned to prevent stale generation. |
| CodingProblemVersion / Submission / RunResult | Prompt, language/toolchain and hidden test-suite versions, source object key/hash, idempotency key, runner lease, structured verdict/resource usage and bounded redacted output. Test assets kept private. |
| DesignArtifactVersion | Owner/session/turn, sanitized diagram document and textual explanation, revision/hash, autosave sequence. No arbitrary script embeds. |
| ConsentEvent / MediaSession / MetricWindow | Purpose/policy version, granted/revoked timestamps; ephemeral media grant/epoch; metric definition/version, time range, valid samples, calibration and quality. Raw recording keys only if recording consent permits. |
| ReportVersion / ImprovementPlan | Input evaluation/artifact versions, coverage, status, generated content/evidence, deterministic aggregates and goals/exercises. Unique report revision; stale reports labeled when reevaluation occurs. |
| Job / InterviewEvent / CommandReceipt | Job type, input refs/hash, status, lease expiry, attempts, nextRunAt, result ref and sanitized failure; event unique `(interviewId,sequence)` with schemaVersion; receipt unique `(ownerId,scope,idempotencyKey)` and request hash/response ref. |
| AuditEvent / DeletionRequest | Security metadata without content, actor/resource/action; deletion status, object/provider tasks, backup expiry and completion evidence. Keep only minimal legally reviewed tombstones. |

Invariants: a session has at most one active response turn; a committed answer is never overwritten; every scored evaluation references a specific accepted revision and rubric; totals satisfy criterion bounds/sum; follow-ups consume their root's budget; the cursor changes atomically with the next turn/question; completed/aborted sessions reject new answers; event sequence has no committed duplicates. JSON schemas enforce blueprint sum equals section counts, bounded context and permitted formats. Add DB checks/enums for status, nonnegative counters/times and score ranges, plus indexes on `(ownerId,createdAt,id)`, `(status,nextRunAt)`, `(interviewId,ordinal)` and child roots.

Migration sequence: inspect actual applied schema/data read-only in a separately authorized task; add nullable replacement fields and versioned tables; backfill deterministically in bounded batches; quarantine/report ambiguous legacy rows instead of guessing; validate duplicates/null sequences/cross-session parents; dual-read legacy fields until verified; enable constraints; remove old fields only in a later approved migration. Map PENDING to DRAFT or READY based on validated preparation, IN_PROGRESS to ACTIVE with legacy turn reconciliation. Never reinterpret nullable sequence as an existing valid total order without evidence. Rehearse on disposable copies and retain rollback-compatible application versions; do not rewrite existing migration history.

## Lifecycle and transaction protocol

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PREPARING: prepare command
  PREPARING --> READY: validated plan committed
  PREPARING --> PREPARATION_FAILED: terminal job failure
  PREPARATION_FAILED --> PREPARING: explicit retry
  READY --> ACTIVE: start and introduction
  ACTIVE --> PAUSED: pause or reconnect grace expiry
  PAUSED --> ACTIVE: resume
  ACTIVE --> FINALIZING: finish or budget exhausted
  PAUSED --> FINALIZING: finish partial session
  FINALIZING --> COMPLETED: report committed
  DRAFT --> ABORTED: cancel
  READY --> ABORTED: cancel
  ACTIVE --> ABORTED: cancel
```

Cancellation also applies to preparation/paused/finalizing before completion, with job cancellation flags. Report failure leaves FINALIZING with visible report job failure/retry state; it does not discard answers. ABORTED may retain a partial report by explicit request. Administrative failure recovery never silently resets to DRAFT.

Within ACTIVE: `INTRODUCTION → AWAITING_RESPONSE → ANSWER_ACCEPTED → EVALUATION_PENDING → DECISION_PENDING → GENERATION_PENDING → AWAITING_RESPONSE`; the last step may be a probe, next primary or transition. Closing enters FINALIZING. Repeat/rephrase and candidate clarifications are message subflows that preserve the active question. Audio playout/listening are transport states separate from content lifecycle; a disconnected media channel does not complete an answer.

Every mutation:

1. Authenticate and resolve owned session; validate runtime schema, idempotency key and expected session version.
2. In a short transaction, return previous receipt for identical retry; reject key reuse with different request hash. Conditionally update matching state/version, append event(s), insert job(s) and receipt. Use row lock or compare-and-swap consistently; increment version once per command commit.
3. Return committed snapshot/event cursor. Remote AI work occurs after commit. A worker claims lease, reads immutable inputs and calls a provider with deadline and cancellation token.
4. Validate output; apply only if job input revision/epoch and expected domain preconditions still hold. A stale result is recorded as superseded, never installed. Commit output, next state/event and next job atomically.

At-least-once execution is expected. Unique job/command constraints provide one durable outcome; provider billing may still duplicate after ambiguous failure. Retry transient failures with jitter (initial policy: maximum 3 attempts within 90 s for interactive generation, longer for reports), honor Retry-After, and open a circuit on repeated provider errors. Invalid output gets at most one bounded repair attempt within the same budget; no infinite retry. Lease expiry allows another worker to recover; fencing tokens prevent expired workers committing. Reconcile stuck states periodically from jobs and state versions. Do not retry costly calls from browser command retries.

Timer policy uses server timestamps plus accumulated active response time, not browser ticks. Persist pause/resume and question presentation/answer acceptance events. Time advances only during candidate response phases; preparation/provider wait is excluded. Generation checks remaining budget before committing new questions. On expiry, atomically accept already received submission or close under one session version; a late request receives a clear conflict and retains an exportable local draft.

## External and internal contracts

Target public API prefix `/api/v1`; existing `/interviews` routes remain compatibility adapters during migration, behind the same authentication. They must call domain commands and cannot maintain a parallel policy. Reject client userId as authority. Use JSON Schema/OpenAPI-generated TypeScript types plus runtime validators; Python Pydantic remains the computation boundary. Request size bounds apply before parsing.

Common mutation headers: `Idempotency-Key`, `If-Match: "<sessionVersion>"`, CSRF token for cookie auth. Return `ETag`, `requestId` and event cursor. Errors use `{error:{code,message,retryable,requestId,details?}}`, with allowlisted details. 400 malformed, 401 unauthenticated, 404 absent or not owned, 409 state/key conflict, 412 stale version, 413 size, 422 semantic validation, 429 quota, 502 bad upstream, 503 unavailable. No raw provider/DB errors. Async commands return 202 `{operationId,status,interviewId?,version?,eventCursor?}`; completed reads return 200. Polling is always available.

| Endpoint | Target contract |
| --- | --- |
| POST `/auth/register`, `/auth/login`, `/auth/logout`; GET `/auth/me` | TASK 003 current endpoints use local credentials and revocable sessions as specified in AUTHENTICATION. Future versioned `/me` adds preferences; optional OIDC callbacks require state, nonce and PKCE. |
| POST `/resumes/uploads`; POST `/resumes/:id/complete` | Bounded private upload grant → object signature/size verification and extraction job. Grant expiry 5 min; unused objects removed. |
| GET/PATCH `/resumes/:id/versions/:version` | Extraction state and reviewed corrections; PATCH creates a new immutable version under optimistic concurrency. |
| POST `/job-descriptions` | Bounded pasted text → immutable version and optional structured extraction job. |
| POST `/interviews` | `{resumeVersionId?,jobDescriptionVersionId?,role,experienceLevel,formats,durationMinutes,language,preferences}` → 201 DRAFT; at least role/context required. |
| POST `/interviews/:id/commands` | `{type, payload}` where type is prepare/start/pause/resume/skip/clarify/repeat/hint/finish/cancel. Returns committed or pending command result; allowed state and version required. |
| GET `/interviews`; GET `/interviews/:id` | Cursor-paginated owned history; snapshot includes lifecycle, sections, active turn, pending operations and event cursor. Contact details omitted unless explicitly requested in profile UI. |
| POST `/interviews/:id/answers` | `{turnId,text,transcriptRevision?,clientSubmissionId}` → 202 after durable acceptance. Server validates active turn and modality; evaluation pending is explicit. |
| POST `/answers/:id/revisions` | Correct transcript/content with reason before final assessment, or request explicit reevaluation afterward; preserves old revision and invalidates dependent report versions. |
| POST `/interviews/:id/media-grants` | Purpose, consent version, device mode → short-lived session/epoch-bound signaling token and ICE configuration; no provider permanent key. |
| GET `/interviews/:id/events?after=N` | Authorized durable replay; WebSocket equivalent for live notifications; paginate, cap payload and return snapshot-required when cursor expired. |
| PUT `/interviews/:id/design-artifacts/:id` | Versioned sanitized diagram/text autosave with conflict handling. |
| POST `/interviews/:id/code-submissions` | `{turnId,source,language,problemVersionId}` → 202; owned run result polling/events. Submission cannot choose hidden tests or runner image. |
| GET `/interviews/:id/report`; POST `/interviews/:id/report/retry` | Versioned report/status and controlled regeneration from immutable inputs. |
| POST `/consents`; POST `/consents/:id/revoke` | Purpose/version grant/revocation; revocation disconnects affected media and cancels prohibited work. |
| POST `/exports`; DELETE `/me`; DELETE `/interviews/:id` | Durable export/deletion request, status endpoint and short-lived private download grant. |

Internal AI request envelope: `{contractVersion,requestId,jobId,deadlineAt,inputSchemaVersion,input,policyVersion}`. Response: `{contractVersion,result,modelVersion,promptVersion,usage,latencyMs,warnings}`. Retain `/resume/analyze`, `/interview/plan`, `/question`, `/evaluate`, `/next-action`, `/follow-up` behind a versioned adapter; expand schemas for JD, type, memory/evidence and budgets. Internal auth uses workload identity or rotated scoped service credentials over private TLS. Enforce request/response size and deadline limits on both sides. User-controlled URLs are never fetched. Failure categories distinguish invalid input, invalid output, timeout, quota and provider unavailable.

## Real-time and media behavior

WebSocket events use `{schemaVersion,eventId,interviewId,sequence,turnId?,epoch,type,occurredAt,payload}`. Types include `session.snapshot`, `message.committed`, `transcript.partial`, `transcript.final`, `answer.accepted`, `evaluation.ready`, `question.ready`, `speech.started/stopped`, `media.degraded`, `report.ready` and `operation.failed`. Only durable events receive replay sequences; partial transcripts/audio frames are ephemeral and explicitly identified. Client acknowledges last durable sequence, deduplicates by eventId and requests snapshot after gaps. Authenticate handshake, validate Origin, periodically revalidate session and disconnect on revocation.

Audio path: capture → echo/noise controls → WebRTC → streaming STT → partial captions → final transcript revision → accepted answer → evaluation/decision → committed interviewer text → streaming TTS → playout acknowledgment. VAD suggests boundaries; server turn policy/manual submit commits them. Track audio samples using a monotonic media clock mapped to server turn timestamps. Maintain bounded jitter buffers and transcript/audio alignment; exclude transport lag from response latency metrics.

Barge-in increments generation/playout epoch, cancels TTS and stale model work, drains queued audio, and records played-through text/audio offset. Client immediately stops playback locally while server confirms cancellation. Never pretend an unheard question was delivered; resume/rephrase from committed heard context. Late audio/results with old epoch are discarded. Candidate speech during evaluation is routed as clarification/interrupt intent, not silently treated as a second answer.

Reconnect uses expiring session-bound grants, heartbeat, jittered retry and durable cursor replay. Do not replay old microphone audio as new answers. Recover final accepted transcript and pending job; resynthesize committed text on request. On lost connection, suspend active timing after grace policy, expose reconnection state and allow text fallback. TURN and STT/TTS failure injection must verify these paths before voice release.

Camera path: consent → calibration/quality gate → sampled browser landmarks → aggregate observable windows. Default 5 fps analysis cap, 1 s aggregate windows, bounded queues and immediate frame disposal; benchmark device costs. Metric definitions include face-presence valid frames/eligible sampled frames, yaw/pitch/roll in degrees with method limits, calibrated gaze regions, blink events per valid minute, normalized landmark movement and posture change events. Multiple faces, occlusion or poor lighting invalidate relevant windows. No face embeddings or identification. Store aggregate metrics only, with algorithm version, sample denominator and uncertainty; optional raw uploads require distinct recording consent. Revocation stops tracks/workers and server ingestion and removes queued unauthorized payloads. Audio/video metrics appear alongside evidence, never in content scoring.

## Security, failure recovery and operations

Browser uses secure HttpOnly SameSite cookies and session-bound CSRF tokens; current local credential policy is specified in [AUTHENTICATION](../AUTHENTICATION.md). Optional future OIDC requires state/nonce/PKCE. Enforce exact origins, content security policy, sanitized output, per-user/IP limits, quotas and least-privilege private services/storage. Short-lived URLs are owner scoped; protect against object ID substitution, signed URL reuse and cross-session media tokens. Resume/JD/answers/code are data; models have no shell, filesystem, URL-fetch or DB tools. Parser and runner workers have no application/provider secrets. Keep hidden tests inaccessible to AI context and browser.

Runner protocol: trusted problem version + source hash → queue → ephemeral nonroot isolated environment with read-only image, scratch disk quota, no network, seccomp/capability restrictions plus microVM isolation. Initial limits: 2 CPU seconds/test, 10 s wall/submission, 256 MiB memory, 32 processes, 64 KiB output; tune per language/problem through fixtures. Kill full process tree on timeout/cancel; never reuse writable environment. Return structured verdicts and sanitized diagnostics; log infrastructure failure separately from wrong answer. Signed runner result binds submission/test/image hashes. AI rubric may assess explanation/style separately but cannot rewrite verdicts.

Provider failure preserves accepted answer and shows retry status. Repeated generation failure offers a curated role/type-matched fallback question or pause; evaluation failure is unscored until resolved. Object upload failure can retry completion without duplicate version creation. Post-commit notification failure is repaired by durable event replay. Database outage rejects new commits clearly; client retains unsent draft locally only with user-visible privacy controls. Deletion fences new jobs and media first, then removes database objects, blobs and provider artifacts, recording minimal progress; restore procedure replays tombstones so deleted content is not resurrected.

Deploy browser assets via CDN; API, worker and private FastAPI containers in one region near managed PostgreSQL/object storage. Pin runtime/provider configuration; separate development/staging/production identities and data. CI runs no-network unit/contract tests, disposable PostgreSQL integration/migration tests, browser accessibility journeys, dependency/secret scans and image scanning. CD uses reviewed expand/contract migrations as a separate job, readiness gating, canary rollout and rollback-compatible app artifacts. Migrations never run implicitly on API startup.

Instrument OpenTelemetry-compatible traces from command→job→AI/runner with request/session pseudonymous IDs. Metrics: queue age/lease expiry, command conflicts, duplicate suppression, accepted-answer durability, stage latencies, provider validity/error/cost, media packet loss/reconnect/barge-in latency, unavailable metric coverage, report backlog and deletion age. Redact content/tokens and raw upstream errors. Alert on sustained error-budget burn, stuck jobs, cost anomalies and deletion deadlines. Use managed point-in-time backups and private encrypted objects; rehearse restore and record achieved RPO/RTO before launch.

## Verification strategy

Unit/property tests target lifecycle transitions, score invariants, time budgets, follow-up limits and source-bound memory. Contract tests validate TS/Python schemas against shared valid/invalid fixtures and malformed provider responses. Integration tests use disposable PostgreSQL for owner access, idempotency, concurrent preparation/answer/progression, expired leases, state/result races and migration backfills. No production DB or credentials in ordinary tests.

Browser tests cover text journey, refresh recovery, keyboard/screen-reader behavior, coding editor fallback, diagram persistence and report exports. Fake speech/media adapters deterministically test interruption, duplicate/lost events and reconnect; opt-in staging tests measure real devices, TURN and providers. Camera evaluation measures observables against annotated samples across lighting, devices, glasses, skin tones and relevant accessibility conditions; unavailable states and no-score influence are mandatory. LLM evaluation uses synthetic/consented fixtures with grounded evidence, prompt-injection attacks, type-specific anchors and human review. Load/chaos/restore/security gates are detailed in the roadmap; architecture is not production approved until those gates have evidence.


TASK 006 implementation update: [WEB_APP](../WEB_APP.md) specifies the implemented React/TypeScript/Vite client, same-origin Express asset/API facade, cookie/CSRF boundary, bounded polling/event recovery, command reconciliation, owned history and leased rephrasing. Static assets are served by Express for the tested slice; CDN/media transport remain targets. Current evidence is in [TESTING](../TESTING.md).

Grounded-preparation TASK 6 update: [GROUNDED_PREPARATION](../GROUNDED_PREPARATION.md) defines the implemented document/version/binding module and evidence report extension. Private, quota-bounded PostgreSQL bytea storage is the initial original-PDF store; shared RESUME/JD document/version tables avoid duplicating review/job policy. A separate preparation worker uses the same backend/Prisma infrastructure and lease principles without blocking live-interview workers. PyMuPDF parsing is subprocess/resource bounded and receives no provider configuration. Reviewed source snapshots and terminal reports are immutable; later reevaluation needs new versions. New preparation APIs are only under `/api/preparation` so browser `/preparation` routes do not collide with compatibility root APIs. This is incremental implementation, not a change to the remaining full multimodal scope or production release gates.
