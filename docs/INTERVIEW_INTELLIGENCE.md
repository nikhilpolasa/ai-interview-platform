# Professional text dialogue and evaluation quality

TASK 8 extension: [VOICE](VOICE.md) streams speech around these same committed dialogue intents and answer commands. It adds no provider-controlled interview policy and makes no new calibration/semantic accuracy claim. The final paragraph's voice scope is the TASK 7 baseline; TASK 8 implementation and remaining release gates are documented separately.

TASK 7, 1 November 2026. This extends [workflow](INTERVIEW_WORKFLOW.md), [grounded preparation](GROUNDED_PREPARATION.md) and [web app](WEB_APP.md). Existing authentication, immutable input versions, reports, leases and command receipts remain authoritative. No migration or dependency was required.

## Policy and compatibility

New browser preparations send `prepare.payload.dialogueMode: "professional"`. Omission preserves the previous API behavior. Express removes provider-supplied dialogue policy and pins `professional-text-v1`, `dialogue-language-v1`, `round-anchors-v2` and `round-evaluation-v2` in the prepared blueprint. Existing sessions and historical reports are not upgraded or rewritten. Resume/JD source snapshots stay immutable.

`backend/src/interviews/dialogue.ts` owns deterministic introductions, neutral acknowledgments, section/within-section transitions and closing. These messages state configured scope, actual saved answers and actual completion counts. They make no observation or hiring claim. Events carry intent, origin and version; quoted acknowledgments reference actual `answer.accepted` events. Question events retain source references, context digest, memory counts and answer-turn IDs. Ordered sequence allocation and atomic job completion remain in the existing worker transaction.

## Intents and allowed operations

| Intent | Authority and allowed phase |
| --- | --- |
| INTRODUCE / TRANSITION | Server policy on start / committed primary question installation |
| PRIMARY | Generation job; next configured primary and section only |
| ACKNOWLEDGE | Server policy before a probe, quoting the preceding saved answer |
| FOLLOW_UP / CLARIFY_ANSWER | Advance job after persisted evaluation and validated adaptive decision; existing root follow-up quota applies |
| REPHRASE / EXPLAIN_QUESTION | Existing REPHRASE job while awaiting the same question; never changes scoring target, difficulty or quota |
| CLOSE | Server terminal completion/cancellation policy using persisted counts |

The new owner-scoped command is `{type:"clarify",payload:{questionId,request?}}`; request is trimmed, 1–250 characters when supplied. It shares the two-request per-question budget with rephrase. The browser currently submits the default scope-clarification request; the API also accepts a specific request. It uses the same Idempotency-Key, If-Match, CSRF, verified-session and receipt contracts as other commands. Repeat retains its separate cap of three. Pause, finish, skip, cancel and retry retain their previous state transitions and fencing. No browser evaluation or invented transcript is added.

The private `/interview/dialogue-turn` accepts a controller-selected intent, round, role, section, current question, coverage, remaining response time and bounded context. It returns only contract version, intent, question fields, source refs and exact focus dimension/quote. Express and Python reject unknown output fields, mismatched intent/version/focus, unknown source refs, changed probe topic, duplicates, missing reviewed project names in project primaries, overlong language and known answer/hiring canaries. Failure follows existing bounded retries then recoverable job failure; no partial question/dialogue commits. Accepted answer text survives evaluation failure.

## Memory and grounding bounds

- At most six most recent saved answers, each with actual answer event ID, question excerpt ≤220 characters and answer excerpt ≤550; serialized item budget ≤6,000 characters, dropping oldest entries as necessary.
- At most 48 reviewed source references, each text ≤300 Unicode characters, serialized source array ≤12,000 characters. Contacts are excluded by existing compact grounding. Omitted answers and truncated excerpts are explicit.
- Previous question history is capped at 20; topics at eight per section and named reviewed projects at three. Existing role, answer, blueprint, document and request limits still apply.
- Section goals, asked counts and remaining response seconds help wording; the server owns actual timing, quotas and progression. Below 90 seconds the prompt requests a concise single-purpose question.

TECHNICAL, PROJECT and BEHAVIORAL behavior is selected from server-owned section names. Project prompts distinguish reviewed candidate claims from demonstrated reasoning; behavioral prompts request examples without assuming they occurred. Every resume, JD, answer, memory and clarification is labeled untrusted data. Structural/source checks and exact quotes constrain injection but cannot prove semantic relevance or truth. No automatic competence, honesty, confidence or personality inference is authorized. Live semantic quality requires human review.

## Evaluation and reports

Private `/interview/evaluate-conversation` requires pinned rubric/prompt versions and round. `ai-service/app/services/rubrics.py` defines integer anchors for every point: accuracy/consistency 0–4, coverage 0–3, reasoning 0–2, clarity 0–1. Partial answers receive partial credit; uncertainty is not itself penalized for clarity. Behavioral consistency means internal example consistency, not historical truth; project engineering consistency does not verify employment or authorship.

The result preserves existing exact answer-quote annotations and sum validation, with `assessment` round, versions, uncertainty LOW/MEDIUM/HIGH and bounded reason codes. Unsupported quotes, missing annotations, changed versions/round or inconsistent totals fail before persistence. Quotes establish traceability, not that the interpretation is correct. Important feedback still links actual question/answer/evaluation turns; report aggregation and skipped/unanswered handling remain as documented in grounded preparation.

Professional sessions receive evidence-linked snapshots even without resume/JD binding. Reports pin assessment versions and per-answer uncertainty; the browser uses round-specific dimension labels. Optional metadata preserves old report rendering. Terminal snapshots remain immutable and are never rescored implicitly. Scores are advisory practice feedback, never objective hiring decisions.

## Benchmark and human review

`ai-service/benchmarks/cases-v1.json` contains 120 synthetic cases across 20 scenario groups (48 technical, 36 project, 36 behavioral), with strong, partial, weak, ambiguous, injection and paraphrase variants. Variants are correlated, not 120 independent observations. Expectations are explicitly author-proposed, not human-reviewed. `build_cases.py` reproduces the dataset; deliberate changes must create a new version and invalidate stale reviews by hash.

Run offline from `ai-service`:

```powershell
.\.venv\Scripts\python.exe -B benchmarks/run.py --fixture --output benchmarks/results/deterministic-v1.json
.\.venv\Scripts\python.exe -B benchmarks/run.py --predictions captured-predictions.json --reviews reviewed-ledger.jsonl --output reviewed-results.json
```

There is no live-provider mode. Captured predictions must cover every case exactly once with the case hash; see `fixture_prediction` in `run.py` for the contract. Keep any future real candidate content out of committed fixtures and use approved, minimized captures. The comparator reports malformed evaluations/follow-ups, adaptive-action inconsistency, known unsupported follow-up canaries, dimension distance to proposed anchor ranges, human agreement when reviewed references exist and output-grounding errors only when exact prediction hashes were reviewed.

Human reviewers independently score all four dimensions and record grounding errors and substantive rationale. Use `review.py --ledger <controlled-path> --case <id> --reviewer <independent-id> --scores <JSON> --rationale <text> --attest-human`; `--grounding-error` is repeatable. Reference reviews omit `--prediction-hash`; output reviews must include `digest(prediction)` from the benchmark module. Two agreeing independent reviewers resolve a case; disagreement requires a third independent reviewer with `--adjudicate`. Repeated votes, stale case hashes, output/reference mixing and ledger tampering are tested. The ledger uses an exclusive lock, fsync and hash chaining; it is an offline operational tool, not a new browser administrator role. Reviewer identity and independence require external access control and oversight. Hash chaining detects edits but is not an externally anchored immutable audit store. Review results never mutate historical reports; approved rubric changes require a new version and regression comparison.

Executed fixture baseline: 120 valid evaluations, zero invalid follow-up contracts/actions or known canary flags, eight of eight adversarial contract corruptions rejected. Proposed-range distance is zero by construction. Human-reviewed cases: **0**; human agreement and grounding-error rates: **unavailable**, not zero. This verifies the harness and guards, not model accuracy, naturalness, fairness or calibration. A reviewed model benchmark is a release gate.

## Release gates and next work

Before production: independent benchmark review and permitted provider comparison; semantic grounding/follow-up review; privacy/retention/export/deletion and subprocessor review; TLS, cookie/proxy and production mail verification; operational queue/latency/cost monitoring, alerts, backup/restore and load drills; manual keyboard and screen-reader audits. Automated Chromium/axe checks do not replace human accessibility assessment. Voice streaming, interruption and camera consent/processing remain future product scope. Intent and event provenance provide media-independent extension points; no live media was implemented.
