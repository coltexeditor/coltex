# Pencadangan dan pemulihan

[Semua dokumentasi](../README.md) · [Konfigurasi dan pemulihan server](./operations.md)

## Pencadangan

Di **Pengaturan → Penyimpanan & cadangan**, administrator dapat menentukan folder WebDAV di Nextcloud, ownCloud, NAS (Synology, QNAP), Apache atau nginx WebDAV, maupun `rclone serve webdav`. Untuk Nextcloud, gunakan URL seperti `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` dan kata sandi aplikasi. Pilih **Uji koneksi** untuk memastikan ColTex bisa membuat dan menghapus berkas di sana.

Setiap cadangan berupa satu berkas `coltex-backup-<date>-<time>.zip` dengan waktu UTC. Isinya mencakup salinan basis data, berkas dan riwayat setiap proyek, serta repositori penghubung Git agar klon lama tetap bisa menarik perubahan setelah pemulihan. Anda dapat langsung mencadangkan atau menjadwalkannya setiap hari atau minggu pada waktu tertentu. Setelah pencadangan berhasil, cadangan lama yang melebihi jumlah yang ditetapkan dihapus dari folder. Berkas lain tidak terpengaruh.

### Enkripsi

Arsip yang dilindungi kata sandi memakai AES-256 dan berakhiran `.zip.enc`. Simpan kata sandi secara terpisah. Tanpa kata sandi, arsip tidak dapat dibuka.

| Kunci rahasia instans | Yang perlu disimpan |
| --- | --- |
| Dibuat oleh ColTex, cadangan terenkripsi | Arsip menyertakan kunci yang dibuat. Simpan arsip dan kata sandinya. |
| Dibuat oleh ColTex, cadangan tanpa enkripsi | Arsip tidak menyertakan kunci. Simpan `DATA_DIR/.secret` asli dengan aman jika kuncinya masih dibutuhkan. |
| Diberikan melalui `COLTEX_SECRET` | Kedua jenis arsip tidak menyertakan nilai ini. Berikan kunci asli kepada proses pemulihan dan server yang berjalan. Berkas Compose bawaan tidak meneruskannya dari `.env`. |

Jika kunci rahasia server hasil pemulihan berbeda, pengguna harus masuk lagi dan layanan AI perlu disambungkan kembali. Jika verifikasi dua langkah menghalangi pengguna masuk, verifikasi identitasnya lalu jalankan `coltex reset-2fa <email>` untuk setiap akun terkait. Tindakan ini menghapus autentikator dan kode pemulihan lama. Minta pengguna mengatur ulang verifikasi dua langkah di **Pengaturan → Akun** dan menyimpan kode pemulihan baru.

Gunakan alat standar berikut untuk membuka cadangan terenkripsi.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Ruang sementara

Sediakan ruang lokal untuk salinan basis data, snapshot berkas proyek (termasuk sumber dari S3), riwayat Git, bundel dan arsip. Git dapat berbagi objek yang tidak berubah pada sistem berkas yang sama. Operasi penyimpanan mungkin harus menunggu saat server membuat snapshot. Pengemasan Git, kompresi ZIP, enkripsi dan pengunggahan dilakukan setelah kunci tulis dilepas.

### Pemulihan

Pulihkan ke instalasi baru dengan basis data dan direktori data kosong. Server boleh sudah pernah dijalankan asalkan belum ada yang mendaftar. Tujuan penyimpanan objek juga harus kosong. Sediakan ruang untuk salinan arsip yang didekripsi, berkas hasil ekstraksi, riwayat dan basis data PostgreSQL. Setelah dekripsi, CLI memeriksa ruang pada sistem berkas data dengan memperhitungkan dump SQL, isi arsip yang diekstrak, bundel Git dan alokasi berkas. Perkiraan untuk PostgreSQL hanya sebagai acuan. Periksa ruang untuk tabel, indeks dan WAL pada volumenya secara terpisah. Saat proyek diunduh, snapshot sementara yang privat juga digunakan hingga aliran unduhan ditutup.

Jika pemulihan terhenti setelah mulai mengubah tujuan, penanda `.restore-in-progress` akan mencegah server dimulai atau diperbarui. Simpan cadangan dan tujuan yang gagal untuk diperiksa. Coba lagi dengan basis data, direktori data dan tujuan penyimpanan yang baru. Menghapus penanda secara manual dapat membuat data yang belum lengkap bisa diakses.

1. Instal ColTex pada mesin baru dengan versi yang sama atau lebih baru dan konfigurasi penyimpanan yang akan digunakan di sana. Jangan membuat akun.
2. Hentikan server dengan `docker compose stop server`.
3. Letakkan berkas cadangan di `./data/`.
4. Untuk arsip terenkripsi, baca kata sandi di Bash tanpa menampilkannya atau menyimpannya di riwayat shell. Variabel dihapus saat subshell berakhir.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Untuk arsip tanpa enkripsi, hilangkan `-e COLTEX_BACKUP_PASSWORD` dan gunakan nama berkas `.zip`. CLI memulihkan basis data, berkas proyek, riwayat dan kunci rahasia instans jika disertakan. CLI menolak menimpa data proyek yang sudah ada.
5. Sebelum memulai server, periksa kunci rahasia sesuai tabel di atas. Jalankan `docker compose up -d server`. Versi ColTex yang lebih baru menerapkan migrasi saat dimulai. Jalankan `coltex check`, lalu uji proses masuk, akses ke proyek hasil pemulihan dan kompilasi contoh.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
