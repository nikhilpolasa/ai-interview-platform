# Aperture 4.0 voice and interview director

## Gate A · Provider decision

Choose the existing modular Deepgram STT → durable Express director and private structured assessment service → Deepgram TTS relay. The browser receives a one-use, cookie-bound Aperture ticket. The backend holds provider secrets. Only the saved server-selected question or allowed dialogue event can be synthesized. This preserves question parity, turn quotas and the same report projection as text. Text is the operational fallback.

| Option | Published behavior | Cost and decision |
| --- | --- | --- |
| Gemini Live | Bidirectional audio with session resumption, connection rotation at about ten minutes, and fifteen-minute audio-only sessions without compression. Ephemeral credentials are restricted to Live. | The listed Gemini 4 Live example is about $0.005 input and $0.018 output per audio minute plus text or tool usage. Native generation would need proof that every spoken question matches the saved validated question before pilot adoption. |
| Deepgram Voice Agent | Listen, think and speak over one socket. The documented example thinks with OpenAI GPT-4o mini. Server events include user speech, thinking, conversation text and speculative function cancellation. | Published Standard is $0.075 per connected minute. Custom BYO LLM is $0.065 per minute, with separate terms for the LLM. A future alternative would need an independently qualified server-controlled think/speak bridge and cancellation contract. |
| Modular relay | Existing Nova-3 mono transcription and Aura-2 synthesis over fixed server endpoints. The application validates and commits all text and evidence. | Published pay-as-you-go lists $0.0048/minute for Nova-3 monolingual and $0.030/1,000 Aura-2 characters, exclusive of the existing assessment service. Rates and account eligibility must be rechecked before a paid run. |

These are published list estimates. This task budget is zero, and no billed or live measurements were taken. Browser capture requires a supported secure context and permission. Voice is intentionally unavailable in the default offline launcher; missing live configuration and provider authorization fail closed. The dedicated offline voice option injects an in-process simulator. Provider overrides and physical device results require separate qualification.

[Gemini Live](https://aistudio.google.com/docs/live-api) · [Session management](https://aistudio.google.com/docs/live-api/session-management) · [Ephemeral credentials](https://aistudio.google.com/docs/live-api/ephemeral-tokens) · [Gemini pricing](https://aistudio.google.com/docs/pricing) · [Voice Agent flow](https://developers.deepgram.com/docs/voice-agent-message-flow) · [Voice Agent events](https://developers.deepgram.com/docs/voice-agent-outputs/) · [Deepgram pricing](https://deepgram.com/pricing) · [Microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

The source audit covered INTERVIEW_WORKFLOW, PRODUCT_DESIGN_STANDARD, PRODUCT_UX_REVIEW, CANDIDATE_REPORT_QUALIFICATION and ARCHITECTURE_3_QUALIFICATION. APERTURE_UX_DECISION_LOG.md is absent. Existing speech qualification uses controlled PCM. It does not establish real provider availability or acoustics.

```mermaid
flowchart LR
  C[Candidate browser] -->|consented audio| R[Private media relay]
  R -->|PCM and draft text| S[STT and TTS adapters]
  R -->|final draft event| D[(PostgreSQL)]
  C -->|confirmed answer or interaction command| E[Express workflow]
  E -->|versioned command and job| D
  D --> W[Validated planner, director and assessor]
  W -->|saved question and evidence| D
  D -->|published speech text| R
  D -->|read-only saved projection| P[Report and PDF]
```

## Gate B · Interview intelligence

The server planner pins the goal, role, level, format, selected topics, coverage, time and primary/follow-up caps. The director uses the accepted response and versioned evidence to choose a focused probe, clarification or progression. Existing question and workspace contracts keep SQL schema, code provenance and system-design scope attached to the saved question. The assessor rejects fabricated quotes, mismatched rounds, unsupported SQL execution and high scores that contradict its own stated evidence uncertainty. Pure clarification requests such as “Where are rows?” stay out of evaluation. Recognizable keyboard noise in conversational rounds remains saved and unscored. Practice releases saved coaching and allows policy-bound retry. Mock releases assessment only after completion. PDF generation reads the saved report.

`backend/tests/fixtures/director-v1.tsv` adds 54 independently authored scenarios across six subjects and four experience bands. It includes clarification, keyboard noise, off-topic answers and untrusted document instructions. The contract harness verifies role and topic scope, capped planning, uncertainty and quoted evidence. It uses fixture scores to exercise the director. Browser and integration tests separately verify adaptive chains, SQL behavior, correction lineage, and that different saved answers can receive different scores. Natural-language correctness, unrestricted off-topic detection and the quality of generated probes still require blind human evaluation.

## Gates C and D · Scope, spend and delivery

- A one-use consent ticket is valid for 30 seconds and bound to the authenticated login, owner and interview. The active mic lease is per account. A newer tab replaces the old connection. Durable media IDs fence late callbacks. Refresh requires consent again and can restore a finalized draft. A reconnect can look up the same utterance, but a durable reservation fences another dispatch of an uncertain stream. A new draft or explicit repeat uses separate quota.
- Each STT reservation covers up to 60 seconds at the conservative operator-approved rate. Both upstream lifetime and outbound PCM duration are bounded. TTS reserves the exact saved string length. Across each authorization ID, PostgreSQL atomically checks streams, input seconds, output characters, estimated cost, account/session sublimits, lease ownership and question phase. Keep authorization IDs stable over restarts. Pending or uncertain attempts retain their full reservation. Actual invoices and vendor-side duration require reconciliation. The gateway has a 20-minute media lease, 32 admitted connections per process, bounded handshakes, backpressure and authorization expiry. Run one API/media process. Deploying multiple media processes requires shared live leases.
- READY conceals the persisted question and offers consent, a local microphone meter and a speaker tone. The same Start gesture primes browser audio and requests fullscreen. No paid prewarm occurs. Voice Start gives the first question a three-second connection allowance. An admitted first reading of each question holds the server clock for up to 12 seconds and can end early on a bounded, matching delivery receipt. Playback that reaches the allowance is stopped. Repeats cannot extend response time. Confirmation, processing and Practice review retain existing server timing. Delivery records include the browser playback-clock estimate, or unknown when the connection drops before a receipt.
- AudioWorklet capture and PCM playback use one room and one workflow. Partial speech updates captions; finalized speech remains a draft until explicit submission. The editor keeps existing typed text if a voice draft arrives concurrently. Corrections link to the original transcript without using STT confidence, accent or rate in scoring. Interruption stops queued audio locally, aborts server synthesis and rejects stale epochs. Device selection, optional spoken captions, mic mute, volume and text fallback are available within platform support. A text continuation after microphone denial needs no voice grant.

## Gate E · Qualification procedure and evidence

Run these commands from the repository root unless the command shows a directory change. PostgreSQL tests provision a new cluster, assert its identity and schema, then shut it down and remove its owned data directory. The browser runs route same-origin requests to the local server. The offline runner strips provider secrets, injects deterministic evaluation and speech, and never selects the live speech adapter. Chromium's test audio is synthetic.

| Command | Coverage |
| --- | --- |
| `npm.cmd --prefix backend run typecheck` and `npm.cmd --prefix backend test` | TypeScript, application and adapter unit tests, 54-case director corpus, and SQL/evidence and runner contracts |
| `npm.cmd --prefix frontend test` and `npm.cmd --prefix frontend run build` | Room, microphone lifecycle, playback epochs, lease rotation, accessible controls and production bundle |
| From `ai-service`, `./.venv/Scripts/python.exe -B -m unittest discover -s tests` | FastAPI and Pydantic contracts and actual SDK serialization through a transport substitute |
| `node backend/tests/run-integration.cjs` | Database identity, migration parity, auth, jobs, conversation recovery, durable budgets, all six modes and Python request parity |
| `node backend/tests/run-integration.cjs --web-only` | Chromium with disposable PostgreSQL, including paused/updating/finished rooms, coding and SQL, reviewed speech, permission denial and worker recovery |
| `npm.cmd --prefix backend run dev:offline -- --browser-voice` | READY, native fullscreen, first-question parity, duplex synthetic input, interrupted playout, correction recovery and report at 1440, 1024 and 390 px. Separate 390 px run denies the microphone. |
| `node backend/tests/run-integration.cjs --serve --browser-quality` | Responsive reports, adaptive text, score differentiation, verified evidence, early finish, accessibility scan and managed worker stop/restart |
| `node backend/tests/run-integration.cjs --serve --browser-report` | Six tagged report/PDF cases, evidence parity, ownership, repeated downloads and 1440/1024/390 px output |
| `node backend/tests/run-integration.cjs --load-only` | Six-client deterministic text load profile |
| `npm.cmd --prefix backend run voice:qualify -- --check` | Offline configuration validation with no browser, provider or database connection |

Keep the Chromium screenshots and timing samples under `frontend/test-results/aperture4-voice`. The `*-ready.png`, `*-speaking.png`, `*-review-transcript.png` and `*-report.png` files represent the normal widths. `390-denied-*` covers the separate permission-denied journey. `metrics.json` records the observed per-width samples. Queue, inference substitute, commit and browser stages have different clocks. Browser output scheduler and audio-clock measurements are estimates of delivery. Acoustic latency, transcription accuracy, multilingual coverage, physical-device echo cancellation, live usage, regional failover, and production capacity remain open. The configured database and earlier real interview were outside this qualification.

The 30-session API load run used six concurrent clients and observed state every 50 ms. Prepare acknowledgment to observed READY measured 208/299 ms p50/p95. Start request to observed question measured 47/59 ms. Answer receipt to observed follow-up measured 234/368 ms. Complete test journeys measured 1,233/2,034 ms. These distributions apply to the local deterministic text load run. The report suite audited six sets of tagged, outlined A4 PDFs. Review elapsed time stayed unchanged over its 237 ms measurement window. Repeated downloads and saved web/PDF evidence matched.

The final Chromium voice pass observed 805 ms at 1440 px, 221 ms at 1024 px, 247 ms at 390 px, and 51 ms at 390 px with microphone denial. These measure the actual Start gesture to the room's first-question render event. First PCM took 51–60 ms in the ordinary synthetic runs and 660 ms in the deliberately delayed run. The browser clock reached first playback in 109–185 ms ordinarily and 721 ms in the delayed run. Voice-linked answer acknowledgments took 14–21 ms. The interval from answer submission to observed orchestration completion was 477–485 ms. The 1440 px case used a controlled microphone burst during active playback, then repeated the question and interrupted it again without another timer allowance. The 1024 px case confirmed a second tab replaced the first mic lease while the original draft remained editable. These are individual simulated software-path samples. No acoustic latency percentile was calculated.

Type checks and builds passed. Unit and contract totals were 141 backend, 64 frontend and 48 Python tests. The full disposable integration run passed and matched 437 captured requests to Pydantic contracts. The completed Chromium suite passed 22 tests and matched 80 captured requests. Earlier full-run failures exposed a stale expected migration list and a clarification-kind bug. Both were corrected. A browser attempt during a concurrent asset rebuild timed out during registration, and the unchanged-asset rerun passed. The delayed-audio fixture was rerun with controlled input amplitudes after a fake microphone cut playback before the intended assertion.

| Gate | Status |
| --- | --- |
| A · Audit and ADR | DONE |
| B · Intelligence and evidence contracts | DONE for deterministic contracts. Human scoring calibration remains open. |
| C · Operator policy and transport limits | DONE offline. Real provider billing reconciliation remains open. |
| D · Streaming and candidate UX | DONE offline. The live media adapter was exercised through transport test doubles. |
| E · Full acceptance | PARTIAL. Chromium journeys, disposable integration, responsive screenshots and PDF checks passed. Gateway lease rotation was tested through simulated expiry in the client and reconnect fencing in integration. A full-duration Chromium expiry soak and manual assistive-technology pass remain open. |
| F · Live qualification | DONE for preparation. Live execution is BLOCKED pending fresh operator authorization and approved physical-device and billing controls. |

### Code and compatibility

| Area | Files and boundaries |
| --- | --- |
| Candidate experience | `Room.tsx`, `VoiceReady.tsx`, `VoicePanel.tsx`, `voice-device.ts`, `voice-client.ts` and `PracticeSetup.tsx` add activation, audio controls, server-clock display and confirmed drafts. Legacy/text Start retains its previous payload. |
| Speech relay | `voice/gateway.ts`, `budget.ts`, `delivery.ts` and `provider.ts` enforce reservation, cancellation, delivery tracking and Deepgram request bounds. The browser admits media through `POST /api/interviews/:id/voice-sessions` and `/api/voice`, submits via the existing command endpoint, and refreshes from owner-scoped snapshots and events. Internal reservations are redacted in the event projection. |
| Interview and assessment | `interviews/service.ts`, `worker.ts`, `intelligence.ts`, `dialogue.ts`, Python `assessment_contract.py`, `interview_provider.py` and `provider_transport.py` protect evidence and provider dispatch. New clarification questions carry the existing `CLARIFICATION` kind. Historical questions are preserved. |
| Data | Voice uses existing ordered `InterviewEvent` rows and the existing `responseStartedAt` clock. No schema migration was added. Disposable schema equivalence and legacy fixture preservation exercised the existing preparation-preferences migration. The workflow test's expected migration list was brought up to date. |

## Gate F · Prepared pilot, authorization required

Run first with a synthetic, dedicated qualification account in a separate isolated environment. Use the existing supervised worker with exact owner and interview scope, an expiring window, and `INTERVIEW_LOCAL_MAX_OPERATIONS`, `INTERVIEW_LOCAL_MAX_REQUESTS`, `INTERVIEW_LOCAL_ACCOUNT_MAX_REQUESTS` and `INTERVIEW_LOCAL_GLOBAL_MAX_REQUESTS`. The private AI service must use `INTERVIEW_PROVIDER_MODE=provider`, matching `INTERVIEW_PROVIDER_TOKEN`, a server-held `GEMINI_API_KEY`, and `INTERVIEW_PROVIDER_MODEL=gemini-3.5-flash-lite`. Confirm that exact model is supported by the approved account before use. The bounded transport admits one request per reserved dispatch, no redirects or retries, a stateless text payload up to 128,000 bytes, and up to 4,096 output tokens including thinking. Reject unexpected model, tools and streamed output at the outbound boundary. [Google Interactions token limits](https://ai.google.dev/gemini-api/docs/thought-signatures#token-limits)

For a first voice pilot, propose exactly one synthetic interview, a 20-minute authorization, at most 6 Gemini dispatches, 8 Deepgram streams in total, 240 reserved STT seconds, and 2,000 TTS characters. Set `VOICE_ENABLED`, `VOICE_TOPOLOGY=single-process`, one API replica, `DEEPGRAM_API_KEY` and private `APERTURE_VOICE_AUTHORIZATION`. Use an immutable authorization ID, one allowed owner, `maxStreams=8`, `maxInputSeconds=240`, `maxOutputCharacters=2000`, `maxMicroUsd=100000`, `sttMicroUsdPerMinute=7700` and `ttsMicroUsdPer1000=30000`. The local speech estimate ceiling is $0.10. Nominal full use under those units is about $0.091 at the configured conservative rates. Propose a separate $5 Gemini project ceiling, subject to an enforceable account budget or a proven conservative pricing bound before dispatch. The application's Gemini limits enforce dispatches and payload limits. Verify account billing limits independently. Automatic billable retries are zero for both providers. Explicit reauthorization is required for any extension, failed paid attempt or additional cases.

The operator records masked readiness, build/model versions, scopes and expiry. Confirm private AI readiness without outbound traffic, exact HTTPS origins, WSS upgrade, single media replica, operator-only secrets and a synthetic dataset. Use a direct disposable test environment for the existing preferences migration rehearsal. Review migration status, schema parity, legacy seed preservation and backup recovery before a separately authorized application database rollout. Stop immediately on a mismatched modality, uncertain provider outcome, scope change, privacy issue or cap exhaustion. Stop the worker and API to close the relay, restore `INTERVIEW_LOCAL_MODE=maintenance` and `VOICE_ENABLED=false`, and revoke pilot secrets and authorization. Keep paid reservation history for reconciliation.

### Independent human review

Use three independent raters with relevant interviewing and domain experience. Give each the same sanitized case, exact question, configured rules and submitted evidence. Blind provider/model, other scores and expected result. Score relevance, specificity, clarity, helpfulness, continuity, criterion agreement, uncertainty and Mock integrity on anchored scales. Flag unsupported attributions, invented evidence, leaked assistance and repeated generic probes as material failures. Use an independent adjudicator for disagreements. Report sample counts per format and experience band, ordinal Krippendorff’s alpha and pairwise weighted kappa, distributions, and anonymized failure examples. No human reviews were conducted for this qualification.

Measure physical devices separately on wired/USB and Bluetooth headsets, built-in microphone/speakers, Android Chromium and desktop Chromium, with normal and delayed networks. Test active barge-in, reconnect and session expiry, user permission withdrawal and background/tab changes. Capture redacted reservations, vendor usage, process timings, browser timing and acoustic measurements using approved synthetic content and separate recording consent. Measure multiple samples per condition before quoting percentiles. Zero paid requests are authorized by this implementation task.
