# Mengelola runtime agen AI

Administrator sistem ColTex mengelola mesin AI di **Layanan AI → Mesin Pi**. Image server hanya menyertakan Pi 1.2.0 yang dapat digunakan secara offline tanpa kunci verifikasi. Versi lain memerlukan kunci publik tepercaya dan saluran rilis bertanda tangan. Pembaruan otomatis dinonaktifkan secara default. Kunci, registri, dan URL paket tidak dapat diubah dari halaman web.

## Beralih versi

Saat **Mesin Pi** dibuka, hanya status lokal server yang dibaca. Pilih **Periksa pembaruan** untuk menyegarkan daftar bertanda tangan tanpa menginstal apa pun. Saat dimulai ulang, server memverifikasi kembali daftar yang tersimpan. Administrator dapat memilih versi apa pun dalam daftar untuk seluruh instans. ColTex mengunduh paket yang belum tersedia hanya setelah peralihan dikonfirmasi.

Di **Kelola versi**, cari berdasarkan nomor versi dan tinjau perubahan model. Konfirmasikan peralihan untuk memantau unduhan di dialog yang sama. Jika Anda menutupnya, pilih **Lihat progres** untuk membukanya kembali.

Pi 1.11.0 dan 1.12.0 dapat diunduh sesuai kebutuhan setelah tercantum dalam indeks bertanda tangan. Memilih versi hanya memuat katalog model publik. Tinjau perubahan tiap penyedia sebelum mengonfirmasi. Perbandingan ini mengecualikan endpoint khusus, tidak menghubungi penyedia, dan tidak memeriksa izin akun. Peralihan diblokir jika ada model untuk perutean Auto yang tidak tersedia.

Versi yang dipilih tetap digunakan setelah server dimulai ulang atau ColTex ditingkatkan. Setelah peralihan berhasil, server menghapus paket lama. Anda selalu dapat kembali ke Pi 1.2.0 saat offline. Untuk kembali ke versi lain, paket harus diunduh lagi.

Jika peningkatan ColTex mendatang mengganti versi bawaan yang Anda pilih secara manual, alat pembaruan mungkin perlu mengunduh versi bertanda tangan yang sama. Jika tidak tersedia, ColTex menggunakan versi bawaan image baru dan menjeda pembaruan otomatis Pi.

Pergantian versi Pi tetap mempertahankan percakapan Agent yang tersimpan. Jika model tidak lagi tersedia, pilih model lain untuk melanjutkan percakapan.

## Ketersediaan pembaruan

Versi di npm bisa lebih baru daripada pembaruan yang tersedia untuk server Anda. ColTex memeriksa rilis baru setiap minggu. Kedua paket Pi harus sudah dirilis setidaknya 24 jam dan lulus uji kompatibilitas sebelum pembaruan diterbitkan. Instans Anda memeriksa kanal bertanda tangan secara terpisah. Untuk pembaruan eksternal, server perlu mengakses GHCR dan server unduhannya. Image server resmi menyertakan kunci verifikasi. Tidak diperlukan pengelola paket atau soket Docker. Proses penerbitan dibahas di [Distribusi runtime Pi](../../../develop/pi-distribution.md).

## Pembaruan otomatis dan pemulihan

Pemeriksaan pertama dijadwalkan lima detik setelah pembaruan otomatis diaktifkan. Jika sudah aktif sebelum mulai ulang, pemeriksaan dilakukan setelah satu menit. Pemeriksaan berikutnya dijalankan 12 jam setelah pemeriksaan sebelumnya selesai. Hanya versi kompatibel yang lebih baru yang diinstal. Instalasi eksternal manual dan otomatis memeriksa tanda tangan, panjang dan digest arsip, kemudian menjalankan worker terisolasi dan memeriksa fungsinya secara luring dengan respons simulasi sebelum beralih. Worker lama menyelesaikan permintaan yang sedang diproses. Jika calon versi baru gagal, mesin yang sedang digunakan tetap aktif. Memilih versi yang lebih lama atau versi bawaan menonaktifkan pembaruan otomatis.

Status penerapan, daftar bertanda tangan, dan arsip versi eksternal yang aktif disimpan di `DATA_DIR/cache/pi`, di luar cadangan proyek. Server mulai menerima koneksi sebelum memulihkan runtime yang tersimpan. Saat dimulai ulang, server membuang berkas sementara dan memverifikasi ulang arsip. Jika pemulihan gagal atau worker aktif berhenti secara tak terduga, ColTex menggunakan versi bawaan dan menjeda pembaruan otomatis. Untuk memaksa kembali ke versi bawaan, hentikan server, pindahkan `DATA_DIR/cache/pi/state.json` ke tempat lain lalu mulai ulang. Jangan hapus data proyek.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
