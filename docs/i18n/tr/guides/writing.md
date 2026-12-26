# Makale yazma ve inceleme

[Tüm belgeler](../README.md) · [Araştırma ekibi oluşturma](./teams.md)

## Makale yazmaya başlama

Boş bir makaleyle veya 12 alandaki 60 yerleşik şablondan biriyle başlamak için **Yeni proje** seçeneğini kullanın. Overleaf’ten bir makale aktarmak için kaynak dosyalarını ZIP olarak indirin ve arşivi ColTex’te içe aktarın. Başka projelerdeki dosyalara veya URL’lere bağlantı verebilir ve projeleri etiketlerle düzenleyebilirsiniz.

Kaynak düzenleyici ile görsel düzenleyici arasında geçiş yapın. Bölümlere gitmek için dosya ana hattını kullanın, dosyaları yeniden sıralamak için sekmeleri sürükleyin ve tüm projede metin değiştirmek için **Ara** bölümünü açın. Düzenleyici ayrıca denklem önizlemelerini, yazım denetimini, sözcük sayımını ve Vim veya Emacs tuş atamalarını destekler.

| İşlem | Kısayol |
| --- | --- |
| Dosyayı belirli bir satırda açma | `Ctrl+P` veya `⌘P`, ardından `main.tex:42` |
| Geçerli dosya içinde bir satıra gitme | Aynı seçim kutusuna `:42` yazın |
| Komut bulma | Seçim kutusuna `>` yazın veya `Ctrl+K` ya da `⌘K` tuşlarına basın |
| İmlecin konumunu PDF’de bulma | `Ctrl+Alt+J` veya `⌘⌥J` |
| Kaynak metne dönme | PDF’ye çift tıklayın |

## Derleme sonucunu denetleme

**Proje ayarları → Ana belge** ayarının varsayılan değeri “Otomatik”tir. ColTex geçerli bir `% !TeX root` yönergesini izler, açık olan bağımsız belgeyi kullanır veya bölümü içeren bir ana belgeyi seçer. Bölümü birden fazla ana belge içeriyorsa bunlar arasında önce projenin varsayılanını, ardından `main.tex` dosyasını, sonra en az alt dizin içeren yolu tercih eder. Eşitlik durumunda alfabetik sırayı kullanır. Projenin tamamında aynı ana belgeyi kullanmak için sabit bir ana belge seçin.

Derleyici belgeye göre pdfLaTeX, XeLaTeX veya LuaLaTeX seçer. Dilerseniz proje ayarlarında kendiniz de seçebilirsiniz. Derlemeler ağ erişimi olmayan bir konteynerde latexmk ile yapılır. PDF görünümü arama, yakınlaştırma, karşılıklı sayfalar, ayrı pencere ve SyncTeX ile çift yönlü gezinmeyi destekler.

Hata ve uyarıları incelemek için PDF’nin altındaki derleme durumuna tıklayın. Derleme başarısız olursa son başarılı PDF görünür kalır. Ayrıntılar için ham günlüğü kontrol edin. **Derleme dosyaları** bölümünde `output.bbl` gibi dosyaları önizleyebilir, kopyalayabilir veya indirebilir, ayrıca mevcut tüm dosyaları tek bir ZIP arşivi olarak indirebilirsiniz.

## Kaynak gösterme ve paylaşma

- Projedeki `.bib` dosyalarından atıf ekleyin. **Kaynaklar** bölümünde Crossref ve arXiv’de arama yapın veya bir DOI ya da arXiv kimliği yapıştırın. Bir kütüphaneyi veya koleksiyonu içe aktarıp eşitlemek için **Ayarlar → Eşitleme hizmetleri** bölümünde Zotero’yu bağlayın.
- [proje rolleri](./teams.md#bir-grupta-proje-paylaşma) atamak için **Paylaş** seçeneğini kullanın. Bir satırı yorumlarda tartışın, bir ekip arkadaşınızdan bahsedin veya proje sohbetini kullanın. **İnceleme** bölümünde izlenen değişiklikleri kabul edin ya da reddedin. **Geçmiş** bölümünde sürümleri karşılaştırabilir, önemli bir aşamayı bir mesajla kaydedebilir veya bir sürümün değişikliklerini geri alabilirsiniz.
- Yerel olarak çalışmak için **Eşitleme hizmetleri** bölümünde bir Git belirteci oluşturun ve **Proje ayarları** bölümündeki adresi kullanarak projeyi klonlayın. Düzenleyiciler ve sahipler `main` dalına push yapabilir. Paylaşılan proje son pull işleminizden sonra değiştiyse Git, push işlemini reddeder. Son değişiklikleri pull ile alın, varsa çakışmaları giderin ve yeniden push yapın. Ayrıntılar için [Git köprüsü](../operations/git-bridge.md) bölümüne bakın.
- Makaleyi başka bir derginin şablonuna dönüştürün veya PDF, kaynak dosyalarını içeren ZIP arşivi ya da Word belgesi olarak dışa aktarın.

## Yapay zekâ taslağını inceleme

Kaynak metinden veya PDF’den bir bölüm seçip **Agent’a sor** seçeneğine tıklayın. Birden fazla alıntı ekleyebilir, derleme günlüğünden bir hata iliştirebilir veya devam sorusu sormak için bir yanıtın bir kısmını alıntılayabilirsiniz. Proje sohbeti diğer katılımcılarla paylaşılır. Agent görüşmeleri hesabınıza özeldir. Görüşmeleri başlığa göre arayabilir, belirli bir konuşma turuna atlayabilir, daha fazla alan için **Yalnızca ajan** görünümünü açabilir veya uzun bir sohbeti `/compact` ile özetleyebilirsiniz.

| İzin | Taslağa etkisi |
| --- | --- |
| Elle (Varsayılan) | Ajan size özel bir taslak üzerinde deneme derlemesi yapar. **İnceleme** bölümünde **Son değişiklikler** ve **Tüm değişiklikler** görünümlerini karşılaştırın, düzenlemeleri seçin ve **Seçilenleri uygula** düğmesine tıklayın. |
| Otomatik | Ajan yanıt verdikten sonra taslağı uygular. Birbiriyle çakışan düzenlemeler varsa veya işlem durdurulursa taslak incelemeniz için bekler. |
| Tam erişim | Ayrıca taslak dışında dosyaların hemen silinmesine, taşınmasına ve yeniden adlandırılmasına izin verir. |

ColTex taslağı uygulamadan önce bir sürüm kaydeder, uyguladıktan sonra yeniden derler ve derleme sonucu kötüleşirse değişiklikleri geri alır. Uygulamadan sonra **Geri al** seçeneğini kullanabilirsiniz.

Haricî sağlayıcılara istemler ve ilgili proje içeriği gönderilebilir. Web araması varsayılan olarak kapalıdır. Model menüsünden açıldığında sorgular yapılandırılmış arama hizmetine veya modelin arama aracına gönderilir. Sohbet değiştirmek ya da sayfayı yeniden yüklemek aramayı kapatır. Arama açıkken elle inceleme zorunludur. Web içeriği kullanılan bir görüşmede arama kapatıldıktan sonra da bu zorunluluk sürer.

**Ayarlar → YZ skills** bölümünde Agent Skills biçiminde yeniden kullanılabilir talimatlar oluşturun veya içe aktarın. Bir skill çağırmak için `/name` yazın. MCP üzerinden haricî bir ajan kullanmak için **Eşitleme hizmetleri** bölümünde kapsamı sınırlı bir belirteç oluşturun ve **Ayarlar → Agent** bölümündeki yönergeleri izleyin. “Elle” modunda MCP üzerinden mevcut dosyalara yapılan düzenlemeler izlenebilir önerilere dönüşür. Yeni dosyalar doğrudan oluşturulur.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
