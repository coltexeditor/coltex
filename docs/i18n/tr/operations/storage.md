# Proje depolama

[Tüm belgeler](../README.md) · [Sunucu yönetimi](./operations.md)

## Proje dosyalarını S3’te saklama

AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage ve SeaweedFS dâhil S3 uyumlu her hizmeti kullanabilirsiniz. `server` hizmeti için `docker-compose.yml` ile aynı dizindeki `.env` dosyasına aşağıdaki ayarları ekleyin.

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

Sunucu başlatılırken kovayı denetler. Kovaya erişemiyorsa başlatma işlemi durur. Kovayı önceden oluşturmanız gerekir.

Derleyicinin internet erişimi olmadığından sunucu her derlemeden önce projenin güncel dosyalarını kovadan `DATA_DIR/projects` dizinine kopyalar. Yalnızca değişen dosyalar aktarılır. S3 modunda bu dizin önbellek görevi görür. Geçmiş ve derleme çıktısı yerel diskte kalır. Yerel aynanın dosya listesi bozulmuşsa sunucu aynayı kovadan yeniden oluşturmadan önce eski dosyaları `DATA_DIR/projects/.invalid-<project>-*` dizinine taşır. Tam yol için sunucu günlüğünü kontrol edin. Dizine erişimi kısıtlayın ve ek disk alanını geri kazanmadan önce yeniden oluşturulan projeyi doğrulayın.

### Mevcut kurulumu S3’e taşıma

1. `docker compose stop server` ile sunucuyu durdurun.
2. Yukarıdaki S3 ayarlarını ekleyin.
3. `docker compose run --rm server node src/cli.ts copy-storage` ile projeleri kopyalayın. Kovada zaten bulunan projeler atlanır ve yerel dosyalar silinmez.
4. `docker compose up -d server` ile sunucuyu başlatın.

## Kesintiye uğrayan kayıt işlemleri

Sunucu başlatıldığında `DATA_DIR/pending-saves` dizinindeki bekleyen kayıt işlemlerini yeniden uygular. Belge zaten silinmişse kaydı `orphan-*` adlı bir alt dizinde korur ve konumunu günlüğe yazar. Bu kayıtlar özel kaynak metinleri içerebilir. Saklanan bir kopyayı kaldırmadan önce belgenin silinmiş olduğunu ve yedeğinizi kontrol edin. Başka bir projeyi gösteren kayıt varsa kurtarma işlemi inceleme için durur.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
