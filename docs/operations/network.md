# Network, addresses and tunnels

[All docs](../README.md) · [Server operations](./operations.md)

## Addresses, proxies and tunnels

Everything (pages, API, collaboration WebSocket, notification stream) is served
on one port, so any forwarding that carries HTTP and WebSocket works: LAN,
Tailscale, Cloudflare Tunnel, or a reverse proxy.

- Sign-in accepts requests made to the address the server was reached at
  (same-origin: the request's own scheme and Host), plus `COLTEX_URL`,
  `TRUSTED_ORIGINS` (comma-separated; only for pages served from elsewhere),
  and the built-in Tailscale's and Cloudflare Tunnel's addresses. So LAN, Tailscale and domain addresses work without listing them.
- Links (invitations, Git) are offered for every address (`GET
  /api/instance`): `COLTEX_URL` when set, the tailnet's while the built-in
  Tailscale serves ColTex, the Cloudflare Tunnel's while connected, and the
  browser's own address. Leave
  `COLTEX_URL` out of `.env` in a development checkout: compose reads that
  file too.
- `TRUST_PROXY`: set it (`uniquelocal`, `true`) behind Caddy or Nginx, or every visitor gets the proxy's IP and one shared sign-in rate
  limit (better-auth: 3 sign-in attempts per 10 s per IP in production).
- `COLTEX_PORT`: the host port (default 3690; 3000 is the development
  server's). `coltex set-port <PORT>` sets it and recreates the server
  container; `coltex restart` alone keeps the old mapping.

Opening `http://localhost:3690` does not restrict access to the host. By
default Docker publishes the port on all host interfaces. To bind it to
loopback, set `COLTEX_BIND=127.0.0.1` in the installation's `.env` and run
`coltex start`. The installer sets this binding with `--domain`. Reverse
proxies and tunnels can still provide remote access. Disable those too if
access must be local only.

**Settings → Network** manages the built-in tunnels, displays the effective
proxy and origin settings and warns about a proxy without `TRUST_PROXY`.
Change environment settings in `.env` and apply them with `coltex start`.
The [server Dockerfile](../../apps/server/Dockerfile) pins both tunnel clients.

## Tailscale

The server image ships `tailscaled`.
Settings → Network turns it on (`app_settings` key `network`, `tailscale: true`);
the server then runs it as a child process (`src/network/daemon.ts`:
userspace networking, as the server's own user, state and socket in
`DATA_DIR/tailscale`, restarted if it exits) and drives it over its LocalAPI
(`src/network/tailscale.ts`): status, sign-in (`PATCH prefs` WantRunning and
Hostname = `TS_HOSTNAME`, then `login-interactive` for the link), logout, and
`tailscale serve` (HTTPS on 443 when the tailnet issues certificates, else
HTTP on 80, proxying to `http://127.0.0.1:3690`). tailscaled must run as the
server's user: it takes changes over its socket only from its own user (as
root it answers 403). No extra container, capability or Docker socket.

Serve forwards from loopback with the visitor's tailnet address in
X-Forwarded-For, so Fastify trusts loopback in addition to `TRUST_PROXY`
(only processes inside the server's container connect from there).

Headless servers: `docker compose exec server node src/cli.ts tailscale up`
sets the setting, signals the server (`SIGUSR2`, pid in
`DATA_DIR/cache/server.pid`), prints the sign-in link with a terminal QR
code, waits, and turns serving on; `status`, `down` (leave the tailnet),
`off`. The device keys are not in backups (a restored copy would clash with
the running device); sign in again after a restore. The compiler can't see
`DATA_DIR/tailscale` (it mounts only `projects` and `outputs`).

## Cloudflare Tunnel

The image also ships `cloudflared`,
run by the server when an admin turns it on (`src/network/cloudflare.ts`, on
`src/network/process.ts` like tailscaled). A tunnel only: Cloudflare carries
the traffic, ColTex's accounts sign people in (no Access). `quick` runs
`cloudflared tunnel --url http://127.0.0.1:3690` (a trycloudflare.com address
that changes every start); `token` runs `cloudflared tunnel run` with
`TUNNEL_TOKEN` in the environment (never argv), its hostnames configured in
the dashboard pointing at `http://localhost:3690`. The token is sealed with
the instance secret in `app_settings` and never sent back. State comes from
the metrics server on `CLOUDFLARED_METRICS` (default `127.0.0.1:20241`:
`/ready`, `/quicktunnel`) and the configuration cloudflared logs (the
hostnames). cloudflared forwards from loopback with `X-Forwarded-For` and
`X-Forwarded-Proto`, which the loopback trust covers. CLI: `cloudflare
[status | quick | token [TOKEN] | off]` (token from the argument,
`$CF_TUNNEL_TOKEN`, or typed in); it only changes the setting and signals
the server, whose cloudflared is the only one.

`Supervised` keeps exactly one process: starts and stops are queued, each
start ends the previous run and any pending restart, and a restart is only
for the launch it was made for. A process that exits on its own is started
again after 5 s, doubling up to 5 min while it keeps failing (a run of 2 min
resets it); asking again with the same settings keeps the wait. For
cloudflared, a rate-limited quick tunnel (429 / error 1015) waits from 30 s
up to 30 min. Three QUIC dial timeouts in one run (UDP blocked, or a proxy
with fake IPs such as Clash's 198.18.0.0/15) restart it with `--protocol
http2` until the server restarts, unless `TUNNEL_TRANSPORT_PROTOCOL` is set
for the server. Known errors (rate limit, edge unreachable, metrics port
taken, invalid token) are shown explained; others as cloudflared logged
them, each line once.
