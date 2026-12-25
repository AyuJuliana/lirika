import { guessSong, pickLyrics } from './lyrics.js';

export { Room } from './room.js';

const json = (data, status = 200, maxAge = 0) =>
  Response.json(data, { status, headers: { 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' } });

const get = (url, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(12000) });

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);

const seconds = (iso) => {
  const [, d = 0, h = 0, m = 0, s = 0] = iso?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/) ?? [];
  return d * 86400 + h * 3600 + m * 60 + +s;
};

async function search(url, env, country) {
  const q = url.searchParams.get('q')?.trim().slice(0, 200);
  if (!q) return json({ error: 'empty' }, 400);
  if (!env.YOUTUBE_API_KEY) return json({ error: 'no_key' }, 503);

  const youtube = async (path, params) => {
    const res = await get(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { 'X-Goog-Api-Key': env.YOUTUBE_API_KEY });
    const body = await res.json();
    if (res.ok) return body.items;
    console.error('youtube', path, res.status, body.error?.message);
    const why = `${body.error?.errors?.[0]?.reason} ${body.error?.message}`;
    throw Object.assign(new Error('youtube'), { kind: /quota|rateLimit/i.test(why) ? 'quota' : /API key|accessNotConfigured|forbidden/i.test(why) ? 'bad_key' : 'youtube' });
  };

  try {
    const items = await youtube('search', {
      part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '20', q,
      ...(/^[A-Z]{2}$/.test(country) && country !== 'XX' ? { regionCode: country } : {}),
    });
    const details = items.length
      ? await youtube('videos', { part: 'contentDetails', id: items.map((i) => i.id.videoId).join(',') })
      : [];
    const length = new Map(details.map((d) => [d.id, seconds(d.contentDetails.duration)]));
    return json(
      items.map((i) => ({
        id: i.id.videoId,
        title: decode(i.snippet.title),
        channel: decode(i.snippet.channelTitle),
        duration: length.get(i.id.videoId) ?? 0,
      })),
      200,
      86400, // kuota search cuma 100 panggilan per hari, jadi hasilnya disimpan browser
    );
  } catch (e) {
    if (!e.kind) console.error('youtube', e.message);
    return json({ error: e.kind ?? 'youtube' }, 502);
  }
}

async function video(url) {
  const id = url.searchParams.get('id') ?? '';
  if (!/^[\w-]{11}$/.test(id)) return json({ error: 'bad_id' }, 400);
  const res = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
  if (!res.ok) return json({ error: 'not_found' }, 404);
  const v = await res.json();
  return json({ id, title: v.title, channel: v.author_name, duration: 0 }, 200, 86400);
}

async function lyrics(url) {
  const title = url.searchParams.get('title')?.slice(0, 200);
  const channel = url.searchParams.get('channel')?.slice(0, 200) ?? '';
  const duration = Number(url.searchParams.get('duration')) || 0;
  if (!title) return json({ error: 'empty' }, 400);

  const lrclib = async (params) => {
    const res = await get(`https://lrclib.net/api/search?${new URLSearchParams(params)}`, { 'User-Agent': 'lirika-web-player' });
    if (!res.ok) throw new Error(`lrclib ${res.status}`);
    return res.json();
  };
  const { artist, track } = guessSong(title, channel);
  const best =
    pickLyrics(await lrclib({ track_name: track, artist_name: artist }), title, channel, duration) ??
    pickLyrics(await lrclib({ q: `${artist} ${track}` }), title, channel, duration);
  if (!best) return json({ error: 'not_found' }, 404);
  return json({ synced: best.syncedLyrics, plain: best.plainLyrics }, 200, 86400);
}

// Tanpa 0, O, 1, I, dan L supaya kodenya gampang dibacakan.
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const roomOf = (env, code) => env.ROOMS.get(env.ROOMS.idFromName(code));

async function createRoom(env) {
  for (let i = 0; i < 3; i++) {
    const code = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => LETTERS[b % LETTERS.length]).join('');
    const res = await roomOf(env, code).fetch('https://room/', { method: 'POST' });
    if (res.status === 201) return json({ code }, 201);
  }
  throw new Error('kode room bentrok');
}

function joinRoom(request, env, code) {
  if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket' }, 426);
  return roomOf(env, code).fetch(request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/search') return await search(url, env, request.cf?.country);
      if (url.pathname === '/api/video') return await video(url);
      if (url.pathname === '/api/lyrics') return await lyrics(url);
      if (url.pathname === '/api/room' && request.method === 'POST') return await createRoom(env);
      const code = url.pathname.match(/^\/api\/room\/([2-9A-HJKMNP-Z]{6})$/)?.[1];
      if (code) return await joinRoom(request, env, code);
    } catch (e) {
      console.error(url.pathname, e.message);
      return json({ error: 'upstream' }, 502);
    }
    return json({ error: 'not_found' }, 404);
  },
};
