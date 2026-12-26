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
| `run-data-reliability.ts` | Autosave semantics and durability window; concurrent edits, undo/redo, 64 KiB paste, 1 MiB full replacement, rename/delete/recreate, stale offline rejoin, comments and tracked changes, overlapping offline deletions, cross-file conflicts, dependent undo and retry, history restore and git fsck. |
| `run-fault-injection.ts` | Graceful stop/start, container SIGKILL and explicit start (client connected vs closed), PostgreSQL outage, best-effort chmod probe, Valkey outage during compile, compiler SIGKILL mid-build. Run the separate snapshot fixture too. |
| `run-pg-outage.ts` | Focused PostgreSQL stop/recovery: server crash behaviour, offline browser edit and convergence after PostgreSQL returns. |
| `run-stale-first-open.ts` | Minimal reproduction of the first-open / offline stale Yjs document duplication finding. |
| `run-snapshot-fault.ts` | Container SIGKILL after detecting an active import during large history snapshots (three rounds), git fsck and staging-directory inspection. |
| `run-backup-restore.ts` | Real WebDAV plain/encrypted backups, retention, destination failures, restore into fresh stacks, wrong password/corrupt/non-empty protections, local and S3 target storage, Git bridge, secret/session behaviour, post-restore edit/compile/snapshot, RPO/RTO measurements. Use `--large` to verify file hashes, membership, pending proposal identity and author, write restrictions and compilation after encrypted restore. |
| `run-security.ts` | Role permission matrix, withdrawal around ordinary edits, nested suggestions, rejoining with expired undo handles, WebSocket viewer/reviewer/live downgrade/removal, Git bridge, MCP/Origin, headers, traversal/zip-slip, session lifecycle, account suspend/delete, login rate limit, compiler network/container isolation and cleanup. |
| `run-low-config.ts` | Seven shared-cgroup profiles (A–G): cold start, idle, project matrix, failure/timeout recovery, repeated 10-project waves, 20 WS connections / 4 writers / mixed load, comments, snapshots, compiles, cgroup peak/OOM/throttling. |
| `run-soak.ts` | Recoverable continuous soak with JSONL samples/state, 20 WS connections, 4 writers, 2 reviewers, 14 readers, bounded edits, 100 comments/100 tracked suggestions, snapshots, compiles, backups, reconnects, file/project switches and release-phase sampling. |
| `run-browser-resilience.ts` | Real Chromium + production web build: multi-user offline 5 s/30 s/optional 5 min, 1 s flapping, same-user multi-tab, refresh/close/reopen, convergence/duplication. |
| `run-inserttext.ts` | Isolates Playwright/CDP `keyboard.insertText` vs `ClipboardEvent` vs real clipboard Ctrl+V for 100–1800-line input in a textarea and the CodeMirror editor. |
| `run-storage-readonly.ts` | Read-only project and data mounts, safe deletion refusal, interrupted review recovery, orphan retention and exact replay. |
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
node apps/server/benchmarks/validation/run-storage-readonly.ts --out /tmp/validation-readonly.json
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
transport acknowledgement from the server's save receipt. The fault driver fails if the chmod
probe cannot demonstrate a denied write.

Run `run-storage-readonly.ts` separately on a Docker host with ports
3804, 5450 and 6400 available. First it mounts the projects read-only
with a writable journal. It checks rejected writes and project deletion,
save receipts and a blocked restart. Then it mounts the entire data
volume read-only with a review batch and an orphan record. A writable
restart must quarantine the orphan, replay the batch once and accept new
edits. The 8 MiB fixture also checks that an owner can delete a project
with a pending save to reclaim space.

On Docker Desktop, set `VAL_FIXTURE_BIND=127.0.0.1` to keep the backup
driver's synthetic WebDAV and S3 endpoints on loopback when
`host.docker.internal` can reach it.

For the larger encrypted drill, pass `--large` to `run-backup-restore.ts`
on a fresh validation source. Allow several GiB of local disk space and
memory for the source, Git history, WebDAV fixture and temporary archives.
It adds 1,001 TeX files and 32 random 4 MiB assets. Every restored path and
SHA-256 digest is checked against the original manifest, followed by a
reviewer role and direct-write check and compilation with a log marker.
Backup time includes upload to the local WebDAV fixture. Restore time and
server startup are reported separately, excluding off-site transfer.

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
By default WebDAV binds to the private Docker gateway. Use
`--webdav-container` to run the same fixture inside the isolated Compose
network without publishing a port. Include `fake-webdav.ts` next to the
runner, readable by container UID 1000 (mode 0644 inside the private
directory). The server image provides Node 26 for this fixture.
The workload runs on the same machine, so its CPU and memory count against
the host budget. Run profiles and the continuous test sequentially.

```bash
umask 077
V=apps/server/benchmarks/validation
# Select only profiles matching the actual dedicated machine.
node "$V/run-low-config.ts" --linux-host --profiles C,D,E --mixed-seconds 1800 --out "$PWD/profiles.json"
node "$V/run-soak.ts" --linux-host --webdav-container --instance cloud-01 --duration 28800 --release-seconds 1200 \
  --checkpoint "$PWD/cloud.jsonl" --state "$PWD/cloud.private" --out "$PWD/cloud.json" --cleanup
```

Keep the private checkpoint for fixture resumption only. A stopped local
measurement cannot be joined to a run on another machine. Record the host
specification, architecture, image identities and load-generator placement
alongside the reports. The script removes disposable containers and volumes
with `--cleanup`. Remove synthetic data, private state, logs and credentials
when decommissioning the cloud host.

### Review and latency checks

Use a new instance and separate output paths for each run. First run a
110-second smoke with 15 seconds of release observation, then a 720-second
preflight with 60 seconds of release observation. Runs of up to ten minutes
schedule their first manual backup after 30 seconds. Longer runs keep the
ten-minute interval. Verify that the fixture kept the last three backups
or all successful backups if fewer than three ran.

The HTTP totals cover validation API calls from load generation through
release sampling, including review decisions, backup polling, PDF and log
reads, snapshots, compiles and stats. Fixture setup is excluded. Each
completed call counts once, including transport and body failures.
`http.routes` groups counts and statuses by method and route template.
Status zero indicates no response. `http.failures` retains up to five
recent samples per checkpoint and 50 in the summary. Correlate request
IDs with server logs. IDs starting with `local-` are generator-only.
The latency chart `routes.http` still measures the reader loop.

In addition to disk polling, each writer samples an edit every 30 seconds.
The client waits for the transport ACK before sending a watch and never
forces a save for measurement. `transportAck` and `saveReceipt` both start
at the edit. On receipt, the driver immediately checks the sampled cell
in the file and decoded database state, allowing other cells to advance.
`receiptCheck` measures the cost of verification. A failed or missing
receipt, the 15-second deadline or any mismatch fails the run. Compare
`receiptVerified` with `receiptProbes` after draining pending checks.

Reviewers use separate cells beyond the writer area. An editor accepts
suggestions and reviewers withdraw their own. Both decisions must occur,
reach the live document, and match the final file, peers and database.
The seed suggestions remain active throughout. A full soak requires
`routes.reviewA` P95 below 300 ms for the reader requests. The cumulative
`latency.review` series includes all review reads, with separate decision
timings under `routes.accept` and `routes.reject`.

Each JSONL sample includes cumulative histograms, exact trailing 60- and
300-second windows and request counts. Use count deltas over elapsed time
for throughput. The summary groups observations in `halfHours` by completion
time. Inspect the final load windows before the release phase. Compare
`generator` with `containers.process.soak` for CPU pressure and event loop
delay. The latter is enabled only on the validation stack and resets at
each admin stats read. Avoid polling that endpoint from another client.
The server reports time in position resolution, permission checks, encoding,
project lock waits, saves, history flushes and snapshots. These intervals
can overlap. `observerDocs` measures Yjs items on the two fixed observers.
`postgres.stateBytes` measures the stored state at the most recent save.
A missing sample, failed stats read or 15-second save timeout fails the
run. A timeout alone does not establish data loss.

For TLS checks, run `run-https.ts` with OpenSSL and a dedicated `TEST_DB`.
It sets up a private short-lived certificate, a loopback TLS reverse proxy
and a test API with the matching public URL. The test covers cookie flags,
origin checks, login and logout. Public DNS and external ingress are outside
this fixture.

The soak runs twelve reconnecting readers in two child processes. Package
`soak-reader.mjs` beside a bundled driver. Include both workers in generator
resource totals. The two fixed observers and six authors stay in the parent.
`historyList` samples the compile fixture and `editedHistoryList` measures
first-page reads on the changing project after a commit. Compare like windows.
Send SIGTERM or SIGINT to the parent during load to drain pending checks and
collect convergence and release evidence. Interrupted reports are incomplete
and return nonzero even when all twenty clients converge. Never resume a
partial interval to satisfy the continuous eight-hour gate.

For a local comparison, run `node apps/server/benchmarks/history-checkpoint.ts`
and `node apps/server/benchmarks/review-history.ts --verify`. The first builds
1,000 commits and measures hot reads plus invalidation after an equal-size edit.
The second varies Yjs history with controlled visible size and validates both
legal and untracked updates. Neither replaces the live service measurements.

The PostgreSQL fault test must observe a real stop, no acknowledgement or
disk write for the unverified edit while offline, and automatic recovery
before any HTTP flush or new edit. It compares the final client, database,
disk and API contents. For read-only storage, a transport acknowledgement
is distinct from a save receipt. If chmod is ineffective on a shared mount,
run the dedicated read-only volume fixture as well.

The installation fixture also checks pause persistence across a server
restart, cancellation after a failed image pull, and reopening on a
same-image deployment. The browser suite exercises a real collaborative
connection and downloads a local copy after withholding outbound updates.

## Review recovery and release checks

Run data reliability and permissions against separate disposable fixtures.
Include legacy suggestions both on initial load and on a live connection.
Verify ordinary text survives rejection, ambiguous ranges return 409 without
rewriting stored state, and revoked sessions cannot redeem undo handles.

For a hard power cut, use a dedicated empty Lima VM named `ctpower`
(hostname `lima-ctpower`) with `mounts: []`, no port forwarding except SSH,
Docker Compose, and no unrelated data, containers or volumes. Preload the
candidate as `coltex-power-test:server` and `coltex-power-test:compiler`,
plus `postgres:18-alpine` and `valkey/valkey:9-alpine`. Install workspace
dependencies on the host and point LIMA_HOME at this isolated VM directory.
The upgrade tests also need a local Git checkout with the v0.0.6 tag and
the corresponding old server image tagged `ct-rc-local:old` in the guest.
Use a fresh guest for each suite or remove only its disposable test stack
and volumes between suites.

```sh
V=apps/server/benchmarks/validation
# Set SERVER_IMAGE and COMPILER_IMAGE to the exact local builds exported
# to the VM. Never read the expected IDs back from the guest.
export VAL_POWER_SERVER_ID=$(docker image inspect -f '{{.Id}}' "$SERVER_IMAGE")
export VAL_POWER_COMPILER_ID=$(docker image inspect -f '{{.Id}}' "$COMPILER_IMAGE")
VAL_POWER_CUT=ctpower bash "$V/run-review-power-cut.sh"
# On a separate empty guest with the same name and prerequisites
VAL_POWER_CUT=ctpower bash "$V/run-power-cut.sh" cleanup
# On another empty guest after testing cleanup
VAL_POWER_CUT=ctpower bash "$V/run-power-cut.sh" opening
# Use an empty disposable guest for the repair sequence as well
VAL_POWER_CUT=ctpower bash "$V/run-repair-power-cut.sh"
```

For a short local check, set `VAL_SERVER_IMAGE` and `VAL_COMPILER_IMAGE`
to locally available tags and run `bash "$V/run-repair.sh"` on a local
Docker context with port 3897 free. Leave Compose overrides unset. It
tests the installed command from outside its directory, rejects nonzero
damage, cancels a proposed repair and tests the live maintenance barrier.
The repair power suite injects 612 zero bytes after a clean stop and
forces five successive power losses within one repair. The guest client
pauses after copying the original, preparing the probe, creating the
replacement, renaming it and acknowledging a new write during opening.
Each cut requires a confirmed stage and a new boot ID. Check the retained
original hash, both queue keys, database row, project file and restart
policies. This synthetic corruption test is separate from the unattended
recovery tests. Destroy the disposable guest after collecting evidence.

The review suite mounts its fault hook only in the test server. It stops the
VM forcibly at confirmed boundaries, checks that the boot ID changed and
compares the recovered files, database, API, suggestions and permissions.
Three cuts follow successful HTTP decisions while database persistence is
blocked. The published journal must suffice without a client resending edits.
Ten cases cover a draft, a retracted publication, a durable rename, live
publication, file and database persistence, a partially saved group and the
three acknowledged decisions. The eleventh cuts power again during replay.
Use the argument `replay` to isolate it on a fresh guest. The upgrade suite
covers seven separate boundaries around database cutover. Check image IDs,
Valkey PING and startup logs. A damaged append-only file is a failed
unattended recovery even if manual repair succeeds. Preserve the guest
until evidence is collected. See the [operations guide](../../../../docs/operations/operations.md#valkey-startup-after-an-unclean-shutdown).

Repeat the history benchmark with `REVIEW_FORMAT=legacy` (default),
`modern` and `mixed`. Compare validation time separately from resolution.
The benchmark checks unchanged source bytes and a refused direct edit.

During load, retain pending journal file counts, review file counts and the
age of the oldest file. Reject missing or invalid metrics, any age over
60 seconds, or at least eight files in three consecutive samples.
Require an empty journal at the end of release
sampling. Inspect lock wait and single/batch review timings separately.
Treat store errors and save failures or retries as failed acceptance.
Record the release interval before starting. The standalone example uses
1200 seconds and the dual-host plan uses 900 seconds after 28800 seconds
of load on each host.

## Local long-history replay

Use `replay-local.sh` to compare two server revisions with the **same** driver,
image dependencies and exported synthetic soak documents. The result has scope
`local-replay`. It cannot qualify a release or resume a formal soak.

Use a local Docker socket, Node 26, a clean local image set and loopback
ports 3878, 5498 and 6498. Set `VAL_SERVER_IMAGE` and `VAL_COMPILER_IMAGE` to
the local validation images. Preload the database images in
`compose-validation.yml`. No image is pulled. Run sequentially from the repo
root, with a new output directory on every invocation.

```bash
v=apps/server/benchmarks/validation
out="$(mktemp -d /tmp/coltex-compare.XXXXXXXX)"
bash "$v/replay-local.sh" "$BASE" "$EXPORT" "$out/base" 1200
bash "$v/replay-local.sh" "$CANDIDATE" "$EXPORT" "$out/candidate" 1200
node "$v/replay-report.ts" "$out/base" "$out/candidate" > "$out/comparison.json"
```

- Supply trusted local commit IDs and an offline export from one synthetic
  run. Use two pipe-delimited rows with project key (`Soak_A_small` or
  `Soak_B_large`), `main.tex`, decoded byte length and a single unwrapped
  base64 Yjs update. Never import customer data. No remote access is needed.
- The driver validates the fixture before starting Docker, creates fresh
  projects and accounts, imports only into uninitialized document rows, maps
  the single seed reviewer to the new reviewer, and preserves the original
  text items and comment anchors. Thread bodies are synthetic. Git history,
  running processes, caches and host contention are not restored.
- The overlay instruments the collaboration server, history service, review
  library and soak counters. All other code comes from the shared server
  image. Check the diff and image sources first. Only use this comparison
  when other runtime files and dependencies match. A changed instrumentation
  point requires updating the overlay. The client code is held fixed.
- Each run uses a fresh local Compose project. The server has 1536 MiB and
  defaults to one CPU, configurable via `REPLAY_SERVER_CPUS` for a separate
  stress comparison. This is a container quota. The generator runs on the
  host. Keep limits, duration, fixture and images identical within a pair.
  Short runs up to 600 seconds start a backup after 30 seconds. Use more
  than 120 seconds to exercise writer switching. Maximum duration is 1800 s.
- The wrapper collects logs and a private CPU profile and removes its own
  containers and volumes after a completed run, including a failed result.
  An aborted run may leave its project for inspection. Its name is in
  `project`. Local files in the output directory and `/tmp/<project>` can
  include synthetic credentials or state. Keep them private.
- Review `ok`, `complete`, `verified`, missing samples, convergence, receipt
  counts, errors and per-route sample sizes before interpreting percentiles.
  Stage means use completed operations in regular load samples. Startup,
  drain and release are excluded. Nested timings and concurrent requests
  overlap. A and B are editing projects, compileA is the busy history
  reader. Sync measures synchronous response encoding only. Profile weights
  cap each non-idle sample at 2.5 ms to limit sampling bursts and scheduling
  gaps. Use them for attribution alongside wall times and process CPU.

### Late saves and review checks

The 15-second deadline still determines failure. A failed disk or receipt
probe starts a read-only follow-up until 25 seconds from the original edit.
It never forces a flush. A late ACK can still send the original watch once.
The next receipt probe waits for the previous watch to detach.

Inspect `recovery` in the samples, final result and replay summary. The first
64 details contain no document content. Totals cover every timeout. The first
observed disk and database times are upper bounds on persistence, including
polling and read latency. Only a single sample matching the full cell in
both stores counts as `both`. A reused cell is `superseded`. Missing matches
remain `unconfirmed`. Late receipt status is independent of these readbacks.
Follow-up checks share reads per document to bound extra load. A recovery
never changes the original failure counters or the overall verdict.

Run the isolated review probe separately from mixed load, once per trusted
revision and export, with Node 26. It loads the requested review source in
memory. Use the same dependencies and export for both revisions.

```bash
node "$v/replay-review.ts" "$BASE" "$EXPORT" > "$out/base-review.json"
node "$v/replay-review.ts" "$CANDIDATE" "$EXPORT" > "$out/candidate-review.json"
```

The probe checks two consecutive proposals, unchanged authoritative state
before admission, agreement after applying each sequence, and withdrawal
back to the original text and review counts. It reports five samples per
case after warmup. Compare the first and second validations, same-author
and other-author edits, and the explicit no-reuse control. Mixed replay
holds client code fixed and measures server revisions separately.
