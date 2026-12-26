#!/bin/bash
# From the repo root, pass a server revision, an offline synthetic export,
# a new output directory, and optionally the duration in seconds.
set -euo pipefail
v=apps/server/benchmarks/validation
: "${VAL_SERVER_IMAGE:?set the shared local server image}" "${VAL_COMPILER_IMAGE:?set the shared local compiler image}"
test -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}"
case "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" in
  unix://*) ;;
  *) echo 'Local Docker socket required' >&2; exit 1 ;;
esac
export POSTGRES_PASSWORD="$(openssl rand -hex 24)" VALKEY_PASSWORD="$(openssl rand -hex 24)"
export STORAGE=local
export VAL_COMPOSE_FILE="$3/compose.yml"
node "$v/replay-overlay.mjs" "$1" "$3"
id="replay-$(openssl rand -hex 6)"
project="coltex-soak-$id"
data="/tmp/$project"
printf '%s\n' "$project" > "$3/project"
docker image inspect --format '{{.Id}}' "$VAL_SERVER_IMAGE" "$VAL_COMPILER_IMAGE" postgres:18-alpine valkey/valkey:9-alpine > "$3/images"
node "$v/run-soak.ts" --instance "$id" --replay-docs "$2" --webdav-container --duration "${4:-1200}" \
  --port 3878 --pg 5498 --redis 6498 --sample-seconds 10 --release-seconds 8 \
  --state "$3/private-state.json" --out "$3/result.json" --checkpoint "$3/samples.jsonl" &
pid=$!
status=0
wait "$pid" || status=$?
if test -f "$3/result.json"; then
  docker logs "$project-server-1" > "$3/server.log" 2>&1
  cp "$data/data/replay.cpuprofile" "$3/server.cpuprofile"
  VAL_DATA_DIR="$data" docker compose -f "$VAL_COMPOSE_FILE" -p "$project" down -v
else
  echo "Incomplete run, check the isolated local stack $project" >&2
  exit 2
fi
exit "$status"
