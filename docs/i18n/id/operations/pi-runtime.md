# Mengelola runtime agen AI

Administrator sistem ColTex mengelola mesin AI di **Layanan AI → Mesin Pi**. Image server hanya menyertakan Pi 1.2.0 yang dapat digunakan secara offline tanpa kunci verifikasi. Versi lain memerlukan kunci publik tepercaya dan saluran rilis bertanda tangan. Pembaruan otomatis dinonaktifkan secara default. Kunci, registri, dan URL paket tidak dapat diubah dari halaman web.

## Beralih versi

Cari berdasarkan nomor versi. Pi 1.11.0 dan 1.12.0 dapat diunduh sesuai kebutuhan setelah tercantum dalam indeks bertanda tangan. Memilih versi hanya memuat katalog model publik. Tinjau perubahan tiap penyedia sebelum mengonfirmasi. Perbandingan ini mengecualikan endpoint khusus, tidak menghubungi penyedia, dan tidak memeriksa izin akun. Peralihan diblokir jika ada model untuk perutean Auto yang tidak tersedia.

Setelah dikonfirmasi, server mengunduh paket bertanda tangan jika diperlukan. Pilihan tetap berlaku setelah server dimulai ulang. Anda dapat kembali ke versi bawaan atau versi sebelumnya dalam cache saat offline. Tanpa kunci tepercaya, hanya versi bawaan yang dapat dijalankan.

Pergantian versi Pi tetap mempertahankan percakapan Agent yang tersimpan. Jika model tidak lagi tersedia, pilih model lain untuk melanjutkan percakapan.

## Ketersediaan pembaruan

Versi di npm bisa lebih baru daripada pembaruan yang tersedia untuk server Anda. ColTex memeriksa rilis baru setiap minggu. Kedua paket Pi harus sudah dirilis setidaknya 24 jam dan lulus uji kompatibilitas sebelum pembaruan diterbitkan. Instans Anda memeriksa kanal bertanda tangan secara terpisah. Untuk pembaruan eksternal, server perlu mengakses GHCR dan server unduhannya. Image server resmi menyertakan kunci verifikasi. Tidak diperlukan pengelola paket atau soket Docker. Proses penerbitan dibahas di [Distribusi runtime Pi](../../../develop/pi-distribution.md).

## Pembaruan otomatis dan pemulihan

Pemeriksaan pertama dijadwalkan lima detik setelah pembaruan otomatis diaktifkan. Jika sudah aktif sebelum mulai ulang, pemeriksaan dilakukan setelah satu menit. Pemeriksaan berikutnya dijalankan 12 jam setelah pemeriksaan sebelumnya selesai. Hanya versi kompatibel yang lebih baru yang diinstal. Instalasi eksternal manual dan otomatis memeriksa tanda tangan, panjang dan digest arsip, kemudian menjalankan worker terisolasi dan memeriksa fungsinya secara luring dengan respons simulasi sebelum beralih. Worker lama menyelesaikan permintaan yang sedang diproses. Jika calon versi baru gagal, mesin yang sedang digunakan tetap aktif. Memilih versi yang lebih lama, versi sebelumnya, atau versi bawaan menonaktifkan pembaruan otomatis.

Status penerapan serta arsip versi aktif dan sebelumnya disimpan di `DATA_DIR/cache/pi`, di luar cadangan proyek. Server mulai menerima koneksi sebelum memulihkan runtime yang tersimpan. Saat dimulai ulang, server membuang berkas sementara dan memverifikasi ulang arsip. Jika pemulihan gagal atau worker aktif berhenti secara tak terduga, ColTex menggunakan versi bawaan dan menjeda pembaruan otomatis. Untuk memaksa kembali ke versi bawaan, hentikan server, pindahkan `DATA_DIR/cache/pi/state.json` ke tempat lain lalu mulai ulang. Jangan hapus data proyek.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->
