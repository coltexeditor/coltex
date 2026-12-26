# Pi runtime distribution

For switching versions, automatic updates and recovery on a running instance, see [Managing the AI agent runtime](../operations/pi-runtime.md).

## Bundled and downloadable versions

The server image contains only Pi 1.2.0. New installations and upgrades
from ColTex v0.0.6 start with the same SDK, even offline. The bundled
SDK uses the TypeBox exports from `pi-ai` to describe tools. Downloaded
workers receive the tool definitions as JSON over the runtime protocol.

`apps/server/scripts/pi-versions.json` requests Pi 1.11.0 and 1.12.0.
The publisher builds them and the latest eligible pair, once per distinct
version on each platform. It does not backfill every intervening release
or upload a separate copy of the bundled SDK. Automatic updates are
off by default.

`GET /api/admin/ai/runtime` reports local state, including an active
switch target and byte counts during a download. Opening settings or
searching the list never refreshes the channel. The server checks the
signed index and npm on an explicit **Check for updates** request or an
opted-in scheduled check. A manual check never installs a package.
Without a trusted key, only the npm lookup is available.

**Latest** identifies the release from the verified channel. A newer
npm version alone cannot be selected. Successful checks atomically replace
`DATA_DIR/cache/pi/channel.json` with the signed annotations and check time.
On startup, the server verifies the saved channel with the configured key
before using it. A missing or invalid index leaves local recovery available.
Failed checks preserve the last verified list.

An administrator can select any release in that list for the whole instance,
including an older version whose archive has been evicted. The client sends
the exact version selected. A preview reads only the requested model catalog.
The server downloads the target package only on confirmation. It verifies
the candidate and checks the configured routing models before committing
the selection. Until then the existing archive remains intact. Once active,
only that release’s ZIP, the signed index and deployment state remain.
Catalogs are read for comparison and never written to disk. A retiring
worker keeps its unpacked files until its last in-flight request finishes.

A normal restart re-verifies the active archive offline. Returning to
the bundled version discards the last external archive. Returning to any
other version requires a new download. Startup migrates the earlier
two-archive cache and removes old catalogs and incomplete downloads.

## Upgrading ColTex

An installation that has never selected a version uses the image default.
A selected external release survives an image update even when the image
contains a newer SDK. The automatic update schedule runs independently.

Before changing the image default, add the former version to the requested
downloads and publish its signed archives for both platforms. If an
administrator explicitly selected that former version, the official
upgrade can resolve just that version from the verified list or the signed
channel after the maintenance gate opens. It never substitutes the latest
release or queries npm during this migration. If the exact signed release
cannot be restored, the server reports the failure, uses its bundled SDK
and pauses automatic updates. Ordinary restarts never perform this lookup.

## Local verification

For a local check, set `DATABASE_URL` to a test PostgreSQL server and run
`node apps/server/scripts/pi-package.ts VERSION NEW_PATH` from the repository
root. Use a fresh absolute path outside the checkout. The script rebuilds
the server test database, so run it separately from server tests. It produces
`NEW_PATH.zip` and `NEW_PATH.catalog.json` without a release key. The latter
contains public provider and model IDs from the tested archive. The publisher
test uses throwaway keys and a simulated registry. Run `pnpm audit --prod`
in each output directory to check the dependencies in that archive.

## Release channel

`.github/workflows/pi-runtime.yml` runs on `main` as part of
[Weekly Maintenance](./distribution.md#weekly-maintenance) every
Monday at 00:00 UTC. GitHub can delay scheduled jobs. Running **Weekly
Maintenance** manually performs the same checks. To rebuild the latest eligible
version, run **Pi runtime** directly on `main`. The same age, test and
signing requirements apply. The instance update timer is independent.

1. Read npm's `latest` for `@earendil-works/pi-agent-core` and
   `@earendil-works/pi-ai`. Both must point to the same stable `X.Y.Z` and
   both releases must be at least 24 hours old. The discovery job verifies
   the previous indexes, checks the age of the requested pairs and selects
   the latest pair plus any missing requested versions. Weekly Maintenance
   skips the build when both channels are current
   and complete. Later publications retain verified entries for earlier versions.
2. On native Linux x64 and arm64 runners, typecheck and test the server
   against PostgreSQL. Build each candidate outside the workspace with exact
   Pi versions, strict 24-hour dependency age and install scripts disabled.
   The ZIP includes the lockfile, installed dependencies, ColTex license,
   notices and the matching upstream PI-LICENSE.txt. The packager verifies
   the package licenses and checks new upstream tags against reviewed texts
   in `licenses/`. If the tag is missing or the license changes, the build
   stops before signing. Offline builds require a reviewed tag. Nothing is
   installed into the live server's `node_modules`.
3. With a temporary test key, verify and unpack the exact ZIP, typecheck the
   adapter against the candidate, and run `test/pi-process.test.ts` with a
   local streaming endpoint. It checks credentials, tool authorization,
   transcript replay, cancellation, completion and a real project draft,
   apply and undo. It reopens the same saved conversation from PostgreSQL
   with the candidate and again with the bundled SDK, checking the transcript
   sent to the model in both directions. These checks don't exercise live
   providers or OAuth.
4. Only when both runners pass, a separate job signs the archives and indexes
   without installing or executing the packages. It publishes OCI manifests and immutable
   blobs to `ghcr.io/coltexeditor/coltex-pi-runtime`, first under tags with
   the platform, version and digest prefix, then under `v1-linux-x64` and
   `v1-linux-arm64`. The signed fields bind the protocol, platform, version,
   length and SHA-256 digests of the archive and catalog. Each version tag
   retains both blobs. The channel manifest keeps the original v1 latest
   release annotation for older servers and adds a signed version list.
   No Git commits, Git tags or ColTex releases are
   created. If the adapter needs a fix, change it in ColTex and rerun CI.

## Publisher setup

- Create a dedicated Ed25519 key pair outside the checkout. Store the base64
  DER **public** key (SPKI) in the repository variable `PI_RUNTIME_PUBLIC_KEY`.
  Put the base64 DER **private** key (PKCS#8) only in the `pi-runtime`
  environment secret `PI_RUNTIME_PRIVATE_KEY`. Restrict that environment to
  `main` and protect changes to the workflows and signing code. With no
  required reviewers the workflow is automatic; adding reviewers introduces
  a manual release gate. Never give the signing key to the build jobs, a
  server or a container image.
- Give the release job `packages: write`, run the workflow, and make the
  GHCR package public. Before shipping a server image, check anonymous
  pulls for both platforms, including an older archive and its catalog. Server
  images built by `images.yml` include the public key; for source builds
  pass `PI_RUNTIME_PUBLIC_KEY` as a Docker build argument. A trusted
  deployment can also set `COLTEX_PI_PUBLIC_KEY` in the server environment.
  Key rotation requires distributing a new trusted public key to servers.
- A manual or scheduled check reads the signed GHCR index and queries
  npm. The version dialog fetches a catalog by digest for comparison.
  Confirmed switches, automatic updates and migration of an explicitly
  selected former default can download an archive from GHCR or its CDN.
  Restarts reverify the active package locally. A selection that
  referred to an old image-only worker falls back to the bundled SDK.
  Reselect the desired version from the signed index to download it.
  The npm version is informational. Users need neither a package manager
  nor a Docker socket. Published channels target Linux only.
