# Aperture UX review — 15 November 2026

## UX-001 candidate navigation

The previous shell exposed Overview, New practice and Resume & JD in the sidebar, New interview in the header, and a permanent account widget. The dashboard added Practice and Improve anchors, a Mock Interview link that preselected the assessment goal, and six links that preselected a format. The setup controller already distinguishes session goal from format, so the consolidation keeps both and routes the single header action to setup.

Overview keeps the existing dashboard and optional format shortcuts. My Interviews and Progress present the existing authenticated history and report data. My Interviews uses `/my-interviews` to keep the existing interview API path available. Progress uses paged saved assessments and includes an empty state. Resume & JD uses the existing document library. The account disclosure shows the signed-in name and email, links to the account page, and uses the existing sign-out operation.

The sidebar defaults to 232 px on wide screens and 72 px at tablet widths. Its explicit preference is local to the browser. Mobile uses a native modal drawer. The Ready and active interview continue using the isolated layout. A completed report opens in the application shell and identifies My Interviews as its navigation context.

Chromium coverage includes preference persistence, active destinations, all six shortcuts, the Practice and Mock goal selector, account focus and sign-out, drawer focus and dismissal, and report navigation. Reflow checks at 720 and 360 CSS pixels approximate the space available from a 1440 px window at 200% and 400%. These checks use viewport sizing.

[Expanded desktop](../frontend/test-results/ux-001-desktop-expanded.png) · [Collapsed desktop](../frontend/test-results/ux-001-desktop-collapsed.png) · [Tablet](../frontend/test-results/ux-001-tablet.png) · [Mobile](../frontend/test-results/ux-001-mobile.png) · [Mobile drawer](../frontend/test-results/ux-001-mobile-drawer.png) · [Account disclosure](../frontend/test-results/ux-001-account.png)

Verification commands from the repository root are `npm.cmd --prefix frontend run build` and `npm.cmd --prefix frontend test`. From `backend`, run `node tests/run-integration.cjs --web-only` and `node tests/run-integration.cjs --serve --browser-smoke` with disposable PostgreSQL.

The audit covered the shell, router, authentication context, configuration, dashboard and report entry points. Implementation lives in `frontend/src/AppShell.tsx`, `main.tsx`, `views.tsx`, `components.tsx` and `design.css`. The disposable browser harnesses in `backend/tests/web.test.cjs`, `offline-dev.cjs` and `offline-quality.cjs` use the approved entry points.

The final frontend build, 62 unit tests, 21 Chromium test records and the offline startup smoke passed. Both browser runs stopped and removed their disposable clusters. The build emitted the Vite large-chunk warning.

## Immersive interview acceptance — 4 December 2026

The Ready screen summarizes the saved format, question count and response budget before revealing the persisted first question. Start uses the browser Fullscreen API while the server opens the prepared question and starts the response timer. The focused layout omits dashboard navigation. The normal viewport remains usable after Escape, refresh or fullscreen denial.

In the disposable Chromium journey, Prepare receipt to READY took 190 ms, keyboard Start to first render took 145 ms, and answer submission to the visible saved confirmation took 109 ms. The deliberately held evaluation took 653 ms with the timer stopped. No AI request occurred at Start. The screenshot viewport widths were 1440, 1024 and 390 pixels.

Coding and SQL put their editor controls before optional reference detail. Examples, schema, revision history, and detailed execution rules remain available in disclosures. The browser preview trust boundary remains visible beside the editor.

[Immersive timing trace](../frontend/test-results/immersive-latency.json)

[1440 px screenshots](../frontend/test-results/immersive-acceptance-1440.png) · [1024 px screenshots](../frontend/test-results/immersive-acceptance-1024.png) · [390 px screenshots](../frontend/test-results/immersive-acceptance-390.png)

[Lifecycle and offline startup](INTERVIEW_WORKFLOW.md#prepared-question-and-immersive-start)

## Interview room rebuild — 2 December 2026

The room now uses a focused header with the current stage, response time and available session controls. The question, category and answer editor are grouped in the main reading area. Saved answers stay inline during evaluation and recovery. Conversation history and the saved plan use native disclosures and page scrolling. Practice hints appear beside the question. Full Mock keeps live feedback private. Text remains available when speech is unavailable, and the room releases voice controls at completion.

Full Mock retains its 30-minute default. Quick Practice is offered for up to three selected categories, and a manually selected shorter Full Mock budget displays pacing guidance. Existing saved configurations retain their original values.

The disposable Chromium journey captures eight room states at 1440, 1024 and 390 pixels. It also checks keyboard submission, the transcript disclosure, focus restoration after the finish dialog, and serious or critical axe findings. These checks cover the tested states in Chromium. Full assistive-technology qualification remains open.

The 3 December deterministic run measured 43 ms from Prepare receipt to READY, 19 ms median and 42 ms maximum for seven healthy job pickups, and 437 ms median and 492 ms maximum from commit to browser rendering for three questions. The deliberately stopped-worker sample is excluded from healthy pickup timings. In this run the initial question substitute took 25.2 ms, validation took 2.3 ms, and persistence took 29.3 ms. The held evaluation took 1.61 s while the response timer stayed stopped. The sample is too small for a useful p95. No live provider latency was measured.

- [Desktop state review](../frontend/test-results/interview-review-1440.png)
- [Tablet state review](../frontend/test-results/interview-review-1024.png)
- [Mobile state review](../frontend/test-results/interview-review-390.png)
- [Desktop question](../frontend/test-results/interview-question-1440.png)
- [Tablet evaluation](../frontend/test-results/interview-evaluating-1024.png)
- [Mobile answer editor](../frontend/test-results/interview-answering-390.png)
- [Content-free timing trace](../frontend/test-results/interview-latency.json)
- [Supervised worker and startup commands](INTERVIEW_WORKFLOW.md#supervised-local-interview-processing)

The earlier design audit follows.

Scope: cohesive frontend improvement using existing React components, HTTP contracts, orchestration and persistence. No backend feature, migration, execution runtime, dependency or provider integration was added. Permanent rules: [PRODUCT_DESIGN_STANDARD](PRODUCT_DESIGN_STANDARD.md).

## Audit and implemented changes

| Surface / inspected implementation | Finding | Improvement |
| --- | --- | --- |
| Shell, `views.tsx`, `components.tsx` | Tiny navigation/account text, decorative sidebar slogan, repetitive headings/footer. | Readable navigation and controls, concise workspace header, functional new-interview action, simplified footer. Existing sign-out, skip link and route focus retained. |
| Login/register/recovery/verification, `auth.tsx` | Promotional story obscured purpose; form secondary text was small. | Concrete interview-preparation introduction, clearer registration copy, larger forms. Recovery, expiry, verification delivery states and restricted legacy recovery unchanged. |
| Dashboard, `views.tsx` | Decorative hero occupied most of the first screen; counts offered little decision support. Coding availability label was outdated. | Six actionable mode links; prominent Start Interview; resume banner for an unfinished session on the current history page; useful history rows; up to three actual saved assessments and an evidence-derived next focus. Removed obsolete availability strip. |
| Setup, `PracticeSetup.tsx`, `practice-api.ts` | One long undifferentiated form; internal phase name; execution availability buried in broad technical prose. | Mode deep links, focus/session/context hierarchy, working Quick/Standard/Deep Technical/Custom presets, editable role suggestions, category-aware guidance and live configuration summary. Full Mock topics expand on demand. Topics use readable checkbox chips. |
| Resume/JD, `Preparation.tsx`, `preparation-api.ts` | Optional purpose was unclear; review and provenance controls were functionally complete but dense. | Plain-language explanation and shared readable forms/surfaces. Preserved PDF restrictions, extraction states, profile corrections, comparison uncertainty, historical read-only views and deletion dialogs. |
| Room, `Room.tsx`, `state.ts` | Current question could disappear into transcript; decorative text competed with controls. | Prominent current-question panel adjacent to answer entry, earlier conversation above, explicit follow-up/clarification labels, real primary-question progress and clearer session controls. The active original question is highlighted beside the composer; earlier questions and persisted rephrase events remain in the transcript. |
| Adaptive/pending/recovery | Loading, retries, coaching and pending acknowledgments are driven by existing durable state. | Kept actual messages/status announcements, idempotent recovery and Full Mock withholding. No client-created interviewer judgments or dialogue. |
| Coding, `InteractiveWorkspace.tsx`, `code-execution.ts` | Description/editor/examples/actions visually ran together; machine-readable cases dominated. | Problem/examples pane and comfortable source/editor pane, responsive stacking, clearer results list, shared readable controls. Existing starter loading, syntax preview, revision recovery and Run/Submit behavior preserved. Examples have compact, labeled input and expected-output blocks. A full rich-editor replacement was deliberately avoided. |
| SQL, `SqlWorkspace.tsx`, `sql-execution.ts` | Schema, query and result output lacked visual distinction. | Dedicated workspace surface, larger monospace editor, readable schema blocks and horizontally scrollable result tables with real captions. Existing Run/Reset/Save/Submit and worker limits unchanged. |
| Voice, `VoicePanel.tsx`, `voice-client.ts` | Controls rely on consent, service availability and actual connection state. | Shared readable controls and surfaces; kept consent, provider-unavailable state, captions, interruption, device selection, stop and text fallback. No claim of configured/live voice availability added. |
| Completion/report, `views.tsx`, `Reports.tsx` | Scores, repeated warnings, feedback, raw identifiers and audit metadata competed equally. | Contextualized answer-level overview; report section navigation; strengths with on-demand evidence; persisted practice priorities; answer-by-answer rubric/feedback; nested evidence/artifact/SQL audits. All schema validation, original quotes/offsets, identifiers, uncertainty and untrusted observations retained. |
| Empty/error/loading states | Some empty-state copy incorrectly implied a resume was required. | Explicit optional context, useful empty-history action, readable existing loading/error/retry states. No fake progress percentages or skeleton data. |

## Interaction and data decisions

- All six mode links populate the existing setup, rather than starting an interview or making provider requests. Server-returned options still determine categories, difficulty and permitted values. Unknown query parameters fall back to Full Mock. Saved uncertain creation envelopes take precedence over new URL choices so retry identity is preserved.
- Presets change only duration, difficulty, question count and follow-up count. Counts are clamped to the existing category minimum/maximum; a Full Mock's six categories cannot become a three-question plan. Deep Technical is offered only when a technical category is selected. Custom Interview selects the existing custom mode. No preset enables voice, SQL, coaching or execution.
- The dashboard loads reports for at most three completed entries from its current paginated history window. Failed individual report loads leave history usable and do not invent scores or recommendations. Progress is explicitly a small saved-answer sample, not a normalized longitudinal ability estimate. Resume detection is scoped to the current history page; older active sessions remain accessible through pagination.
- Evidence-linked strengths appear in the report's strengths section, with links back to original answers; feedback and improvements appear by answer. Quotes and complete turn references remain in native expandable evidence/audit controls. Artifact snapshots and browser observations remain inspectable. Aggregation, question ownership and scoring are unchanged.
- Report recommendations use only persisted priorities and exercises. No new model requests, unsupported recommendations, hiring conclusions or fabricated transcript entries are generated by the UI.
- Styling is centralized in `design.css`, imported after the legacy stylesheet. This preserves existing component coverage while defining a consistent current foundation. Consolidating legacy selectors later is optional cleanup, not required for this redesign.

## Browser evidence

Baseline screenshots were captured before editing in `.local/design-review/before/`: login plus dashboard, setup, preparation and the actual existing saved report at 1440, 768 and 390px widths (13 images). No interview commands or provider calls were made during these captures.

After screenshots and measured overflow results are in `.local/design-review/after/`, with the same major-screen/viewport matrix and `layout.json`. These are private local artifacts and are intentionally ignored by Git. The existing saved account/report was opened read-only. Final checks covered 12 dashboard/setup/preparation/report viewport combinations: zero horizontal overflow, 16px body text and zero axe WCAG 2 A/AA or 2.1 AA violations. Eighteen final auth/workspace screenshots were captured. Desktop room/coding, mobile SQL, mobile login/dashboard and desktop report images were visually inspected; screenshots alone do not replace hands-on accessibility review.

The existing guarded `backend/tests/web.test.cjs` journey captures synthetic fixture screens in `frontend/test-results/`: dashboard desktop/tablet/mobile, all six mode-specific setup screens, conversation desktop/tablet/mobile, grounded setup/report, coding workspace/report, SQL workspace and system-design room. Mutation tests use the harness's owned disposable PostgreSQL cluster, real browser execution, real HTTP authentication and deterministic local AI/mail/speech providers. These are browser/integration results, not live Gemini/Deepgram or physical-device evidence.

## Verification record

- Frontend `npm.cmd run build`: passed after resolving a nullable history access. Existing lazy TypeScript-runtime chunk-size warning remains; no runtime dependency was added.
- Frontend `npm.cmd test`: 55 tests passed across 13 files in the final run. Added dashboard behavior/report-unavailable and setup deep-link/preset tests. Existing auth/API, preparation, SQL, coding, room, state and voice tests retained.
- First browser run exposed a stale renamed Start action selector and cascading dependent failures; its owned database was cleaned. A second run exposed an overly exact wrapping-select label selector in the new mode-link check; that test child was stopped and its parent confirmed disposable-database cleanup. Both failures are recorded, not counted as passing journeys.
- An intermediate full browser run reached 15 passes but failed two candidate-speaker color-contrast checks (the parent test also failed). The light text on a light candidate surface was corrected; no accessibility rule was disabled.
- Final full browser command, from `backend`: `node tests/run-integration.cjs --web-only`: **18 passed, zero failed/skipped**, test duration **231.4 seconds**. **85 captured requests** validated against actual Pydantic contracts. Covered all six mode links, real HTTP auth/ownership, prepare/start, rephrase, lost acknowledgment, pause/refresh/resume, malformed-response retry, completion, immutable reports, PDF/JD, SQLite, JS/TS, design canvas, controlled speech and denied microphone. Owned disposable PostgreSQL cluster stopped and removed.
- After final typography/mobile refinements: `node tests/run-integration.cjs --web-only --sql-only`: **3 passed, 15 intentionally skipped, zero failed**; test duration **27.6 seconds**, **3 captured requests** validated. Actual SQLite execution, errors, reset, refresh, reasoning submission and untrusted report evidence passed; 1440/768/390px screenshots and overflow assertions passed. Owned database stopped/removed.
- After compact coding examples/runtime-label refinements: `node tests/run-integration.cjs --web-only --coding-only`: **3 passed, 15 intentionally skipped, zero failed**; test duration **37.7 seconds**, **5 captured requests** validated. Actual JavaScript/TypeScript execution, auth/cross-user denial, artifact/observation association, reload and untrusted report assertions passed; both languages captured at all three widths. Owned database stopped/removed.
- Final `npm.cmd run build` and `npm.cmd test` passed after the example refinement; **55 frontend tests**. `node --check` passed for changed browser journeys and the operational acceptance driver. The latter received selector-only updates and was not run against providers.
- A standalone axe probe initially used Playwright's implicit page context, which axe rejects; rerun with an explicit browser context passed all 12 final page/viewport checks. This was a probe setup failure, not a fabricated accessibility pass.
- No backend/Python implementation or API changed, so their complete unit suites were not rerun. Full browser contract validation used the existing Python schemas. No real provider/device verification is claimed.

## Limitations and owner review

- This is an incremental redesign, not a replacement of the application. Resume editing, account recovery and the detailed voice/device panel mainly inherit the new foundations; they have not each received a new information architecture.
- The coding editor remains the existing accessible textarea with syntax preview, not a full IDE. Examples render labeled compact JSON inputs/outputs; all six source languages remain selectable, but only JavaScript/TypeScript execute locally. SQLite remains browser-only. Browser results remain untrusted; Task 13 remains disabled.
- Setup is shorter for Full Mock with topic disclosure, but still exposes supported fine-grained settings. Owner review should assess the balance between direct configuration and further progressive disclosure after using the rendered flow.
- Typography uses installed/system fonts without external requests. No illustrations or motion were added because they did not help the primary tasks. Forest/sage/cream palette retained.
- Automated accessibility and keyboard checks do not replace a human screen-reader/accessibility audit. Live provider semantics, real voice/device qualification, privacy/erasure, TLS/WSS and operational release gates remain open.
- No paid providers, external email, production data, server execution, secrets, unrelated work, commits, pushes or deployment are part of this revision.
## UX-003 through UX-007 interview setup — 7 December 2026

The earlier setup used a static header, goal and focus selects, an unthemed native datalist, presets that also reset difficulty and follow-up settings, and a large document section. The summary showed the configured follow-up cap even when the adaptive toggle was off. The existing planner, source snapshots and workflow already provided the server contracts needed to simplify setup.

The 68 px header and desktop sidebar stay available during page scroll. The sidebar preserves the established browser preference and mobile keeps the drawer. The Ready screen and the interview room use the immersive shell. Setup offers radio cards for goals, all six formats and duration presets. The role combobox accepts custom titles and supports keyboard, pointer and touch selection. Focus and validation stay visible during scroll.

Quick, Standard and In-depth propose 15, 30 and 60 response minutes with 2, 4 and 6 primary questions before applying the selected format constraints. Full Mock requires at least 18 minutes. Presets own only duration and count. Customize Interview preserves detailed controls, and the summary reflects the normalized settings used by Prepare. Adaptive Off saves a cap of zero. A deterministic topic suggestion uses the selected role plus available question slots. Selected topics represent possible coverage. Recommended difficulty uses the existing experience mapping. Offline mode disables the voice option.

Practice enables the existing coaching policy when selected. Mock records the assessment goal independently of focus, disallows coaching and withholds live assessment. The first question is prepared before Ready and the server starts response time at Start.

The account preference points to an explicitly selected reviewed resume version. New verified accounts can dismiss the upload invitation once. Setup starts with the eligible default and no JD. Session-specific uploads use the same private review and versioning pipeline. A session can use an override while retaining the account default for future setup. Prepare binds eligible owner-scoped IDs and immutable source snapshots. Deleting the default clears the preference and retains completed interview evidence.

Implementation spans the setup form, role picker, context picker, document review and library, shell styles and route focus. The backend adds the authenticated preference operations, registration marker, voice capability, and the additive preparation-preferences migration. The migration is unapplied on the configured database. Disposable migration tests verify existing row preservation, an initially empty preferences table and Prisma schema equivalence.

Qualification uses local Chromium and disposable PostgreSQL. Run `npm.cmd --prefix backend run dev:offline -- --browser-setup` from the repository root. The separate `node tests/run-integration.cjs --serve --browser-quality` run from `backend` exercises follow-ups, saved-answer processing, worker recovery and completion with deterministic substitutes. Use the existing frontend and backend test commands for contract checks.

- [Desktop at 1440 px](../frontend/test-results/setup/1440-expanded-top.png) · [Collapsed rail](../frontend/test-results/setup/1440-collapsed.png) · [Duration and advanced controls](../frontend/test-results/setup/1440-expanded-middle.png)
- [Tablet at 1024 px](../frontend/test-results/setup/1024-top.png) · [Mobile at 390 px](../frontend/test-results/setup/390-top.png) · [Mobile summary and Prepare](../frontend/test-results/setup/390-summary-bottom.png)
- [Role suggestions](../frontend/test-results/setup/1440-role-popup.png) · [Default resume](../frontend/test-results/setup/1440-default-resume.png) · [Role validation](../frontend/test-results/setup/390-validation-bottom.png)
- [Chromium tab zoom at 200%](../frontend/test-results/setup/chromium-zoom-200.png) · [Chromium tab zoom at 400%](../frontend/test-results/setup/chromium-zoom-400.png)

The build and backend typecheck passed. The checks recorded 63 frontend tests, 85 backend tests, 18 preparation integration records and 21 mode integration records. The full Chromium run passed 22 records and validated 80 captured requests against the private service schemas. The setup run checked keyboard selection, Escape and Tab, Page Up and Page Down, wheel scrolling, touch selection, reduced-motion mode, document review resumption, default replacement and serious/critical axe findings. The dedicated adaptive quality run also passed.

In one offline Chromium setup journey, Prepare to Ready took 882 ms, Start to the first visible answer editor took 127 ms, and submitting the final answer to the visible report took 929 ms. These are browser-observed intervals from a disposable deterministic run.

The preference migration has no backfill. Existing accounts begin without an implicit default or onboarding invitation. Existing document filenames are unknown until a newly uploaded file supplies a filename. The upgrade check compares historical users, interviews, document versions and bindings before and after migration. Application rollback can leave the additive table and nullable column present.

Manual product sign-off, physical devices, screen-reader review and live-provider qualification remain pending.
