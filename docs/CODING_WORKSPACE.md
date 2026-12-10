# Phase 3B — Coding workspace

MVP completion update, 14 November 2026: the full local authenticated PostgreSQL/Chromium journey now passes, including JS/TS execution, reload, pause/resume, ownership/category denial, submitted-artifact associations and report/scoring-independence checks. [MVP_READINESS](MVP_READINESS.md) records exact results and startup prerequisites. Browser arguments now follow fixed problem signatures so JSONB key reordering cannot swap parameters; pair-sum accepts any valid pair. The version-2 legacy UNAVAILABLE metadata path works while Task 13 server admission still rejects v2. This closes Phase 3B for the scoped local JS/TS MVP; Linux CI and live-provider/device qualification remain separate pending checks.

Implementation checkpoint: 14 November 2026. This extends the coding artifact and the existing durable interview workflow. It does not enable Task 13 or any application-host execution service.

## Runtime selection

The editor supports Python, JavaScript, TypeScript, Java, C and C++ source templates. The current browser execution availability is deliberately narrower:

| Language | Editor/starter | Run Code | Runtime and trust |
| --- | --- | --- | --- |
| JavaScript | Available | Available | Native browser worker, candidate-controlled, untrusted observation |
| TypeScript | Available | Available | Local TypeScript 6 single-file transpilation followed by the JavaScript worker; type checking is not performed |
| Python | Available | Unavailable | Pyodide is an open-source WebAssembly CPython option with a documented worker model, but it is not wired into this execution path |
| Java | Available | Unavailable | No local isolated browser runtime qualified |
| C | Available | Unavailable | No local isolated browser runtime qualified |
| C++ | Available | Unavailable | No local isolated browser runtime qualified |

The choice for the first runnable slice is native JavaScript workers and the already-present TypeScript compiler. It avoids a remote judge, paid service, runtime download or application-host execution. Pyodide was reviewed as a practical Python/WASM option; its official documentation recommends a module worker, but this repository does not yet have a verified packaged worker/runtime flow. For C/C++, [Emscripten](https://github.com/emscripten-core/emscripten) can compile to WebAssembly, but it brings an LLVM/Binaryen compiler toolchain plus a generated JavaScript runtime; none is present in this browser app. For Java, [TeaVM](https://www.teavm.org/docs/wasm-gc-backend/loader.html) compiles Java bytecode to WebAssembly GC and [CheerpJ](https://cheerpj.com/docs/overview) provides a browser JVM, but both add a separate Java compile/runtime distribution and licensing/deployment review; CheerpJ's free-use terms are conditional, so this product cannot assume eligibility. We did not install or bundle any of these toolchains. No unsupported option is presented as runnable. Other official references: [Pyodide worker usage](https://pyodide.org/en/stable/usage/webworker.html), [TypeScript transpileModule](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html), and [sandboxed iframe origin behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/iframe#sandbox).

## Browser execution boundary

The app loads only its own static `code-runner.html`, embedded with `sandbox="allow-scripts"` and without `allow-same-origin`. Its CSP denies network connections, forms, object loads and navigation; a trusted worker bootstrap is passed as data. The runner executes public fixtures in fresh workers. Candidate source is data passed to a worker function, not interpolated into the worker bootstrap. Candidate code receives only the current public input, not cookies, tokens, interview APIs, hidden tests or database state. TypeScript transpilation runs in the app bundle before source enters the opaque-origin frame; no authentication/session object is passed to the compiler.

The parent page owns a 1.5-second per-case watchdog and disposes the frame/worker on timeout, cancellation or unmount. Source is limited to 3,500 characters, public fixtures to four, stdout and individual results to 4,000 characters, and persisted observations to 16,000 serialized characters. Every run uses a fresh worker per fixture. Output and runtime errors are bounded. Public cases are intentionally visible and are not a confidential grading suite.

These controls provide origin separation and best-effort browser resource control, **not a hardened execution sandbox**. Browsers expose no portable hard per-worker memory quota; hostile code can allocate aggressively before the watchdog runs and may destabilize the tab/browser. The watchdog itself depends on browser scheduling. Browser-engine vulnerabilities remain possible. Do not use this feature for confidential code, trusted grading, hiring decisions or arbitrary production workloads. A separately hosted, verified gVisor/microVM runner remains a separate release gate. No code is executed by Express/FastAPI or against a platform database.

## Versioned problem and language contracts

New coding question snapshots use `interactive-catalog-v2`, problem version 2, frozen public tests and starter source for all six languages. Existing version-1 `question.ready` snapshots and immutable reports are not rewritten. JavaScript/TypeScript availability is explicit in each snapshot as `AVAILABLE_UNTRUSTED`; unavailable engines are explicit per language. `save_artifact` accepts all six bounded source formats, while the client refuses Run Code for unavailable runtimes.

The existing `run_code` command remains owner scoped and idempotent. An optional bounded `observation` records status, browser-reported duration/output, engine label and public case results. The server validates limits, public case IDs, uniqueness and language/engine association against the server-frozen problem and saved artifact. It stamps `provenance=BROWSER_REPORTED_UNTRUSTED`, `authoritative=false`, problem version, artifact event ID and canonical source hash. It does not validate the truth of reported outputs or convert these values into progression, rubric scores or server verdicts. Omitting `observation` preserves the legacy UNAVAILABLE event path. The report freezes matching observations only when the exact artifact revision is submitted and labels them untrusted.

The ordinary answer composer remains the submission path: save a revision, then submit the candidate's explanation. It asks for approach, edge cases and complexity through the existing coding problem/dialogue/evaluation contracts. AI review receives saved source and explanation, not the claimed test result as verified fact. Correctness reasoning remains distinct from execution evidence. SQL practice remains on its separate SQLite/WASM path and is unchanged.

## Verification and release gates

Run browser runtime tests from `backend` with `npm run test:code-browser`. They use Chromium and the local Vite app, with no API calls or database. Run backend contract tests with `node --test tests/artifact-contracts.test.cjs`. The authenticated database persistence/report journey lives in `tests/interactive.test.cjs` and requires the guarded disposable PostgreSQL runner (`npm run test:integration`); never point it at a development database.

Current verified runtime coverage: JavaScript and TypeScript positive fixtures, syntax/runtime errors, infinite loop timeout, output cap, cancellation, iframe cleanup, unsupported Python/Java fail-closed behavior, no Node/DOM globals and denied network requests. Database persistence/report and authenticated UI journeys now pass using the unchanged provisioner outside the Windows restricted-token context; both owned clusters were stopped/removed. Linux CI remains unexecuted. Python, Java, C and C++ execution are unavailable. Manual review remains required for browser/version compatibility, accessibility, memory exhaustion behavior, production response CSP/TLS and whether this best-effort preview is acceptable in the target threat model.
