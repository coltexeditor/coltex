# Sourced by the two host-side Lima tests. Supply IDs from the build host,
# never derive expected IDs from the tags in the machine under test.
power_images() {
  local tag expected actual
  for tag in coltex-power-test:server coltex-power-test:compiler; do
    case "$tag" in
      *:server) expected=${VAL_POWER_SERVER_ID:?expected server image ID} ;;
      *:compiler) expected=${VAL_POWER_COMPILER_ID:?expected compiler image ID} ;;
    esac
    [[ $expected =~ ^sha256:[a-f0-9]{64}$ ]]
    actual=$(guest docker image inspect --format '{{.Id}}' "$tag")
    test "$expected" = "$actual"
    echo "Verified $tag $actual"
  done
}

power_running() {
  guest bash -ec '
    cd "$1"
    for service in server compiler; do
      expected=$2
      if [ "$service" = compiler ]; then expected=$3; fi
      actual=$(docker inspect -f "{{.Image}}" "$(docker compose ps -q "$service")")
      test "$actual" = "$expected"
      echo "Running $service $actual"
    done
  ' test "$1" "$VAL_POWER_SERVER_ID" "$VAL_POWER_COMPILER_ID"
}

# A healthy HTTP endpoint can coexist with an unusable queue. Preserve
# evidence even if a later restart or manual repair makes PING work again.
power_valkey() {
  guest bash -ec '
    set -o pipefail
    cd "$1"
    id=$(docker compose ps -aq valkey)
    test -n "$id"
    for attempt in {1..60}; do
      # After a hard cut Docker can stop reading at a damaged log record.
      # A bounded read from the end can still see the latest startup.
      log=$(docker logs "$id" 2>&1)
      log+=$(docker logs --tail 100 "$id" 2>&1)
      case "$log" in
        *"Bad file format reading the append only file"*)
          echo "Invalid Valkey AOF. Stop here and preserve the volume for offline verification." >&2
          exit 1 ;;
      esac
      # The previous release has no Docker healthcheck. Probe both versions
      # inside the container without exposing its password to the host.
      if docker exec "$id" sh -ec "VALKEYCLI_AUTH=\$VALKEY_PASSWORD valkey-cli ping" 2>/dev/null | grep -qx PONG; then
        echo "Verified Valkey PONG and AOF startup log"
        exit 0
      fi
      sleep 1
    done
    echo "Valkey did not answer PING. Preserve the volume and inspect the latest startup." >&2
    exit 1
  ' test "$1"
}
