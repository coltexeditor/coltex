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
