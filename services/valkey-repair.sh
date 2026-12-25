# Runs on stdin in the stopped service's exact Alpine image, with no network.
# /source is read-only except for the final atomic replacement. /archive is
# a private volume separate from the live data. Never check or fix in place.
set -eu
set -o pipefail
umask 077
export LC_ALL=C
stage=$1
original=/archive/original
work=/archive/work
dir=appendonlydir
manifest=appendonly.aof.manifest
tmp=.coltex-replacement
regular() { [ -f "$1" ] && [ ! -L "$1" ] && [ "$(stat -c %h "$1")" = 1 ]; }
space() {
  free=$(df -Pk "$1" | awk 'END {print $4}')
  [ "$free" -gt "$2" ] || { echo SPACE; exit 1; }
}
# Only the bundled layout. Reject links, traversal, extra segments and
# unknown manifest formats before running any tool that follows a filename.
layout() (
  cd "$1"
  [ -d "$dir" ] && [ ! -L "$dir" ]
  for f in * .[!.]* ..?*; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    case "$f" in
      appendonlydir) ;;
      dump.rdb) regular "$f" ;;
      *) exit 1 ;;
    esac
  done
  cd "$dir"
  regular "$manifest"
  awk '
    NF != 6 || $1 != "file" || $3 != "seq" || $4 !~ /^[0-9]+$/ || $5 != "type" || seen[$2]++ { exit 1 }
    NR == 1 && $6 == "b" && $2 ~ /^appendonly\.aof\.[0-9]+\.base\.(rdb|aof)$/ { next }
    NR > 1 && $6 == "i" && $2 ~ /^appendonly\.aof\.[0-9]+\.incr\.aof$/ && $4 > n { n=$4; next }
    { exit 1 }
    END { if (NR < 2) exit 1 }
  ' "$manifest"
  awk '{print $2}' "$manifest" | while read -r name; do regular "$name"; done
  for f in * .[!.]* ..?*; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    regular "$f"
    if [ "$f" = "$tmp" ] && [ "$stage" = publish ] && [ "$1" = /source ]; then continue; fi
    [ "$f" = "$manifest" ] || awk -v f="$f" '$2==f {ok=1} END{exit !ok}' "$manifest"
  done
)
fingerprint() (
  cd "$1"
  for f in dump.rdb "$dir"/*; do
    [ -f "$f" ] || continue
    stat -c '%u %g %a' "$f"
    sha256sum "$f"
  done | sha256sum | cut -d ' ' -f 1
)

layout /source
if [ "$stage" = backup ]; then
  # A cut before the backup rename leaves only a disposable staging copy.
  if [ ! -d "$original" ]; then
    rm -rf /archive/staging
    bytes=$(du -sk /source | awk '{print $1}')
    space /archive "$((bytes * 3 + 16384))"
    cp -a /source /archive/staging
    layout /archive/staging
    [ "$(fingerprint /source)" = "$(fingerprint /archive/staging)" ]
    sync
    mv /archive/staging "$original"
    sync
  fi
  layout "$original"
  digest=$(fingerprint "$original")
  [ "$digest" = "$(fingerprint /source)" ]
  echo "$digest"
  exit 0
fi

layout "$original"
[ "$(fingerprint "$original")" = "$2" ]
last=$(awk 'END {print $2}' "$original/$dir/$manifest")
file="$original/$dir/$last"
size=$(stat -c %s "$file")
if [ "$stage" = prepare ]; then
  [ "$(fingerprint /source)" = "$2" ]
  rm -rf "$work"
  space /archive "$(( $(du -sk "$original" | awk '{print $1}') * 2 + 16384 ))"
  cp -a "$original" "$work"
  cd "$work/$dir"
  # Require an explicit invalid final segment and a complete transaction
  # boundary from the version-matched checker. Never print application data.
  valkey-check-aof "$manifest" >/tmp/check 2>&1 && exit 1
  grep -Fq "AOF $last format error" /tmp/check
  length=$(awk -v file="$last," '$1=="AOF" && $2=="analyzed:" && $3=="filename="file && $5 ~ /^ok_up_to=[0-9]+,$/ {gsub(/[^0-9]/,"",$5); print $5}' /tmp/check)
  case "$length" in ''|*[!0-9]*) exit 1 ;; esac
  lost=$((size - length))
  [ "$lost" -gt 0 ] && [ "$lost" -le 4096 ]
  tail -c "$lost" "$file" | od -An -v -tu1 | awk -v n="$lost" '
    {for(i=1;i<=NF;i++) if($i!=0) bad=1; count+=NF} END{exit (bad || count!=n)}'
  # Construct exactly the verified prefix. No general --fix or truncation
  # of any other file is permitted, even on the copy.
  head -c "$length" "$file" >"$last"
  [ "$(stat -c %s "$last")" = "$length" ]
  valkey-check-aof "$manifest" >/tmp/recheck 2>&1
  sync
  echo "$length $size $(fingerprint "$work")"
  exit 0
fi
layout "$work"
[ "$(fingerprint "$work")" = "$3" ]
case "$stage" in
  probe)
    # Run on a third copy, as startup itself may change metadata.
    rm -rf /archive/probe
    cp -a "$work" /archive/probe
    valkey-server --dir /archive/probe --port 0 --unixsocket /tmp/probe.sock \
      --appendonly yes --aof-load-truncated no --save '' >/tmp/startup 2>&1 &
    pid=$!
    trap 'kill "$pid" 2>/dev/null || true' EXIT
    for i in $(seq 1 120); do
      if [ "$(valkey-cli -s /tmp/probe.sock ping 2>/dev/null || true)" = PONG ]; then
        valkey-cli -s /tmp/probe.sock shutdown nosave
        wait "$pid"
        trap - EXIT
        rm -rf /archive/probe
        exit 0
      fi
      kill -0 "$pid"
      sleep 1
    done
    exit 1 ;;
  publish)
    cd "/source/$dir"
    current=$(fingerprint /source)
    if [ "$current" = "$2" ]; then
      rm -f "$tmp"
      space /source "$((size / 1024 + 1024))"
      cp -p "$work/$dir/$last" "$tmp"
      cmp "$tmp" "$work/$dir/$last"
      sync
      mv -f "$tmp" "$last"
    fi
    sync
    [ "$(fingerprint /source)" = "$3" ] ;;
  *) exit 1 ;;
esac
