# 網路、位址與通道

[文件目錄](../README.md) · [伺服器設定與故障復原](./operations.md)

## 位址、代理伺服器與通道

網頁、API、協作 WebSocket 和通知流共用一個連接埠。可以透過區域網路、Tailscale、Cloudflare Tunnel 或反向代理存取，轉發方式只需支援 HTTP 和 WebSocket。

- 登入允許使用實際存取伺服器的位址（與請求的協議和 Host 同源），也允許 `COLTEX_URL`、`TRUSTED_ORIGINS`（逗號分隔，僅在網頁由其他站點提供時需要）以及內建 Tailscale 和 Cloudflare Tunnel 的位址。因此區域網路位址、Tailscale 位址和網域名稱不需逐一列出。
- 系統會為每個可連線位址提供邀請連結和 Git 位址（`GET /api/instance`），包括已設定的 `COLTEX_URL`、內建 Tailscale 提供服務時的 tailnet 位址、已連線的 Cloudflare Tunnel 位址，以及瀏覽器目前使用的位址。開發目錄的 `.env` 中請勿設定 `COLTEX_URL`，因為 Compose 也會讀取這個檔案。
- 透過 Caddy 或 Nginx 反向代理時，請設定 `TRUST_PROXY`（如 `uniquelocal` 或 `true`），否則所有存取者都會被識別為代理的 IP，共用同一登入限額。生產環境中 better-auth 的限制為每個 IP 每 10 秒嘗試登入 3 次。
- `COLTEX_PORT` 是主機連接埠，預設為 3690（開發伺服器為 3000）。`coltex set-port <PORT>` 會設定連接埠並重建伺服器容器。只執行 `coltex restart` 會保留舊連接埠映射。

開啟 `http://localhost:3690` 並不代表只有本機才能存取。Docker 預設將連接埠發布到主機的所有網路介面。若只綁定迴路位址，請在安裝目錄的 `.env` 中設定 `COLTEX_BIND=127.0.0.1`，然後執行 `coltex start`。安裝時使用 `--domain` 也會設定該綁定。反向代理和通道仍可提供遠端存取。如果只允許本機存取，請一並關閉。

在 **設定 → 網路** 中可以管理內建通道、檢視套用的代理和來源設定。使用代理卻未設定 `TRUST_PROXY` 時，介面會提醒。變更 `.env` 中的環境設定後，用 `coltex start` 套用。兩個通道用戶端的版本都固定在[伺服器的 Dockerfile](../../../../apps/server/Dockerfile)中。

## Tailscale

伺服器映像檔包含 `tailscaled`。在“設定 → 網路”中開啟後（`app_settings` 的 `network` 鍵下設定 `tailscale: true`），伺服器會以自己的使用者身分啟動子程序（`src/network/daemon.ts`），採用使用者空間網路，把狀態和通訊端存放在 `DATA_DIR/tailscale` 中，程序結束後自動重新啟動。伺服器透過 LocalAPI（`src/network/tailscale.ts`）查詢狀態、登入（用 `PATCH prefs` 設定 WantRunning 和 Hostname = `TS_HOSTNAME`，再用 `login-interactive` 獲取連結）、登出及執行 `tailscale serve`。如果 tailnet 簽發憑證，就在 443 連接埠提供 HTTPS，否則在 80 連接埠提供 HTTP，均代理到 `http://127.0.0.1:3690`。tailscaled 必須與伺服器使用同一個系統使用者，因為它的通訊端只接受來自同一使用者的變更。以 root 身分執行會返回 403。不需額外的容器、系統權限或 Docker 通訊端。

Serve 從迴路接口轉發請求，在 X-Forwarded-For 中帶上存取者的 tailnet 位址。因此除了 `TRUST_PROXY` 中的設定，Fastify 還信任迴路位址，只有伺服器容器內的程序能從這裡連線。

沒有圖形介面的伺服器可執行 `docker compose exec server node src/cli.ts tailscale up`。它會寫入設定，向伺服器發送 `SIGUSR2` 信號（程序識別碼在 `DATA_DIR/cache/server.pid` 中），在終端機顯示登入連結和二維碼，等待登入後開啟服務。其餘操作包括 `status`、`down`（結束 tailnet）和 `off`。備份不含設備金鑰，以免復原的副本與執行中的設備衝突，還原後請重新登入。編譯器只掛載 `projects` 和 `outputs`，無法存取 `DATA_DIR/tailscale`。

## Cloudflare Tunnel

伺服器映像檔還包含 `cloudflared`，由管理員啟用後交給伺服器執行（`src/network/cloudflare.ts` 和 tailscaled 一樣使用 `src/network/process.ts`）。Cloudflare 僅轉發流量，登入使用 ColTex 帳號，不使用 Cloudflare Access。`quick` 執行 `cloudflared tunnel --url http://127.0.0.1:3690`，每次啟動都會獲得新的 trycloudflare.com 位址。`token` 執行 `cloudflared tunnel run`，透過環境變數 `TUNNEL_TOKEN` 傳入權杖，絕不放入程序參數。請在控制台設定主機名稱並指向 `http://localhost:3690`。權杖使用執行個體金鑰加密，儲存在 `app_settings` 中，不會回傳給用戶端。狀態來自 `CLOUDFLARED_METRICS` 上的指標伺服器（預設 `127.0.0.1:20241`，使用 `/ready` 和 `/quicktunnel`）以及 cloudflared 記錄檔中的設定（主機名稱）。cloudflared 從迴路位址轉發請求，攜帶 `X-Forwarded-For` 和 `X-Forwarded-Proto`，兩者均受迴路信任設定覆蓋。指令列用法為 `cloudflare [status | quick | token [TOKEN] | off]`。可透過參數、`$CF_TUNNEL_TOKEN` 或交互式輸入提供權杖。CLI 只變更設定並通知伺服器，始終只有伺服器執行一份 cloudflared。

`Supervised` 保證只執行一個程序。啟動和停止請求依序處理。每次啟動前會結束舊程序並取消待執行的重新啟動。每個重新啟動工作只對原來那次啟動有效。若程序自行結束，首次等待 5 秒後重新啟動，持續失敗時等待時間逐次翻倍，最長 5 分鐘。穩定執行 2 分鐘後計時重設。用相同設定重新請求不會縮短等待時間。cloudflared 的暫時通道受到流量限制（429 或錯誤 1015）時，等待時間從 30 秒遞增到最多 30 分鐘。如果同一次執行中出現三次 QUIC 連線超時，例如 UDP 被封鎖，或使用了 Clash 的 198.18.0.0/15 之類的虛擬 IP，系統會以 `--protocol http2` 重新啟動程序，直到伺服器重新啟動。伺服器設定了 `TUNNEL_TRANSPORT_PROTOCOL` 時不會自動切換。介面會解釋流量限制、邊緣節點不可達、指標連接埠被佔用、權杖無效等已知錯誤，其他錯誤按 cloudflared 記錄檔原文顯示，重復的行只顯示一次。

<!-- source-sha256: 60222708c430dc5353f0c4cf76393edc1de334ac63b3c9c4f57a0a1c929d15e9 -->
