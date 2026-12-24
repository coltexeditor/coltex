#!/usr/bin/env bash
# Create/remove/read a disposable cgroup v2 slice inside the Docker Desktop
# Linux VM. Used only for shared-budget validation of disposable containers.
# This constrains the four ColTex services together; it is NOT a full VM/OS
# resource boundary.
set -euo pipefail

slice="${2:-/coltex-validation-budget}"

[[ "$slice" =~ ^/coltex-(validation-budget|low-[A-G]|soak-[a-z0-9-]{1,24}-budget)$ ]] || {
  echo 'Invalid validation slice' >&2
  exit 2
}

create() {
  local cpus="${1:-2}" mem_bytes="${2:-2147483648}"
  [[ "$cpus" =~ ^[1-9]$ && "$mem_bytes" =~ ^[1-9][0-9]{6,10}$ ]] || exit 2
  local cpu_quota=$((cpus * 100000))
  docker run --rm --network=none --privileged --cgroupns=host alpine sh -c "
    set -e
    mkdir -p /sys/fs/cgroup$slice
    echo '+cpu +memory +pids' > /sys/fs/cgroup$slice/cgroup.subtree_control
    echo '$cpu_quota 100000' > /sys/fs/cgroup$slice/cpu.max
    echo '$mem_bytes' > /sys/fs/cgroup$slice/memory.max
    echo 512 > /sys/fs/cgroup$slice/pids.max
    printf 'cpu.max='; cat /sys/fs/cgroup$slice/cpu.max
    printf 'memory.max='; cat /sys/fs/cgroup$slice/memory.max
  "
}

destroy() {
  docker run --rm --network=none --privileged --cgroupns=host alpine sh -c "
    set -e
    if [ -d /sys/fs/cgroup$slice ]; then
      # Ensure no containers remain before rmdir; caller must compose down first.
      rmdir /sys/fs/cgroup$slice 2>/dev/null || {
        echo 'cgroup slice still has processes; stop validation containers first' >&2
        exit 1
      }
    fi
  "
}

case "$1" in
  create)
    # Usage: create SLICE CPUS MEM_BYTES
    slice="${2:?slice}"
    create "${3:?cpus}" "${4:?memory_bytes}"
    ;;
  destroy)
    destroy
    ;;
  stats)
    docker run --rm --network=none --read-only --cgroupns=host alpine sh -c "
      for f in memory.current memory.max memory.peak memory.events cpu.max cpu.stat pids.current; do
        if [ -f /sys/fs/cgroup$slice/\$f ]; then
          echo \"### \$f\"
          cat /sys/fs/cgroup$slice/\$f
        fi
      done
    "
    ;;
  *)
    echo "Usage: $0 create SLICE CPUS MEM_BYTES | destroy SLICE | stats SLICE" >&2
    exit 2
    ;;
esac
