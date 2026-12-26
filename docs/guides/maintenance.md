# Running and maintaining an instance

[All docs](../README.md) · [Server operations](../operations/operations.md) · [Building from source](../develop/building.md)

Installing is one command in the [README Quick start](../../README.md#quick-start): it asks for a language and a TeX Live edition, installs the latest stable release in `~/coltex` and prints the addresses to open. Features in this checkout can be newer than the [latest release](https://github.com/coltexeditor/coltex/releases/latest). This guide covers what the installer asks and how to run, update and recover the instance afterwards; [Server operations](../operations/operations.md) covers storage, compiler limits, backups and restores.

## Installer reference

Run on Linux or macOS with Docker, at least two CPU cores and 4 GB of memory. Prebuilt images support x86-64 and ARM64; on Linux the installer can set up Docker. It asks for a language and a TeX Live edition:

| Edition | Download | Total installed size | Recommended free space |
| --- | --- | --- | --- |
| Standard (default) | About 3 GB | About 12 GB | 20 GB |
| Full | About 8 GB | About 23 GB | 35 GB |

Both editions include the same TeX packages. Standard ships common fonts. Full adds extra Noto CJK weights, package sources and manuals the AI agent can consult. Switch later with `coltex edition full` or `coltex edition standard`.

Append options after `bash -s --`. For example, to choose the standard edition and English in a script, run

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Option | Purpose |
| --- | --- |
| `--edition standard` or `--edition full` | Select a TeX Live edition |
| `--lang LANG` | Choose the language for installation, the CLI and initial setup. Supported codes are `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` and `id`. |
| `--dir PATH` | Choose the install directory |
| `--port 3690` | Set the host port |
| `--domain tex.example.org` | Enable HTTPS through Caddy. Point DNS at the server and allow ports 80 and 443. |
| `--tailscale` | Join your tailnet using the sign-in link or QR code |
| `--cloudflare-token TOKEN` | Use an existing Cloudflare Tunnel. For interactive setup after installation, `coltex cloudflare token` prompts for the token. |
| `--cloudflare-quick` | Create a temporary public URL for testing |
| `--version TAG` | Pin a release tag or use `main` for the current public branch |
| `--images REGISTRY` | Choose `ghcr`, `aliyun` or a mirror of ghcr.io. A fresh install normally probes both registries. |
| `--build` | Build the images locally |
| `--no-start` | Prepare the checkout and configuration without pulling images or starting services |
| `--repo URL` | Use another repository, for example a fork |

## Everyday

`coltex` is linked into `~/.local/bin` during the install and works from any directory. `coltex help` lists every command in the language chosen with `--lang` at install time.

| Command | Action |
| --- | --- |
| `coltex check` | Check the effective configuration, database login, Valkey, server and compiler without changing settings or starting the stack |
| `coltex recover` | Resume recovery of an interrupted upgrade |
| `coltex repair --dry-run` | Preview repairs without applying them |
| `coltex status` | Show the containers and whether ColTex answers, with its address |
| `coltex version` | Show the installed release (or branch and commit) |
| `coltex logs [service]` | Follow a log: the server's, or `postgres`, `valkey`, `compiler` |
| `coltex stop` / `coltex start` | Stop the instance / start it again, applying changes in `.env` |
| `coltex restart` | Restart the server container only, without applying `.env` changes |
| `coltex set-port <PORT>` | Change the host port in `.env`, recreate the server container and print the new address |
| `coltex edition [standard \| full]` | Show or switch the TeX Live edition |
| `coltex help` | Show all commands |

## Updates

`coltex update` checks out the newest release, pulls only the images that changed and keeps configuration and data. `coltex update <VERSION>` targets a specific release; `coltex update main` follows the development branch.

Keep the instance running during the preflight check. Take a [verified backup](../operations/backups.md)
before upgrading. The new checkout checks the existing database before replacing
containers. If the check fails, correct the reported setting and repeat the same
update command. The checkout can already show the new version at this point.
An interrupted download is also retryable.

An update finishes once the server responds, can query PostgreSQL and reach
Valkey, and sees a worker on the compile queue. If startup fails after containers
have changed, inspect `coltex logs [service]` and run `coltex check`. When a migration
is pending, the CLI runs it on a database copy. Before the decision to open the
new service, recovery attempts to resume the original installation. From that
decision onward it completes the update to preserve new writes. If interrupted,
keep the checkout, data and images intact and run `coltex recover`.
See [upgrade recovery and older manual installations](../operations/operations.md#upgrading-an-existing-installation)
before upgrading by hand.

## Remote access

These are also available in **Settings → Network** in ColTex.

| Command | Action |
| --- | --- |
| `coltex tailscale up` | Join your tailnet (prints a sign-in link and QR code) |
| `coltex tailscale status` / `down` / `off` | Show its state, leave the tailnet, or turn Tailscale off |
| `coltex cloudflare quick` | Create a temporary public trycloudflare.com address |
| `coltex cloudflare token [TOKEN]` | Use a Cloudflare Tunnel with your own domain (asks for the token) |
| `coltex cloudflare status` / `off` | Show or stop the tunnel |

## Accounts and recovery

| Command | Action |
| --- | --- |
| `coltex reset-password <email>` | Set a new password for an account |
| `coltex reset-2fa <email>` | Turn off two-step verification for an account |
| `coltex unlock <email \| address>` | Open an account or address locked after failed sign-ins |
| `coltex system-admin <email>` | Make another account the system administrator |
| `coltex cli <command…>` | Run any other server CLI command, for example `coltex cli restore <file>` |

## Configuration, data and starting over

Settings live in `~/coltex/.env` (the port, `COLTEX_URL`, `TRUST_PROXY`, compiler limits and the other options in [Server operations](../operations/operations.md)); data and projects live in `~/coltex/data`. After editing `.env`, run `coltex start` so the containers are recreated with the new settings (`coltex restart` alone does not apply them); for the port, `coltex set-port <PORT>` does this for you.

Before a destructive operation, check your [backup and restore procedure](../operations/backups.md). `coltex reset` deletes instance data (accounts, projects, database) and returns to setup; `coltex uninstall` removes the instance, its data, images and installation directory (Docker stays). Reset keeps `.env`. Neither operation deletes external S3 objects or WebDAV backups. Both ask you to type the command's name first.

## If something goes wrong

- If the installer download fails, rerun the install command. If the upgrade download or preflight fails before containers change, correct the reported issue and retry the same `coltex update` command.
- If deployment was interrupted after changes began, leave the original installation intact. Let active recovery finish or run `coltex recover`, then `coltex check`.
- For a startup failure, run `coltex check` and preview repairs with `coltex repair --dry-run`. If the check confirms a Valkey AOF error, read the [recovery procedure](../operations/operations.md#valkey-startup-after-an-unclean-shutdown) before running `coltex repair valkey`.

If installation fails, inspect `~/coltex/install.log` or the log in your custom install directory. For image download problems, try the other registry with `--images ghcr` or `--images aliyun`; see [prebuilt images](../develop/distribution.md#prebuilt-images) for mirror details. For a running instance, start with `coltex status` and `coltex logs [service]`, and see [Server operations](../operations/operations.md).
