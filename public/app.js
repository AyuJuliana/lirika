import { nextIndex, shuffled, unshuffled } from './queue.js';
import { avatar, createRoom } from './room.js';
import { clock, createPlayer, mountNowPlaying, parseLrc, videoId } from './shared.js';

const $ = (s) => document.querySelector(s);
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }; // gagal kalau penyimpanan penuh atau mode privat

let { queue, index } = read('queue', { queue: [], index: -1 });
const offsets = read('offsets', {});
const mode = read('mode', { shuffle: false, repeat: 'off' });
let playlists = read('playlists', []);
let opened = null; // playlist yang sedang dibuka
let fails = 0;
let ready = null; // promise player di jendela yang sedang memutar
let player = null;
let main = null; // player halaman utama, disimpan selama mini terbuka
let at = 0;
let resume = true;
let lyricsFor = 0;
let loaded = null; // lagu yang sedang ada di player
let solo = null; // antrean sendiri, disimpan selama di room

const app = {
  lyrics: { status: 'idle' },
  track: () => queue[index],
  offset: () => offsets[app.track()?.id] ?? 0,
  time: () => (at = player?.getCurrentTime?.() ?? at),
  duration: () => player?.getDuration?.() || app.track()?.duration || 0,
  playing: () => [1, 3].includes(player?.getPlayerState?.()),
  seek(t) {
    if (room.code) act({ type: 'seek', uid: app.track()?.uid, pos: Math.max(0, t) });
    else player?.seekTo(Math.max(0, t), true);
  },
  seekLine(t) {
    if (room.code) toast('Di room, lirik nggak bisa diketuk, supaya lagunya nggak loncat buat semua orang.');
    else app.seek(t);
  },
  toggle() {
    if (!app.track()) return;
    if (room.code) {
      if (!room.playing) act({ type: 'play' });
      else if (app.playing()) act({ type: 'pause' });
      else if (loaded === app.track()) follow(); // cuma ketinggalan sendiri, jadi menyusul
      else load(room.position());
    } else if (!ready || loaded !== app.track()) load();
    else if (app.playing()) player.pauseVideo();
    else player?.playVideo();
  },
  next() {
    if (room.code) {
      if (index === queue.length - 1) toast('Ini lagu terakhir. Tambah lagu dulu, ya.');
      else act({ type: 'next', uid: app.track()?.uid });
      return;
    }
    const i = nextIndex(index, queue.length, mode.repeat);
    if (i >= 0) playAt(i);
  },
  prev: () => { if (app.time() > 3 || index < 1) app.seek(0); else playAt(index - 1); },
  onState(state) {
    if (room.code) { if (state === 0 && app.track()) room.send({ type: 'ended', uid: app.track().uid }); }
    else if (state === 0 && mode.repeat === 'one') { app.seek(0); player?.playVideo(); }
    else if (state === 0) app.next();
    if (state === 1) fails = 0;
    const track = app.track();
    if (state === 1 && track && !track.duration) { // lagu dari link: durasi baru ketahuan setelah diputar
      track.duration = Math.round(player?.getDuration() ?? 0);
      if (!track.duration) return;
      if (room.code) room.send({ type: 'duration', uid: track.uid, duration: track.duration });
      changed();
      loadLyrics();
    }
  },
  onError(code) {
    if (room.code && code !== 153) {
      room.send({ type: 'failed', uid: app.track()?.uid });
      return toast(`"${app.track()?.title}" nggak bisa diputar di tempatmu. Lagunya dilewati kalau semua orang juga gagal.`);
    }
    toast(code === 153
      ? 'YouTube menolak pemutar ini (error 153). Matikan pemblokir referrer di browser.'
      : `"${app.track()?.title}" nggak boleh diputar di luar YouTube, jadi dilewati.`);
    if (code !== 153 && ++fails < queue.length) app.next(); // berhenti kalau semua lagu gagal, supaya mode ulang tidak berputar terus
  },
  // Dipanggil mini player
  start: () => (room.code ? { at: room.position(), resume: room.playing } : { at, resume }),
  async miniReady(promise) {
    main = { ready, player };
    [ready, player] = [promise, null];
    if (lyricsFor !== app.track() && app.track().duration) loadLyrics(); // mini dibuka sebelum lagu pernah diputar di halaman utama
    const p = await promise;
    if (ready !== promise) return;
    player = p;
    if (room.code) follow();
  },
  miniClosed() {
    document.body.classList.remove('mini-open');
    $('#open-mini span').textContent = 'Mini player';
    if (!main) return;
    resume = app.playing() && !document.hidden;
    app.time();
    ({ ready, player } = main);
    main = null;
    if (!app.track()) return;
    if (room.code) load(room.position(), room.playing);
    else load(at, resume);
  },
};
window.lirika = app;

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
  const track = (loaded = app.track());
  at = start;
  if (lyricsFor !== track) track.duration ? loadLyrics() : (app.lyrics = { status: 'loading' });
  document.body.classList.add('has-track');
  const fresh = !ready;
  try {
    const promise = (ready ??= createPlayer($('#player'), app, start, autoplay));
    const p = await promise;
    if (ready !== promise) return;
    player = p;
    if (fresh && room.code) follow(); // posisi room sudah maju selama player dimuat
    if (fresh || app.track() !== track) return;
    p[autoplay ? 'loadVideoById' : 'cueVideoById']({ videoId: track.id, startSeconds: start });
  } catch (e) {
    ready = loaded = null;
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
  if (room.code) return act({ type: 'pick', uid: queue[i].uid });
  index = i;
  changed();
  load();
}

function changed() {
  if (!room.code) write('queue', { queue, index });
  $('#open-mini').disabled = !app.track();
  $('#clear').hidden = !queue.length;
  $('#queue-empty').hidden = !!queue.length;
  $('#pl-form button').disabled = !queue.length;
  $('#pl-add').disabled = !app.track();
  $('#queue-list').replaceChildren(...queue.map((track, i) => row(track, {
    current: i === index,
    label: `Putar ${track.title}${track.by ? `, ditambah ${track.by.name}` : ''}`,
    onPlay: () => playAt(i),
    action: { icon: 'x', label: `Hapus ${track.title} dari antrean`, run: () => removeAt(i) },
  })));
  renderOffset();
}

function removeAt(i) {
  if (room.code) return act({ type: 'remove', uid: queue[i].uid });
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
  loaded = null;
  document.body.classList.remove('has-track');
  player?.stopVideo();
  app.lyrics = { status: 'idle' };
  changed();
}

function row(track, { current, label, onPlay, action }) {
  const li = $('#row').content.firstElementChild.cloneNode(true);
  const [play, side] = li.querySelectorAll('button');
  if (track.id) li.querySelector('img').src = `https://i.ytimg.com/vi/${track.id}/mqdefault.jpg`;
  li.querySelector('.name').textContent = track.title;
  li.querySelector('.by').textContent = [track.channel, track.duration && clock(track.duration)].filter(Boolean).join(' · ');
  if (current) li.setAttribute('aria-current', 'true');
  if (track.by) side.before(avatar(track.by, `Ditambah ${track.by.name}`));
  play.setAttribute('aria-label', label);
  play.addEventListener('click', onPlay);
  side.setAttribute('aria-label', action.label);
  side.title = action.label;
  side.querySelector('use').setAttribute('href', `#i-${action.icon}`);
  side.addEventListener('click', action.run);
  return li;
}

let results = [];
function renderResults(tracks = results) {
  results = tracks;
  $('#results').replaceChildren(...tracks.map((track) => row(track, {
    label: room.code ? `Tambah ${track.title} ke antrean room` : `Putar ${track.title} sekarang`,
    onPlay: () => {
      if (room.code) return add([track]);
      queue.splice(index + 1, 0, { ...track });
      playAt(index + 1);
    },
    action: { icon: 'plus', label: `Tambah ${track.title} ke antrean`, run: () => add([track]) },
  })));
}

function add(tracks) {
  const note = tracks.length > 1 ? `${tracks.length} lagu masuk antrean.` : `"${tracks[0].title}" masuk antrean.`;
  if (room.code) return act({ type: 'add', tracks: tracks.map(saved) }) && toast(note);
  queue.push(...tracks.map((track) => ({ ...track })));
  if (index < 0) playAt(0); else { changed(); toast(note); }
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
// `tab` untuk layar kecil, `side` untuk kolom kanan di layar lebar.
function showTab(tab) {
  const { dataset } = document.body;
  dataset.tab = tab;
  if (tab === 'queue' || tab === 'chat') dataset.side = tab;
  for (const b of document.querySelectorAll('button[data-tab]')) {
    b.setAttribute('aria-pressed', b.dataset.tab === (b.closest('#tabs') ? dataset.tab : dataset.side));
  }
  if (tab !== 'chat') return;
  room.seen();
  $('#chat-log').scrollTop = 1e9;
}
for (const b of document.querySelectorAll('button[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));
$('#start-solo').addEventListener('click', () => { showTab('search'); $('#q').focus(); });

function renderMode() {
  $('#shuffle').setAttribute('aria-pressed', mode.shuffle);
  $('#repeat').setAttribute('aria-pressed', mode.repeat !== 'off');
  $('#repeat').classList.toggle('one', mode.repeat === 'one');
  const label = { off: 'Ulang: mati', all: 'Ulang: semua lagu', one: 'Ulang: lagu ini' }[mode.repeat];
  $('#repeat').setAttribute('aria-label', label);
  $('#repeat').title = label;
  write('mode', mode);
}
$('#shuffle').addEventListener('click', () => {
  mode.shuffle = !mode.shuffle;
  if (queue.length) ({ queue, index } = (mode.shuffle ? shuffled : unshuffled)(queue, index));
  renderMode();
  changed();
});
$('#repeat').addEventListener('click', () => {
  mode.repeat = { off: 'all', all: 'one', one: 'off' }[mode.repeat];
  renderMode();
});

function playPlaylist(list, i = mode.shuffle ? Math.floor(Math.random() * list.tracks.length) : 0) {
  if (!list.tracks.length) return;
  if (room.code) return add(list.tracks);
  queue = list.tracks.map((track) => ({ ...track }));
  index = i;
  if (mode.shuffle) ({ queue, index } = shuffled(queue, index));
  playAt(index);
}

function savePlaylists() {
  if (!write('playlists', playlists)) toast('Playlist nggak bisa disimpan. Penyimpanan browser penuh atau mode privat.');
  renderPlaylists();
}

function renderPlaylists() {
  $('#pl-title').textContent = opened?.name ?? 'Playlist';
  $('#pl-back').hidden = $('#pl-actions').hidden = !opened;
  $('#pl-form').hidden = !!opened;
  $('#pl-play').textContent = room.code ? 'Tambah semua' : 'Putar';
  const items = opened ? opened.tracks : playlists;
  $('#pl-note').hidden = !!items.length;
  $('#pl-note').textContent = opened ? 'Playlist ini kosong.' : 'Isi antrean dulu, lalu simpan jadi playlist di sini.';
  $('#pl-list').replaceChildren(...(opened
    ? opened.tracks.map((track, i) => row(track, {
      label: room.code ? `Tambah ${track.title} ke antrean room` : `Putar ${track.title}`,
      onPlay: () => (room.code ? add([track]) : playPlaylist(opened, i)),
      action: { icon: 'x', label: `Hapus ${track.title} dari playlist`, run: () => { opened.tracks.splice(i, 1); savePlaylists(); } },
    }))
    : playlists.map((list) => row({ id: list.tracks[0]?.id, title: list.name, channel: `${list.tracks.length} lagu` }, {
      label: `Buka playlist ${list.name}`,
      onPlay: () => { opened = list; renderPlaylists(); },
      action: room.code
        ? { icon: 'plus', label: `Tambah playlist ${list.name} ke antrean room`, run: () => playPlaylist(list) }
        : { icon: 'play', label: `Putar playlist ${list.name}`, run: () => playPlaylist(list) },
    }))));
}

const saved = ({ id, title, channel, duration }) => ({ id, title, channel, duration });
$('#pl-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#pl-name').value.trim();
  if (!name || !queue.length) return;
  const old = playlists.find((list) => list.name.toLowerCase() === name.toLowerCase());
  if (old && !confirm(`Playlist "${old.name}" sudah ada. Ganti isinya dengan antrean sekarang?`)) return;
  // Simpan urutan asli, bukan urutan acaknya.
  const tracks = (mode.shuffle ? unshuffled(queue, index).queue : queue).map(saved);
  if (old) old.tracks = tracks; else playlists.push({ name, tracks });
  $('#pl-name').value = '';
  savePlaylists();
});
$('#pl-back').addEventListener('click', () => { opened = null; renderPlaylists(); });
$('#pl-play').addEventListener('click', () => playPlaylist(opened));
$('#pl-add').addEventListener('click', () => {
  if (opened.tracks.some((track) => track.id === app.track().id)) return toast('Lagu itu sudah ada di playlist ini.');
  opened.tracks.push(saved(app.track()));
  savePlaylists();
});
$('#pl-delete').addEventListener('click', () => {
  if (!confirm(`Hapus playlist "${opened.name}"? Ini nggak bisa dibatalkan.`)) return;
  playlists = playlists.filter((list) => list !== opened);
  opened = null;
  savePlaylists();
});

// Room
const act = (msg) => room.send(msg) || void toast('Lagi menyambung ulang ke room. Coba sebentar lagi.');

const room = createRoom({
  me: read('me', null) ?? { key: crypto.randomUUID(), name: '' },
  saveMe: (me) => write('me', me),
  toast,
  onEnter() {
    solo = { queue, index };
    queue = [];
    stop(-1);
    refreshLabels();
  },
  onState(state, moved) {
    const before = app.track();
    // Objek lagu dipakai ulang supaya lirik dan player tidak dimuat lagi tiap ada kabar dari room.
    const known = new Map(queue.map((track) => [track.uid, track]));
    queue = state.queue.map((track) => Object.assign(known.get(track.uid) ?? {}, track));
    index = queue.findIndex((track) => track.uid === state.current);
    const track = app.track();
    if (!track) return before ? stop(-1) : changed();
    changed();
    if (track !== loaded) load(room.position(), room.playing);
    else if (moved) follow();
    if (track.duration && lyricsFor !== track) loadLyrics();
  },
  onLeave() {
    ({ queue, index } = solo);
    stop(index);
    showTab(document.body.dataset.tab === 'chat' ? 'search' : document.body.dataset.tab);
    document.body.dataset.side = 'queue';
    refreshLabels();
  },
});

function refreshLabels() {
  renderResults();
  renderPlaylists();
}

const drift = () => Math.abs(player.getCurrentTime() - room.position()) > 1.5;

// Menyamakan player ini dengan room.
function follow() {
  const track = app.track();
  if (!player || !track) return;
  const state = player.getPlayerState();
  if (room.playing) {
    if (drift()) player.seekTo(room.position(), true);
    if (![1, 3].includes(state)) player.playVideo();
  } else if ([1, 2, 3].includes(state)) {
    player.pauseVideo();
    if (drift()) player.seekTo(room.position(), true);
  } else player.cueVideoById({ videoId: track.id, startSeconds: room.position() }); // seekTo di sini malah memutar videonya
}

let behind = 0;
setInterval(() => {
  const track = app.track();
  if (!room.code || !track || !player) return;
  // Cadangan kalau tidak ada player yang sempat melapor lagunya selesai.
  if (room.playing && track.duration && room.position() > track.duration + 2) return room.send({ type: 'ended', uid: track.uid });
  const state = player.getPlayerState();
  if (state === 1 && (!room.playing || drift())) follow();
  behind = room.playing && ![1, 3].includes(state) ? behind + 1 : 0;
  if (behind === 2) toast('Room lagi muter lagu. Tekan putar untuk ikut dengerin.');
}, 5000);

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
      : window.open('/mini', 'lirika-mini', `popup,width=${size.width},height=${size.height}`);
  } catch { /* ditangani di bawah */ }
  if (!win) return toast('Browser memblokir mini player. Izinkan popup untuk situs ini, lalu coba lagi.');
  player?.pauseVideo();
  document.body.classList.add('mini-open');
  $('#open-mini span').textContent = 'Tutup mini';
  if (!window.documentPictureInPicture) return;
  win.lirika = app;
  win.document.title = 'Lirika';
  win.document.body.style.cssText = 'margin:0;background:#14111b';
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
renderMode();
renderPlaylists();
