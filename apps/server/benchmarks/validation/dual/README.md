# Dual-host release validation

From a clean candidate checkout with dependencies installed, build a driver
in a new directory outside the checkout. Packaging runs offline plans and
syntax checks. It does not contact a host or start any workload.

```sh
python3 apps/server/benchmarks/validation/dual/pack.py "$OUTPUT"
bash "$OUTPUT/batch.sh" small all --plan
bash "$OUTPUT/batch.sh" large all --plan
```

Use Node 26 and Python 3 with the system patch utility. The three patches
adapt the local validation clients to host-level Linux budgets, named
stages and the disposable guest's file ownership. Patch context must match
without fuzz. Regenerate them if those clients change. A developer can add
`--development` to package local changes under a non-release tag.

The manifest lists exactly the expected data and permissions checks. Test
the two suites on separate disposable stacks. The permissions stage mounts
`compose-review-gate.yml` and passes `--review-gate` to the client. The test
hook pauses a prepared decision until the driver has observed the queued
write and changed access. It also pauses a multi-file Git push after the
first file write so the driver can revoke its token and check the old
branch, file contents and document identity. Additional one-shot failures
check post-push reconciliation and the recovery snapshot after an incomplete
rollback. These hooks are absent from production and load stages.

The permissions stage checks deletion ownership on a live connection, in
a second tab and after a reload. The data stage exercises reconnects with
identical, overlapping and adjacent deletions, undo for either author,
non-UTF-8 source reads and replacement, a restore into an open document,
and file/directory transitions in history and incremental compiles.
Run the storage contract against FakeS3 for mirror inventory coverage. The browser suite (`pnpm test:editor`) checks
the unsaved-tab warning and recovery after a write failure.

After a soak, retain `review-hours.json` alongside `server-hours.json` even
when verification fails. The former groups stage counts, total times and
peaks by sampling hour. Separate lock waits, replica preparation, journal
staging and disconnect from database saves and event-loop delay. Timings
can overlap and their maxima need not describe the same request. The latter
groups unmatched requests by route without exporting project identifiers.
Any unmatched request still fails verification.

For an authorized run on a dedicated Linux host, set the matching host
label (`CT_SMALL_HOST` or `CT_LARGE_HOST`) and export `CT_SERVER_ID`,
`CT_COMPILER_ID`, `CT_POSTGRES_ID` and `CT_VALKEY_ID`. Supply the four
platform-specific image IDs from the trusted build or export manifest.
The runner compares the preloaded tags and running containers to these IDs
and records the live persistence setting. It requires both candidate images
under `ct-rc-<first seven commit digits>` with tags `server` and `compiler`.
The host label appears in the evidence. The driver runs locally and makes
no SSH connection. Keep credentials and raw logs private.

Run only the approved batch on that disposable machine. Separate batches
are `preflight`, `matrix` and `long`. The last one measures 28,800 seconds
of load and 900 seconds of release. Failed stages retain their isolated
stack and block further stages. Verify the input revision, boot ID,
image evidence, complete check names and hourly summaries before accepting.
Each stage records the full candidate revision, pinned image IDs, plan and
boot ID at both ends of sampling. The launcher reserves `--running` for
validation before teardown. After teardown it checks the completed result
again, including the exit code, end time and recorded summary. For repeat
offline verification, keep the original packed driver and evidence, export
the same trusted host label and four image IDs and run from the bundle root.
For example, for the permissions fixture use

```sh
CT_ROLE=large node verify.mjs "$STAGE_DIR" permissions fixture 0 0 permissions
```

Development bundles can exercise clients and offline plans but cannot certify
a completed release stage.

Soak schema 2 requires explicit zero counts for save failures, retries and
review cleanup failures in every sample. The report includes the longest
observed review lock hold and the largest process RSS and heap samples
taken while preparing decision replicas. These samples include unrelated
server work and may miss peaks between measurements.

## Local power evidence

Follow the disposable VM requirements in the parent README. For release
evidence, use the wrapper from a clean checkout on the build host. Set
`VAL_POWER_SERVER_ID`, `VAL_POWER_COMPILER_ID`, `VAL_POWER_POSTGRES_ID`
and `VAL_POWER_VALKEY_ID` from the same trusted export manifest. For
upgrades, also set `VAL_POWER_OLD_ID` to the old server image ID.

```sh
VAL_POWER_CUT=ctpower python3 apps/server/benchmarks/validation/power-evidence.py review "$NEW_EVIDENCE_DIR"
```

Use separate empty guests and new output directories for `review`,
`cleanup` and `opening`. The wrapper preserves the original command, revision,
script hash, raw output and running image IDs by boot. Only a complete,
ordered run with distinct boot IDs and matching images writes the final
`passed` file. Retain the private evidence even if validation fails.
