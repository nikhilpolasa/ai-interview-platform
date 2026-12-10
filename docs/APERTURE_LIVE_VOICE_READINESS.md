# Aperture 4.0 local voice pilot

**8 December 2026. Blocked on private Deepgram secret entry and separate owner authorization.** This setup and its rehearsal made zero Gemini and Deepgram requests. The configured application database and historical interviews were outside the run.

## Configuration and compatibility

- Gemini key definitions are present in the ignored `ai-service/.env` and `backend/.env` files. The launcher prefers a process-local value, then `ai-service/.env`, then `backend/.env`. Neither file granted broad read access to Everyone, Authenticated Users, or the built-in Users group in the Windows ACL check. The project association, credential validity, quota, and Free tier are unverified from this workstation. The owner reported Free tier in AI Studio. Deepgram was absent from the local process, user environment, and inspected application settings. The existing voice readiness check reported `DISABLED`.
- The pilot keeps the stable `gemini-3.5-flash-lite` model. Google lists structured text output and Free tier standard use. The private app uses stateless `POST /v1beta/interactions`, `store=false`, no tools, a 128,000-byte request ceiling and 4,096 output tokens including thinking. SDK serialization and the one-dispatch guard are tested locally. The exact endpoint, account access, rate limits and remaining Free tier quota still need the authorized run or owner account confirmation. The pilot avoids model substitution. [Model](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Interactions](https://aistudio.google.com/docs/interactions-overview) · [Rate limits](https://aistudio.google.com/docs/rate-limits) · [Pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite)
- Deepgram uses `nova-3` English mono `/v1/listen` with `linear16` PCM at the browser sample rate, interim Results, final segments and explicit `Finalize`. `aura-2-asteria-en` uses `/v1/speak`, 24 kHz PCM, `Speak`, `Flush`, `Flushed` and `Clear`. Both WebSockets use server-side token authentication and `mip_opt_out=true`. The opt-out parameter does not establish a retention agreement. Confirm the key's project access, quota, retention and pricing before use. Use a scoped key with an expiry where supported for future pilots. The unconfirmed non-expiring key remains an operational risk. [STT reference](https://developers.deepgram.com/reference/speech-to-text/listen-streaming) · [TTS reference](https://developers.deepgram.com/reference/text-to-speech/speak-streaming) · [Deepgram pricing](https://deepgram.com/pricing)

## Isolation and spend limits

- The dedicated launcher provisions password-protected PostgreSQL with a fresh random loopback port, verifies its identity marker and data directory, then applies the existing migrations. It runs one media backend, one private FastAPI service and the existing scoped worker. Each listener chooses an available loopback port. The frontend runs at `http://127.0.0.1`, a Chromium secure local context. The launcher owns and closes only its browser, service and database. The normal offline command continues stripping credentials and using deterministic substitutes.
- The launcher authenticates a synthetic account through the normal login endpoint, takes the owner ID from the authenticated session, creates one general-practice interview, and restricts worker dispatch to that exact owner and interview. The bootstrap route is single-use and blocked to the candidate. The pilot opens a dedicated Chromium profile at the existing interview room. Keys stay on the server. The browser gets the normal session cookie and short-lived Aperture media tickets.
- A new 20-minute `VoiceBudget` allows eight speech streams, 240 reserved STT seconds, 2,000 TTS characters and 100,000 micro-USD estimated speech cost. Rates are 7,700 micro-USD per STT minute and 30,000 per 1,000 TTS characters. The corresponding nominal full-use speech estimate is $0.0908. Reservations persist through reconnect and retain uncertain attempts. The application estimate does not cap Deepgram's actual invoice.
- Gemini has six dispatches maximum in the worker's durable budget and a separate private outbound transport counter. Expiry, size limits, the exact model and one transport attempt are enforced before dispatch. At Google's published rates, even using the full documented 1,048,576 input tokens plus 4,096 output tokens for each of six stateless text requests gives an estimated list-price ceiling of **$1.95** for this pilot's requests. That excludes other project traffic, currency, taxes, and pricing or billing changes. The proposed $5 project ceiling is separate. Google Cloud alerts-only budgets do not enforce spending. Supported spend caps suspend eligible usage using estimates and can lag, so they do not guarantee a hard invoice ceiling. Confirm the current tier, account controls and project ownership. Leave billing and plan settings as they are for this test. [Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [Budget alerts](https://docs.cloud.google.com/billing/docs/how-to/budgets) · [Spend caps](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps)

## Commands

Run from the repository root in local PowerShell.

```powershell
node backend/scripts/voice-pilot.cjs --check
node backend/scripts/voice-pilot.cjs --rehearse
```

The first command reports presence only. The second starts the isolated database, proves private FastAPI readiness with outbound dispatch disabled, substitutes deterministic providers, and checks the synthetic candidate path. Neither command needs keys. The existing frontend build, Python virtual environment, Chromium and PostgreSQL binaries are prerequisites.

After reviewing the bounds and explicitly authorizing this exact pilot, run this in a private PowerShell terminal.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\backend\scripts\voice-pilot.ps1 -Live
```

The script asks for the exact confirmation phrase and then prompts with hidden input for missing keys only. Enter secrets in that local prompt. The launcher creates no provider credential file, does not print secrets, and clears temporary environment entries when it exits. Keep any existing `.env` files ignored and accessible only to your Windows account and trusted administrators. The child Python process receives the Gemini key and private token, without the Deepgram key or database settings. Physical input starts only after the candidate grants browser permission. The initial Gemini preparation operation can occur as soon as the authorized launcher starts the worker.

Use synthetic speech and answers throughout. On READY, test microphone and speaker, then Start. The room reads the saved first question, supports interrupting playback, and saves final speech as a draft. Edit and submit it once. If an adaptive probe appears, complete it and view the report before closing the tab. Keep the room in text if permission is denied. Treat a paid failure or uncertain outcome as the end of this run. Closing the pilot tab, pressing Ctrl+C, or reaching expiry shuts down the owned stack. The local trace records Gemini dispatch count and speech reservation units under `frontend/test-results/voice-pilot`. Compare with account usage separately. The disposable DB is cleaned up on normal stop. After an abrupt exit, retain the local lock and any surviving cluster until the operator confirms the pilot processes have exited and reconciles provider usage. Rotate or revoke the dedicated speech key through its provider console when finished if it is no longer needed, and keep the regular application voice flag disabled.

## Non-billable verification

| Command | Observed result |
| --- | --- |
| `node backend/scripts/voice-pilot.cjs --check` and `npm.cmd --prefix backend run voice:qualify -- --check` | Gemini present, Deepgram missing, regular voice disabled. The PowerShell wrapper also passed in check mode using process-local `RemoteSigned`. |
| `node backend/scripts/voice-pilot.cjs --rehearse` | Actual private FastAPI readiness with outbound dispatch disabled. Authenticated exact-owner bootstrap, duplicate creation and alternate-account registration blocked, prepared READY, Start, adaptive progression and saved simulated report in Chromium. Zero provider dispatches. |
| `npm.cmd --prefix backend run typecheck` and `npm.cmd --prefix backend test` | Type check and 141 tests passed. |
| `npm.cmd --prefix frontend test` | 64 passed, including media lease rotation and replay fencing. A separate local byte-match scan found zero configured provider credentials across 11 built files. |
| From `ai-service`, `./.venv/Scripts/python.exe -B -m unittest discover -s tests` | 50 passed, including concurrent six-dispatch admission, expiry, structured serialization and provider transport substitutes. |
| `node backend/tests/run-integration.cjs --voice-only` | 15 passed, including ownership, cross-tab replacement, stale messages, expiry, durable caps and transcript correction before explicit submission. |
| `node backend/tests/run-integration.cjs --intelligence-only` | 16 passed across six formats, including saved evidence, ownership, malformed responses and bounded follow-ups. 81 captured fixture requests passed Python schema checks. |
| `node backend/tests/run-integration.cjs --serve --browser-voice` | Passed at 1440, 1024 and 390 px with deterministic full-duplex media, native fullscreen, delayed playback, barge-in, correction, second-tab replacement and mobile permission denial. |
| `node backend/tests/run-integration.cjs --serve --browser-report` | Six report/PDF cases passed, including tagged export, evidence and download parity, and ownership. |

The initial rehearsal assumed one answer always completed the session. It now follows the configured one-probe policy before checking the report. The production voice adapter remains gated behind the separate future authorization.

Physical latency, recognition quality, vendor account usage, and invoice reconciliation remain open. Local simulated audio verifies control flow and timing safeguards. Live audio quality requires separately authorized physical-device observation.
