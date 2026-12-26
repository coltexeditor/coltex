# Operating ColTex

How to run a ColTex instance on Docker Compose: resources, data, accounts, and the topic pages below. Commands assume the Docker Compose setup; with `pnpm dev`, run `pnpm --filter @coltex/server cli <command>` instead of `docker compose run --rm server node src/cli.ts <command>`.

## Topics

- [Network, addresses and tunnels](./network.md)
- [Project storage and S3](./storage.md)
- [Backups and restoring](./backups.md)
- [Git bridge](./git-bridge.md)
- [Pi runtime](./pi-runtime.md)
- [Distribution and images](../develop/distribution.md): installer internals and image publishing

## Compiler resources

By default each compiler has a 4 GiB memory limit and no CPU quota.
On a shared machine you can put `COMPILER_CPUS=2` and `COMPILER_MEMORY=2g`
in the Compose `.env` and run `docker compose up -d --no-deps compiler`
when builds are idle. These limits apply to each compiler separately.
Leave room for the server, PostgreSQL, Valkey and the host.

With `COMPILE_CONCURRENCY` unset, each worker starts up to one build per
whole CPU and per GiB, with a minimum of one and a maximum of eight. Below
768 MiB of free container memory it reduces parallelism. Setting an explicit
concurrency disables this adjustment. A lower quota can increase queue times.
Check `docker compose stats` during representative clean builds, including
large figures or Biber. A single build can still exceed its memory limit.

## What lives where

| Data | Where |
|---|---|
| Accounts, projects, members, comments, chat, settings | PostgreSQL |
| Project files | `DATA_DIR/projects` (local) or an S3 bucket |
| Pending collaboration saves | `DATA_DIR/pending-saves` (private recovery records, also needed with S3) |
| History (versions) | `DATA_DIR/history`, one git repository per project |
| Git bridge repositories (git clone/push) | `DATA_DIR/git-bridge`, one per project that has been cloned |
| Instance secret (signs sessions, encrypts AI credentials) | `DATA_DIR/.secret`, or `COLTEX_SECRET` |
| Build output, compile caches, the S3 driver's local copies | `DATA_DIR/outputs`, the `compile-cache` volume, `DATA_DIR/projects` (rebuildable) |

The installer generates separate passwords for PostgreSQL and Valkey. For a
new manual production install, set `POSTGRES_PASSWORD` and `VALKEY_PASSWORD`
in a private Compose `.env` before starting services. Generate each separately
with `openssl rand -hex 24`. For an existing database, keep the actual role
password. Editing the environment alone cannot rotate a database password.
Use `.env.example` only in a separate development checkout.

### Upgrading an existing installation

* Keep a verified backup and a private copy of the original `.env`. Restore a
  missing file before running the installer again. Keep the project name, data
  mounts and credentials for this instance. The installer checks for existing
  containers, a database volume and local data before generating fresh settings.
* In a manual installation from v0.0.6 or earlier, record the **current**
  PostgreSQL role password in `POSTGRES_PASSWORD`, even if the old Compose file
  supplied it implicitly. Plan a separate password change if it is still the old
  default. Avoid URI delimiters in new passwords. Check exported variables as
  well, since the shell can override the file.
* For the bundled Valkey, `coltex update` generates a missing password after
  database authentication. Manual deployments must supply `VALKEY_PASSWORD`
  themselves. Use one value for Valkey, server and compiler and recreate them
  together. Never print the resolved Compose configuration in a support report.
* The production Compose file rejects absent or empty passwords before
  starting containers. Use `docker compose config -q` to validate the model.
  It cannot authenticate a database. Use `./coltex check` on a running instance
  with the bundled stack. If settings are missing, `coltex status`, `coltex logs`
  and `coltex stop` remain available with the original project identity.
* Authentication uses the installed PostgreSQL client image in a temporary
  container on the project's default network. It requires password authentication
  and runs only `SELECT 1`. A stopped database, custom network or different
  authentication method can prevent verification. Start the original database
  first. If you used `coltex stop`, start the original release **before**
  updating. If an older CLI already switched the checkout and stopped
  there, try `coltex start` with the original local images and volume,
  verify with `coltex check`, then retry. The upgrade needs the running server, compiler, Valkey and
  PostgreSQL to identify the current images and verify the data. Never
  delete a volume to fix a password mismatch.

#### Protected updates

Run `coltex update` from the existing installation. Have everyone wait for
**Saved** and finish active work first. Changes still on a browser cannot
be recovered by the server. Run one deployment command at a time. Keep the
project name, mounts, storage driver and credentials unchanged throughout.
The installer and CLI share an operating system lock. A lock file left
behind by a reboot does not block the next run. With a pending update,
`coltex version` also shows the running server image if available.

With a compatible running server and web client, the CLI announces the
update while preparing images. Once preflight checks pass, the running
server starts a 30-second countdown. Users can continue editing until
the pause. A tab opened late or returning from the background may show
less time. Keep the tab open while the dialog checks for unsaved changes.
After confirmation, leaving the tab open lets it reconnect automatically.
The server allows a separate 30 seconds for connected writers to confirm
their final saves and for active requests and jobs to drain. If a writer
cannot confirm, check its connection and save status before retrying.
The running version controls the first update. Older versions may pause
without a countdown or lack maintenance support entirely. Coordinate a
manual editing stop when updating from those versions.

A browser with IndexedDB available keeps a best-effort plain-text copy of
unconfirmed edits. Each copy belongs to the origin, signed-in account,
project and document. After reconnecting and authenticating, a user may
download or discard it. The client never submits a recovered copy
automatically. Copies exclude review metadata and history. Matching save
receipts remove the current copy. Signing out explicitly clears that
account's copies. The editor excludes copies older than 24 hours and
removes them on the next draft lookup. These local copies are not encrypted
by ColTex. Clear browser site data on shared devices. A sudden shutdown can
lose changes before the browser commits its local write.

The CLI prepares images, checks the migration history, compiles a small
test document and waits for idle queues. Editing then pauses while the
server shuts down and the remaining jobs finish. Unresolved collaboration
saves block the upgrade. Preserve those records and resolve the underlying
storage problem before trying again.

* With pending migrations, allow free space on the PostgreSQL filesystem
  of at least twice the current database size plus 256 MiB **after** image
  preparation. This is a minimum estimate. Leave extra room for growth,
  WAL and other users of that disk. The CLI checks twice and stops if
  space is insufficient. It never falls back to migrating the live database.
* The CLI disables connections to the original database and migrates a
  temporary copy in the same PostgreSQL instance. It checks migration
  history, row counts and project storage before switching database names.
  With no pending migrations the original database stays in place.
* The new server initially serves only health and maintenance status. Editing, WebSockets,
  backup schedules and other background tasks wait for the readiness checks.
  Once the decision to open is recorded, recovery only moves forward. The
  CLI removes the old database after checking the live service again.

If an update fails before that decision, the CLI attempts to resume the
original service on the original database with its previous settings.
The checkout can still show the target release. After correcting the
problem, retry `coltex update`. A failed download before editing pauses
can also leave a retry notice. Keep the checkout (including `.git`),
volumes and images intact. Protect `.git/coltex-upgrade` like `.env`.
It can hold a private copy of the settings and Compose files until
recovery finishes or the update is retried.

#### After a power loss or reboot

On a standard root installation with systemd and local Docker, the CLI
enables a temporary `coltex-recover-*.service` before stopping services.
It runs `coltex recover` after Docker starts and is removed on success.
This requires a root-owned checkout in a trusted directory, the default
Docker context, and settings available at boot. Use a simple absolute
path without spaces. Do not rely on shell-only environment overrides.
The job is skipped for non-root installs, unsafe permissions, custom
Compose file lists and remote Docker contexts.

Check `coltex status` after reboot. Let an active deployment finish.
If automatic recovery is unavailable or has stopped, run **`coltex recover`**
in the original installation with Docker available, then `coltex check`.
Recovery can restart a stopped PostgreSQL container or recreate a missing
one on the recorded volume with a compatible major version. If recovery
itself was interrupted, repeat the same steps. A pending recovery takes priority on the next
`coltex start`, `coltex update` or installer run. If the identity checks
fail, verify the Docker context, Compose project and data volume. Avoid
manual database renames, image pruning or deleting the recovery journal.

This protection covers the bundled single-instance Compose deployment
through the CLI and installer. Direct `docker compose up` still uses server
startup migrations. Custom database permissions, connection limits and
per-database settings can prevent copying. Project files, history, secrets,
S3 objects and Valkey are shared across the switch. Keep regular
[independent backups](./backups.md) for storage failure or later data loss.
There is no automatic downgrade after opening the new release.

### Storage and permissions

Keep pending saves on the same private, persistent volume across restarts.
On startup the server checks the previous file digest before replaying an
interrupted write. If it reports a conflict, preserve the database, project
storage and pending record together for recovery. A client shows Saved only
after the server confirms both the file and collaborative state.

Without `install.sh` on Linux, create `data/projects` and `data/outputs`
before the first `docker compose up` and give `./data` to `COLTEX_UID:COLTEX_GID`
(1000 by default): the compiler mounts those two folders on their own, and
folders Docker creates for a mount belong to root, which the server (not
root) can't write into. `coltex start`, `restart` and `deploy` check this
first and fix it (as root, or else through a throwaway container of the
server image run as root); a server that still can't use the folder stops
at once and says which `chown` to run, instead of restarting over and over.

Only ColTex's port (and Caddy's 80 and 443 with `--domain`) is published on
the host. PostgreSQL and Valkey stay inside Docker, so an install never
clashes with a database already running on the machine; development adds
their ports from `docker-compose.dev.yml` (`pnpm infra:up`, or
`COMPOSE_FILE` in the checkout's `.env`, as in `.env.example`).

## Valkey startup after an unclean shutdown

The bundled queue uses AOF with `appendfsync always`, including during
rewrites. A write now waits for storage to acknowledge the flush. This
reduces exposure to sudden power loss and can increase latency on slow
disks. To opt into the longer loss window, set `VALKEY_APPENDFSYNC=everysec`
in the installation's `.env` and recreate Valkey during planned downtime.
These are the only supported modes. Neither setting replaces a backup.

Run `coltex repair --dry-run` from anywhere using the installer link
(or `./coltex repair --dry-run` from the checkout). It returns nonzero
when it finds a fault. It checks credentials using a temporary database
client and leaves configuration, data and service state unchanged.
Run `coltex repair` for interactive recovery. Scope ordinary service starts
with `coltex repair compiler`, `server`, `postgres` or `valkey`. A missing
compiler or server can be recreated from local images. A missing database
or queue container requires manual inspection. The command does not pull
images, rotate passwords, change file permissions or reset a volume.
Interrupted upgrades use the existing `coltex recover` procedure.

If `coltex check` reports an AOF error, pause incoming traffic and run
`coltex repair valkey`. Allow for downtime and free space for three copies
of the queue plus one incremental segment. Use the original checkout,
containers and Docker volumes throughout. Do not run Compose commands
or volume pruning during repair.

1. Confirm stopping the failed queue. The command prints the name of a
   private Docker volume. It copies the entire original into `original/`,
   checks hashes, ownership and modes, and uses the stopped container's
   image to examine a work copy offline. A separate copy must start with
   automatic truncation disabled and answer PING over a private socket.
2. Only a final incremental segment with a checker-confirmed boundary and
   1–4096 trailing zero bytes qualifies. Check the byte count before the
   second confirmation. Other corruption, unexpected layouts and missing
   evidence require manual recovery. Preserve all files and consult a
   specialist or restore a verified backup. Never run a general AOF fix
   on the live volume.
3. On approval, the command pauses editing on a running server, drains
   saves, stops the server and compiler, then atomically replaces the
   final segment. It restores restart policies and checks authenticated
   queue access, PostgreSQL, the API, worker registration and pending saves.
   Keep the repair volume until you verify documents, review authors and
   pending builds. Its deletion requires explicit confirmation. Protect
   retained copies like other private data. Remove only the exact volume
   you recorded with `docker volume rm <repair-volume>` when no longer needed.

If power fails during repair, run **`coltex repair` again**. The record
in the Git directory identifies the original containers, archive and
phase. After reopening begins, recovery only restarts and verifies services.
It never installs the old copy over new queue writes. If the recorded
resources differ, stop and investigate. Keep both volumes and the record.
Recent queue jobs and rate-limit counters may be lost even after a
successful repair. Reconcile interrupted builds before restoring traffic.

## Passwords, sign-ins and starting over

- `coltex cli reset-password <email>` sets a new password for an account
  (typed twice without echo, or from `COLTEX_NEW_PASSWORD`), checked by the
  same rules as the web app, and ends all its sessions. It works with the
  server running.
- `coltex reset-2fa <email>` turns two-step verification off for an account
  (its authenticator secret and recovery codes are deleted); the owner gets
  a notification and the server's log a line. Needed after restoring a
  backup without the instance secret, which encrypts those secrets.
- `coltex unlock <email>` opens an account locked after failed sign-ins
  from unfamiliar addresses (the system administrator's too) and clears its
  failure count; `coltex unlock <address>` lifts the one-day block of an
  address. Both are also in the web app (Administration → Sign-ins). The
  counters live in Valkey (`coltex:signin:*`), the locks and the sign-in
  record (90 days) in Postgres, so backups carry them.
- `coltex reset` puts the instance back to a fresh install: after you type
  `reset`, `docker compose down -v` (database, Valkey, build cache, Caddy's
  certificates), then empties `data/` (through a root container for what
  belongs to root), recreates its folders for `COLTEX_UID` and starts. `.env`
  stays. Make a backup first if any of it may be needed.
- `coltex uninstall` removes ColTex from the machine: after you type
  `uninstall`, it signs the built-in Tailscale out of the tailnet (so its
  device doesn't stay behind), `docker compose down -v`, empties and removes
  `data/` (a root container for what belongs to root, while the server image
  is still there), removes the images (`down --rmi all`), the `coltex` links
  that point at this folder, and finally the folder itself. Docker stays.

Neither command deletes external S3 objects or WebDAV backups. A reset keeps
the storage configuration in `.env`. Check the bucket and prefix before
reusing them. See [project storage](./storage.md) and [backups](./backups.md).
