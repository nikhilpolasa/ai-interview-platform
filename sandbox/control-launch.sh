#!/bin/sh
# Trusted development supervisor only. The candidate containers never receive these mounts.
set -eu
runner_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
cd "$runner_dir"
case "${1:-}" in
  '') focus='' ;;
  --javascript-timeout) focus='javascript:wall-timeout' ;;
  --python-timeout) focus='python:wall-timeout' ;;
  *) printf '%s\n' 'Unsupported qualification focus.' >&2; exit 1 ;;
esac
for source in qualify.cjs supervisor.cjs docker.cjs policy.cjs qualification-config.json control-image.txt; do
  if [ ! -f "$source" ]; then
    printf 'Missing runner source/config: %s\n' "$source" >&2; exit 1
  fi
done
node_base=$(cat control-image.txt)
printf '%s\n' "$node_base" | grep -E '^.+@sha256:[a-f0-9]{64}$' >/dev/null
socket_gid=$(stat -c %g /var/run/docker.sock)
# Bootstrap is trusted, fixed code. Check actual access AS the non-root control user before loading.
# Node's normal module resolution can otherwise report MODULE_NOT_FOUND for an unreadable directory.
docker run --rm --runtime=runc --network=none --read-only --user=65532:65532 --group-add "$socket_gid" --cap-drop=ALL --security-opt=no-new-privileges --memory=384m --pids-limit=64 --cpus=1 --env "INTERVIEW_QUALIFICATION_FOCUS=$focus" \
  --mount "type=bind,src=$runner_dir,dst=/runner,readonly" \
  --mount type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock \
  "$node_base" node -e '
    const fs = require("node:fs");
    try {
      fs.accessSync("/runner", fs.constants.R_OK | fs.constants.X_OK);
      for (const name of ["qualify.cjs", "supervisor.cjs", "docker.cjs", "policy.cjs", "qualification-config.json"])
        fs.accessSync("/runner/" + name, fs.constants.R_OK);
    } catch {
      console.error("UNAVAILABLE: /runner source/config mount is unreadable by UID 65532. Check the staged directory traversal and source/config read permissions; do not change home-directory or Docker-socket permissions.");
      process.exit(2);
    }
    process.argv = [process.execPath, "/runner/qualify.cjs", "/runner/qualification-config.json"];
    require("/runner/qualify.cjs").main({focus: process.env.INTERVIEW_QUALIFICATION_FOCUS || null}).catch(() => {
      console.error("UNAVAILABLE: qualification infrastructure failed."); process.exitCode = 1;
    });
  '
