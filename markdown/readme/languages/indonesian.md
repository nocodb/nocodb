<p align="center">
  <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian">
    <img src="../assets/banner.png" alt="NocoDB: bangun software yang menjalankan bisnis Anda. Database, aplikasi internal, otomatisasi, dan agen AI.">
  </a>
</p>

<h1 align="center">NocoDB</h1>

<p align="center">
Platform no-code untuk database, aplikasi internal, otomatisasi, dan agen AI.<br>
Jalankan di cloud kami atau di server Anda sendiri.
</p>

<p align="center">
    <a href="https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian"><b>Situs Web</b></a> •
    <a href="https://discord.gg/c7GEYrvFtT"><b>Discord</b></a> •
    <a href="https://community.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian"><b>Komunitas</b></a> •
    <a href="https://twitter.com/nocodb"><b>Twitter</b></a> •
    <a href="https://www.reddit.com/r/NocoDB/"><b>Reddit</b></a> •
    <a href="https://nocodb.com/docs/product?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian"><b>Dokumentasi</b></a>
</p>

<p align="center"><a href="../../../README.md"><b>English</b></a> • <a href="README.md"><b>Bahasa lain »</b></a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/grid-dark.webp">
  <img src="../assets/grid.webp" alt="Base CRM penjualan di NocoDB, terbuka pada tampilan grid berisi daftar deal">
</picture>

# Apa itu NocoDB?

Sebagian besar tool internal berawal dari spreadsheet yang sudah tidak lagi memadai. NocoDB adalah tempat tim membangun penggantinya, selapis demi selapis:

- **Database.** Mulai dari satu tabel, hubungkan dengan tabel lain, lalu lihat record yang sama sebagai grid, papan kanban, kalender, galeri, atau formulir. Ubah tampilannya, bukan datanya.
- **Aplikasi internal.** Buat halaman dan dashboard di atas tabel untuk orang-orang yang menggunakannya, lengkap dengan grafik yang membaca data langsung dari record.
- **Otomatisasi.** Tentukan apa yang terjadi pada setiap record: webhook, workflow, dan skrip yang mengurus pekerjaan rutinnya.
- **AI.** Jelaskan kebutuhan Anda dengan bahasa sehari-hari, dan NocoAI akan membuat tabel, workflow, dan dashboard, serta selalu bertanya dulu sebelum melakukan apa pun yang bersifat destruktif. Agen Anda sendiri dapat mengakses data yang sama melalui server MCP bawaan.

Sudah memakai PostgreSQL atau MySQL? Tidak perlu impor: hubungkan database Anda dan bangun langsung di atas tabel aslinya. Database itu tetap menjadi sumber kebenaran tunggal.

65k bintang di GitHub. Dipercaya oleh 40,000+ perusahaan.

# Bergabunglah dengan Komunitas Kami

<a href="https://discord.gg/c7GEYrvFtT" target="_blank">
<img src="https://discordapp.com/api/guilds/661905455894888490/widget.png?style=banner3" alt="">
</a>

# Instalasi

Untuk mencoba NocoDB tanpa menginstal apa pun, [mulai gratis di NocoDB Cloud](https://www.nocodb.com/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian).

## Satu perintah, di server Anda sendiri

Auto-upstall menyiapkan NocoDB di server Linux untuk penggunaan produksi. Skrip ini menginstal Docker jika belum ada dan membuat stack Docker Compose dengan PostgreSQL dan Redis.

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

Perintah itu menjalankan NocoDB di port 8080 tanpa bertanya apa pun. Untuk HTTPS di domain Anda sendiri, dengan sertifikat Let's Encrypt yang diperpanjang otomatis:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

Hilangkan `--quick`, dan installer akan menanyakan domain serta apakah Anda ingin memakai PostgreSQL dan Redis bawaan atau yang sudah Anda jalankan sendiri. Jalankan lagi perintah yang sama di kemudian hari untuk upgrade. Skrip beserta semua flag-nya ada di [docker-compose/1_Auto_Upstall](../../../docker-compose/1_Auto_Upstall), dan file Compose siap pakai untuk managed database, sertifikat kustom, dan CA privat ada di [docker-compose/examples](../../../docker-compose/examples).

## Docker dengan SQLite

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  nocodb/nocodb:latest
```

## Docker dengan PostgreSQL

```bash
docker run -d \
  --name noco \
  -v "$(pwd)"/nocodb:/usr/app/data/ \
  -p 8080:8080 \
  -e NC_DB="pg://host.docker.internal:5432?u=root&p=password&d=d1" \
  nocodb/nocodb:latest
```

## Metode Lain

Untuk metode instalasi lainnya, silakan lihat [dokumentasi kami](https://nocodb.com/docs/self-hosting?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=indonesian)

> Saat dijalankan secara lokal, akses nocodb dengan membuka: [http://localhost:8080/dashboard](http://localhost:8080/dashboard)

# Tangkapan Layar

<table>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/kanban-dark.webp">  <img src="../assets/kanban.webp" alt="Kanban"></picture><br><b>Kanban</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/calendar-dark.webp">  <img src="../assets/calendar.webp" alt="Kalender"></picture><br><b>Kalender</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gallery-dark.webp">  <img src="../assets/gallery.webp" alt="Galeri"></picture><br><b>Galeri</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/form-dark.webp">  <img src="../assets/form.webp" alt="Formulir"></picture><br><b>Formulir</b></td>
  </tr>
  <tr>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/dashboard-dark.webp">  <img src="../assets/dashboard.webp" alt="Dashboard"></picture><br><b>Dashboard</b></td>
    <td width="50%"><picture>  <source media="(prefers-color-scheme: dark)" srcset="../assets/gantt-dark.webp">  <img src="../assets/gantt.webp" alt="Gantt"></picture><br><b>Gantt</b></td>
  </tr>
</table>

# Fitur

### Database

- **Tampilan.** Grid, galeri, formulir, kanban, kalender, peta, daftar, timeline, dan Gantt, masing-masing dengan filter, pengurutan, pengelompokan, dan kolom tersembunyi sendiri. Kunci sebuah tampilan, atau bagikan secara publik dengan kata sandi opsional.
- **Tipe kolom.** Teks, teks panjang dan rich text, angka, mata uang, persen, durasi, rating, tanggal, pilihan tunggal dan ganda, lampiran, pengguna, checkbox, email, telepon, URL, JSON, barcode, dan kode QR.
- **Relasi.** Hubungkan record antartabel, lalu tarik nilainya dengan lookup dan rangkum dengan rollup serta formula.
- **Kolom terhitung.** Formula dengan pustaka fungsi yang lengkap, tombol yang membuka URL atau memicu webhook, serta cap waktu dibuat dan terakhir diubah pada setiap record.
- **Pengeditan ala spreadsheet.** Salin dan tempel rentang sel, seret untuk mengisi, perbarui banyak record sekaligus, urungkan dan ulangi, serta lihat total di bagian bawah setiap kolom.
- **Formulir.** Bagikan formulir untuk mengumpulkan record, isi lebih dulu lewat tautan, atau beralih ke mode survei untuk menampilkan satu pertanyaan setiap kali.
- **Peran.** Owner, creator, editor, commenter, dan viewer, diatur per base.
- **Kolaborasi.** Komentar pada record, riwayat siapa mengubah apa, dan notifikasi.
- **Berbagi.** Bagikan seluruh base atau satu tampilan saja lewat tautan publik, dan unduh tampilan mana pun sebagai CSV atau Excel.
- **Impor.** Masukkan data dari Airtable, CSV, Excel, atau JSON.
- **Alat skema.** Diagram relasi untuk semua tabel, serta duplikasi tabel dan base dengan sekali klik.
- **Kenyamanan sehari-hari.** Cari di dalam tampilan, lompat ke mana saja dengan command palette, dan bekerja dalam mode terang atau gelap dalam 40 bahasa.

### Aplikasi internal

- **Interface.** Buat halaman di atas tabel Anda untuk setiap tim yang menggunakannya, dan tentukan siapa melihat apa.
- **Dashboard.** Kartu angka serta grafik batang, garis, pai, dan donat yang membaca data langsung dari record Anda.
- **Dokumen.** Tulis dokumen berdampingan dengan tabel yang dijelaskannya.

### Database Anda sendiri

- Hubungkan PostgreSQL, MySQL, SQL Server, atau Oracle sebagai sumber data dan bekerja langsung di tabel live Anda, berdampingan dengan tabel yang dikelola NocoDB.

### Otomatisasi dan integrasi

- **Workflow dan skrip.** Rangkai pemicu dan aksi tanpa kode, atau tulis skrip saat Anda butuh kendali lebih.
- **Webhook** saat record ditambahkan, diperbarui, dan dihapus.
- **Chat:** Slack, Discord, Mattermost, Microsoft Teams, Twilio, dan WhatsApp.
- **Email:** SMTP, AWS SES, dan MailerSend.
- **Penyimpanan:** AWS S3, Google Cloud Storage, MinIO, Cloudflare R2, Backblaze B2, dan layanan lain yang kompatibel dengan S3.

### API dan agen AI

- **NocoAI.** Jelaskan kebutuhan Anda dengan bahasa sehari-hari, dan ia akan membuat tabel, workflow, dan dashboard, serta selalu bertanya dulu sebelum melakukan apa pun yang bersifat destruktif.
- **Server MCP** agar Claude, Cursor, dan agen AI lainnya dapat membaca dan menulis ke base Anda.
- **REST API** untuk setiap tabel, lengkap dengan dokumentasi Swagger yang dibuat otomatis dan token API.
- **NocoDB SDK** untuk JavaScript dan TypeScript.

### Keamanan dan administrasi

- **Izin akses.** Izin akses tingkat tabel, kolom, dan baris di atas peran.
- **SSO dan log audit.** Single sign-on, serta log tentang siapa melakukan apa.

### Aplikasi mobile

NocoDB tersedia di [iOS](https://apps.apple.com/app/nocodb/id6845404260) dan [Android](https://play.google.com/store/apps/details?id=com.nocodb.app): setiap tampilan dan setiap record dalam genggaman Anda, di NocoDB Cloud maupun di server Anda sendiri.

<img src="../assets/mobile.png" alt="NocoDB di lima ponsel, menampilkan kalender, papan kanban, dashboard, record, dan galeri. Tersedia di iOS dan Android." width="720">

# Berkontribusi

Silakan lihat [Panduan Kontribusi](https://github.com/nocodb/nocodb/blob/master/.github/CONTRIBUTING.md).

# Mengapa kami membangun ini?

Sebagian besar bisnis internet mengandalkan spreadsheet atau database untuk memenuhi kebutuhan bisnisnya. Spreadsheet dipakai secara kolaboratif oleh lebih dari satu miliar orang setiap hari. Namun, kita masih jauh dari bekerja secepat itu di database, padahal database adalah alat yang jauh lebih bertenaga dalam hal komputasi. Upaya mengatasinya lewat layanan SaaS justru berujung pada kontrol akses yang buruk, vendor lock-in, data lock-in, perubahan harga mendadak, dan yang terpenting, batas tak kasatmata atas apa yang mungkin dilakukan di masa depan.

# Misi Kami

Misi kami adalah menghadirkan interface no-code paling andal untuk database, yang dapat diakses oleh setiap bisnis internet di seluruh dunia. Dengan menyediakan kemampuan ini secara luas di bawah model yang adil dan berkelanjutan, kami ingin mendemokratisasi akses ke alat komputasi yang bertenaga dan memampukan lebih dari satu miliar orang untuk bereksperimen dan berkarya tanpa batas di internet.

# Lisensi

<p>
Proyek ini dilisensikan di bawah <a href="../../../LICENSE.md">Sustainable Use License</a>.
</p>

# Kontributor

Terima kasih atas kontribusi Anda! Kami menghargai setiap kontribusi dari komunitas.

<a href="https://github.com/nocodb/nocodb/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nocodb/nocodb" />
</a>
