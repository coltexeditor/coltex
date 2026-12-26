# Distribution and images

[ColTex](../../README.md) · [All docs](../README.md) · [Build from source](./building.md)

## Installing with one command

`install.sh` (Linux/macOS): asks for the language and edition when
run in a terminal on a fresh install (arrow-key menus; options answer them;
`COLTEX_LANG` in `.env` — one of the web app's 14 language ids, `zh` from
older installs meaning `zh-CN` — also sets `coltex`'s language and the setup
page's first language; each language's messages are a `msg_<id>` function
at the top of `install.sh` and of `coltex`), shows each step with a spinner and the image download
with a bar (from `docker compose --progress json pull`; its total is asked of the
registries first with `docker manifest inspect -v`, less the layers already here, and every
byte count stays in awk, printed with `%.0f`, because some awks print large numbers in
exponent form; a pull that fails for anything but missing images stops with an error rather
than building TeX Live locally, in `install.sh` and `coltex deploy` alike), keeps the full
output in `install.log`, and on failure prints its end. It checks Docker (offers get.docker.com on Linux),
clones the repository (`DEFAULT_REPO` at the top; `--repo` or `COLTEX_REPO`
for a fork) into `~/coltex` or pulls it when
already there, writes `.env` once (port, separate random values for `POSTGRES_PASSWORD` and `VALKEY_PASSWORD`,
`COLTEX_UID/GID`, `TS_HOSTNAME`; `COLTEX_IMAGE_TAG` on every run), pulls the
images and starts (`coltex deploy`), waits for
`/api/health`, links `coltex` into `~/.local/bin` (and, when that isn't on
PATH, adds it in the shell's start-up files: `~/.zshrc`, or for bash the login
file, `~/.bash_profile` or `~/.profile`, plus `~/.bashrc`), and optionally runs
`--domain HOST`: writes `COLTEX_DOMAIN`, `COLTEX_URL=https://HOST`,
`TRUST_PROXY=uniquelocal`, `COMPOSE_PROFILES=proxy` (so every `docker compose`
and `coltex` command includes Caddy) and `COLTEX_BIND=127.0.0.1`; then it
`coltex tailscale up` / `coltex cloudflare quick|token`. `coltex` wraps
`docker compose` (start, stop, restart, status, logs, update) and the
server's CLI (`tailscale`, `cloudflare`, `cli …`).

After checkout the installer invokes the target version's `coltex prepare-install`
when available. The installer, `coltex check` and `coltex update` share the checks in
`services/deployment.sh`. The installer and CLI share an advisory lock
across checkout and process changes. They record a pending retry in the Git
directory before switching commits. A handoff from an older CLI also records
the retry before validating the target configuration. For existing releases,
`services/upgrade.sh` keeps the original settings and tracks the database
switch. A temporary systemd unit can resume recovery on trusted Linux hosts.
Only a verified deployment clears the update marker. The health check queries
the running server's database and queue and requires an active compile worker.
See [upgrade recovery](../operations/operations.md#upgrading-an-existing-installation).

## Weekly Maintenance

GitHub Actions schedules [Weekly Maintenance](../../.github/workflows/maintenance.yml)
for Monday at 00:00 UTC. You can also run it from the Actions tab on `main`.
Its two jobs run independently, and a final summary runs even if either fails.

- **Scan** audits the latest stable release lockfile and scans the latest
  Linux amd64 server and standard compiler images. The summary groups pnpm
  findings by severity and counts Trivy findings with a fix at medium or
  higher. See the individual job summaries and Trivy artifacts for details.
  Findings are advisory. A missing or unreadable report marks weekly
  maintenance incomplete and fails the summary step.
- **Pi runtime** checks the [signed release channel](./pi-distribution.md#release-channel).
  The summary distinguishes waiting for a matching stable pair or the age
  gate, both channels current with the full version list, a successful publication and a
  skipped or failed run. Only the Pi publication job uses the signing
  environment. The scan and summary jobs have read-only access.

Run **Scan** separately for a specific image tag or **Pi runtime** to force
a rebuild of the latest eligible pair and fill gaps in the requested downloads.
Image builds still call **Scan** immediately
after the multi-platform manifests are merged, without starting Pi updates.

## Website updates

Publishing a stable GitHub Release with a `vX.Y.Z` tag runs
[`website.yml`](../../.github/workflows/website.yml). It requests a run of
**Pages** on the website's `main` branch. Drafts, pre-releases and tag pushes
alone do not request a build. The website reads the latest published release
at build time, so rerunning an older notification does not pin the site to it.

Set the ColTex Actions secret `WEBSITE_DISPATCH_TOKEN` to a fine-grained token
for `coltexeditor/coltexeditor.github.io` only, with **Actions** set to
**Read and write**. No contents write access is needed. If dispatch fails,
check the token's expiry and organization approval, then rerun **Update website**.
Check deployment separately in the website's **Pages** run. It can also be
started manually on `main`.

## Distribution notices

Both images include `/app/LICENSE`, `/app/NOTICE` and `/app/licenses/`.
The web build publishes `/LICENSE.txt`, `/NOTICE.txt` and
`/THIRD-PARTY-NOTICES.txt`. Vite collects the bundled dependencies and
the build checks for missing license texts. When a package omits its
license file, check its upstream license and attribution before updating
the version-specific fallback in `apps/web/vite.config.ts`. Preserve the
notices accompanying PDF.js assets and dictionaries. When changing the
bundled executables or SDK versions, check their upstream notices too.
See [Pi runtime distribution](./pi-distribution.md) for standalone ZIPs.

## Prebuilt images

`.github/workflows/images.yml` builds the server and the compiler (both
editions) for linux/amd64 and linux/arm64, each on a native runner, and
pushes them to ghcr.io on every push to `main` and every `v*` tag:

| Image | Tags |
| --- | --- |
| `ghcr.io/coltexeditor/coltex-server` | `vX.Y.Z`, `latest`, `main` |
| `ghcr.io/coltexeditor/coltex-compiler` | the same, with `-standard` or `-full` |

`docker-compose.yml` names them from `.env`: `COLTEX_IMAGES` (the registry
and owner, for a fork), `COLTEX_IMAGE_TAG` (written by `install.sh` and
`coltex update` as the version they check out) and `COLTEX_EDITION`. Both
services keep their `build:` sections: `coltex deploy` pulls, and builds
from the checked-out sources when the pull fails (no images for that
version) or when `.env` has `COLTEX_BUILD=1` (`install.sh --build`). After
a deploy it removes the images the containers ran before. The packages must
be public on GitHub (package settings → visibility), or pulls are refused.

For mainland China the mirror job (`.github/workflows/mirror.yml`, called
after the merge) copies every image to Alibaba Cloud Container Registry with
the same tags: the amd64 and arm64 images, copied with `regctl` one layer
at a time over HTTP/1.1 and put together again with `docker buildx
imagetools create` (ACR's personal edition refuses the attestation
manifests buildx adds). ACR resets a connection after a while; uploading
every layer at once over one HTTP/2 connection broke them all together, so
the full edition never arrived. One at a time, a reset costs one layer and
the next try (six in all) skips the layers already there. The compiler
images keep TeX Live in layers of about a gigabyte (see
services/compiler/Dockerfile), which also helps downloads that break. It can also be run by hand (Actions → Mirror → Run
workflow, with the tag) to copy a version again. It runs only when the repository has the variable
`ALIYUN_IMAGES` (registry and namespace:
`crpi-jf7w2fwdvslokqcw.cn-guangzhou.personal.cr.aliyuncs.com/coltex`;
`install.sh` has the same value as `ALIYUN_IMAGES`) and the secrets
`ALIYUN_REGISTRY_USERNAME` and `ALIYUN_REGISTRY_PASSWORD`; the namespace's
repositories must be public (ACR: default repository type public, created
automatically on push).

It also copies the images docker-compose.yml takes from Docker Hub
(PostgreSQL, Valkey, Caddy, with their tags) into the same namespace: Docker
Hub is hard to reach from mainland China and its public mirrors there are
gone. `COLTEX_HUB_MIRROR` (written by `install.sh`: the ACR namespace with
Alibaba Cloud, empty otherwise) makes compose take them from there; the
workflow's list must follow the tags in docker-compose.yml.

Without `--images` (and without `COLTEX_IMAGES` from an earlier install),
`install.sh` picks whichever registry's `/v2/` answers faster from the
machine (Alibaba Cloud in mainland China, ghcr.io elsewhere; ghcr.io when
neither answers). Only the two registries are asked, without the shell's
proxy, since Docker's daemon doesn't use it. The choice is kept as `COLTEX_IMAGES`, so
`coltex update` stays with it. When the registry was picked this way and
Alibaba Cloud doesn't have the version yet (the mirror copies a release
after ghcr.io has it), it switches to ghcr.io.

A pull cut off by the network is tried again, three times in all (Docker
keeps the layers it finished; `install.sh` and `coltex deploy` alike).
`install.sh --images aliyun`, `--images ghcr` or `--images REGISTRY` (any
other mirror) sets the registry by hand, also on an existing install
(Docker's `registry-mirrors` in `daemon.json` only applies to Docker Hub). On a connection that keeps breaking,
`"max-concurrent-downloads": 1` and `"max-download-attempts": 10` in
`/etc/docker/daemon.json` help. `install.sh` writes an empty `COLTEX_BIND=`
(and `coltex` adds it when missing) so that older Compose versions don't warn
about the port's `${COLTEX_BIND:+…}`.
