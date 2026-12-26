# 备份与恢复

[文档目录](../README.md) · [服务器配置与故障恢复](./operations.md)

## 备份

系统管理员可以在 **设置 → 存储与备份** 中设置 WebDAV 备份文件夹。可以使用 Nextcloud、ownCloud、NAS（群晖、威联通）、Apache 或 nginx WebDAV，也可以使用 `rclone serve webdav`。Nextcloud 的地址形如 `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/`，请使用应用密码。点击 **测试连接**，可验证 ColTex 能否在该目录创建和删除文件。

每份备份是一个按 UTC 时间命名的文件 `coltex-backup-<date>-<time>.zip`，包含数据库转储、各项目的文件、历史版本和 Git 桥接仓库，恢复后原有克隆仍可拉取更新。可以立即备份，也可以设为每天或每周定时备份。新备份成功后，超出保留份数的旧备份会从文件夹中删除，其他文件不受影响。

### 加密

用密码保护的备份采用 AES-256 加密，文件名以 `.zip.enc` 结尾。请单独保管密码，丢失后将无法打开备份。

| 实例密钥 | 需要保留的内容 |
| --- | --- |
| 由 ColTex 生成，备份已加密 | 备份中包含生成的密钥。请保留备份文件及其密码。 |
| 由 ColTex 生成，备份未加密 | 备份中没有密钥。若要沿用，请妥善保管原来的 `DATA_DIR/.secret`。 |
| 通过 `COLTEX_SECRET` 提供 | 无论备份是否加密，都不会包含这个值。恢复时和启动服务器时都要提供原密钥。默认的 Compose 文件不会从 `.env` 传入此值。 |

如果恢复后的服务器使用了不同的实例密钥，用户需要重新登录，AI 服务也要重新连接。对于因两步验证无法登录的用户，请先核实身份，再为每个受影响的账号分别运行 `coltex reset-2fa <email>`。此操作会移除旧验证器和恢复码。请用户到 **设置 → 账号** 重新设置两步验证并保存新恢复码。

也可以用标准工具解密备份。

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### 临时空间

本地需预留空间存放数据库转储、项目文件快照（含来自 S3 的文件）、Git 历史、Git 包和备份归档。在同一文件系统上，Git 可以共享不可变对象。服务器创建快照期间，保存操作可能需要等待。写锁释放后才会进行 Git 打包、ZIP 压缩、加密和上传。

### 从备份恢复

请恢复到全新安装的实例，使用空数据库和空数据目录。只要没人注册过账号，服务器启动过一次也没关系。若使用对象存储，目标位置也必须为空。请为加密归档的解密副本、解压文件、历史记录和 PostgreSQL 数据库预留空间。CLI 在解密后检查数据目录所在的文件系统，计入 SQL 转储、解压后的条目、Git 包和文件实际分配的空间。PostgreSQL 空间估算仅供参考，请另行检查其数据卷能否容纳表、索引和 WAL。下载项目时也会使用私有临时快照，直到下载流关闭。

如果恢复已开始修改目标却中途停止，`.restore-in-progress` 标记会阻止启动和升级。请保留备份和恢复失败的现场以便检查，换用全新的数据库、数据目录和存储目标重试。手动删除标记可能导致用户访问到不完整的数据。

1. 在新机器上安装相同或更高版本的 ColTex，配置好准备使用的存储。不要创建账号。
2. 运行 `docker compose stop server` 停止服务器。
3. 将备份文件放入 `./data/`。
4. 如果备份已加密，在 Bash 中用下面的方式读取密码。输入时不回显，也不会记入命令历史。子 shell 退出后变量随之清除。

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   若备份未加密，请省略 `-e COLTEX_BACKUP_PASSWORD` 并使用 `.zip` 文件名。CLI 会恢复数据库、项目文件、历史版本以及备份中包含的实例密钥。它会拒绝覆盖已有的项目数据。
5. 启动前对照上表核实实例密钥。执行 `docker compose up -d server` 启动服务器。若 ColTex 版本较新，启动时会执行迁移。运行 `coltex check`，验证登录、访问恢复的项目并试编译一份文档。

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
