#!/usr/bin/env bash
# Offline, local Docker only. The release scripts run against a throwaway
# Git remote and disposable Compose projects. Supply four local image tags.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../../.."
root=$PWD
: "${OLD_SERVER_IMAGE:?}" "${OLD_COMPILER_IMAGE:?}" "${VAL_SERVER_IMAGE:?}" "${VAL_COMPILER_IMAGE:?}"
[ -z "${DOCKER_HOST:-}" ] || exit 2
case "$(docker context inspect "$(docker context show)" -f '{{.Endpoints.docker.Host}}')" in unix://*) ;; *) exit 2 ;; esac
docker image inspect "$OLD_SERVER_IMAGE" "$OLD_COMPILER_IMAGE" "$VAL_SERVER_IMAGE" "$VAL_COMPILER_IMAGE" \
  postgres:18-alpine valkey/valkey:9-alpine >/dev/null
git rev-parse --verify 'v0.0.6^{commit}' >/dev/null
scratch=$(mktemp -d /tmp/coltex-install.XXXXXXXX)
export REAL_DOCKER="$(command -v docker)" DOCKER_CONFIG="${DOCKER_CONFIG:-$HOME/.docker}"
export HOME="$scratch/home" PATH="$scratch/bin:$PATH" COLTEX_BIND=127.0.0.1
unset POSTGRES_PASSWORD VALKEY_PASSWORD COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES COLTEX_IMAGE_TAG COLTEX_BUILD
mkdir -p "$HOME/.local/bin" "$scratch/bin"
# Never pull, retag or remove any of the caller's images. Every other
# operation, including authentication and Compose up, uses real Docker.
cat > "$scratch/bin/docker" <<'SH'
#!/bin/sh
case "${FAULT:-} $*" in
  "space exec "*"df -Pk"*) echo "disk 1 1 0 100% /"; exit 0 ;;
  "migration compose run "*"upgrade-check.ts migrate "*)
    "$REAL_DOCKER" "$@" || exit 1
    echo "injected migration failure" >&2
    exit 1 ;;
  "switch compose "*"--no-deps valkey compiler server")
    case "${COMPOSE_FILE:-}" in *restore.yml) echo 'recovery interrupted' >&2; exit 1 ;; esac
    "$REAL_DOCKER" "$@" || exit 1
    url="http://127.0.0.1:${VAL_INSTALL_PORT:-3896}"
    restarted=0
    for i in $(seq 1 45); do
      if curl -fs "$url/api/health" | grep -q '"maintenance":true'; then
        test "$(curl -s -X POST -o /dev/null -w '%{http_code}' "$url/api/auth/sign-out")" = 503 || exit 1
        if [ "$restarted" = 0 ]; then
          "$REAL_DOCKER" compose restart server || exit 1
          restarted=1
          continue
        fi
        status=$(unset COLTEX_LOCK_FILE; ./coltex status 9>&-) && exit 1
        echo "$status" | grep -Fq "Another deployment is running" || exit 1
        echo "guarded server rejected writes" >&2
        exit 1
      fi
      sleep 1
    done
    exit 1 ;;
  "cleanup exec -i "*" psql "*)
    sql=$(cat)
    case "$sql" in "DROP DATABASE coltex_old_"*) echo "cleanup interrupted" >&2; exit 1 ;; esac
    printf '%s\n' "$sql" | "$REAL_DOCKER" "$@"; exit $? ;;
esac
case "$1 $2" in
  'compose pull')
    if [ "${SIMULATE_PULL_FAILURE:-}" = 1 ]; then echo 'network disconnected' >&2; exit 1; fi
    exec "$REAL_DOCKER" compose pull --policy missing ;;
  'image rm') exit 0 ;;
esac
exec "$REAL_DOCKER" "$@"
SH
chmod +x "$scratch/bin/docker"
repo="$scratch/repo"
git init -q "$repo"
git archive v0.0.6 coltex install.sh docker-compose.yml Caddyfile services/compiler/Dockerfile | tar -x -C "$repo"
snapshot() {
  cat > "$repo/docker-compose.override.yml" <<YAML
services:
  server:
    image: $2
    pull_policy: never
  compiler:
    image: $3
    pull_policy: never
YAML
  git -C "$repo" add .
  git -C "$repo" -c user.name=Validation -c user.email=local@example.test commit -qm "$1"
  git -C "$repo" tag "$1"
}
snapshot v0.0.6 "$OLD_SERVER_IMAGE" "$OLD_COMPILER_IMAGE"
cp install.sh coltex docker-compose.yml "$repo/"
cp services/{sample-resources,deployment,upgrade,repair,valkey-repair}.sh "$repo/services/"
snapshot v0.0.7 "$VAL_SERVER_IMAGE" "$VAL_COMPILER_IMAGE"
export COMPOSE_PROJECT_NAME="coltex-install-$(openssl rand -hex 8)"
dir="$scratch/instance"
cleanup() {
  if [ -f "$dir/docker-compose.yml" ]; then
    (cd "$dir" && POSTGRES_PASSWORD=cleanup VALKEY_PASSWORD=cleanup docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans) || return 1
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT
install_release() {
  bash "$root/install.sh" --repo "file://$repo" --dir "$dir" --images ghcr --lang en --port "${VAL_INSTALL_PORT:-3896}" "$@"
}
must_fail() {
  local pattern=$1
  shift
  if "$@" >"$scratch/error" 2>&1; then echo "Unexpected success: $pattern" >&2; exit 1; fi
  grep -Fq "$pattern" "$scratch/error" || { echo "Missing diagnostic: $pattern" >&2; tail -20 "$scratch/error" >&2; exit 1; }
  if grep -q 'invalid-test-password' "$scratch/error"; then exit 1; fi
}
ids() { docker compose ps -aq | sort; }
install_release --version v0.0.6 --no-start
cd "$dir"
docker compose up -d --pull never --no-build
for i in {1..60}; do
  if curl -fs "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/health" >/dev/null; then break; fi
  sleep 1
done
./coltex stop
must_fail 'Cannot verify PostgreSQL' ./coltex update
must_fail 'retry coltex update' ./coltex recover
./coltex start
test "$(docker inspect -f '{{.Image}}' "$(docker compose ps -q server)")" = "$(docker image inspect -f '{{.Id}}' "$OLD_SERVER_IMAGE")"
./coltex check
echo 'PASS old checkout stopped before upgrade starts its previous release'
# Simulate an old client interrupted just after checkout, without retry markers.
rm -f .git/coltex-update-pending
mkdir -p .git/coltex-upgrade
echo "$$" >.git/coltex-upgrade/lock
must_fail 'Downloading the images failed' env SIMULATE_PULL_FAILURE=1 ./coltex update
test -f .git/coltex-update-pending
test "$(ls -ld .git/coltex-upgrade/previous.env | cut -c 1-10)" = '-rw-------'
cp .git/coltex-upgrade/previous.env "$scratch/expected-env"
# Keep the requested new port occupied throughout recovery. The previous
# service must come back on the original port without administrator help.
python3 - "$root/install.sh" "$repo" "$dir" "$scratch" <<'PY'
import socket, subprocess, sys
with socket.socket() as listener:
    listener.bind(('127.0.0.1', 0))
    listener.listen()
    with open(sys.argv[4] + '/collision', 'w') as log:
        result = subprocess.run(['bash', sys.argv[1], '--repo', 'file://' + sys.argv[2],
            '--dir', sys.argv[3], '--images', 'ghcr', '--lang', 'en',
            '--port', str(listener.getsockname()[1]), '--version', 'v0.0.7'],
            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
    if result.returncode == 0:
        raise RuntimeError('Expected a port conflict')
PY
grep -q 'Previous service restored' install.log
cmp .env "$scratch/expected-env"
test ! -f .git/coltex-upgrade/previous.env
curl -fs "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/health" >/dev/null
echo 'PASS checkout gap, stale PID, configuration and original port restored'
docker compose down -v
cd "$scratch"
dir="$scratch/legacy"
install_release --version v0.0.6 --no-start
cd "$dir"
# Reproduce the old manual deployment with both optional values absent.
sed -i.bak '/^POSTGRES_PASSWORD=/d;/^VALKEY_PASSWORD=/d' .env
docker compose up -d --pull never --no-build
for i in {1..60}; do
  if curl -fs "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/health" >/dev/null; then break; fi
  sleep 1
done
curl -fs "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/health" >/dev/null
before=$(ids)
[ "$(echo "$before" | wc -l)" -eq 4 ]
docker compose exec -T postgres psql -U coltex -d coltex -v ON_ERROR_STOP=1 -c 'CREATE TABLE upgrade_sentinel AS SELECT 42 AS n' >/dev/null
cp .env "$scratch/original"
must_fail POSTGRES_PASSWORD ./coltex update
cmp .env "$scratch/original"
test -f .git/coltex-update-pending
mv .env "$scratch/saved"
must_fail .env ./coltex update
must_fail .env install_release --version v0.0.7 --no-start
test ! -e .env
mv "$scratch/saved" .env
must_fail POSTGRES_PASSWORD docker compose config -q
printf 'POSTGRES_PASSWORD=coltex\nVALKEY_PASSWORD=' >>.env
must_fail VALKEY_PASSWORD docker compose config -q
must_fail 'rejected the password' env POSTGRES_PASSWORD=invalid-test-password ./coltex update
must_fail 'rejected the password' env POSTGRES_PASSWORD=invalid-test-password ./coltex prepare-install
./coltex status >/dev/null
[ "$before" = "$(VALKEY_PASSWORD=inspect ids)" ]
curl -fs "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/health" >/dev/null
echo 'PASS v0.0.6 handoff, missing settings, installer rerun, incorrect shell override, original containers untouched'
must_fail 'Downloading the images failed' env SIMULATE_PULL_FAILURE=1 ./coltex update
test -f .git/coltex-update-pending
grep -q '^COLTEX_UPDATING=v0.0.7$' .env
[ "$before" = "$(ids)" ]
grep '^VALKEY_PASSWORD=' .env >"$scratch/valkey"
query() { docker compose exec -T postgres psql -X -U coltex -d coltex -At -v ON_ERROR_STOP=1 -c "$1"; }
oid() { query "SELECT oid FROM pg_database WHERE datname='coltex'"; }
clean() {
  test ! -e .git/coltex-upgrade/state
  test ! -e .git/coltex-upgrade/previous.env
  test "$(query "SELECT count(*) FROM pg_database WHERE datname ~ '^coltex_(stage|old)_'")" = 0
}
original=$(oid)
history=$(query 'SELECT count(*) FROM drizzle.__drizzle_migrations')
query "INSERT INTO \"user\" (id,name,email) VALUES ('owner','Validation','owner@example.test');
  INSERT INTO projects (id,name,owner_id) VALUES ('testproject1','Old project','owner');
  INSERT INTO project_docs (id,project_id,path) VALUES ('document','testproject1','main.tex')" >/dev/null
docker compose exec -T server sh -ec 'mkdir /data/projects/testproject1; echo legacy >/data/projects/testproject1/main.tex'
must_fail 'Insufficient PostgreSQL space' env FAULT=space ./coltex update
[ "$before" = "$(ids)" ]
for fault in migration switch; do
  if [ "$fault" = switch ]; then
    must_fail 'recovery interrupted' env FAULT="$fault" ./coltex update
    grep -q 'guarded server rejected writes' "$scratch/error"
    test -f .git/coltex-upgrade/state
    must_fail 'Upgrade interrupted' ./coltex status
    ./coltex version | grep -q 'Upgrade interrupted'
    ./coltex recover
  else
    must_fail 'Previous service restored' env FAULT="$fault" ./coltex update
    grep -q 'injected migration failure' "$scratch/error"
    ./coltex stop
    ./coltex start
    [ "$before" = "$(ids)" ]
  fi
  [ "$original" = "$(oid)" ]
  [ "$history" = "$(query 'SELECT count(*) FROM drizzle.__drizzle_migrations')" ]
  [ "$(query 'SELECT n FROM upgrade_sentinel')" = 42 ]
  [ "$(docker inspect -f '{{.Image}}' "$(docker compose ps -q server)")" = "$(docker image inspect -f '{{.Id}}' "$OLD_SERVER_IMAGE")" ]
  clean
done
echo 'PASS low disk, staged migration failure, guarded HTTP rejection and original image/database restoration'
must_fail 'cleanup interrupted' env FAULT=cleanup ./coltex update
test -f .git/coltex-upgrade/state
new=$(oid)
[ "$original" != "$new" ]
query 'INSERT INTO upgrade_sentinel VALUES (43)' >/dev/null
docker compose stop server compiler postgres
docker compose rm -f server postgres
./coltex start
docker compose exec -T postgres test -s /run/coltex-sample/current
echo 'PASS recovery recreates missing services and refreshes PostgreSQL monitoring'
clean
[ "$(oid)" = "$new" ]
[ "$(query 'SELECT max(n) FROM upgrade_sentinel')" = 43 ]
query 'DELETE FROM upgrade_sentinel WHERE n=43' >/dev/null
test ! -e .git/coltex-update-pending
[ "$(query "SELECT path FROM project_docs WHERE id='document'")" = main.tex ]
[ "$(docker compose exec -T server cat /data/projects/testproject1/main.tex)" = legacy ]
./coltex deploy
[ "$(oid)" = "$new" ]
clean
echo 'PASS forward-only recovery preserves new writes, no copy on unchanged schema'
grep '^VALKEY_PASSWORD=' .env | cmp - "$scratch/valkey"
test ! -e .git/coltex-update-pending
grep -Eq '^VALKEY_PASSWORD=[a-f0-9]{48}$' .env
cp .env "$scratch/checked"
./coltex repair --dry-run
test "$(docker compose exec -T valkey sh -ec 'VALKEYCLI_AUTH="$VALKEY_PASSWORD" valkey-cli --raw config get appendfsync' | tail -1)" = always
./coltex check
must_fail 'Valkey' env VALKEY_PASSWORD=invalid-test-password ./coltex check
cmp .env "$scratch/checked"
./coltex update | grep -F 'latest release'
[ "$(docker compose exec -T postgres psql -U coltex -d coltex -Atc 'SELECT n FROM upgrade_sentinel')" = 42 ]
docker compose stop postgres
must_fail 'Cannot verify PostgreSQL' ./coltex check
docker compose start postgres
docker compose up -d --wait --no-build --pull never
./coltex check
echo 'PASS retry, automatic Valkey password, persisted data, read-only checks, stopped database and restart'
mv .env "$scratch/stopped-env"
./coltex status | grep -F "http://localhost:${VAL_INSTALL_PORT:-3896}"
./coltex stop
mv "$scratch/stopped-env" .env
must_fail 'Cannot verify PostgreSQL' ./coltex prepare-install
docker compose down -v
cd "$scratch"
dir="$scratch/fresh"
install_release --version v0.0.7
cd "$dir"
grep -Eq '^POSTGRES_PASSWORD=[a-f0-9]{48}$' .env
grep -Eq '^VALKEY_PASSWORD=[a-f0-9]{48}$' .env
./coltex check
test "$(ls -ld .env | cut -c 1-10)" = '-rw-------'
status_url="http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/api/maintenance"
control() { docker compose exec -T server node src/maintenance-command.ts "$1"; }
control announce
curl -fs "$status_url" | grep -q '"phase":"preparing"'
control freeze &
freeze_pid=$!
for i in {1..15}; do
  if curl -fs "$status_url" | grep -q '"remainingMs"'; then break; fi
  sleep 1
done
curl -fs "$status_url" | grep -q '"remainingMs"'
wait "$freeze_pid"
maintenance_page() {
  local status
  status=$(curl -sS -H 'Accept: text/html' -H 'Accept-Language: zh-CN' -o "$scratch/maintenance.html" -w '%{http_code}' "http://127.0.0.1:${VAL_INSTALL_PORT:-3896}/")
  test "$status" = 503
  grep -q 'lang="zh"' "$scratch/maintenance.html"
  grep -q '/api/maintenance' "$scratch/maintenance.html"
}
maintenance_page
curl -fs "$status_url" | grep -q '"phase":"maintenance"'
docker compose restart server
for i in {1..60}; do
  if curl -fs "$status_url" | grep -q '"phase":"maintenance"'; then break; fi
  sleep 1
done
curl -fs "$status_url" | grep -q '"phase":"maintenance"'
maintenance_page
control cancel
curl -fs "$status_url" | grep -q '"phase":"ready"'
must_fail 'Downloading the images failed' env SIMULATE_PULL_FAILURE=1 ./coltex deploy
curl -fs "$status_url" | grep -q '"phase":"ready"'
./coltex deploy
./coltex check
curl -fs "$status_url" | grep -q '"phase":"ready"'
echo 'PASS pending upgrade survives restart, failed pull cancels and same-image deployment reopens'
cp .env "$scratch/fresh-env"
install_release --version v0.0.7 --no-start
cmp .env "$scratch/fresh-env"
echo 'PASS fresh install and reinstall without credential rotation'
for entry in installer cli; do
  if [ "$entry" = installer ]; then
    if install_release --version v9.9.9 --no-start >"$scratch/error" 2>&1; then exit 1; fi
  else
    if ./coltex update v9.9.9 >"$scratch/error" 2>&1; then exit 1; fi
  fi
  grep -q 'v9.9.9' "$scratch/error"
  cmp .env "$scratch/fresh-env"
  test ! -e .git/coltex-update-pending
  test "$(git describe --exact-match --tags)" = v0.0.7
done
echo 'PASS failed fetch leaves no update marker or version change'
