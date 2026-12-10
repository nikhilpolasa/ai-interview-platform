# Aperture voice pilot failure and repair

## Findings

The first real pilot displayed the interviewer's question without audible speech, appeared to stop listening during the candidate's answer, and presented too many equal-weight controls. The retained content-free pilot summary shows one Gemini dispatch and **two STT reservations, 14.9 seconds apart, with zero TTS reservations**. The missing speech did not reach the normal reserved TTS dispatch path. The summary has no browser trace or socket reason to identify the exact browser event that stopped it. The 12-second allowance and a muted speaker cannot explain an absence of a TTS reservation in that run. The 60-second STT lease cannot explain two starts only 14.9 seconds apart by itself.

The previous client could mark an event handled before the gateway had admitted media, dispatch based on WebSocket OPEN before the application `ready`, and queue the initial STT handshake ahead of the first question. It also armed microphone energy cancellation on a pending TTS request, marked “speaking” as soon as it received `speech.start`, and rejected PCM buffered more than eight seconds ahead even though the relay accepts longer outputs. These are reproducible failure paths. The old artifact does not distinguish them from other pre-dispatch causes. The new client pins the question before opening media, waits for the gateway `ready`, and sends queued speech before opening STT. Raw mic energy can cut only audio that has reached browser output.

The recognizer previously closed a draft on Deepgram `speech_final`, the normal pause signal. The wire adapter now distinguishes stable segments and a `from_finalize` response. The gateway retains the recognizer across pauses, deduplicates stable segments by start time, orders them before composition, and treats manual Finish as the boundary for flushing speech. The existing hard STT limit still closes the stream, retains stable text, and shows an explanation. Only the independent authenticated Submit command creates an answer and assessment job. Browser-backed drafts retain stable text and manual corrections on refresh. A dropped connection can restore a previously persisted draft, and a reserved uncertain dispatch is fenced from automatic redial. [Deepgram endpointing and interim results](https://developers.deepgram.com/docs/understand-endpointing-interim-results)

## Question delivery

```mermaid
sequenceDiagram
    participant C as Chromium
    participant G as Authenticated voice gateway
    participant D as Interview and reservation records
    participant T as Aura-2 adapter
    C->>G: Candidate Start and admitted media session
    G-->>C: ready
    C->>G: speak saved event before listen
    G->>D: Check owner and turn, reserve exact saved text
    G->>T: Speak and Flush
    T-->>G: Bounded PCM frames and Flushed
    G-->>C: Output epoch and PCM
    C->>C: AudioBufferSource through gain and output analyser
    C-->>G: First nonzero frame observed on running graph
    C-->>G: Completed or interrupted delivery receipt
    G->>D: Close first-reading allowance, preserve saved turn
```

The frontend resumes its audio context from Start or explicit replay. It displays “Interviewer speaking” only after its output graph measures nonzero samples with the context running. This is measured software output, with no microphone loopback or acoustic assertion. The adapter still uses Aura-2 Asteria, 24 kHz linear16, Speak, Flush, Flushed and Clear. The buffer cap follows the relay PCM limit. Empty synthesis or failed playback shows “Couldn’t play the question” with explicit recovery. Replaying remains a separately budgeted action. The 12-second first-reading allowance remains bounded server-side. At its deadline the response clock resumes, while already-bounded audio can finish. Silence or failed synthesis does not generate a completed-drain receipt. The new pilot audit captures content-free delivery receipts alongside reservations. [Deepgram streaming synthesis](https://developers.deepgram.com/reference/text-to-speech/speak-streaming)

## Candidate answer

```mermaid
stateDiagram-v2
    [*] --> Listening: permission, verified voice lease
    Listening --> Listening: AudioWorklet PCM, interim or stable transcript segment
    Listening --> Listening: natural silence or broadcast interruption
    Listening --> Review: Finish answer and bounded flush
    Listening --> Review: time cap, preserve stable draft
    Listening --> Text: mic/device/socket loss or text selected
    Review --> Review: explicit correction, refresh restores draft
    Review --> Submitted: explicit authenticated Submit only
    Text --> Submitted: explicit authenticated Submit only
    Submitted --> [*]: existing assessment and next turn
```

The primary voice action is Finish answer. The editor shows one voice draft and retains manual changes. Submit is unavailable during active capture or flush. The compact voice strip shows the current activity, repeat or interrupt, mute and text fallback. Device controls and optional captions live under More. READY keeps consent and microphone/speaker tests, with devices disclosed on demand. The existing interview, SQL/coding, evidence and report contracts are preserved. No migration was added.

## Offline evidence

| Command | Verified result |
| --- | --- |
| `npm.cmd --prefix backend run typecheck` and `npm.cmd --prefix backend test` | Type check and 141 tests. Socket substitutes cover Deepgram payloads, empty and invalid audio, cancellation, stale output, and provider failures. |
| `npm.cmd --prefix frontend test` and `npm.cmd --prefix frontend run build` | 66 tests and build. The client holds speech until gateway admission, sends it before STT, reports empty audio as a failure, and releases the capture path when the audio context cannot run. |
| From `ai-service`, `./.venv/Scripts/python.exe -B -m unittest discover -s tests` | 50 tests with provider substitutes. |
| `node backend/tests/run-integration.cjs` | Full disposable workflow suite, including 16 voice tests. The 59-second hard expiry is simulated with segments at 0, 30 and 57 seconds. Verified ordering, retained drafts and zero additional dispatches after expiry. 434 captured AI requests matched Python contracts. |
| `node backend/tests/run-integration.cjs --web-only` | 22 Chromium tests, including voice review, ownership, recovery, text workflow, Mock secrecy, Practice feedback and SQL/coding. |
| `node backend/tests/run-integration.cjs --serve --browser-report` | Six tagged PDF cases with saved evidence, repeat download and ownership checks. |
| `npm.cmd --prefix backend run dev:offline -- --browser-voice` | Browser waveform observation with a running AudioContext, persisted question parity, one GENERATE job, delayed PCM, repeated interruption, and a 13-second real-time pause sequence split into 2, 4 and 7 seconds. Followed by explicit Finish, correction and submission. The permission-denied case used text without any media reservations. |

The final Chromium run measured Start to first question render at 292 ms (1440 px), 145 ms (1024 px), 153 ms (390 px), and 117 ms (390 px with microphone permission denied). TTS request to playback-clock observation for the first question was 155 ms, 728 ms with a deliberately delayed fixture, and 130 ms. Manual Finish to transcript review was 36–51 ms. These are individual local measurements using mocked providers. [Timing samples](../frontend/test-results/aperture-voice-repair/metrics.json)

A frontend run concurrent with the browser harness hit the five-second timeout in `InteractiveWorkspace.test.tsx`. An isolated rerun passed all 66 tests. Repository-wide `git diff --check` reported two pre-existing trailing-whitespace lines in `backend/prisma/schema.prisma` at lines 146 and 153.

### Visual comparison

| Width | Before | Repaired |
| --- | --- | --- |
| 1440 px | [Active voice](../frontend/test-results/aperture4-voice/1440-speaking.png) | [READY](../frontend/test-results/aperture-voice-repair/1440-ready.png), [replay after playback failure](../frontend/test-results/aperture-voice-repair/1440-playback-recovery.png) |
| 1024 px | [Transcript review](../frontend/test-results/aperture4-voice/1024-review-transcript.png) | [Review and submit](../frontend/test-results/aperture-voice-repair/1024-review-transcript.png) |
| 390 px | [Active voice](../frontend/test-results/aperture4-voice/390-speaking.png) | [Speaking with one draft](../frontend/test-results/aperture-voice-repair/390-speaking.png), [permission denied](../frontend/test-results/aperture-voice-repair/390-denied-text-fallback.png) |

The inspected mobile screenshots keep the question and voice action in one page flow and use one draft editor. Automated axe checks cover the review state at all three widths with reduced motion. Native Chromium zoom at 200% and 400% reflows the page without horizontal scrolling. At 400%, the question and remaining controls continue below the fold. [200% browser zoom](../frontend/test-results/aperture-voice-repair/chromium-zoom-200.png) · [400% browser zoom](../frontend/test-results/aperture-voice-repair/chromium-zoom-400.png) · [Content-free browser traces](../frontend/test-results/aperture-voice-repair/metrics.json)

## Qualification boundary

Provider and browser mocks use synthetic text and audio, disposable PostgreSQL, and local-only routes. This repair used no outbound Gemini or Deepgram requests and ran exclusively on disposable interview data. The live retest requires fresh authorization. Listen for saved question parity and actual sound, speak with natural pauses, interrupt once, then explicitly finish, correct and submit. Physical microphone behavior, device gain and echo, Deepgram availability and transcript quality, network reliability, quota and actual billing remain open. The timed pause sequence ran in real time. The 59-second expiry used a controlled clock. Long physical capture and background-tab behavior remain unqualified.
