#!/usr/bin/env bash
# Host-side destructive test for one explicitly disposable Lima guest.
# No shared mounts, no cloud hosts and no access to the host Docker daemon.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
: "${LIMA_HOME:?Use an isolated Lima home}"
case "${1:-cleanup}" in
  cleanup) points=(before clone swapped guarded restore cleanup) ;;
  opening) points=(opening) ;;
  *) exit 2 ;;
esac
[ "${VAL_POWER_CUT:-}" = ctpower ] && [ -f "$LIMA_HOME/ctpower/lima.yaml" ] || exit 2
grep -qx 'mounts: \[\]' "$LIMA_HOME/ctpower/lima.yaml"
guest_script() { guest bash -c "$(cat)" test "$@"; }
guest() { limactl shell --workdir / ctpower sudo -H "$@"; }
[ "$(guest hostname)" = lima-ctpower ]
[ "$(guest docker info --format '{{.Name}}')" = lima-ctpower ]
[ -z "$(guest docker ps -q)" ]
# A hard cut can leave a nameless exited container visible to "ps -a"
# even after Compose removes the project. Never accept unrelated metadata.
# Also recognize nameless, exited clients left by the four HTTP response
# cuts in run-review-power-cut.sh. Require their exact command and image.
guest bash -se <<'INVENTORY'
set -euo pipefail
docker ps -a --no-trunc --format '{{.ID}}|{{.State}}|{{.Label "com.docker.compose.project"}}|{{.Names}}|{{.Image}}|{{.Command}}' |
while IFS='|' read -r id state project name image cmd; do
  test "$state" = exited
  if [ "$project" = powercheck ]; then
    # Only exact nameless remnants from the preceding suite in this VM.
    test -z "$name"
    printf '%s|%s|%s\n' "$id" "$image" "$cmd" | sha256sum | grep -Fxqf /root/power-inventory
    continue
  fi
  test -z "$name"
  # Compose builds can bake their project label into one-off clients.
  inherited=$(docker image inspect -f '{{with .Config.Labels}}{{index . "com.docker.compose.project"}}{{end}}' coltex-power-test:server)
  test "$project" = "$inherited"
  test "$image" = coltex-power-test:server
  case "$cmd" in
    '"docker-entrypoint.sh node client.mjs fire sync-rollback"'|'"docker-entrypoint.sh node client.mjs fire ack-accept"'|'"docker-entrypoint.sh node client.mjs fire ack-reject"'|'"docker-entrypoint.sh node client.mjs fire ack-undo"') ;;
    *) exit 1 ;;
  esac
done
INVENTORY
[ -z "$(guest docker volume ls -q)" ]
. apps/server/benchmarks/validation/power-images.sh
power_images
guest docker image inspect ct-rc-local:old coltex-power-test:server coltex-power-test:compiler postgres:18-alpine valkey/valkey:9-alpine >/dev/null
guest mkdir -m 700 /root/power-test
base=/root/power-test
git archive v0.0.6 coltex docker-compose.yml Caddyfile services/compiler/Dockerfile | guest tar --no-same-owner -xC "$base"
guest_script <<'SETUP'
set -eu
cd /root/power-test
git init -q
mkdir -p /root/power-bin data/{outputs,projects}
chown -R 1000:1000 data
umask 077
cat >.env <<EOF
COMPOSE_PROJECT_NAME=powercheck
COLTEX_BIND=127.0.0.1
COLTEX_IMAGE_TAG=v0.0.6
COLTEX_EDITION=standard
POSTGRES_PASSWORD=$(openssl rand -hex 24)
VALKEY_PASSWORD=$(openssl rand -hex 24)
COMPILE_CONCURRENCY=1
EOF
cat >docker-compose.override.yml <<'EOF'
services:
  server:
    image: ct-rc-local:old
  compiler:
    image: coltex-power-test:compiler
EOF
git add coltex docker-compose.yml docker-compose.override.yml services Caddyfile
git -c user.name=Test -c user.email=test@example.invalid commit -qm old
git tag v0.0.6
docker compose up -d --no-build --pull never
for n in {1..60}; do curl -fs http://127.0.0.1:3690/api/health && break; sleep 1; done
curl -fs http://127.0.0.1:3690/api/health
docker compose exec -T postgres psql -X -U coltex -d coltex -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE sentinel AS SELECT 42 AS n;
CREATE TABLE ballast AS SELECT i,repeat('z',1700) AS v FROM generate_series(1,250000) i;
INSERT INTO "user" (id,name,email) VALUES ('owner','Power','owner@example.invalid');
INSERT INTO projects (id,name,owner_id) VALUES ('testproject1','Test','owner');
INSERT INTO project_docs (id,project_id,path) VALUES ('document','testproject1','main.tex');
SQL
docker compose exec -T server sh -ec 'mkdir /data/projects/testproject1; echo persistent >/data/projects/testproject1/main.tex'
docker compose exec -T postgres psql -X -U coltex -d coltex -Atc "select oid from pg_database where datname='coltex'" > /root/source-oid
# Stop at boundaries without adding hooks to production. Only this CLI
# invocation sees this wrapper. On reboot, systemd uses real Docker.
cat >/root/power-bin/docker <<'SH'
#!/bin/bash
set -euo pipefail
hit() {
  test -s .git/coltex-upgrade/state
  case "$POINT $(cut -d ' ' -f1 .git/coltex-upgrade/state)" in
    'restore restoring'|'swapped switching'|'before cloning'|'clone cloning'|'guarded installing'|'opening opening'|'cleanup opening') ;;
    *) exit 1 ;;
  esac
  echo "$POINT" >/run/coltex-cut
  sleep 240
  exit 1
}
case "$1 $2" in
  'compose pull'|'image rm') exit 0 ;;
  'compose up')
    if [ "$POINT" = restore ] && [[ "$*" = *"--no-deps valkey compiler server" ]]; then
      /usr/bin/docker "$@"
      exit 1
    fi ;;
  'compose config')
    if [ "$POINT" = guarded ] && [ "$3" = --services ] && grep -qs '^installing ' .git/coltex-upgrade/state; then
      for n in {1..30}; do
        if curl -fs http://127.0.0.1:3690/api/health | grep -q '"maintenance":true'; then
          test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3690/)" = 503
          hit
        fi
        sleep 1
      done
      exit 1
    fi ;;
  'exec -i')
    sql=$(cat)
    case "$POINT $sql" in
      'opening ALTER DATABASE coltex RESET coltex.upgrade_guard')
        /usr/bin/docker compose stop server
        hit ;;
      'cleanup DROP DATABASE coltex_old_'*)
        /usr/bin/docker compose exec -T postgres psql -U coltex -d coltex -v ON_ERROR_STOP=1 -c 'INSERT INTO sentinel VALUES (43)'
        hit ;;
      'clone CREATE DATABASE '*)
        printf '%s\n' "$sql" | /usr/bin/docker "$@" &
        copy=$!
        for n in {1..60}; do
          if /usr/bin/docker compose exec -T postgres psql -U coltex -d postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE state='active' AND query LIKE 'CREATE DATABASE coltex_stage_%'" | grep -q '^1$'; then
            hit
          fi
        done
        wait "$copy"; exit 1 ;;
    esac
    printf '%s\n' "$sql" | /usr/bin/docker "$@"
    case "$POINT $sql" in
      'restore BEGIN; ALTER DATABASE coltex RENAME TO coltex_stage_'*|'before ALTER DATABASE coltex ALLOW_CONNECTIONS false'|'swapped BEGIN; ALTER DATABASE coltex RENAME TO coltex_old_'*) hit ;;
    esac
    exit 0 ;;
esac
exec /usr/bin/docker "$@"
SH
chmod 700 /root/power-bin/docker
SETUP
tar -cf - coltex docker-compose.yml services/{sample-resources,deployment,upgrade,repair,valkey-repair}.sh | guest tar --no-same-owner -xf - -C "$base"
guest_script <<'TARGET'
set -eu
cd /root/power-test
chmod 755 services
chmod 644 docker-compose.yml services/*.sh
chmod 755 coltex
sed -i 's/ct-rc-local:old/coltex-power-test:server/' docker-compose.override.yml
git add coltex docker-compose*.yml services
git -c user.name=Test -c user.email=test@example.invalid commit -qm new
git tag v0.0.7
sync
TARGET

for point in "${points[@]}"; do
  boot=$(guest cat /proc/sys/kernel/random/boot_id)
  echo "Starting $point on $boot"
  guest bash -ec 'cd /root/power-test; export POINT="$1" PATH="/root/power-bin:$PATH"
    trap "echo failed >/run/coltex-cut" EXIT
    ./coltex finish-update v0.0.6 v0.0.7 >/root/upgrade.log 2>&1' test "$point" </dev/null &
  runner=$!
  # Notify the host while the copy is active. A timeout never authorizes a cut.
  if ! guest timeout 150 bash -ec '
    until [ -s /run/coltex-cut ]; do sleep .02; done
    test "$(cat /run/coltex-cut)" = "$1"
    systemctl is-enabled "$(basename /etc/systemd/system/coltex-recover-*.service)"' test "$point"; then
    guest tail -20 /root/upgrade.log
    exit 1
  fi
  echo "Confirmed upgrade boundary $point boot=$boot"
  limactl stop --force ctpower
  wait "$runner" || true
  limactl start --tty=false ctpower
  test "$(guest cat /proc/sys/kernel/random/boot_id)" != "$boot"
  power_images
  power_valkey /root/power-test
  guest_script "$point" <<'VERIFY'
set -euo pipefail
cd /root/power-test
for n in {1..150}; do
  if [ ! -f .git/coltex-upgrade/state ] && [ ! -f .git/coltex-upgrade/previous.env ]; then break; fi
  sleep 1
done
if [ -f .git/coltex-upgrade/state ]; then
  journalctl -b -u 'coltex-recover-*' --no-pager | tail -24
  exit 1
fi
./coltex check
query() { docker compose exec -T postgres psql -U coltex -XAt -v ON_ERROR_STOP=1 -d coltex -c "$1"; }
test "$(query "SELECT count(*) FROM pg_database WHERE datname ~ '^coltex_(stage|old)_'")" = 0
test "$(query 'SELECT count(*) FROM ballast')" = 250000
test "$(query "SELECT path FROM project_docs WHERE id='document'")" = main.tex
test "$(cat data/projects/testproject1/main.tex)" = persistent
test ! -f .git/coltex-upgrade/previous.env
! compgen -G '/etc/systemd/system/coltex-recover-*.service' >/dev/null || exit 1
oid=$(query "SELECT oid FROM pg_database WHERE datname='coltex'")
case "$1" in
  cleanup|opening)
    test "$oid" != "$(cat /root/source-oid)"
    image=coltex-power-test:server
    test "$(docker compose exec -T valkey sh -ec 'VALKEYCLI_AUTH="$VALKEY_PASSWORD" valkey-cli --raw config get appendfsync' | tail -1)" = always
    test ! -e .git/coltex-update-pending
    ;;
  *)
    test "$oid" = "$(cat /root/source-oid)"
    image=ct-rc-local:old
    test -e .git/coltex-update-pending
    ;;
esac
sum=$(query 'SELECT sum(n) FROM sentinel')
if [ "$1" = cleanup ]; then test "$sum" = 85; else test "$sum" = 42; fi
test "$(docker inspect -f '{{.Image}}' "$(docker compose ps -q server)")" = "$(docker image inspect -f '{{.Id}}' "$image")"
# Retain only digests. A command may contain a generated password.
docker ps -a --no-trunc --filter label=com.docker.compose.project=powercheck --format '{{.ID}}|{{.Image}}|{{.Command}}' |
while IFS= read -r identity; do printf '%s\n' "$identity" | sha256sum; done >>/root/power-inventory
echo "Verified file, database, 250000 rows and running server $(docker image inspect -f '{{.Id}}' "$image")"
echo "PASS power loss $1 boot=$(cat /proc/sys/kernel/random/boot_id) oid=$oid sum=$sum"
VERIFY
done
