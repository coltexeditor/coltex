# 实例安装与日常维护

[文档目录](../README.md) · [服务器配置与故障恢复](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

运行[README 快速开始](../../../../readmes/zh-CN.md#quick-start)中的一条命令，选择语言和 TeX Live 版本，安装脚本就会把最新稳定版装到 `~/coltex`，并显示访问地址。当前代码中的功能可能比[最新发布版](https://github.com/coltexeditor/coltex/releases/latest)更新。这里介绍安装选项，以及安装后的运行、更新和故障恢复。存储、编译限制、备份和还原详见[服务器配置与故障恢复](../operations/operations.md)。

## 安装参数

在装有 Docker 的 Linux 或 macOS 上运行，至少需要 2 核 CPU 和 4 GB 内存。预构建镜像支持 x86-64 和 ARM64。在 Linux 上，安装脚本可以代为安装 Docker。安装时需要选择语言和 TeX Live 版本。

| 版本 | 下载量 | 安装后总占用 | 建议预留空间 |
| --- | --- | --- | --- |
| 标准版（默认） | 约 3 GB | 约 12 GB | 20 GB |
| 完整版 | 约 8 GB | 约 23 GB | 35 GB |

两个版本包含相同的 TeX 宏包。标准版提供常用字体，完整版另含更多 Noto CJK 字重、宏包源码和可供 AI 智能体查阅的手册。今后随时可以通过 `coltex edition full` 或 `coltex edition standard` 切换。

将选项放在 `bash -s --` 之后。例如，在脚本中选择标准版和英语，可运行以下命令。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| 选项 | 用途 |
| --- | --- |
| `--edition standard` 或 `--edition full` | 选择 TeX Live 版本 |
| `--lang LANG` | 选择安装、命令行和初始设置所用的语言。支持 `en`、`zh-CN`、`zh-TW`、`ja`、`ko`、`es`、`fr`、`de`、`pt-BR`、`it`、`ru`、`tr`、`vi` 和 `id`。 |
| `--dir PATH` | 选择安装目录 |
| `--port 3690` | 设置宿主机端口 |
| `--domain tex.example.org` | 通过 Caddy 启用 HTTPS。请将域名解析到服务器并放行 80 和 443 端口。 |
| `--tailscale` | 通过登录链接或二维码加入自己的 tailnet |
| `--cloudflare-token TOKEN` | 使用已有的 Cloudflare Tunnel。安装后也可运行 `coltex cloudflare token`，按提示输入令牌。 |
| `--cloudflare-quick` | 创建一个临时公网地址用于测试 |
| `--version TAG` | 指定发布标签，或用 `main` 跟随当前公开分支 |
| `--images REGISTRY` | 选择 `ghcr`、`aliyun` 或 ghcr.io 的镜像站。全新安装时通常会探测这两个仓库。 |
| `--build` | 在本地构建镜像 |
| `--no-start` | 准备代码与配置，暂不拉取镜像或启动服务 |
| `--repo URL` | 使用另一个仓库，例如自己的分支仓库 |

## 日常命令

安装时会在 `~/.local/bin` 中创建指向 `coltex` 的链接，方便在任意目录执行。`coltex help` 会用安装时通过 `--lang` 选择的语言列出所有命令。

| 命令 | 作用 |
| --- | --- |
| `coltex check` | 检查生效的配置、数据库登录、Valkey、服务器和编译器。不会修改设置或启动服务。 |
| `coltex recover` | 继续恢复中断的升级 |
| `coltex repair --dry-run` | 预览修复操作，不实际执行 |
| `coltex status` | 查看容器、ColTex 是否响应及访问地址 |
| `coltex version` | 查看已安装版本（或分支和提交） |
| `coltex logs [service]` | 实时查看服务器日志，或指定 `postgres`、`valkey`、`compiler` 查看相应服务的日志 |
| `coltex stop` / `coltex start` | 停止实例，或重新启动并应用 `.env` 中的更改 |
| `coltex restart` | 仅重启服务器容器，不应用 `.env` 的更改 |
| `coltex set-port <PORT>` | 修改 `.env` 中的宿主机端口，重建服务器容器并打印新地址 |
| `coltex edition [standard \| full]` | 查看或切换 TeX Live 版本 |
| `coltex help` | 列出全部命令 |

## 更新

`coltex update` 切换到最新发布版，只拉取发生变化的镜像，保留配置和数据。用 `coltex update <VERSION>` 指定版本，或用 `coltex update main` 跟随开发分支。

预检期间保持实例运行。升级前先做好[经过验证的备份](../operations/backups.md)。新版本的代码会在替换容器前检查现有数据库。检查失败时，按提示修正设置，重新运行同一条更新命令。此时安装目录可能已显示新版本。下载中断后也可以重试。

服务器能响应请求、查询 PostgreSQL、访问 Valkey 并在编译队列中检测到工作进程后，更新才算完成。如果容器已更换却启动失败，请查看 `coltex logs [service]` 并运行 `coltex check`。有待执行的迁移时，CLI 会在数据库副本上执行。决定开放新服务之前，恢复流程会尝试恢复原有安装。决定开放之后，为保留新写入的数据，恢复流程会继续完成更新。如果中途中断，请保留完整的安装目录、数据和镜像，并运行 `coltex recover`。手动升级前请先阅读[升级恢复与旧版手动安装说明](../operations/operations.md#升级现有实例)。

## 远程访问

以下功能也可在 ColTex 的 **设置 → 网络** 中使用。

| 命令 | 作用 |
| --- | --- |
| `coltex tailscale up` | 加入自己的 tailnet，显示登录链接和二维码 |
| `coltex tailscale status` / `down` / `off` | 查看状态、退出 tailnet 或关闭 Tailscale |
| `coltex cloudflare quick` | 创建临时的 trycloudflare.com 公网地址 |
| `coltex cloudflare token [TOKEN]` | 使用自己域名下的 Cloudflare Tunnel，按提示输入令牌 |
| `coltex cloudflare status` / `off` | 查看或停止隧道 |

## 账号与恢复

| 命令 | 作用 |
| --- | --- |
| `coltex reset-password <email>` | 为账号设置新密码 |
| `coltex reset-2fa <email>` | 关闭指定账号的两步验证 |
| `coltex unlock <email \| address>` | 解锁因登录失败而被锁定的账号或被封锁的地址 |
| `coltex system-admin <email>` | 将系统管理员身份移交给另一个账号 |
| `coltex cli <command…>` | 执行其他服务器命令，例如 `coltex cli restore <file>` |

## 配置、数据与重置

端口、`COLTEX_URL`、`TRUST_PROXY`、编译器限制以及[服务器配置与故障恢复](../operations/operations.md)中的其他设置保存在 `~/coltex/.env`，数据和项目保存在 `~/coltex/data`。修改 `.env` 后运行 `coltex start`，用新设置重建容器。单独执行 `coltex restart` 不会应用这些更改。若只需改端口，`coltex set-port <PORT>` 会代为完成这些操作。

在执行会删除数据的操作前，先核对[备份与恢复流程](../operations/backups.md)。`coltex reset` 删除实例数据（账号、项目和数据库）并返回初始设置，保留 `.env`。`coltex uninstall` 会移除实例、数据、镜像及安装目录，保留 Docker。两者都不会删除外部 S3 对象或 WebDAV 备份。执行前都需要输入命令名称确认。

## 故障排查

- 安装脚本下载失败时，重新运行安装命令。如果更换容器前升级下载或预检失败，请按提示修正问题，再次执行同一条 `coltex update` 命令。
- 部署开始修改系统后中断，请保留原安装现场。若已有恢复任务，等待其完成，否则运行 `coltex recover`。随后用 `coltex check` 检查。
- 启动失败时，运行 `coltex check`，再用 `coltex repair --dry-run` 预览修复操作。若检查确认 Valkey AOF 出错，请先阅读[恢复步骤](../operations/operations.md#异常关机后恢复-valkey)，再运行 `coltex repair valkey`。

安装失败时，查看 `~/coltex/install.log` 或自定义安装目录中的日志。镜像下载遇到问题时，可用 `--images ghcr` 或 `--images aliyun` 换一个仓库，镜像站详情见[预构建镜像](../../../develop/distribution.md#prebuilt-images)。对于已运行的实例，先查看 `coltex status` 和 `coltex logs [service]`，并参阅[服务器配置与故障恢复](../operations/operations.md)。

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
