# 備份與還原

[文件目錄](../README.md) · [伺服器設定與故障復原](./operations.md)

## 備份

系統管理員可以在 **設定 → 儲存空間與備份** 中設定 WebDAV 備份資料夾。可以使用 Nextcloud、ownCloud、NAS（群暉、威聯通）、Apache 或 nginx WebDAV，也可以使用 `rclone serve webdav`。Nextcloud 的位址形如 `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/`，請使用應用程式密碼。按一下 **測試連線**，可驗證 ColTex 能否在該目錄建立和刪除檔案。

每份備份是一個按 UTC 時間命名的檔案 `coltex-backup-<date>-<time>.zip`，包含資料庫傾印檔、各專案的檔案、歷史版本和 Git 橋接倉庫，還原後原有複製仍可提取更新。可以立即備份，也可以設為每天或每週排程備份。新備份成功後，超出保留份數的舊備份會從資料夾中刪除，其他檔案不受影響。

### 加密

用密碼保護的備份採用 AES-256 加密，檔名以 `.zip.enc` 結尾。請單獨保管密碼，遺失後將無法開啟備份。

| 執行個體金鑰 | 需要保留的內容 |
| --- | --- |
| 由 ColTex 產生，備份已加密 | 備份中包含產生的金鑰。請保留備份檔案及其密碼。 |
| 由 ColTex 產生，備份未加密 | 備份中沒有金鑰。若要沿用，請妥善保管原來的 `DATA_DIR/.secret`。 |
| 透過 `COLTEX_SECRET` 提供 | 無論備份是否加密，都不會包含這個值。還原時和啟動伺服器時都要提供原金鑰。預設的 Compose 檔案不會從 `.env` 傳入此值。 |

如果還原後的伺服器使用了不同的執行個體金鑰，使用者需要重新登入，AI 服務也要重新連線。對於因兩步驟驗證無法登入的使用者，請先覈實身分，再為每個受影響的帳號分別執行 `coltex reset-2fa <email>`。此操作會移除舊驗證器和復原碼。請使用者到 **設定 → 帳號** 重新設定兩步驟驗證並儲存新復原碼。

也可以用標準工具解密備份。

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### 暫存空間

本機需預留空間存放資料庫傾印檔、專案檔案快照（含來自 S3 的檔案）、Git 歷史、Git 包和備份封存檔。在同一檔案系統上，Git 可以共用不可變物件。伺服器建立快照期間，儲存作業可能需要等待。寫鎖釋放後才會進行 Git 打包、ZIP 壓縮、加密和上傳。

### 從備份還原

請還原到全新安裝的執行個體，使用空資料庫和空資料目錄。只要沒人註冊過帳號，伺服器啟動過一次也沒關係。若使用物件儲存，目標位置也必須為空。請為加密封存檔的解密副本、解壓縮檔案、歷史紀錄和 PostgreSQL 資料庫預留空間。CLI 在解密後檢查資料目錄所在的檔案系統，計入 SQL 轉儲、解壓縮後的條目、Git 包和檔案實際配置的空間。PostgreSQL 空間估算僅供參考，請另行檢查其資料磁碟區能否容納表、索引和 WAL。下載專案時也會使用私有暫時快照，直到下載流關閉。

如果還原作業已開始變更目標卻中途停止，`.restore-in-progress` 標記會阻止啟動和升級。請保留備份和還原失敗的現場以便檢查，換用全新的資料庫、資料目錄和儲存目標再試一次。手動刪除標記可能導致使用者存取到不完整的資料。

1. 在新機器上安裝相同或更高版本的 ColTex，設定好準備使用的儲存。不要建立帳號。
2. 執行 `docker compose stop server` 停止伺服器。
3. 將備份檔案放入 `./data/`。
4. 如果備份已加密，在 Bash 中用下面的方式讀取密碼。輸入時不回顯，也不會記入指令歷史。子 shell 結束後變數隨之清除。

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   若備份未加密，請省略 `-e COLTEX_BACKUP_PASSWORD` 並使用 `.zip` 檔名。CLI 會復原資料庫、專案檔案、歷史版本以及備份中包含的執行個體金鑰。它會拒絕覆蓋已有的專案資料。
5. 啟動前對照上表覈實執行個體金鑰。執行 `docker compose up -d server` 啟動伺服器。若 ColTex 版本較新，啟動時會執行移轉。執行 `coltex check`，驗證登入、存取還原後的專案並試編譯一份文件。

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
