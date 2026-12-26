# 网络、地址与隧道

[文档目录](../README.md) · [服务器配置与故障恢复](./operations.md)

## 地址、代理与隧道

网页、API、协作 WebSocket 和通知流共用一个端口。可以通过局域网、Tailscale、Cloudflare Tunnel 或反向代理访问，转发方式只需支持 HTTP 和 WebSocket。

- 登录允许使用实际访问服务器的地址（与请求的协议和 Host 同源），也允许 `COLTEX_URL`、`TRUSTED_ORIGINS`（逗号分隔，仅在网页由其他站点提供时需要）以及内置 Tailscale 和 Cloudflare Tunnel 的地址。因此局域网地址、Tailscale 地址和域名无需逐一列出。
- 系统会为每个可访问地址提供邀请链接和 Git 地址（`GET /api/instance`），包括已配置的 `COLTEX_URL`、内置 Tailscale 提供服务时的 tailnet 地址、已连接的 Cloudflare Tunnel 地址，以及浏览器当前使用的地址。开发目录的 `.env` 中请勿设置 `COLTEX_URL`，因为 Compose 也会读取这个文件。
- 通过 Caddy 或 Nginx 反向代理时，请设置 `TRUST_PROXY`（如 `uniquelocal` 或 `true`），否则所有访问者都会被识别为代理的 IP，共用同一登录限额。生产环境中 better-auth 的限制为每个 IP 每 10 秒尝试登录 3 次。
- `COLTEX_PORT` 是宿主机端口，默认为 3690（开发服务器为 3000）。`coltex set-port <PORT>` 会设置端口并重建服务器容器。只运行 `coltex restart` 会保留旧端口映射。

打开 `http://localhost:3690` 并不代表只有本机才能访问。Docker 默认将端口发布到宿主机的所有网络接口。若只绑定回环地址，请在安装目录的 `.env` 中设置 `COLTEX_BIND=127.0.0.1`，然后运行 `coltex start`。安装时使用 `--domain` 也会设置该绑定。反向代理和隧道仍可提供远程访问。如果只允许本机访问，请一并关闭。

在 **设置 → 网络** 中可以管理内置隧道、查看生效的代理和来源设置。使用代理却未设置 `TRUST_PROXY` 时，界面会提醒。修改 `.env` 中的环境设置后，用 `coltex start` 应用。两个隧道客户端的版本都固定在[服务器的 Dockerfile](../../../../apps/server/Dockerfile)中。

## Tailscale

服务器镜像包含 `tailscaled`。在“设置 → 网络”中开启后（`app_settings` 的 `network` 键下设置 `tailscale: true`），服务器会以自己的用户身份启动子进程（`src/network/daemon.ts`），采用用户空间网络，把状态和套接字存放在 `DATA_DIR/tailscale` 中，进程退出后自动重启。服务器通过 LocalAPI（`src/network/tailscale.ts`）查询状态、登录（用 `PATCH prefs` 设置 WantRunning 和 Hostname = `TS_HOSTNAME`，再用 `login-interactive` 获取链接）、退出登录及运行 `tailscale serve`。如果 tailnet 签发证书，就在 443 端口提供 HTTPS，否则在 80 端口提供 HTTP，均代理到 `http://127.0.0.1:3690`。tailscaled 必须与服务器使用同一个系统用户，因为它的套接字只接受来自同一用户的修改。以 root 身份运行会返回 403。无需额外的容器、系统能力或 Docker 套接字。

Serve 从回环接口转发请求，在 X-Forwarded-For 中带上访问者的 tailnet 地址。因此除了 `TRUST_PROXY` 中的设置，Fastify 还信任回环地址，只有服务器容器内的进程能从这里连接。

没有图形界面的服务器可运行 `docker compose exec server node src/cli.ts tailscale up`。它会写入设置，向服务器发送 `SIGUSR2` 信号（进程号在 `DATA_DIR/cache/server.pid` 中），在终端显示登录链接和二维码，等待登录后开启服务。其余操作包括 `status`、`down`（退出 tailnet）和 `off`。备份不含设备密钥，以免恢复的副本与运行中的设备冲突，恢复后请重新登录。编译器只挂载 `projects` 和 `outputs`，无法访问 `DATA_DIR/tailscale`。

## Cloudflare Tunnel

服务器镜像还包含 `cloudflared`，由管理员启用后交给服务器运行（`src/network/cloudflare.ts` 和 tailscaled 一样使用 `src/network/process.ts`）。Cloudflare 仅转发流量，登录使用 ColTex 账号，不使用 Cloudflare Access。`quick` 运行 `cloudflared tunnel --url http://127.0.0.1:3690`，每次启动都会获得新的 trycloudflare.com 地址。`token` 运行 `cloudflared tunnel run`，通过环境变量 `TUNNEL_TOKEN` 传入令牌，绝不放入进程参数。请在控制台配置主机名并指向 `http://localhost:3690`。令牌使用实例密钥加密，保存在 `app_settings` 中，不会回传给客户端。状态来自 `CLOUDFLARED_METRICS` 上的指标服务器（默认 `127.0.0.1:20241`，使用 `/ready` 和 `/quicktunnel`）以及 cloudflared 日志中的配置（主机名）。cloudflared 从回环地址转发请求，携带 `X-Forwarded-For` 和 `X-Forwarded-Proto`，两者均受回环信任设置覆盖。命令行用法为 `cloudflare [status | quick | token [TOKEN] | off]`。可通过参数、`$CF_TUNNEL_TOKEN` 或交互式输入提供令牌。CLI 只修改设置并通知服务器，始终只有服务器运行一份 cloudflared。

`Supervised` 保证只运行一个进程。启动和停止请求依次处理。每次启动前会结束旧进程并取消待执行的重启。每个重启任务只对原来那次启动有效。若进程自行退出，首次等待 5 秒后重启，持续失败时等待时间逐次翻倍，最长 5 分钟。稳定运行 2 分钟后计时重置。用相同设置重新请求不会缩短等待时间。cloudflared 的临时隧道受到限流（429 或错误 1015）时，等待时间从 30 秒递增到最多 30 分钟。如果同一次运行中出现三次 QUIC 连接超时，例如 UDP 被封锁，或使用了 Clash 的 198.18.0.0/15 之类的虚拟 IP，系统会以 `--protocol http2` 重启进程，直到服务器重启。服务器设置了 `TUNNEL_TRANSPORT_PROTOCOL` 时不会自动切换。界面会解释限流、边缘节点不可达、指标端口被占用、令牌无效等已知错误，其他错误按 cloudflared 日志原文显示，重复的行只显示一次。

<!-- source-sha256: 60222708c430dc5353f0c4cf76393edc1de334ac63b3c9c4f57a0a1c929d15e9 -->
