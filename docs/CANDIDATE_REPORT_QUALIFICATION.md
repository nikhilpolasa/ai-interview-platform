# Candidate experience and PDF qualification

| Observed | Confirmed source | Correction | Verification |
| --- | --- | --- | --- |
| Cancelled sessions offered reports and a green dot | History rendered actions from terminal status alone. The shared badge dot retained its green base style. | Project report availability from the saved summary. Use a neutral cancelled badge and state-specific actions. | Owner-scoped history and browser journeys |
| Countdown during Practice review | The evaluation worker set a new response start on entry to REVIEW. Resume, expiry and the browser counted that phase. | Clock advances in AWAITING_ANSWER. REVIEW persists elapsed time and Continue/Retry opens the next answering phase. | Durable clock, pause, refresh and replay |
| Clarification in room and follow-up in report | The advance worker used CLARIFICATION for an interviewer probe. A candidate clarification only produced dialogue events for the same question. Report grouped both stored probe kinds. | Share turn labels across room and report. Store new scored probes as FOLLOW_UP and retain legacy kinds and retry lineage. | Question/answer/event consistency |
| Generic SQL coaching | The deterministic service selected SQL guidance by round with broad keyword matching. | Bind feedback to specific scenario evidence and preserve simulated provenance. | Correct, partial and irrelevant answers |
| Long reports buried next practice | Recommendations followed expanded evidence cards. | Use a compact opening and collapsed answer details. | Chromium keyboard, layout and zoom |
| No downloadable report | The report route returned the immutable summary only. | Add an owner-scoped read-only presentation and tagged Chromium PDF with isolated in-memory rendering. | Authentication, parity, PDF rendering and limits |
| Heavy-weight typography | CSS inherited bold choices and question text even where layout already established prominence. | Use explicit weights across candidate controls and report sections. | Computed styles and screenshot review |

The displayed historical 1.3/10 does not establish calibration. Qualification uses disposable data and deterministic substitutes.

## Implementation and security

| Decision | Candidate behavior | Main implementation |
| --- | --- | --- |
| UX-008 | System typography, lighter question and card weights, readable long text | `frontend/src/design.css` |
| UX-009 | Overview shows resumable work, shortcuts and the latest assessed result. My Interviews owns pagination and status filters. Progress uses saved assessments. | `frontend/src/views.tsx`, `backend/src/interviews/routes.ts`, `frontend/src/api.ts` |
| UX-010 | Server-owned answering time stops during evaluation, Practice review and pause. Review survives reload and concurrent tabs. Continue and Retry use durable commands. | `backend/src/interviews/service.ts`, `worker.ts`, `routes.ts`, `frontend/src/Room.tsx` |
| UX-011 | Candidate clarification restates the same question. Scored probes and explicit retry attempts retain their own lineage. SQL setup distinguishes discussion from the browser workspace. | `backend/src/interviews/turn-label.ts`, `report-view.ts`, `frontend/src/Room.tsx`, `PracticeSetup.tsx`, `SqlWorkspace.tsx` |
| UX-012 | Simulated inventory and zero-order cases identify different missing criteria. Mock hides active assessment. The existing live evaluation contracts still require versioned rubrics and literal evidence quotes. | `backend/tests/fixtures/offline-scenarios.cjs`, `backend/src/interviews/intelligence.ts`, `evidence.ts` |
| UX-013 | Outcome, coverage and evidence-linked practice are available before compact question details. Audit information is expandable. | `frontend/src/Reports.tsx`, `views.tsx`, `backend/src/interviews/report-view.ts` |
| UX-014 | The report and eligible history rows download an A4 PDF. Partial and unassessed outcomes identify their actual coverage. | `backend/src/interviews/report-pdf.ts`, `routes.ts`, `frontend/src/ReportDownload.tsx` |

Completion stores the ordered presentation evidence alongside the existing score, detail, source, and lineage data in the immutable summary JSON. Historical reports use the original summary and owner-scoped saved questions and events when the presentation field is absent. Both the report view and PDF use that projection. The older JSON report route keeps its saved-summary contract. No schema migration or historical rewrite is required. Old interviewer clarification probes retain their stored kind and use a consistent label. Retry attempts carry the original question ID through the parent/root evidence and explicit RETRY_ANSWER event.

The browser SQL workspace needed a separate correction. Run saved the query using one workflow version, then attempted to save the public-case observation against that previous version. The workspace now uses the returned version and presents the result after its observation is saved. The assessment continues to treat the result as untrusted.

The PDF uses the existing Playwright Chromium runtime with a dedicated semantic print template. A server-side GET checks the verified session and interview owner, reads the terminal summary, and returns an attachment with private no-store caching. Candidate text is escaped and scripts, network resource requests and downloads are blocked inside the render context. The server stages bytes in memory. A process admits two renders at a time, with a 15-second deadline and source, PDF size and page limits. Chromium runs with its sandbox enabled. A metadata-only revision assigns the document author and preserves Chromium's tags and outline. The PDF emits section links, selective source excerpts and saved artifact evidence. It includes no complete resume or JD contents.

The workspace uses its installed Playwright package and Chromium. A standalone runtime must provision Playwright and a sandbox-capable Chromium build, with `APERTURE_PDF_PLAYWRIGHT` pointing to the operator-provisioned package if it is outside the workspace layout. The author metadata update expects Chromium's verified classic cross-reference output. Hosted resource isolation and Chromium upgrades need their own qualification.

## Verification commands

- Repository root, `npm.cmd --prefix frontend run build`, `npm.cmd --prefix frontend test`, `npm.cmd --prefix backend run typecheck`, `npm.cmd --prefix backend test`.
- From `backend`, `node tests/run-integration.cjs --web-only` and `node tests/run-integration.cjs --intelligence-only`.
- Repository root, `npm.cmd --prefix backend run dev:offline -- --browser-report`. This drives Chromium, downloads the report, compares both exports to the saved projection with PyMuPDF and rasterizes the pages for inspection.
- The fixtures and output files are synthetic. The configured database and paid providers are outside the test environment.

## Evidence and release boundary

- [1440 px report](../frontend/test-results/report/practice-report-1440.png), [1024 px report](../frontend/test-results/report/practice-report-1024.png), and [390 px report](../frontend/test-results/report/practice-report-390.png) were visually inspected.
- [200% Chromium tab zoom](../frontend/test-results/report/chromium-zoom-200.png) and [400% tab zoom](../frontend/test-results/report/chromium-zoom-400.png) use native tab zoom. [Cancelled history](../frontend/test-results/report/cancelled-history.png) shows the two distinct terminal actions.
- [Full Practice PDF](../frontend/test-results/report/practice-full.pdf) and [partial Practice PDF](../frontend/test-results/report/practice-partial.pdf) exercise clarification, retry, and a saved assessed answer. [Unassessed partial PDF](../frontend/test-results/report/practice-unassessed.pdf) preserves the accepted answer when assessment never ran.
- [Long Mock PDF](../frontend/test-results/report/mock-long.pdf) preserves Unicode, punctuation and markup as text. [Early Mock PDF](../frontend/test-results/report/mock-early.pdf) includes an unanswered question. [SQL workspace PDF](../frontend/test-results/report/mock-sql-workspace.pdf) includes the wrapped query, saved case results and their browser trust boundary.
- [Long answer render](../frontend/test-results/report/mock-long-page-2.png), [saved SQL render](../frontend/test-results/report/mock-sql-workspace-page-3.png), and [unassessed answer render](../frontend/test-results/report/practice-unassessed-page-1.png) were inspected for margins, wrapping and page numbering.

PyMuPDF compares text from repeated downloads to the same saved projection, checks A4 dimensions and the page number on each page, and verifies book­marks, the PDF structure tree, internal destinations and title, author and language metadata. The audit permits line-wrap whitespace inside the deliberately unbroken SQL fixture. Automated inspection does not establish full PDF/UA reading order. Manual screen-reader testing, other browser engines, physical devices, production PDF capacity and deployment, and live Gemini or voice qualification remain open. Chromium reports a large-bundle warning during the frontend build.

The final frontend suite passed 63 tests, the backend suite passed 86, the adaptive integration passed 15 records with 78 private request contracts validated, and the full Chromium suite passed 22 records with 80 private request contracts validated. The rendered report passed the serious and critical axe check in the exercised browser journey.

A deterministic supervisor trace measured 51 ms from the Prepare receipt to READY, 63 ms from keyboard Start to question rendering, and 98 ms from submission to visible acknowledgement. The seven healthy queue pickups took 10–32 ms. Five substitute service calls took 1.3–354.6 ms, including a deliberately held evaluation. Seven commits took 7.4–15.4 ms. The three measured commit-to-browser intervals took 54–422 ms. This is one offline trace.

The final offline PDF run passed all six document pairs. In the reload and second-tab check, active elapsed time changed by 0 ms over 305 ms of Practice review. Generating and verifying two downloads per case took 1,095–3,425 ms per pair. The PDF route returned two successes and one 429 for three overlapping requests, recovered after a simulated renderer outage, and rejected a foreign account, a guessed ID, a deleted fixture, and a session with no saved answers. The export left the interview summary, workflow version, event sequence and job count unchanged. All disposable database clusters used for the final qualification were stopped and removed.
