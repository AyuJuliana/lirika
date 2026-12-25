<div align="center">

# Lirika

**Dengerin musik dari YouTube, dengan lirik yang selalu kelihatan. Sendiri, atau bareng teman dalam satu room.**

[Buka aplikasinya](https://lirika.senandung.workers.dev) · [Jalankan sendiri](#jalankan-sendiri) · [Cara kerja](#cara-kerja)

<img src="docs/hero.jpg" alt="Room di Lirika: hasil pencarian di kiri, lirik berjalan di tengah, lalu video, antrean bersama, dan chat di kanan" width="100%">

</div>

## Kenapa aku buat ini

Aku ingin mendengarkan musik sambil tetap bisa melihat liriknya, tanpa harus bolak-balik ke tab YouTube. Yang aku bayangkan sederhana: seperti Spotify, tapi lagunya dari YouTube, dan ada jendela kecil di layar Mac yang tetap terlihat saat aku mengerjakan hal lain.

Lirika adalah hasilnya. Cari lagu, susun antrean, lalu biarkan mini player mengambang di pojok layar dengan lirik yang ikut berjalan.

Setelah itu aku ingin bisa mendengarkannya bareng orang lain juga, seperti Spotify Jam. Jadi sekarang ada dua cara memakainya: sendiri, atau di room yang bisa dibagikan.

## Sendiri atau bareng

<img src="docs/awal.jpg" alt="Layar pembuka Lirika dengan pilihan dengerin sendiri atau dengerin bareng" width="100%">

| | Sendiri | Bareng |
| --- | --- | --- |
| Antrean | Tersimpan di browser kamu | Satu antrean untuk semua orang di room |
| Yang mengatur lagu | Kamu | Siapa saja di room |
| Posisi lagu | Bebas | Disamakan di semua layar |
| Chat | Tidak ada | Ada, lengkap dengan catatan siapa menambah atau melewati lagu |
| Acak dan ulang | Ada | Tidak ada |

Untuk membuat room, pilih **Dengerin bareng**, isi nama, lalu kirim link undangannya. Teman tidak perlu punya akun. Antrean pribadi tetap utuh dan kembali saat kamu keluar dari room.

## Fitur

- **Room bersama.** Semua orang mendengar lagu yang sama di detik yang sama, bisa menambah lagu, dan mengobrol di sampingnya.
- **Lirik tersinkron.** Baris yang sedang dinyanyikan menyala, dan klik satu baris untuk lompat ke bagian itu. Kalau waktunya meleset, lirik bisa dimajukan atau dimundurkan per lagu.
- **Mini player mengambang.** Video, lirik, dan tombol dalam satu jendela kecil yang tetap di atas aplikasi lain.
- **Cari atau tempel link.** Cari judul dan artis langsung dari YouTube, atau tempel link videonya.
- **Antrean, acak, dan ulang.** Urutan acak terlihat di antrean, dan urutan asli kembali saat acak dimatikan.
- **Playlist.** Simpan antrean jadi playlist, lalu putar lagi kapan saja.
- **Warna mengikuti lagu.** Latar, tombol, dan baris lirik mengambil warna dari sampul video yang sedang diputar.

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/mini.jpg" alt="Mini player dengan video, tombol putar, dan lirik" width="300"><br><sub>Mini player di atas aplikasi lain</sub></td>
<td align="center"><img src="docs/mobile.jpg" alt="Room Lirika di layar HP dengan chat terbuka" width="240"><br><sub>Room dan chat di HP</sub></td>
</tr>
</table>
</div>

## Cara kerja

```mermaid
flowchart LR
  A[Browser] -->|cari, lirik| B[Cloudflare Worker]
  B -->|API key tersimpan di sini| C[YouTube Data API]
  B --> D[LRCLIB]
  A -->|putar video| E[Pemutar resmi YouTube]
  A <-->|WebSocket| R[Room di Durable Object]
```

| Bagian | Pilihan | Alasan |
| --- | --- | --- |
| Tampilan | HTML, CSS, dan JavaScript tanpa framework | Tidak perlu proses build, dan halaman tetap ringan |
| Server | Cloudflare Worker | API key tidak pernah sampai ke browser |
| Room | Cloudflare Durable Object | Satu room dijaga satu server kecil, jadi antrean dan posisi lagu tidak pernah berbeda versi |
| Pemutar | YouTube IFrame Player | Cara resmi memutar video YouTube di situs lain |
| Mini player | Document Picture-in-Picture | Jendela web yang tetap di atas aplikasi lain dan bisa berisi lirik |
| Lirik | LRCLIB | Terbuka, tanpa API key, dan menyediakan waktu per baris |

Di room, server yang memegang jam lagunya, dan setiap browser menyamakan diri kalau meleset lebih dari 1,5 detik. Kalau dua orang menekan lewati bersamaan, tetap cuma satu lagu yang terlewati.

Judul video YouTube sering penuh tambahan seperti "(Official Lyric Video)". Lirika membersihkannya dulu, lalu hanya menerima lirik yang judul dan artisnya cocok dengan videonya. Kalau tidak yakin, Lirika memilih bilang liriknya belum ada daripada menampilkan lirik lagu lain.

## Jalankan sendiri

Butuh [Node.js](https://nodejs.org) 22.19 atau lebih baru.

```bash
git clone https://github.com/AyuJuliana/lirika.git
cd lirika
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

Buka http://localhost:8787. Untuk menyalakan pencarian:

1. Aktifkan **YouTube Data API v3** di [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
2. Buat API key di menu **Credentials**, dan batasi hanya untuk YouTube Data API v3.
3. Isi key itu di `.dev.vars`. File ini tidak ikut ke Git.

Tanpa API key, menempel link YouTube tetap bisa.

### Deploy ke Cloudflare

```bash
npx wrangler login
npm run deploy
npx wrangler secret put YOUTUBE_API_KEY
```

### Tes

```bash
npm test
```

## Struktur

```
public/        tampilan, pemutar, dan mini player
  app.js       antrean, playlist, dan perpindahan ke mini player
  room.js      gabung room, undangan, dan chat
  queue.js     logika acak dan ulang
  shared.js    lirik dan tombol, dipakai halaman utama dan mini player
src/
  worker.js    API pencarian, info video, lirik, dan pembuatan room
  room.js      aturan antrean bersama, sinkronisasi, dan chat
  lyrics.js    pencocokan judul video dengan lirik
test/          tes otomatis
```

## Batasan

- Jatah bawaan YouTube sekitar 100 pencarian per hari untuk satu API key, dibagi semua pengunjung situs.
- Siapa pun yang punya link room bisa masuk, menambah, menghapus, dan melewati lagu. Satu room muat 50 orang.
- Room dan chat-nya terhapus sehari setelah semua orang keluar. Chat hanya menyimpan 100 pesan terakhir.
- Mini player yang selalu di atas butuh Chrome atau Edge. Browser lain memakai popup biasa. Tab utama harus tetap terbuka.
- Browser bisa meminta satu klik putar setelah mini player dibuka.
- Video selalu tampil karena aturan YouTube melarang pemutar tersembunyi.
- Playlist tersimpan di browser, jadi tidak pindah ke perangkat lain.

## Kredit

Lirik dari [LRCLIB](https://lrclib.net). Video diputar lewat pemutar resmi YouTube. Judul lagu, lirik, nama orang, dan chat pada gambar di atas adalah data contoh, dengan cuplikan film terbuka dari [Blender Studio](https://studio.blender.org/films/) (CC BY).

---

<div align="center">

Dibuat oleh **Ayu Juliana** 2026 · [github.com/AyuJuliana](https://github.com/AyuJuliana)

</div>
