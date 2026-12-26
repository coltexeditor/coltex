# Yapay zekâ aracısının çalışma ortamını yönetme

ColTex sistem yöneticisi YZ motorunu **YZ hizmetleri → Pi çalışma zamanı** bölümünden yönetir. Sunucu imajı yalnızca Pi 1.2.0 sürümünü içerir. Bu sürüm doğrulama anahtarı olmadan çevrimdışı çalışır. Diğer sürümler güvenilir bir açık anahtar ve imzalı bir yayın kanalı gerektirir. Otomatik güncellemeler varsayılan olarak kapalıdır. Anahtar, kayıt defteri ve paket URL’si web sayfasından değiştirilemez.

## Sürüm değiştirme

**Pi çalışma zamanı** açıldığında yalnızca sunucunun yerel durumu okunur. **Güncellemeleri denetle** seçeneği, kurulum yapmadan imzalı listeyi yeniler. Sunucu yeniden başlatıldığında kayıtlı listeyi tekrar doğrular. Yöneticiler tüm kurulum için listedeki herhangi bir sürümü seçebilir. ColTex eksik paketleri ancak geçiş onaylandıktan sonra indirir.

**Sürümleri yönet** bölümünde sürüm numarasıyla arama yapın ve model değişikliklerini inceleyin. İndirmeyi aynı pencerede izlemek için geçişi onaylayın. Pencereyi kapatırsanız **İlerlemeyi gör** ile yeniden açabilirsiniz.

Pi 1.11.0 ve 1.12.0 imzalı dizinde yayımlandıktan sonra gerektiğinde indirilebilir. Bir sürüm seçtiğinizde yalnızca herkese açık model kataloğu yüklenir. Onaylamadan önce sağlayıcı bazındaki değişiklikleri inceleyin. Karşılaştırma özel uç noktaları kapsamaz, sağlayıcılara bağlanmaz ve hesap izinlerini denetlemez. Auto yönlendirmesinde kullanılan bir model eksikse geçiş engellenir.

Sunucu yeniden başlatıldığında veya ColTex yükseltildiğinde seçilen sürüm korunur. Geçiş başarılı olduğunda sunucu eski paketi siler. Çevrimdışıyken her zaman Pi 1.2.0 sürümüne dönebilirsiniz. Diğer sürümlere dönmek için paketi yeniden indirmeniz gerekir.

Gelecekteki bir ColTex yükseltmesi elle seçtiğiniz yerleşik sürümü değiştirirse güncelleyicinin tam olarak o sürümün imzalı paketini indirmesi gerekebilir. Paket bulunamazsa ColTex yeni imajın varsayılan sürümünü kullanır ve otomatik Pi güncellemelerini duraklatır.

Pi sürümünü değiştirdiğinizde kayıtlı Agent sohbetleriniz korunur. Önceki model artık kullanılamıyorsa sohbete devam etmek için başka bir model seçin.

## Güncellemelerin kullanılabilirliği

npm’de görünen sürüm, sunucunuza sunulan güncellemeden daha yeni olabilir. ColTex her hafta yeni sürümleri denetler. Yayımdan önce her iki Pi paketinin de en az 24 saat önce çıkmış ve uyumluluk testlerini geçmiş olması gerekir. Kullandığınız örnek imzalı kanalı bağımsız olarak denetler. Haricî güncellemeler için sunucunun GHCR’ye ve indirme sunucularına erişmesi gerekir. Resmî sunucu imajlarında doğrulama anahtarı bulunur. Paket yöneticisi veya Docker soketi gerekmez. Yayımlama süreci için [Pi çalışma ortamının dağıtımı](../../../develop/pi-distribution.md) bölümüne bakın.

## Otomatik güncellemeler ve kurtarma

Otomatik güncellemeler etkinleştirildiğinde ilk denetim beş saniye sonrasına planlanır. Özelliğin önceden etkin olduğu bir örnek yeniden başlatılırsa ilk denetim bir dakika sonra yapılır. Sonraki denetimler, bir öncekinin bitişinden 12 saat sonra başlar. Yalnızca mevcut sürümden daha yeni ve uyumlu sürümler kurulur. Hem elle hem otomatik yapılan haricî kurulumlarda imza, arşiv boyutu ve özet değeri doğrulanır. Ardından geçişten önce yalıtılmış bir işçi süreç başlatılır ve simüle edilmiş bir yanıtla çevrimdışı olarak sınanır. Mevcut işçi süreç devam eden istekleri tamamlar. Aday sürüm başarısız olursa mevcut motor çalışmaya devam eder. Daha eski bir sürümü veya yerleşik sürümü seçmek otomatik güncellemeleri kapatır.

Dağıtım durumu, imzalı liste ve etkin harici sürümün arşivi `DATA_DIR/cache/pi` dizininde, proje yedeklerinin dışında tutulur. Sunucu kayıtlı çalışma ortamını geri yüklemeden önce bağlantı noktasını dinlemeye başlar. Yeniden başlatıldığında geçici dosyaları atar ve arşivi yeniden doğrular. Geri yükleme başarısız olursa veya etkin işçi süreç beklenmedik biçimde sonlanırsa ColTex imajla gelen sürümü kullanır ve otomatik güncellemeleri duraklatır. Varsayılan sürüme dönüşü zorlamak için sunucuyu durdurun, `DATA_DIR/cache/pi/state.json` dosyasını başka bir yere taşıyın ve sunucuyu yeniden başlatın. Proje verilerini silmeyin.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
