#!/bin/sh
# No candidate execution: inspect and remove ONLY this qualification worker's labeled containers.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)"
if [ "$(uname -s)" != Linux ] || [ "${1:-}" != --local-vm ]; then exit 1; fi
# Reuse the existing operator-owned inode; Docker-group access does not imply file ownership.
exec 9<qualification.lock
flock -n 9 || { printf '%s\n' 'Qualification is still active; no diagnostic mutation performed.' >&2; exit 1; }
worker=$(sed -n 's/.*"workerId":"\([a-f0-9]\{32\}\)".*/\1/p' qualification-config.json)
printf '%s\n' "$worker" | grep -E '^[a-f0-9]{32}$' >/dev/null
docker_local() { command timeout --kill-after=2s 20s docker --host unix:///var/run/docker.sock "$@"; }
printf '%s\n' 'stage=LIST_OWNED'
ids=$(docker_local ps -aq --no-trunc --filter "label=org.interview.supervisor=$worker" --filter label=org.interview.policy=isolated-runner-v1)
if [ -z "$ids" ]; then printf '%s\n' 'No owned candidate containers remain.'; exit 0; fi
for id in $ids; do
  printf '%s\n' "$id" | grep -E '^[a-f0-9]{64}$' >/dev/null
  printf 'stage=INSPECT id=%s\n' "$id"
  docker_local inspect --format '{{.Id}} runtime={{.HostConfig.Runtime}} running={{.State.Running}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} pid={{.State.Pid}}' "$id"
  # These are precisely the worker/policy-owned ephemeral candidates, never unrelated VM containers.
  # Keep daemon diagnostics visible here; no logs, source, input, output or credentials are read.
  printf 'stage=KILL id=%s\n' "$id"
  if ! docker_local kill --signal=KILL "$id"; then printf '%s\n' 'Owned-container kill failed; attempting force removal.' >&2; fi
  printf 'stage=REMOVE id=%s\n' "$id"
  docker_local rm --force "$id"
done
printf '%s\n' 'stage=VERIFY_ABSENCE'
remaining=$(docker_local ps -aq --no-trunc --filter "label=org.interview.supervisor=$worker" --filter label=org.interview.policy=isolated-runner-v1)
if [ -n "$remaining" ]; then printf '%s\n' 'UNAVAILABLE: owned containers remain.' >&2; exit 1; fi
printf '%s\n' 'No owned candidate containers remain.'
