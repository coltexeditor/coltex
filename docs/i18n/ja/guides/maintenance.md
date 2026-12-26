# インストールと日常の保守

[ドキュメント一覧](../README.md) · [サーバーの運用](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

[README のクイックスタート](../../../../readmes/ja.md#quick-start) にあるコマンド 1 つでインストールできます。言語と TeX Live のエディションを選ぶと、最新の安定版が `~/coltex` にインストールされ、アクセス先のアドレスが表示されます。この作業ツリーには[最新リリース](https://github.com/coltexeditor/coltex/releases/latest)より新しい機能が含まれている場合があります。このガイドではインストーラーでの選択項目と、その後のインスタンスの運用、更新、復旧を説明します。ストレージ、コンパイラの制限、バックアップ、復元については[サーバーの運用](../operations/operations.md)を参照してください。

## インストールオプション

Docker を利用できる Linux または macOS で、CPU 2 コア以上、メモリ 4 GB 以上の環境を用意してください。ビルド済みイメージは x86-64 と ARM64 に対応しています。Linux ではインストーラーで Docker もセットアップできます。インストーラーで言語と TeX Live のエディションを選択します。

| エディション | ダウンロード容量 | インストール後の合計サイズ | 推奨空き容量 |
| --- | --- | --- | --- |
| Standard（デフォルト） | 約 3 GB | 約 12 GB | 20 GB |
| Full | 約 8 GB | 約 23 GB | 35 GB |

どちらも同じ TeX パッケージを含みます。Standard にはよく使われるフォントが付属します。Full にはさらに Noto CJK の追加ウェイトと、AI エージェントが参照できるパッケージのソースやマニュアルが含まれます。後から `coltex edition full` または `coltex edition standard` で切り替えられます。

オプションは `bash -s --` の後に追加します。例えば、スクリプトで Standard と英語を選択するには次のように実行します。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| オプション | 用途 |
| --- | --- |
| `--edition standard` または `--edition full` | TeX Live のエディションを選択 |
| `--lang LANG` | インストール、CLI、初期設定の言語を選択。対応するコードは `en`、`zh-CN`、`zh-TW`、`ja`、`ko`、`es`、`fr`、`de`、`pt-BR`、`it`、`ru`、`tr`、`vi`、`id` です。 |
| `--dir PATH` | インストール先のディレクトリを選択 |
| `--port 3690` | ホストのポートを設定 |
| `--domain tex.example.org` | Caddy 経由の HTTPS を有効化。DNS の向き先をサーバーに設定し、80 番と 443 番のポートを開けてください。 |
| `--tailscale` | ログインリンクまたは QR コードで自分の tailnet に参加 |
| `--cloudflare-token TOKEN` | 既存の Cloudflare Tunnel を使用。インストール後に対話式で設定する場合は `coltex cloudflare token` でトークンの入力を求められます。 |
| `--cloudflare-quick` | テスト用に一時的な公開 URL を作成 |
| `--version TAG` | リリースタグを固定、または `main` で現在の公開ブランチを使用 |
| `--images REGISTRY` | `ghcr`、`aliyun`、ghcr.io のミラーから選択。通常、新規インストール時には両方のレジストリへの接続を確認します。 |
| `--build` | イメージをローカルでビルド |
| `--no-start` | イメージの取得やサービスの起動を行わずに作業ツリーと設定を準備 |
| `--repo URL` | フォークなど別のリポジトリを使用 |

## 日常の操作

インストール時に `~/.local/bin` に `coltex` のリンクが作成され、どのディレクトリからでも実行できます。`coltex help` はインストール時に `--lang` で選択した言語ですべてのコマンドを表示します。

| コマンド | 動作 |
| --- | --- |
| `coltex check` | 設定の変更やスタックの起動をせずに、有効な設定、データベースへのログイン、Valkey、サーバー、コンパイラを確認 |
| `coltex recover` | 中断したアップグレードの復旧を再開 |
| `coltex repair --dry-run` | 修復内容を適用せずにプレビュー |
| `coltex status` | コンテナ、ColTex の応答の有無、アドレスを表示 |
| `coltex version` | インストール済みのリリース（またはブランチとコミット）を表示 |
| `coltex logs [service]` | サーバーまたは `postgres`、`valkey`、`compiler` のログを追跡 |
| `coltex stop` / `coltex start` | インスタンスを停止 / `.env` の変更を適用して再度起動 |
| `coltex restart` | `.env` の変更を適用せずにサーバーコンテナのみ再起動 |
| `coltex set-port <PORT>` | `.env` のホストポートを変更し、サーバーコンテナを再作成して新しいアドレスを表示 |
| `coltex edition [standard \| full]` | TeX Live のエディションを表示または切り替え |
| `coltex help` | すべてのコマンドを表示 |

## 更新

`coltex update` は最新のリリースをチェックアウトし、変更されたイメージだけを取得します。設定とデータは保持されます。特定のリリースを指定するには `coltex update <VERSION>`、開発ブランチに追従するには `coltex update main` を使います。

事前チェック中はインスタンスを稼働させたままにしてください。アップグレード前に[検証済みのバックアップ](../operations/backups.md)を用意します。新しくチェックアウトしたバージョンがコンテナを置き換える前に既存のデータベースを検査します。失敗した場合は、報告された設定を修正し、同じ更新コマンドを再実行します。この時点で作業ツリーにはすでに新しいバージョンが表示されることがあります。ダウンロードが中断した場合も再試行できます。

サーバーが応答し、PostgreSQL にクエリを実行でき、Valkey に接続でき、コンパイルキューでワーカーを確認できると更新は完了です。コンテナの変更後に起動が失敗した場合は `coltex logs [service]` を調べ、`coltex check` を実行します。未適用のマイグレーションは CLI がデータベースのコピーに適用します。新しいサービスの提供開始を決定する前なら、復旧処理は元の環境での再開を試みます。決定後は新たな書き込みを守るため更新を最後まで進めます。中断した場合は作業ツリー、データ、イメージをそのままにして `coltex recover` を実行してください。手動でアップグレードする前に[アップグレードの復旧と旧バージョンの手動インストール](../operations/operations.md#既存の環境をアップグレードする)を参照してください。

## リモートアクセス

これらは ColTex の **設定 → ネットワーク** からも利用できます。

| コマンド | 動作 |
| --- | --- |
| `coltex tailscale up` | 自分の tailnet に参加（ログインリンクと QR コードを表示） |
| `coltex tailscale status` / `down` / `off` | 状態の表示、tailnet からの離脱、または Tailscale の無効化 |
| `coltex cloudflare quick` | 一時的な trycloudflare.com の公開アドレスを作成 |
| `coltex cloudflare token [TOKEN]` | 独自ドメインで Cloudflare Tunnel を使用（トークンの入力が必要） |
| `coltex cloudflare status` / `off` | トンネルの状態を表示またはトンネルを停止 |

## アカウントと復旧

| コマンド | 動作 |
| --- | --- |
| `coltex reset-password <email>` | アカウントに新しいパスワードを設定 |
| `coltex reset-2fa <email>` | アカウントの 2 段階認証を無効化 |
| `coltex unlock <email \| address>` | ログイン失敗でロックされたアカウントまたはアドレスのロックを解除 |
| `coltex system-admin <email>` | 別のアカウントをシステム管理者に指定 |
| `coltex cli <command…>` | `coltex cli restore <file>` など、その他のサーバー CLI コマンドを実行 |

## 設定、データ、初期化

設定は `~/coltex/.env` に保存されます（ポート、`COLTEX_URL`、`TRUST_PROXY`、コンパイラの制限、[サーバーの運用](../operations/operations.md)に記載のその他のオプション）。データとプロジェクトは `~/coltex/data` にあります。`.env` の編集後は `coltex start` を実行して、新しい設定でコンテナを再作成してください。`coltex restart` だけでは変更が適用されません。ポートの変更には `coltex set-port <PORT>` を使えば再作成まで行われます。

データを削除する操作の前に[バックアップと復元の手順](../operations/backups.md)を確認してください。`coltex reset` はインスタンスのデータ（アカウント、プロジェクト、データベース）を削除し、初期設定画面に戻します。`coltex uninstall` はインスタンス、データ、イメージ、インストール先のディレクトリを削除します（Docker は残ります）。リセットでは `.env` は残ります。どちらも外部の S3 オブジェクトや WebDAV バックアップは削除しません。実行前に確認のためコマンド名の入力を求められます。

## トラブルシューティング

- インストーラーのダウンロードが失敗したら、インストールコマンドを再実行します。コンテナが変更される前にアップグレードのダウンロードや事前チェックが失敗した場合は、報告された問題を解消してから同じ `coltex update` コマンドを再実行します。
- 変更が始まった後にデプロイが中断した場合は、元のインストール環境をそのまま残してください。実行中の復旧が終わるのを待つか `coltex recover` を実行し、その後 `coltex check` を実行します。
- 起動に失敗したら `coltex check` を実行し、`coltex repair --dry-run` で修復内容をプレビューします。Valkey の AOF エラーが確認された場合は、`coltex repair valkey` を実行する前に[復旧手順](../operations/operations.md#異常終了後に-valkey-を復旧する)を読んでください。

インストールに失敗したら `~/coltex/install.log` または指定したインストール先のログを調べます。イメージのダウンロードに問題がある場合は `--images ghcr` または `--images aliyun` で別のレジストリを試してください。ミラーの詳細は[ビルド済みイメージ](../../../develop/distribution.md#prebuilt-images)を参照してください。稼働中のインスタンスでは、まず `coltex status` と `coltex logs [service]` を実行し、[サーバーの運用](../operations/operations.md)を参照してください。

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
