# ColTex capacity benchmarks

Run these scripts manually with synthetic projects on a development machine. The TypeScript scripts are typechecked along with the server. They do not run during `pnpm test`.

Database benchmarks create and drop their own randomly named database alongside the local development database. An explicit `TEST_DB` must be an unused `coltex_bench_*` name. An existing database causes startup to fail before any reset. Use a local development `DATABASE_URL` and leave `S3_TEST_ENDPOINT` unset for the in-memory S3 driver. Keep benchmarks separate from the preview stack.

## Scripts

| Script | Scope |
| --- | --- |
| `collab-load.ts` | Real WebSocket/Yjs collaboration (`--mode normal` or `--mode reviewer`), active editors vs passive clients, same/different documents/projects, document sizes, existing tracked changes. Reports latency percentiles, throughput, convergence/disk mismatches, SQL selects, event-loop delay and RSS. |
| `review-suggestion.ts` | Microbenchmark and old/new equivalence comparison of `checkSuggestionUpdate` for 0/100/500/1000 existing changes, applied suggestions and invalid updates. No database. |
| `review-concurrency.ts` | Concurrent `GET /review` requests (5/10/20) on 300×17 KB and 50×500 KB offline documents; SQL selects, state bytes fetched, event-loop delay, RSS and WebSocket update latency. |
| `collab-persistence.ts` | Forced flush timing and storage read/write/state counts for text, comment-only, revision-only, continuous input, multi-document and no-op flushes. Use `TEST_STORAGE=s3` for the S3 driver. |
| `compiler-sync.ts` | Cold/incremental/no-change/delete `syncProject` timings for 100/500/1000 source files. No database. |
| `linked-sync.ts` | Concurrent linked-file automatic sync and source-access/version check counts. |
| `compile-samples.mjs` | Standalone latexmk sample runner (article, math, BibTeX, Chinese XeLaTeX, TikZ, 100/500/1000 files). Run inside an isolated compiler container for `--cpus/--memory` profiles; this is a latexmk microbenchmark, not a ColTex queue/worker benchmark. |

## Review anchors after extended editing

From the repository root, run `node apps/server/benchmarks/review-history.ts --verify`.
This in-memory benchmark keeps the text at 100 KiB and replaces four sets
of fixed cells. It compares the batch result with per-anchor Yjs lookup,
checks a save/reload round trip and exercises allowed and refused edits
at 1k, 15k, 45k, 100k, 200k and 400k replacements. It also measures acceptance after an intervening writer edit and a cold
reviewer withdrawal, checks the resulting text and rejects retransmission
of old tombstones. Set `REVIEW_FORMAT=modern` for current ownership spans
or `mixed` to include legacy suggestions. The 45k case requires
a tenfold median speedup. The two largest scalar timings use one sample.
Set `REVIEW_MAX_EDITS=45000` for the shorter run. To exercise the live API
with 45k replacements instead of the small regression fixture, set
`REVIEW_LONG=1` when running the server tests with an isolated test DB.

## Installation and release upgrades

Run `bash apps/server/benchmarks/validation/run-install-upgrade.sh` from the
repository root on a local Docker host with Git tag `v0.0.6` and the two pairs
of images already available. Set `OLD_SERVER_IMAGE`, `OLD_COMPILER_IMAGE`,
`VAL_SERVER_IMAGE` and `VAL_COMPILER_IMAGE` to the corresponding local tags.
The test uses loopback port 3896 (override with `VAL_INSTALL_PORT`), disposable
Git and Compose projects, and a temporary home directory. It uses cached images,
simulates an interrupted pull and suppresses deletion of the shared images.
It checks the CLI handoff, old credentials, failure and retry, retained data,
fresh installation and reinstallation. The Docker wrapper also reports low
disk space, fails after staging real migrations, interrupts restoration after
a guarded restart, and blocks removal of the old database after opening.
The test compares database and image identities, checks that edits are
rejected during maintenance and verifies that new writes survive recovery.
It also checks a stopped release, interrupted checkout, an occupied port
(using Python 3), deployment locking, service recreation, PostgreSQL
sampling and a repeat deployment without a database copy.
Run `validation/run-upgrade.ts`
separately for the application data, backup, restore and migration checks.

### Hard power cuts

Use a disposable **local** Lima VM named `ctpower` with `mounts: []`,
an isolated `LIMA_HOME`, and no user data or other Docker workloads.
Use a fresh guest for each command. The script forcibly powers it off
without guest shutdown and leaves it running for inspection. Delete the
disposable VM after collecting results.

The guest needs systemd, Docker Engine with Compose v2, Git, OpenSSL,
curl and passwordless sudo. Provision the following local image tags
inside it before running from the repository root on the host.

* `ct-rc-local:old` for the v0.0.6 server
* `coltex-power-test:server` for the candidate and
  `coltex-power-test:compiler` for the shared compiler
* `postgres:18-alpine` and `valkey/valkey:9-alpine`

```bash
VAL_POWER_CUT=ctpower bash apps/server/benchmarks/validation/run-power-cut.sh
# On a second clean fixture, test the other forward recovery boundary.
VAL_POWER_CUT=ctpower bash apps/server/benchmarks/validation/run-power-cut.sh opening
```

The first run cuts power after blocking connections, on observing an
active database copy, after the name swap, during guarded startup, during
restoration and after a new write before cleanup. The second stops the
server after committing to open but before releasing the guard. Each boot
must change the Linux boot ID, recover without a manual command and pass
checks on database identity, project files, rows, image and cleanup.
The copy can finish between detection and power loss. These tests do not
simulate loss of the physical host's disk cache.

## Example commands

Run the Node commands from `apps/server`. In reviewer mode `--editors` and `--reviewers` select separate groups of active writers. Both count toward `--clients`. Other clients observe. Each document starts with `--existing` replacements. See `initialRecords` for the actual change record counts. Each latency sample measures delivery to all other clients of that document. A lone writer has no peer latency samples. These short runs share one process between clients and the test server, with the test suite’s 50/200 ms save timers.

```bash
# Normal collaboration, isolated test DB
node --env-file-if-exists=../../.env benchmarks/collab-load.ts --mode normal --clients 20 --editors 4 --docs 1 --projects 1 --size 102400 --rounds 20
# Reviewer suggestions
node --env-file-if-exists=../../.env benchmarks/collab-load.ts --mode reviewer --clients 5 --editors 1 --reviewers 4 --existing 500 --size 102400 --rounds 20
# Reviewer check microbenchmark
node benchmarks/review-suggestion.ts
# Concurrent review reads
node --env-file-if-exists=../../.env benchmarks/review-concurrency.ts
# Collab persistence on local and S3 drivers
node --env-file-if-exists=../../.env benchmarks/collab-persistence.ts
TEST_STORAGE=s3 node --env-file-if-exists=../../.env benchmarks/collab-persistence.ts
# Compiler source sync
node benchmarks/compiler-sync.ts
# Linked automatic sync
node --env-file-if-exists=../../.env benchmarks/linked-sync.ts
```

Run the isolated compiler microbenchmark from the repository root.

```bash
tmp="$(mktemp -d)"
docker run --rm --network none --cpus 2 --memory 2g \
  -v "$PWD/apps/server/benchmarks/compile-samples.mjs:/bench/compile-samples.mjs:ro" \
  -v "$tmp:/bench-data" \
  coltex-preview:compiler node /bench/compile-samples.mjs --root /bench-data --only article,math,bib,chinese,tikz --parallel 1
rm -rf "$tmp"
```

The full ColTex queue + Compiler Worker matrix with shared host budgets (1 core/2 GB, 2 core/2 GB, 2 core/4 GB, 4 core/8 GB) requires isolated Compose stacks with matching container/VM limits; results from single `latexmk` runs must not be presented as queue or whole-host capacity measurements.

## Fifth batch scripts

These scripts stay manual and never run in `pnpm test`. Their result files in the report are
synthetic measurements; preview/production data directories are never used.

| Script | Scope |
| --- | --- |
| `review-editing.ts` | Node microbenchmark for `applyTrackedEdits` + `resolveReview`: 10 KiB–1 MiB starting text, 0–1000 review records, mixed/comments/insert/delete, insert/delete/replace/paste/selection/full-document replacement, plus `resolveReview` and reject-all timings. |
| `browser-review.ts` | Playwright + production web build review editing probe: 10 KiB–1 MiB starting text, 0–1000 review records, tracked/ordinary modes, Review panel open/closed, typing/deletion/paste/selection/cursor/IME/decision, DOM-update and frame latency, long tasks and remote updates. Use `--cards` for a focused comparison, `--coverage` for the 35 scenarios including remote updates, or omit both for the extended action matrix. |
| `compile-queue.ts` + `compose-queue.yml` | Full-stack compile queue benchmark: real isolated Server, PostgreSQL, Valkey/BullMQ, Compiler Worker, TeX Live, HTTP compile, project sync, output collection and real WebSocket collaboration. `--mode matrix` runs synthetic project matrix (English, Chinese, math, BibTeX, Biber, images, TikZ, 1001 files), cold/no-change/incremental/clean, 1/2/5/10 concurrent projects, coalescing, manual+auto, failure/abort recovery, Word and page queue overlap. `--mode mixed --scenario 1|2|3|4 --duration N` runs collaboration/autosave/reviewer/review/snapshot/compile mixes. `--mode timeout` needs a stack with a short `BENCH_COMPILE_TIMEOUT`. `--mode snapshot-impact` measures WebSocket/API latency during a 200 MB snapshot. `--quick` limits samples for optional resource profiles. |
| `browser-memory.ts` | Playwright long-running browser check with CDP GC/heap/DOM/listeners plus wrapped Worker/WebSocket/EventSource/timer counts: 100-file switching, project switching, large file, PDF layout/zoom, Review/Search workers, mocked Agent long stream/Stop/project switch, offline WebSocket reconnect. |
| `server-memory.ts` | In-process server long-running check (`--expose-gc`): 30-client connect/disconnect rounds, 10 documents + 5 MiB file open/save/close, cold/hot Review reads, 50 Agent session manager create/abort/drop, timers/event loop, Hocuspocus documents/connections, cache sizes and pg pool. |
| `snapshot-memory.ts` | History snapshot memory benchmark (`--expose-gc`): 100/1000 small files and 20/100/200 MB mixed projects, initial/unchanged/single-text/binary/batch add-delete-rename, local and in-memory S3, concurrent two-project snapshot, reads/bytes, heap/external/arrayBuffers/RSS peaks, Git process RSS and event-loop heartbeat. |

### Interpreting results

- Review fixtures use real tracked edits with well-spaced anchors. The browser also inserts matching threads and messages, then checks the number of cards before typing. The Node-only benchmark measures the Yjs records. A mixed case with 1000 records has 667 changes and 333 threads.
- Build the web app first. Use `BENCH_WEB_DIST` to compare a separate production build. Frame time is measured to the first animation callback after the editor DOM mutation. It does not measure physical screen presentation. Full replacement runs last and checks the entire resulting shared document.
- Mixed runs use independent writers (`--edit-interval 400` milliseconds per writer by default). Every 15th edit is sampled by a separate disk observer. Latency percentiles cover observed saves, including any flushes triggered by compiles or snapshots. Check `expected`, `samples`, `over5s`, `timedOut` and `readErrors` together. A missed deadline (`--save-timeout 15000` milliseconds by default) fails the run. Clients and persisted text must converge.
- Each mixed compile reads a changed input file and must include its unique wave marker in the TeX log. HTTP success alone is insufficient. The snapshot impact scenario records Review requests started while the snapshot request is in flight and allows those requests to finish afterwards.
- The compiler joins only the internal network. Use synthetic data with dedicated local ports, a fresh data directory and a separate Valkey instance. Use the same isolated stack for all commands in a run.

Isolated compile stack example (fresh project name, data directory and loopback ports; use `BENCH_SERVER_IMAGE=coltex-preview:server BENCH_COMPILER_IMAGE=coltex-preview:compiler` only when those images are built from the same checkout):

```bash
BENCH_DATA_DIR=/tmp/coltex-compile-bench BENCH_PROJECT_NAME=coltex-compile-bench \
  BENCH_COMPILER_CPUS=2 BENCH_COMPILER_MEMORY=4g BENCH_COMPILE_CONCURRENCY=1 \
  docker compose -f apps/server/benchmarks/compose-queue.yml up -d --build
node apps/server/benchmarks/compile-queue.ts --mode matrix \
  --base-url http://127.0.0.1:3791 --redis redis://127.0.0.1:6385 \
  --data-dir /tmp/coltex-compile-bench --out /tmp/compile-matrix.json \
  --containers coltex-compile-bench-compiler-1,coltex-compile-bench-server-1,coltex-compile-bench-postgres-1,coltex-compile-bench-valkey-1 \
  --pdf-container coltex-compile-bench-compiler-1
BENCH_PROJECT_NAME=coltex-compile-bench BENCH_DATA_DIR=/tmp/coltex-compile-bench \
  docker compose -f apps/server/benchmarks/compose-queue.yml down -v
```

`compose-queue.yml` limits only the Compiler container (`cpus`/`mem_limit`); it does not enforce a shared whole-host CPU/memory budget across all four services. Use a dedicated VM or Linux cgroup slice for whole-host profiles, and do not report independent container quotas as a whole-host result.

```bash
node --expose-gc apps/server/benchmarks/snapshot-memory.ts --storage both --out /tmp/snapshot.json
node --expose-gc --env-file-if-exists=.env apps/server/benchmarks/server-memory.ts --out /tmp/server-memory.json
node --env-file-if-exists=.env apps/server/benchmarks/browser-memory.ts --out /tmp/browser-memory.json
node --env-file-if-exists=.env apps/server/benchmarks/browser-review.ts --out /tmp/browser-review.json
```
