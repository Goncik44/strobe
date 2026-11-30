// STROBE – API na Cloudflare Workers.
//
// Wyszukiwanie i pobieranie audio z YouTube działa po stronie Workera:
//  - /api/search  -> wyniki wyszukiwania (tylko metadane, bez plików),
//  - /api/yt      -> sprawdzenie filmu i informacje o utworze,
//  - /api/audio   -> strumień audio z YouTube (browser zapisuje go u siebie w IndexedDB).
// Na serwerze nie zostaje żaden plik muzyczny ani beatmapa.
//
// Uwaga: YouTube potrafi blokować adresy IP centrów danych i zmieniać API.
// Gdy import z YouTube nie działa, gra nadal pozwala dodać własny plik z urządzenia.

import { MAX_SONG_SECONDS } from '../shared/limits.js';
import { readCachedAudio, writeCachedAudio } from './cache.js';
import { downloadViaNotube } from './notube.js';

const API_VERSION = 2;
const MAX_QUERY = 100;
const MAX_BODY = 10_000;

const WEB_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20241126.01.00',
  hl: 'en',
  gl: 'US',
};

// VISIONOS zwraca bezpośrednie adresy audio z pełnym zakresem bajtów
// (ANDROID potrafi oddać tylko pierwszy 1 MB niektórych filmów).
const VISIONOS_CLIENT = {
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  osName: 'visionOS',
  osVersion: '26.5.23O471',
  hl: 'en',
  gl: 'US',
};

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// Pusta strona YouTube Mobile — jej kod ma ~12 KB. Dzięki temu zdobycie identyfikatora
// odwiedzającego (wymagany przez VisionOS) nie obciąża limitu CPU Workera.
const VISITOR_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

const YT_ORIGIN = 'https://www.youtube.com';
const VIDEO_ID = /^[\w-]{11}$/;

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---------- odpowiedzi ----------

const jsonHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: jsonHeaders });
}

function fail(message, status = 400) {
  return json({ error: message }, status);
}

function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // np. curl / aplikacja natywna
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

async function readBody(request) {
  if (!String(request.headers.get('content-type') || '').startsWith('application/json')) {
    throw new ApiError('Oczekiwano JSON.', 415);
  }
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ApiError('Za duże żądanie.', 413);
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new ApiError('Nieprawidłowy JSON.', 400);
  }
}

// ---------- YouTube ----------

/**
 * Wywołanie youtubei/v1. Klienty mobilne wymagają nagłówków klienta —
 * YouTube odrzuca visionOS bez `x-youtube-client-*` i `x-goog-visitor-id`.
 */
async function youtube(path, client, payload) {
  const { visitorData, ...ctx } = client;
  const headers = {
    'content-type': 'application/json',
    'user-agent': ctx.userAgent || WEB_UA,
    'accept-language': 'en-US,en;q=0.9',
    origin: YT_ORIGIN,
  };
  if (ctx.clientName === 'VISIONOS') {
    Object.assign(headers, {
      'x-youtube-client-name': '101',
      'x-youtube-client-version': '1.02',
    });
  } else if (ctx.clientName === 'ANDROID' || ctx.clientName === 'IOS') {
    Object.assign(headers, {
      'x-youtube-client-name': ctx.clientName === 'ANDROID' ? '3' : '5',
      'x-youtube-client-version': ctx.clientVersion,
    });
  }
  if (visitorData) headers['x-goog-visitor-id'] = visitorData;

  let res;
  try {
    res = await fetch(`${YT_ORIGIN}/youtubei/v1/${path}?prettyPrint=false`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ context: { client: ctx }, ...payload }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError('YouTube nie odpowiedział. Spróbuj jeszcze raz.', 502);
  }
  if (!res.ok) throw new ApiError(`YouTube odpowiedział błędem ${res.status}.`, 502);
  try {
    return await res.json();
  } catch {
    throw new ApiError('YouTube zwrócił nieczytelną odpowiedź.', 502);
  }
}

/**
 * Klienty do pobrania audio, po kolei. VisionOS oddaje całe pliki i nie wymaga PO tokenu,
 * ANDROID/IOS są zapasem, gdy YouTube zmieni zdanie co do wybranego klienta.
 */
const AUDIO_CLIENTS = [
  VISIONOS_CLIENT,
  { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 35, osName: 'Android', osVersion: '15' },
  {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    deviceModel: 'iPhone16,2',
    osName: 'iPhone',
    osVersion: '18.3.2.22D82',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)',
  },
].map((c) => ({ hl: 'en', gl: 'US', ...c }));

/** Szuka adresów audio u klienta; null = ten klient nie działa (blokada, brak formatów). */
async function audioFromClient(client, videoId, vd) {
  let data;
  try {
    data = await youtube('player', { ...client, visitorData: vd }, { videoId, contentCheckOk: true, racyCheckOk: true });
  } catch (e) {
    // Okno błędów Pages potrafi dopisać swój prefix — bierzemy tylko właściwą treść
    throw new ApiError(String(e?.message ?? e).replace(/^\(page\)\s*/i, ''), e?.status || 502);
  }
  const status = data?.playabilityStatus;
  if (!status || status.status !== 'OK' || !data.videoDetails) {
    console.warn('strobe yt', client.clientName, status?.status, String(status?.reason || '').slice(0, 80));
    return null;
  }
  const all = (data.streamingData?.adaptiveFormats || []).filter(
    (f) => f && f.url && /^audio\//i.test(String(f.mimeType || '')),
  );
  if (!all.length) {
    console.warn('strobe yt', client.clientName, 'brak formatów z URL');
    return null;
  }
  const ua = client.userAgent || VISIONOS_CLIENT.userAgent;
  // YouTube karze serię żądań (403/pusty plik), więc sprawdzamy KAŻDY format osobno —
  // wystarczy jeden, który realnie oddaje bajty. Sprawdzenie = 4 KB z początku pliku.
  const workable = [];
  for (const f of all) {
    try {
      const r = await fetch(probeUrl(f), {
        headers: { 'user-agent': ua, range: 'bytes=0-4095' },
        signal: AbortSignal.timeout(12_000),
      });
      const ok = r.ok || r.status === 206;
      if (!ok) console.warn('strobe yt', client.clientName, 'format', f.itag, 'nie wychodzi', r.status);
      if (ok) {
        const b = await r.arrayBuffer();
        if (b.byteLength) workable.push(f);
      } else {
        await r.body?.cancel?.();
      }
    } catch {
      /* następny format */
    }
    if (workable.length >= 2) break; // wystarczy m4a + webm
  }
  if (!workable.length) return null;

  const byBitrate = (a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
  const toFormat = (f) => ({
    mime: String(f.mimeType || 'audio/mp4').split(';')[0],
    itag: f.itag,
    size: Number(f.contentLength) || 0,
    url: String(f.url),
    ua,
  });
  // bierzemy tylko formaty, które przeszły sprawdzenie
  const m4a = workable.filter((f) => /mp4a/i.test(String(f.mimeType))).sort(byBitrate)[0];
  const webm = workable.filter((f) => /opus|webm/i.test(String(f.mimeType))).sort(byBitrate)[0];
  const formats = {};
  if (m4a) formats.m4a = toFormat(m4a);
  if (webm) formats.webm = toFormat(webm);
  const first = formats.m4a || formats.webm;
  if (!first) return null;
  return {
    videoId,
    title: String(data.videoDetails.title || ''),
    artist: String(data.videoDetails.author || ''),
    duration: Number(data.videoDetails.lengthSeconds) || 0,
    formats,
    client: client.clientName,
    mime: first.mime,
    itag: first.itag,
    size: first.size,
    url: first.url,
  };
}

/** Adres formatu do sprawdzenia (samo `url` z youtubei). */
function probeUrl(fmt) {
  return fmt?.url ? String(fmt.url) : null;
}

function parseVideoId(raw) {
  let u;
  try {
    u = new URL(String(raw || ''));
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.split('/').filter(Boolean)[0];
    return id && VIDEO_ID.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'm.youtube.com' && host !== 'music.youtube.com') return null;
  const v = u.searchParams.get('v');
  if (v && VIDEO_ID.test(v)) return v;
  const parts = u.pathname.split('/').filter(Boolean);
  if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1] && VIDEO_ID.test(parts[1])) {
    return parts[1];
  }
  return null;
}

function parseDuration(text) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(text || '').trim());
  if (!m) return 0;
  return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
}

function textOf(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r?.text || '').join('');
  return '';
}

/** Zbiera videoRenderer z odpowiedzi wyszukiwania (bez rekurencji w głąb wyników). */
function collectVideos(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 16 || out.length >= 24) return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideos(item, out, depth + 1);
    return;
  }
  if (node.videoRenderer) {
    out.push(node.videoRenderer);
    return;
  }
  for (const key of Object.keys(node)) collectVideos(node[key], out, depth + 1);
}

async function search(query) {
  const data = await youtube('search', WEB_CLIENT, { query, params: 'EgIQAQ%3D%3D' });
  const found = [];
  collectVideos(data, found);
  const seen = new Set();
  const results = [];
  for (const v of found) {
    const id = String(v.videoId || '');
    if (!VIDEO_ID.test(id) || seen.has(id)) continue;
    const title = textOf(v.title);
    if (!title) continue;
    seen.add(id);
    results.push({
      id,
      title,
      channel: textOf(v.ownerText) || textOf(v.longBylineText) || textOf(v.shortBylineText),
      duration: parseDuration(textOf(v.lengthText)),
    });
    if (results.length >= 12) break;
  }
  return results;
}

let visitor = { value: '', at: 0 };
const VISITOR_TTL = 30 * 60 * 1000;

/** VisionOS wymaga identyfikatora odwiedzającego z normalnej strony YouTube. */
const VISITOR_URLS = ['https://m.youtube.com/?hl=en', `${YT_ORIGIN}/?hl=en`];

async function visitorData() {
  if (visitor.value && Date.now() - visitor.at < VISITOR_TTL) return visitor.value;
  for (const url of VISITOR_URLS) {
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': VISITOR_UA, 'accept-language': 'en-US,en;q=0.9' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) continue;
      const html = await r.text();
      const value = /"VISITOR_DATA":"([^"]+)"/.exec(html)?.[1] || '';
      if (value) {
        visitor = { value, at: Date.now() };
        return value;
      }
    } catch {
      /* spróbuj następnego adresu */
    }
  }
  throw new ApiError('YouTube nie udostępnił sesji. Spróbuj jeszcze raz.', 502);
}

/**
 * Próbuje kolejnych klientów YouTube, aż któryś odda adresy audio możliwe do pobrania.
 * YouTube dławi serię żądań, więc po pełnej nieudanej rundzie próbujemy jeszcze raz
 * (z krótką przerwą), a równoległe żądania dla tego samego filmu czekają na wspólne rozwiązanie.
 */
async function resolveAudio(videoId) {
  const vd = await visitorData();
  let botBlocked = false;
  const notes = [];
  const rounds = 2;
  for (let round = 0; round < rounds; round++) {
    if (round > 0) {
      await new Promise((r) => setTimeout(r, 900));
    }
    for (const client of clientOrder()) {
      try {
        const info = await audioFromClient(client, videoId, vd);
        if (info) {
          console.info('strobe yt ok', client.clientName, info.itag);
          return info;
        }
        notes.push(`${client.clientName}: brak`);
      } catch (e) {
        const msg = String(e?.message ?? e);
        if (/bot|sign in/i.test(msg)) botBlocked = true;
        if (round === rounds - 1) notes.push(`${client.clientName}: ${msg.slice(0, 60)}`);
        console.warn('strobe yt', client.clientName, msg.slice(0, 160));
      }
    }
  }
  // świeży identyfikator sesji przy następnej próbie
  visitor = { value: '', at: 0 };
  const detail = [...new Set(notes)].slice(0, 4).join(' | ');
  throw new ApiError(
    botBlocked
      ? `YouTube zablokował pobieranie z tego serwera. Spróbuj później albo dodaj plik z urządzenia. (${detail})`
      : `Nie udało się pobrać audio z YouTube. Spróbuj ponownie albo dodaj plik z urządzenia. (${detail})`,
    botBlocked ? 422 : 502,
  );
}

/** Rotacja kolejności klientów przy kolejnych próbach — gdy jeden jest karany, inny wygrywa. */
let clientRotation = 0;
function clientOrder() {
  const n = AUDIO_CLIENTS.length;
  const k = clientRotation % n;
  clientRotation++;
  return [...AUDIO_CLIENTS.slice(k), ...AUDIO_CLIENTS.slice(0, k)];
}

function formatOf(info, kind) {
  if (kind && info.formats[kind]) return info.formats[kind];
  return info.formats.m4a || info.formats.webm;
}

const resolved = new Map();
const RESOLVE_TTL = 4 * 60 * 1000;
const inflight = new Map();

async function resolveAudioCached(videoId, env) {
  const hit = resolved.get(videoId);
  if (hit && Date.now() - hit.at < RESOLVE_TTL) return hit.info;
  // kilka równoległych pobrań tego samego pliku = jedno zapytanie do YouTube (mniej blokad)
  const running = inflight.get(videoId);
  if (running) return running;
  const job = (async () => {
    try {
      // najpierw adres zapisany w KV (starszy link = brak pytania do YouTube = mniej blokad)
      const cached = await readCachedAudio(env, videoId);
      if (cached?.formats && Date.now() - (cached.at || 0) < 15 * 60 * 1000) {
        resolved.set(videoId, { info: cached, at: Date.now() });
        return cached;
      }
      const info = await resolveAudio(videoId);
      resolved.set(videoId, { info, at: Date.now() });
      if (resolved.size > 40) resolved.delete(resolved.keys().next().value);
      await writeCachedAudio(env, { ...info, at: Date.now() });
      return info;
    } finally {
      inflight.delete(videoId);
    }
  })();
  inflight.set(videoId, job);
  return job;
}

/**
 * Strumień audio z YouTube. YouTube dławi żądania lecące z różnych maszyn Cloudflare,
 * dlatego pobieramy JEDNYM żądaniem (Range) i przenosimy jego treść do klienta.
 * Gdy YouTube zerwie, dogrywamy od miejsca przerwania na świeżych adresach (rotacja klientów).
 */
const resumed = new Map();
const resumeKey = (videoId, kind) => `${videoId}:${kind}`;

/** Jedno żądanie z otwartym końcem — zwraca odpowiedź albo null. */
async function openUpstream(fmt, pos, end) {
  try {
    const r = await fetch(fmt.url, {
      headers: { 'user-agent': fmt.ua || VISIONOS_CLIENT.userAgent, range: `bytes=${pos}-${end}` },
      signal: AbortSignal.timeout(120_000),
    });
    if ((r.ok || r.status === 206) && r.body) return r;
    console.warn('strobe audio upstream', fmt.itag, pos, r.status);
    await r.body?.cancel?.();
  } catch (e) {
    console.warn('strobe audio upstream err', String(e?.message ?? e).slice(0, 80));
  }
  return null;
}

function audioStream(videoId, kind, info, fmt, start, end) {
  const key = resumeKey(videoId, kind);
  const pending = resumed.get(key);
  // wznowienie ma sens tylko wtedy, gdy plik się nie zmienił i startuje w jego środku
  let pos = start;
  if (pending && pending.size === fmt.size && Date.now() - pending.at < 10 * 60 * 1000 && pending.next > start) {
    pos = Math.min(pending.next, end + 1);
  }
  resumed.delete(key);
  const save = () => {
    resumed.set(key, { next: pos, size: fmt.size, at: Date.now() });
    if (resumed.size > 50) resumed.delete(resumed.keys().next().value);
  };
  let current = fmt;
  let upstream = null;
  let refreshes = 0;
  // otwiera strumień z YouTube; przy odmowie bierzemy świeże adresy (rotacja klientów)
  const open = async () => {
    let up = await openUpstream(current, pos, end);
    if (!up && refreshes < 2) {
      refreshes++;
      const fresh = await refreshFormat(videoId, kind, current);
      if (fresh) {
        current = fresh;
        up = await openUpstream(current, pos, end);
      }
    }
    upstream = up;
    return !!up;
  };
  return new ReadableStream({
    cancel() {
      save();
      upstream?.body?.cancel?.().catch?.(() => {});
    },
    async pull(controller) {
      if (pos > end) {
        controller.close();
        return;
      }
      if (!upstream && !(await open())) {
        if (pos === start) {
          controller.error(new ApiError('YouTube nie oddaje audio. Spróbuj ponownie za chwilę.', 502));
        } else {
          save();
          controller.close();
        }
        return;
      }
      // jeden odczyt na odpowiedź: bierzemy całą treść i przekazujemy ją dalej jako bajty
      const room = end + 1 - pos;
      try {
        const buf = await new Response(upstream.body).arrayBuffer();
        const bytes = new Uint8Array(buf);
        const part = bytes.byteLength > room ? bytes.subarray(0, room) : bytes;
        upstream = null;
        if (part.byteLength) {
          pos += part.byteLength;
          controller.enqueue(part);
        } else {
          save();
          controller.close();
        }
      } catch {
        upstream = null;
        if (pos === start) controller.error(new ApiError('YouTube przerwał pobieranie. Spróbuj ponownie.', 502));
        else {
          save();
          controller.close();
        }
      }
    },
  });
}

/** Świeże adresy audio (rotacja klientów) — tylko gdy rozmiar pliku się zgadza. */
async function refreshFormat(videoId, kind, current) {
  resolved.delete(videoId);
  try {
    const fresh = await resolveAudioCached(videoId);
    const next = fresh.formats[kind] || fresh.formats.m4a || fresh.formats.webm;
    return next && next.size === current.size ? next : null;
  } catch (e) {
    console.warn('strobe audio refresh', String(e?.message ?? e).slice(0, 160));
    return null;
  }
}

function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return { invalid: true };
  let start = m[1] ? Number(m[1]) : 0;
  let end = m[2] ? Number(m[2]) : size - 1;
  if (!m[1] && m[2]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size) return { invalid: true };
  end = Math.min(end, size - 1);
  if (end < start) return { invalid: true };
  return { start, end };
}

// ---------- endpointy ----------

async function handleSearch(request) {
  if (request.method !== 'POST') return fail('Tylko POST.', 405);
  if (!sameOrigin(request)) return fail('Żądanie spoza gry zostało odrzucone.', 403);
  const body = await readBody(request);
  const query = String(body.q ?? '').trim().slice(0, MAX_QUERY);
  if (!query) throw new ApiError('Wpisz, czego szukać.', 400);
  const results = await search(query);
  return json({ results });
}

async function handleInfo(request, env) {
  if (request.method !== 'POST') return fail('Tylko POST.', 405);
  if (!sameOrigin(request)) return fail('Żądanie spoza gry zostało odrzucone.', 403);
  const body = await readBody(request);
  const videoId = parseVideoId(body.url);
  if (!videoId) throw new ApiError('To nie wygląda na link do filmu YouTube.', 400);
  let info = null;
  try {
    info = await resolveAudioCached(videoId, env);
  } catch (e) {
    // YouTube odmówił — sprawdzamy przez noTube (tytuł, długość i sam plik)
    console.warn('strobe info yt failed', String(e?.message ?? e).slice(0, 120));
  }
  if (info) {
    if (info.duration > MAX_SONG_SECONDS) {
      throw new ApiError('Ten utwór jest dłuższy niż 6 minut. Wybierz krótszy.', 400);
    }
    const streams = {};
    for (const kind of Object.keys(info.formats)) streams[kind] = `/api/audio?v=${videoId}&fmt=${kind}`;
    return json({
      id: `yt-${videoId}`,
      videoId,
      title: info.title,
      artist: info.artist || 'YouTube',
      duration: info.duration,
      audio: info.mime === 'audio/webm' ? 'audio.webm' : 'audio.m4a',
      mime: info.mime,
      stream: `/api/audio?v=${videoId}`,
      streams,
      // zapas, gdy YouTube odmówi pobrania: noTube (inny serwis) oddaje ten sam utwór jako MP3
      alt: `/api/audio?v=${videoId}&via=notube`,
    });
  }

  // YouTube zablokował — noTube zdobywa te same metadane i plik, więc dodawanie działa dalej
  const alt = await notubeInfoCached(videoId, env, '');
  if (!alt) throw new ApiError('Nie udało się pobrać tego utworu. Spróbuj ponownie albo dodaj plik z urządzenia.', 502);
  if (alt.duration > MAX_SONG_SECONDS) {
    throw new ApiError('Ten utwór jest dłuższy niż 6 minut. Wybierz krótszy.', 400);
  }
  return json({
    id: `yt-${videoId}`,
    videoId,
    title: alt.title || videoId,
    artist: alt.artist || 'YouTube',
    duration: alt.duration || 0,
    audio: 'audio.mp3',
    mime: 'audio/mpeg',
    stream: `/api/audio?v=${videoId}&via=notube`,
    streams: {},
    alt: `/api/audio?v=${videoId}&via=notube`,
    cookie: alt.cookie || '',
  });
}

/**
 * Zapasowe pobranie przez noTube — zwraca gotowy plik MP3 (od razu cały, bo ich API
 * nie obsługuje zakresów). Wymaga ciasteczek sesji noTube, które oddajemy klientowi.
 */
async function handleNotubeAudio(request, env, videoId) {
  const info = await notubeInfoCached(videoId, env, request.headers.get('x-strobe-cookies') || '');
  if (!info) throw new ApiError('noTube nie znalazł tego utworu.', 404);
  if (info.bytes.byteLength > 30 * 1024 * 1024) throw new ApiError('Audio jest za duże (ponad 30 MB).', 413);
  const headers = new Headers({
    'content-type': info.mime || 'audio/mpeg',
    'content-length': String(info.bytes.byteLength),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  return new Response(info.bytes, { status: 200, headers });
}

/** Pobiera przez noTube raz i trzyma wynik (5 min) — kolejne odświeżenie strony nie zabija pobrania. */
const notubeCache = new Map();
async function notubeInfoCached(videoId, env, cookie) {
  const hit = notubeCache.get(`nt:${videoId}`);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.info;
  try {
    const info = await downloadViaNotube(videoId, cookie);
    notubeCache.set(`nt:${videoId}`, { info, at: Date.now() });
    if (notubeCache.size > 6) notubeCache.delete(notubeCache.keys().next().value);
    return info;
  } catch (e) {
    console.warn('strobe notube', String(e?.message ?? e).slice(0, 120));
    return null;
  }
}

async function handleAudio(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Tylko GET.', 405);
  const url = new URL(request.url);
  const videoId = url.searchParams.get('v') || '';
  if (!VIDEO_ID.test(videoId)) return fail('Nieprawidłowy identyfikator utworu.', 400);

  const kind = url.searchParams.get('fmt') === 'm4a' ? 'm4a' : url.searchParams.get('fmt') === 'webm' ? 'webm' : '';
  // zapas: ten sam utwór z noTube (YouTube blokuje część pobrań z centrów Cloudflare)
  if (url.searchParams.get('via') === 'notube') return handleNotubeAudio(request, env, videoId);
  const info = await resolveAudioCached(videoId, env);
  if (info.duration > MAX_SONG_SECONDS) return fail('Utwór jest dłuższy niż 6 minut.', 413);
  const fmt = formatOf(info, kind);
  if (!fmt || !fmt.size) throw new ApiError('YouTube nie podał rozmiaru audio. Spróbuj innego wyniku.', 502);

  const requestedRange = request.headers.get('range');
  const parsed = parseRange(requestedRange, fmt.size);
  if (parsed?.invalid) {
    return new Response(null, {
      status: 416,
      headers: { 'content-range': `bytes */${fmt.size}`, 'cache-control': 'no-store' },
    });
  }
  const start = parsed ? parsed.start : 0;
  const end = parsed ? parsed.end : fmt.size - 1;
  const length = end - start + 1;

  const headers = new Headers();
  headers.set('content-type', fmt.mime || 'audio/mp4');
  headers.set('cache-control', 'no-store');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('accept-ranges', 'bytes');
  headers.set('content-length', String(length));
  if (parsed) headers.set('content-range', `bytes ${start}-${end}/${fmt.size}`);
  const safe = (info.title || videoId).replace(/[^\w .-]+/g, ' ').trim().slice(0, 80) || videoId;
  const ext = fmt.mime === 'audio/webm' ? 'webm' : 'm4a';
  headers.set('content-disposition', `inline; filename="${safe}.${ext}"`);

  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

  // Cały plik: YouTube dławi serię krótkich żądań, więc pobieramy jednym strumieniem,
  // a przerwane połączenie wznawiamy przez Range od miejsca, w którym stanęło.
  return new Response(audioStream(videoId, kind || 'm4a', info, fmt, start, end), {
    status: parsed ? 206 : 200,
    headers,
  });
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    if (!env?.ASSETS) return new Response('Brak zasobów statycznych.', { status: 404 });
    return env.ASSETS.fetch(request);
  }

  try {
    switch (url.pathname) {
      case '/api/health':
        return json({ ok: true, mode: 'cloud', version: API_VERSION, maxSeconds: MAX_SONG_SECONDS });
      case '/api/search':
        return await handleSearch(request);
      case '/api/yt':
        return await handleInfo(request, env);
      case '/api/audio':
        return await handleAudio(request, env);
      case '/api/warm':
        // Rozgrzewka: identyfikator sesji YouTube w pamięci instancji i adresy audio w podręcznym cache.
        if (request.method !== 'POST') return fail('Tylko POST.', 405);
        if (!sameOrigin(request)) return fail('Żądanie spoza gry zostało odrzucone.', 403);
        await visitorData();
        return json({ ok: true });
      default:
        return fail('Nie znaleziono.', 404);
    }
  } catch (e) {
    if (e instanceof ApiError) return fail(e.message, e.status);
    console.error('strobe api', e);
    return fail('Coś poszło nie tak. Spróbuj jeszcze raz.', 500);
  }
}

export default { fetch: handle };
