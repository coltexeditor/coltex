# 安裝與維護執行個體

[文件目錄](../README.md) · [伺服器設定與故障復原](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

執行[README 快速入門](../../../../readmes/zh-TW.md#quick-start)中的一條指令，選擇語言和 TeX Live 版本，安裝指令碼就會把最新穩定版裝到 `~/coltex`，並顯示連線位址。目前程式碼中的功能可能比[最新發行版](https://github.com/coltexeditor/coltex/releases/latest)更新。這裡介紹安裝選項，以及安裝後的執行、更新和故障復原。儲存、編譯限制、備份和還原詳見[伺服器設定與故障復原](../operations/operations.md)。

## 安裝參數

在裝有 Docker 的 Linux 或 macOS 上執行，至少需要 2 核 CPU 和 4 GB 記憶體。預建置映像檔支援 x86-64 和 ARM64。在 Linux 上，安裝指令碼可以代為安裝 Docker。安裝時需要選擇語言和 TeX Live 版本。

| 版本 | 下載量 | 安裝後總佔用 | 建議預留空間 |
| --- | --- | --- | --- |
| 標準版（預設） | 約 3 GB | 約 12 GB | 20 GB |
| 完整版 | 約 8 GB | 約 23 GB | 35 GB |

兩個版本包含相同的 TeX 巨集套件。標準版提供常用字型，完整版另含更多 Noto CJK 字重、巨集套件原始碼和可供 AI 智能體查閱的手冊。今後隨時可以透過 `coltex edition full` 或 `coltex edition standard` 切換。

將選項放在 `bash -s --` 之後。例如，在指令碼中選擇標準版和英語，可執行以下指令。

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| 選項 | 用途 |
| --- | --- |
| `--edition standard` 或 `--edition full` | 選擇 TeX Live 版本 |
| `--lang LANG` | 選擇安裝、指令列和初始設定所用的語言。支援 `en`、`zh-CN`、`zh-TW`、`ja`、`ko`、`es`、`fr`、`de`、`pt-BR`、`it`、`ru`、`tr`、`vi` 和 `id`。 |
| `--dir PATH` | 選擇安裝目錄 |
| `--port 3690` | 設定主機連接埠 |
| `--domain tex.example.org` | 透過 Caddy 啟用 HTTPS。請將網域名稱解析到伺服器並放行 80 和 443 連接埠。 |
| `--tailscale` | 透過登入連結或二維碼加入自己的 tailnet |
| `--cloudflare-token TOKEN` | 使用已有的 Cloudflare Tunnel。安裝後也可執行 `coltex cloudflare token`，按提示輸入權杖。 |
| `--cloudflare-quick` | 建立一個暫時公開網路位址用於測試 |
| `--version TAG` | 指定發行標籤，或用 `main` 跟隨目前公開分支 |
| `--images REGISTRY` | 選擇 `ghcr`、`aliyun` 或 ghcr.io 的鏡像站。全新安裝時通常會探測這兩個倉庫。 |
| `--build` | 在本機建置映像檔 |
| `--no-start` | 準備程式碼與設定，暫不提取映像檔或啟動服務 |
| `--repo URL` | 使用另一個倉庫，例如自己的分支倉庫 |

## 日常指令

安裝時會在 `~/.local/bin` 中建立指向 `coltex` 的連結，方便在任何目錄執行。`coltex help` 會用安裝時透過 `--lang` 選擇的語言列出所有指令。

| 指令 | 用途 |
| --- | --- |
| `coltex check` | 檢查套用的設定、資料庫登入、Valkey、伺服器和編譯器。不會變更設定或啟動服務。 |
| `coltex recover` | 繼續復原中斷的升級 |
| `coltex repair --dry-run` | 預覽修復操作，不實際執行 |
| `coltex status` | 檢視容器、ColTex 是否回應及連線位址 |
| `coltex version` | 檢視已安裝版本（或分支和提交） |
| `coltex logs [service]` | 即時檢視伺服器記錄檔，或指定 `postgres`、`valkey`、`compiler` 檢視相應服務的記錄檔 |
| `coltex stop` / `coltex start` | 停止執行個體，或重新啟動並套用 `.env` 中的更改 |
| `coltex restart` | 僅重新啟動伺服器容器，不套用 `.env` 的更改 |
| `coltex set-port <PORT>` | 變更 `.env` 中的主機連接埠，重建伺服器容器並打印新位址 |
| `coltex edition [standard \| full]` | 檢視或切換 TeX Live 版本 |
| `coltex help` | 列出全部指令 |

## 更新

`coltex update` 切換到最新發行版，只提取發生變化的映像檔，保留設定和資料。用 `coltex update <VERSION>` 指定版本，或用 `coltex update main` 跟隨開發分支。

預檢期間保持執行個體執行。升級前先做好[經過驗證的備份](../operations/backups.md)。新版本的程式碼會在替換容器前檢查現有資料庫。檢查失敗時，按提示修正設定，重新執行同一條更新指令。此時安裝目錄可能已顯示新版本。下載中斷後也可以再試一次。

伺服器能回應請求、查詢 PostgreSQL、存取 Valkey 並在編譯佇列中檢測到背景工作程序後，更新才算完成。如果容器已更換卻啟動失敗，請檢視 `coltex logs [service]` 並執行 `coltex check`。有待執行的移轉時，CLI 會在資料庫副本上執行。決定開放新服務之前，復原程序會嘗試復原原有安裝。決定開放之後，為保留新寫入的資料，復原程序會繼續完成更新。如果中途中斷，請保留完整的安裝目錄、資料和映像檔，並執行 `coltex recover`。手動升級前請先閱讀[升級復原與舊版手動安裝說明](../operations/operations.md#升級現有執行個體)。

## 遠端存取

以下功能也可在 ColTex 的 **設定 → 網路** 中使用。

| 指令 | 用途 |
| --- | --- |
| `coltex tailscale up` | 加入自己的 tailnet，顯示登入連結和二維碼 |
| `coltex tailscale status` / `down` / `off` | 檢視狀態、結束 tailnet 或關閉 Tailscale |
| `coltex cloudflare quick` | 建立暫時的 trycloudflare.com 公開網路位址 |
| `coltex cloudflare token [TOKEN]` | 使用自己網域名稱下的 Cloudflare Tunnel，按提示輸入權杖 |
| `coltex cloudflare status` / `off` | 檢視或停止通道 |

## 帳號與復原

| 指令 | 用途 |
| --- | --- |
| `coltex reset-password <email>` | 為帳號設定新密碼 |
| `coltex reset-2fa <email>` | 關閉指定帳號的兩步驟驗證 |
| `coltex unlock <email \| address>` | 解鎖因登入失敗而被鎖定的帳號或被封鎖的位址 |
| `coltex system-admin <email>` | 將系統管理員身分移交給另一個帳號 |
| `coltex cli <command…>` | 執行其他伺服器指令，例如 `coltex cli restore <file>` |

## 設定、資料與重設

連接埠、`COLTEX_URL`、`TRUST_PROXY`、編譯器限制以及[伺服器設定與故障復原](../operations/operations.md)中的其他設定儲存在 `~/coltex/.env`，資料和專案儲存在 `~/coltex/data`。變更 `.env` 後執行 `coltex start`，用新設定重建容器。單獨執行 `coltex restart` 不會套用這些更改。若只需改連接埠，`coltex set-port <PORT>` 會代為完成這些操作。

在執行會刪除資料的操作前，先核對[備份與還原流程](../operations/backups.md)。`coltex reset` 刪除執行個體資料（帳號、專案和資料庫）並返回初始設定，保留 `.env`。`coltex uninstall` 會移除執行個體、資料、映像檔及安裝目錄，保留 Docker。兩者都不會刪除外部 S3 物件或 WebDAV 備份。執行前都需要輸入指令名稱確認。

## 疑難排解

- 安裝指令碼下載失敗時，重新執行安裝指令。如果更換容器前升級下載或預檢失敗，請按提示修正問題，再次執行同一條 `coltex update` 指令。
- 部署開始變更系統後中斷，請保留原安裝環境。若已有復原工作，等待其完成，否則執行 `coltex recover`。隨後用 `coltex check` 檢查。
- 啟動失敗時，執行 `coltex check`，再用 `coltex repair --dry-run` 預覽修復操作。若檢查確認 Valkey AOF 出錯，請先閱讀[復原步驟](../operations/operations.md#異常關機後復原-valkey)，再執行 `coltex repair valkey`。

安裝失敗時，檢視 `~/coltex/install.log` 或自訂安裝目錄中的記錄檔。映像檔下載遇到問題時，可用 `--images ghcr` 或 `--images aliyun` 換一個倉庫，鏡像站詳情見[預先建置的映像檔](../../../develop/distribution.md#prebuilt-images)。對於已執行的執行個體，先檢視 `coltex status` 和 `coltex logs [service]`，並參閱[伺服器設定與故障復原](../operations/operations.md)。

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
