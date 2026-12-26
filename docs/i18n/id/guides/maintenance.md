# Instalasi dan pemeliharaan

[Semua dokumentasi](../README.md) · [Konfigurasi dan pemulihan server](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Jalankan satu perintah dari [Panduan cepat di README](../../../../readmes/id.md#quick-start). Penginstal meminta bahasa dan edisi TeX Live, memasang rilis stabil terbaru di `~/coltex`, lalu menampilkan alamat untuk dibuka. Kode di direktori ini mungkin memiliki fitur yang lebih baru daripada [rilis terbaru](https://github.com/coltexeditor/coltex/releases/latest). Panduan ini membahas pilihan saat instalasi serta cara menjalankan, memperbarui dan memulihkan instans. Untuk penyimpanan, batas kompilator, pencadangan dan pemulihan, lihat [Konfigurasi dan pemulihan server](../operations/operations.md).

## Opsi instalasi

Gunakan Linux atau macOS dengan Docker, sedikitnya dua inti CPU dan memori 4 GB. Image siap pakai mendukung x86-64 dan ARM64. Di Linux, penginstal juga dapat memasang Docker. Pilih bahasa dan edisi TeX Live saat diminta.

| Edisi | Unduhan | Ukuran total setelah instalasi | Ruang kosong yang disarankan |
| --- | --- | --- | --- |
| Standard (bawaan) | Sekitar 3 GB | Sekitar 12 GB | 20 GB |
| Full | Sekitar 8 GB | Sekitar 23 GB | 35 GB |

Kedua edisi menyertakan paket TeX yang sama. Standard menyertakan font umum. Full menambahkan pilihan ketebalan font Noto CJK, kode sumber paket dan buku panduan yang dapat dirujuk agen AI. Beralihlah kapan saja dengan `coltex edition full` atau `coltex edition standard`.

Tambahkan opsi setelah `bash -s --`. Misalnya, untuk memilih edisi Standard dan bahasa Inggris dalam skrip, jalankan perintah berikut.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Opsi | Kegunaan |
| --- | --- |
| `--edition standard` atau `--edition full` | Pilih edisi TeX Live |
| `--lang LANG` | Pilih bahasa untuk instalasi, CLI dan penyiapan awal. Kode yang tersedia meliputi `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` dan `id`. |
| `--dir PATH` | Pilih direktori instalasi |
| `--port 3690` | Tetapkan port host |
| `--domain tex.example.org` | Aktifkan HTTPS melalui Caddy. Arahkan DNS ke server dan buka port 80 dan 443. |
| `--tailscale` | Bergabung ke tailnet dengan tautan masuk atau kode QR |
| `--cloudflare-token TOKEN` | Gunakan Cloudflare Tunnel yang sudah ada. Untuk pengaturan interaktif setelah instalasi, jalankan `coltex cloudflare token` lalu masukkan token saat diminta. |
| `--cloudflare-quick` | Buat URL publik sementara untuk pengujian |
| `--version TAG` | Tentukan tag rilis atau gunakan `main` untuk mengikuti cabang publik saat ini |
| `--images REGISTRY` | Pilih `ghcr`, `aliyun` atau mirror ghcr.io. Instalasi baru biasanya memeriksa kedua registri. |
| `--build` | Buat image secara lokal |
| `--no-start` | Siapkan salinan kode dan konfigurasi tanpa mengunduh image atau memulai layanan |
| `--repo URL` | Gunakan repositori lain, misalnya hasil fork |

## Perintah sehari-hari

Penginstal membuat tautan ke `coltex` di `~/.local/bin` sehingga perintah dapat dijalankan dari direktori mana pun. `coltex help` menampilkan semua perintah dalam bahasa yang dipilih dengan `--lang` saat instalasi.

| Perintah | Fungsi |
| --- | --- |
| `coltex check` | Periksa konfigurasi yang berlaku, akses masuk ke basis data, Valkey, server dan kompilator tanpa mengubah pengaturan atau memulai layanan |
| `coltex recover` | Lanjutkan pemulihan pembaruan yang terputus |
| `coltex repair --dry-run` | Tinjau perbaikan tanpa menerapkannya |
| `coltex status` | Tampilkan kontainer, status respons ColTex dan alamatnya |
| `coltex version` | Tampilkan rilis terpasang atau cabang dan commit |
| `coltex logs [service]` | Ikuti log server atau log `postgres`, `valkey` maupun `compiler` |
| `coltex stop` / `coltex start` | Hentikan instans atau jalankan kembali dengan menerapkan perubahan dalam `.env` |
| `coltex restart` | Mulai ulang hanya kontainer server tanpa menerapkan perubahan dalam `.env` |
| `coltex set-port <PORT>` | Ubah port host di `.env`, buat ulang kontainer server dan tampilkan alamat baru |
| `coltex edition [standard \| full]` | Tampilkan atau ubah edisi TeX Live |
| `coltex help` | Tampilkan semua perintah |

## Pembaruan

`coltex update` beralih ke rilis terbaru dan hanya mengunduh image yang berubah. Konfigurasi serta data tetap tersimpan. Gunakan `coltex update <VERSION>` untuk versi tertentu atau `coltex update main` untuk mengikuti cabang pengembangan.

Biarkan instans berjalan selama pemeriksaan awal. Sebelum memperbarui, siapkan [cadangan yang sudah diverifikasi](../operations/backups.md). Kode baru memeriksa basis data yang ada sebelum mengganti kontainer. Jika gagal, perbaiki pengaturan yang dilaporkan dan ulangi perintah pembaruan yang sama. Direktori instalasi mungkin sudah menunjukkan versi baru saat itu. Unduhan yang terputus juga dapat dicoba lagi.

Pembaruan selesai setelah server merespons, dapat menjalankan kueri PostgreSQL, menjangkau Valkey dan mendeteksi worker dalam antrean kompilasi. Jika server gagal berjalan setelah kontainer diganti, periksa `coltex logs [service]` lalu jalankan `coltex check`. CLI melakukan migrasi tertunda pada salinan basis data. Sebelum keputusan untuk membuka layanan baru, pemulihan berupaya menjalankan kembali instalasi semula. Setelah keputusan tersebut, pemulihan menuntaskan pembaruan agar data baru tidak hilang. Jika terputus, pertahankan direktori instalasi, data dan image, lalu jalankan `coltex recover`. Sebelum memperbarui secara manual, baca [pemulihan saat memperbarui dan instalasi manual versi lama](../operations/operations.md#memperbarui-instalasi-yang-ada).

## Akses jarak jauh

Fitur ini juga tersedia di **Pengaturan → Jaringan** dalam ColTex.

| Perintah | Fungsi |
| --- | --- |
| `coltex tailscale up` | Bergabung ke tailnet dan tampilkan tautan masuk serta kode QR |
| `coltex tailscale status` / `down` / `off` | Lihat status, tinggalkan tailnet atau nonaktifkan Tailscale |
| `coltex cloudflare quick` | Buat alamat publik trycloudflare.com sementara |
| `coltex cloudflare token [TOKEN]` | Gunakan Cloudflare Tunnel dengan domain sendiri dan masukkan token saat diminta |
| `coltex cloudflare status` / `off` | Tampilkan status atau hentikan terowongan |

## Akun dan pemulihan

| Perintah | Fungsi |
| --- | --- |
| `coltex reset-password <email>` | Tetapkan kata sandi baru untuk akun |
| `coltex reset-2fa <email>` | Nonaktifkan verifikasi dua langkah untuk akun |
| `coltex unlock <email \| address>` | Buka blokir akun atau alamat yang terkunci akibat kegagalan masuk |
| `coltex system-admin <email>` | Jadikan akun lain sebagai administrator sistem |
| `coltex cli <command…>` | Jalankan perintah CLI server lainnya, misalnya `coltex cli restore <file>` |

## Konfigurasi, data, dan pengaturan ulang

Pengaturan disimpan di `~/coltex/.env`, termasuk port, `COLTEX_URL`, `TRUST_PROXY`, batas kompilator dan opsi lain dalam [Konfigurasi dan pemulihan server](../operations/operations.md). Data serta proyek berada di `~/coltex/data`. Setelah menyunting `.env`, jalankan `coltex start` untuk membuat ulang kontainer dengan pengaturan baru. Menjalankan `coltex restart` saja tidak menerapkannya. Untuk port, `coltex set-port <PORT>` menangani langkah ini.

Sebelum melakukan tindakan yang menghapus data, periksa [prosedur pencadangan dan pemulihan](../operations/backups.md). Perintah `coltex reset` menghapus data instans (akun, proyek, basis data) dan kembali ke penyiapan awal dengan tetap menyimpan `.env`. Perintah `coltex uninstall` menghapus instans, data, image dan direktori instalasi, tetapi Docker tetap terpasang. Keduanya tidak menghapus objek S3 eksternal atau cadangan WebDAV. Keduanya meminta Anda mengetik nama perintah terlebih dahulu.

## Pemecahan masalah

- Jika pengunduhan penginstal gagal, ulangi perintah instalasi. Jika unduhan pembaruan atau pemeriksaan awal gagal sebelum kontainer berubah, perbaiki masalah yang dilaporkan lalu ulangi perintah `coltex update` yang sama.
- Jika penerapan terputus setelah perubahan dimulai, pertahankan instalasi asli. Tunggu hingga pemulihan aktif selesai atau jalankan `coltex recover`, lalu `coltex check`.
- Jika server gagal berjalan, jalankan `coltex check` dan tinjau perbaikan dengan `coltex repair --dry-run`. Jika pemeriksaan mengonfirmasi kesalahan AOF Valkey, baca [prosedur pemulihan](../operations/operations.md#memulihkan-valkey-setelah-server-mati-mendadak) sebelum menjalankan `coltex repair valkey`.

Jika instalasi gagal, lihat `~/coltex/install.log` atau log di direktori instalasi khusus. Jika unduhan image bermasalah, coba registri lain dengan `--images ghcr` atau `--images aliyun`. Lihat [image siap pakai](../../../develop/distribution.md#prebuilt-images) untuk rincian mirror. Bila instans sedang berjalan, mulailah dengan `coltex status` dan `coltex logs [service]`, lalu lihat [Konfigurasi dan pemulihan server](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
