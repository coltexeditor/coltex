# Sourced by coltex (Bash 3.2). Never call the controller in a condition:
# its functions rely on errexit. The catalog decides whether a switch committed.
upgrade_dir="$(git rev-parse --git-path coltex-upgrade 2>/dev/null || echo .git/coltex-upgrade)"
case "$upgrade_dir" in /*) ;; *) upgrade_dir="$DIR/$upgrade_dir" ;; esac

upgrade_source() (
  set -eu
  umask 077
  mkdir -p "$upgrade_dir"
  chmod 700 "$upgrade_dir"
  if [ ! -f "$upgrade_dir/previous.env" ]; then
    # The checkout may already point to a different tag. Restore service
    # definitions from the source commit, keeping local overrides private.
    local source
    source=$(get COLTEX_IMAGE_TAG)
    if ! [[ "$source" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$ ]] ||
       ! git cat-file -e "$source:docker-compose.yml" 2>/dev/null; then
      source=$(cat "$upgrade_dir/from" 2>/dev/null || echo HEAD)
    fi
    if [ -z "${COMPOSE_FILE:-}" ]; then
      git show "$source:docker-compose.yml" >"$upgrade_dir/previous.yml"
      if git cat-file -e "$source:docker-compose.override.yml" 2>/dev/null; then
        git show "$source:docker-compose.override.yml" >"$upgrade_dir/previous-override.yml"
      elif [ -f docker-compose.override.yml ] && ! git ls-files --error-unmatch docker-compose.override.yml >/dev/null 2>&1; then
        cat docker-compose.override.yml >"$upgrade_dir/previous-override.yml"
      fi
    fi
    cat .env >"$upgrade_dir/env.next"
    mv "$upgrade_dir/env.next" "$upgrade_dir/previous.env"
    sync
  fi
)

upgrade_clear() {
  upgrade_boot_unit remove
  rm -f "$upgrade_dir/state"
  sync
  rm -f "$upgrade_dir"/{previous.env,restore.yml,from,to,source,postgres,target,target.next,previous.yml,previous-override.yml,proxy}
}

# Only arm a boot job for a local root-owned systemd installation. Never
# execute a user-writable checkout as root or pass secrets to a unit.
upgrade_boot_unit() {
  [ "$(id -u)" = 0 ] && [ -d /run/systemd/system ] || return 0
  local path="$DIR" unit project
  [[ "$path" =~ ^/[a-zA-Z0-9_./-]+$ ]] || return 0
  unit="/etc/systemd/system/coltex-recover-$(printf %s "$DIR" | sha256sum | cut -c1-20).service"
  if [ "$1" = remove ]; then
    if [ -f "$unit" ] && grep -Fxq "# ColTex $DIR" "$unit"; then
      systemctl disable "$(basename "$unit")" >/dev/null 2>&1
      rm -f "$unit"
    fi
    return 0
  fi
  [ -z "${DOCKER_HOST:-}${COMPOSE_FILE:-}${COMPOSE_ENV_FILES:-}" ] || return 0
  [ "$(docker context show)" = default ] || return 0
  for path in "$DIR/coltex" "$DIR/services" "$DIR/services/"{deployment,upgrade}.sh "$DIR/.git" "$DIR/.env" "$DIR/docker-compose.yml" "$upgrade_dir"; do
    [ ! -L "$path" ] && [ "$(stat -c %u "$path")" = 0 ] && (( (8#$(stat -c %a "$path") & 022) == 0 )) || return 0
  done
  path="$DIR/docker-compose.override.yml"
  if [ -e "$path" ] || [ -L "$path" ]; then
    [ ! -L "$path" ] && [ "$(stat -c %u "$path")" = 0 ] && (( (8#$(stat -c %a "$path") & 022) == 0 )) || return 0
  fi
  path="$DIR"
  while [ "$path" != / ]; do
    [ "$(stat -c %u "$path")" = 0 ] && (( (8#$(stat -c %a "$path") & 022) == 0 )) || return 0
    path=$(dirname "$path")
  done
  [ -d "$DIR/.git" ] && [ ! -L "$DIR/.git" ] || return 0
  project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$pg")
  [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]
  if [ -e "$unit" ]; then grep -Fxq "# ColTex $DIR" "$unit"; fi
  cat >"$unit.next" <<EOF
# ColTex $DIR
[Unit]
Description=Finish interrupted ColTex deployment
Requires=docker.service
After=docker.service
ConditionPathExists=$DIR/.git/coltex-upgrade/state

[Service]
Type=oneshot
WorkingDirectory=$DIR
Environment=COMPOSE_PROJECT_NAME=$project
ExecStart=/bin/bash $DIR/coltex recover
TimeoutStartSec=600
Restart=on-failure
RestartSec=20

[Install]
WantedBy=multi-user.target
EOF
  chmod 644 "$unit.next"
  mv "$unit.next" "$unit"
  systemctl enable "$(basename "$unit")"
}

# Reattach only the exact existing Compose volume, never create an empty
# cluster during recovery. A major version change needs a separate upgrade.
upgrade_postgres() {
  local volume project image major
  read -r project volume major <"$upgrade_dir/postgres"
  [[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ && "$volume" = "${project}_postgres" && "$major" =~ ^[0-9]+$ ]]
  [ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$volume")" = "$project" ]
  image=$(docker compose config --images postgres)
  [ "$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$image" | sed -n 's/^PG_MAJOR=//p')" = "$major" ]
  docker compose -p "$project" up -d --no-build --pull never --no-deps --wait --wait-timeout 90 postgres
  pg=$(docker compose ps -q postgres)
  [ "$(upgrade_sql 'SELECT system_identifier FROM pg_control_system()')" = "$cluster" ]
}

upgrade_connect() {
  local id deadline=$((SECONDS + 90))
  pg=$(docker compose ps -aq postgres)
  if [ -z "$pg" ]; then
    upgrade_postgres
    return
  fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$pg")" != true ]; then docker start "$pg"; fi
  until id=$(upgrade_sql 'SELECT system_identifier FROM pg_control_system()' 2>/dev/null); do
    if [ "$SECONDS" -ge "$deadline" ]; then return 1; fi
    sleep 2
  done
  [ "$id" = "$cluster" ]
}

# Restart a previous release even if an older CLI used "down" before
# handing off. Only use the recorded local release, images and data volume.
upgrade_start_previous() {
  local tag project pg_password vk_password
  if [ -n "$(docker compose ps -aq server)" ]; then
    docker compose start
  else
    if [ -s "$upgrade_dir/previous.env" ]; then
      tag=$(sed -n 's/^COLTEX_IMAGE_TAG=//p' "$upgrade_dir/previous.env" | tail -1)
    else
      tag=$(get COLTEX_IMAGE_TAG)
    fi
    [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$ ]]
    [ "$tag" != "$(cat "$(git rev-parse --git-path coltex-update-pending)")" ]
    deployment_inputs
    [ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "${project}_postgres")" = "$project" ]
    git show "$tag:docker-compose.yml" >"$upgrade_dir/previous.yml"
    local files="$upgrade_dir/previous.yml"
    if git cat-file -e "$tag:docker-compose.override.yml" 2>/dev/null; then
      git show "$tag:docker-compose.override.yml" >"$upgrade_dir/previous-override.yml"
      files="$files:$upgrade_dir/previous-override.yml"
    fi
    COLTEX_IMAGE_TAG="$tag" COMPOSE_FILE="$files" docker compose --project-directory "$DIR" up -d --no-build --pull never
  fi
  wait_for_deployment 90
}

upgrade_sql() {
  docker exec -i "$pg" psql -X -qAt -U coltex -d postgres -v ON_ERROR_STOP=1 <<<"$1"
}

database_id() {
  upgrade_sql "SELECT oid FROM pg_database WHERE datname='$1'"
}

database_guard() {
  upgrade_sql "SELECT split_part(item,'=',2) FROM pg_db_role_setting
    CROSS JOIN LATERAL unnest(setconfig) AS opts(item)
    WHERE setdatabase=(SELECT oid FROM pg_database WHERE datname='coltex')
    AND setrole=0 AND split_part(item,'=',1)='coltex.upgrade_guard'"
}

# Flush the private journal before changing the state it describes.
upgrade_record() {
  phase="$1"
  printf '%s\n' "$phase $token $cluster $original $candidate $server_image $compiler_image $valkey_image" >"$upgrade_dir/next"
  mv "$upgrade_dir/next" "$upgrade_dir/state"
  sync
}

upgrade_space() {
  local need free
  need=$(upgrade_sql "SELECT (pg_database_size('coltex') * 2 / 1024) + 262144")
  free=$(docker exec "$pg" sh -ec 'df -Pk "$PGDATA"' | awk 'END {print $4}')
  [[ "$need" =~ ^[0-9]+$ && "$free" =~ ^[0-9]+$ ]]
  if [ "$free" -lt "$need" ]; then
    T upgrade_space need="$need" free="$free" >&2
    return 1
  fi
}

upgrade_check() {
  docker compose run --rm --pull never --no-deps -T -v "$DIR/data:/data:ro" \
    --entrypoint node server src/upgrade-check.ts "$@" "$cluster"
}

# Check the actual compiler before interrupting editing.
upgrade_tex() {
  docker compose run --rm --pull never --no-deps -T --user 1000:1000 --entrypoint sh compiler -ec '
    cd "$(mktemp -d)"
    export HOME="$PWD"
    printf "%s\n" "\documentclass{article}\begin{document}ColTex\end{document}" >test.tex
    timeout 60 pdflatex -no-shell-escape -halt-on-error -interaction=batchmode test.tex >/dev/null
    test -s test.pdf
  '
}

upgrade_drain() {
  local deadline=$((SECONDS + 300)) count
  while :; do
    count=$(docker compose exec -T valkey sh -ec '
      if [ -n "$VALKEY_PASSWORD" ]; then export VALKEYCLI_AUTH="$VALKEY_PASSWORD"; fi
      valkey-cli --raw eval "local n=0
        for _,q in ipairs(ARGV) do
          local k=\"bull:\"..q..\":\"
          n=n+redis.call(\"llen\",k..\"active\")+redis.call(\"llen\",k..\"wait\")
            +redis.call(\"zcard\",k..\"prioritized\")+redis.call(\"zcard\",k..\"delayed\")
        end return n" 0 compile word page synctex cleanup texlive
    ')
    [[ "$count" =~ ^[0-9]+$ ]]
    if [ "$count" = 0 ]; then return; fi
    if [ "$SECONDS" -ge "$deadline" ]; then T service_error service=compiler >&2; return 1; fi
    sleep 2
  done
}

upgrade_identity() {
  local id
  id=$(docker compose ps -q "$1")
  if [ -z "$id" ]; then T service_error service="$1" >&2; return 1; fi
  docker inspect -f '{{.Image}}' "$id"
}

upgrade_drop() {
  local actual
  actual=$(database_id "$1")
  if [ -n "$actual" ]; then
    [ "$actual" = "$2" ]
    upgrade_sql "DROP DATABASE $1"
  fi
}

upgrade_finish() {
  wait_for_deployment 90
  if [ "$candidate" != 0 ]; then upgrade_drop "$old" "$original"; fi
  setting COLTEX_UPDATING ""
  rm -f "$(git rev-parse --git-path coltex-update-pending)"
  upgrade_clear
}

upgrade_target() {
  local item
  for item in "$@"; do [[ "$item" =~ ^sha256:[a-f0-9]{64}$ ]]; done
  printf '%s %s %s\n' "$1" "$2" "$3" >"$upgrade_dir/target.next"
  mv "$upgrade_dir/target.next" "$upgrade_dir/target"
  # Image identities must be durable before publishing the opening decision.
  sync
}

upgrade_images() {
  local server_image="$1" compiler_image="$2" valkey_image="$3" digest
  for digest in "$@"; do [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]; done
  if [ "$(upgrade_identity server 2>/dev/null)" = "$server_image" ] &&
     [ "$(upgrade_identity compiler 2>/dev/null)" = "$compiler_image" ] &&
     [ "$(upgrade_identity valkey 2>/dev/null)" = "$valkey_image" ]; then return 0; fi
  local files="${COMPOSE_FILE:-docker-compose.yml}"
  if [ "$phase" != opening ] && [ -f "$upgrade_dir/previous.yml" ]; then
    files="$upgrade_dir/previous.yml"
    if [ -f "$upgrade_dir/previous-override.yml" ]; then files="$files:$upgrade_dir/previous-override.yml"; fi
  elif [ -z "${COMPOSE_FILE:-}" ] && [ -f docker-compose.override.yml ]; then
    files="$files:docker-compose.override.yml"
  fi
  # Compose may already have replaced containers or overwritten mutable tags.
  printf 'services:\n  server:\n    image: %s\n  compiler:\n    image: %s\n  valkey:\n    image: %s\n' \
    "$server_image" "$compiler_image" "$valkey_image" >"$upgrade_dir/restore.yml"
  local proxy
  proxy=$(cat "$upgrade_dir/proxy" 2>/dev/null || true)
  if [ "$phase" != opening ] && [[ "$proxy" =~ ^sha256:[a-f0-9]{64}$ ]]; then
    printf '  caddy:\n    image: %s\n' "$proxy" >>"$upgrade_dir/restore.yml"
    COMPOSE_FILE="$files:$upgrade_dir/restore.yml" docker compose --project-directory "$DIR" up -d --pull never --no-build --no-deps caddy
  fi
  COMPOSE_FILE="$files:$upgrade_dir/restore.yml" docker compose --project-directory "$DIR" up -d --pull never --no-build --no-deps valkey compiler server
  [ "$(upgrade_identity server)" = "$server_image" ]
  [ "$(upgrade_identity compiler)" = "$compiler_image" ]
  [ "$(upgrade_identity valkey)" = "$valkey_image" ]
}

upgrade_recover() {
  local current guard actual
  read -r phase token cluster original candidate server_image compiler_image valkey_image <"$upgrade_dir/state"
  [[ "$token" =~ ^[a-f0-9]{16}$ && "$cluster" =~ ^[0-9]+$ && "$original" =~ ^[1-9][0-9]*$ && "$candidate" =~ ^[0-9]+$ ]]
  for actual in "$server_image" "$compiler_image" "$valkey_image"; do [[ "$actual" =~ ^sha256:[a-f0-9]{64}$ ]]; done
  case "$phase" in preparing|cloning|switching|installing|opening|restoring) ;; *) return 1 ;; esac
  stage="coltex_stage_$token"
  old="coltex_old_$token"
  upgrade_connect
  current=$(database_id coltex)
  guard=$(database_guard)
  [ "$current" = "$original" ] || [ "$current" = "$candidate" ]
  [ -z "$guard" ] || [ "$guard" = "$token" ]
  # Once the decision to open is durable, even a lost RESET response
  # cannot authorize a rollback. It may still be in flight on the server.
  if [ "$phase" = opening ]; then
    if [ "$candidate" != 0 ]; then [ "$current" = "$candidate" ]; fi
    # The decision was committed with a verified set of images. Only
    # restart those exact builds, even if a tag moved during the outage.
    local forward_server forward_compiler forward_valkey
    if [ ! -f "$upgrade_dir/target" ] ||
       ! read -r forward_server forward_compiler forward_valkey <"$upgrade_dir/target" ||
       ! printf '%s %s %s\n' "$forward_server" "$forward_compiler" "$forward_valkey" | cmp -s - "$upgrade_dir/target"; then
      printf '%s\n' "Invalid upgrade image record: $upgrade_dir/target" >&2
      return 1
    fi
    upgrade_images "$forward_server" "$forward_compiler" "$forward_valkey"
    if [ -n "$guard" ]; then
      wait_for_deployment 120 guarded
      upgrade_sql 'ALTER DATABASE coltex RESET coltex.upgrade_guard'
    fi
    upgrade_finish
    return
  fi
  if [ "$current" != "$original" ]; then
    [ "$guard" = "$token" ]
    [ "$(database_id "$old")" = "$original" ]
  fi
  case "$phase" in
    installing|restoring)
      upgrade_record restoring
      # A verified guarded instance has never admitted writers. On boot
      # it may not have installed its signal handler yet. A previously
      # restored instance, however, can have real saves in flight.
      if [ "$guard" = "$token" ]; then docker compose stop -t 10 server
      else docker compose stop -t 180 server; fi
      ;;
  esac
  if [ "$current" != "$original" ]; then
    upgrade_sql "BEGIN; ALTER DATABASE coltex RENAME TO $stage;
      ALTER DATABASE $old RENAME TO coltex; ALTER DATABASE coltex ALLOW_CONNECTIONS true; COMMIT"
  else
    upgrade_sql "BEGIN; ALTER DATABASE coltex ALLOW_CONNECTIONS true;
      ALTER DATABASE coltex RESET coltex.upgrade_guard; COMMIT"
  fi
  if [ "$phase" = restoring ] && grep -qs '^absent$' "$upgrade_dir/proxy"; then
    docker compose --profile proxy rm -sf caddy
  fi
  if [ -f "$upgrade_dir/previous.env" ]; then
    cat "$upgrade_dir/previous.env" >"$upgrade_dir/env.next"
    chmod 600 "$upgrade_dir/env.next"
    mv "$upgrade_dir/env.next" .env
    sync
  elif [ -f "$upgrade_dir/source" ]; then
    local tag
    tag=$(cat "$upgrade_dir/source")
    [[ "$tag" =~ ^[a-zA-Z0-9._-]*$ ]]
    setting COLTEX_IMAGE_TAG "$tag"
  fi
  if [ "$phase" = restoring ]; then
    upgrade_images "$server_image" "$compiler_image" "$valkey_image"
  else
    if [ -n "$(docker compose ps -aq server)" ] && [ -n "$(docker compose ps -aq compiler)" ]; then
      docker compose start valkey compiler server
    else
      upgrade_images "$server_image" "$compiler_image" "$valkey_image"
    fi
  fi
  # A restarted original container keeps its local pause marker. Wait for
  # the control socket and release only after restoring the original DB.
  local n
  for n in {1..60}; do
    if upgrade_control cancel; then break; fi
    sleep 1
  done
  wait_for_deployment 90
  # CREATE may have succeeded just before its OID could be recorded.
  if [ "$phase" = cloning ]; then candidate=$(database_id "$stage"); fi
  if [ -n "$candidate" ] && [ "$candidate" != 0 ]; then upgrade_drop "$stage" "$candidate"; fi
  upgrade_clear
  T upgrade_restored
}

# Control the running process through its private Unix socket. Older images
# have no listener. Never treat a failed command on a capable image as legacy.
upgrade_control() {
  local action="$1" server support
  server=$(docker compose ps -q server) || return 1
  [ -n "$server" ] || { [ "$action" != freeze ]; return; }
  support=$(docker exec "$server" sh -c 'if [ -f src/maintenance-command.ts ]; then echo supported; else echo legacy; fi') || return 1
  case "$support" in
    supported) docker exec "$server" node src/maintenance-command.ts "$action" ;;
    legacy) if [ "$action" = announce ]; then T upgrade_legacy >&2; fi ;;
    *) return 1 ;;
  esac
}

upgrade_apply() {
  local pending server guard swap=''
  pg=$(docker compose ps -q postgres)
  cluster=$(upgrade_sql 'SELECT system_identifier FROM pg_control_system()')
  original=$(database_id coltex)
  [[ "$cluster" =~ ^[0-9]+$ && "$original" =~ ^[1-9][0-9]*$ ]]
  [ "$(upgrade_sql "SELECT datallowconn FROM pg_database WHERE oid=$original")" = t ]
  guard=$(database_guard)
  [ -z "$guard" ]
  pending=$(upgrade_check plan coltex "$original")
  [[ "$pending" =~ ^[0-9]+$ ]]
  if [ "$pending" != 0 ]; then
    # CREATE DATABASE does not inherit database-specific grants, role
    # settings or connection limits. Only handle the bundled configuration.
    if [ "$(upgrade_sql "SELECT count(*) FROM pg_database WHERE oid=$original
      AND datdba='coltex'::regrole AND datacl IS NULL AND datconnlimit=-1
      AND NOT EXISTS (SELECT FROM pg_db_role_setting WHERE setdatabase=$original)")" != 1 ]; then
      T config_error >&2
      return 1
    fi
    upgrade_space
  fi
  server=$(docker compose ps -q server)
  server_image=$(upgrade_identity server)
  compiler_image=$(upgrade_identity compiler)
  valkey_image=$(upgrade_identity valkey)
  upgrade_tex
  upgrade_drain
  token=$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \n')
  [[ "$token" =~ ^[a-f0-9]{16}$ ]]
  stage="coltex_stage_$token"
  old="coltex_old_$token"
  [ "$(upgrade_sql "SELECT count(*) FROM pg_database WHERE datname IN ('$stage','$old')")" = 0 ]
  candidate=0
  local project volume major
  project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$pg")
  volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$pg")
  major=$(upgrade_sql "SELECT current_setting('server_version_num')::int / 10000")
  [ "$volume" = "${project}_postgres" ] || { T config_error >&2; return 1; }
  printf '%s %s %s\n' "$project" "$volume" "$major" >"$upgrade_dir/postgres"
  local proxy
  proxy=$(docker compose --profile proxy ps -aq caddy)
  if [ -n "$proxy" ]; then
    docker inspect -f '{{.Image}}' "$proxy" >"$upgrade_dir/proxy"
  elif docker compose config --services | grep -x caddy >/dev/null; then
    echo absent >"$upgrade_dir/proxy"
  fi
  upgrade_boot_unit arm
  T upgrade_pause count="$pending"
  upgrade_record preparing
  upgrade_control freeze
  docker compose stop -t 180 server
  [ "$(docker inspect -f '{{.State.ExitCode}}' "$server")" = 0 ]
  upgrade_drain
  docker compose stop -t 300 compiler
  if [ "$pending" != 0 ]; then
    upgrade_space
    upgrade_record cloning
    upgrade_sql 'ALTER DATABASE coltex ALLOW_CONNECTIONS false'
    upgrade_sql "CREATE DATABASE $stage TEMPLATE coltex STRATEGY FILE_COPY"
    candidate=$(database_id "$stage")
    [[ "$candidate" =~ ^[1-9][0-9]*$ ]]
    upgrade_record switching
    upgrade_check migrate "$stage" "$candidate"
    swap="ALTER DATABASE coltex RENAME TO $old; ALTER DATABASE $stage RENAME TO coltex;"
  else
    upgrade_check verify coltex "$original"
    upgrade_record switching
  fi
  upgrade_sql "BEGIN; $swap ALTER DATABASE coltex SET coltex.upgrade_guard='$token'; COMMIT"
  upgrade_record installing
  upgrade_postgres
  docker compose up -d --pull never --no-build --no-deps valkey compiler server
  if docker compose config --services | grep -x caddy >/dev/null; then
    docker compose up -d --pull never --no-build --no-deps caddy
  fi
  wait_for_deployment 120 guarded
  [ "$(database_guard)" = "$token" ]
  # Compose can reuse a stopped container when the image is unchanged.
  # Drop its local marker while the database still gates all traffic.
  upgrade_control cancel
  local new_server new_compiler new_valkey
  new_server=$(upgrade_identity server)
  new_compiler=$(upgrade_identity compiler)
  new_valkey=$(upgrade_identity valkey)
  upgrade_target "$new_server" "$new_compiler" "$new_valkey"
  upgrade_record opening
  upgrade_sql 'ALTER DATABASE coltex RESET coltex.upgrade_guard'
  upgrade_finish
}

upgrade_exit() {
  local rc="$?"
  trap - EXIT INT TERM HUP
  if [ "$rc" != 0 ] && [ -f "$upgrade_dir/state" ]; then
    T upgrade_interrupted >&2
    if [ "$operation" = apply ]; then
      upgrade_recover
    fi
  fi
  exit "$rc"
}

protected_upgrade() (
  set -euo pipefail
  umask 077
  local operation="$1" phase token cluster original candidate server_image compiler_image valkey_image pg stage old
  mkdir -p "$upgrade_dir"
  trap upgrade_exit EXIT
  trap 'exit 130' INT TERM HUP
  if [ "$operation" = recover ]; then
    if [ -f "$upgrade_dir/state" ]; then upgrade_recover; fi
  else
    [ ! -e "$upgrade_dir/state" ]
    upgrade_apply
  fi
)
