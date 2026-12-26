# 项目存储

[文档目录](../README.md) · [服务器配置与故障恢复](./operations.md)

## 将项目文件存储在 S3 中

可以使用任意兼容 S3 的服务，例如 AWS S3、Cloudflare R2、Backblaze B2、MinIO、Garage 和 SeaweedFS。在 `docker-compose.yml` 旁的 `.env` 文件中为 `server` 服务配置以下变量。

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

存储桶必须事先创建好。服务器启动时会检查存储桶，无法访问时拒绝启动。

编译器不能联网。每次编译前，服务器从存储桶把项目当前的文件复制到 `DATA_DIR/projects`，只复制有变化的部分。在 S3 模式下此目录用作缓存，历史记录和编译输出仍保存在本地磁盘上。若镜像清单损坏，服务器会先把旧文件移到 `DATA_DIR/projects/.invalid-<project>-*`，再从存储桶重建副本。具体路径请查阅服务器日志。请限制该目录的访问权限，确认重建的项目正常后再回收额外占用的空间。

### 将现有实例迁移到 S3

1. 运行 `docker compose stop server` 停止服务器。
2. 添加上面的 S3 设置。
3. 执行 `docker compose run --rm server node src/cli.ts copy-storage` 复制项目。存储桶中已有的项目会被跳过，本地文件不会删除。
4. 运行 `docker compose up -d server` 启动服务器。

## 保存中断后的处理

服务器启动时会重放 `DATA_DIR/pending-saves` 中未完成的保存操作。如果文档已删除，服务器会将记录保留在 `orphan-*` 子目录中，并在日志中注明位置。记录可能包含私有源码。删除任何保留的副本前，请核实文档确已删除并检查备份。记录指向其他项目时，恢复会停止，等待调查。

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
