#!/bin/sh
# Repeat only inside the same approved VM and owned source directory after reviewing changed sources.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ "$(uname -s)" != Linux ] || [ "${1:-}" != --local-vm ] || [ ! -f qualification-config.json ] || [ ! -f control-image.txt ]; then
  printf '%s\n' 'Existing local-VM qualification configuration required.' >&2; exit 1
fi
exec 9>qualification.lock
flock -n 9 || { printf '%s\n' 'Another qualification owns this worker.' >&2; exit 1; }
sh ./control-launch.sh "${2:-}"
