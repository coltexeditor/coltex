# Menulis dan meninjau makalah

[Semua dokumentasi](../README.md) · [Membentuk tim riset](./teams.md)

## Memulai naskah

Pilih **Proyek baru** untuk memulai artikel kosong atau memakai salah satu dari 60 templat bawaan dalam 12 bidang. Untuk memindahkan naskah dari Overleaf, unduh ZIP sumbernya lalu impor ke ColTex. Anda bisa menautkan berkas dari proyek lain atau URL dan menata proyek dengan tag.

Beralihlah antara penyuntingan sumber dan visual. Gunakan kerangka dokumen untuk berpindah bagian, seret tab untuk mengurutkan berkas dan buka **Cari** untuk mengganti teks di seluruh proyek. Editor juga menyediakan pratinjau persamaan, pemeriksaan ejaan, hitung kata dan pintasan Vim atau Emacs.

| Tindakan | Pintasan |
| --- | --- |
| Buka berkas di baris tertentu | Tekan `Ctrl+P` atau `⌘P`, lalu ketik `main.tex:42` |
| Lompat di dalam berkas saat ini | Ketik `:42` di pemilih yang sama |
| Cari perintah | Ketik `>` di pemilih atau tekan `Ctrl+K` maupun `⌘K` |
| Temukan posisi kursor di PDF | `Ctrl+Alt+J` atau `⌘⌥J` |
| Kembali ke sumber | Klik dua kali pada PDF |

## Memeriksa hasil kompilasi

Secara bawaan, **Pengaturan proyek → Dokumen utama** diatur ke Otomatis. ColTex mengikuti direktif `% !TeX root` yang valid, dokumen mandiri yang sedang dibuka atau dokumen utama yang memuat bab tersebut. Jika ada beberapa dokumen induk, ColTex mengutamakan dokumen bawaan proyek di antaranya, kemudian `main.tex`, lalu jalur yang paling dangkal dan urutan alfabet. Pilih dokumen utama tetap agar digunakan di seluruh proyek.

Kompilator memilih pdfLaTeX, XeLaTeX atau LuaLaTeX berdasarkan isi dokumen. Anda juga bisa memilihnya dalam pengaturan proyek. Kompilasi menggunakan latexmk dalam kontainer tanpa akses jaringan. PDF mendukung pencarian, pembesaran, halaman berdampingan, jendela terpisah dan navigasi dua arah SyncTeX.

Klik status kompilasi di bawah PDF untuk memeriksa kesalahan dan peringatan. Jika kompilasi gagal, PDF terakhir yang berhasil dibuat tetap terlihat. Buka log mentah untuk rinciannya. Di **Berkas kompilasi**, lihat pratinjau, salin atau unduh berkas seperti `output.bbl`, atau unduh semua berkas yang tersedia sebagai ZIP.

## Mengutip dan berbagi

- Tambahkan sitasi dari berkas `.bib` proyek. Di **Referensi**, telusuri Crossref dan arXiv atau tempel DOI maupun ID arXiv. Hubungkan Zotero di **Pengaturan → Layanan sinkronisasi** untuk mengimpor dan menyinkronkan pustaka atau koleksi.
- Buka **Bagikan** untuk menetapkan [peran dalam proyek](./teams.md#berbagi-proyek-dengan-grup). Bahas satu baris dalam komentar, sebut kolaborator atau gunakan obrolan proyek. Terima atau tolak perubahan terlacak di **Tinjauan**. Gunakan **Riwayat** untuk membandingkan versi, menyimpan tonggak dengan pesan atau membatalkan perubahan suatu versi.
- Untuk bekerja secara lokal, buat token Git di **Layanan sinkronisasi** dan kloning proyek dengan alamat di **Pengaturan proyek**. Editor dan pemilik bisa melakukan push ke `main`. Jika proyek bersama berubah sejak pull terakhir, Git menolak push. Tarik perubahan terbaru, selesaikan konflik lalu coba lagi. Lihat [Sinkronisasi proyek dengan Git](../operations/git-bridge.md).
- Konversikan naskah ke templat jurnal lain atau ekspor sebagai PDF, ZIP sumber maupun dokumen Word.

## Meninjau draf AI

Pilih teks sumber atau PDF, lalu pilih **Tanya Agent**. Tambahkan beberapa kutipan, lampirkan kesalahan dari log kompilasi atau kutip sebagian jawaban untuk pertanyaan lanjutan. Obrolan proyek dibagikan kepada kolaborator. Percakapan Agent hanya tersedia bagi akun Anda. Cari berdasarkan judul, lompat ke percakapan tertentu, buka **Hanya agen** untuk memperluas ruang atau gunakan `/compact` untuk meringkas percakapan panjang.

| Izin | Dampak pada draf |
| --- | --- |
| Manual (Bawaan) | Agen menguji kompilasi pada draf privat. Di **Tinjauan**, bandingkan **Perubahan terbaru** dan **Semua perubahan**, pilih suntingan lalu klik **Terapkan yang dipilih**. |
| Otomatis | Agen menerapkan draf setelah menjawab. Jika terjadi konflik atau proses dihentikan, draf tetap tersedia untuk ditinjau. |
| Akses penuh | Juga mengizinkan penghapusan, pemindahan dan penggantian nama berkas secara langsung di luar draf. |

ColTex menyimpan versi sebelum menerapkan draf, mengompilasi ulang dan mengembalikan versi semula jika hasil kompilasi memburuk. Setelah penerapan, Anda dapat memilih **Urungkan**.

Penyedia eksternal dapat menerima perintah dan isi proyek yang relevan. Pencarian web nonaktif secara bawaan. Jika diaktifkan di menu model, kueri dikirim ke layanan pencarian yang dikonfigurasi atau alat pencarian model. Berpindah obrolan atau memuat ulang halaman menonaktifkan pencarian. Peninjauan manual wajib selama pencarian aktif dan tetap wajib dalam percakapan yang telah menggunakan konten web.

Di **Pengaturan → Skill AI**, buat atau impor instruksi yang dapat digunakan kembali dalam format Agent Skills. Panggil Skill dengan `/name`. Untuk memakai agen eksternal melalui MCP, buat token dengan cakupan terbatas di **Layanan sinkronisasi** lalu ikuti petunjuk di **Pengaturan → Agent**. Dalam mode Manual, perubahan MCP pada berkas yang sudah ada menjadi usulan terlacak. Berkas baru langsung dibuat.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
