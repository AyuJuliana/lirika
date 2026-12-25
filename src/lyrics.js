const NOISE = /official|lyrics?|lirik|video|audio|visuali[sz]er|\bm\/?v\b|\bh[dq]\b|\b4k\b|remaster|\blive\b|karaoke|color coded|sub indo/i;

const norm = (s) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Judul YouTube -> tebakan { artist, track }
export function guessSong(title, channel) {
  const parts = title.split(/\s*[|｜]\s*/);
  let t = parts.find((p) => /\s[-–—]\s/.test(p)) ?? parts[0];
  t = t
    .replace(/[([【][^)\]】]*[)\]】]/g, (m) => (NOISE.test(m) || /\b(ft|feat)\b/i.test(m) ? ' ' : m))
    .replace(/\s(ft|feat|featuring)\.?\s[^-–—]*/i, ' ')
    .replace(/\s(official|lyrics?|lirik)(\s(music|lyrics?|lirik|video|audio|mv))*\s*$/i, '')
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const [left, ...rest] = t.split(/\s[-–—]\s/);
  if (rest.length) return { artist: left.trim(), track: rest.join(' - ').trim() };
  return { artist: channel.replace(/\s*-\s*Topic$|VEVO$|\s+Official$/i, '').trim(), track: t };
}

// Utamakan lirik tersinkron, lalu durasi yang paling dekat dengan videonya.
export function pickLyrics(results, title, channel, duration) {
  const usable = results.filter((r) => r.syncedLyrics || r.plainLyrics);
  const hay = norm(title + channel);
  const sure = usable.filter((r) => norm(r.trackName) && hay.includes(norm(r.trackName)) && hay.includes(norm(r.artistName)));
  const score = (r) => (r.syncedLyrics ? 0 : 1e4) + (duration ? Math.abs(r.duration - duration) : 0);
  return sure.sort((a, b) => score(a) - score(b))[0] ?? null;
}
