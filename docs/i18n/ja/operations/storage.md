# プロジェクトのストレージ

[ドキュメント一覧](../README.md) · [サーバーの運用](./operations.md)

## プロジェクトファイルを S3 に保存する

AWS S3、Cloudflare R2、Backblaze B2、MinIO、Garage、SeaweedFS など、S3 互換サービスならどれでも使用できます。`server` サービスに次の設定を指定してください（`docker-compose.yml` と同じディレクトリの `.env`）。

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

サーバーは起動時にバケットを確認し、アクセスできないと起動しません。バケットは事前に作成しておく必要があります。

コンパイラはインターネットに接続できないため、ビルドのたびにサーバーがバケットから `DATA_DIR/projects` にプロジェクトの最新ファイルのうち変更分だけをコピーします。S3 モードではこのディレクトリはキャッシュとして機能し、履歴とビルド出力はローカルディスクに残ります。ミラーのファイル一覧が破損している場合は、古いファイルを `DATA_DIR/projects/.invalid-<project>-*` に移してからバケットをもとに再構築します。正確なパスはサーバーログで確認してください。このディレクトリは非公開に保ち、再構築したプロジェクトを検証してから余分な領域を解放してください。

### 既存の環境を S3 に移行する

1. `docker compose stop server` でサーバーを停止します。
2. 上記の S3 設定を追加します。
3. `docker compose run --rm server node src/cli.ts copy-storage` でプロジェクトをコピーします。すでにバケットにあるプロジェクトはスキップされ、ローカルファイルは削除されません。
4. `docker compose up -d server` でサーバーを起動します。

## 保存が中断された場合

サーバーは起動時に `DATA_DIR/pending-saves` から未完了の保存処理を再実行します。文書がすでに削除されていた場合、レコードを `orphan-*` サブディレクトリに保管して、その場所をログに記録します。これらのレコードには非公開のソーステキストが含まれる場合があります。保管されたコピーを削除する前に、文書の削除とバックアップを確認してください。別のプロジェクトを指すレコードがあると、調査のため復旧が停止します。

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
