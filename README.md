# Senandung

Pemutar musik dari YouTube dengan lirik yang ikut berjalan, antrean, dan mini player yang mengambang di atas aplikasi lain.

## Jalankan di komputer

1. `npm install`
2. Buat API key YouTube: buka [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com), aktifkan **YouTube Data API v3**, lalu buat key di **Credentials**. Batasi key itu supaya hanya bisa dipakai untuk YouTube Data API v3.
3. `cp .dev.vars.example .dev.vars`, lalu isi key-nya di file itu. File ini tidak ikut ke Git.
4. `npm run dev`, lalu buka http://localhost:8787

Tanpa API key, menempel link YouTube tetap bisa. Yang tidak jalan hanya pencarian.

## Deploy ke Cloudflare

```bash
npx wrangler login
npm run deploy
npx wrangler secret put YOUTUBE_API_KEY
```

GitHub Pages tidak cocok karena API key harus disimpan di server (`src/worker.js`).

## Yang perlu diketahui

- Jatah bawaan YouTube sekitar 100 pencarian per hari untuk satu key. Siapa pun yang punya link situsnya ikut memakai jatah itu.
- Mini player yang selalu di atas aplikasi lain butuh Chrome atau Edge. Browser lain memakai popup biasa. Tab utamanya harus tetap terbuka.
- Browser bisa meminta satu klik putar setelah mini player dibuka.
- Playlist disimpan di browser yang dipakai, jadi tidak ikut pindah ke perangkat lain dan hilang kalau data situs dihapus.
- Video selalu ditampilkan karena aturan YouTube melarang pemutar tersembunyi.
- Lirik dari [LRCLIB](https://lrclib.net). Sebagian lagu belum ada, dan waktunya bisa meleset kalau video punya intro. Pakai tombol Majukan/Mundurkan.

## Tes

`npm test`
