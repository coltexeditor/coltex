#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")"
role=${1:-}
batch=${2:-}
stages=$(node matrix.mjs stages "$role" "$batch")
if [[ ${3:-} = --plan && $# = 3 ]]; then
  node matrix.mjs plan "$role" "$batch"
  exit 0
fi
[[ $# = 2 && $EUID = 0 && $(uname -s) = Linux ]]
node matrix.mjs check "$role" "$(getconf _NPROCESSORS_ONLN)" "$(awk '/^MemTotal:/{print $2}' /proc/meminfo)"
out=out/$role
mkdir -p "$out"
exec 9>/run/coltex-dual-CANDIDATE_ID-batch.lock
flock -n 9 || { echo 'Another batch is running on this host' >&2; exit 1; }
file="$out/$batch-$(date -u +%Y%m%dT%H%M%SZ)-$$"
trap 'echo "$?" > "$file.exit"' EXIT
for stage in $stages; do
  bash stage.sh "$role" "$stage" 2>&1 | tee -a "$file.log"
done
