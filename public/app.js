import { clock, createPlayer, mountNowPlaying, parseLrc, videoId } from './shared.js';

const $ = (s) => document.querySelector(s);
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* mode privat */ } };

let { queue, index } = read('queue', { queue: [], index: -1 });
const offsets = read('offsets', {});
let ready = null; // promise player di jendela yang sedang memutar
let player = null;
let main = null; // player halaman utama, disimpan selama mini terbuka
let at = 0;
let resume = true;
let lyricsFor = 0;

const app = {
  lyrics: { status: 'idle' },
  track: () => queue[index],
  offset: () => offsets[app.track()?.id] ?? 0,
  time: () => (at = player?.getCurrentTime?.() ?? at),
  duration: () => player?.getDuration?.() || app.track()?.duration || 0,
  playing: () => [1, 3].includes(player?.getPlayerState?.()),
  seek: (t) => player?.seekTo(Math.max(0, t), true),
  toggle() {
    if (!app.track()) return;
    if (!ready) load();
    else if (app.playing()) player.pauseVideo();
    else player?.playVideo();
  },
  next: () => { if (index + 1 < queue.length) playAt(index + 1); },
  prev: () => { if (app.time() > 3 || index < 1) app.seek(0); else playAt(index - 1); },
  onState(state) {
    if (state === 0) app.next();
    const track = app.track();
    if (state === 1 && track && !track.duration) { // lagu dari link: durasi baru ketahuan setelah diputar
      track.duration = Math.round(player?.getDuration() ?? 0);
      if (track.duration) { changed(); loadLyrics(); }
    }
  },
  onError(code) {
    toast(code === 153
      ? 'YouTube menolak pemutar ini (error 153). Matikan pemblokir referrer di browser.'
      : `"${app.track()?.title}" nggak boleh diputar di luar YouTube, jadi dilewati.`);
    if (code !== 153) app.next();
  },
  // Dipanggil mini player
  start: () => ({ at, resume }),
  async miniReady(promise) {
    main = { ready, player };
    [ready, player] = [promise, null];
    const p = await promise;
    if (ready === promise) player = p;
  },
  miniClosed() {
    document.body.classList.remove('mini-open');
    $('#open-mini span').textContent = 'Mini player';
    if (!main) return;
    resume = app.playing() && !document.hidden;
    app.time();
    ({ ready, player } = main);
    main = null;
    if (app.track()) load(at, resume);
  },
};
window.senandung = app;

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 6000);
}

const MESSAGES = {
  no_key: 'Pencarian butuh API key YouTube, dan key-nya belum dipasang. Sementara itu, tempel link YouTube di kotak pencarian.',
  bad_key: 'YouTube menolak API key-nya. Cek lagi key-nya, dan pastikan YouTube Data API v3 sudah diaktifkan.',
  quota: 'Jatah pencarian YouTube hari ini habis. Tempel link YouTube masih bisa.',
  not_found: 'Video itu nggak ketemu, atau dibuat privat.',
};
async function api(path, params) {
  const res = await fetch(`/api/${path}?${new URLSearchParams(params)}`);
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(MESSAGES[body.error] ?? 'YouTube lagi nggak bisa dihubungi. Coba lagi sebentar.'), { code: body.error });
  return body;
}

async function load(start = 0, autoplay = true) {
  const track = app.track();
  at = start;
  if (lyricsFor !== track) track.duration ? loadLyrics() : (app.lyrics = { status: 'loading' });
  document.body.classList.add('has-track');
  const fresh = !ready;
  try {
    const promise = (ready ??= createPlayer($('#player'), app, start, autoplay));
    const p = await promise;
    if (ready !== promise) return;
    player = p;
    if (fresh || app.track() !== track) return;
    p[autoplay ? 'loadVideoById' : 'cueVideoById']({ videoId: track.id, startSeconds: start });
  } catch (e) {
    ready = null;
    toast(`${e.message}. Cek koneksi internet kamu.`);
  }
}

async function loadLyrics() {
  const track = (lyricsFor = app.track());
  app.lyrics = { status: 'loading' };
  let result;
  try {
    const { synced, plain } = await api('lyrics', { title: track.title, channel: track.channel, duration: track.duration });
    result = { status: 'ok', synced: !!synced, lines: synced ? parseLrc(synced) : plain.split('\n').map((text) => ({ text })) };
  } catch (e) {
    result = { status: e.code === 'not_found' ? 'none' : 'error' };
    if (result.status === 'error' && lyricsFor === track) lyricsFor = null;
  }
  if (app.track() === track) { app.lyrics = result; renderOffset(); }
}

function renderOffset() {
  $('#offset').hidden = !app.lyrics.synced;
  const o = app.offset();
  $('#offset output').textContent = o ? `${o > 0 ? '+' : ''}${o.toLocaleString('id')} dtk` : '';
}

function playAt(i) {
  index = i;
  changed();
  load();
}

function changed() {
  write('queue', { queue, index });
  $('#open-mini').disabled = !app.track();
  $('#clear').hidden = !queue.length;
  $('#queue-empty').hidden = !!queue.length;
  $('#queue-list').replaceChildren(...queue.map((track, i) => row(track, {
    current: i === index,
    label: `Putar ${track.title}`,
    onPlay: () => playAt(i),
    action: { icon: 'x', label: `Hapus ${track.title} dari antrean`, run: () => removeAt(i) },
  })));
  renderOffset();
}

function removeAt(i) {
  const wasCurrent = i === index;
  queue.splice(i, 1);
  if (i < index) index--;
  if (!wasCurrent) return changed();
  if (index < queue.length) return playAt(index);
  stop(queue.length - 1);
}

function stop(newIndex) {
  index = newIndex;
  at = 0;
  lyricsFor = 0;
  player?.stopVideo();
  app.lyrics = { status: 'idle' };
  changed();
}

function row(track, { current, label, onPlay, action }) {
  const li = $('#row').content.firstElementChild.cloneNode(true);
  const [play, side] = li.querySelectorAll('button');
  li.querySelector('img').src = `https://i.ytimg.com/vi/${track.id}/mqdefault.jpg`;
  li.querySelector('.name').textContent = track.title;
  li.querySelector('.by').textContent = [track.channel, track.duration && clock(track.duration)].filter(Boolean).join(' · ');
  if (current) li.setAttribute('aria-current', 'true');
  play.setAttribute('aria-label', label);
  play.addEventListener('click', onPlay);
  side.setAttribute('aria-label', action.label);
  side.title = action.label;
  side.querySelector('use').setAttribute('href', `#i-${action.icon}`);
  side.addEventListener('click', action.run);
  return li;
}

function renderResults(tracks) {
  $('#results').replaceChildren(...tracks.map((track) => row(track, {
    label: `Putar ${track.title} sekarang`,
    onPlay: () => { queue.splice(index + 1, 0, { ...track }); playAt(index + 1); },
    action: {
      icon: 'plus', label: `Tambah ${track.title} ke antrean`,
      run: () => {
        queue.push({ ...track });
        if (index < 0) playAt(0); else { changed(); toast(`"${track.title}" masuk antrean.`); }
      },
    },
  })));
}

let searchNo = 0;
$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  const no = ++searchNo;
  const note = $('#search-note');
  note.textContent = 'Mencari…';
  try {
    const id = videoId(q);
    const tracks = id ? [await api('video', { id })] : await api('search', { q });
    if (no !== searchNo) return;
    renderResults(tracks);
    note.textContent = tracks.length ? '' : `Nggak ada hasil untuk "${q}".`;
  } catch (err) {
    if (no !== searchNo) return;
    renderResults([]);
    note.textContent = err.code ? err.message : 'Koneksi terputus. Coba cari lagi.';
  }
});

$('#clear').addEventListener('click', () => { queue = []; stop(-1); });
$('#offset').addEventListener('click', (e) => {
  const step = Number(e.target.dataset.step);
  if (!step) return;
  offsets[app.track().id] = app.offset() + step;
  write('offsets', offsets);
  renderOffset();
});
$('#tabs').addEventListener('click', (e) => {
  const tab = e.target.dataset.tab;
  if (!tab) return;
  document.body.dataset.tab = tab;
  for (const b of $('#tabs').children) b.setAttribute('aria-pressed', b === e.target);
});

let win;
$('#open-mini').addEventListener('click', async () => {
  if (document.body.classList.contains('mini-open')) return win.close();
  const size = { width: 360, height: 580 };
  resume = app.playing() || !ready;
  app.time();
  win = null;
  try {
    // Chrome/Edge: jendela yang selalu di atas aplikasi lain. Browser lain: popup biasa.
    win = window.documentPictureInPicture
      ? await documentPictureInPicture.requestWindow(size)
      : window.open('/mini', 'senandung-mini', `popup,width=${size.width},height=${size.height}`);
  } catch { /* ditangani di bawah */ }
  if (!win) return toast('Browser memblokir mini player. Izinkan popup untuk situs ini, lalu coba lagi.');
  player?.pauseVideo();
  document.body.classList.add('mini-open');
  $('#open-mini span').textContent = 'Tutup mini';
  if (!window.documentPictureInPicture) return;
  win.senandung = app;
  win.document.title = 'Senandung';
  win.document.body.style.cssText = 'margin:0;background:#121316';
  // YouTube menolak iframe tanpa referrer, jadi player ditaruh di halaman /mini, bukan langsung di jendela PiP.
  const frame = win.document.createElement('iframe');
  frame.src = new URL('/mini', location.href);
  frame.allow = 'autoplay; encrypted-media';
  frame.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
  win.document.body.append(frame);
  win.addEventListener('pagehide', app.miniClosed);
});

mountNowPlaying(document.body, app);
changed();
