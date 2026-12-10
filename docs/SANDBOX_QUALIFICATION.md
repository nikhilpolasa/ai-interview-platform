# Sandbox qualification

**Application code execution remains unavailable.** Source and simulated control-path tests pass. A dedicated development runner produced partial JavaScript evidence, but its wall-time limit was not enforced reliably. Production isolation remains unqualified. [Sandbox design](SANDBOX.md)

## Evidence

- Five JavaScript probes passed for runtime and output, syntax rejection, non-root execution with a read-only root and no management socket, fresh workspace isolation, and external TCP denial. The wall-time probe failed. Python was not reached.
- One focused run reported a timeout but took 46.2 seconds. Another recorded the watchdog at about 149 seconds, with a three-second target. Container lifetime and timely cleanup could not be established in the latter run. A subsequent owned-container reconciliation established eventual absence.
- Source tests cover late startup acknowledgments, input fencing before cancellation, bounded output, and cleanup failures that disable further admission. These tests establish supervisor behavior under controlled conditions.

## Qualification procedure

Use an approved, dedicated Linux development runner with reviewed immutable images. Start in the repository's `sandbox/` directory. Keep application credentials, candidate data, and production databases outside the qualification environment. Take the exclusive worker lock and verify owned-container cleanup and stable host scheduling before running a probe.

```sh
sh ./qualify-local.sh --local-vm > ./qualification-report.json
sh ./qualify-repeat.sh --local-vm --javascript-timeout > ./timeout-report.json
node ./verify-report.cjs ./timeout-report.json
```

The first command prepares pinned images and runs the qualifier. For a focused follow-up, the repeat command reuses reviewed images. Use `--python-timeout` for the equivalent Python probe. Save output locally and review it before sharing. Rebuild and repin the images after changing runtime harness code.

Accept a wall-time result only when start precedes the watchdog and the evidence establishes timely cancellation, actual container lifetime, and verified cleanup. The report verifier checks the consistency of selected probe results. A passing selected probe alone cannot qualify application execution.

## Release gates

Complete focused timeout verification before running both-language isolation and resource limits, egress corroboration, concurrent workload isolation, crash recovery, and orphan cleanup. Review image provenance. After those gates pass, verify durable admission and results, ownership, budget enforcement, cancellation, and report evidence through the authenticated application. Production release still requires separate approval and qualification.
