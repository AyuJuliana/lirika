// Mode bareng: koneksi ke room, daftar orang, chat, dan undangan. Pemutaran lagu tetap diurus app.js.

const COLORS = ['#ff8a70', '#6cbcff', '#b4e35a', '#dd93ff', '#ffb938', '#3fd0d4', '#ff8fbe', '#a3a5ff', '#4fdca0', '#e9e052'];
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const codeIn = (text) => text.trim().toUpperCase().match(/(?:^|ROOM=)([2-9A-HJKMNP-Z]{6})$/)?.[1];

export function avatar({ name, color }, title = name) {
  const el = document.createElement('i');
  el.className = 'avatar';
  el.style.setProperty('--c', COLORS[color]);
  el.textContent = [...name][0].toUpperCase();
  el.title = title;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

export function createRoom({ me, saveMe, toast, onEnter, onState, onLeave }) {
  let ws = null, you = null, tries = 0, retry, unread = 0, lastAuthor = null;

  const room = {
    code: null, playing: false, rev: -1, pos: 0, since: 0,
    position: () => Math.max(0, room.pos + (room.playing ? (performance.now() - room.since) / 1000 : 0)),
    send(msg) {
      if (!room.code || ws?.readyState !== 1) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
  };

  function connect(code) {
    const socket = ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/room/${code}`);
    let waiting = false;
    const lost = (why) => {
      clearInterval(beat);
      if (socket !== ws) return;
      ws = null;
      socket.close();
      closed(code, why);
    };
    // Laptop yang baru bangun tidak sadar koneksinya mati, jadi server disapa berkala.
    const beat = setInterval(() => {
      if (waiting) return lost();
      if (socket.readyState === 1) { waiting = true; socket.send('ping'); }
    }, 20_000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join', name: me.name, key: me.key }));
    socket.onclose = (e) => lost(e.code);
    socket.onmessage = ({ data }) => {
      waiting = false;
      if (socket !== ws || data === 'pong') return;
      const msg = JSON.parse(data);
      if (msg.type === 'welcome') entered(code, msg);
      else if (msg.type === 'chat') addChat(msg.message);
      else if (msg.type === 'state') {
        const moved = msg.rev !== room.rev;
        Object.assign(room, { playing: msg.playing, rev: msg.rev, pos: msg.pos, since: performance.now() });
        renderPeople(msg.people);
        onState(msg, moved);
      }
    };
  }

  function entered(code, msg) {
    const first = !room.code;
    tries = 0;
    you = msg.you;
    room.rev = -1;
    room.code = code;
    status('');
    lastAuthor = null;
    $('#chat-log').replaceChildren();
    msg.chat.forEach((m) => addChat(m, true));
    if (!first) return;
    $('#room-dialog').close();
    history.replaceState(null, '', `/?room=${code}`);
    document.body.classList.add('room');
    for (const el of $$('.room-code')) el.textContent = code;
    modeButtons();
    setUnread(0);
    onEnter();
  }

  function closed(code, why) {
    const message = { 4404: 'Room itu nggak ada, atau sudah ditutup.', 4429: 'Room itu sudah penuh (50 orang).' }[why];
    if (!room.code) return formError(message ?? 'Nggak bisa nyambung ke room. Cek koneksi kamu, lalu coba lagi.');
    if (message) { leave(); return toast(message); }
    status('Menyambung ulang…');
    retry = setTimeout(() => connect(code), Math.min(15_000, 1000 * 2 ** tries++));
  }

  function leave() {
    const socket = ws;
    ws = null;
    clearTimeout(retry);
    socket?.close();
    room.code = null;
    history.replaceState(null, '', '/');
    document.body.classList.remove('room');
    status('');
    modeButtons();
    onLeave();
  }

  const status = (text) => { $('#room-status').textContent = text; };
  function modeButtons() {
    $('#solo').setAttribute('aria-pressed', !room.code);
    $('#together').setAttribute('aria-pressed', !!room.code);
  }

  function renderPeople(list) {
    const people = list.toSorted((a, b) => (b.id === you) - (a.id === you)); // kamu selalu paling depan
    const shown = people.length > 5 ? people.slice(0, 4) : people;
    $('#people').replaceChildren(...shown.map((p) => avatar(p, p.id === you ? `${p.name} (kamu)` : p.name)));
    const more = document.createElement('span');
    more.textContent = shown.length < people.length ? `+${people.length - shown.length}` : '';
    $('#people').append(more);
    $('#people').dataset.more = people.length > 1 ? `+${people.length - 1}` : ''; // layar sempit cuma muat satu avatar
    $('#people').setAttribute('aria-label', `${people.length} orang di room: ${people.map((p) => p.name).join(', ')}`);
    $('#people').title = people.map((p) => p.name).join(', ');
  }

  // Chat
  const log = $('#chat-log');
  function setUnread(n) {
    unread = n;
    for (const el of $$('.unread')) { el.textContent = n > 9 ? '9+' : n || ''; }
  }
  function addChat(m, old = false) {
    const nearEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const mine = m.id === you;
    const li = document.createElement('li');
    li.className = m.act ? 'act' : mine ? 'mine' : '';
    li.style.setProperty('--c', COLORS[m.color]);
    const body = document.createElement('p');
    body.textContent = m.text;
    if (m.act || (!mine && lastAuthor !== m.id)) {
      const name = document.createElement('strong');
      name.textContent = m.name;
      if (m.act) body.prepend(name, ' ');
      else li.append(name);
    }
    li.append(body);
    li.title = new Date(m.at).toLocaleTimeString('id', { hour: '2-digit', minute: '2-digit' });
    lastAuthor = m.act ? null : m.id;
    log.append(li);
    if (log.children.length > 200) log.firstChild.remove();
    if (old || mine || nearEnd) log.scrollTop = log.scrollHeight;
    if (!old && !m.act && !mine && !log.checkVisibility()) setUnread(unread + 1);
  }
  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#chat-text').value.trim();
    if (!text) return;
    if (room.send({ type: 'chat', text })) $('#chat-text').value = '';
    else toast('Pesan belum terkirim, room lagi menyambung ulang.');
  });

  // Buat atau gabung
  const form = $('#room-form');
  const formError = (text) => { $('#room-error').textContent = text; form.classList.remove('busy'); };
  const labelSubmit = () => { $('#room-submit').textContent = $('#room-input').value.trim() ? 'Gabung ke room' : 'Buat room baru'; };
  function ask(code = '') {
    $('#room-title').textContent = code ? 'Kamu diajak dengerin bareng' : 'Dengerin bareng';
    $('#room-input').value = code;
    $('#room-name').value = me.name;
    formError('');
    labelSubmit();
    if (!$('#room-dialog').open) $('#room-dialog').showModal();
    (me.name ? $('#room-submit') : $('#room-name')).focus();
  }
  $('#room-input').addEventListener('input', labelSubmit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = $('#room-input').value;
    const name = $('#room-name').value.trim();
    let code = codeIn(typed);
    if (!name) return formError('Isi nama kamu dulu, biar yang lain tahu.');
    if (typed.trim() && !code) return formError('Kodenya 6 huruf dan angka, misalnya K7Q2MX. Link undangan juga bisa ditempel.');
    formError('');
    form.classList.add('busy');
    me.name = name;
    saveMe(me);
    try {
      code ??= (await (await fetch('/api/room', { method: 'POST' })).json()).code;
      if (!code) throw new Error('tanpa kode');
    } catch { return formError('Room-nya gagal dibuat. Coba lagi sebentar.'); }
    connect(code);
  });
  $('#room-cancel').addEventListener('click', () => $('#room-dialog').close());
  $('#room-dialog').addEventListener('close', () => { // batal di tengah menyambung
    if (room.code) return;
    const socket = ws;
    ws = null;
    socket?.close();
    form.classList.remove('busy');
  });

  async function invite() {
    const url = `${location.origin}/?room=${room.code}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      return navigator.share({ title: 'Lirika', text: 'Dengerin bareng aku di Lirika', url }).catch(() => {});
    }
    try { await navigator.clipboard.writeText(url); toast('Link undangan disalin. Kirim ke temanmu.'); }
    catch { prompt('Salin link ini, lalu kirim ke temanmu:', url); }
  }
  for (const el of $$('.invite')) el.addEventListener('click', invite);
  $('#solo').addEventListener('click', () => { if (!room.code) return; const { code } = room; leave(); toast(`Kamu keluar dari room ${code}.`); });
  for (const el of $$('#together, #start-room')) el.addEventListener('click', () => { if (!room.code) ask(); });

  room.seen = () => setUnread(0);
  const invited = codeIn(`ROOM=${new URLSearchParams(location.search).get('room') ?? ''}`);
  if (invited) ask(invited);
  return room;
}
