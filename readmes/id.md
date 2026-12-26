<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Editor LaTeX kolaboratif yang di-hosting sendiri, dengan agen AI bawaan</strong><br>
  Tulis makalah bersama secara real time, diskusikan perubahan langsung pada teks, lalu periksa tata letak di PDF di sebelahnya.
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
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd><b>Bahasa Indonesia</b></kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/id/">Situs dan demo</a> · <a href="#quick-start">Mulai cepat</a> · <a href="#configure">Kolaborasi</a> · <a href="https://coltexeditor.github.io/id/docs/">Panduan</a> · <a href="../CHANGELOG.md">Catatan perubahan</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Rilis terbaru"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Mulai cepat

Sudah diundang? Buka tautan di peramban. Hanya pengelola server yang perlu memasang ColTex.

Untuk edisi standar, siapkan Linux atau macOS dengan Docker, 2 inti CPU, memori 4 GB, dan ruang kosong 20 GB.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Pilih bahasa dan edisi TeX Live. Setelah instalasi selesai, buka alamat yang ditampilkan di terminal untuk membuat akun administrator. Gunakan HTTPS, Tailscale, atau Cloudflare Tunnel untuk akses jarak jauh.

Di komputer host, buka `http://localhost:3690`. Port ini mungkin juga dapat diakses lewat LAN. Untuk membatasi akses ke komputer ini, atur `COLTEX_BIND=127.0.0.1` di `.env` lalu jalankan `coltex start`. Nonaktifkan juga terowongan dan proksi balik.

<a id="why"></a>
<a id="features"></a>
## Penulisan dan referensi

Impor ZIP dari Overleaf atau pilih salah satu dari 60 templat, termasuk IEEE, ACM, Springer LNCS, Elsevier, dan REVTeX. Jika beralih jurnal, Anda dapat mengonversi naskah ke templat baru. Ekspor makalah sebagai PDF, ZIP berisi berkas sumber, atau dokumen Word.

- **Editor** — Editor kode sumber (CodeMirror) dan editor visual dengan editor tabel dan dialog gambar dari Overleaf, bilah alat, palet simbol, kerangka, dan breadcrumb.
- **Alat bantu penulisan** — Pelengkapan LaTeX, pemeriksaan kode, pratinjau persamaan, pemeriksaan ejaan dalam banyak bahasa, jumlah kata, cari dan ganti di seluruh proyek, serta tombol Vim atau Emacs.
- **Navigasi** — Seret tab untuk mengubah urutannya. Tekan `Ctrl+P` (`⌘P` di Mac), lalu ketik `main.tex:42` untuk menuju baris 42 atau `>` untuk mencari perintah.
- **Referensi** — Kutip dari berkas `.bib`, tempel DOI atau ID arXiv, atau cari di Crossref dan arXiv. Sinkronkan koleksi Zotero untuk memperbarui daftar pustaka.

## Kompilasi dan pratinjau PDF

- **Pengaturan proyek** — Saat Anda membuka sebuah bab, ColTex menemukan dokumen utama yang memuatnya. Anda juga bisa menetapkannya di pengaturan proyek.
- **Kompiler** — Kompilasi dengan latexmk di atas TeX Live lengkap. Mesinnya (pdfLaTeX, XeLaTeX, atau LuaLaTeX) dipilih berdasarkan dokumen, termasuk bahasa Tionghoa (ctex, xeCJK).
- **Sumber dan PDF** — Pratinjau PDF dengan SyncTeX dua arah, juga di jendela terpisah. Galat kompilasi digarisbawahi di kode sumber, dengan petunjuk dalam bahasa sehari-hari.
- **PDF** — Cari teks di PDF, atur perbesaran, atau baca dua halaman berdampingan. Klik status kompilasi untuk melihat galat, peringatan, dan log lengkap atau mengunduh berkas seperti `output.bbl`.

<a id="configure"></a>
## Kolaborasi

Ikuti kursor rekan penulis, bahas teks lewat komentar atau obrolan proyek, lalu terima atau tolak saran. Bandingkan versi di riwayat.

- **Undangan** — Administrator membuat tautan sekali pakai untuk setiap anggota baru. Administrator tim mengelola orang yang mereka undang.
- **Grup** — Laboratorium dapat membagikan templat tesis kepada grup agar setiap mahasiswa membuat proyek sendiri. Jika sebuah makalah dibagikan kepada grup yang sama, anggota baru mewarisi peran grup dalam proyek tersebut.
- **Bagikan** — Beri rekan penulis izin menyunting dan undang kolega sebagai peninjau. Peninjau dapat berkomentar dan mengusulkan perubahan. Penyunting memilih usulan yang diterima.
- **Riwayat** — Simpan versi dengan catatan sebelum mengirim naskah. Di riwayat, Anda dapat membatalkan perubahan dari satu versi sambil mempertahankan suntingan berikutnya yang tidak bertentangan.
- **Git** — Klon proyek dengan token pribadi untuk menyuntingnya di komputer Anda. Jika ada perubahan di peramban, tarik perubahan tersebut sebelum mengirim hasil suntingan ke `main`.
- **Penyimpanan dan pemulihan** — Pastikan server sudah menyimpan perubahan. Saat koneksi terputus, peramban mungkin menyimpan salinan lokal.
- **Penyimpanan & cadangan** — pencadangan harian atau mingguan ke folder WebDAV (Nextcloud, NAS…).
- **Pemeliharaan** — Gunakan CLI ColTex untuk memeriksa layanan, melanjutkan pembaruan yang terputus, dan mendiagnosis kegagalan saat memulai.

## Agen AI

Pilih teks dalam sumber atau PDF dan minta agen AI menyuntingnya. Dalam mode manual, agen menguji kompilasi draf pribadi sebelum Anda meninjau perubahan. Agen juga dapat menelusuri penyebab galat dari log kompilasi.

- **Percakapan** — Kutip beberapa bagian dalam satu pertanyaan atau pilih bagian jawaban untuk bertanya lebih lanjut. Cari obrolan, lompat ke pertanyaan tertentu, buka layar penuh, lihat penggunaan konteks, dan ringkas obrolan panjang dengan `/compact`.
- **Izin** — Mode manual menampilkan perubahan terbaru atau semua perubahan tertunda agar Anda bisa menerapkan pilihan Anda. Mode otomatis menerapkan draf saat jawaban selesai. Akses penuh juga memungkinkan penghapusan, pemindahan, dan penggantian nama berkas seketika.
- **Pemeriksaan kompilasi** — Penerapan menyimpan versi terlebih dahulu lalu mengompilasi ulang. Jika hasil kompilasi memburuk, perubahan dikembalikan secara otomatis.
- **Skill** — Simpan pedoman penulisan tim sebagai skill dan panggil dengan `/lab-style` di proyek mana pun.
- **Layanan AI** — Administrator dapat menghubungkan model melalui kunci API atau langganan yang didukung, atau memakai server sendiri seperti Ollama atau vLLM.
- **Pemilihan model** — Dalam pemilihan model otomatis, Judge mengarahkan permintaan ke Light atau Strong. Administrator mengatur tingkat penalaran setiap peran dan memilih versi [runtime Pi](../docs/i18n/id/operations/pi-runtime.md) yang sudah diuji.
- **Grup AI** — Kelola akses model per grup, pantau penggunaan per orang, dan tetapkan batas harian, mingguan, atau bulanan.
- **MCP** — Hubungkan Codex, Claude Code, atau Cursor dengan token berakses terbatas. Dalam mode manual, suntingan pada berkas yang sudah ada muncul sebagai usulan perubahan.

Pencarian web nonaktif secara bawaan. Mengaktifkannya dalam obrolan mewajibkan tinjauan manual. Jika obrolan sudah menggunakan konten web, tinjauan tetap wajib setelah pencarian dinonaktifkan.

Server menyimpan proyek dan riwayat. TeX berjalan di kontainer tanpa akses jaringan. Penyedia AI eksternal dapat menerima instruksi dan isi proyek yang relevan. Layanan pencarian menerima kueri.

<a id="guides"></a>
## Panduan

[Baca dokumentasi daring di situs web kami](https://coltexeditor.github.io/id/docs/). Untuk versi yang Anda gunakan, buka **Dokumentasi bantuan** dari menu profil.

[Penulisan dan peninjauan](../docs/i18n/id/guides/writing.md) · [Pengaturan tim](../docs/i18n/id/guides/teams.md) · [Menjalankan dan memelihara](../docs/i18n/id/guides/maintenance.md) · [Semua dokumentasi](../docs/i18n/id/README.md) · [Membangun dari sumber (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Ucapan terima kasih

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex mem-port pengurai log dan petunjuknya, dukungan bahasa LaTeX, editor visual, editor tabel, pemeriksaan ejaan, dan penghitung kata. Setiap file yang di-port tercantum di [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — penyedia model dan loop agen di balik agen AI.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — pemantauan kesehatan penyedia dan pemilihan model otomatis diadaptasi darinya.
- [Yjs](https://github.com/yjs/yjs) dan [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — logo penyedia. Merek dagang adalah milik pemiliknya masing-masing dan hanya mengidentifikasi layanannya.

<a id="license"></a>
## Lisensi

[AGPL-3.0](../LICENSE). Jika Anda menjalankan ColTex yang telah dimodifikasi untuk orang lain melalui jaringan, Anda wajib menawarkan kode sumbernya kepada mereka. Kode pihak ketiga tetap memakai lisensinya sendiri; lihat [NOTICE](../NOTICE).
