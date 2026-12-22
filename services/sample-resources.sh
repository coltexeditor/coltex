#!/bin/sh
# Run alongside a service's health probe. Never expose the Docker socket or
# another service's cgroup. Each service has a separate snapshot volume.
set -eu
cd /sys/fs/cgroup
if [ -r memory.current ]; then
  read -r bytes < memory.current
  inactive=$(awk '$1=="inactive_file"{print $2}' memory.stat)
  usec=$(awk '$1=="usage_usec"{print $2}' cpu.stat)
else
  read -r bytes < memory/memory.usage_in_bytes
  inactive=$(awk '$1=="total_inactive_file"{print $2}' memory/memory.stat)
  read -r nanos < cpuacct/cpuacct.usage
  usec=$((nanos / 1000))
fi
[ -n "$inactive" ] && [ -n "$usec" ] || exit 1
read -r uptime rest < /proc/uptime
read -r name < /proc/sys/kernel/hostname
used=$((bytes - inactive))
[ "$used" -ge 0 ] || used=0
cd /run/coltex-sample
printf '%s %s %s %s\n' "$name" "$uptime" "$usec" "$used" > next
mv -f next current
