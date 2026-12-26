# 專案儲存空間

[文件目錄](../README.md) · [伺服器設定與故障復原](./operations.md)

## 將專案檔案儲存在 S3 中

可以使用任意相容 S3 的服務，例如 AWS S3、Cloudflare R2、Backblaze B2、MinIO、Garage 和 SeaweedFS。在 `docker-compose.yml` 旁的 `.env` 檔案中為 `server` 服務設定以下變數。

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

儲存桶必須事先建立好。伺服器啟動時會檢查儲存桶，無法存取時拒絕啟動。

編譯器不能聯網。每次編譯前，伺服器從儲存桶把專案目前的檔案複製到 `DATA_DIR/projects`，只複製有變化的部分。在 S3 模式下此目錄用作快取，歷史紀錄和編譯輸出仍儲存在本機磁碟上。若鏡像清單損壞，伺服器會先把舊檔案移到 `DATA_DIR/projects/.invalid-<project>-*`，再從儲存桶重建副本。具體路徑請查閱伺服器記錄檔。請限制該目錄的存取權限，確認重建的專案正常後再回收額外佔用的空間。

### 將現有執行個體移轉至 S3

1. 執行 `docker compose stop server` 停止伺服器。
2. 添加上面的 S3 設定。
3. 執行 `docker compose run --rm server node src/cli.ts copy-storage` 複製專案。儲存桶中已有的專案會被跳過，本機檔案不會刪除。
4. 執行 `docker compose up -d server` 啟動伺服器。

## 儲存中斷後的處理方式

伺服器啟動時會重新執行 `DATA_DIR/pending-saves` 中未完成的儲存作業。如果文件已刪除，伺服器會將記錄保留在 `orphan-*` 子目錄中，並在記錄檔中注明位置。記錄可能包含私有原始碼。刪除任何保留的副本前，請覈實文件確已刪除並檢查備份。記錄指向其他專案時，復原會停止，等待調查。

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
