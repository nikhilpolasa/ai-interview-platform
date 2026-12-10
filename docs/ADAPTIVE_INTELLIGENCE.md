# Phase 2A: adaptive text intelligence

Implementation checkpoint: 7 November 2026. This is an explicitly opted-in increment, not a replacement engine or evidence of calibrated model accuracy. [Modes](INTERVIEW_MODES.md) defines category policy; [workflow](INTERVIEW_WORKFLOW.md) defines ownership, receipts, leases and recovery; [testing](TESTING.md) records executed results.

## Audit before changes

- `backend/src/interviews/{service,worker,routes}.ts` already persisted answers before asynchronous evaluation, ordered events, row-locked commands, idempotency receipts, epoch-fenced leased jobs and immutable summaries. Pauses/resumes retained the blueprint/current question. These mechanisms remain authoritative.
- `dialogue.ts` already bounded attributed memory to six accepted answers / 6,000 serialized characters and reviewed sources to 12,000 characters / 48 entries. It required exact evidence quotes, real turn IDs, source references and round-specific versioned assessments. `modes.ts` pinned six modes, topics and fixed difficulty. Python schemas/contracts independently validated the private API.
- Advancement previously used the legacy score policy (high score advances, low score clarifies, otherwise probes), with a root follow-up cap but no Practice feedback/retry phase or difficulty adaptation. Active Full Mock snapshots exposed saved evaluations. Existing SQL/coding guards rejected known fabricated execution assertions; neither execution capability is enabled.
- The browser already restored durable state, polled jobs, handled conflict/retry and supported artifacts/voice. This increment extends that room/setup. Optional resume/JD preparation and historical reports remain unchanged.

## Opt-in and compatibility

The existing authenticated, CSRF-protected command endpoint accepts additional `prepare.payload` fields:

```json
{"dialogueMode":"professional","mode":"SQL_ONLY","intelligenceMode":"adaptive-v2","coachingEnabled":true,"adaptiveDifficulty":true}
```

Include normal experience/count/topic/duration fields described in INTERVIEW_MODES. No new endpoint is introduced. Omitted `intelligenceMode` retains previous behavior; coaching/difficulty switches without it reject. Unknown versions reject. Full Mock cannot set coaching true. Other modes default coaching true when opted in; candidates may disable it. The setup checkbox defaults off.

PREPARE pins server-created `blueprint.intelligence = {version:"adaptive-text-v2",coaching,adaptiveDifficulty}` in existing job/blueprint JSON. Provider output cannot override policy. Private dialogue requests add optional strict `interaction_policy` with this version, `coaching_allowed`, and `single_question:true`; `dialogue-language-v1` remains compatible. Saved context hashes include the policy. Update Express, worker, Python contracts and frontend together before admitting new-policy sessions. Old sessions are not retroactively upgraded.

**No schema change, migration, backfill or development-data operation is required.** REVIEW uses the existing string workflow phase; retries reuse GENERATE and advancement uses ADVANCE. Historical evaluations/reports retain original versions. An old client cannot handle REVIEW and must not opt in. Rollback should stop new opt-ins and drain/recover opted-in sessions with compatible worker/UI rather than rewrite their blueprints.

## Evidence interpretation and deterministic progression

`backend/src/interviews/intelligence.ts` derives a versioned, explicitly advisory interpretation from validated persisted scores and assessment uncertainty:

| Interpretation | Rule | Default next action |
| --- | --- | --- |
| UNCLEAR | Clarity zero, or HIGH uncertainty with AMBIGUOUS_SCOPE/LIMITED_DETAIL | Clarify saved answer evidence |
| CORRECT | Total at least 8, round accuracy at least 3, reasoning at least 1, uncertainty below HIGH | Advance |
| INCORRECT | Total at most 4 and round accuracy at most 1, after unclear handling | Clarify the evidenced gap |
| PARTIAL | Remaining validated evaluations | Targeted follow-up |
| UNANSWERED | Explicit skipped question | Advance without a score |

Labels summarize rubric support; they do not verify factual correctness, historical behavior, competence or hiring suitability. Dimension keys remain shared transport keys with distinct technical, behavioral, project, SQL, coding and design anchors. HIGH uncertainty about unexecuted coding cannot yield CORRECT from a high score alone. Blank HTTP answers reject rather than receiving fabricated evaluations. Provider failure leaves a saved answer recoverable, not UNANSWERED.

Probe focus is the first nonblank improvement with its validated exact answer quote and dimension. Missing focus, root cap exhaustion, or less than 60 response seconds remaining advances instead of probing. Both services validate permitted category/topic/difficulty and structure; provider language cannot select transitions. Root follow-ups, clarifications and explicit retries share the existing 0–2 child-question budget.

Next primary difficulty derives from the selected baseline plus at most one level: last unassisted same-section interpretation CORRECT raises one, INCORRECT lowers one, otherwise baseline. Easy/hard clamp; disabling adaptation keeps baseline. This is not a psychometric ability estimator. New primaries rotate selected topics; probes preserve current topic/difficulty. Primary quotas bound coverage, so every topic is not guaranteed. Interactive catalogs retain their one-primary-per-round limit. Resume reads saved policy/questions, never client-supplied scope.

## Coaching and assessment separation

With coaching enabled, EVALUATING commits the evaluation and `interviewer.feedback` event, then enters REVIEW instead of automatically advancing. REVIEW keeps the active response timer stopped. Pause and resume preserve the review state and elapsed response time. The UI labels interpretations as advisory, displays saved feedback and offers these commands:

- `hint {questionId}`: one persisted category-specific reasoning scaffold per root, before answering or during REVIEW. Static server policy, not a provider-generated solution; no evaluation or advancement.
- `retry_answer {questionId}`: only from REVIEW, within the shared root budget. Creates a child question with the same prompt and explicit RETRY_ANSWER provenance. Previous answers/evaluations remain. Code/design use the existing workspace and require an explicitly submitted artifact revision under existing rules.
- `continue {questionId}`: only from REVIEW; queues normal ADVANCE.

Commands use authenticated owner checks, row locks, If-Match, Idempotency-Key and receipts. Concurrent replay cannot create extra hint events/progression. Foreign question IDs and invalid phases/policies reject. Reading, hints and retries do not reset duration. Assisted answers are marked in interpretation/report evidence and excluded from difficulty adjustment. Practice aggregation includes every scored attempt and discloses assisted practice, not independent assessment or measured improvement. A later hint cannot retroactively alter a saved evaluation; subsequent evaluations are marked assisted.

Opted-in Full Mock has no hint/retry/review controls or immediate educational feedback. Active/paused snapshots redact score, feedback, evaluation and decision; terminal reports expose results. Live events do not emit evaluation content for this policy. Existing bounded rephrasing is instructed not to reveal answers. This redaction does not silently alter legacy plans.

## Language, context and recovery

`dialogue.ts` and Python `dialogue_contract.py` require exactly one question mark for this policy, preserve strict fields/grounding, and reject normalized token duplicates or high-overlap questions. Normalization ignores numeric-only variations and joins intra-word hyphens. Express compares all persisted questions; provider requests retain the bounded recent 20-question excerpt. Explicit candidate-requested retries intentionally repeat prompts with separate provenance. Existing answer/source budgets and exact-quote checks remain. Resume/JD/answers remain untrusted content under server-owned instructions.

This syntactic guard does not prove one semantic task, detect all paraphrases, guarantee relevance or prevent every subtle hint. It can reject legitimate similar questions. Independent human/provider review remains necessary. No unapproved seed bank is injected into runtime. Malformed/repetitive/unavailable output fails recoverably without fabricated questions/evaluations/evidence. Existing automatic job attempts remain capped at three; new-policy manual retries are also capped at two per logical step and six per session, with saved `job.manual_retry` events. This bounds application job retries, not undocumented internal provider billing behavior.

Voice retains the authoritative answer path: browser/gateway only accept speech in AWAITING_ANSWER, so REVIEW is not a second answer channel. No media protocol, runner policy, VM setting or Task 13 source changed. SQL remains discussion-only; candidate execution remains UNAVAILABLE.

## Verification and remaining gates

New offline coverage: `backend/tests/intelligence-contracts.test.cjs`, `backend/tests/intelligence.test.cjs`, `ai-service/tests/test_intelligence.py`, existing browser journeys and setup/room component tests. `node tests/run-integration.cjs --intelligence-only` provisions guarded disposable PostgreSQL and validates captures against actual Pydantic schemas. Never invoke database suites directly with application credentials. TESTING records final results.

Human review should compare every six-mode PHASE1_QUALITY_REVIEW case against an opted-in answer/probe: focus quote, missing reasoning, Full Mock answer disclosure, topic continuity, uncertainty and rubric separation. Include ambiguous/hostile answers, assisted retries, pause/resume and reports. Independent reviews, live outputs, calibrated thresholds, fairness, accessibility and production latency remain unverified. The existing provider diagnostic is separately opt-in and does not exercise a complete adaptive-v2 browser/provider session. No paid or real Gemini calls occurred. Privacy/erasure, TLS, monitoring, human calibration and sandbox qualification gates remain open.
