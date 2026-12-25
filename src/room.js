// Satu room = satu Durable Object. Server yang memegang antrean dan posisi lagu, browser cuma mengikuti.

const DAY = 86400_000;
const MAX_PEOPLE = 50, MAX_QUEUE = 200, MAX_CHAT = 100, MAX_BYTES = 60_000;

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function cleanTrack(t) {
  const title = text(t?.title, 200);
  if (!/^[\w-]{11}$/.test(t?.id) || !title) return null;
  return { id: t.id, title, channel: text(t.channel, 100), duration: cleanDuration(t.duration) };
}
const cleanDuration = (d) => (d > 0 && d < 86400 ? Math.round(d) : 0);

export const newRoom = () => ({ queue: [], current: null, playing: false, pos: 0, at: 0, ended: false, rev: 0, n: 0 });

const currentTrack = (s) => s.queue.find((t) => t.uid === s.current);

// Bisa negatif sebentar di awal lagu, lihat `start`.
const rawPosition = (s, now) => (s.playing ? s.pos + (now - s.at) / 1000 : s.pos);
export const position = (s, now) => Math.min(Math.max(0, rawPosition(s, now)), currentTrack(s)?.duration || Infinity);

// `rev` naik tiap pemutaran berubah, supaya browser tahu kapan harus menyamakan player-nya.
function setPlayback(s, change) {
  Object.assign(s, { ended: false }, change);
  s.rev++;
}
// Jeda 1,5 detik memberi semua browser waktu memuat videonya sebelum hitungan jalan.
const start = (s, track, now) => setPlayback(s, { current: track.uid, playing: true, pos: 0, at: now + 1500 });

function advance(s, now) {
  const next = s.queue[s.queue.indexOf(currentTrack(s)) + 1];
  if (next) start(s, next, now);
  else setPlayback(s, { playing: false, pos: 0, ended: true });
}

// Mengubah `s`. Hasilnya teks untuk catatan di chat ('' kalau tak perlu dicatat), atau null kalau pesannya diabaikan.
export function apply(s, msg, by, now) {
  const track = s.queue.find((t) => t.uid === msg.uid);
  const isCurrent = track && track.uid === s.current;
  switch (msg.type) {
    case 'add': {
      const tracks = (Array.isArray(msg.tracks) ? msg.tracks : []).map(cleanTrack).filter(Boolean)
        .slice(0, MAX_QUEUE - s.queue.length).map((t) => ({ ...t, uid: ++s.n, by }));
      if (!tracks.length) return null;
      s.queue.push(...tracks);
      if (!currentTrack(s) || s.ended) start(s, tracks[0], now);
      return tracks.length > 1 ? `nambah ${tracks.length} lagu` : `nambah “${tracks[0].title}”`;
    }
    case 'pick':
      if (!track) return null;
      start(s, track, now);
      return `muter “${track.title}”`;
    case 'play':
      if (!currentTrack(s) || s.playing) return null;
      setPlayback(s, { playing: true, at: now });
      return '';
    case 'pause':
      if (!s.playing) return null;
      setPlayback(s, { pos: position(s, now), playing: false });
      return 'menjeda lagu';
    case 'seek':
      if (!isCurrent || !(msg.pos >= 0)) return null;
      setPlayback(s, { pos: Math.min(msg.pos, track.duration || 86400), at: now });
      return '';
    case 'next': // `uid` membuat dua orang yang menekan bersamaan cuma melewati satu lagu
      if (!isCurrent || s.queue.at(-1) === track) return null;
      advance(s, now);
      return `ngelewatin “${track.title}”`;
    case 'ended':
      if (!isCurrent || !s.playing || (track.duration && position(s, now) < track.duration - 5)) return null;
      advance(s, now);
      return '';
    case 'remove': {
      if (!track) return null;
      const next = s.queue[s.queue.indexOf(track) + 1];
      s.queue = s.queue.filter((t) => t !== track);
      if (isCurrent && next) start(s, next, now);
      else if (isCurrent) setPlayback(s, { current: null, playing: false, pos: 0 });
      return `ngehapus “${track.title}”`;
    }
    case 'duration': // lagu dari link: durasinya baru diketahui setelah diputar
      if (!track || track.duration || !cleanDuration(msg.duration)) return null;
      track.duration = cleanDuration(msg.duration);
      return '';
  }
  return null;
}

export class Room {
  constructor(ctx) {
    this.ctx = ctx;
    this.rates = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.state = await ctx.storage.get('state');
      this.chat = (await ctx.storage.get('chat')) ?? [];
    });
  }

  async fetch(request) {
    if (request.method === 'POST') {
      if (this.state) return new Response(null, { status: 409 });
      this.state = newRoom();
      await this.ctx.storage.put('state', this.state);
      await this.ctx.storage.setAlarm(Date.now() + DAY);
      return new Response(null, { status: 201 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    const refuse = !this.state ? 4404 : this.ctx.getWebSockets().length >= MAX_PEOPLE ? 4429 : 0;
    if (refuse) { server.accept(); server.close(refuse); }
    else this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (!this.state || typeof raw !== 'string' || raw.length > MAX_BYTES || this.tooFast(ws)) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const now = Date.now();
    const me = ws.deserializeAttachment();
    if (!me) return msg.type === 'join' ? this.join(ws, msg, now) : undefined;

    if (msg.type === 'chat') {
      const body = text(msg.text, 500);
      if (body) await this.say({ id: me.id, name: me.name, color: me.color, text: body, at: now });
      return;
    }
    const by = { id: me.id, name: me.name, color: me.color };
    let note;
    if (msg.type === 'failed') { // dilewati hanya kalau videonya gagal di semua orang, karena blokirnya bisa cuma di satu negara
      if (msg.uid !== this.state.current) return;
      ws.serializeAttachment({ ...me, failed: msg.uid });
      if (!this.people().every((p) => p.failed === msg.uid)) return;
      if (apply(this.state, { type: 'next', uid: msg.uid }, null, now) === null && apply(this.state, { type: 'pause' }, null, now) === null) return;
      note = '';
    } else note = apply(this.state, msg, by, now);
    if (note === null) return;
    await this.ctx.storage.put('state', this.state);
    this.broadcastState();
    if (note) await this.say({ ...by, text: note, at: now, act: true });
  }

  async join(ws, msg, now) {
    const name = text(msg.name, 24);
    if (!name || typeof msg.key !== 'string' || msg.key.length < 16) return ws.close(4400);
    // Browser menyimpan kunci rahasia, orang lain cuma melihat hasil hash-nya, jadi identitas tidak bisa ditiru.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${this.ctx.id}${msg.key}`));
    const id = [...new Uint8Array(hash, 0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const track = currentTrack(this.state);
    if (!this.people().length && this.state.playing && track?.duration && position(this.state, now) >= track.duration) {
      start(this.state, track, now); // room sempat kosong sampai lagunya lewat
      await this.ctx.storage.put('state', this.state);
    }
    const used = this.people().map((p) => p.color);
    const color = this.chat.findLast((m) => m.id === id)?.color ?? [...Array(10).keys()].find((c) => !used.includes(c)) ?? parseInt(id, 16) % 10;
    ws.serializeAttachment({ id, name, color });
    ws.send(JSON.stringify({ type: 'welcome', you: id, chat: this.chat }));
    this.broadcastState();
    if (!this.chat.some((m) => m.act === 'join' && m.id === id)) await this.say({ id, name, color, text: 'gabung', at: now, act: 'join' });
  }

  async webSocketClose(ws) {
    this.broadcastState(ws);
    if (this.state && !this.people(ws).length) await this.ctx.storage.setAlarm(Date.now() + DAY);
  }
  webSocketError(ws) { return this.webSocketClose(ws); }

  async alarm() {
    if (this.ctx.getWebSockets().length) return this.ctx.storage.setAlarm(Date.now() + DAY);
    await this.ctx.storage.deleteAll();
    this.state = undefined;
    this.chat = [];
  }

  tooFast(ws) {
    const now = Date.now();
    const rate = this.rates.get(ws);
    if (!rate || now - rate.since > 5000) return void this.rates.set(ws, { since: now, count: 1 });
    return ++rate.count > 25;
  }

  people(except) {
    return this.ctx.getWebSockets().filter((ws) => ws !== except).map((ws) => ws.deserializeAttachment()).filter(Boolean);
  }

  async say(message) {
    this.chat = [...this.chat, message].slice(-MAX_CHAT);
    await this.ctx.storage.put('chat', this.chat);
    this.broadcast({ type: 'chat', message });
  }

  broadcastState(except) {
    if (!this.state) return;
    const { queue, current, playing, rev } = this.state;
    const people = [...new Map(this.people(except).map(({ id, name, color }) => [id, { id, name, color }])).values()];
    this.broadcast({ type: 'state', queue, current, playing, rev, pos: rawPosition(this.state, Date.now()), people }, except);
  }

  broadcast(message, except) {
    const data = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || !ws.deserializeAttachment()) continue;
      try { ws.send(data); } catch { /* sudah terputus */ }
    }
  }
}
