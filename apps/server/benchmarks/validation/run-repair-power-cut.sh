#!/usr/bin/env bash
# Chain hard cuts during ONE repair. Inject barriers in the disposable
# guest's Docker client only. No failure switches in production code.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
v=apps/server/benchmarks/validation
: "${LIMA_HOME:?Use an isolated Lima home}"
[ "${VAL_POWER_CUT:-}" = ctpower ] && [ -f "$LIMA_HOME/ctpower/lima.yaml" ] || exit 2
grep -qx 'mounts: \[\]' "$LIMA_HOME/ctpower/lima.yaml"
guest() { limactl shell --workdir / ctpower sudo -H "$@"; }
[ "$(guest hostname)" = lima-ctpower ]
[ "$(guest docker info --format '{{.Name}}')" = lima-ctpower ]
[ -z "$(guest docker ps -q)" ] && [ -z "$(guest docker volume ls -q)" ] || exit 2
. "$v/power-images.sh"
power_images
guest mkdir -m 700 /root/repair-source
COPYFILE_DISABLE=1 tar cf - coltex services/{deployment,upgrade,sample-resources,repair,valkey-repair}.sh \
  docker-compose.yml "$v/run-repair.sh" | guest tar --no-same-owner -xf - -C /root/repair-source
guest env VAL_SERVER_IMAGE=coltex-power-test:server VAL_COMPILER_IMAGE=coltex-power-test:compiler \
  bash "/root/repair-source/$v/run-repair.sh" --guest
guest bash -se <<'SETUP'
set -eu
cd /root/repair-test
cat >bin/docker <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
real=/usr/bin/docker
# Pause inside the offline helper, including between rename and sync.
case "$*" in
  'run '*'/source,'*' --entrypoint sh '*)
    awk -v point="$POINT" '
      {print}
      (point=="copy" && /cp -a \/source \/archive\/staging/) ||
      (point=="probe" && /cp -a .* \/archive\/probe/) ||
      (point=="temporary" && /cp -p .*"\$tmp"/) ||
      (point=="rename" && /mv -f "\$tmp" "\$last"/) {
        print "echo " point " >/archive/barrier; sleep 300"
      }
    ' | "$real" "$@"
    exit ;;
  'start '*)
    if [ "$POINT" = opening ] && [ "$2" = "$("$real" inspect -f '{{.Id}}' "$("$real" compose ps -aq valkey)")" ]; then
      "$real" "$@"
      for i in {1..45}; do
        if "$real" exec "$2" sh -ec 'export VALKEYCLI_AUTH="$VALKEY_PASSWORD"; valkey-cli set post-repair new' | grep -qx OK; then
          echo opening >/run/repair-cut
          sleep 300
          exit
        fi
        sleep 1
      done
      exit 1
    fi ;;
esac
exec "$real" "$@"
DOCKER
chmod 700 bin/docker
sync
SETUP

for point in copy probe temporary rename opening; do
  boot=$(guest cat /proc/sys/kernel/random/boot_id)
  echo "Starting repair $point on $boot"
  guest bash -ec 'cd /root/repair-test
    export POINT="$1" PATH="$PWD/bin:$PATH"
    cd /
    printf "y\ny\ny\nn\n" | coltex repair valkey' test "$point" </dev/null &
  pid=$!
  if ! guest timeout 180 bash -ec '
    cd /root/repair-test
    until [ -s .git/coltex-repair ]; do sleep .2; done
    read -r _ _ archive _ _ <.git/coltex-repair
    [[ "$archive" =~ ^coltex-repair-[a-f0-9]{32}$ ]]
    file=$(docker volume inspect -f "{{.Mountpoint}}" "$archive")/barrier
    if [ "$1" = opening ]; then file=/run/repair-cut; fi
    until [ -s "$file" ] && [ "$(cat "$file")" = "$1" ]; do sleep .2; done
    read -r phase _ <.git/coltex-repair
    case "$1:$phase" in copy:inspect|probe:inspect|temporary:publish|rename:publish|opening:opening) ;; *) exit 1 ;; esac
  ' test "$point"; then echo "Unconfirmed boundary, leaving guest intact" >&2; exit 1; fi
  echo "Confirmed repair boundary $point boot=$boot"
  limactl stop --force ctpower
  wait "$pid" || true
  limactl start --tty=false ctpower
  next=$(guest cat /proc/sys/kernel/random/boot_id)
  [ -n "$next" ] && [ "$next" != "$boot" ]
  guest bash -ec '
    cd /root/repair-test
    test -s .git/coltex-repair
    if ./coltex start >blocked 2>&1; then exit 1; fi
    grep -q "coltex repair" blocked
    if ./coltex repair --dry-run >blocked 2>&1; then exit 1; fi
    grep -q "Interrupted repair" blocked
    if [ "$1" != opening ]; then test -z "$(docker compose ps -q valkey)"; fi
  ' test "$point"
  if [ "$point" = temporary ]; then
    # A changed work copy must block publication even after authorization.
    guest bash -ec '
      cd /root/repair-test
      read -r _ _ archive _ _ <.git/coltex-repair
      file=$(docker volume inspect -f "{{.Mountpoint}}" "$archive")/work/appendonlydir/appendonly.aof.manifest
      cp -p "$file" /root/saved-manifest
      echo broken >>"$file"
      if ./coltex repair <<<y; then exit 1; fi
      grep -q "^publish " .git/coltex-repair
      test -z "$(docker compose ps -q valkey)"
      cp -p /root/saved-manifest "$file"
    '
    echo "PASS rejected changed work copy"
  fi
  echo "PASS repair power loss $point boot=$next"
done
guest bash -ec "$(cat <<'VERIFY'
set -euo pipefail
cd /root/repair-test
read -r _ _ archive _ _ <.git/coltex-repair
printf 'y\nn\n' | ./coltex repair
test ! -e .git/coltex-repair
test "$(cat data/pending-saves/orphan-test/diagnostic)" = retained
./coltex check
vk() { docker compose exec -T valkey sh -ec 'export VALKEYCLI_AUTH="$VALKEY_PASSWORD"; exec valkey-cli --raw "$@"' test "$@"; }
test "$(vk get repair-sentinel)" = kept
test "$(vk get post-repair)" = new
test "$(docker compose exec -T postgres psql -XAt -U coltex -d coltex -c 'select n from repair_test')" = 617
test "$(cat data/projects/sentinel)" = persistent
original=$(docker volume inspect -f '{{.Mountpoint}}' "$archive")/original/appendonlydir
(cd "$original"; sha256sum -c /root/repair-test/damaged)
for svc in server compiler valkey; do
  test "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$(docker compose ps -q "$svc")")" = unless-stopped
done
docker compose stop valkey
./coltex repair valkey <<<y
test "$(vk get post-repair)" = new
echo "Verified retained AOF, original and new keys, PostgreSQL, file and restart policies"
VERIFY
)"
power_running /root/repair-test
