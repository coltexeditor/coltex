# Sourced by coltex (mutations use the deployment lock). Keep compatible with Bash 3.2.
# Never source the recovery record or run the controller in a conditional.
repair_confirm() {
  local reply=''
  printf '%s [y/N] ' "$(T "$@")" >&2
  IFS= read -r reply || return 1
  case "$reply" in y|Y|yes|Yes|YES) return 0 ;; *) return 1 ;; esac
}

repair_id() {
  local id
  id=$(docker compose ps -aq "$1") || return 1
  [ -n "$id" ] || return 0
  [ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")" = "$DIR" ] || return 1
  docker inspect -f '{{.Id}}' "$id"
}

repair_running() {
  [ -n "$1" ] && [ "$(docker inspect -f '{{.State.Status}}' "$1")" = running ]
}

repair_ping() {
  printf '%s\n' "$vk_password" | docker exec -i "$vk" sh -ec '
    IFS= read -r VALKEYCLI_AUTH
    export VALKEYCLI_AUTH
    test "$(valkey-cli ping)" = PONG
  ' >/dev/null 2>&1
}

# Bind each transaction to these exact containers and volumes. Never mount
# a missing named volume (Docker would silently create an empty one).
repair_volume() {
  local meta
  meta=$(docker volume inspect -f '{{.Driver}}:{{index .Labels "com.docker.compose.project"}}:{{index .Labels "com.docker.compose.volume"}}:{{len .Options}}' "$volume") || return 1
  [ "$meta" = "local:$project:valkey:0" ] || return 1
  [ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$vk")" = "$volume" ]
}

repair_archive() {
  local stamp
  stamp=$(docker volume inspect -f '{{.Driver}}:{{index .Labels "coltex.repair"}}:{{len .Options}}' "$archive") || return 1
  [ "$stamp" = "local:$identity:0" ]
}

repair_save() {
  phase=$1
  printf '%s\n' "$phase $identity $archive $before $after" >"$repair_state.next"
  sync
  mv -f "$repair_state.next" "$repair_state"
  sync
}

repair_helper() {
  local access=readonly, users
  if [ "$1" = publish ]; then access=''; fi
  repair_volume && repair_archive || return 1
  users=$(docker ps -q --filter "volume=$volume" --filter "volume=$archive") || return 1
  [ -z "$users" ] || return 1
  docker run --rm -i --pull never --network none --read-only --tmpfs /tmp --cap-drop ALL \
    --cap-add CHOWN --cap-add FOWNER --cap-add DAC_OVERRIDE --security-opt no-new-privileges \
    --mount "type=volume,src=$volume,dst=/source,${access}volume-nocopy" \
    --mount "type=volume,src=$archive,dst=/archive,volume-nocopy" \
    --entrypoint sh "$vk_image" -se -- "$1" "$before" "$after" <"$DIR/services/valkey-repair.sh"
}

repair_close() {
  rm -f "$repair_state"
  sync
  T repair_copy name="$archive"
}

repair_decline() {
  # Only available before freeze. Do not leave the installation locked
  # because the input was unsafe or the operator declined publication.
  docker update --restart=unless-stopped "$vk" >/dev/null
  repair_close
  T repair_manual >&2
  return 1
}

repair_inspect() {
  local result length size
  docker update --restart=no "$vk" >/dev/null
  docker stop -t 30 "$vk" >/dev/null
  T repair_copy name="$archive"
  before=$(repair_helper backup) || repair_decline
  [[ "$before" =~ ^[a-f0-9]{64}$ ]] || repair_decline
  result=$(repair_helper prepare) || repair_decline
  read -r length size after <<<"$result"
  [[ "$length" =~ ^[0-9]+$ && "$size" =~ ^[0-9]+$ && "$after" =~ ^[a-f0-9]{64}$ ]] || repair_decline
  repair_helper probe || repair_decline
  if ! repair_confirm repair_cut bytes="$((size - length))"; then
    docker update --restart=unless-stopped "$vk" >/dev/null
    repair_close
    return 1
  fi
  repair_save freeze
}

repair_offline() {
  # Resume a cut during the countdown by repeating the complete drain.
  if repair_running "$server"; then
    docker exec "$server" test -f src/maintenance-command.ts
    if docker exec "$server" test -e /tmp/coltex-maintenance.lock; then
      upgrade_control refreeze
    else
      upgrade_control freeze
    fi
  else
    [ "$(docker inspect -f '{{.State.Status}}' "$server")" = exited ]
  fi
  docker update --restart=no "$server" "$compiler" >/dev/null
  docker stop -t 180 "$server" >/dev/null
  if [ "$(docker inspect -f '{{.State.ExitCode}}' "$server")" != 0 ]; then
    T repair_manual >&2
    return 1
  fi
  docker stop -t 300 "$compiler" >/dev/null
  repair_save publish
}

repair_open() {
  local id
  for id in "$vk" "$compiler" "$server"; do
    docker update --restart=unless-stopped "$id" >/dev/null
    if ! repair_running "$id"; then docker start "$id" >/dev/null; fi
    if [ "$id" = "$vk" ]; then
      local deadline=$((SECONDS + 60))
      until repair_ping; do [ "$SECONDS" -lt "$deadline" ] || return 1; sleep 1; done
    fi
  done
  wait_for_deployment 90 repair </dev/null
  docker exec "$server" node -e '
    const fs = require("fs"), dir = "/data/pending-saves"
    try {
      if (fs.readdirSync(dir).some(name => /\.(pending|tmp)$/.test(name))) process.exit(1)
    } catch (err) { if (err.code !== "ENOENT") throw err }
  ' || { T repair_resume >&2; return 1; }
  upgrade_control cancel
  wait_for_deployment 15 </dev/null
  repair_close
  if repair_confirm repair_delete; then
    repair_archive
    docker volume rm "$archive"
  fi
}

repair_aof() {
  local phase='' before=- after=- archive='' identity saved extra vk_image id
  [ -n "$server" ] && [ -n "$compiler" ] && repair_volume || { T repair_manual >&2; return 1; }
  vk_image=$(docker inspect -f '{{.Image}}' "$vk")
  identity=$(printf '%s\n' "$project" "$pg" "$vk" "$compiler" "$server" "$volume" | git hash-object --stdin)
  umask 077
  if [ -f "$repair_state" ]; then
    read -r phase saved archive before after extra <"$repair_state"
    [ "$identity" = "$saved" ] && [ -z "$extra" ] && [[ "$archive" =~ ^coltex-repair-[0-9a-f]{32}$ ]] || return 1
    printf '%s\n' "$phase $saved $archive $before $after" | cmp -s - "$repair_state"
    repair_archive
    case "$phase" in
      inspect) [ "$before:$after" = '-:-' ] ;;
      freeze|publish|opening) [[ "$before" =~ ^[a-f0-9]{64}$ && "$after" =~ ^[a-f0-9]{64}$ ]] ;;
      *) return 1 ;;
    esac
    T repair_resume
    T repair_copy name="$archive"
    [ "$dry" = no ] && repair_confirm repair_action service="$phase" || return 1
  else
    for id in "$server" "$compiler" "$vk"; do
      [ "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$id")" = unless-stopped ] || { T repair_manual >&2; return 1; }
    done
    [ "$dry" = no ] && repair_confirm repair_stop || return 1
    archive="coltex-repair-$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
    [[ "$archive" =~ ^coltex-repair-[0-9a-f]{32}$ ]]
    docker volume create --label "coltex.repair=$identity" "$archive" >/dev/null
    repair_archive
    repair_save inspect
  fi
  if [ "$phase" = inspect ]; then repair_inspect; fi
  if [ "$phase" = freeze ]; then repair_offline; fi
  if [ "$phase" = publish ]; then
    for id in "$vk" "$compiler" "$server"; do
      [ "$(docker inspect -f '{{.State.Running}}:{{.HostConfig.RestartPolicy.Name}}' "$id")" = false:no ]
    done
    repair_helper publish || { T repair_manual >&2; return 1; }
    # Once opening is durable, never replay a file over fresh queue writes.
    repair_save opening
  fi
  repair_open
}

repair_service() {
  local name=$1 id=$2
  repair_running "$id" && return 0
  T service_error service="$name"
  if [ "$dry" = yes ]; then faults=1; return 0; fi
  repair_confirm repair_action service="$name" || return 1
  if [ -z "$id" ]; then
    # Stateless services only. Never create an empty database or queue.
    [ "$name" = server ] || [ "$name" = compiler ] || return 1
    docker compose up -d --no-deps --no-build --pull never "$name"
  else
    docker start "$id" >/dev/null
  fi
}

repair_main() {
  local dry=no target='' arg project pg_password vk_password vk_sync pg vk server compiler volume faults=0
  for arg in "$@"; do
    case "$arg" in
      --dry-run) dry=yes ;;
      server|compiler|valkey|postgres) [ -z "$target" ] || return 2; target=$arg ;;
      *) T help >&2; return 2 ;;
    esac
  done
  if [ "$dry" = no ]; then deployment_lock || { T upgrade_busy >&2; return 1; }; fi
  if [ -f "$upgrade_dir/state" ]; then
    T upgrade_interrupted
    [ -z "$target" ] && [ "$dry" = no ] && repair_confirm repair_action service="coltex recover" || return 1
    protected_upgrade recover
    return
  fi
  if [ -f "$(git rev-parse --git-path coltex-update-pending)" ]; then T retry_update >&2; return 1; fi
  [ -f .env ] || { T env_missing >&2; return 1; }
  deployment_inputs && [ -n "$pg_password" ] && [ -n "$vk_password" ] &&
    docker compose config -q >/dev/null 2>&1 || { T config_error >&2; return 1; }
  pg=$(repair_id postgres)
  vk=$(repair_id valkey)
  server=$(repair_id server)
  compiler=$(repair_id compiler)
  volume="${project}_valkey"
  [ -n "$pg" ] && [ -n "$vk" ] && [ -s data/.secret ] && [ ! -L data/.secret ] &&
    [ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$pg")" = "${project}_postgres" ] &&
    [ -d data/projects ] && [ -d data/outputs ] &&
    [ ! -L data ] && [ ! -L data/projects ] && [ ! -L data/outputs ] && repair_volume ||
    { T repair_manual >&2; return 1; }
  # A wrong credential must never turn a failed PING into an offline repair.
  local actual
  actual=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$vk" | sed -n 's/^VALKEY_PASSWORD=//p')
  [ "$actual" = "$vk_password" ] || { T vk_missing >&2; return 1; }
  if [ -f "$repair_state" ] && [ -n "$target" ] && [ "$target" != valkey ]; then T repair_resume >&2; return 1; fi
  if [ -z "$target" ] || [ "$target" = postgres ]; then repair_service postgres "$pg"; fi
  if repair_running "$pg"; then verify_database "$pg"; else T db_unavailable >&2; return 1; fi
  if [ -f "$repair_state" ]; then repair_aof; return; fi
  if ! repair_ping; then
    if valkey_diagnosis; then
      [ -z "$target" ] || [ "$target" = valkey ] || return 1
      repair_aof
      return
    fi
    if [ -z "$target" ] || [ "$target" = valkey ]; then repair_service valkey "$vk"; fi
    local deadline=$((SECONDS + 20))
    until repair_ping; do
      if [ "$dry" = yes ] || [ "$SECONDS" -ge "$deadline" ]; then T service_error service=Valkey >&2; return 1; fi
      sleep 1
    done
  fi
  if [ -z "$target" ] || [ "$target" = compiler ]; then repair_service compiler "$compiler"; fi
  if [ -z "$target" ] || [ "$target" = server ]; then repair_service server "$server"; fi
  [ "$faults" = 0 ] || return 1
  if [ "$dry" = yes ]; then wait_for_deployment 0; else wait_for_deployment 60; fi
}
