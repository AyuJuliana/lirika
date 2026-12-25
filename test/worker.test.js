import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { guessSong, pickLyrics } from '../src/lyrics.js';
import { nextIndex, shuffled, unshuffled } from '../public/queue.js';
import { parseLrc, videoId } from '../public/shared.js';

const call = (path, env = {}) => worker.fetch(new Request(`http://localhost${path}`), env);

test('judul YouTube dipecah jadi artis dan lagu', () => {
  const cases = [
    ['Coldplay - Yellow (Official Video)', 'Coldplay', 'Coldplay', 'Yellow'],
    ['Hindia - Evaluasi | Official Music Video', 'Hindia', 'Hindia', 'Evaluasi'],
    ['NADIN AMIZAH - BERTAUT (OFFICIAL LYRIC VIDEO)', 'Nadin Amizah', 'NADIN AMIZAH', 'BERTAUT'],
    ['Tulus - Hati-Hati di Jalan (Official Lyric Video)', 'Tulus', 'Tulus', 'Hati-Hati di Jalan'],
    ['Yellow', 'Coldplay - Topic', 'Coldplay', 'Yellow'],
    ['Mark Ronson - Uptown Funk (Official Video) ft. Bruno Mars', 'MarkRonsonVEVO', 'Mark Ronson', 'Uptown Funk'],
  ];
  for (const [title, channel, artist, track] of cases) assert.deepEqual(guessSong(title, channel), { artist, track }, title);
});

test('lirik: lagu lain ditolak, yang tersinkron dan durasinya dekat menang', () => {
  const r = (id, o) => ({ id, trackName: 'Yellow', artistName: 'Coldplay', duration: 270, plainLyrics: 'x', ...o });
  const list = [r(1), r(2, { syncedLyrics: 'x', duration: 300 }), r(3, { syncedLyrics: 'x' }), r(4, { syncedLyrics: 'x', artistName: 'Orang Lain' })];
  assert.equal(pickLyrics(list, 'Coldplay - Yellow', 'Coldplay', 269).id, 3);
  assert.equal(pickLyrics([list[3]], 'Coldplay - Yellow', 'Coldplay', 269), null);
});

test('LRC dan link YouTube terbaca', () => {
  assert.deepEqual(parseLrc('[ar:X]\n[00:12.50] dua\n[00:01.00][01:00.00] satu'), [
    { t: 1, text: 'satu' }, { t: 12.5, text: 'dua' }, { t: 60, text: 'satu' },
  ]);
  for (const u of ['https://youtu.be/yKNxeF4KMsY?si=a', 'https://www.youtube.com/watch?list=x&v=yKNxeF4KMsY', 'music.youtube.com/watch?v=yKNxeF4KMsY', 'https://youtube.com/shorts/yKNxeF4KMsY'])
    assert.equal(videoId(u), 'yKNxeF4KMsY', u);
  assert.equal(videoId('coldplay yellow'), null);
  assert.equal(videoId('https://evil.com/watch?v=yKNxeF4KMsY'), null);
});

test('search: tanpa key, sukses, dan kuota habis', async (t) => {
  assert.equal((await (await call('/api/search?q=a')).json()).error, 'no_key');

  const mock = t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(url.includes('/search?')
      ? { items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 'A &amp; B - It&#39;s', channelTitle: 'C' } }] }
      : { items: [{ id: 'abcdefghijk', contentDetails: { duration: 'PT1H2M3S' } }] }));
  const ok = await call('/api/search?q=a', { YOUTUBE_API_KEY: 'uji' });
  assert.deepEqual(await ok.json(), [{ id: 'abcdefghijk', title: "A & B - It's", channel: 'C', duration: 3723 }]);
  assert.ok(!mock.mock.calls.some((c) => c.arguments[0].includes('uji')), 'key tidak boleh ada di URL');

  mock.mock.mockImplementation(async () => Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }));
  assert.equal((await (await call('/api/search?q=a', { YOUTUBE_API_KEY: 'uji' })).json()).error, 'quota');

  mock.mock.mockImplementation(async () => Response.json({ error: { message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }] } }, { status: 400 }));
  assert.equal((await (await call('/api/search?q=a', { YOUTUBE_API_KEY: 'uji' })).json()).error, 'bad_key');
});

test('acak: lagu aktif tetap, semua lagu ada, dan urutan asli bisa kembali', () => {
  const asli = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
  const acak = shuffled([...asli], 2);
  assert.equal(acak.queue[acak.index].id, 'c');
  assert.deepEqual(acak.queue.map((t) => t.id).sort(), ['a', 'b', 'c', 'd', 'e']);
  acak.queue.push({ id: 'baru1' }, { id: 'baru2' });
  const balik = unshuffled(acak.queue, acak.index);
  assert.deepEqual(balik.queue.map((t) => t.id), ['a', 'b', 'c', 'd', 'e', 'baru1', 'baru2']);
  assert.equal(balik.index, 2);
});

test('ulang: hanya mode semua yang kembali ke awal', () => {
  assert.equal(nextIndex(0, 3, 'off'), 1);
  assert.equal(nextIndex(2, 3, 'off'), -1);
  assert.equal(nextIndex(2, 3, 'all'), 0);
  assert.equal(nextIndex(-1, 0, 'all'), -1);
});
