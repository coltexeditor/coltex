# Yedekleme ve geri yükleme

[Tüm belgeler](../README.md) · [Sunucu yönetimi](./operations.md)

## Yedekler

Yönetici olarak **Ayarlar → Depolama ve yedekler** bölümünde bir WebDAV klasörü belirleyin. Nextcloud, ownCloud, bir NAS (Synology, QNAP), Apache veya nginx üzerinde WebDAV ya da `rclone serve webdav` kullanabilirsiniz. Nextcloud için URL, `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` biçimindedir. Uygulama parolası kullanın. **Bağlantıyı test et** ile ColTex’in bu klasörde dosya oluşturup silebildiğini denetleyin.

Her yedek, UTC saatine göre adlandırılan tek bir `coltex-backup-<date>-<time>.zip` dosyasıdır. Veritabanı dökümünü ve her projenin dosyalarını, geçmişini ve Git köprüsü deposunu içerir. Böylece geri yüklemeden sonra mevcut klonlar pull ile değişiklikleri almaya devam edebilir. Hemen yedek alabilir veya her gün ya da her hafta belirli bir saate yedekleme planlayabilirsiniz. Başarılı bir yedeklemenin ardından saklama sayısını aşan en eski yedekler klasörden silinir. Klasördeki diğer dosyalara dokunulmaz.

### Şifreleme

Parola korumalı arşivler AES-256 ile şifrelenir ve `.zip.enc` uzantısını taşır. Parolayı ayrı bir yerde saklayın. Parola olmadan arşivi açamazsınız.

| Örneğin gizli anahtarı | Saklanması gerekenler |
| --- | --- |
| ColTex tarafından oluşturulmuş, yedek şifreli | Arşiv, oluşturulan gizli anahtarı içerir. Arşivi ve parolasını saklayın. |
| ColTex tarafından oluşturulmuş, yedek şifresiz | Arşiv gizli anahtarı içermez. Anahtarı korumanız gerekiyorsa özgün `DATA_DIR/.secret` dosyasını güvenli bir yerde saklayın. |
| `COLTEX_SECRET` ile sağlanmış | İki arşiv türü de bu değeri içermez. Özgün gizli anahtarı hem geri yükleme işlemine hem de çalışan sunucuya sağlayın. Varsayılan Compose dosyası bu değeri `.env` dosyasından aktarmaz. |

Geri yüklenen sunucunun gizli anahtarı farklıysa kullanıcılar yeniden oturum açmalı ve YZ hizmetleri yeniden bağlanmalıdır. İki adımlı doğrulama nedeniyle giriş yapamayan kullanıcıların kimliklerini doğrulayın ve etkilenen her hesap için `coltex reset-2fa <email>` çalıştırın. Böylece eski doğrulama uygulaması bağlantısı ve kurtarma kodları silinir. Kullanıcılardan **Ayarlar → Hesap** bölümünde iki adımlı doğrulamayı yeniden ayarlamalarını ve yeni kurtarma kodlarını saklamalarını isteyin.

Şifreli bir yedeği standart araçlarla aşağıdaki gibi açabilirsiniz.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Geçici alan

Veritabanı dökümü, proje dosyalarının anlık görüntüsü (S3’teki kaynaklar dâhil), Git geçmişi, Git paketleri ve arşiv için yerel diskte yer ayırın. Git aynı dosya sisteminde değiştirilemez nesneleri ortak kullanabilir. Sunucu anlık görüntüyü alırken kayıt işlemleri bekleyebilir. Git nesnelerinin paketlenmesi, ZIP sıkıştırması, şifreleme ve yükleme işlemleri yazma kilitleri kaldırıldıktan sonra yapılır.

### Geri yükleme

Boş bir veritabanı ve boş bir veri dizini olan yeni bir kuruluma geri yükleyin. Henüz kimse kayıt olmadıysa sunucu bir kez başlatılmış olabilir. Nesne depolamasında da boş bir hedef kullanın. Şifreli arşivin şifresi çözülmüş kopyası, arşivden çıkarılan dosyalar, geçmiş ve PostgreSQL veritabanı için yer ayırın. CLI şifreyi çözdükten sonra veri dizininin bulunduğu dosya sistemini denetler. SQL dökümünü, açılmış arşiv girdilerini, Git paketlerini ve dosyalara ayrılan alanı hesaba katar. PostgreSQL için verilen tahmin yalnızca yol göstericidir. Tablolar, dizinler ve WAL için PostgreSQL birimini ayrıca kontrol edin. Proje indirmelerinde de veri akışı kapanana kadar geçici ve erişimi kısıtlı bir anlık görüntü kullanılır.

Geri yükleme hedefte değişiklik yapmaya başladıktan sonra durursa `.restore-in-progress` işareti sunucunun başlatılmasını ve yükseltmeleri engeller. İnceleme için hem yedeği hem de işlemin yarıda kaldığı hedefi koruyun. Yeni bir veritabanı, veri dizini ve depolama hedefiyle yeniden deneyin. İşareti elle kaldırmak eksik verileri erişime açabilir.

1. Yeni makineye ColTex’in aynı veya daha yeni bir sürümünü, orada kullanmayı planladığınız depolama ayarlarıyla kurun. Hesap oluşturmayın.
2. `docker compose stop server` ile sunucuyu durdurun.
3. Yedek dosyasını `./data/` dizinine koyun.
4. Arşiv şifreliyse Bash’te parolayı ekranda göstermeden ve komut geçmişine kaydetmeden okuyun. Alt kabuk kapanınca değişken silinir.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Şifresiz bir arşiv için `-e COLTEX_BACKUP_PASSWORD` seçeneğini atlayın ve `.zip` uzantılı dosya adını kullanın. CLI veritabanını, proje dosyalarını, geçmişi ve varsa arşivdeki örneğe özgü gizli anahtarı geri yükler. Mevcut proje verilerinin üzerine yazmayı reddeder.
5. Sunucuyu başlatmadan önce gizli anahtarı yukarıdaki tabloya göre kontrol edin. Sunucuyu `docker compose up -d server` ile başlatın. Daha yeni bir ColTex sürümü başlatılırken kendi veritabanı geçişlerini uygular. `coltex check` çalıştırın ve oturum açmayı, geri yüklenmiş projelere erişimi ve örnek bir derlemeyi sınayın.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
