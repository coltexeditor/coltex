# ネットワーク、アドレス、トンネル

[ドキュメント一覧](../README.md) · [サーバーの運用](./operations.md)

## アドレス、プロキシ、トンネル

ページ、API、共同編集用 WebSocket、通知ストリームはすべて同じポートで提供されます。LAN、Tailscale、Cloudflare Tunnel、リバースプロキシなど、HTTP と WebSocket を転送できる方法ならどれでも使用できます。

- ログインでは、サーバーへのアクセスに使ったアドレス（リクエストのスキームと Host が同じ、つまり同一オリジン）、`COLTEX_URL`、`TRUSTED_ORIGINS`（カンマ区切り。別の場所から配信するページ用）、内蔵の Tailscale と Cloudflare Tunnel のアドレスへのリクエストを受け付けます。そのため LAN、Tailscale、ドメインのアドレスは列挙しなくても使えます。
- 招待用と Git 用のリンクはアドレスごとに提供されます（`GET /api/instance`）。対象は設定済みの `COLTEX_URL`、内蔵の Tailscale が ColTex を配信している間の tailnet アドレス、接続中の Cloudflare Tunnel のアドレス、ブラウザーが使っているアドレスです。開発用の作業ツリーでは、Compose も `.env` を読み込むため、このファイルに `COLTEX_URL` を記載しないでください。
- Caddy や Nginx の背後で運用する場合は `TRUST_PROXY` を設定します（`uniquelocal`、`true`）。未設定だと全ユーザーがプロキシの IP として扱われ、同じログイン回数制限を共有します（本番の better-auth では 1 IP あたり 10 秒間に 3 回）。
- `COLTEX_PORT` はホストのポートです（デフォルトは 3690。3000 は開発サーバー用）。`coltex set-port <PORT>` はポートを設定してサーバーコンテナを再作成します。`coltex restart` だけでは古いマッピングが残ります。

`http://localhost:3690` を開いても、アクセス元がホストに限定されるわけではありません。デフォルトでは Docker はホストのすべてのインターフェースにポートを公開します。ループバックにバインドするには、インストール先の `.env` で `COLTEX_BIND=127.0.0.1` を設定し、`coltex start` を実行してください。インストーラーは `--domain` を指定するとこの設定を行います。リバースプロキシやトンネル経由のリモートアクセスは引き続き可能です。ローカルのみに制限する場合は、これらも無効にします。

**設定 → ネットワーク** では内蔵トンネルを管理し、有効なプロキシとオリジンの設定を確認できます。プロキシで `TRUST_PROXY` が未設定だと警告が表示されます。環境設定は `.env` で変更し、`coltex start` で適用します。両トンネルクライアントのバージョンは[サーバーの Dockerfile](../../../../apps/server/Dockerfile)で固定されています。

## Tailscale

サーバーイメージには `tailscaled` が含まれます。「設定 → ネットワーク」で有効にすると（`app_settings` のキー `network` に `tailscale: true`）、サーバーはこれを子プロセスとして実行します（`src/network/daemon.ts`）。サーバーと同じユーザーでユーザー空間ネットワークを使い、状態とソケットを `DATA_DIR/tailscale` に置き、終了すると再起動します。サーバーは LocalAPI（`src/network/tailscale.ts`）を通じて、状態の確認、ログイン（`PATCH prefs` で WantRunning と Hostname = `TS_HOSTNAME` を設定し、`login-interactive` でリンクを取得）、ログアウト、`tailscale serve` を制御します。tailnet が証明書を発行する場合は 443 番の HTTPS、それ以外は 80 番の HTTP を使い、`http://127.0.0.1:3690` に転送します。tailscaled はソケット経由の変更を自身と同じユーザーからしか受け付けないため、サーバーと同じユーザーで実行する必要があります（root で実行すると 403 を返します）。追加のコンテナ、ケーパビリティ、Docker ソケットは不要です。

Serve はアクセス元の tailnet アドレスを X-Forwarded-For に入れてループバックから転送します。そのため Fastify は `TRUST_PROXY` に加えてループバックも信頼します（ここから接続できるのはサーバーコンテナ内のプロセスだけです）。

画面のないサーバーでは、`docker compose exec server node src/cli.ts tailscale up` が設定を変更し、サーバーにシグナルを送り（`SIGUSR2`、PID は `DATA_DIR/cache/server.pid`）、端末にログインリンクと QR コードを表示します。ログインを待ってから配信を開始します。`status`、`down`（tailnet からの離脱）、`off` も使えます。デバイス鍵は、復元すると稼働中のデバイスと競合するためバックアップには含まれません。復元後は再度ログインします。コンパイラがマウントするのは `projects` と `outputs` のみで、`DATA_DIR/tailscale` は見えません。

## Cloudflare Tunnel

イメージには `cloudflared` も含まれ、管理者が有効にするとサーバーが実行します（`src/network/cloudflare.ts`。tailscaled と同様に `src/network/process.ts` を使用）。Cloudflare が担うのはトンネルによる通信の転送のみで、ログインには ColTex のアカウントを使います（Access は使用しません）。`quick` は `cloudflared tunnel --url http://127.0.0.1:3690` を実行します（起動ごとに変わる trycloudflare.com アドレス）。`token` は `TUNNEL_TOKEN` を環境変数で渡し（argv には入れません）、`cloudflared tunnel run` を実行します。ダッシュボードでホスト名の転送先を `http://localhost:3690` に設定します。トークンはインスタンスのシークレットで暗号化して `app_settings` に保存し、クライアントには返しません。状態は `CLOUDFLARED_METRICS` のメトリクスサーバー（デフォルトは `127.0.0.1:20241`。`/ready` と `/quicktunnel` を使用）と、cloudflared がログに出力する設定（ホスト名）から取得します。cloudflared は `X-Forwarded-For` と `X-Forwarded-Proto` を付けてループバックから転送するため、ループバックへの信頼設定が適用されます。CLI の `cloudflare [status | quick | token [TOKEN] | off]` は引数、`$CF_TUNNEL_TOKEN`、または手入力からトークンを受け取り、設定の変更とサーバーへのシグナル送信のみを行います。cloudflared を実行するのはサーバーだけです。

`Supervised` はプロセスを 1 つだけ維持します。起動と停止はキューで順に処理され、起動のたびに前の実行を終了して保留中の再起動を取り消します。再起動は予約時の起動にだけ適用されます。プロセスが自ら終了すると 5 秒後に再起動し、失敗が続く間は待ち時間を最大 5 分まで倍増します（2 分間稼働するとリセット）。同じ設定で再要求しても待ち時間は変わりません。cloudflared のクイックトンネルがレート制限を受けると（429 / エラー 1015）、30 秒から最大 30 分まで待ちます。1 回の実行中に QUIC 接続が 3 回タイムアウトした場合（UDP が遮断されている、Clash の 198.18.0.0/15 のような仮想 IP を使うプロキシがあるなど）、サーバーに `TUNNEL_TRANSPORT_PROTOCOL` が設定されていなければ `--protocol http2` で再起動し、サーバーの再起動までその設定を使います。既知のエラー（レート制限、エッジに接続できない、メトリクス用ポートが使用中、無効なトークン）には説明を添え、それ以外は cloudflared のログを各行 1 回ずつそのまま表示します。

<!-- source-sha256: 60222708c430dc5353f0c4cf76393edc1de334ac63b3c9c4f57a0a1c929d15e9 -->
