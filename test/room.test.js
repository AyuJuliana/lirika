import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newRoom, position, Room } from '../src/room.js';

const budi = { id: 'b', name: 'Budi' };
const lagu = (n, duration = 200) => ({ id: `video-0000${n}`, title: `Lagu ${n}`, channel: 'C', duration });
const roomWith = (...tracks) => {
  const s = newRoom();
  apply(s, { type: 'add', tracks }, budi, 0);
  return s;
};

test('room: lagu pertama langsung jalan, posisinya dihitung server', () => {
  const s = roomWith(lagu(1), lagu(2));
  assert.equal(s.current, 1);
  assert.equal(s.queue[0].by, budi);
  assert.equal(position(s, 1000), 0); // masih jeda awal
  assert.equal(position(s, 11_500), 10);
  apply(s, { type: 'pause' }, budi, 11_500);
  assert.equal(position(s, 60_000), 10);
  apply(s, { type: 'play' }, budi, 60_000);
  assert.equal(position(s, 65_000), 15);
  apply(s, { type: 'seek', uid: 1, pos: 9999 }, budi, 65_000);
  assert.equal(position(s, 65_000), 200);
});

test('room: dua orang menekan lewati bersamaan cuma melewati satu lagu', () => {
  const s = roomWith(lagu(1), lagu(2), lagu(3));
  assert.equal(apply(s, { type: 'next', uid: 1 }, budi, 5000), 'ngelewatin “Lagu 1”');
  assert.equal(apply(s, { type: 'next', uid: 1 }, budi, 5001), null);
  assert.equal(s.current, 2);
});

test('room: laporan lagu selesai yang terlalu cepat diabaikan, antrean habis lalu jalan lagi', () => {
  const s = roomWith(lagu(1));
  assert.equal(apply(s, { type: 'ended', uid: 1 }, budi, 50_000), null);
  assert.equal(apply(s, { type: 'ended', uid: 1 }, budi, 201_000), '');
  assert.deepEqual([s.playing, s.ended, s.current], [false, true, 1]);
  apply(s, { type: 'add', tracks: [lagu(2)] }, budi, 300_000);
  assert.deepEqual([s.playing, s.ended, s.current], [true, false, 2]);
});

test('room: hapus lagu yang sedang diputar', () => {
  const s = roomWith(lagu(1), lagu(2));
  apply(s, { type: 'remove', uid: 1 }, budi, 1);
  assert.deepEqual([s.current, s.playing], [2, true]);
  apply(s, { type: 'remove', uid: 2 }, budi, 1);
  assert.deepEqual([s.current, s.playing, s.queue.length], [null, false, 0]);
});

test('room: data aneh dari luar ditolak', () => {
  const s = newRoom();
  for (const tracks of [undefined, 'x', [null], [{ id: '"><script>', title: 'x' }], [{ id: 'abcdefghijk' }]])
    assert.equal(apply(s, { type: 'add', tracks }, budi, 0), null);
  assert.equal(apply(s, { type: 'entah' }, budi, 0), null);
  apply(s, { type: 'add', tracks: Array(500).fill(lagu(1)) }, budi, 0);
  assert.equal(s.queue.length, 200);
  assert.equal(apply(s, { type: 'seek', uid: 1, pos: 'NaN' }, budi, 0), null);
});

test('room: alarm menghapus room yang kosong, tapi menunggu kalau masih ada orang', async () => {
  globalThis.WebSocketRequestResponsePair ??= class {};
  const isi = new Map(), orang = [];
  let alarm = 0, siap;
  const room = new Room({
    setWebSocketAutoResponse() {}, blockConcurrencyWhile: (f) => { siap = f(); }, getWebSockets: () => orang,
    storage: { get: async (k) => isi.get(k), put: async (k, v) => isi.set(k, v), deleteAll: async () => isi.clear(), setAlarm: async (t) => { alarm = t; } },
  });
  await siap; // Cloudflare menahan permintaan sampai ini selesai
  assert.equal((await room.fetch(new Request('https://room/', { method: 'POST' }))).status, 201);
  assert.equal((await room.fetch(new Request('https://room/', { method: 'POST' }))).status, 409); // kode yang sama tidak menimpa room lain
  assert.ok(alarm > Date.now() + 86_000_000);
  orang.push({}); alarm = 0;
  await room.alarm();
  assert.ok(alarm > 0 && isi.size === 1);
  orang.pop();
  await room.alarm();
  assert.equal(isi.size, 0);
  assert.equal(room.state, undefined);
});
