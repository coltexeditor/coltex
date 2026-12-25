#!/usr/bin/env bash
# Offline integration test. All state and the global symlink live under a new
# test directory. --guest leaves one known damaged fixture for the Lima driver.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
root=$PWD
[ -z "${DOCKER_HOST:-}${COMPOSE_FILE:-}${COMPOSE_PROJECT_NAME:-}" ] || exit 2
case "$(docker context inspect "$(docker context show)" -f '{{.Endpoints.docker.Host}}')" in unix://*) ;; *) exit 2 ;; esac
: "${VAL_SERVER_IMAGE:?}" "${VAL_COMPILER_IMAGE:?}"
case "${1:-}" in
  --guest)
    test "$(hostname)" = lima-ctpower
    test "$(docker info --format '{{.Name}}')" = lima-ctpower
    work=/root/repair-test
    mkdir -m 700 "$work" ;;
  '') work=$(mktemp -d /tmp/coltex-repair.XXXXXXXX) ;;
  *) exit 2 ;;
esac
cd "$work"
work=$(pwd -P)
cd "$work"
mkdir bin services
cp "$root/coltex" "$root/docker-compose.yml" .
cp "$root"/services/{deployment,upgrade,sample-resources,repair,valkey-repair}.sh services/
ln -s "$work/coltex" bin/coltex
git init -q
project=coltex-validation-repair-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
volume=${project}_valkey
cat > .env <<ENV
COMPOSE_PROJECT_NAME=$project
COLTEX_PORT=3897
COLTEX_BIND=127.0.0.1
POSTGRES_PASSWORD=repair-test-password
VALKEY_PASSWORD=repair-test-queue
COMPILE_CONCURRENCY=1
ENV
cat >docker-compose.override.yml <<YML
services:
  server:
    image: $VAL_SERVER_IMAGE
  compiler:
    image: $VAL_COMPILER_IMAGE
YML
mkdir -p data/{projects,outputs}
chmod 777 data data/{projects,outputs}
cli() (cd / && PATH="$work/bin:$PATH" coltex "$@")
vk() { docker compose exec -T valkey sh -ec 'export VALKEYCLI_AUTH="$VALKEY_PASSWORD"; exec valkey-cli --raw "$@"' test "$@"; }
sql() { docker compose exec -T postgres psql -XAt -U coltex -v ON_ERROR_STOP=1 -d coltex -c "$1"; }
offline() {
  docker run --rm --pull never --network none -v "$volume:/vol" --entrypoint sh valkey/valkey:9-alpine -ec '
    cd /vol/appendonlydir
    set -- $(tail -1 appendonly.aof.manifest)
    file=$2
  '"$1"
}
fail() {
  if "$@" >last.log 2>&1; then echo "Unexpected success"; exit 1; fi
  cat last.log
}
ready() {
  for i in {1..60}; do if cli check >last.log 2>&1; then return; fi; sleep 1; done
  cat last.log
  exit 1
}
bad() {
  docker compose start valkey
  for i in {1..30}; do
    if docker compose logs --tail 50 valkey 2>&1 | grep 'Bad file format reading the append only file' >/dev/null; then return; fi
    sleep 1
  done
  exit 1
}
cleanup() {
  docker compose down -v --remove-orphans
  if [ -s archives ]; then
    while read -r name; do
      [[ "$name" =~ ^coltex-repair-[a-f0-9]{32}$ ]]
      docker volume rm "$name"
    done <archives
  fi
  cd /
  rm -rf "$work"
}
if [ -z "${1:-}" ]; then trap cleanup EXIT; fi
docker compose up -d --no-build --pull never
ready
cli repair --dry-run
test "$(vk config get appendfsync | tail -1)" = always
test "$(vk config get no-appendfsync-on-rewrite | tail -1)" = no
test "$(vk config get appendonly | tail -1)" = yes
test ! -f .git/coltex-deployment.lock
fail env VALKEY_PASSWORD=wrong ./coltex repair --dry-run
fail env VALKEY_APPENDFSYNC=no ./coltex repair --dry-run
fail cli repair --force
echo 'PASS healthy deployment and invalid options'
server=$(docker compose ps -q server)
docker compose stop compiler
fail cli repair --dry-run
fail cli repair compiler </dev/null
test -z "$(docker compose ps -q compiler)"
cli repair compiler <<<y
docker compose rm -sf compiler
cli repair compiler <<<y
test "$server" = "$(docker compose ps -q server)"
echo 'PASS scoped compiler repair and recreation'
sql 'CREATE TABLE repair_test AS SELECT 617 AS n'
echo persistent >data/projects/sentinel
docker compose exec -T server sh -ec 'mkdir -p /data/pending-saves/orphan-test; echo retained >/data/pending-saves/orphan-test/diagnostic'
test "$(vk set repair-sentinel kept)" = OK
if [ "${1:-}" = --guest ]; then docker compose stop compiler server; fi
docker compose stop valkey
offline 'sha256sum "$file"' >prefix
if [ -z "${1:-}" ]; then
  offline 'printf "invalid-record" >>"$file"; sync; sha256sum "$file"' >expected
  bad
  fail cli repair valkey <<< $'y\ny'
  grep -q 'Manual inspection' last.log
  grep -oE 'coltex-repair-[a-f0-9]{32}' last.log | sort -u >>archives
  test ! -e .git/coltex-repair
  offline 'sha256sum "$file"' | cmp - expected
  offline 'truncate -s "$(($(stat -c %s "$file") - 14))" "$file"'
  offline 'sha256sum "$file"' | cmp - prefix
  echo 'PASS nonzero corruption refused without touching any input'
fi
offline 'dd if=/dev/zero bs=612 count=1 >>"$file" 2>/dev/null; sync; sha256sum "$file"' >damaged
bad
fail cli check
grep -q 'coltex repair valkey' last.log
fail cli repair --dry-run
test ! -e .git/coltex-repair
if [ "${1:-}" = --guest ]; then sync; exit; fi
fail cli repair valkey <<< $'y\nn'
grep -q '612' last.log
grep -oE 'coltex-repair-[a-f0-9]{32}' last.log | sort -u >>archives
offline 'sha256sum "$file"' | cmp - damaged
test ! -e .git/coltex-repair
echo 'PASS second confirmation declined with original preserved'
docker compose start valkey
cli repair valkey <<< $'y\ny\ny' >accepted.log 2>&1
cat accepted.log
archive=$(grep -oE 'coltex-repair-[a-f0-9]{32}' accepted.log | head -1)
if docker volume inspect "$archive" >/dev/null 2>&1; then echo "$archive" >>archives; exit 1; fi
cli check
test "$(vk get repair-sentinel)" = kept
test "$(sql 'SELECT n FROM repair_test')" = 617
test "$(cat data/projects/sentinel)" = persistent
test ! -e .git/coltex-repair
test "$(cat data/pending-saves/orphan-test/diagnostic)" = retained
echo 'PASS live editing barrier, Valkey, database and project sentinel'
docker compose stop compiler server
VALKEY_APPENDFSYNC=everysec docker compose up -d --no-build --pull never --no-deps --wait valkey
test "$(vk config get appendfsync | tail -1)" = everysec
test "$(vk get repair-sentinel)" = kept
echo 'PASS explicit everysec override and retained data'
