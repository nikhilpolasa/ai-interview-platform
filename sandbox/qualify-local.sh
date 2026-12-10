#!/bin/sh
# Run manually on the dedicated development VM with Docker-administration permission.
# No host packages/settings are installed or changed. Never run this on the application host.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ "$(uname -s)" != Linux ] || [ "${1:-}" != --local-vm ]; then
  printf '%s\n' 'Use only on the approved dedicated Linux VM: sh qualify-local.sh --local-vm' >&2
  exit 1
fi
if [ -e qualification-config.json ]; then
  printf '%s\n' 'Existing qualification config retained. Use the repeat command in docs/SANDBOX.md.' >&2
  exit 1
fi
exec 9>qualification.lock
flock -n 9 || { printf '%s\n' 'Another qualification owns this worker.' >&2; exit 1; }
docker info >/dev/null
docker pull node:24-bookworm-slim >&2
docker pull python:3.13-slim-bookworm >&2
node_base=$(docker image inspect node:24-bookworm-slim --format '{{index .RepoDigests 0}}')
python_base=$(docker image inspect python:3.13-slim-bookworm --format '{{index .RepoDigests 0}}')
node_version=$(docker image inspect "$node_base" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^NODE_VERSION=//p')
python_version=$(docker image inspect "$python_base" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^PYTHON_VERSION=//p')
for image in "$node_base" "$python_base"; do printf '%s\n' "$image" | grep -E '^.+@sha256:[a-f0-9]{64}$' >/dev/null; done
for version in "$node_version" "$python_version"; do printf '%s\n' "$version" | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' >/dev/null; done
worker=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
docker build --build-arg BASE_IMAGE="$node_base" --build-arg RUNTIME_VERSION="$node_version" -f images/javascript.Dockerfile -t "interview-task13-js:$worker" images >&2
docker build --build-arg BASE_IMAGE="$python_base" --build-arg RUNTIME_VERSION="$python_version" -f images/python.Dockerfile -t "interview-task13-python:$worker" images >&2
node_id=$(docker image inspect "interview-task13-js:$worker" --format '{{.Id}}')
python_id=$(docker image inspect "interview-task13-python:$worker" --format '{{.Id}}')
printf '{"workerId":"%s","runner":{"policyVersion":"isolated-runner-v1","developmentOnly":true,"dedicatedHost":true,"images":{"javascript":{"digest":"%s","version":"%s"},"python":{"digest":"%s","version":"%s"}}}}\n' "$worker" "$node_id" "$node_version" "$python_id" "$python_version" > qualification-config.json
printf '%s\n' "$node_base" > control-image.txt
# This trusted CONTROL container deliberately has Docker administration. It is not a candidate sandbox.
# Candidate containers are separately created by the fixed gVisor specification with zero host mounts.
sh ./control-launch.sh
