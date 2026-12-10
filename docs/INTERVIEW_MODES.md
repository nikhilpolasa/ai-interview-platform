# Configurable interview modes — Phase 1

Readiness follow-up, 7 November 2026: [PHASE1_QUALITY_REVIEW](PHASE1_QUALITY_REVIEW.md) provides the six-mode human-review matrix, offline versioned seed references, opt-in bounded Gemini diagnostic and migration rollout review. Reproduced defects in null topic handling, JD context starvation and known false SQL execution claims were corrected with targeted regressions. This does not establish real-provider semantic quality or human calibration. Runtime seed promotion, actual SQL/code execution and Task 13 remain unchanged.

6 November 2026. This extends the existing authenticated durable workflow. Test evidence belongs in [TESTING](TESTING.md). The Task 13 runner and execution boundary are unchanged.

## Repository audit

Initial file discovery covered Express, Prisma/migrations, private FastAPI, React/Vite, preparation, auth/mail, voice, artifacts/reports and test infrastructure. Targeted source/configuration/contracts and architecture/product/workflow documentation were inspected before changes. Dependencies, build output, secrets, unrelated `finstack-*` and logs were excluded. Existing uncommitted source remains authoritative; this was not a production security or provider-quality certification.

| Existing capability | Source evidence and decision |
| --- | --- |
| Verified accounts and owner authorization | `backend/src/app.ts`, `auth/security.ts`, `auth/routes.ts`, `auth/recovery.ts`; reuse cookies, Origin/CSRF and ownership middleware. |
| Durable adaptive interviews | `interviews/service.ts`, `worker.ts`, `routes.ts`; retain row locks, receipts, version/epoch fencing, leased jobs, ordered events and server response-time budgets. |
| Reviewed resume/JD context | `preparation/routes.ts`, `contracts.ts`, `worker.ts`; retain owner/version checks, provenance, immutable snapshots and deletion semantics. Source-free creation originally failed an application guard and a database check. |
| Professional dialogue and evidence scoring | `interviews/dialogue.ts`, `evidence.ts`, `ai-service/app/schemas/dialogue.py`, `services/dialogue_contract.py`, `rubrics.py`; category routing previously relied primarily on section names. SQL had no separate round. |
| Coding/design workspaces | `exercises/catalog.ts`, `artifacts.ts`, `workspace.ts`, `execution.ts`; retain versioned problems, saved code/canvas, root artifact lineage and unexecuted review. |
| Browser and optional voice | `frontend/src/views.tsx`, `Room.tsx`, `Preparation.tsx`, `InteractiveWorkspace.tsx`, `VoicePanel.tsx`, `backend/src/voice/gateway.ts`; extend existing setup and room. Setup previously required pasted context or reviewed sources. |
| Safe regression infrastructure | `backend/tests/run-integration.cjs`, `db-safety.cjs`, `ai-service/tests/contract_reference.py`, Vitest and Chromium suites; reuse disposable PostgreSQL and controlled providers. |

## Configuration and APIs

Authenticated `GET /api/interviews/options` supplies `version`, mode IDs/labels/category sets, category/topic catalog, difficulties and answer modes. Registered before `/:id`, it shares verified-session middleware. The frontend loads this catalog rather than inventing supported values.

| Mode | Categories |
| --- | --- |
| `FULL_MOCK` | TECHNICAL, PROJECT, BEHAVIORAL, CODING, SYSTEM_DESIGN, SQL |
| `TECHNICAL_ONLY` | TECHNICAL |
| `BEHAVIORAL_ONLY` | BEHAVIORAL (behavioral/HR examples and reflection) |
| `CODING_ONLY` | CODING (editor and advisory unexecuted reasoning review) |
| `SQL_ONLY` | SQL (query/relational discussion; no SQL execution) |
| `CUSTOM` | Explicit nonempty subset of the six categories; preserves system-design-only practice. |

Idempotent `POST /api/preparation/interviews` accepts `{jobTitle,generalPractice:true,resumeVersionId?,jdVersionId?,resumeText?}` with `Idempotency-Key`. Role remains 3–120 characters. Reviewed IDs must be owned, confirmed and ready. Resume and JD are independently optional. Pasted text is 50–50,000 characters when supplied and cannot accompany a resume version. Source-free creation skips resume analysis. Pasted text uses the existing analyzer; only literal extracted noncontact claims enter conversational grounding. Unconfirmed model inferences are excluded. No-source sessions use hypothetical role-based scenarios. Existing version-based bodies remain supported.

The existing command endpoint and If-Match/Idempotency-Key protocol accept:

```json
{
  "type": "prepare",
  "payload": {
    "experienceLevel": "junior",
    "dialogueMode": "professional",
    "mode": "SQL_ONLY",
    "difficulty": "medium",
    "durationMinutes": 30,
    "answerMode": "TEXT",
    "primaryQuestions": 3,
    "maxFollowups": 1,
    "topics": {"SQL": ["joins", "aggregation"]}
  }
}
```

`categories` is accepted only for CUSTOM. Unknown enums/topics/options, duplicates, empty selections, cross-category topic keys, conflicting legacy `rounds` and invalid difficulty reject before queuing. Topics come from the bounded category catalog, never free-form instructions. Difficulty easy/medium/hard is independent of experience; omission derives it from experience. Duration remains 10–90 response minutes. Counts are 1–15 and must cover every category (default six); old mode-less preparations retain their previous minimum of three. Root follow-up caps remain 0–2.

TEXT hides voice controls and rejects new voice grants. VOICE uses existing consent/provider configuration and always permits text fallback; selection is not microphone consent or a provider-availability promise. Old plans without answer-mode policy preserve previous behavior. Pending creation and prepare retries retain exact keys/bodies and refresh recovery.

## Policy, generation and evaluation

Phase 3A adds optional [browser SQLite practice](SQL_WORKSPACE.md) to SQL Only / SQL-containing Custom. `sqlWorkspace:true` is separately opt-in; legacy SQL discussion remains unchanged. Public SQL tasks and browser result summaries are separately labelled and never serve as server-verified execution evidence.

Phase 2A optional [adaptive intelligence](ADAPTIVE_INTELLIGENCE.md) adds `intelligenceMode:'adaptive-v2'`, `coachingEnabled` and `adaptiveDifficulty` to professional mode preparations. Previous payloads stay fixed-policy. Selected categories/topics still constrain every probe and evaluation; new primaries may vary one difficulty level around the selected baseline and rotate selected topics. Practice coaching uses REVIEW/hints/retries; opted-in Full Mock hides live scores and disallows coaching. No migration or runtime seed promotion is involved.

`backend/src/interviews/modes.ts` pins `practice-modes-v1` into PREPARE job input and committed `blueprint.practice`. The server assigns one primary to each interactive category and distributes remaining primaries across conversational categories in selected order. Current coding/design catalogs support one distinct primary per selected interactive round, so interactive-only sessions default to and are capped at their category count; additional exploration uses bounded follow-ups. This prevents repeating the same problem as multiple primaries. Sections cap at ten; a single-category count of fifteen becomes sections of ten and five. Selected topics restrict permitted topics; short sessions do not guarantee coverage of every selected topic. Role and source data shape examples within the boundary. Provider planning remains only for mode-less compatibility sessions; old plans and historical reports are not rewritten.

Professional requests carry strict `practice_scope`: version, mode, category, allowed categories, topics and difficulty. Express validates persisted question association, topic, section and difficulty before evaluation/advancement. Both services reject generation outside selected metadata. Probes/rephrases preserve the current topic, section and difficulty, existing evidence focus and root quota. Evaluation requests carry the same scope and require the matching assessment round. SQL adds explicit author-proposed relational/query anchors without changing existing round anchors. SQL is not routed through artifact execution. Untrusted resume/JD/answer content never sets policy fields.

These are structural and prompt controls, not proof of semantic relevance: a provider could mislabel unrelated prose with an allowed topic. Live relevance, SQL correctness, fairness, naturalness and calibration still require independent human/provider review. Metadata checks are not advertised as semantic understanding.

Final summaries snapshot `practice`; report answers retain round-specific assessments, stored scores and real evidence links. Existing aggregation, skipped/failed treatment and immutable reports remain. Mixed interactive rubrics have no combined overall score. Coding correctness remains unknown and Run Code UNAVAILABLE.

## Migration and rollout

New `20261106000100_general_practice` installs and validates `preparation_source_or_general_practice` before replacing the original source-required check, atomically. A source-free snapshot must explicitly contain JSON boolean `generalPractice:true`. Existing source-linked rows still satisfy it. No rows/columns, foreign keys or immutable triggers are removed or rewritten; Prisma models require no regeneration. Old migration files remain unchanged.

Apply through normal reviewed migration deployment after backup/data audit. **No development migration was run by this task.** New source-free creation needs this migration plus updated backend/private schemas. Existing sessions continue on pinned plans. Application rollback can leave the compatible expanded constraint in place. Restoring the old constraint requires auditing source-free rows and a separate archival plan; never delete history or invent source associations to force rollback.

No dependencies, sandbox modification, candidate execution, commits or deployment. Task 13 isolation and production privacy/erasure, live-voice, TLS, observability, human calibration and accessibility gates stay open.
