#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")"
V=apps/server/benchmarks/validation
role=${1:-}
stage=${2:-}
spec=$(node matrix.mjs stage "$role" "$stage")
read -r kind mode cpus mem slots seconds release ip <<<"$spec"
profile=$stage
export CT_ROLE="$role"
echo "role=$role target=$ip stage=$stage kind=$kind mode=$mode cpus=$cpus gib=$mem slots=$slots duration=$seconds release=$release"
if [[ ${3:-} = --plan && $# = 3 ]]; then exit 0; fi
[[ $# = 2 && $EUID = 0 && $(uname -s) = Linux && -d /run/systemd/system ]]
node matrix.mjs check "$role" "$(getconf _NPROCESSORS_ONLN)" "$(awk '/^MemTotal:/{print $2}' /proc/meminfo)"
[[ -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} && ! -e .env ]]
[[ $(docker context inspect -f '{{.Endpoints.docker.Host}}') = unix:///var/run/docker.sock ]]
[[ $(docker info -f '{{.Name}}') = "$(hostname)" && $(docker info -f '{{.CgroupVersion}}') = 2 ]]
[[ $(node -p 'process.versions.node.split(".")[0]') = 26 ]]
for d in . "$(docker info -f '{{.DockerRootDir}}')"; do
  df -Pk "$d" | awk 'END{exit ($4 < 8*1024*1024)}' || { echo "Need 8 GiB free on $d" >&2; exit 1; }
done
for v in ${!VAL_@} ${!COMPOSE_@} ${!S3_@} STORAGE DOCKER_DEFAULT_PLATFORM; do unset "$v"; done
export VAL_SERVER_IMAGE=ct-rc-CANDIDATE_ID:server VAL_COMPILER_IMAGE=ct-rc-CANDIDATE_ID:compiler
[[ $ip != offline && $ip =~ ^[a-zA-Z0-9.-]+$ ]]
# Require a trusted manifest supplied by the build host, including the two
# upstream images. Local tag inspection is only the observed side.
expected=("${CT_SERVER_ID:?}" "${CT_COMPILER_ID:?}" "${CT_POSTGRES_ID:?}" "${CT_VALKEY_ID:?}")
tags=("$VAL_SERVER_IMAGE" "$VAL_COMPILER_IMAGE" postgres:18-alpine valkey/valkey:9-alpine)
services=(server compiler postgres valkey)
for i in 0 1 2 3; do
  [[ ${expected[i]} =~ ^sha256:[a-f0-9]{64}$ ]]
  [[ $(docker image inspect "${tags[i]}" -f '{{.Id}}') = "${expected[i]}" ]]
done
export CT_SERVER_ID CT_COMPILER_ID CT_POSTGRES_ID CT_VALKEY_ID
runtime_images() {
  local i actual
  for i in 0 1 2 3; do
    actual=$(docker inspect -f '{{.Image}} {{.State.Status}} {{.RestartCount}}' "$project-${services[i]}-1")
    printf '%s %s\n' "${services[i]}" "$actual" >>"$dir/runtime-images"
    [[ "$actual" = "${expected[i]} running 0" ]]
  done
}
base=$PWD/out/$role
mkdir -p "$base/$stage"
exec 8>/run/coltex-dual-CANDIDATE_ID.lock
flock -n 8 || { echo "Another stage is running" >&2; exit 1; }
if [[ -e "$base"/BLOCKED ]]; then echo 'Resolve previous failed stage before continuing' >&2; exit 1; fi
printf '%s\n' "${expected[@]}" >"$base"/images.current
if [[ ! -e "$base"/images.pinned ]]; then cp "$base"/images.current "$base"/images.pinned; fi
cmp "$base"/images.current "$base"/images.pinned
CT_STAGE_ID=ct$(openssl rand -hex 6)
export CT_STAGE_ID
id=$CT_STAGE_ID
project=coltex-validation-$id
if [[ $kind = soak ]]; then project=coltex-soak-$id; fi
dir="$base/$stage/$id"
data="$dir/stack"
mkdir -m 700 "$dir"
[[ ! -e $data && ! -L $data ]]
for obj in container network volume; do
  extra=()
  if [[ $obj = container ]]; then extra=(-a); fi
  matches=$(docker "$obj" ls "${extra[@]}" -q --filter "label=com.docker.compose.project=$project")
  [[ -z $matches ]] || exit 1
done
if [[ $kind = fixture ]]; then ports="3792 5440 6390"; elif [[ $kind = capacity ]]; then ports="3797 5445 6395"; else ports="3808 5456 6406"; fi
for port in $ports; do
  active=$(ss -H -ltn "sport = :$port")
  [[ -z $active ]] || { echo "Busy port $port"; exit 1; }
done
POSTGRES_PASSWORD=$(openssl rand -hex 24)
VALKEY_PASSWORD=$(openssl rand -hex 24)
export POSTGRES_PASSWORD VALKEY_PASSWORD
printf 'POSTGRES_PASSWORD=%s\nVALKEY_PASSWORD=%s\n' "$POSTGRES_PASSWORD" "$VALKEY_PASSWORD" >"$dir/credentials.private"
printf '%s\n' "$project" >"$dir/project"
date -u +%FT%TZ >"$dir/start"
cp revision "$dir/revision"
cp "$base/images.pinned" "$dir/images.pinned"
cat /proc/sys/kernel/random/boot_id >"$dir/boot"
printf '%s %s %s %s %s %s %s %s %s\n' "$role" "$stage" "$mode" "$cpus" "$mem" "$slots" "$seconds" "$release" "$ip" >"$dir/plan"
printf '%s\n' "$dir" >"$base"/BLOCKED
echo "Evidence: $dir"
export CT_PARENT=''
anchor=''
sampler=''
finish() {
  local rc=$?
  trap - EXIT
  set +e
  if [[ -n $sampler ]]; then kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null; fi
  # Keep the final boot identity even on an early client or evidence failure.
  if [[ $rc != 0 && ! -s "$dir/boot-end" ]]; then
    cat /proc/sys/kernel/random/boot_id >"$dir/boot-end"
  fi
  date -u +%FT%TZ >"$dir/end"
  echo "$rc" >"$dir/exit-code"
  if [[ $rc = 0 ]]; then
    node verify.mjs "$dir" "$stage" "$kind" "$seconds" "$release" "$profile" >>"$dir/check.log" 2>&1
    rc=$?
    if [[ $rc != 0 ]]; then echo "$rc" >"$dir/exit-code"; fi
  fi
  if [[ $rc != 0 ]]; then
    echo "FAILED $stage (exit $rc). Keep stack $project and private evidence $dir." >&2
  else
    rm -f "$base"/BLOCKED
    echo "PASS $stage $dir"
  fi
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM HUP
if [[ $mode = shared ]]; then
  group=$id.slice
  anchor=${id}anchor.service
  root=/sys/fs/cgroup/$group
  [[ ! -e $root ]]
  driver=$(docker info -f '{{.CgroupDriver}}')
  case "$driver" in systemd) CT_PARENT=$group ;; cgroupfs) CT_PARENT=/$group ;; *) exit 1 ;; esac
  systemd-run --quiet --unit="$anchor" --slice="$group" --collect -p CPUAccounting=yes -p MemoryAccounting=yes -p TasksAccounting=yes /usr/bin/sleep infinity
  [[ "$(systemctl show -p ControlGroup --value "$anchor")" == "/$group/$anchor" ]]
  # Only the new stage's transient slice is touched. Its anchor prevents
  # collection between service startup and teardown.
  if [[ $driver = systemd ]]; then
    systemctl set-property --runtime "$group" CPUQuota="$((cpus*100))%" CPUQuotaPeriodSec=100ms MemoryMax="$((mem*1073741824))" TasksMax=512
  else
    echo "$((cpus*100000)) 100000" >"$root/cpu.max"
    echo "$((mem*1073741824))" >"$root/memory.max"
    echo 512 >"$root/pids.max"
  fi
  check_limits() {
    [[ $(cat "$root/cpu.max") = "$((cpus*100000)) 100000" && $(cat "$root/memory.max") = "$((mem*1073741824))" && $(cat "$root/pids.max") = 512 ]]
  }
  check_limits
  cat "$root/cpu.max" "$root/memory.max" "$root/pids.max" >"$dir/limits"
  test -r "$root/memory.peak"
fi
printf '%s\n' "$CT_PARENT" >"$dir/parent"
(
  while :; do
    if [[ $mode = shared ]] && ! check_limits; then echo changed >"$dir/invalid-limits"; fi
    sample="$(date -u +%FT%TZ) $(awk '/^MemAvailable:|^SwapFree:/{printf "%s%s ",$1,$2}' /proc/meminfo)$(awk '/^oom_kill /{printf "oom_kill:%s ",$2}' /proc/vmstat)$(head -1 /proc/stat) $(df -Pk "$dir" |awk 'END{print "runFreeKiB:"$4}')"
    printf '%s\n' "$sample"
    sleep 15
  done
) >"$dir/host.log" 8>&- 9>&- 2>&1 &
sampler=$!
chmod 644 "$V/fake-webdav.ts"
export VAL_PROJECT_NAME="$project" VAL_DATA_DIR="$data"
compose=(docker compose -p "$project" -f "$V/compose-validation.yml")
case "$kind" in
  fixture)
    mkdir -m 700 "$data"
    install -d -m 770 -o 1000 -g 1000 "$data/data" "$data/data/projects" "$data/data/outputs"
    export VAL_HTTP_PORT=3792 VAL_POSTGRES_PORT=5440 VAL_VALKEY_PORT=6390 VAL_COMPILER_CPUS=4 VAL_COMPILER_MEMORY=8g VAL_COMPILE_CONCURRENCY=''
    args=()
    if [[ $stage = permissions ]]; then
      chmod 644 "$V/review-gate.mjs"
      compose+=(-f "$V/compose-review-gate.yml")
      args+=(--review-gate)
    fi
    "${compose[@]}" up -d --no-build --pull never >"$dir/up.log" 2>&1
    for i in {1..90}; do if curl --noproxy '*' -fsS http://127.0.0.1:3792/api/health >/dev/null 2>&1; then break; fi; sleep 1; done
    curl --noproxy '*' -fsS http://127.0.0.1:3792/api/health >/dev/null
    entry=reliability-cloud
    if [[ $stage = permissions ]]; then entry=run-security; fi
    runtime_images
    node "$V/$entry.mjs" "${args[@]}" --out "$dir/result.json" >"$dir/runner.log" 2>&1 ;;
  capacity)
    node "$V/capacity-cloud.mjs" --linux-host --profiles "$profile" --mixed-seconds "$seconds" --out "$dir/result.json" >"$dir/runner.log" 2>&1 ;;
  soak)
    node "$V/soak-cloud.mjs" --linux-host --webdav-container --instance "$id" --duration "$seconds" --release-seconds "$release" --sample-seconds 15 --switch-seconds 120 --checkpoint "$dir/samples.jsonl" --state "$dir/state.private" --out "$dir/result.json" >"$dir/runner.log" 2>&1 &
    worker=$!
    echo "$worker" >"$dir/driver.pid"
    trap 'kill -TERM "$worker" 2>/dev/null || true; wait "$worker" || true; exit 130' INT TERM HUP
    rc=0
    wait "$worker" || rc=$?
    trap - INT TERM HUP
    hourly_rc=0
    if [[ -s "$dir/samples.jsonl" ]]; then
      "${compose[@]}" logs --no-color --no-log-prefix server 2>"$dir/server-log-errors.private" |
        node hourly.mjs "$dir" "$seconds" || hourly_rc=$?
    fi
    if [[ $rc != 0 ]]; then exit "$rc"; fi
    if [[ $hourly_rc != 0 ]]; then exit "$hourly_rc"; fi ;;
esac
if [[ $mode = shared ]]; then check_limits; test ! -e "$dir/invalid-limits"; fi
kill -0 "$sampler"
kill "$sampler"
wait "$sampler" || [[ $? = 143 ]]
sampler=''
cat /proc/sys/kernel/random/boot_id >"$dir/boot-end"
cmp "$dir/boot-end" "$dir/boot"
runtime_images
docker compose -p "$project" -f "$V/compose-validation.yml" exec -T valkey sh -ec   'export VALKEYCLI_AUTH="$VALKEY_PASSWORD"; valkey-cli --raw config get appendfsync' >"$dir/persistence"
# Preserve an unhealthy instance before teardown, including startup errors.
queue=$("${compose[@]}" ps -aq valkey)
test -n "$queue"
docker inspect --format '{{.Image}} {{.RestartCount}} {{.State.Status}}' "$queue" >"$dir/queue-state"
docker logs "$queue" >"$dir/queue.private" 2>&1
docker logs --tail 100 "$queue" >>"$dir/queue.private" 2>&1
if grep -Fq 'Bad file format reading the append only file' "$dir/queue.private"; then
  echo 'Invalid Valkey AOF, preserve the volume' >&2
  exit 1
fi
grep -Eq '^sha256:[0-9a-f]{64} 0 running$' "$dir/queue-state"
docker exec "$queue" sh -ec 'VALKEYCLI_AUTH=$VALKEY_PASSWORD valkey-cli ping' | grep -qx PONG
node verify.mjs "$dir" "$stage" "$kind" "$seconds" "$release" "$profile" --running >"$dir/check.log" 2>&1
"${compose[@]}" logs --no-color --tail=250 >"$dir/services.private" 2>&1
"${compose[@]}" down -v >"$dir/teardown.log" 2>&1
if [[ -n $anchor ]]; then systemctl stop "$anchor"; fi
# The underlying project directory remains available for inspection.
