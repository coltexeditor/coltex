# Pre-release validation tooling

These scripts are manual release-validation tools. They are not part of `pnpm test` or CI and they never run automatically.

**Safety**: every script targets disposable validation Compose projects (`coltex-validation*`, `coltex-lowcfg`, `coltex-soak`, `coltex-upgrade*`, `coltex-storage-full`) with dedicated data directories under `/tmp`, dedicated loopback ports and synthetic test accounts/data. Never point them at the preview or production project, database, Redis or data directory. Docker global settings are not changed.

## Files

| File | Scope |
| --- | --- |
| `compose-validation.yml` | Isolated full stack for validation (separate project/data/ports; loopback-only PostgreSQL/Valkey; production-like compiler hardening and internal backend network). |
| `compose-cgroup-parent.yml` | Places all four services under one shared cgroup v2 parent slice for low-configuration testing. |
| `cgroup-slice.sh` | Creates/destroys/inspects a disposable cgroup v2 slice inside the Docker Desktop Linux VM (`cpu.max`, `memory.max`, `pids.max`). |
| `lib.ts` | HTTP cookie jars, API helpers, real WebSocket/Yjs connections, Docker/Compose helpers, PostgreSQL/Redis helpers. |
| `fake-webdav.ts` | Host-side disposable WebDAV fixture reachable from validation containers via `host.docker.internal`; supports unavailable/507/aborted-upload fault modes. |
| `fake-s3.ts` | Host-side disposable S3-compatible fixture (path-style, no signature checks) for storage/restore/outage tests. |
| `run-data-reliability.ts` | Autosave semantics and durability window; concurrent edits, undo/redo, 64 KiB paste, 1 MiB full replacement, rename/delete/recreate, stale offline rejoin, comments/tracked changes accept/reject/undo, history restore and git fsck. |
| `run-fault-injection.ts` | Graceful stop/start, container SIGKILL and explicit start (client connected vs closed), PostgreSQL outage, read-only bind-mount probe, Valkey outage during compile, compiler SIGKILL mid-build. Run the separate snapshot fixture too. |
| `run-pg-outage.ts` | Focused PostgreSQL stop/recovery: server crash behaviour, offline browser edit and convergence after PostgreSQL returns. |
| `run-snapshot-fault.ts` | Fast repeated SIGKILL during 80 MB history snapshots, git fsck, atomic branch and leftover staging directories. |
| `run-stale-first-open.ts` | Minimal reproduction of the first-open / offline stale Yjs document duplication finding. |
| `run-snapshot-fault.ts` | Container SIGKILL after detecting an active import during large history snapshots (three rounds), git fsck and staging-directory inspection. |
| `run-backup-restore.ts` | Real WebDAV plain/encrypted backups, retention, destination failures, restore into fresh stacks, wrong password/corrupt/non-empty protections, local and S3 target storage, Git bridge, secret/session behaviour, post-restore edit/compile/snapshot, RPO/RTO measurements. |
| `run-security.ts` | Role permission matrix, WebSocket viewer/reviewer/live downgrade/removal, Git bridge, MCP/Origin, headers, traversal/zip-slip, session lifecycle, account suspend/delete, login rate limit, compiler network/container isolation and cleanup. |
| `run-low-config.ts` | Seven shared-cgroup profiles (A–G): cold start, idle, project matrix, failure/timeout recovery, repeated 10-project waves, 20 WS connections / 4 writers / mixed load, comments, snapshots, compiles, cgroup peak/OOM/throttling. |
| `run-soak.ts` | Recoverable continuous soak with JSONL samples/state, 20 WS connections, 4 writers, 2 reviewers, 14 readers, bounded edits, 100 comments/100 tracked suggestions, snapshots, compiles, backups, reconnects, file/project switches and release-phase sampling. |
| `run-browser-resilience.ts` | Real Chromium + production web build: multi-user offline 5 s/30 s/optional 5 min, 1 s flapping, same-user multi-tab, refresh/close/reopen, convergence/duplication. |
| `run-inserttext.ts` | Isolates Playwright/CDP `keyboard.insertText` vs `ClipboardEvent` vs real clipboard Ctrl+V for 100–1800-line input in a textarea and the CodeMirror editor. |
| `run-storage-full.ts` | Disposable 8 MiB tmpfs project-storage volume for ENOSPC + collaborative save failure/recovery. |

## Example commands

Run Node scripts from the repository root. Export test image names (never use the preview data directory):

```bash
umask 077
export VAL_PROJECT_NAME=coltex-validation
export VAL_DATA_DIR="$(mktemp -d /tmp/coltex-validation.XXXXXXXX)/instance"
export VAL_HTTP_PORT=3792 VAL_POSTGRES_PORT=5440 VAL_VALKEY_PORT=6390
export VAL_SERVER_IMAGE=coltex-validation:server VAL_COMPILER_IMAGE=coltex-validation:compiler

docker compose -f apps/server/benchmarks/validation/compose-validation.yml down -v
mkdir -p "$VAL_DATA_DIR"/data/{projects,outputs}
chmod 777 "$VAL_DATA_DIR"/data{,/projects,/outputs}
docker compose -f apps/server/benchmarks/validation/compose-validation.yml up -d --no-build
node apps/server/benchmarks/validation/run-stale-first-open.ts --out /tmp/validation-first-open.json
node apps/server/benchmarks/validation/run-pg-outage.ts --out /tmp/validation-pg.json
node apps/server/benchmarks/validation/run-storage-full.ts --out /tmp/validation-storage.json
node apps/server/benchmarks/validation/run-snapshot-fault.ts --out /tmp/validation-snapshot.json
node apps/server/benchmarks/validation/run-data-reliability.ts --out /tmp/validation-data.json
node apps/server/benchmarks/validation/run-security.ts --out /tmp/validation-security.json
node apps/server/benchmarks/validation/run-fault-injection.ts --out /tmp/validation-faults.json
node apps/server/benchmarks/validation/run-backup-restore.ts --out /tmp/validation-backup.json
```

Low-config and soak scripts manage their own isolated stack/cgroup slice/reader container and clean up with `--cleanup` where supported:

```bash
node apps/server/benchmarks/validation/run-low-config.ts --profiles A,C,D,E,B,F,G --mixed-seconds 1800 --out /tmp/validation-low-config.json
node apps/server/benchmarks/validation/run-soak.ts \
  --duration 900 --release-seconds 60 --sample-seconds 15 --switch-seconds 120 \
  --checkpoint /tmp/coltex-soak.jsonl --state /tmp/coltex-soak.state.json --out /tmp/coltex-soak-summary.json
# Resume an interrupted soak against the same state/stack:
node apps/server/benchmarks/validation/run-soak.ts --resume --duration 28800 --release-seconds 1200 --cleanup \
  --checkpoint /tmp/coltex-soak.jsonl --state /tmp/coltex-soak.state.json --out /tmp/coltex-soak-summary.json
```

Environment classification for `run-low-config.ts`, `run-soak.ts` and `run-storage-full.ts` is recorded in their JSON output. On the development host used for this validation, the Docker Desktop Linux VM has 4 CPU and 4 GiB; the shared cgroup parent constrains all four ColTex services together, but this is **not** a full Linux VM/OS boundary (preview and the Docker daemon are outside the slice). The 4-core/8-GiB reference profile cannot exceed the 4 GiB VM ceiling.

## Cleanup

```bash
VAL_PROJECT_NAME=coltex-validation VAL_DATA_DIR=/tmp/coltex-validation VAL_HTTP_PORT=3792 VAL_POSTGRES_PORT=5440 VAL_VALKEY_PORT=6390 \
  docker compose -f apps/server/benchmarks/validation/compose-validation.yml down -v
rm -rf /tmp/coltex-validation /tmp/coltex-validation-* /tmp/coltex-lowcfg /tmp/coltex-soak /tmp/coltex-upgrade-* /tmp/coltex-storage-full
bash apps/server/benchmarks/validation/cgroup-slice.sh destroy /coltex-low-A
```


Keep raw logs, reports and the private resume file outside the repository.
They can contain synthetic credentials, cookies and test documents. Share
only redacted summaries. Use one isolated instance per run. The default
soak ports are 3808, 5456 and 6406. Supply a unique `--instance` and separate
ports, state and output paths for concurrent runs.

A resume reuses the fixtures but starts a new continuous measurement interval.
A release run requires 28,800 uninterrupted load seconds and a 1,200-second
drain. Short prechecks never count toward that interval. Runs of at least 90
minutes also verify a scheduled backup. Check for missing samples, service
replacements, failed operations and exact whole-document convergence across
all clients, persisted Yjs state and files. The single-edit test distinguishes
transport acknowledgement from the server's save receipt. A skipped chmod
probe is not evidence of read-only storage support.

## Whole-machine measurements

For a fresh disposable Lima Linux VM, use a private forwarded Docker socket,
no host directory mounts, local images for all four services plus Alpine,
and loopback forwarding for 3797, 5445 and 6395. Keep the load generator on
the host. Match the guest CPU and RAM to each profile before starting it.
The script checks the engine name before any orchestration and uses distinct
guest data paths. It samples guest MemTotal minus MemAvailable and counts
kernel OOM kills across the entire machine. These sampled peaks differ from
the kernel high-water mark of a shared cgroup. Discard the VM and its test
directories afterwards.

```bash
# Example for a disposable instance called validation with one CPU and 2 GiB.
unset DOCKER_CONTEXT
export DOCKER_HOST="$(limactl list validation --format 'unix://{{.Dir}}/sock/docker.sock')"
node apps/server/benchmarks/validation/run-low-config.ts --vm-name lima-validation \
  --profiles A --mixed-seconds 1800 --out /tmp/validation-vm-A.json
```

Use separate output files for other guest sizes. Profiles C, D and E all
use two CPUs and 4 GiB with compiler concurrency 1, 2 and automatic.
The low-resource test deliberately shortens the compilation timeout to
exercise recovery. It does not set the production timeout or defaults.

The browser resilience suite tests write failure and recovery before
offline rounds. Pass `--include-5min` to include the long offline case.
The large-input diagnostic uses a new document for each method and checks
the stored text. Its `pasteOk` field reports the three clipboard cases
separately from Chromium automation through `keyboard.insertText`.

## Dedicated cloud hosts

Run from a private directory on a freshly provisioned Linux host with local
Docker, Compose v2 and the candidate images. Restrict inbound traffic to
administrative SSH. Use separate high-entropy test passwords in
`POSTGRES_PASSWORD` and `VALKEY_PASSWORD`. The validation account needs
permission to set the dedicated data directory owner to container UID 1000.
Use `umask 077` for every run. Never reuse a production environment file.
The WebDAV fixture binds to the private Docker gateway in this mode.
The workload runs on the same machine, so its CPU and memory count against
the host budget. Run profiles and the continuous test sequentially.

```bash
umask 077
V=apps/server/benchmarks/validation
# Select only profiles matching the actual dedicated machine.
node "$V/run-low-config.ts" --linux-host --profiles C,D,E --mixed-seconds 1800 --out "$PWD/profiles.json"
node "$V/run-soak.ts" --linux-host --instance cloud-01 --duration 28800 --release-seconds 1200 \
  --checkpoint "$PWD/cloud.jsonl" --state "$PWD/cloud.private" --out "$PWD/cloud.json" --cleanup
```

Keep the private checkpoint for fixture resumption only. A stopped local
measurement cannot be joined to a run on another machine. Record the host
specification, architecture, image identities and load-generator placement
alongside the reports. The script removes disposable containers and volumes
with `--cleanup`. Remove synthetic data, private state, logs and credentials
when decommissioning the cloud host.

For TLS checks, run `run-https.ts` with OpenSSL and a dedicated `TEST_DB`.
It sets up a private short-lived certificate, a loopback TLS reverse proxy
and a test API with the matching public URL. The test covers cookie flags,
origin checks, login and logout. Public DNS and external ingress are outside
this fixture.
