# Projeleri Git ile eşitleme

[Tüm belgeler](../README.md) · [Sunucu yönetimi](./operations.md)

Proje ayarlarından klonlama URL’sini kopyalayın (`<your ColTex address>/api/git/<project id>.git`). Herhangi bir kullanıcı adı ve parola olarak **Ayarlar → Eşitleme hizmetleri** bölümünden aldığınız kişisel bir belirteç kullanın. Git erişimini seçin ve yalnızca gereken projelerle sınırlayın. Yalnızca MCP için oluşturulmuş belirteç Git kimlik doğrulamasında kullanılamaz. İşletim sisteminizin kimlik bilgisi yöneticisini kullanın ve URL’lere belirteç eklemeyin.

- Clone ve pull işlemleri için projeye erişim gerekir. Salt okunur bir belirteç yeterlidir.
- Push için yazma yetkili bir belirteç ve sahip veya düzenleyici rolü gerekir. Hem belirtecin kapsamı hem de projedeki mevcut üyeliğiniz bu işleme izin vermelidir.
- `main` dalına yalnızca fast-forward türünde push kabul edilir. Yeniden push yapmadan önce tarayıcıda yapılan değişiklikleri pull ile alıp yerel değişikliklerinizle birleştirin.
- Kimlik doğrulaması başarısız olursa belirtecin kullanım amacını, son kullanma tarihini ve kapsamını kontrol edin. Kaybettiğiniz belirteçleri **Eşitleme hizmetleri** bölümünden iptal edin. Süresi dolmuş veya iptal edilmiş belirteçleri yenileriyle değiştirin ve eski kayıtları kimlik bilgisi yöneticisinden kaldırın.

Ters vekil sunucu kullanıyorsanız görüntü ve PDF dosyalarını push ile gönderebilmek için `/api/git/` yolunda büyük istek gövdelerine izin verildiğinden emin olun.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
