# Aperture Architecture 3.0 qualification

The local baseline uses React and Vite, Express, Prisma and PostgreSQL, and private FastAPI. The implementation and results in this record apply to deterministic local operation. The [decision records](architecture/TARGET_ARCHITECTURE.md#architecture-30-decision-records) describe the deployment design and its open qualification work.

## Product reference comparison

The following are features described by each product’s official material. Vendor claims about quality, reliability and scale were outside the local verification.

| Product | Onboarding and preparation | Interview and workspace | Feedback, recovery and administration |
| --- | --- | --- | --- |
| HackerRank Chakra | Employers create an interviewer from a job role and refine the proposed plan. Candidates follow a link, review instructions and complete device and permission checks. | The candidate guide documents a full-screen AI interview. The authoring guide shows sections, duration, goals and samples. | Employers manage interviewers and can try them as candidates. Reconnect behavior was unspecified in the reviewed guide. [Candidate guide](https://candidatesupport.hackerrank.com/articles/4278399240-interview-with-chakra) · [Authoring guide](https://support.hackerrank.com/articles/8041423965) |
| CoderPad | The interviewer creates a live pad, chooses a language or question and shares access. | A shared IDE allows interviewer and candidate to edit and run code. Program output and interviewer notes have separate views. | Finishing enables playback for a debrief. The interviewer manages access and review from the dashboard. The guide describes playback and leaves network recovery unspecified. [Live Interview quick start](https://coderpad.io/resources/docs/interview/quick-start-guides/interviewers/live-interview-pads/) |
| CodeSignal | The interviewer can rehearse, prepare a question set or template, and schedule a session. | Its cloud IDE, call and whiteboard support live technical work. | Authorized reviewers can inspect scores, replay code edits, leave notes and export a report. The guide leaves recovery during disconnection unspecified. [Interview quick start](https://support.codesignal.com/hc/en-us/articles/22112352841879-Quick-Start-Guide-Interview) |
| Yoodli | Administrators and eligible users can author roleplays with scenario context and goals. | The candidate rehearses an AI conversation in a repeatable scenario. | Feedback follows the roleplay. The reviewed builder guide covers role-based authoring and leaves reconnect and code execution unspecified. [Roleplay builder](https://support.yoodli.ai/en/articles/11565137-how-to-build-and-customize-roleplays) |
| Hello Interview | Candidates choose guided system-design, low-level design, coding or behavioral problems. | Stepwise work includes a diagram-centered system-design surface. | Guided practice presents step-level rubric feedback. The overview describes tracks and problem progression and leaves operational recovery unspecified. [Guided Practice](https://www.hellointerview.com/practice/overview) |
| interviewing.io | Candidates can book anonymous human mocks or choose an AI coding or system-design interview. | The site describes both human-led practice and AI practice against a problem library. | Candidates get actionable feedback at the end. The reviewed page documents booking and leaves reconnect and internal operations unspecified. [Interviewing.io](https://interviewing.io/) |

Aperture adopts explicit preparation and readiness, a clear boundary between coached and assessed work, a task-specific workspace, and evidence the candidate can use to start focused practice. Its onboarding remains candidate-owned, with optional preparation materials and independently revocable media consent. Proctoring, collaborative interview pads, hiring scores and voice-dependent entry are outside this delivery.

## Source audit before implementation

| Area | Observed in source | Gap addressed or recorded |
| --- | --- | --- |
| Onboarding and configuration | Cookie authentication, verified accounts, reviewed resume and job description versions, six formats, optional sources and versioned preparation. | Goals were implicit in modes. Time and question count had independent bounds. |
| Interview runtime | Row locks and command receipts, persisted first question, dedicated Ready and fullscreen room, pause/resume and cursor-based recovery. | A prolonged outage could leave polling stopped until the candidate refreshed or used a retry control. |
| Operations | PostgreSQL advisory leader, leases and stale-result fencing, one-shot transport, per-interview accounting and multiple manual local steps. | The supervised account and installation budgets, policy expiry, one-command offline setup and aggregate operator diagnostics were missing. |
| Latency and quality | Lifecycle traces, bounded dialogue and evidence validation, deterministic adaptive policy and a scripted corpus. | Live stage percentiles, independent human calibration, combined-call quality and production fan-out were unverified. |
| Learning | Coding source, SQL query and architecture artifact drafts, versioned rubrics, immutable reports and evidence quotes. | Existing report recommendations ended at general setup. Longitudinal skill history and an independently qualified code runner were absent. |
| Release controls | Origin and CSRF checks, owner-scoped reads and writes, private admission token, redacted failures and explicit media opt-in. | Production role delegation, unified provider admission, observability export, erasure/export, backup recovery, TLS qualification and manual accessibility were open. |

## Delivered changes

- **A** adds a disposable local stack, private-service health checks, managed account and installation reservation limits and policy expiry. The host-side diagnostics command reports aggregate counts without reading candidate content into its output.
- **B** adds Practice, Mock Interview and Improve entry points, independent goals and formats, duration-aware presets, automatic refresh on network recovery, and assessment feedback privacy across subject formats. Prepared questions, response timing, keyboard use and fullscreen remain behind the existing durable workflow.
- **C** qualifies the authenticated polling path and stage traces against scripted services. Python still validates the existing model schema and the application retains deterministic authority over progression. Model speed and quality require independently measured evidence.
- **D** adds code and query auto-indent while retaining keyboard traversal and saved revisions, reduces emphasis on aggregate scores below three evaluated answers, and links compatible recommendations to an exact category and topic from saved evidence.
- **E** records local concurrency and failure evidence plus a production topology, provisional qualification targets and rollback steps. Production qualification remains open.

## Security and privacy

The local launch proves the disposable database identity before applying migration fixtures. It binds HTTP to loopback, routes AI and mail to deterministic substitutes, disables speech and rejects external fetch origins. Provider mode uses separate operator configuration. The supervised paid transport makes one attempt per reserved operation. The reservation covers an uncertain result and remains charged against limits after timeout or restart.

Use scope and version validation to keep resume, job descriptions, answers and model output outside policy. Models have no authority over permissions, lifecycle, scores or execution. Treat rendered text and browser-reported execution as untrusted evidence. Validate model output and use least privilege at each boundary. [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)

Production blockers include provider authorization for legacy compatibility, document analysis and speech under a single audited policy, operator roles and revocation, configurable retention and deletion/export, encryption and restore rehearsal, distributed rate limits, transport and media qualification, an assisted accessibility review, human assessment calibration and sustained realistic load. No compliance or release claim follows from this local qualification.

## Files and reproduction

- Startup and diagnostics use `backend/package.json`, `backend/tests/run-integration.cjs`, `backend/tests/offline-dev.cjs`, `backend/tests/offline-load.cjs`, `backend/tests/fixtures/offline-ai.cjs` and `backend/scripts/interview-status.cjs`.
- Admission and lifecycle updates are in `backend/src/app.ts`, `backend/src/interviews/{local-scope,local-worker,worker,contracts,modes,intelligence,routes,evidence}.ts` and `ai-service/app/interview_provider.py`.
- Candidate changes are in `frontend/src/{views,PracticeSetup,Room,Reports,CodeEditor,InteractiveWorkspace,SqlWorkspace}.tsx`, `frontend/src/api.ts` and `frontend/src/design.css`. Regression coverage is in `backend/tests/{modes,web}.test.cjs`.
- Start from the repository root with `npm.cmd --prefix backend run dev:offline`. Use the [workflow runbook](INTERVIEW_WORKFLOW.md#supervised-local-interview-processing) for the disposable fixture login and exact safety prerequisites.
- From `backend`, run `npm.cmd run typecheck`, `npm.cmd test`, `node tests/run-integration.cjs`, `node tests/run-integration.cjs --web-only` and `node tests/run-integration.cjs --load-only`. From `frontend`, run `npm.cmd run build` and `npm.cmd test`.
- From `ai-service`, run `./.venv/Scripts/python.exe -B -m unittest discover -s tests` and `./.venv/Scripts/python.exe -B -m benchmarks.run --fixture --output ../frontend/test-results/architecture3-benchmark.json`.

## Measured results

The API benchmark used 30 authenticated journeys in five batches of six. Every session reached Ready, Start, Answer, Follow-up, Next Question, Finish and Report. It checked replayed answer receipts and foreign-account reads on each journey. The observation poll was 50 ms. Times include local HTTP and database processing.

| API interval | First run p50 / p95 | Traced run alongside Chromium p50 / p95 |
| --- | ---: | ---: |
| Prepare receipt to Ready | 240 / 394 ms | 547 / 1,148 ms |
| Start request to observed first question | 49 / 77 ms | 130 / 277 ms |
| Answer receipt to observed follow-up | 320 / 397 ms | 909 / 1,202 ms |
| Complete API journey | 1,886 / 2,264 ms | 3,508 / 4,462 ms |

The traced run recorded 210 job claims. Queue age was 310 / 975 ms at p50/p95. Deterministic private HTTP response time was 4 / 10 ms, with validation below 1 ms when rounded across its 150 captured samples. Job commit was 34 / 76 ms and command commit was 61 / 121 ms. Queueing dominated the concurrent local run. The comparison changes both trace collection and shared-host load, so it cannot attribute the difference to either factor. See [the trace log](../frontend/test-results/architecture3-load.txt).

The scripted quality benchmark covers 120 cases over 20 scenario groups. It recorded zero invalid evaluations, rejected all eight contract canaries and included zero independently reviewed answers. The result covers output shape, grounding references and policy invariants. Real Gemini semantics, human agreement and live-provider speed remain unmeasured. See [the benchmark result](../frontend/test-results/architecture3-benchmark.json).

### Chromium evidence

Chromium captured Ready, first question, answer editor, saved acknowledgment, evaluation, follow-up, pause, completion, coding, and SQL at 1440, 1024 and 390 px. The suite also captures the dashboard at 1440, 768 and 390 px. Representative images include [Ready](../frontend/test-results/interview-ready-1440.png), [first question](../frontend/test-results/interview-question-1024.png), [evaluation](../frontend/test-results/interview-evaluating-390.png), [follow-up](../frontend/test-results/interview-follow-up-1024.png), [coding](../frontend/test-results/immersive-coding-1440.png), [SQL](../frontend/test-results/immersive-sql-390.png) and [report](../frontend/test-results/interview-finished-390.png). Measurements for the immersive room are saved in [the browser trace](../frontend/test-results/immersive-latency.json).

The focused Chromium journey observed Prepare receipt to Ready in 86 ms, Start to first render in 85 ms, and Submit to saved confirmation in 112 ms. Three commit-to-render samples were 71, 350 and 430 ms. It verified that the response timer stayed frozen while evaluation was deliberately held. These are individual browser measurements alongside the multi-session API measurements above.

The backend typecheck, 82 Node unit checks, 128 disposable PostgreSQL integration records and 430 cross-language request validations passed. The full Chromium suite passed 21 test records and validated 99 private requests. After the final goal and setup adjustments, `node tests/run-integration.cjs --web-only --workflow-only` passed nine records and intentionally skipped twelve outside the focused selection. The final six-mode suite passed 20 records and validated 109 private requests. The frontend build and 60 unit checks passed. Python passed 47 unit checks using control and transport substitutes. The one-command stack also passed its Chromium startup smoke with a saved report.

The build emitted the existing large TypeScript chunk warning. Python reported the existing Starlette test client deprecation. The overall Git whitespace check still flags two pre-existing lines in `backend/prisma/schema.prisma`. The initial Chromium run expected a Retry click after reconnect. Updating that assertion to require automatic recovery yielded a passing rerun.

The deterministic stack is ready for local practice and further qualification. Approval and evidence for live-provider operation and a public release remain open. No configured database or real interview was changed. No Gemini, Deepgram or other billable request was dispatched.
