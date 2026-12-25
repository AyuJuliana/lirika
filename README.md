<div align="center">

# Lirika

**Dengerin musik dari YouTube, dengan lirik yang selalu kelihatan.**

[Buka aplikasinya](https://lirika.senandung.workers.dev) · [Jalankan sendiri](#jalankan-sendiri) · [Cara kerja](#cara-kerja)

<img src="docs/hero.jpg" alt="Tampilan Lirika: hasil pencarian di kiri, lirik berjalan di tengah, video dan antrean di kanan, dan mini player di depannya" width="100%">

</div>

## Kenapa aku buat ini

Aku ingin mendengarkan musik sambil tetap bisa melihat liriknya, tanpa harus bolak-balik ke tab YouTube. Yang aku bayangkan sederhana: seperti Spotify, tapi lagunya dari YouTube, dan ada jendela kecil di layar Mac yang tetap terlihat saat aku mengerjakan hal lain.

Lirika adalah hasilnya. Cari lagu, susun antrean, lalu biarkan mini player mengambang di pojok layar dengan lirik yang ikut berjalan.

## Fitur

- **Lirik tersinkron.** Baris yang sedang dinyanyikan menyala, dan klik satu baris untuk lompat ke bagian itu. Kalau waktunya meleset, lirik bisa dimajukan atau dimundurkan per lagu.
- **Mini player mengambang.** Video, lirik, dan tombol dalam satu jendela kecil yang tetap di atas aplikasi lain.
- **Cari atau tempel link.** Cari judul dan artis langsung dari YouTube, atau tempel link videonya.
- **Antrean, acak, dan ulang.** Urutan acak terlihat di antrean, dan urutan asli kembali saat acak dimatikan.
- **Playlist.** Simpan antrean jadi playlist, lalu putar lagi kapan saja.
- **Warna mengikuti lagu.** Latar lirik diambil dari sampul video yang sedang diputar.

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/mini.jpg" alt="Mini player dengan video, tombol putar, dan lirik" width="300"><br><sub>Mini player di atas aplikasi lain</sub></td>
<td align="center"><img src="docs/mobile.jpg" alt="Lirika di layar HP dengan panel lirik terbuka" width="240"><br><sub>Tampilan di HP</sub></td>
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
```

| Bagian | Pilihan | Alasan |
| --- | --- | --- |
| Tampilan | HTML, CSS, dan JavaScript tanpa framework | Tidak perlu proses build, dan halaman tetap ringan |
| Server | Cloudflare Worker | API key tidak pernah sampai ke browser |
| Pemutar | YouTube IFrame Player | Cara resmi memutar video YouTube di situs lain |
| Mini player | Document Picture-in-Picture | Jendela web yang tetap di atas aplikasi lain dan bisa berisi lirik |
| Lirik | LRCLIB | Terbuka, tanpa API key, dan menyediakan waktu per baris |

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
  queue.js     logika acak dan ulang
  shared.js    lirik dan tombol, dipakai halaman utama dan mini player
src/
  worker.js    API pencarian, info video, dan lirik
  lyrics.js    pencocokan judul video dengan lirik
test/          tes otomatis
```

## Batasan

- Jatah bawaan YouTube sekitar 100 pencarian per hari untuk satu API key, dibagi semua pengunjung situs.
- Mini player yang selalu di atas butuh Chrome atau Edge. Browser lain memakai popup biasa. Tab utama harus tetap terbuka.
- Browser bisa meminta satu klik putar setelah mini player dibuka.
- Video selalu tampil karena aturan YouTube melarang pemutar tersembunyi.
- Playlist tersimpan di browser, jadi tidak pindah ke perangkat lain.

## Kredit

Lirik dari [LRCLIB](https://lrclib.net). Video diputar lewat pemutar resmi YouTube. Judul lagu dan lirik pada gambar di atas adalah data contoh, dengan cuplikan film terbuka dari [Blender Studio](https://studio.blender.org/films/) (CC BY).
