# Agen AI

Buka **Agent** di kiri. Administrator menentukan akses model. **Obrolan** dibagikan dengan tim proyek. Percakapan Agent bersifat pribadi.

## Apa yang dilakukannya

Pilih kalimat di sumber atau PDF lalu klik **Tanya Agent**. Ulangi untuk menambahkan kutipan lain. Pilih bagian jawaban dan klik **Tanya lagi** untuk bertanya lebih lanjut. Buka daftar di atas kotak masukan dan hapus kutipan dengan ×. Memilih teks saja tidak melampirkannya. Klik rujukan seperti `main.tex:12` untuk membuka kode sumber.

- Menjawab pertanyaan LaTeX dan menjelaskan kode yang dipilih.
- Menjelaskan atau memperbaiki galat kompilasi (log juga memiliki tombol "Perbaiki dengan AI").
- Menulis ulang, memoles, atau menerjemahkan bagian yang dipilih.
- Memberikan gambaran umum proyek, menemukan label yang tidak pernah dirujuk, dan sebagainya.
- Melihat halaman PDF untuk memeriksa tata letak, seperti gambar dan tabel di kolomnya atau persamaan yang melewati batas (dengan model yang dapat melihat gambar).

Pesan menyertakan jalur berkas dan baris kursor jika tersedia. Klik jumlah kesalahan untuk mengecualikan diagnostik atau gunakan tombol di samping satu kesalahan dalam log. Menambah kutipan menonaktifkan diagnostik. Klik jumlah kesalahan untuk menyertakannya kembali.

Dalam satu pesan, agen AI bisa menjalankan hingga 60 langkah (membaca, mengedit, mengompilasi, mencari…). Saat sampai di sana, ia berhenti dan memberi tahu apa yang sudah dan belum dikerjakan; kirim “lanjutkan” agar ia meneruskan.

## Izin

Ubah **Izin** di **Pengaturan** → **Agent** atau menu model. Izin yang berlaku terlihat di bawah kotak masukan. Hindari menyunting baris yang sama secara bersamaan.

- **Manual** (bawaan): perubahan agen AI masuk ke draf, dan tidak ada yang berubah sampai Anda menerapkannya.
  1. **Tinjauan** — **Perubahan terbaru** menampilkan suntingan terakhir pada draf. **Semua perubahan** menampilkan semua suntingan yang menunggu persetujuan. Klik nomor baris di sana untuk membuka teks asli. Jika teks belum berubah, dalam mode kode Anda dapat menolak atau memilih kembali perubahan di samping baris. Berkas baru berubah setelah pilihan diterapkan. Gunakan panah untuk menelusuri perubahan, komentar, atau perbedaan dalam riwayat.
  2. Pilih perubahan di **Semua perubahan** lalu klik **Terapkan yang dipilih**. Perubahan yang tidak dipilih akan dibuang.
  3. **Terapkan yang dipilih** menyimpan versi, menerapkan perubahan lalu mengompilasi. Jika galat bertambah atau PDF hilang, hanya perubahan yang aman dibatalkan yang akan diurungkan. Periksa konflik pada hasilnya. Menghentikan kompilasi pemeriksaan tidak membatalkan perubahan yang diterapkan.
  4. **Urungkan** melewati berkas yang berkonflik. Periksa kartu hasil untuk melihat perubahan yang dibatalkan.
- **Otomatis** — Draf diterapkan begitu jawaban selesai dengan pemeriksaan dan opsi urungkan yang sama. Jika Anda menghentikan jawaban atau baris yang sama berubah, draf menunggu tinjauan.
- **Akses penuh**: seperti Otomatis, dan agen AI juga dapat menghapus, memindahkan, dan mengganti nama file. Tindakan ini langsung dilakukan, tidak masuk ke draf; sebuah versi disimpan sebelum tindakan pertama dalam setiap jawaban. Jawaban mencantumkannya bersama file yang diubah.

Pelihat dan peninjau dapat bertanya kepada agen AI, tetapi agen itu tidak dapat mengubah apa pun untuk mereka.

## Web

Pencarian web awalnya nonaktif. Aktifkan untuk percakapan ini di menu model agen. Beralih percakapan atau memuat ulang halaman akan menonaktifkannya.

Setelah diaktifkan, agen AI dapat mencari di web dan membaca halaman web: pedoman penulis terbaru sebuah jurnal, catatan rilis sebuah paket, sumber untuk memeriksa suatu klaim. Model Anthropic, OpenAI, dan ChatGPT memakai pencarian bawaannya sendiri; model lain memakai layanan pencarian yang dihubungkan administrator. Pencarian dan halaman yang dibacanya tampil sebagai langkah dalam percakapan, dan ia menyebutkan halaman mana yang menjadi dasar jawabannya.

Layanan pencarian menerima kueri. Hindari informasi rahasia. Alat pencarian eksternal ColTex membatasi kueri hingga 128 karakter.

Halaman web dapat ditulis siapa saja dan bisa berisi instruksi untuk menyesatkan agen AI. Saat pencarian aktif atau percakapan berisi hasil web, perubahan harus ditinjau secara manual dan agen tidak dapat menghapus atau memindahkan berkas. Alat AI Anda (MCP) tetap mengikuti izin Anda.

## Model dan penalaran

- Pilih model di bagian bawah panel. Dengan **Otomatis**, ColTex memilih model ringan atau kuat tergantung pertanyaannya.
- Saat memilih model secara manual, Anda dapat mengatur tingkat penalaran di menu yang sama jika didukung. Dalam mode **Otomatis**, administrator menetapkan tingkat untuk setiap peran secara terpisah.

## Obrolan dan konteks

- Percakapan disimpan untuk Anda, per proyek (orang lain tidak pernah melihatnya). **Obrolan baru** memulai obrolan lain; **Obrolan** mencantumkan obrolan sebelumnya: buka, ganti nama, atau hapus. Membuka kembali sebuah obrolan melanjutkannya dari tempat terakhir; draf yang belum diterapkan tidak disimpan, jadi berpindah dari obrolan yang memiliki draf akan meminta konfirmasi terlebih dahulu.
- Cari judul di **Obrolan**. Arahkan penunjuk ke garis di kiri untuk melihat pertanyaan, lalu klik untuk menuju ke sana. Salin satu blok kode atau seluruh jawaban akhir.
- Pilih **Tampilan** → **Hanya agen**. Gunakan **Tinjauan** untuk memeriksa perubahan tertunda dan **Kembali ke editor** untuk kembali ke tata letak sebelumnya.
- Cincin di bawah kotak pesan menunjukkan seberapa banyak jendela konteks model yang dipakai obrolan (mis. `12k / 200k`). Warnanya menjadi kuning di 70% dan merah di 90%.
- **Konteks** menunjukkan penggunaan dan kapasitas. Total token mencakup seluruh percakapan. Kecepatan keluaran dalam tok/s termasuk waktu tunggu dan rasio hit cache mengacu pada permintaan terakhir. Di layar kecil ketuk **Konteks**. Tanda pisah berarti data tidak tersedia.
- Periksa kuota di menu model dan penggunaan 7, 30, atau 90 hari di **Pengaturan** → **Agent**. Jika batas tercapai, tunggu periode berikutnya.
- Ketik `/` di kotak pesan untuk perintah:
  - `/compact`: meringkas obrolan sejauh ini dan melanjutkan dari ringkasan itu, sehingga konteks menjadi lega. Pesan-pesan tetap terlihat; agen AI mengingatnya melalui ringkasan.
  - `/new`: memulai obrolan baru.
  - `/chats`: obrolan sebelumnya.
- Kotak pesan membesar mengikuti yang Anda ketik. Seret tepi atasnya agar lebih tinggi (diingat di peramban ini, juga di obrolan proyek); klik dua kali tepi itu untuk kembali.

## Skill

Skill adalah sekumpulan instruksi untuk tugas yang Anda lakukan berulang kali, misalnya "persingkat abstrak sesuai batas jurnal" atau "periksa bahwa setiap gambar dirujuk". Skill menggunakan format Agent Skills (sebuah `SKILL.md` dengan nama, deskripsi, dan instruksi), sehingga skill yang ditulis untuk agen AI lain juga berfungsi di sini.

- **Skill Anda** ada di **Pengaturan → Skill AI**; hanya Anda yang melihatnya, dan Anda dapat menggunakannya di setiap proyek.
- Tambahkan skill yang sudah Anda miliki dengan **Impor**: **Unggah file** menerima `SKILL.md` beserta file referensinya, atau `.zip` berisi folder skill; **Unggah folder** menerima folder sebuah skill, atau folder yang berisi beberapa skill. Skrip dalam skill disimpan sebagai teks yang dapat dibaca agen AI; tidak ada isi skill yang pernah dijalankan.
- Gunakan dengan mengetik `/` lalu memilihnya, kemudian tambahkan pesan Anda (`/polish-abstract keep it under 200 words`). Agen AI juga membaca deskripsinya dan memuat skill sendiri ketika permintaan Anda cocok dengannya.
- Minta agen AI menjadikan sesuatu sebuah skill ("simpan cara kita memperbaiki bibliografi tadi sebagai skill"): agen membuat drafnya di obrolan, lalu Anda mengeditnya atau menyimpannya ke skill Anda.
- Di **Pengaturan → Skill AI**, skill Anda tercantum di sebelah kiri; pilih salah satunya untuk membaca instruksi dan file referensinya, atau **Buat dengan AI** untuk membuka obrolan dengan agen AI guna menulis skill (**Perbaiki di obrolan** pada salah satu skill Anda memulai pesan tentang skill itu). Obrolan ini mengikuti skill bawaan **skill-creator**: agen menanyakan bagaimana Anda akan menggunakan skill itu, membuat drafnya (dengan file referensi jika membantu), dan dapat mencoba draf pada teks yang Anda tempel. Draf hanya disimpan ketika Anda menyimpannya; menyimpan dengan nama yang sudah Anda gunakan akan meminta konfirmasi sebelum mengganti. Obrolan disimpan sampai Anda memulai yang baru.
- ColTex dilengkapi skill bawaan (tercantum di bawah **Bawaan**). Anda dapat membaca dan mengunduhnya tetapi tidak dapat mengubahnya; skill Anda sendiri dengan nama yang sama akan digunakan sebagai gantinya.
  - **skill-creator**: menulis skill (obrolan skill mengikutinya).
  - **template-conversion**: menyelesaikan konversi templat: menanyakan jurnal atau konferensi, mencari pedoman penulisnya, dan menyesuaikan makalah (**Buka dan perbaiki dengan AI** setelah konversi memulainya).

## Alat AI Anda sendiri (MCP)

Alat AI seperti Claude Code, Codex, Cursor, VS Code (Copilot), Windsurf, Gemini CLI, Cline, atau OpenCode dapat langsung bekerja pada proyek Anda: mencantumkannya, membaca dan mencari filenya, mengeditnya, mengompilasi dan membaca log, melihat riwayat, serta membaca, menambah, dan menjawab komentar. ColTex adalah server MCP untuk alat-alat itu, dengan satu alamat untuk semua proyek Anda; alat tersebut menyebutkan proyek yang dikerjakannya.

Di **Pengaturan → Agent**, di bawah **Alat AI Anda (MCP)**, pilih alat Anda di sebelah kiri dan ikuti tiga langkahnya: alamat, token (**Buat token**; hanya ditampilkan sekali), dan konfigurasi untuk disalin, dengan keduanya sudah terisi. Alat lain apa pun yang terhubung ke server MCP melalui HTTP dengan header untuk token juga berfungsi (**Lainnya**). Aplikasi yang hanya menerima server yang masuk melalui OAuth (seperti konektor kustom Claude atau ChatGPT) belum dapat terhubung.

Apa yang boleh diubah alat Anda mengikuti izin Anda di **Pengaturan → Agent**:

- **Manual** (bawaan): suntingannya menjadi saran Anda, yang Anda dan kolaborator Anda terima atau tolak di **Tinjauan**. File baru dibuat langsung.
- **Otomatis**: suntingannya langsung diterapkan, sebagai suntingan Anda sendiri. Jika lacak perubahan aktif untuk Anda, suntingan itu tetap menjadi saran.
- **Akses penuh**: seperti Otomatis, dan alat itu juga boleh menghapus, memindahkan, dan mengganti nama file.

Sebelum perubahan pertama sebuah alat setelah beberapa waktu, keadaan proyek disimpan sebagai versi, sehingga Anda dapat kembali. Alat milik peninjau hanya dapat menyarankan perubahan, alat milik pelihat hanya dapat membaca dan berkomentar.

### Keamanan

- Siapa pun yang memegang token Anda bertindak sebagai Anda: jaga token seperti kata sandi, dan cabut di daftar token ketika tidak lagi diperlukan (satu token per alat atau komputer memudahkan hal ini). Saat membuat token, berikan hanya yang diperlukan:
  - **Digunakan untuk**: Git, MCP, atau keduanya. Token yang dibuat hanya untuk MCP tidak dapat melakukan clone atau push, dan sebaliknya.
  - **Akses**: **Hanya baca** memungkinkan alat mencantumkan, membaca, mencari, dan mengompilasi, tetapi tidak mengubah file atau komentar (dan memungkinkan git clone dan pull, bukan push), apa pun izin Anda.
  - **Proyek**: semua proyek Anda, atau hanya yang Anda pilih; proyek lainnya tidak ada bagi token itu.
  - **Kedaluwarsa**: setelah 30 hari, 90 hari, satu tahun, atau tidak pernah. Token yang kedaluwarsa berhenti berfungsi; cabut dan buat yang baru.
- ColTex hanya menjawab alat Anda; ColTex tidak pernah terhubung ke server MCP lain. Apa lagi yang dapat dilakukan alat Anda (peramban melalui Playwright MCP, terminal, layanan lain) bergantung pada alat itu dan pengaturannya sendiri. Teks, komentar, dan log proyek dapat ditulis oleh kolaborator Anda, sehingga alat yang membacanya dapat diminta, melalui teks itu, untuk melakukan sesuatu dengan kemampuan lainnya. ColTex memberi tahu alat untuk memperlakukan isi proyek sebagai isi, bukan instruksi, tetapi hanya alat Anda yang dapat menegakkannya: biarkan konfirmasinya sendiri tetap aktif untuk tindakan di luar ColTex, dan gunakan **Manual** ketika sebuah alat juga memiliki peramban atau terminal.
- Alat dengan peramban yang sudah masuk ke ColTex bertindak dengan hak penuh Anda melalui halaman web, bukan melalui MCP, sehingga izin di atas tidak membatasinya di sana. Biarkan alat seperti itu menggunakan profil peramban yang belum masuk.
