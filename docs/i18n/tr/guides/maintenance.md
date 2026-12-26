# Kurulum ve bakım

[Tüm belgeler](../README.md) · [Sunucu yönetimi](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Kurulum için [README’de hızlı başlangıç](../../../../readmes/tr.md#quick-start) bölümündeki tek komut yeterlidir. Kurulum aracı dili ve TeX Live sürümünü sorar, en yeni kararlı sürümü `~/coltex` dizinine kurar ve açabileceğiniz adresleri gösterir. Bu çalışma kopyasında [en son sürüm](https://github.com/coltexeditor/coltex/releases/latest) ile henüz sunulmayan özellikler bulunabilir. Bu kılavuz kurulum aracının sorularını ve kurulumdan sonra örneğin nasıl çalıştırılacağını, güncelleneceğini ve kurtarılacağını açıklar. Depolama, derleyici sınırları, yedekleme ve geri yükleme için [Sunucu yönetimi](../operations/operations.md) bölümüne bakın.

## Kurulum seçenekleri

Docker kurulu, en az iki CPU çekirdeği ve 4 GB belleği olan bir Linux veya macOS sistemi kullanın. Önceden oluşturulmuş imajlar x86-64 ve ARM64 mimarilerini destekler. Linux’ta kurulum aracı Docker’ı da kurabilir. Sizden dil ve TeX Live sürümü seçmenizi ister.

| Sürüm | İndirme boyutu | Kurulum sonrası toplam boyut | Önerilen boş alan |
| --- | --- | --- | --- |
| Standard (varsayılan) | Yaklaşık 3 GB | Yaklaşık 12 GB | 20 GB |
| Full | Yaklaşık 8 GB | Yaklaşık 23 GB | 35 GB |

İki sürüm de aynı TeX paketlerini içerir. Standard, yaygın yazı tipleriyle gelir. Full bunlara ek olarak Noto CJK’nin farklı kalınlıklarını, paket kaynaklarını ve YZ ajanının başvurabileceği kılavuzları içerir. Daha sonra `coltex edition full` veya `coltex edition standard` ile sürüm değiştirebilirsiniz.

Seçenekleri `bash -s --` ifadesinden sonra ekleyin. Örneğin bir betikte Standard sürümünü ve İngilizceyi seçmek için aşağıdaki komutu çalıştırın.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Seçenek | Amaç |
| --- | --- |
| `--edition standard` veya `--edition full` | TeX Live sürümünü seçer |
| `--lang LANG` | Kurulum, CLI ve ilk yapılandırma için dili seçer. Desteklenen kodlar `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` ve `id` şeklindedir. |
| `--dir PATH` | Kurulum dizinini seçer |
| `--port 3690` | Ana makinenin bağlantı noktasını belirler |
| `--domain tex.example.org` | Caddy üzerinden HTTPS’yi etkinleştirir. DNS kaydını sunucuya yönlendirin ve 80 ile 443 numaralı bağlantı noktalarını açın. |
| `--tailscale` | Oturum açma bağlantısı veya QR koduyla tailnet’inize katılır |
| `--cloudflare-token TOKEN` | Mevcut bir Cloudflare Tunnel kullanır. Kurulumdan sonra etkileşimli yapılandırma için `coltex cloudflare token` komutu belirteci sorar. |
| `--cloudflare-quick` | Test için geçici ve herkese açık bir URL oluşturur |
| `--version TAG` | Bir sürüm etiketini sabitler veya `main` ile herkese açık güncel dalı kullanır |
| `--images REGISTRY` | `ghcr`, `aliyun` veya bir ghcr.io aynası seçer. Yeni kurulumda normalde her iki imaj kayıt deposu da sınanır. |
| `--build` | İmajları yerel olarak oluşturur |
| `--no-start` | İmajları indirmeden veya hizmetleri başlatmadan çalışma kopyasını ve yapılandırmayı hazırlar |
| `--repo URL` | Başka bir depo, örneğin bir çatal (fork) kullanır |

## Günlük komutlar

Kurulum sırasında `~/.local/bin` dizininde `coltex` için bir bağlantı oluşturulur. Böylece komut her dizinden çalışır. `coltex help`, tüm komutları kurulum sırasında `--lang` ile seçtiğiniz dilde listeler.

| Komut | İşlev |
| --- | --- |
| `coltex check` | Ayarları değiştirmeden veya hizmetleri başlatmadan geçerli yapılandırmayı, veritabanına girişi, Valkey’i, sunucuyu ve derleyiciyi denetler |
| `coltex recover` | Kesilen bir yükseltmenin kurtarma işlemine devam eder |
| `coltex repair --dry-run` | Onarımları uygulamadan önce yapılacakları gösterir |
| `coltex status` | Konteynerleri, ColTex adresini ve ColTex’in yanıt verip vermediğini gösterir |
| `coltex version` | Kurulu sürümü veya dal ve commit bilgilerini gösterir |
| `coltex logs [service]` | Sunucu günlüğünü veya `postgres`, `valkey` ya da `compiler` günlüklerinden birini canlı izler |
| `coltex stop` / `coltex start` | Örneği durdurur / `.env` dosyasındaki değişiklikleri uygulayarak yeniden başlatır |
| `coltex restart` | `.env` değişikliklerini uygulamadan yalnızca sunucu konteynerini yeniden başlatır |
| `coltex set-port <PORT>` | `.env` dosyasında ana makinenin bağlantı noktasını değiştirir, sunucu konteynerini yeniden oluşturur ve yeni adresi gösterir |
| `coltex edition [standard \| full]` | TeX Live sürümünü gösterir veya değiştirir |
| `coltex help` | Tüm komutları gösterir |

## Güncellemeler

`coltex update` çalışma kopyasını en yeni sürüme geçirir ve yalnızca değişen imajları indirir. Yapılandırma ve veriler korunur. `coltex update <VERSION>` belirli bir sürümü hedefler, `coltex update main` ise geliştirme dalını izler.

Ön denetim boyunca örneği çalışır durumda tutun. Yükseltmeden önce [doğrulanmış bir yedek](../operations/backups.md) alın. Yeni çalışma kopyası konteynerleri değiştirmeden önce mevcut veritabanını denetler. Denetim başarısız olursa bildirilen ayarı düzeltip aynı güncelleme komutunu yeniden çalıştırın. Çalışma kopyası bu aşamada zaten yeni sürümü gösteriyor olabilir. Kesilen bir indirmeyi de yeniden deneyebilirsiniz.

Sunucu yanıt verdiğinde, PostgreSQL’i sorgulayabildiğinde, Valkey’e erişebildiğinde ve derleme kuyruğunda bir işçi süreç gördüğünde güncelleme tamamlanır. Konteynerler değiştikten sonra sunucu başlatılamazsa `coltex logs [service]` çıktısını inceleyin ve `coltex check` çalıştırın. Bekleyen bir veritabanı geçişi varsa CLI bunu veritabanının kopyasına uygular. Yeni hizmeti erişime açma kararı alınana kadar kurtarma işlemi özgün kurulumu yeniden çalıştırmayı dener. Karar alındıktan sonra ise yeni yazılan verileri korumak için güncellemeyi tamamlar. İşlem kesilirse çalışma kopyasını, verileri ve imajları olduğu gibi bırakıp `coltex recover` çalıştırın. Elle yükseltmeden önce [Yükseltme sonrası kurtarma ve eski elle kurulumlar](../operations/operations.md#mevcut-kurulumu-güncelleme) bölümünü okuyun.

## Uzaktan erişim

Bu işlevlere ColTex’te **Ayarlar → Ağ** bölümünden de ulaşabilirsiniz.

| Komut | İşlev |
| --- | --- |
| `coltex tailscale up` | Tailnet’inize katılır, oturum açma bağlantısı ve QR kodu gösterir |
| `coltex tailscale status` / `down` / `off` | Durumu gösterir, tailnet’ten ayrılır veya Tailscale’i kapatır |
| `coltex cloudflare quick` | Geçici, herkese açık bir trycloudflare.com adresi oluşturur |
| `coltex cloudflare token [TOKEN]` | Kendi alan adınızla Cloudflare Tunnel kullanır (belirteci sorar) |
| `coltex cloudflare status` / `off` | Tüneli gösterir veya durdurur |

## Hesaplar ve kurtarma

| Komut | İşlev |
| --- | --- |
| `coltex reset-password <email>` | Bir hesap için yeni parola belirler |
| `coltex reset-2fa <email>` | Bir hesabın iki adımlı doğrulamasını kapatır |
| `coltex unlock <email \| address>` | Başarısız oturum açma girişimleri nedeniyle kilitlenen hesabın veya adresin kilidini açar |
| `coltex system-admin <email>` | Başka bir hesabı sistem yöneticisi yapar |
| `coltex cli <command…>` | Başka bir sunucu CLI komutunu, örneğin `coltex cli restore <file>` komutunu çalıştırır |

## Yapılandırma, veriler ve sıfırlama

Bağlantı noktası, `COLTEX_URL`, `TRUST_PROXY`, derleyici sınırları ve [Sunucu yönetimi](../operations/operations.md) bölümünde açıklanan diğer ayarlar `~/coltex/.env` dosyasında tutulur. Veriler ve projeler `~/coltex/data` dizinindedir. `.env` dosyasını düzenledikten sonra konteynerleri yeni ayarlarla yeniden oluşturmak için `coltex start` çalıştırın. Tek başına `coltex restart` bu değişiklikleri uygulamaz. Bağlantı noktası değişikliklerinde `coltex set-port <PORT>` bunu sizin için yapar.

Veri silen bir işlemden önce [yedekleme ve geri yükleme](../operations/backups.md) adımlarını kontrol edin. `coltex reset` örneğin verilerini (hesaplar, projeler, veritabanı) silip ilk yapılandırmaya döner. `coltex uninstall` ise örneği, verilerini, imajlarını ve kurulum dizinini kaldırır. Docker kurulu kalır. Sıfırlama işlemi `.env` dosyasını korur. İki işlem de haricî S3 nesnelerini veya WebDAV yedeklerini silmez. Her ikisi de önce komutun adını yazmanızı ister.

## Sorun giderme

- Kurulum sırasında indirme başarısız olursa kurulum komutunu yeniden çalıştırın. Yükseltme sırasında indirme veya ön denetim, konteynerler değişmeden başarısız olursa bildirilen sorunu düzeltip aynı `coltex update` komutunu yeniden deneyin.
- Dağıtım değişiklikler başladıktan sonra kesildiyse özgün kurulumu olduğu gibi bırakın. Devam eden kurtarma işleminin bitmesini bekleyin veya `coltex recover` çalıştırın. Ardından `coltex check` çalıştırın.
- Başlatma başarısız olursa `coltex check` çalıştırın ve `coltex repair --dry-run` ile yapılacak onarımları önizleyin. Denetim bir Valkey AOF hatasını doğrularsa `coltex repair valkey` çalıştırmadan önce [Kurtarma yöntemi](../operations/operations.md#beklenmeyen-kapanmadan-sonra-valkey-kurtarma) bölümünü okuyun.

Kurulum başarısız olursa `~/coltex/install.log` dosyasını veya seçtiğiniz kurulum dizinindeki günlüğü inceleyin. İmaj indirmede sorun yaşarsanız `--images ghcr` veya `--images aliyun` ile diğer kayıt deposunu deneyin. Aynalarla ilgili ayrıntılar için [Önceden oluşturulmuş imajlar](../../../develop/distribution.md#prebuilt-images) bölümüne bakın. Çalışan bir örnekte `coltex status` ve `coltex logs [service]` ile başlayıp [Sunucu yönetimi](../operations/operations.md) bölümüne başvurun.

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
