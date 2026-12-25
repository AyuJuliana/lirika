// Dipakai halaman utama dan mini player. Tiap jendela memuat salinannya sendiri.

export const clock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0');
  return `${h ? h + ':' : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
};

export function parseLrc(lrc) {
  const lines = [];
  for (const row of lrc.split('\n')) {
    const text = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const [, m, s] of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) lines.push({ t: m * 60 + +s, text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

export function videoId(text) {
  const m = text.trim().match(/^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/);
  return m?.[1] ?? null;
}

let api;
const loadYouTube = () => (api ??= new Promise((ok, fail) => {
  window.onYouTubeIframeAPIReady = () => ok(window.YT);
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { api = null; s.remove(); fail(new Error('YouTube tidak bisa dimuat')); };
  document.head.append(s);
}));

export async function createPlayer(el, app, start, autoplay = true) {
  const YT = await loadYouTube();
  return new Promise((ok) => {
    const player = new YT.Player(el, {
      width: '100%', height: '100%', videoId: app.track().id,
      playerVars: { autoplay: +autoplay, start: Math.floor(start), playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => ok(player),
        onStateChange: (e) => app.onState(e.data),
        onError: (e) => app.onError(e.data),
      },
    });
  });
}

// Warna paling hidup dari sampul video, untuk mewarnai tombol dan lirik.
async function vividColor(id) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = `https://i.ytimg.com/vi/${id}/default.jpg`;
  await img.decode();
  const ctx = Object.assign(document.createElement('canvas'), { width: 32, height: 24 }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 32, 24);
  const { data } = ctx.getImageData(0, 0, 32, 24);
  const hues = Array.from({ length: 12 }, () => [0, 0, 0, 0]); // [bobot, r, g, b] per rentang warna
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = data.subarray(i, i + 3);
    const max = Math.max(r, g, b), chroma = max - Math.min(r, g, b);
    if (chroma < 30) continue;
    const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    const bin = hues[Math.floor(hue * 2) % 12];
    [chroma, r * chroma, g * chroma, b * chroma].forEach((v, n) => { bin[n] += v; });
  }
  const [weight, ...rgb] = hues.reduce((a, b) => (b[0] > a[0] ? b : a));
  return weight ? `oklch(from rgb(${rgb.map((v) => Math.round(v / weight)).join(' ')}) .82 .14 h)` : '';
}

const MESSAGES = {
  idle: 'Liriknya muncul di sini begitu lagu diputar.',
  loading: 'Mencari lirik…',
  none: 'Lirik lagu ini belum ada di LRCLIB.',
  error: 'Layanan lirik lagi nggak bisa dihubungi. Putar ulang lagunya untuk coba lagi.',
};

export function mountNowPlaying(root, app) {
  const el = (name) => root.querySelector(`[data-np="${name}"]`);
  const box = el('lyrics');
  const seek = el('seek');
  const play = el('play');
  let shownTrack = null, shownLyrics, active = -1, dragging = false, touched = 0;

  play.addEventListener('click', () => app.toggle());
  el('prev').addEventListener('click', () => app.prev());
  el('next').addEventListener('click', () => app.next());
  seek.addEventListener('input', () => { dragging = true; el('time').textContent = clock(seek.value); });
  seek.addEventListener('change', () => { dragging = false; app.seek(+seek.value); });
  box.addEventListener('click', (e) => {
    const line = e.target.closest('[data-t]');
    if (line) { touched = 0; app.seekLine(+line.dataset.t + app.offset()); }
  });
  for (const type of ['wheel', 'touchmove']) box.addEventListener(type, () => { touched = Date.now(); }, { passive: true });

  function renderLyrics({ status, lines, synced }) {
    active = -1;
    box.classList.toggle('synced', !!synced);
    box.replaceChildren(...(status === 'ok' ? lines : [{ text: MESSAGES[status] }]).map(({ t, text }) => {
      const line = document.createElement(synced ? 'button' : 'p');
      line.textContent = text || (synced ? '♪' : '\u00a0');
      if (synced) line.dataset.t = t;
      if (status !== 'ok') line.className = 'note';
      return line;
    }));
    box.scrollTop = 0;
  }

  function tick() {
    const track = app.track();
    if (track !== shownTrack) {
      shownTrack = track;
      el('title').textContent = track?.title ?? 'Belum ada lagu';
      el('channel').textContent = track?.channel ?? '';
      root.style.setProperty('--art', track ? `url(https://i.ytimg.com/vi/${track.id}/mqdefault.jpg)` : 'none');
      const paint = (color) => { if (app.track() === track) root.style.setProperty('--accent', color); };
      if (track) vividColor(track.id).then(paint, () => paint('')); else paint('');
    }
    if (app.lyrics !== shownLyrics) renderLyrics(shownLyrics = app.lyrics);

    const now = app.time();
    const total = app.duration();
    const playing = app.playing();
    play.classList.toggle('playing', playing);
    play.setAttribute('aria-label', playing ? 'Jeda' : 'Putar');
    seek.max = total || 1;
    seek.disabled = !total;
    el('total').textContent = clock(total);
    if (!dragging) { seek.value = now; el('time').textContent = clock(now); }
    seek.setAttribute('aria-valuetext', `${clock(now)} dari ${clock(total)}`);

    if (!shownLyrics.synced) return;
    const i = shownLyrics.lines.findLastIndex((l) => l.t + app.offset() <= now);
    if (i === active) return;
    box.children[active]?.removeAttribute('aria-current');
    active = i;
    const line = box.children[i];
    line?.setAttribute('aria-current', 'true');
    // Kalau baru saja digulir manual, jangan ditarik balik dulu.
    if (Date.now() - touched > 4000) box.scrollTo({
      top: line ? line.offsetTop - box.clientHeight * 0.4 : 0,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }
  tick();
  setInterval(tick, 200);
}
