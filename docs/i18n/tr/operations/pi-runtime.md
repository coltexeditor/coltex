# Yapay zekâ aracısının çalışma ortamını yönetme

ColTex sistem yöneticisi YZ motorunu **YZ hizmetleri → Pi çalışma zamanı** bölümünden yönetir. Sunucu imajı yalnızca Pi 1.2.0 sürümünü içerir. Bu sürüm doğrulama anahtarı olmadan çevrimdışı çalışır. Diğer sürümler güvenilir bir açık anahtar ve imzalı bir yayın kanalı gerektirir. Otomatik güncellemeler varsayılan olarak kapalıdır. Anahtar, kayıt defteri ve paket URL’si web sayfasından değiştirilemez.

## Sürüm değiştirme

Sürüm numarasıyla arayın. Pi 1.11.0 ve 1.12.0 imzalı dizinde yayımlandıktan sonra gerektiğinde indirilebilir. Bir sürüm seçtiğinizde yalnızca herkese açık model kataloğu yüklenir. Onaylamadan önce sağlayıcı bazındaki değişiklikleri inceleyin. Karşılaştırma özel uç noktaları kapsamaz, sağlayıcılara bağlanmaz ve hesap izinlerini denetlemez. Auto yönlendirmesinde kullanılan bir model eksikse geçiş engellenir.

Onaydan sonra sunucu gerekirse imzalı paketi indirir. Yeniden başlattığınızda seçiminiz korunur. Çevrimdışıyken yerleşik sürüme veya önbellekteki önceki sürüme dönebilirsiniz. Güvenilir bir anahtar yoksa yalnızca yerleşik sürüm çalışır.

Pi sürümünü değiştirdiğinizde kayıtlı Agent sohbetleriniz korunur. Önceki model artık kullanılamıyorsa sohbete devam etmek için başka bir model seçin.

## Güncellemelerin kullanılabilirliği

npm’de görünen sürüm, sunucunuza sunulan güncellemeden daha yeni olabilir. ColTex her hafta yeni sürümleri denetler. Yayımdan önce her iki Pi paketinin de en az 24 saat önce çıkmış ve uyumluluk testlerini geçmiş olması gerekir. Kullandığınız örnek imzalı kanalı bağımsız olarak denetler. Haricî güncellemeler için sunucunun GHCR’ye ve indirme sunucularına erişmesi gerekir. Resmî sunucu imajlarında doğrulama anahtarı bulunur. Paket yöneticisi veya Docker soketi gerekmez. Yayımlama süreci için [Pi çalışma ortamının dağıtımı](../../../develop/pi-distribution.md) bölümüne bakın.

## Otomatik güncellemeler ve kurtarma

Otomatik güncellemeler etkinleştirildiğinde ilk denetim beş saniye sonrasına planlanır. Özelliğin önceden etkin olduğu bir örnek yeniden başlatılırsa ilk denetim bir dakika sonra yapılır. Sonraki denetimler, bir öncekinin bitişinden 12 saat sonra başlar. Yalnızca mevcut sürümden daha yeni ve uyumlu sürümler kurulur. Hem elle hem otomatik yapılan haricî kurulumlarda imza, arşiv boyutu ve özet değeri doğrulanır. Ardından geçişten önce yalıtılmış bir işçi süreç başlatılır ve simüle edilmiş bir yanıtla çevrimdışı olarak sınanır. Mevcut işçi süreç devam eden istekleri tamamlar. Aday sürüm başarısız olursa mevcut motor çalışmaya devam eder. Daha eski bir sürümü, önceki sürümü veya yerleşik sürümü seçmek otomatik güncellemeleri kapatır.

Dağıtım durumu ile etkin ve önceki arşivler `DATA_DIR/cache/pi` dizininde, proje yedeklerinin dışında tutulur. Sunucu kayıtlı çalışma ortamını geri yüklemeden önce bağlantı noktasını dinlemeye başlar. Yeniden başlatıldığında geçici dosyaları atar ve arşivi yeniden doğrular. Geri yükleme başarısız olursa veya etkin işçi süreç beklenmedik biçimde sonlanırsa ColTex imajla gelen sürümü kullanır ve otomatik güncellemeleri duraklatır. Varsayılan sürüme dönüşü zorlamak için sunucuyu durdurun, `DATA_DIR/cache/pi/state.json` dosyasını başka bir yere taşıyın ve sunucuyu yeniden başlatın. Proje verilerini silmeyin.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->
