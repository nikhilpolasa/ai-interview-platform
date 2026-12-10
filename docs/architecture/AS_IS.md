# Local repository audit

Audit date: 27 October 2026. Evidence is the local working tree, not GitHub main. Paths below are relative to repository root. VERIFIED means source directly implements the stated narrow capability; it does not mean production-ready or live-tested. PARTIAL means useful implementation with missing workflow/safeguards. MISSING means no implementation found in the scoped source inventory. UNVERIFIED means runtime/external state not established.

Later implementation notes: TASK 002 established [workflow tests](../TESTING.md) and fixed three reproduced races; TASK 003 implemented [authentication and owner authorization](../AUTHENTICATION.md). The audit tables below retain the original pre-implementation snapshot and should not be read as current claims that auth/tests remain absent.

TASK 004 subsequently implemented [email verification, reset and restricted legacy-review intake](../EMAIL_RECOVERY.md), with controlled delivery and recovery tests. Original audit claims remain a dated baseline, not a statement that these later modules are missing.

TASK 005 adds [durable interview orchestration](../INTERVIEW_WORKFLOW.md) with opt-in commands, jobs/events, persisted adaptive progression and summaries. Current test evidence and generator limitations are in [TESTING](../TESTING.md); the original audit remains unchanged below.

## Scope and working-tree baseline

Discovered relevant files before targeted reads: `backend/src`, Prisma schema and both SQL migrations, package/TypeScript configuration; all `ai-service/app` modules, requirements and the sole discovered test file; README and ignore rules. No functional frontend, CI, containers or deployment configuration was found in the scoped file inventory. Unrelated `finstack-*`, `logs/`, dependency/build trees and secret contents were excluded. Dependency executable paths were checked only to run existing safe checks.

Initial Git status showed modified `backend/prisma/schema.prisma`, modified `backend/src/index.ts`, and untracked `backend/src/lib/ai-client.ts`, `backend/src/routes/`, and `backend/prisma/migrations/20261019061331_interview_session_tracking/`. Unrelated untracked directories were left untouched. The Python interview modules and adaptive tests are tracked. No GitHub comparison or database connection was performed.

`README.md` is stale: its claims that services are disconnected and interviewing/evaluation are absent conflict with local `backend/src/index.ts`, `backend/src/lib/ai-client.ts` and `backend/src/routes/interviews.ts`. Treat this audit as the current baseline; the README was preserved under the documentation-only write constraint.

## Implemented flow and capability classification

| Capability | Status | Evidence and boundary |
| --- | --- | --- |
| Express foundation / database client | VERIFIED | `backend/src/index.ts` mounts interview router, JSON middleware and unrestricted CORS, default port 5000; `/health` counts users. `backend/src/lib/prisma.ts` supplies singleton reuse in development and SQL query logging. Runtime DB reachability UNVERIFIED. |
| FastAPI foundation | VERIFIED | `ai-service/app/main.py` mounts resume and interview routers plus `/health`. `app/core/config.py` requires Gemini key through settings at import. Health is process-only, not provider readiness. |
| PDF extraction | VERIFIED | `ai-service/app/api/resume.py::extract_resume` checks declared MIME, reads entire upload and extracts PyMuPDF page text; returns filename/pages/characters/text. No OCR, signature/resource limits or persisted upload lifecycle. |
| Structured resume analysis | VERIFIED | `app/services/resume_analyzer.py`, `app/schemas/resume.py` constrain Gemini output to detailed profile. `contact_extractor.py` replaces email and, when found, the entire links list with regex-derived GitHub/LinkedIn links; this can discard other extracted links. No accuracy benchmark. |
| Role/experience plan | VERIFIED | `app/services/interview_planner.py` deterministically creates five sections with two questions each. Frontend/backend role substring rules; mid/senior hard, otherwise medium; behavioral easy. Resume skills/project names used. This is not an LLM planner or job-description parser. |
| Node-to-Python integration | VERIFIED | `backend/src/lib/ai-client.ts` posts JSON via fetch with 120 s timeout, maps failures to 503/502 and casts JSON to caller type. Route-specific response checks exist; no shared runtime contract. |
| Session creation/start | VERIFIED | `backend/src/routes/interviews.ts` validates `userId/jobTitle/resumeText`, verifies user exists, creates PENDING; conditional update starts IN_PROGRESS with timestamp. User creation/authentication absent. |
| Preparation persistence | PARTIAL | Same route calls `/resume/analyze` then `/interview/plan`, saves `resumeProfile` and `blueprint`. Shallow validation, read-before-write protection only; no durable job or preparation lock. Works from PENDING or IN_PROGRESS. |
| Primary question generation/persistence | PARTIAL | Same route generates only section 0 / first primary. Transaction conditionally advances cursor 0→1 and creates sequence 1; concurrent loser cannot commit another first question. No later-primary or section progression endpoint. |
| Question intelligence | VERIFIED | `app/services/question_generator.py` minimizes contact context, limits recent history, validates draft and rejects normalized exact duplicates; planner controls section/difficulty. Semantic duplicate detection and factual verification absent. |
| Answer evaluation/persistence | PARTIAL | `app/services/answer_evaluator.py` validates criterion bounds and computes 0–10 sum. Node answer route checks primary/current question, full scoring consistency and conditionally saves answer+score+feedback+JSON together. Only current primary supported; no revision/history, async acknowledgment or session-state recheck at write. |
| Adaptive decision | VERIFIED | `app/services/adaptive_engine.py` rejects inconsistent totals; >=8 advances; follow-up cap or missing focus advances; <=4 clarifies; otherwise probes first nonblank improvement. Node decision route reads stored evaluation and counts children. Returns advice without persisting/executing it; does not require current cursor. |
| Generated follow-up | PARTIAL | `app/services/follow_up_generator.py` and `app/api/interview.py` expose typed `/follow-up`, reuse deterministic decision, reject exact duplicates and preserve section/difficulty. No Express caller or persistence/answer route for follow-ups. Python capability exists independently of platform orchestration. |
| Persistent schema | PARTIAL | `backend/prisma/schema.prisma`: User, Interview and Question; JSON profile/plan/evaluation, timestamps, cursor, nullable sequence, kind and self-parent relationship. Two SQL migrations exist; applied state and existing data consistency UNVERIFIED. |
| Realistic conversation / memory / timing | MISSING | Existing `routes/interviews.ts`, `app/services/question_generator.py`, planner/adaptive services implement question-level context only. No introduction dialogue, turn transcript, clarifications as dialogue, transitions, pause/resume, session timer or completion/report orchestration found. |
| Interview formats | PARTIAL | Planner has programming, role, data, project and behavioral section labels. `answer_evaluator.py` applies technical rubric to all. No behavioral-specific evaluation, coding runner/editor, system-design artifacts or multi-format flow found. |
| Accounts / ownership / JD / history | MISSING | `backend/src/index.ts`, `routes/interviews.ts`, Prisma schema contain no authentication, ownership middleware, JD model, list/detail history API, account workflows or resume version model. User email row alone is not an account system. |
| Browser, voice, camera, reports | MISSING | Scoped file inventory contains no frontend implementation, STT/TTS/VAD/media session handling, consent tracking, visual processing, report or improvement-plan modules. Declared `websockets` dependency in requirements is not evidence of real-time functionality. |
| Test foundation | PARTIAL | `ai-service/tests/test_adaptive_engine.py` contains five unit tests; no discovered Node tests or test script in `backend/package.json`. No provider, HTTP/DB, security, concurrency or browser tests found. |
| Operations / production controls | MISSING | Scoped source/config inventory has no CI/container/deployment setup, durable queue, tracing, rate limits, retention/deletion pipeline or sandbox. Console timing and health endpoints are limited foundations. |

## Actual endpoint inventory

All routes are presently unauthenticated. These are discovered source contracts, not proof that services are running.

| Service | Method/path | Request / result |
| --- | --- | --- |
| Express | GET `/health` | User count, connection state; exposes raw error message on failure. |
| Express | POST `/interviews` | `{userId,jobTitle,resumeText}` → 201 pending interview. |
| Express | POST `/interviews/:id/start` | Conditional PENDING→IN_PROGRESS; 404 missing, 409 other state. |
| Express | POST `/interviews/:id/prepare` | `{experienceLevel}` → saved profile/blueprint; sequential AI requests. |
| Express | POST `/interviews/:id/questions/first` | Generates/persists first primary if active and prepared; 201/409. |
| Express | POST `/interviews/:id/questions/:questionId/answer` | `{answer}` 1–5000 trimmed characters → evaluation and saved answer. |
| Express | POST `/interviews/:id/questions/:questionId/decision` | Stored primary evaluation → calculated adaptive advice. |
| FastAPI | GET `/health` | Static process status. |
| FastAPI | POST `/resume/extract` | Multipart PDF → extracted text metadata. |
| FastAPI | POST `/resume/analyze` | `{text}` min 50 chars → ResumeProfile. |
| FastAPI | POST `/interview/plan` | Role, experience enum, profile → deterministic blueprint. |
| FastAPI | POST `/interview/question` | Profile, blueprint, section_index, previous_questions → question. |
| FastAPI | POST `/interview/evaluate` | GeneratedQuestion + answer → criterion scores and feedback. |
| FastAPI | POST `/interview/next-action` | Evaluation, followups_used, max_followups 0–2 → decision. |
| FastAPI | POST `/interview/follow-up` | Original question, answer, evaluation and history → follow-up or 409 advance. |

## Risks and priorities

| Severity | Risk and source evidence | Required mitigation |
| --- | --- | --- |
| Critical | No authentication/authorization; caller selects userId and any interview ID (`backend/src/routes/interviews.ts`, `index.ts`). Exposes resume/answer data and permits unauthorized mutation. | Identity + owner-scoped access before external deployment; never trust client userId. |
| High | Unbounded PDF read and synchronous page parsing inside async extraction (`app/api/resume.py`); MIME spoofing, malformed/large PDFs and CPU/memory exhaustion. Direct FastAPI text/context inputs often lack maximums (`app/schemas`). | Byte/page/text caps, signature validation, isolated parser worker, deadlines and rate/concurrency limits. |
| High | Preparation checks blueprint then unconditionally updates after two remote calls (`routes/interviews.ts`). Concurrent prepares may overwrite context; first question can be generated against a superseded plan. | Versioned input snapshots, claimed job and conditional completion. |
| High | Answer state is checked before provider call, but final conditional write checks only question answer/score (`routes/interviews.ts`). Future finish/pause/progression operations could race; duplicate requests incur provider cost even though only one write wins. | Accept answer durably once under session version, evaluate asynchronously, bind result to answer revision. |
| High | Decision is read-only, not persisted, and primary need not match current index (`routes/interviews.ts`). No complete lifecycle; process loss leaves workflow dependent on client sequencing. | Persisted state machine, decision lineage, atomic advancement and recovery jobs. |
| High | Nullable sequence permits multiple nulls; string status/kind/difficulty unrestricted; self-parent FK does not ensure same interview or prevent cycles (`schema.prisma`, tracking SQL). No score/rubric consistency DB checks. | Audited additive constraints, explicit ordinals/lineage and owner/state invariants. |
| High | Resume text and answers enter prompts; resume prompt lacks explicit untrusted-instruction rule. Structured JSON is not factual validation (`resume_analyzer.py`, other AI services). | Grounding evidence, adversarial fixtures, no model tool authority, sanitized display and bounded context. |
| High | Resume/question calls omit explicit `store=False`, while evaluator/follow-up set it (`app/services/*`). Actual provider retention and SDK semantics UNVERIFIED. | Explicit provider retention policy/configuration, data minimization and contract review before private data use. |
| High | Sensitive data retention, consent, encryption/access policy and deletion flows absent (schema/routes). Generic logging records provider error bodies and exceptions (`ai-client.ts`, Python APIs); health exposes DB errors and user counts. | Redaction, private diagnostics, consent/retention workflow and audited access. |
| Medium | Per-call Node deadline 120 s vs Python 30 s provider timeout; prepare chains calls, no durable retries/circuit breaker/cancel propagation (`ai-client.ts`, services). Model ID hardcoded. Settings/provider clients initialize at import. | Shared deadline budget, configurable provider adapter, durable jobs and admission control. |
| Medium | Exact duplicate protection only; fixed role heuristics and generic technical rubric can produce poor behavioral/project evaluation (`question_generator.py`, planner, evaluator). | Format-specific rubrics, grounding and human calibration. |
| Medium | Start is allowed before preparation; no completion write despite completedAt field. Existing atomic first-question insert and answer conditional update are useful but not a complete concurrency design (`routes/interviews.ts`). | Explicit READY prerequisite and lifecycle invariants while preserving useful transaction patterns. |
| Medium | Migration adds unique index with explicit duplicate warning; actual applied migrations and client/schema synchronization not established (tracking migration). No backups/deployment recovery evidence. | Read-only preflight later, disposable DB migration tests and reviewed rollout; never assume local DB safe to migrate. |

## Verification performed

Executed from existing environments, without installs, migration, provider calls or output generation:

- `backend`: `.\node_modules\.bin\tsc.cmd --noEmit` — exit 0, no compiler diagnostics.
- `ai-service`: `.\.venv\Scripts\python.exe -B -m unittest discover -s tests -v` — exit 0, all 5 adaptive tests passed (strong advance, partial probe, weak clarification, cap and inconsistent total).
- Source inventory, Git status/diff and migration review verified the evidence above. Bytecode disabled for Python; TypeScript emit disabled.
- Documentation validation passed: five nonempty deliverables, valid local links, balanced fenced blocks, all 16 requirement IDs represented in specification and roadmap, and M0–M9 present. This is a structural coverage check, not proof of implementation.
- Final Git status retained the initial implementation changes and added only the five requested documentation files. `git diff --check` reported pre-existing trailing whitespace at `backend/prisma/schema.prisma:44` and `:51`; these lines were preserved, so that check is not clean.

Not run: live API flow, provider/model availability, database connectivity/applied schema, migration execution, frontend/media/sandbox tests, dependency vulnerability scan or performance benchmark. The five tests cover selected deterministic branches only; no blank-improvement, threshold-boundary or HTTP/concurrency coverage exists. Runtime success of the otherwise source-verified AI workflow remains UNVERIFIED. No implementation blocker prevents documentation; production readiness depends on the roadmap gates.


TASK 006 subsequently implements the authenticated browser text experience, owner history and durable repeat/rephrase dialogue. See [WEB_APP](../WEB_APP.md) and [TESTING](../TESTING.md); browser/media absence statements above describe the original audit only.

The following grounded-preparation TASK 6 adds `backend/src/preparation/{routes,contracts,worker}.ts`, three preparation models and the `20261101000100_grounded_preparation` migration; bounded extraction in `ai-service/app/services/pdf_{extractor,worker}.py`; JD/source-aware schemas/services; `backend/src/interviews/evidence.ts`; and `frontend/src/{Preparation,Reports}.tsx`. These extend the original pipeline and engine. Current contracts, provenance limits, retention choices and evidence are in [GROUNDED_PREPARATION](../GROUNDED_PREPARATION.md) and [TESTING](../TESTING.md); the original audit tables remain historical.
