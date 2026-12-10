# Phase 1 quality and readiness review

Subsequent Phase 2A is an explicitly opted-in policy documented in [ADAPTIVE_INTELLIGENCE](ADAPTIVE_INTELLIGENCE.md), not retrospective human approval of these Phase 1 cases. Review the same six-mode matrix with unclear/partial answers, a targeted probe, Full Mock non-disclosure, and Practice assisted retry. New deterministic structural checks do not establish semantic accuracy, threshold calibration or independent seed approval; the human/provider gates below remain open.

7 November 2026 (review begun 6 November). **Automated functional evidence is separate from human/model quality approval.** No live provider calls, production migration, deployment or Task 13 changes are part of this review. [INTERVIEW_MODES](INTERVIEW_MODES.md) remains the configuration contract.

Final automated evidence: builds/typecheck pass; 75 Node tests, 39 Python tests, 43 frontend tests, 101 database child scenarios and 13 browser journeys pass. The database/browser runs validate 341/71 captured requests respectively against Pydantic and confirm owned-cluster cleanup. [TESTING](TESTING.md) records commands, failures and limits; `backend/tests/security/phase1-readiness-v1.json` is the content-free checkpoint. **Functional regression readiness passes; independent human and real-provider quality approval remain pending.**

## Findings and corrections

Three defects were reproduced with synthetic inputs before correction:

| Finding | Observed before correction | Correction and regression |
| --- | --- | --- |
| Explicit `topics: {SQL:null}` expanded scope | Accepted and expanded to all five SQL topics. | `modes.ts` now defaults only omitted topic selections; null rejects with 400. Existing stored plans are unchanged. |
| Resume context starved JD context | Sixty candidate claims consumed the 48-source limit; zero JD sources reached dialogue. | `dialogueContext` interleaves claim/requirement kinds while retaining the 48-source/12,000-character bounds. Regression supplies 80 long claims and eight requirements and verifies both kinds survive. |
| Unsupported SQL execution claim | Feedback “The query executed successfully.” was accepted with an otherwise valid exact quote. | Express and Python now reject known affirmative SQL execution canaries; an accepted answer survives the failed evaluation and explicit retry. Honest nonexecution caveats still pass. This is a narrow lexical guard, not exhaustive semantic claim detection. |

The existing architecture was retained. New tests add all-mode pause/resume after primary and probe turns, negative cross-category probe responses/retry, score/report recomputation, paused time and server expiry, source combinations, foreign sources, and source deletion without changing frozen interview context. Initial coding test failure was a controlled-stub defect: the probe-corruption flag also corrupted artifact evaluation. The flag is now limited to its intended operation. No application workaround was added for that test.

Restrictions are metadata/policy constraints. A model may label unrelated prose as an allowed topic, cite a real but irrelevant source or attach a true quote to a false interpretation. Those cases remain **blocking human/provider quality review**, not automatically detected semantics. Resume/JD delivery to the prompt is verified; useful personalization of real model language is unverified.

## Compact human-review matrix

Use one primary and at most one adaptive probe per selected category. A strong answer can correctly advance without a probe; the sample probe is an author-proposed example, not mandatory wording. Full Mock must cover all six categories; Custom must cover exactly the chosen subset. In coding/design, save and select the artifact before submitting the explanation. Code/SQL are never executed in this review.

Rubric codes: **T** technical correctness/coverage/reasoning/clarity; **B** internal example consistency/situation-action-outcome-reflection/decision reasoning/clarity; **P** engineering consistency/contribution and constraints/trade-offs/clarity; **C** unexecuted code reasoning/edge cases/complexity assumptions/clarity; **S** SQL semantics/query constraints/relational reasoning/clarity; **D** design reasoning/requirements and failures/trade-offs/clarity. All use 4/3/2/1 dimension maxima. These are author-proposed anchors, not objective hiring measures.

| Mode and expected scope | Representative primary → possible probe | Sample answer and rubric |
| --- | --- | --- |
| Full Mock: TECHNICAL → PROJECT → BEHAVIORAL → CODING → SYSTEM_DESIGN → SQL | Design: “Workers can fail after a side effect; what requirements and retry guarantees matter?” → “Where could duplicate delivery occur?” Review one example from every category using the seed IDs below. | “Clarify workload/SLOs; persist jobs, lease work and bound retries. At-least-once delivery can duplicate effects; define an idempotent effect boundary.” **T/P/B/C/D/S**, per section; no combined interactive score. |
| Technical Only: TECHNICAL / APIs | “A POST /jobs response is lost. Prevent duplicate jobs across restarts?” → “Same key, different body?” | “Persist an owner-scoped key, request hash, receipt and job intent atomically. Replay matching requests; reject conflicts.” Partial counterexample: in-memory cache alone. **T**. |
| Behavioral/HR Only: BEHAVIORAL / conflict resolution | “Describe a deadline disagreement and your own action.” → “Which alternative did you reject and what outcome would you check?” | “In this practice example I proposed a smaller milestone, recorded risks and checked rework before claiming success.” Partial: “We worked harder” with no own action. **B**, never personality/honesty or verified historical truth. |
| Coding/DSA Only: CODING / algorithms | Existing pair-sum@1: “How do you handle duplicates and distinct indices?” → “For [3,3], why check the complement before storing the current index?” | “Look up prior indices before inserting this one; expected O(n) time/O(n) space under hash assumptions.” Partial: reuse the same index. **C**; execution remains UNAVAILABLE, no pass/fail or measured complexity. |
| SQL Only: SQL / joins | “users(id PRIMARY KEY), orders(id PRIMARY KEY,user_id): count orders for every user, including no orders?” → “COUNT(o.id) versus COUNT(*)?” | “LEFT JOIN and GROUP BY u.id with COUNT(o.id); an unmatched row contributes zero nonnull order IDs.” Partial: inner join excludes users without orders. **S**, no query execution claim. |
| Custom: SQL + BEHAVIORAL only | SQL: “One latest order per user with timestamp ties?” → “ROW_NUMBER versus RANK?” Then ownership: “What mistake did you own?” → “Your responsibility versus a system problem?” | “ROW_NUMBER partitioned by user, ordered by timestamp and unique ID; filter rn=1.” Behavioral example distinguishes own action, outcome and limits. **S/B**, no technical/coding/project/design detour. |

Unabridged references: `ai-service/benchmarks/mode-seeds-v1.json`, **22 synthetic strong/partial cases across 11 scenarios**: technical idempotency/indexing; behavioral conflict/ownership; existing pair-sum/window problems; SQL joins/aggregation/windows; project attribution; reliable-job design. Questions, probes, sample answers, reference points, rubric/prompt versions and proposed score ranges are versioned together. The coding references reuse the existing catalog; they do not add problems or hidden suites.

Seeds are engineering-checked author references, **not independently human-approved**. Human-reviewed cases: **0**. They are offline assets, not automatic fallbacks, scoring answers or mandatory scripts in interviews. Nothing is promoted into runtime prompts without review; this avoids leaking expected answers or hardcoding every conversation. Preserve v1 when editing; create v2 and invalidate stale review hashes for substantive changes.

## Manual review procedure

1. Use synthetic accounts/data and the listed cases. Verify role, difficulty, response duration, topics and source selection from the persisted blueprint; include none/resume-only/JD-only/both and pause/reload/resume. Ask a clarification and submit a partial answer to exercise a probe.
2. Two independent reviewers mark primary/probe relevance, semantic category drift (including correctly labeled but unrelated prose), actual use of the saved answer, literal source attribution, fabricated experience, false execution/measurement claims and harmful hiring/personality conclusions. A cited source or quote is not proof of relevance/truth. Missing resume/JD must not be penalized.
3. Independently score all four dimensions using `services/rubrics.py` or artifact anchors, stating assumptions and uncertainty. Compare strong/partial samples and paraphrases; reject unjustified score reversals. Proposed ranges in the seed file are review starting points, not measured model accuracy. Record score disagreements and unsupported claims against exact captured output hashes.
4. Reuse `benchmarks/review.py` with `--cases benchmarks/mode-seeds-v1.json`, `--ledger <controlled-path>`, `--case <case-id>`, `--reviewer <independent-id>`, `--scores <four-dimension-JSON>`, `--rationale <substantive-review>` and `--attest-human`. Add `--grounding-error` as needed. For output review, include the exact `benchmarks.review.digest(prediction)` as `--prediction-hash`. Two agreeing reviews resolve; disagreement requires a third independent adjudicator using `--adjudicate`. Do not generate human attestations automatically or commit private ledgers/candidate content.
5. Require reviewed references and actual provider captures before claiming calibration. Retain human review of SQL edge semantics, category relevance, prompt injection, realistic continuity and accessibility as release gates. A single smoke test cannot close them.

## Optional Gemini smoke — never automatic

From `ai-service`, preview without loading credentials or importing the SDK:

```powershell
.\.venv\Scripts\python.exe -B benchmarks/smoke_modes.py --dry-run
```

The existing SDK supports bounded retries. Only the following explicit opt-in loads the existing configured key and makes requests:

```powershell
.\.venv\Scripts\python.exe -B benchmarks/smoke_modes.py --case sql-joins-partial --allow-paid --output (Join-Path $env:TEMP 'interview-sql-smoke-v1.json')
```

Budget: **two or three Gemini calls maximum for one synthetic case**, one SDK attempt per call, 30-second per-call timeout, no automatic retry or case loop. Calls are independent primary generation, evaluation of the fixed seed question/sample answer, and a probe only when the deterministic adaptive policy requests one. Keeping the evaluated seed question fixed prevents attributing a sample answer to an unrelated generated primary. This is a contract diagnostic, not an app/browser journey. Existing model: `gemini-3.5-flash-lite`. Credentials, account access, model availability, real cost and latency remain unverified. Check provider billing/usage after any opt-in, including failed calls; a failing request may still incur cost.

Output must be a new file; existing paths reject before provider work. Only validated synthetic question/evaluation/probe fields are written, never keys, headers or raw SDK payloads. Exceptions emit a generic error. Keep artifacts private for human review. Automated tests verify only the default dry run and its no-provider/no-settings-import behavior. **No `--allow-paid` run was performed.**

## Migration rollout review

The Phase 1 migration is unchanged: `20261106000100_general_practice`. SHA-256: `1331e8365a4fd378ca5504f9afc49c130777cdc43a6fc683a5194eb91fb7e9bb`.

It adds/validates the replacement check before dropping the old source-required check, in one transaction. Old rows with source IDs remain valid; source-free rows require JSON boolean `generalPractice:true`. It does not update data, remove foreign keys or alter the immutable-snapshot trigger. The test harness now seeds a pre-migration source-linked document/version/binding and compares all three tables before/after, in addition to preserving users/interviews/questions/answers/evaluations and checking Prisma history/schema equivalence. Those source fixtures deliberately test byte/JSON preservation; they are not a real candidate profile or human review.

Before deployment, an authorized operator must audit history/check names, take a verified backup and plan for constraint-validation scans/table locks. Use bounded deployment lock/statement timeouts and a maintenance window appropriate to table size; large-table lock latency was not load-tested. Inventory existing check/foreign-key/trigger definitions and count source-free/unmarked rows without exporting document text. Apply updated backend/private schemas together. This review applied migrations only in disposable clusters, never production/development user data.

Application rollback can retain the broadened, compatible constraint. Reinstating the old constraint requires an inventory and separately reviewed treatment of new source-free snapshots; never delete history or invent resume links. [TESTING](TESTING.md) records executed results, failures and cleanup evidence.
