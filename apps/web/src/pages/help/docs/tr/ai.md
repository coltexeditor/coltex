# YZ ajanı

Sol tarafta **Agent** seçeneğini açın. Modelleri yönetici belirler. **Sohbet** proje ekibiyle paylaşılır. Agent görüşmeleriniz size özeldir.

## Ne yapar

Kaynakta veya PDF’de bir cümle seçip **Agent’a sor** düğmesine basın. Birden çok alıntı için tekrarlayın. Yanıttan bir bölüm seçip **Devamını sor** ile devam edin. Giriş alanının üstündeki listeyi açıp × ile alıntıları kaldırın. Yalnızca seçmek metni eklemez. `main.tex:12` gibi bağlantılar kaynağa götürür.

- LaTeX sorularını yanıtlar ve seçili kodu açıklar.
- Derleme hatalarını açıklar veya düzeltir (günlükte de bir "YZ ile düzelt" düğmesi vardır).
- Seçimi yeniden yazar, iyileştirir veya çevirir.
- Projeye genel bir bakış sunar, başvurulmayan etiketleri bulur vb.
- Düzeni kontrol etmek için PDF sayfalarına bakar; şekil ve tabloların sütunlarına sığıp sığmadığı ya da taşan denklemler gibi (görüntü görebilen modellerle).

Dosya yolu ve varsa imlecin satırı gönderilir. Tanıları çıkarmak için hata sayısına, tek bir hata hakkında soru sormak için günlükteki ilgili düğmeye basın. Alıntı ekleyince tanılar kapatılır. Yeniden eklemek için hata sayısına basın.

Bir iletide YZ ajanı en fazla 60 adım atabilir (okuma, düzenleme, derleme, arama…). Sınıra ulaşınca durur ve ne yaptığını, nelerin kaldığını söyler; devam etmesi için “devam” yazın.

## İzinler

**Ayarlar** → **Agent** veya model menüsünden **İzinler** ayarını değiştirin. Geçerli izin giriş alanının altında görünür. Aynı satırları eş zamanlı düzenlemekten kaçının.

- **Elle** (varsayılan): YZ ajanının değişiklikleri bir taslağa gider ve siz uygulayana kadar hiçbir şey değişmez.
  1. **İnceleme** — **Son değişiklikler** taslağın son düzenlemesinde yapılan değişiklikleri gösterir. **Tüm değişiklikler** bekleyen tüm değişiklikleri gösterir. Özgün metne gitmek için satır numarasına tıklayın. Metin değişmediyse kod modunda satırın yanında değişiklikleri reddedebilir veya yeniden seçebilirsiniz. Dosya ancak seçimi uyguladığınızda değişir. Oklarla değişiklikler, yorumlar veya geçmişteki farklar arasında geçiş yapabilirsiniz.
  2. **Tüm değişiklikler** altında düzenlemeleri seçip **Seçilenleri uygula** düğmesine basın. Seçilmeyen değişiklikler atılır.
  3. **Seçilenleri uygula** ile sürüm kaydedilir, değişiklikler uygulanır ve derlenir. Hatalar artarsa veya PDF kaybolursa yalnızca güvenle geri alınabilecek değişiklikler geri alınır. Sonuçta çakışmaları kontrol edin. Kontrol derlemesini durdurmak uygulanan değişiklikleri geri almaz.
  4. **Geri al** çakışan dosyaları atlar. Geri alınan değişiklikleri sonuç kartında kontrol edin.
- **Otomatik** — Yanıt bitince taslak aynı kontroller ve geri alma seçeneğiyle uygulanır. Yanıtı durdurursanız veya aynı satırlar değişirse taslak inceleme bekler.
- **Tam erişim**: Otomatik ile aynı; ayrıca YZ ajanı dosyaları silebilir, taşıyabilir ve yeniden adlandırabilir. Bunlar taslakta değil, hemen gerçekleşir; her yanıttaki ilk işlemden önce bir sürüm kaydedilir. Yanıt bunları değiştirdiği dosyalarla birlikte listeler.

Görüntüleyiciler ve inceleyiciler YZ ajanına soru sorabilir, ancak ajan onlar için hiçbir şeyi değiştiremez.

## Web

Web araması varsayılan olarak kapalıdır. Ajanın model menüsünden geçerli sohbet için açabilirsiniz. Sohbet değiştirilince veya sayfa yenilenince kapanır.

Web aramasını açtığınızda YZ ajanı web’de arama yapıp web sayfalarını okuyabilir: bir derginin güncel yazar yönergeleri, bir paketin sürüm notları, bir iddiayı doğrulamak için bir kaynak. Anthropic, OpenAI ve ChatGPT modelleri kendi yerleşik aramalarını kullanır; diğer modeller yöneticinin bağladığı arama hizmetini kullanır. Yaptığı aramalar ve okuduğu sayfalar konuşmada adım olarak görünür ve bir yanıtın hangi sayfalara dayandığını söyler.

Arama hizmeti sorguyu alır. Gizli bilgiler eklemeyin. ColTex harici arama aracında sorgular 128 karakterle sınırlıdır.

Web sayfalarını herkes yazabilir ve YZ ajanını yanıltmaya yönelik talimatlar içerebilir. Arama açıkken veya sohbette web sonuçları varken değişiklikler elle incelenir. Ajan dosyaları silemez veya taşıyamaz. YZ araçlarınız (MCP) sizin izninizle çalışmaya devam eder.

## Modeller ve düşünme

- Modeli panelin altında seçin. **Otomatik** ile ColTex soruya göre hafif veya güçlü bir model seçer.
- Modeli elle seçtiğinizde model destekliyorsa aynı menüden düşünme düzeyini ayarlayabilirsiniz. **Otomatik** modda yönetici her rol için ayrı bir düzey belirler.

## Sohbetler ve bağlam

- Sohbetler sizin için proje başına kaydedilir (başkaları asla görmez). **Yeni sohbet** yeni bir sohbet başlatır; **Sohbetler** öncekileri listeler: açın, yeniden adlandırın veya silin. Bir sohbeti yeniden açmak onu kaldığı yerden sürdürür; uygulanmamış bir taslak saklanmaz, bu yüzden böyle bir sohbetten ayrılırken önce sorulur.
- **Sohbetler** içinde başlığa göre arayın. Soruyu görmek için soldaki çizginin üzerine gelin, gitmek için tıklayın. Tek bir kod bloğunu veya son yanıtın tamamını kopyalayabilirsiniz.
- **Görünüm** → **Yalnızca ajan** seçeneğini açın. Bekleyen değişiklikleri **İnceleme** ile inceleyin ve **Düzenleyiciye dön** ile önceki görünüme dönün.
- Mesaj kutusunun altındaki halka, sohbetin modelin bağlam penceresinin ne kadarını kullandığını gösterir (ör. `12k / 200k`). %70’te kehribar, %90’da kırmızı olur.
- **Bağlam** kullanımı ve kapasiteyi gösterir. Toplam token sayısı görüşmenin tamamına aittir. Bekleme dahil çıkış hızı (tok/s) ve önbellek isabet oranı son isteğe aittir. Dar ekranda **Bağlam** alanına dokunun. Çizgi, veri olmadığını gösterir.
- Model menüsünde kotayı, **Ayarlar** → **Agent** altında 7, 30 veya 90 günlük kullanımı kontrol edin. Sınıra ulaşırsanız sonraki dönemi bekleyin.
- Komutlar için mesaj kutusuna `/` yazın:
  - `/compact`: şimdiye kadarki sohbeti özetleyip özetten devam ederek bağlamı boşaltır. Mesajlar görünür kalır; YZ ajanı onları özet aracılığıyla hatırlar.
  - `/new`: yeni bir sohbet başlatır.
  - `/chats`: önceki sohbetler.
- Mesaj kutusu yazdıkça büyür. Daha yüksek yapmak için üst kenarını sürükleyin (bu tarayıcıda hatırlanır, proje sohbetinde de); eski hâline döndürmek için kenara çift tıklayın.

## Skills

Skill, tekrar tekrar yaptığınız bir görev için bir talimat kümesidir; örneğin "özeti derginin sınırına kadar kısalt" veya "her şekle başvurulduğunu denetle". Skills, Agent Skills biçimini (ad, açıklama ve talimatları içeren bir `SKILL.md`) kullanır; bu nedenle başka YZ ajanları için yazılmış skills burada da çalışır.

- **Kişisel skills** **Ayarlar → YZ skills** bölümündedir; onları yalnızca siz görürsünüz ve her projede kullanabilirsiniz.
- Hazır skills için **İçe aktar** kullanın: **Dosya yükle**, başvuru dosyalarıyla birlikte bir `SKILL.md` veya skill klasörlerinden oluşan bir `.zip` alır; **Klasör yükle**, tek bir skill klasörünü veya birkaç skill içeren bir klasörü alır. Bir skill içindeki betikler YZ ajanının okuyabileceği metin olarak saklanır; bir skill içindeki hiçbir şey asla çalıştırılmaz.
- Bir skill kullanmak için `/` yazıp onu seçin, ardından mesajınızı ekleyin (`/polish-abstract keep it under 200 words`). YZ ajanı açıklamaları da okur ve isteğiniz bir skill açıklamasına uyduğunda o skill kendiliğinden yüklenir.
- YZ ajanından bir şeyden skill oluşturmasını isteyin ("kaynakçayı az önce nasıl düzelttiğimizi skill olarak kaydet"): sohbette bir taslak hazırlar; siz onu düzenler ya da kişisel skill olarak kaydedersiniz.
- **Ayarlar → YZ skills** bölümünde kişisel skills solda listelenir; talimatlarını ve başvuru dosyalarını okumak için birini seçin ya da skill yazmak üzere YZ ajanıyla bir sohbet açmak için **YZ ile oluştur** düğmesine tıklayın (kişisel skills arasından birinde **Sohbette iyileştir**, o skill hakkında bir mesaj başlatır). Sohbet yerleşik **skill-creator** adlı skill talimatlarını izler: skill ile ne yapmak istediğinizi sorar, taslağını hazırlar (yararlı olduğunda başvuru dosyalarıyla) ve bir taslağı yapıştırdığınız bir metin üzerinde deneyebilir. Taslaklar yalnızca siz kaydettiğinizde kaydedilir; zaten kullandığınız bir adla kaydetmek, değiştirmeden önce sorar. Sohbet, yeni bir sohbet başlatana kadar saklanır.
- ColTex yerleşik skills ile gelir (**Yerleşik** altında listelenir). Onları okuyabilir ve indirebilirsiniz ama değiştiremezsiniz; aynı adlı kişisel bir skill varsa onun yerine o kullanılır.
  - **skill-creator**: skill yazma (skills sohbeti bunu izler).
  - **template-conversion**: şablon dönüştürmeyi tamamlama: dergiyi ya da konferansı sorar, yazar yönergelerini araştırır ve makaleyi uydurur (dönüştürmeden sonra **Aç ve YZ ile düzelt** bunu başlatır).

## Kendi YZ araçlarınız (MCP)

Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline veya OpenCode gibi YZ araçları projeleriniz üzerinde doğrudan çalışabilir: projeleri listeleyebilir, dosyalarını okuyup arayabilir, düzenleyebilir, derleyip günlüğü okuyabilir, geçmişi görebilir ve yorumları okuyabilir, ekleyebilir ve yanıtlayabilir. ColTex onlar için tüm projeleriniz için tek bir adresi olan bir MCP sunucusudur; araç üzerinde çalıştığı projeyi adıyla belirtir.

**Ayarlar → Agent** bölümünde, **YZ araçlarınız (MCP)** altında solda aracınızı seçin ve üç adımı izleyin: adres, bir belirteç (**Belirteç oluştur**; bir kez gösterilir) ve ikisi de doldurulmuş olarak kopyalanacak yapılandırma. HTTP üzerinden, belirteç için bir başlıkla MCP sunucularına bağlanan başka herhangi bir araç da çalışır (**Diğer**). Yalnızca OAuth ile oturum açan sunucuları kabul eden uygulamalar (Claude’un veya ChatGPT’nin özel bağlayıcıları gibi) henüz bağlanamaz.

Araçlarınızın neleri değiştirebileceği **Ayarlar → Agent** bölümündeki izninize göre belirlenir:

- **Elle** (varsayılan): düzenlemeleri sizin önerileriniz olur; siz ve ortak çalışanlarınız bunları **İnceleme** bölümünde kabul eder veya reddeder. Yeni dosyalar doğrudan oluşturulur.
- **Otomatik**: düzenlemeleri sizin düzenlemeleriniz gibi doğrudan uygulanır. Sizin için değişiklik izleme açıksa yine de öneri olurlar.
- **Tam erişim**: Otomatik ile aynı; ayrıca dosyaları silebilir, taşıyabilir ve yeniden adlandırabilirler.

Bir aracın bir süredir yaptığı ilk değişiklikten önce projenin durumu bir sürüm olarak kaydedilir; böylece geri dönebilirsiniz. İnceleyicilerin araçları yalnızca değişiklik önerebilir, görüntüleyicilerin araçları yalnızca okuyabilir ve yorum yapabilir.

### Güvenlik

- Belirtecinize sahip olan herkes sizin adınıza işlem yapar: onu bir parola gibi saklayın ve artık ihtiyacınız olmadığında belirteç listesinden iptal edin (araç veya bilgisayar başına bir belirteç bunu kolaylaştırır). Oluştururken her belirtece yalnızca gerekenleri verin:
  - **Kullanım amacı**: Git, MCP veya ikisi. Yalnızca MCP için oluşturulan bir belirteç klonlayamaz veya itemez; tersi de geçerlidir.
  - **Erişim**: **Salt okunur**, izniniz ne olursa olsun bir aracın listelemesine, okumasına, aramasına ve derlemesine izin verir, ancak dosyaları veya yorumları değiştirmesine izin vermez (git için de klonlama ve çekmeye izin verir, itmeye vermez).
  - **Projeler**: tüm projeleriniz veya yalnızca seçtikleriniz; diğerleri belirteç için yoktur.
  - **Son geçerlilik**: 30 gün, 90 gün, bir yıl sonra veya hiçbir zaman. Süresi dolan bir belirteç çalışmayı durdurur; onu iptal edip yenisini oluşturun.
- ColTex yalnızca aracınıza yanıt verir; asla başka MCP sunucularına bağlanmaz. Aracınızın başka neler yapabileceği (Playwright MCP üzerinden bir tarayıcı, bir terminal, başka hizmetler) araca ve onun kendi ayarlarına bağlıdır. Bir projenin metni, yorumları ve günlükleri ortak çalışanlarınız tarafından yazılabilir; bu yüzden bunları okuyan bir araçtan, o metnin içinde, diğer yetenekleriyle bir şey yapması istenebilir. ColTex araçlara proje içeriğini talimat olarak değil içerik olarak ele almalarını söyler, ancak bunu yalnızca aracınız uygulayabilir: ColTex dışındaki işlemler için aracın kendi onaylarını açık tutun ve bir aracın bir tarayıcısı veya terminali de varsa **Elle** kullanın.
- ColTex’te oturum açmış bir tarayıcısı olan bir araç, MCP üzerinden değil web sayfaları üzerinden tüm haklarınızla işlem yapar; bu yüzden yukarıdaki izin onu orada sınırlamaz. Bu tür araçların oturum açılmamış bir tarayıcı profili kullanmasını sağlayın.
