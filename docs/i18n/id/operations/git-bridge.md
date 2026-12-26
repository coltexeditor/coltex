# Sinkronisasi proyek dengan Git

[Semua dokumentasi](../README.md) · [Konfigurasi dan pemulihan server](./operations.md)

Salin URL klon dari pengaturan proyek (`<your ColTex address>/api/git/<project id>.git`). Gunakan nama pengguna apa saja dan token pribadi dari **Pengaturan → Layanan sinkronisasi** sebagai kata sandi. Pilih akses Git dan batasi ke proyek yang diperlukan. Token khusus MCP tidak dapat digunakan untuk autentikasi Git. Pakai pengelola kredensial sistem operasi dan hindari memasukkan token ke URL.

- Untuk mengkloning dan menarik perubahan, Anda memerlukan akses proyek. Token hanya baca sudah cukup.
- Untuk mendorong perubahan, Anda memerlukan token dengan izin tulis serta peran pemilik atau editor. Cakupan token dan keanggotaan proyek saat ini harus sama-sama mengizinkan tindakan tersebut.
- Hanya push fast-forward ke `main` yang diterima. Tarik dan gabungkan perubahan yang dibuat di peramban sebelum mencoba lagi.
- Jika autentikasi gagal, periksa tujuan, masa berlaku dan cakupan token. Cabut token yang hilang di **Layanan sinkronisasi**. Ganti token yang kedaluwarsa atau dicabut, lalu hapus kredensial lama dari pengelola kredensial.

Jika memakai proksi balik, pastikan `/api/git/` mengizinkan isi permintaan berukuran besar untuk mengirim gambar dan PDF.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
