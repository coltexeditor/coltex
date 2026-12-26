# Araştırma ekibi oluşturma

[Tüm belgeler](../README.md) · [Makale yazma ve inceleme](./writing.md)

Bir laboratuvar araştırmacıları bir kez davet edebilir, bir makaleyi laboratuvar grubuyla paylaşabilir ve bir hakeme yalnızca o makale için erişim verebilir. Başlamak için profil resmi menüsünden **Ayarlar** bölümünü açın.

## Sunucuya kullanıcı davet etme

İlk hesap sistem yöneticisidir. **Kullanıcıları yönet → Davetler** bölümünde tek kullanımlık bir bağlantı oluşturun, geçerlilik süresini ayarlayın ve isterseniz bağlantıyı tek bir e-posta adresiyle sınırlayın. Alıcının ulaşabileceği sunucu adresine ait bağlantıyı kopyalayın. Kullanılmayan bağlantıları aynı sayfadan iptal edin.

Sistem yöneticisi örneğin tamamını yönetir ve kendi ekiplerini yönetmeleri için başka yöneticiler atayabilir. Ekip yöneticileri üye davet edebilir ve kendi davet ettikleri kişileri yönetebilir. Zaten hesabı olanlar doğrudan grup davetine geçebilir.

## Bir grupta proje paylaşma

1. Hesabı olan herkes **Ayarlar → Gruplar** bölümünü açıp grup oluşturabilir ve mevcut hesapları ad veya e-posta adresiyle davet edebilir.
2. Davet edilenler daveti **Gruplar → Davetler** bölümünden kabul eder. Bekleyen bir davet gruba erişim sağlamaz.
3. Proje sahibi projede **Paylaş** seçeneğini açar, üyesi olduğu bir grubu ve bir rolü seçip **+** düğmesine tıklar. Proje sahibi tek bir hesabı doğrudan da davet edebilir.

| Proje rolü | Üyenin yapabilecekleri |
| --- | --- |
| Görüntüleyici | Okuma, yorum yapma, derleme ve indirme |
| İnceleyici | Ek olarak, izlenebilir öneriler biçiminde metin değişiklikleri önerme |
| Düzenleyici | Dosyaları doğrudan düzenleme ve yönetme, önerileri kabul etme veya reddetme |
| Sahip | Üyeleri yönetme, sahipliği devretme ve projeyi silme |

Yeni üyeler gruba katıldıklarında grup rolünü devralır. Gruptan ayrılınca bu grup üzerinden verilen erişimi kaybederler. Kişiye özel bir yetki üyeye farklı bir rol verebilir ve grup üyeliğinden bağımsız olarak geçerliliğini korur. Birinin erişimini kaldırmak için **Paylaş** bölümünde hem grubu hem de kişisel erişim kaydını kontrol edin.

Yöneticiler sahibi oldukları bir projeyi şablon olarak yayımlayıp gruplarıyla paylaşabilir. Örneğin bir laboratuvar tek bir tez şablonunu güncel tutabilir ve üyeler bu şablondan bağımsız projeler başlatabilir.

## Ekibe yapay zekâ erişimi verme

YZ grupları, modelleri ve kullanım sınırlarını proje paylaşımından bağımsız olarak yönetir.

1. Sistem yöneticisi **Ayarlar → Yapay zekâ yönetimi → YZ hizmetleri** bölümünde bir sağlayıcı bağlar. API anahtarları, desteklenen abonelik hesaplarıyla oturum açma ve Ollama, vLLM veya LM Studio gibi kendi sunucunuzda barındırdığınız uç noktalar kullanılabilir.
2. **YZ kullanımı ve erişimi** bölümünde bir YZ grubu oluşturun, modelleri seçin ve üyeleri gruba atayın. Kullanımı kişi bazında takip edin ve günlük, haftalık veya aylık sınırlar belirleyin. Yalnızca sistem yöneticisi bir YZ grubuna üye olmadan yerleşik YZ ajanını kullanabilir.
3. Otomatik model seçimi için karar modelini, hafif modeli ve güçlü modeli yapılandırın ve her birinin düşünme düzeyini ayarlayın. Karar modeli istekleri hafif veya güçlü modele yönlendirir. Çalışma ortamı seçimi için [Pi kılavuzu](../operations/pi-runtime.md) bölümüne bakın.

Proje izinleri geçerliliğini korur. YZ erişimi olan bir görüntüleyici veya inceleyici soru sorabilir ancak yerleşik YZ ajanı bu kişi adına projede değişiklik yapamaz.

## Sunucuyu yönetme

- **Hesap** bölümünde iki adımlı doğrulamayı ve kendi oturum açma etkinliğinizi bulabilirsiniz. Sistem yöneticisi **Oturum açmalar** bölümünde örnekteki tüm oturum açma işlemlerini inceleyebilir ve oturumları sonlandırabilir.
- **Genel bakış** bölümünde ColTex sunucusu, derleyici, PostgreSQL ve Valkey’in toplam CPU ve bellek kullanımı gösterilir.
- **Ağ** bölümünde Tailscale ve Cloudflare Tunnel’ı yönetebilirsiniz. **Depolama ve yedekler** bölümünde isteğe bağlı şifrelemeyle WebDAV yedeklemeleri planlayabilirsiniz. Yerel veya S3 uyumlu depolama ve geri yükleme için [Proje depolaması](../operations/storage.md) ve [Yedekler](../operations/backups.md) bölümlerine bakın.

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
