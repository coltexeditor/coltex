# Penyimpanan proyek

[Semua dokumentasi](../README.md) · [Konfigurasi dan pemulihan server](./operations.md)

## Menyimpan berkas proyek di S3

Anda dapat memakai layanan yang kompatibel dengan S3 seperti AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage dan SeaweedFS. Untuk layanan `server`, tambahkan pengaturan berikut ke `.env` di direktori yang sama dengan `docker-compose.yml`.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

Bucket harus sudah tersedia. Saat dimulai, server memeriksa bucket dan menolak berjalan jika tidak bisa menjangkaunya.

Kompilator tidak memiliki akses internet. Sebelum setiap kompilasi, server menyalin berkas proyek terkini dari bucket ke `DATA_DIR/projects`, hanya untuk berkas yang berubah. Dalam mode S3, direktori tersebut berfungsi sebagai cache. Riwayat dan hasil kompilasi tetap berada di disk lokal. Jika inventaris salinan rusak, server memindahkan berkas lama ke `DATA_DIR/projects/.invalid-<project>-*` sebelum membuat ulang salinan dari bucket. Lihat jalur tepatnya di log server. Jaga privasi direktori ini dan periksa proyek hasil pemulihan sebelum mengosongkan ruang tambahan tersebut.

### Memindahkan instans ke S3

1. Hentikan server dengan `docker compose stop server`.
2. Tambahkan pengaturan S3 di atas.
3. Salin proyek dengan `docker compose run --rm server node src/cli.ts copy-storage`. Proyek yang sudah ada di bucket dilewati. Berkas lokal tidak dihapus.
4. Mulai server dengan `docker compose up -d server`.

## Penyimpanan yang terputus

Saat dimulai, server mengulangi operasi penyimpanan yang belum selesai dari `DATA_DIR/pending-saves`. Jika dokumen sudah dihapus, catatannya disimpan dalam subdirektori `orphan-*` dan lokasinya dicatat di log. Catatan ini mungkin memuat teks sumber privat. Pastikan dokumen memang dihapus dan periksa cadangan sebelum membuang salinan apa pun. Catatan yang menunjuk ke proyek lain menghentikan pemulihan agar masalahnya dapat diselidiki.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
