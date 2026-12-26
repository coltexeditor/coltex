<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Yerleşik bir YZ ajanı olan, kendi sunucunuzda barındırılan, birlikte çalışmaya yönelik bir LaTeX düzenleyicisi</strong><br>
  Makalenizi birlikte gerçek zamanlı olarak yazın, değişiklikleri metin üzerinde tartışın ve sayfa düzenini yandaki PDF’de kontrol edin.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd><b>Türkçe</b></kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/tr/">Web sitesi ve demo</a> · <a href="#quick-start">Hızlı başlangıç</a> · <a href="#configure">İş birliği</a> · <a href="https://coltexeditor.github.io/tr/docs/">Kılavuzlar</a> · <a href="../CHANGELOG.md">Değişiklik günlüğü</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Son sürüm"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Hızlı başlangıç

Davet aldınız mı? Bağlantıyı tarayıcıda açın. ColTex’i yalnızca sunucuyu yöneten kişinin kurması gerekir.

Standart sürüm için Docker yüklü Linux veya macOS, 2 CPU çekirdeği ve 4 GB bellek gerekir. 20 GB boş alan ayırın.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Dili ve TeX Live sürümünü seçin. Kurulum tamamlandığında terminalde gösterilen adresi açıp yönetici hesabını oluşturun. Uzaktan erişim için HTTPS, Tailscale veya Cloudflare Tunnel kullanın.

Sunucuda `http://localhost:3690` adresini açın. Bağlantı noktasına yerel ağdan da erişilebilir. Erişimi bu bilgisayarla sınırlamak için `.env` dosyasında `COLTEX_BIND=127.0.0.1` ayarını yapıp `coltex start` komutunu çalıştırın. Tünelleri ve ters proxy’leri de devre dışı bırakın.

<a id="why"></a>
<a id="features"></a>
## Yazım ve kaynakça

Overleaf’ten bir ZIP dosyası aktarın veya IEEE, ACM, Springer LNCS, Elsevier ve REVTeX dâhil 60 şablondan birini seçin. Dergi değiştirirseniz makaleyi yeni şablona dönüştürebilirsiniz. Makaleyi PDF, kaynak dosyalarını içeren ZIP veya Word belgesi olarak dışa aktarın.

- **Düzenleyici** — Kaynak düzenleyici (CodeMirror) ve Overleaf’in tablo düzenleyicisi ile şekil iletişim kutusunu içeren görsel düzenleyici, araç çubuğu, simge paleti, ana hat ve içerik haritası.
- **Yazım araçları** — LaTeX tamamlamaları, kod denetimi, denklem önizlemesi, birçok dilde yazım denetimi, sözcük sayısı, proje genelinde ara ve değiştir, Vim veya Emacs tuşları.
- **Gezinme** — Sekmeleri sürükleyerek sıralayın. `Ctrl+P` (Mac’te `⌘P`) tuşlarına basıp 42. satıra gitmek için `main.tex:42`, komut aramak için `>` yazın.
- **Kaynaklar** — `.bib` dosyalarından atıf yapın, DOI veya arXiv kimliği yapıştırın ya da Crossref ve arXiv’de arayın. Kaynakçayı güncel tutmak için bir Zotero koleksiyonunu eşitleyin.

## Derleme ve PDF önizlemesi

- **Proje ayarları** — Bir bölümü açtığınızda ColTex onu içeren ana belgeyi bulur. Ana belgeyi proje ayarlarından da sabitleyebilirsiniz.
- **Derleyici** — Tam bir TeX Live üzerinde latexmk ile derler. Motor (pdfLaTeX, XeLaTeX veya LuaLaTeX) belgeye göre seçilir. Çince belgeler de desteklenir (ctex, xeCJK).
- **Kaynak ve PDF** — Ayrı bir pencerede de açılabilen, iki yönlü SyncTeX destekli PDF önizlemesi. Derleme hatalarının altı kaynakta çizilir ve anlaşılır ipuçları verilir.
- **PDF** — PDF’de arama yapın, yakınlaştırın veya iki sayfayı yan yana okuyun. Derleme durumuna tıklayarak hataları, uyarıları ve tam günlüğü görüntüleyin ya da `output.bbl` gibi dosyaları indirin.

<a id="configure"></a>
## İş birliği

Diğer yazarların imleçlerini izleyin, yorumlarda veya proje sohbetinde tartışın, önerileri kabul veya reddedin. Geçmişteki sürümleri karşılaştırın.

- **Davetler** — Yönetici her yeni üye için tek kullanımlık bir bağlantı oluşturur. Ekip yöneticileri davet ettikleri kişileri yönetir.
- **Gruplar** — Laboratuvar bir tez şablonunu grupla paylaşabilir. Her öğrenci bu şablondan ayrı bir proje oluşturur. Ortak bir makaleyi aynı grupla paylaştığınızda yeni üyeler bu projede grubun rolünü devralır.
- **Paylaş** — Ortak yazarlara düzenleme yetkisi verin ve bir meslektaşınızı incelemeye davet edin. İnceleyenler yorum yazıp değişiklik önerebilir. Hangi önerilerin uygulanacağına editörler karar verir.
- **Geçmiş** — Göndermeden önce açıklama ekleyerek bir sürüm kaydedin. Geçmişte tek bir sürümün değişikliklerini geri alırken daha sonraki çakışmayan düzenlemeleri koruyabilirsiniz.
- **Git** — Projeyi kişisel bir erişim belirteciyle klonlayıp yerel olarak düzenleyin. Tarayıcıda değişiklik yapıldıysa `main` dalına göndermeden önce bu değişiklikleri çekin.
- **Kaydetme ve kurtarma** — Sunucunun değişiklikleri kaydettiğini kontrol edin. Bağlantı kesilirse tarayıcı yerel bir kopya tutabilir.
- **Depolama ve yedekler** — bir WebDAV klasörüne (Nextcloud, bir NAS…) günlük veya haftalık yedekler.
- **Bakım** — ColTex CLI ile hizmetleri denetleyebilir, yarım kalan güncellemeleri sürdürebilir ve başlatma sorunlarını inceleyebilirsiniz.

## YZ ajanı

Kaynakta veya PDF’de metin seçip YZ ajanından düzenlemesini isteyin. Elle onay modunda ajan, incelemenizden önce özel bir taslakta deneme derlemesi yapar. Ajan, derleme günlüğünden hataların nedenini de araştırabilir.

- **Sohbetler** — Bir soruda birkaç alıntı kullanın veya yanıtın bir bölümünü seçip yeni bir soru sorun. Sohbetleri arayın, istediğiniz soruya atlayın, tam ekrana geçin, bağlam kullanımını izleyin ve `/compact` ile uzun sohbetleri özetleyin.
- **İzinler** — Elle onay modunda son değişiklikleri veya bekleyenlerin tümünü görüp seçtiklerinizi uygulayın. Otomatik mod yanıt bitince taslağı uygular. Tam erişim ayrıca dosyaları hemen silmeye, taşımaya ve yeniden adlandırmaya izin verir.
- **Derleme denetimi** — Uygulama önce bir sürüm kaydeder ve yeniden derler. Derleme kötüleşirse değişiklik otomatik olarak geri alınır.
- **Skill** — Ekibin yazım kurallarını bir skill olarak kaydedip her projede `/lab-style` ile çağırın.
- **YZ hizmetleri** — Yönetici modelleri API anahtarı veya desteklenen bir abonelik ile bağlayabilir. Kendi sunucunuzda Ollama veya vLLM de kullanabilirsiniz.
- **Model seçimi** — Otomatik model seçiminde Judge her isteği Light veya Strong modeline yönlendirir. Yönetici her rolün akıl yürütme düzeyini ayarlar ve denenmiş [Pi çalışma zamanı sürümleri](../docs/i18n/tr/operations/pi-runtime.md) arasında geçiş yapabilir.
- **YZ grupları** — Model erişimini gruba göre yönetin, kişi başına kullanımı izleyin ve günlük, haftalık veya aylık sınırlar belirleyin.
- **MCP** — Sınırlı yetkilere sahip bir erişim belirteciyle Codex, Claude Code veya Cursor bağlayın. Manuel modda mevcut dosyalardaki düzenlemeler değişiklik önerisi olarak görünür.

Web araması varsayılan olarak kapalıdır. Geçerli sohbette açıldığında elle onay gerekir. Sohbette web içeriği kullanıldıysa aramayı kapatsanız bile bu koşul sürer.

Projeler ve geçmiş sunucunuzda saklanır. TeX ağ erişimi olmayan bir kapsayıcıda çalışır. Harici YZ sağlayıcılarına istemler ve ilgili proje içeriği, arama hizmetlerine ise sorgular gönderilebilir.

<a id="guides"></a>
## Kılavuzlar

[Çevrimiçi belgeleri web sitemizden okuyun](https://coltexeditor.github.io/tr/docs/). Kullandığınız sürüm için profil menüsünden **Yardım belgeleri** bölümünü açın.

[Yazım ve inceleme](../docs/i18n/tr/guides/writing.md) · [Ekip ayarları](../docs/i18n/tr/guides/teams.md) · [Çalıştırma ve bakım](../docs/i18n/tr/guides/maintenance.md) · [Tüm belgeler](../docs/i18n/tr/README.md) · [Kaynaktan derleme (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Teşekkürler

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex onun günlük ayrıştırıcısını ve ipuçlarını, LaTeX dil desteğini, görsel düzenleyicisini, tablo düzenleyicisini, yazım denetimini ve sözcük sayımını aktarır. Aktarılan her dosya [NOTICE](../NOTICE) içinde listelenmiştir.
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — YZ ajanının arkasındaki model sağlayıcıları ve ajan döngüsü.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — sağlayıcı sağlığı takibi ve otomatik model seçimi ondan uyarlanmıştır.
- [Yjs](https://github.com/yjs/yjs) ve [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — sağlayıcı logoları. Ticari markalar sahiplerine aittir ve yalnızca hizmeti tanımlar.

<a id="license"></a>
## Lisans

[AGPL-3.0](../LICENSE). Değiştirilmiş bir ColTex’i bir ağ üzerinden başkalarına sunuyorsanız onlara kaynak kodunu sunmanız gerekir. Üçüncü taraf kodlar kendi lisanslarını korur; bkz. [NOTICE](../NOTICE).
