// Pobieranie audio z YouTube przez publiczny konwerter noTube (notube.net).
// Istnieje po to, bo YouTube blokuje część żądań z centrów Cloudflare — a noTube działa
// jako osobny serwis i oddaje gotowy plik MP3. Przepływ odtworzony 1:1 z ich strony:
//   recover_weight.php  -> token
//   recover_file.php    -> kolejka konwersji
//   conversion.php      -> czekanie, aż plik będzie gotowy
//   /pl/download?token  -> link download.php?token=…&key=…
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const ORIGIN = 'https://notube.net';
const HOME = `${ORIGIN}/pl/youtube-app-468`;
const LANGS = ['pl', 'en'];
const SERVERS = ['s80', 's81', 's82', 's79', 's78'];
const TIMEOUT = 90_000;

function cookiesToString(cookies) {
  return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

/** JSON z youtubei bywa podwójnie kodowany (np. tytuł „%26” zamiast „&”). */
function decodeText(value) {
  let s = String(value || '').replace(/\+/g, ' ');
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(s); i++) {
    try {
      s = decodeURIComponent(s);
    } catch {
      break;
    }
  }
  try {
    return JSON.parse(`"${s.replace(/"/g, '\\"')}"`); // \uXXXX
  } catch {
    return s;
  }
}

function collectCookies(res, jar) {
  const raw = res.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

async function post(jar, url, body, referer) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'user-agent': UA,
      'content-type': 'application/x-www-form-urlencoded',
      origin: ORIGIN,
      referer: referer || HOME,
      ...(jar.size ? { cookie: cookiesToString(jar) } : {}),
    },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  collectCookies(res, jar);
  const text = await res.text().catch(() => '');
  return { res, text };
}

async function postJson(jar, url, body) {
  const { res, text } = await post(jar, url, body);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`noTube: nieczytelna odpowiedź ${res.status}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Zamienia link YouTube na plik audio (MP3).
 * `cookie` (opcjonalnie): ciasteczka sesji noTube zebrane wcześniej przez przeglądarkę.
 * @returns {{ bytes: Uint8Array, mime: string, name: string, title: string, cookie: string }}
 */
export async function downloadViaNotube(videoId, cookie = '') {
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  const jar = new Map();
  if (cookie) {
    for (const part of String(cookie).split(';')) {
      const i = part.indexOf('=');
      if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    }
  }
  // wypuszczamy przeglądarkę-prostą sesję: cookies pomagają przy dłuższych plikach
  await fetch(HOME, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT) })
    .then((r) => collectCookies(r, jar))
    .catch(() => {});

  let lastErr = null;
  for (const srv of SERVERS) {
    const host = `https://${srv}.notube.net`;
    for (const lang of LANGS) {
      try {
        const weight = await postJson(jar, `${host}/recover_weight.php`, {
          url: watch,
          format: 'mp3',
          lang,
          subscribed: 'false',
        });
        if (weight.VevoUSA === '1') throw new Error('noTube: film wymaga zalogowania (VEVO/USA)');
        if (weight.VideoDuration === '1') throw new Error('noTube: utwór za długi dla darmowego pobierania');
        const token = weight.token;
        if (!token) throw new Error('noTube: brak tokenu');

        const queue = await postJson(jar, `${host}/recover_file.php`, {
          url: watch,
          format: 'mp3',
          name_mp4: weight.name_mp4 || '',
          lang,
          token,
          subscribed: 'false',
          playlist: 'false',
          adblock: 'false',
        });
        if (queue.retour !== 'OK') throw new Error('noTube: odmówił konwersji');

        await post(jar, `${host}/conversion.php`, { token });
        await sleep(1200);

        // strona pobierania zawiera gotowy link do pliku
        let link = '';
        let missing = 0;
        for (let attempt = 0; attempt < 12 && !link; attempt++) {
          const res = await fetch(`${ORIGIN}/pl/download?token=${encodeURIComponent(token)}`, {
            headers: { 'user-agent': UA, referer: ORIGIN + '/', ...(jar.size ? { cookie: cookiesToString(jar) } : {}) },
            signal: AbortSignal.timeout(TIMEOUT),
          });
          collectCookies(res, jar);
          const html = await res.text().catch(() => '');
          link = /href="(https:\/\/s\d+\.notube\.net\/download\.php[^"]*)"/.exec(html)?.[1] || '';
          if (link) break;
          // strona mówi „link expired / brak takiego pliku” — dalsze czekanie nic nie da
          missing += /expired|nie istnieje|not found|invalid/i.test(html) ? 1 : 0;
          if (missing >= 2) throw new Error('noTube: link wygasł');
          await sleep(900 + attempt * 400);
        }
        if (!link) throw new Error('noTube: brak linku do pliku');

        const fileRes = await fetch(link.replace(/&amp;/g, '&'), {
          headers: { 'user-agent': UA, referer: `${ORIGIN}/`, ...(jar.size ? { cookie: cookiesToString(jar) } : {}) },
          signal: AbortSignal.timeout(TIMEOUT),
        });
        const type = fileRes.headers.get('content-type') || '';
        if (!fileRes.ok || /html/i.test(type)) throw new Error('noTube: link wygasł');
        const bytes = new Uint8Array(await fileRes.arrayBuffer());
        if (bytes.byteLength < 10_000) throw new Error('noTube: plik jest pusty');
        return {
          bytes,
          mime: /mpeg/i.test(type) ? 'audio/mpeg' : 'application/octet-stream',
          name: weight.name_mp4 ? String(weight.name_mp4).replace(/\.mp4$/i, '.mp3') : `${videoId}.mp3`,
          title: decodeText(weight.titre_mp4 || '').replace(/_/g, ' '),
          artist: '',
          duration: 0,
          cookie: cookiesToString(jar),
        };
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr ?? new Error('noTube: nie udało się pobrać audio');
}
