# Phase 3B Linux CI verification

14 November 2026 checkpoint: configuration prepared and full database/browser coverage verified locally; **no GitHub Actions run has been executed from this session**. The local repository had no `.github` directory or tracked workflow to extend. The single new workflow is `.github/workflows/phase3b-integration.yml`; its job is `phase3b-linux` (Guarded PostgreSQL and authenticated Chromium), on the standard `ubuntu-24.04` hosted runner. No paid runner, external database, provider credential or repository secret is configured. Normal GitHub account Actions quotas still apply.

## Commands configured for Linux

The job installs PostgreSQL 16 tooling using the Ubuntu package manager, Node 24, Python 3.13, locked Node dependencies (`npm ci --ignore-scripts` for backend/frontend), existing `ai-service/requirements.txt` into a venv, Prisma Client via `node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma`, and the locked Playwright Chromium binary using `npx --no-install playwright install --with-deps chromium`. Package installation and generation occur only in the disposable CI checkout, not the local installation.

The job runs these existing commands:

1. `npm --prefix backend run typecheck`, `npm --prefix backend run build`, `npm --prefix backend test`.
2. `npm --prefix frontend run build`, `npm --prefix frontend test`, `npm --prefix backend run test:code-browser`.
3. From `backend`, `npm run test:integration`: the full existing PostgreSQL/migration/authentication/lifecycle regression harness.
4. From `backend`, `node tests/run-integration.cjs --web-only`: the same provisioner and complete authenticated browser harness, including registration and Phase 3B. The focused `--web-only --coding-only` command remains available for diagnosis. This step also runs after database assertions fail, provided prerequisite steps succeeded and the job is not canceled, so the two results are recorded separately.

`PG_BIN=/usr/lib/postgresql/16/bin` selects installed binaries; the nonroot runner invokes `initdb`, not sudo. No PostgreSQL URL is supplied by CI. The existing harness generates a loopback port, temporary directory and owner token, verifies responding server identity before migrations, verifies migration preservation/schema equivalence, and applies schema changes exclusively to that fresh cluster. It strips inherited provider/database configuration. Missing tooling/identity fails closed. This avoids the Windows restricted-token path but has not yet been demonstrated on GitHub Actions.

## Authenticated assertions verified locally

`web.test.cjs` reuses its registration, email verification, session restoration, Express app, background jobs and real Prisma database. `phase3b-journey.cjs` is called only from this guarded harness. It covers:

- JavaScript in CODING_ONLY and TypeScript in coding-enabled CUSTOM; both omit resume/JD context.
- Save source, run real browser public fixtures, wait for persisted observation acknowledgment, reload, pause, reload again, resume and submit the selected artifact with an explanation.
- Anonymous access returns 401; another verified candidate receives 404 for workspace/report/read and a forged artifact mutation. A technical-only Custom session has no coding workspace and rejects `run_code`.
- Persisted attempt references the exact artifact event/hash and frozen problem/version. Reload restores output. Final report references the same artifact and attempt, retains `BROWSER_REPORTED_UNTRUSTED` and `authoritative:false`, and equals its stored immutable summary.
- A failing JavaScript preview and a passing TypeScript preview both yield the deterministic reasoning fixture score of 7, with null scores before answer submission. These checks demonstrate independence from reported pass/fail; they do not calibrate AI evaluation. AI/mail remain deterministic substitutes; code execution runs in Chromium.

The full run validates all captures with `--practice-web`; the focused Python reference validator uses `--coding-web` to require dialogue and artifact-evaluation API captures and validates every captured request against its real Pydantic schema. It does not start FastAPI or make provider calls. Existing full-suite/SQL validation coverage remains unchanged.

## Cleanup and evidence

Each harness invocation runs its existing finally cleanup: stop only its own verified cluster, confirm stop status, validate the owned directory/token before removing it. CI sets TMPDIR to a dedicated job-local folder. An `always()` step fails if an `interview-pg-*` directory remains; it does not delete unknown directories or kill unrelated processes. Abrupt runner termination can prevent finally cleanup; GitHub runner disposal is then the last boundary, and cleanup must not be claimed from a canceled run.

Synthetic command logs are uploaded as `phase3b-linux-results`, retained for seven days. Raw captures, database files, environment variables, credentials and screenshots are not uploaded by this workflow. The two harness logs must show both passing assertions and `Stopped and removed owned disposable PostgreSQL cluster.` before marking qualification complete. Browser evidence is best-effort browser behavior, not hardened sandbox qualification. No Task 13 runtime, new language, or SQL behavior is changed.

## Local evidence history and remaining Linux blocker

- `node --check` passed for `run-integration.cjs`, `web.test.cjs` and `phase3b-journey.cjs`; YAML parsed using existing PyYAML; modified Python validator parsed without importing provider modules. This is not an Actions schema/actionlint run.
- Backend `node --test tests/safety.test.cjs tests/database-config.test.cjs tests/artifact-contracts.test.cjs`: **9 passed**. Backend `npm.cmd run test:code-browser`: **5 passed**, using real Chromium JavaScript/TypeScript execution and no external network requests.
- Earlier restricted-token local `node tests/run-integration.cjs --web-only --coding-only`: **exit 1 before test execution**, Windows `initdb.exe` errors `could not create restricted token: error code 87` / `could not re-execute with restricted token: error code 3`. The harness reported removal of its owned temporary cluster. No development database was used.
- The stale workflow-version replay test is corrected and passed in the full local disposable-database suite. Concurrent replay creates exactly one `code.run.browser` event. Workspace/room receipts now synchronize their current version immediately.
- The v2 legacy UNAVAILABLE compatibility defect is now corrected in the data-only metadata adapter. Task 13 server-execution admission still rejects v2, and no execution adapter was enabled. The full local DB suite passed and validated 419 private requests against real Pydantic schemas.
- The first real focused browser run exposed a JSONB key-order defect in argument binding. After fixing it, the full authenticated browser suite passed all 18 tests, validated 85 captured requests, and confirmed owned-cluster cleanup. These are Windows local results, not Linux evidence. Browser preview checks now include a reversed-key and valid-pair regression.

No GitHub CLI or connected GitHub Actions API is available in this session, and the workflow plus much of the tested local application is uncommitted/untracked. A hosted checkout cannot execute this working tree. The user's no-commit/no-push constraint prevents publishing it here. **There is no CI run URL, Linux PostgreSQL result or Linux cleanup result to report.** Local authenticated PostgreSQL/browser results are now recorded in [MVP_READINESS](MVP_READINESS.md).

After the application and workflow are reviewed and published through an authorized change, use the pull-request trigger, or run the workflow manually once its `workflow_dispatch` definition is available on the default branch. See [GitHub manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) and the [Playwright CI dependency procedure](https://playwright.dev/docs/ci). Read actual job logs/artifacts before updating roadmap qualification status. Production deployment, code-runner qualification and additional runtimes are outside this change.
