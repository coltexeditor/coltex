# Sourced by coltex. Keep this compatible with macOS Bash 3.2.
# Only these commands can use dummy values to parse a damaged installation.
# Never use these values for up, run, create or a configuration check.
diagnostic_compose() {
  case "$1" in ps|port|logs|down|stop) ;; *) return 2 ;; esac
  # Without the original .env, the default project could belong to a
  # different checkout. Recover the name only from this directory.
  local selected
  if [ ! -f .env ] && [ -z "${COMPOSE_PROJECT_NAME:-}" ]; then
    selected=$(docker ps -a --filter "label=com.docker.compose.project.working_dir=$DIR" \
      --format '{{.Label "com.docker.compose.project"}}' | sort -u) || return 1
    [[ "$selected" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { T env_missing >&2; return 1; }
    export COMPOSE_PROJECT_NAME="$selected"
  fi
  POSTGRES_PASSWORD=diagnostics-only VALKEY_PASSWORD=diagnostics-only docker compose "$@"
}

# Ask Compose to resolve .env (including quotes and shell overrides). The
# empty model works even when the production model's required inputs are
# missing. Do not source .env, print the environment or put secrets in argv.
deployment_inputs() {
  local values line
  values=$(docker compose --project-directory "$DIR" -f - config --environment \
    <<<'{"name":"coltex","services":{}}' 2>/dev/null |
    grep -E '^(COMPOSE_PROJECT_NAME|POSTGRES_PASSWORD|VALKEY_PASSWORD|VALKEY_APPENDFSYNC)=') || return 1
  project='' pg_password='' vk_password='' vk_sync=always
  while IFS= read -r line; do
    case "$line" in
      COMPOSE_PROJECT_NAME=*) project=${line#*=} ;;
      POSTGRES_PASSWORD=*) pg_password=${line#*=} ;;
      VALKEY_APPENDFSYNC=*) vk_sync=${line#*=}; vk_sync=${vk_sync:-always} ;;
      VALKEY_PASSWORD=*) vk_password=${line#*=} ;;
    esac
  done <<<"$values"
  case "$vk_sync" in always|everysec) ;; *) return 1 ;; esac
  [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]
}

# A TCP connection through the private Compose network, never localhost
# (which can be trusted). Use the running database's exact client image.
# require_auth also rejects a server that skips password authentication.
verify_database() {
  local id="$1" image result n
  image=$(docker inspect -f '{{.Image}}' "$id") || return 1
  for n in 1 2 3; do
    if result=$(printf '%s\n' "$pg_password" | docker run --rm -i --pull never \
      --network "${project}_default" --read-only --cap-drop ALL --security-opt no-new-privileges \
      --entrypoint sh "$image" -ec '
        IFS= read -r PGPASSWORD
        export PGPASSWORD LC_ALL=C
        exec psql -X -w -Atq "host=postgres dbname=coltex user=coltex connect_timeout=4 require_auth=scram-sha-256,md5" -c "SELECT 1"
      ' 2>&1); then
      [ "$result" = 1 ] && return 0
    fi
    case "$result" in
      *"password authentication failed"*) T db_auth >&2; return 1 ;;
    esac
    [ "$n" = 3 ] || sleep 1
  done
  T db_unavailable >&2
  return 1
}

# A fresh installation must have no trace of an earlier instance. A lost
# .env (including a lost custom project name) must not create a second DB.
deployment_preflight() {
  local mode="$1" project pg_password vk_password vk_sync pg volume local_pg candidate=""
  deployment_inputs || { T config_error >&2; return 1; }
  pg=$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=postgres) || return 1
  local_pg=$(docker ps -aq --filter "label=com.docker.compose.project.working_dir=$DIR" --filter label=com.docker.compose.service=postgres) || return 1
  volume=$(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.volume=postgres) || return 1

  if [ ! -f .env ] && [ "$mode" != check ]; then
    if [ "$mode" = install ] && [ -z "$pg$volume$local_pg" ] && [ ! -e data ] && [ ! -L .env ]; then return 0; fi
    T env_missing >&2
    return 1
  fi
  if [ -z "$pg" ] && [ -n "$local_pg" ]; then T config_error >&2; return 1; fi
  if [ -z "$pg_password" ]; then T db_missing >&2; return 1; fi
  # The production DATABASE_URL interpolates the role password literally.
  # URI delimiters and encoded octets could authenticate here but fail
  # in the application. Do not silently change an existing role password.
  case "$pg_password" in *[/?#]*|*%[[:xdigit:]][[:xdigit:]]*) T config_error >&2; return 1 ;; esac
  if [ -z "$vk_password" ]; then
    if [ "$mode" = check ] || [ "${VALKEY_PASSWORD+x}" = x ]; then T vk_missing >&2; return 1; fi
    candidate=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n') || return 1
    [ "${#candidate}" = 48 ] || return 1
    VALKEY_PASSWORD="$candidate" docker compose config -q >/dev/null 2>&1 || { T config_error >&2; return 1; }
  else
    docker compose config -q >/dev/null 2>&1 || { T config_error >&2; return 1; }
  fi
  if [ -n "$pg" ]; then
    if [ "$mode" != check ] && [ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$pg")" != "$DIR" ]; then
      T config_error >&2
      return 1
    fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$pg")" != true ]; then T db_unavailable >&2; return 1; fi
    verify_database "$pg" || return 1
  elif [ "$mode" != install ] || [ -n "$volume" ] || [ -e data/.secret ]; then
    T db_unavailable >&2
    return 1
  fi
  if [ -n "$candidate" ]; then
    setting VALKEY_PASSWORD "$candidate" || return 1
    docker compose config -q >/dev/null 2>&1 || { T vk_missing >&2; return 1; }
    T vk_generated
  fi
  if [ "$mode" = check ]; then
    printf '%s\n' "$vk_password" | docker compose exec -T valkey sh -ec '
      IFS= read -r VALKEYCLI_AUTH
      export VALKEYCLI_AUTH
      test "$(valkey-cli ping)" = PONG
    ' >/dev/null 2>&1 || { T service_error service=Valkey >&2; valkey_diagnosis; return 1; }
  fi
  T config_ok
}

# Use the running server and its own configuration. A host port could
# belong to a different instance. Queue inspection must not update metadata.
deployment_ready() {
  local rc=0
  problem=server
  docker compose exec -T server node --input-type=module -e '
    import pg from "pg"
    import { Queue } from "bullmq"
    import { Redis } from "ioredis"
    import { COMPILE_QUEUE } from "@coltex/shared"
    let code = 1
    setTimeout(() => process.exit(code), 6000).unref()
    try {
      const r = await fetch("http://127.0.0.1:3690/api/health")
      const health = await r.json()
      if (!r.ok || !health.ok || (process.argv[1] !== "repair" && !!health.maintenance !== (process.argv[1] === "guarded"))) process.exit(1)
      code = 21
      const db = new pg.Client({connectionString: process.env.DATABASE_URL})
      await db.connect()
      await db.query("SELECT 1")
      await db.end()
      code = 22
      const connection = new Redis(process.env.REDIS_URL, {
        password: process.env.VALKEY_PASSWORD, maxRetriesPerRequest: 1, retryStrategy: () => null,
      })
      await connection.ping()
      code = 23
      const queue = new Queue(COMPILE_QUEUE, {connection, skipMetasUpdate: true})
      if (!await queue.getWorkersCount()) process.exit(code)
      await queue.close()
      await connection.quit()
    } catch { process.exit(code) }
  ' "${1:-open}" >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) return 0 ;;
    21) problem=PostgreSQL ;;
    22) problem=Valkey ;;
    23) problem=compiler ;;
  esac
  return 1
}

wait_for_deployment() {
  local problem deadline=$((SECONDS + $1))
  until deployment_ready "${2:-open}"; do
    if [ "$SECONDS" -ge "$deadline" ]; then T service_error service="$problem" >&2; return 1; fi
    sleep 2
  done
  T services_ok
}

# An unclean Docker log may return old records without the latest boot.
# Require a failure from this start. Never repair on stale log evidence.
valkey_diagnosis() {
  local id started lines logs
  id=$(docker compose ps -aq valkey 2>/dev/null) || return 1
  [ -n "$id" ] || return 1
  started=$(docker inspect -f '{{.State.StartedAt}}' "$id") || return 1
  [ -n "$started" ] || return 1
  for lines in 20 100; do
    logs=$(docker logs --timestamps --tail "$lines" "$id" 2>&1) || continue
    if LC_ALL=C awk -v boot="$started" '
      $1 ~ /^[0-9]+-/ && $1 >= boot {
        if (/Bad file format reading the append only file/) bad=1
        if (/Ready to accept connections/) bad=0
      }
      END {exit !bad}
    ' <<<"$logs"; then
      T repair_aof >&2
      return 0
    fi
  done
  return 1
}
