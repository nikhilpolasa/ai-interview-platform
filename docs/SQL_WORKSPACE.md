# Phase 3A: interactive browser SQL

7 November 2026. Extends the durable interview engine, not Task 13. SQL executes genuinely using MIT-licensed `sql.js` **1.15.2**, pinned in frontend package/lock files (one dependency, no runtime dependencies). The prior frontend had React/Vite/Zod and no SQL engine. Selection used the [upstream SQLite WASM API](https://sql.js.org/documentation/global.html); engine bytes ship locally, without a CDN or paid service. PostgreSQL remains application persistence only; no candidate SQL is sent to it or to the application/AI process for execution.

## Audit and scope

Before this change, `interviews/modes.ts` and private Python contracts supported scoped SQL discussion, `dialogue.ts` supported versioned SQL reasoning assessments, and `service.ts` / `worker.ts` supplied durable receipts/jobs/events/recovery. `exercises/{catalog,workspace,artifacts}.ts` supported coding/design only; their execution remained unavailable. `Room.tsx` supplied authenticated polling, text/voice answers and final reports. There was no SQL editor, database or query runner. These existing paths remain compatible.

New sessions may explicitly set `prepare.payload.sqlWorkspace:true` only for SQL_ONLY or CUSTOM containing SQL, with professional dialogue. The setup checkbox is off by default and selects one primary per category. The server requires exactly one SQL primary across sections: this slice offers one frozen task with bounded follow-ups/retries, not repeated copies as multiple primaries. Other categories retain existing allocation and restrictions. Existing discussion sessions, Full Mock, other presets and historical reports are not converted. Resume/JD remain optional. Adaptive-v2 is separately optional.

PREPARE pins `blueprint.sqlWorkspace:'sqlite-practice-v1'` from server job input. SQL primary creation selects a deterministic, versioned public problem for the allowed topic/difficulty, and atomically freezes it in the existing `question.ready.sqlProblem`. Probes/retries retain that root snapshot and topic. Reviewed role/source context and saved reasoning continue through existing dialogue/evaluation contracts; no second interview engine or new AI endpoint.

## Problems and execution

`backend/src/exercises/sql.ts` owns three task families: unmatched-customer order counts (joins), qualifying totals (aggregation, query optimization or transaction-discussion topics), and partitioned order ranking (window functions). Each has schema, sample inserts, constraints/expected behavior, starter, selected difficulty, three public validation fixtures and SHA-256 fingerprint. Fixtures include empty tables, NULL amounts, duplicate names, ties and unmatched rows. Selected transaction topics still require a read-only query and reasoning: this workspace does not execute transaction commands. Difficulty metadata is not a calibrated difficulty claim; broader topic/level-specific catalogs remain future work.

`SqlWorkspace.tsx` renders the task/schema/sample inserts, accessible query editor, Run Query, Save SQL draft, Reset SQL workspace, Stop query, tabular results, errors/status/duration and saved attempts. Submit Solution uses the room's normal answer command with an explanation. Reset saves the starter as a new revision and clears transient results; history is retained. Every fixture/run starts a newly seeded in-memory database regardless of reset. Refresh restores saved drafts and attempt summaries; unsaved text is additionally retained in sessionStorage. Old displayed result tables are transient, not claimed durable evidence.

`frontend/src/sql-execution.ts` sends only synthetic fixtures, query and local engine bytes through a private MessageChannel into `/sql-runner.html`. Its `sandbox="allow-scripts"` omits allow-same-origin, forms, navigation and popups. The opaque-origin iframe cannot read parent state/cookies. Its CSP denies network and external resources; only trusted inline bootstrap, blob workers and WASM compilation are permitted. A disposable worker loads the trusted engine source with supplied WASM bytes; candidate query text is message data, never JavaScript interpolation/eval. There are no UDFs, runtime imports, real database files, credentials or host mounts.

Execution controls:

- One SELECT/WITH statement; 3,000 characters. A conservative lexical admission check rejects write/management/attachment/extension commands and blob amplification; SQLite query_only is also enabled. These syntax controls are defense in depth, not a general SQL parser or sandbox proof.
- SQLite hard_heap_limit verified at 16 MiB, in-memory temp storage, 1,024-page database limit. These bound SQLite allocations/storage, **not total browser/OS/WASM memory**; browsers offer no portable per-worker OS memory quota.
- Per fixture at most 100 result rows, 16 columns, 2,000 characters per cell and 16,000 serialized row characters. Binary/blob outputs reject. Output exhaustion is a failure, not a silently truncated pass.
- 1,500 ms total query/three-fixture budget measured by the independent iframe controller. It terminates the worker on timeout and rejects late results by elapsed time. Initialization has an 8-second ceiling; the outer page has an 11-second fallback. Cancellation/navigation also disposes the execution environment. A stalled browser/OS cannot provide real-time scheduling guarantees: late results fail closed and no production latency guarantee is claimed.
- Fresh databases and workers per run; statements/databases close after each case. Read-only fixtures cannot be permanently mutated. Browser-run worker/process security is distinct from a qualified server sandbox; Task 13 remains unavailable.

SELECT, joins, GROUP BY/HAVING, nested SELECTs, CTEs and window functions are executed by SQLite, not recognized by a mock evaluator. Public result checking uses typed unordered row multisets; duplicate multiplicity and NULL matter, column count matters, aliases/order do not. All cases/expected rows are visible to candidates. No hidden-test confidentiality or hiring-grade verification is claimed.

## Durable contracts and evidence

Existing cookie authentication, verified-account eligibility, CSRF/Origin controls, owner-scoped row locks, If-Match and Idempotency-Key apply unchanged.

| Contract | Behavior |
| --- | --- |
| GET `/api/interviews/:id/sql-workspace` | Owner-only frozen problem, current/root IDs, latest saved query/revision and up to 30 attempts; disabled outside opted-in SQL. |
| `save_sql {questionId,baseRevision,query}` | Active unanswered current SQL turn only; optimistic revision, max 50 root revisions, query hash and immutable ordered `sql.saved` event. |
| `sql_attempt {questionId,sqlRevisionId,result}` | Current root-owned saved revision required; max 30 attempts/root. Strict bounded summary: status, durationMs, matched, total=3, engine=`sql.js-1.15.2`. |
| `answer {questionId,sqlRevisionId,answer}` | 1–800 character explanation plus selected owned/root-matching query, task and schema canonicalized server-side. Existing EVALUATE/ADVANCE, feedback/review and report pipeline. |

Client results are always stamped `BROWSER_REPORTED_UNTRUSTED`, `authoritative:false`, even if the client reports all cases passing. Extra authority fields reject. No client pass/fail count changes server scores, progression or difficulty; AI evaluates query reasoning independently and cannot claim server execution. SQL attempts are optional and never required as proof of correctness. The canonical answer explicitly states execution is not server verified. Submitted answer events reference the exact revision, problem snapshot and attempt event IDs. Reports freeze query and execution observations with these links and show their provenance. Cross-account/session/root revision substitution, stale saves, malformed results and writes after completion reject.

No Prisma/schema/migration changes, backfill or development-data operations. New JSON fields/events reuse existing persistence and immutable summary infrastructure. Roll out API/worker/UI together before opting in; old clients cannot submit the required SQL revision. Rollback should stop new opt-ins and retain compatible workers/UI for active sessions. Do not rewrite historical snapshots.

## Verification and open gates

Commands/results are recorded in TESTING. `node --test tests/sql-browser.test.cjs` from backend runs actual synthetic SQL in Chromium against local Vite assets, without a database or provider. The full guarded disposable PostgreSQL suite verifies ownership/revision/provenance/report invariants. The authenticated browser journey covers configure -> execute/error -> reset -> pause/reload -> submit -> adaptive probe -> evidence report. AI/mail/speech responses remain deterministic substitutes; SQLite execution is real. Room workflow versions advance from server receipts and snapshots; pending command keys are persisted before network requests so navigation can recover ambiguous acknowledgements without a redundant snapshot request.

Remaining gates: human-reviewed problem/rubric quality, live AI semantic follow-ups, manual assistive-technology review, Firefox/WebKit/device coverage, production CSP/TLS deployment, stress testing and privacy/erasure operations. Browser observations can be forged and are not authoritative assessment evidence. No live Gemini calls, paid service, Task 13 changes, arbitrary server execution, deployment or commit is part of Phase 3A.
