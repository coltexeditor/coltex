# Membentuk tim riset

[Semua dokumentasi](../README.md) · [Menulis dan meninjau makalah](./writing.md)

Laboratorium dapat mengundang peneliti sekali saja, membagikan makalah kepada grup laboratorium dan memberi peninjau akses hanya ke makalah itu. Mulai dari **Pengaturan** di menu avatar.

## Mengundang pengguna ke server

Akun pertama adalah administrator sistem. Di **Kelola pengguna → Undangan**, buat tautan sekali pakai, tetapkan masa berlaku dan bila perlu batasi tautan ke satu alamat email. Salin tautan dengan alamat yang dapat dijangkau penerima. Cabut tautan yang tidak digunakan dari halaman yang sama.

Administrator sistem mengelola seluruh instans dan dapat menunjuk admin untuk mengelola tim masing-masing. Admin tim dapat mengundang anggota dan mengelola orang yang mereka undang. Pengguna yang sudah memiliki akun dapat langsung menerima undangan grup.

## Berbagi proyek dengan grup

1. Siapa pun yang memiliki akun dapat membuka **Pengaturan → Grup**, membuat grup dan mengundang pengguna yang sudah terdaftar berdasarkan nama atau email.
2. Penerima menyetujui undangan di **Grup → Undangan**. Undangan yang masih tertunda belum memberikan akses grup.
3. Di dalam proyek, pemilik membuka **Bagikan**, memilih grup yang diikutinya, menentukan peran dan mengeklik **+**. Pemilik juga bisa langsung mengundang satu akun.

| Peran dalam proyek | Hak anggota |
| --- | --- |
| Pelihat | Membaca, memberi komentar, mengompilasi dan mengunduh |
| Peninjau | Juga mengusulkan perubahan teks sebagai saran terlacak |
| Editor | Menyunting dan mengelola berkas secara langsung serta menerima atau menolak saran |
| Pemilik | Mengelola anggota, mengalihkan kepemilikan dan menghapus proyek |

Anggota baru mewarisi peran grup saat bergabung. Saat keluar, akses melalui grup tersebut dicabut. Izin perorangan dapat memberikan peran berbeda dan tidak bergantung pada keanggotaan grup. Untuk mencabut akses seseorang, periksa entri grup dan perorangan di **Bagikan**.

Administrator dapat menerbitkan proyek miliknya sebagai templat dan membagikannya kepada grup mereka. Laboratorium dapat memelihara satu templat tesis agar setiap anggota bisa memulai proyek terpisah darinya.

## Memberikan akses AI kepada tim

Grup AI menentukan model dan batas penggunaan secara terpisah dari pembagian akses proyek.

1. Administrator sistem menghubungkan penyedia di **Pengaturan → Pengelolaan AI → Layanan AI**. Pilihannya mencakup kunci API, login dengan langganan yang didukung serta endpoint yang dihosting sendiri seperti Ollama, vLLM dan LM Studio.
2. Di **Penggunaan & akses AI**, buat grup AI, pilih model dan tetapkan anggota. Pantau penggunaan per orang serta tetapkan batas harian, mingguan atau bulanan. Hanya administrator sistem yang bisa memakai agen AI bawaan tanpa grup AI.
3. Untuk pemilihan model otomatis, konfigurasikan Judge, Light dan Strong serta tingkat penalaran masing-masing. Judge merutekan permintaan ke Light atau Strong. Pemilihan runtime dibahas dalam [panduan Pi](../operations/pi-runtime.md).

Izin proyek tetap berlaku. Pembaca dan peninjau yang memiliki akses AI dapat bertanya, tetapi agen AI bawaan tidak dapat mengubah proyek tersebut atas nama mereka.

## Mengelola instans

- **Akun** memuat verifikasi dua langkah dan aktivitas login pribadi. Administrator sistem dapat meninjau login seluruh instans dan mengakhiri sesi di **Catatan masuk**.
- **Ringkasan** menunjukkan total penggunaan CPU dan memori oleh server ColTex, kompilator, PostgreSQL serta Valkey.
- Kelola Tailscale dan Cloudflare Tunnel di **Jaringan**. Di **Penyimpanan & cadangan**, jadwalkan pencadangan WebDAV dengan enkripsi opsional. Untuk penyimpanan lokal atau yang kompatibel dengan S3 serta pemulihan, lihat [penyimpanan proyek](../operations/storage.md) dan [pencadangan dan pemulihan](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
