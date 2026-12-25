#!/usr/bin/env bash
# Run only in an empty, explicitly disposable Lima guest. No host mounts.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
v=apps/server/benchmarks/validation
points=(draft sync-rollback durable published file database partial ack-accept ack-reject ack-undo replay)
case "${1:-all}" in
  all) ;;
  replay) points=(replay) ;;
  *) exit 2 ;;
esac
: "${LIMA_HOME:?Use an isolated Lima home}"
[ "${VAL_POWER_CUT:-}" = ctpower ] && [ -f "$LIMA_HOME/ctpower/lima.yaml" ] || exit 2
grep -qx 'mounts: \[\]' "$LIMA_HOME/ctpower/lima.yaml"
guest() { limactl shell --workdir / ctpower sudo -H "$@"; }
[ "$(guest hostname)" = lima-ctpower ]
[ "$(guest docker info --format '{{.Name}}')" = lima-ctpower ]
[ -z "$(guest docker ps -q)" ] && [ -z "$(guest docker volume ls -q)" ] || exit 2
. apps/server/benchmarks/validation/power-images.sh
power_images
guest docker image inspect coltex-power-test:server coltex-power-test:compiler postgres:18-alpine valkey/valkey:9-alpine >/dev/null
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
builder=(node_modules/.pnpm/esbuild@*/node_modules/esbuild/bin/esbuild)
"${builder[0]}" "$v/power-review-client.ts" --bundle --platform=node --format=esm --target=node26 --external:pg-native \
  --banner:js="import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" --outfile="$work/client.mjs"
guest mkdir -m 700 /root/review-test
guest bash -ec 'cat >/root/review-test/client.mjs' <"$work/client.mjs"
guest bash -ec 'cat >/root/review-test/hook.mjs' <"$v/power-review-hook.mjs"
guest bash -ec 'cat >/root/review-test/compose.yml' <"$v/compose-validation.yml"
guest bash -se <<'SETUP'
set -eu
cd /root/review-test
mkdir -p data/{projects,outputs}
chown -R 1000:1000 data
chmod 644 hook.mjs client.mjs
cat >.env <<'ENV'
VAL_PROJECT_NAME=coltex-validation-power
VAL_DATA_DIR=/root/review-test
VAL_SERVER_IMAGE=coltex-power-test:server
VAL_COMPILER_IMAGE=coltex-power-test:compiler
ENV
cat >compose.override.yml <<'YML'
services:
  server:
    command: ["node", "--import", "./power-hook.mjs", "src/index.ts"]
    environment:
      REVIEW_POWER_GUEST: ctpower
    volumes:
      - ./hook.mjs:/app/apps/server/power-hook.mjs:ro
YML
cat >client <<'SH'
#!/bin/bash
set -eu
cd /root/review-test
exec docker run --rm --pull never --network host -u 1000:1000 -e REVIEW_POWER_GUEST=ctpower \
  -v "$PWD/data:/data" -v "$PWD/client.mjs:/app/apps/server/client.mjs:ro" coltex-power-test:server node client.mjs "$@"
SH
chmod 700 client
docker compose up -d --no-build --pull never
SETUP
healthy() {
  power_valkey /root/review-test
  guest timeout 120 bash -ec 'until curl -fs http://127.0.0.1:3792/api/health | grep -q "\"ok\":true"; do sleep 1; done'
}
healthy
power_running /root/review-test
for point in "${points[@]}"; do
  boot=$(guest cat /proc/sys/kernel/random/boot_id)
  echo "Starting review $point on $boot"
  guest bash -ec 'cd /root/review-test; rm -f data/cut-ready data/deferred data/arm'
  guest /root/review-test/client fire "$point" </dev/null &
  runner=$!
  if ! guest timeout 70 bash -ec 'cd /root/review-test; until [ -s data/cut-ready ]; do sleep .1; done; test "$(cat data/cut-ready)" = "$1"' test "$point"; then
    echo "Unconfirmed boundary, leaving the guest running" >&2
    exit 1
  fi
  echo "Confirmed review boundary $point boot=$boot"
  limactl stop --force ctpower
  wait "$runner" || true
  limactl start --tty=false ctpower
  next=$(guest cat /proc/sys/kernel/random/boot_id)
  [ -n "$next" ] && [ "$next" != "$boot" ] || exit 1
  if [ "$point" = replay ]; then
    guest timeout 70 bash -ec 'cd /root/review-test; until [ -s data/recovering ]; do sleep .1; done; test "$(cat data/recovering)" = replay'
    echo "Confirmed replay during recovery boot=$next"
    limactl stop --force ctpower
    limactl start --tty=false ctpower
    boot=$next
    next=$(guest cat /proc/sys/kernel/random/boot_id)
    [ -n "$next" ] && [ "$next" != "$boot" ] || exit 1
  fi
  healthy
  power_running /root/review-test
  guest /root/review-test/client verify "$point"
  echo "PASS review power loss $point boot=$next"
done
