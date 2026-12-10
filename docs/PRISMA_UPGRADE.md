# Prisma security upgrade and rollback

TASK 10, 2 November 2026. The local working tree was preserved; no commit, deployment, new migration or development database operation occurred.

## Supported fix and dependency scope

The remaining finding was [GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx): deepmerge-ts before 8 can exhaust the stack on recursive in-memory object graphs. Plain JSON cannot construct that graph. The installed path was Prisma 6.19.3 → @prisma/config 6.19.3 → deepmerge-ts 7.1.5, yielding three high package nodes from one underlying advisory. Config/CLI handling was trusted repository tooling, not a candidate-controlled HTTP operation; it remained a release blocker even though reachability was constrained. Moving the CLI to devDependencies had not removed the optional-peer production audit finding.

The queried registry still ended stable Prisma 6 at 6.19.3. [Prisma 7.10.1 release notes](https://github.com/prisma/orm/releases/tag/7.10.1) identify security dependency updates; the [official upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7) identifies driver/configuration and pool changes. A supported aligned release was chosen instead of overriding pinned deepmerge-ts across its major API boundary.

| Component | Before | After |
| --- | --- | --- |
| prisma CLI | 6.19.3 | 7.10.1, pinned devDependency |
| @prisma/client | 6.19.3 | 7.10.1, pinned |
| @prisma/config | 6.19.3 | 7.10.1, transitive |
| deepmerge-ts | 7.1.5 | 8.0.2, transitive |
| @prisma/adapter-pg | absent | 7.10.1, pinned |
| pg | absent | 8.23.1, adapter dependency locked |
| Node | tested 24.12.0 | minimum project engine now 24; tested 24.12.0 |

Both full and `--omit=dev` backend audits now report **zero** vulnerabilities. Frontend also reports zero. Public evidence: `backend/tests/security/audit-task10{,-production}.json`, `frontend/tests/security/audit-task10.json`. This is a dated registry result, not a guarantee against future/unreported flaws. Prisma 8 release-candidate prompts were not followed.

## Clean rehearsal before adoption

`node backend/tests/rehearse-prisma.cjs` created an owned marker-verified temporary backend, copied only relevant source/schema/tests/manifests, installed fresh backend dependencies with lifecycle scripts disabled, and never reused the working Prisma installation. Python/browser environments were reused read-only through explicit junctions; AI code/fixtures were copied without secrets. Inherited provider/database variables were stripped and generation used a deliberately nonconnecting placeholder URL. No .env was copied or discovered.

The candidate passed schema validation, client generation, CommonJS typecheck/build, 28 existing Node tests and the full disposable database suite (81 child scenarios, 86 records including five parents). Each migration was applied to a fresh identity-verified loopback PostgreSQL cluster, with legacy data-preservation snapshots. Sessions, credential recovery, transactions, raw queries, lifecycle races, job leases/fencing, grounded preparations, immutable reports and voice ownership/replay all passed. The cluster was stopped and removed. Evidence: `tests/security/prisma-rehearsal-result.json`. A pristine backend install found zero vulnerabilities.

Only after this result, `tests/adopt-prisma.cjs` preserved the original dependency tree and affected source/config files in an owned rollback directory, then applied the reviewed candidate. Installation used `npm install --ignore-scripts --fetch-retries=0`; validation/generation ran explicitly with a placeholder URL, not a database command. No reset, migrate dev, db push or development migration was performed.

## Runtime and schema compatibility

The existing CommonJS backend and `@prisma/client` import surface remain. The legacy `prisma-client-js` generator works in the executed 7.10.1 rehearsal; it now explicitly uses `engineType="client"` and the supported PostgreSQL adapter. It is deprecated upstream, so migration to the newer generator is a NONBLOCKING maintenance item rather than an unrelated import rewrite in this slice.

`src/lib/prisma.ts` uses PrismaPg with maximum ten connections, five-second connection timeout and 30-second idle timeout. It preserves the URL's schema selector and does not disable TLS verification. Missing configuration points to an intentionally invalid host rather than allowing pg environment defaults to choose a local database. Malformed connection URLs produce a generic error without echoing potentially credential-bearing input; a subprocess regression verifies that redaction. The tested public schema and loopback PostgreSQL are not evidence for every remote TLS/pooler/custom-schema deployment; verify CA configuration and real load separately. Never set rejectUnauthorized false to make an upgrade pass.

Entry points load quiet environment configuration before constructing the driver-backed client; imported test modules do not load development secrets. CLI configuration moved to `prisma.config.ts`, with explicit environment input and migration paths. CLI users must provide DATABASE_URL through their approved process environment; it is not implicitly loaded from a .env by this config. Generation/validation can use a nonconnecting placeholder. Runtime entry points retain their existing local dotenv behavior. All generated client/adapter/CLI versions must ship together in one reviewed artifact; restart only the service instances you own. Do not hot-swap dependencies under a running service.

An added `migrate status` and zero-diff assertion initially exposed **existing** preparation schema/migration metadata differences: SQL omitted FK actions (NO ACTION), while the Prisma schema implied other defaults; UTC now() and CURRENT_TIMESTAMP expressions were spelled differently. The source annotations were aligned to the existing migration/database definition, with no model/column/index/data migration. Existing checks, ownership constraints and immutable triggers remain. The final disposable harness confirms every migration is applied and the live synthetic database matches the schema with **no diff**. Initial failing schema-equivalence runs were not counted as passes; their owned clusters were removed normally.

## Windows engine handling

Clean and working generation completed normally, including a second generation after metadata alignment. **No Windows DLL lock was reproduced.** No process was killed, no locked file forcibly overwritten and no safety check disabled. The selected driver-backed runtime does not load the old Rust query-engine DLL; old files may remain in the preserved rollback tree. This does not prove an unrelated Prisma 6 process cannot still hold an old file. If a future install/generation reports EPERM/EACCES, stop only a known task-owned service by its normal shutdown path, or defer and preserve the installation. Never kill all node processes or disable antivirus/file safeguards.

## Rollback steps (not executed)

No database rollback is required because this upgrade changed no migration/data. Before rollback, stop only the application/workers owned by the operator; preserve any post-upgrade user edits and review diffs. Private ignored `backend/tests/security/prisma-rollback-location.json` identifies the owned backup and marker; do not publish that local metadata. Verify its resolved root is inside the OS temporary directory, has the expected rollback prefix and matching owner marker. `files.json` lists exact backed-up files and whether new files were absent originally.

Restore only those listed source/config/manifests from `files/`, preserving unrelated work. Restore the backed-up node_modules as a unit after stopping owned consumers, or perform a clean install from the original backed-up lockfile with lifecycle scripts disabled in a separate directory and generate using Prisma 6 against its original schema. Do not force-delete a locked tree. Never mix a 6.x client with the 7.x helper/config. Re-run typecheck/build, Node tests and the disposable database/browser suites before restarting. Reverting reintroduces the three high advisory nodes and their mitigation/release block; it is an availability recovery, not a security fix. Backup retention/cleanup is operator controlled; no development data is present in it. Rehearsal temporaries can be removed only after verifying their own markers and unlinking borrowed junctions first.

## Release classification

- **Resolved:** the three Prisma/config/deepmerge advisory nodes; schema annotation drift; clean-install/generation and Windows working-install compatibility in the tested environment.
- **RELEASE-BLOCKING:** actual remote DB TLS/pooler/load qualification; live speech-provider/device/acoustic/billing evidence; account-erasure/export/retention/backups; deployment TLS/WSS/proxy/mail; monitoring/restore, manual accessibility and independent human interview calibration. Existing single-process media restriction and response-budget/playout limitation still apply.
- **NONBLOCKING for this local slice:** newer Prisma generator/import migration, optional regional/language/device-preflight enhancements. They do not waive the release gates.

Final working-install command counts and controlled-vs-live distinctions are in [TESTING](TESTING.md). The executable manual browser driver and physical/acoustic checklist are in [VOICE_QUALIFICATION](VOICE_QUALIFICATION.md).
