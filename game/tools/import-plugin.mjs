// Vite dev-server plugin: lokalny import utworów z linku YouTube (yt-dlp) + zapis wygenerowanej beatmapy.
// Działa TYLKO w `npm run dev`. yt-dlp pobiera się sam (ffmpeg nie jest potrzebny).
// Serwer słucha też w sieci LAN (telefon), więc żądania API muszą pochodzić z tej samej strony.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { MAX_SONG_SECONDS } from '../shared/limits.js';

const SONGS = path.resolve('public/songs');
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

function videoId(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!HOSTS.has(u.hostname)) return null;
  const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });
}

const BIN_DIR = path.resolve('tools/bin');
const ASSET = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
const LOCAL_BIN = path.join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const REL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
let downloading = null;

// Jednorazowo pobiera oficjalny, samodzielny yt-dlp z GitHuba (bez instalacji) i weryfikuje sumę SHA-256.
async function ensureLocalYtdlp() {
  if (fs.existsSync(LOCAL_BIN)) return LOCAL_BIN;
  downloading ??= (async () => {
    const [bin, sums] = await Promise.all([fetch(`${REL}/${ASSET}`), fetch(`${REL}/SHA2-256SUMS`)]);
    if (!bin.ok || !sums.ok) throw new Error(`Nie udało się pobrać yt-dlp (HTTP ${bin.status}/${sums.status}).`);
    const buf = Buffer.from(await bin.arrayBuffer());
    const line = (await sums.text()).split('\n').find((l) => l.trim().endsWith(` ${ASSET}`) || l.trim().endsWith(`*${ASSET}`));
    const want = line?.trim().split(/\s+/)[0];
    const got = createHash('sha256').update(buf).digest('hex');
    if (!want || want !== got) throw new Error('Suma kontrolna yt-dlp się nie zgadza — przerwano.');
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const tmp = `${LOCAL_BIN}.part`;
    fs.writeFileSync(tmp, buf, { mode: 0o755 });
    fs.renameSync(tmp, LOCAL_BIN);
  })().finally(() => (downloading = null));
  await downloading;
  return LOCAL_BIN;
}

async function ytdlp(args) {
  try {
    return await run(await ensureLocalYtdlp(), args);
  } catch (e) {
    if (e.stderr !== undefined && e.code !== 'ENOENT') throw e; // yt-dlp działa, ale zwrócił błąd
    // awaryjnie: yt-dlp zainstalowany w systemie
    for (const [cmd, a] of [['yt-dlp', args], ['python', ['-m', 'yt_dlp', ...args]]]) {
      try {
        return await run(cmd, a);
      } catch (e2) {
        if (e2.code !== 'ENOENT' && !/No module named yt_dlp/.test(e2.stderr ?? '')) throw e2;
      }
    }
    throw new Error(`Nie udało się przygotować yt-dlp: ${e.message}`);
  }
}

function body(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 5_000_000) reject(new Error('za duże'));
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(s || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(obj));
}

/** Ten komputer albo sieć domowa (prywatne adresy). */
function isPrivate(addr = '') {
  const a = addr.replace(/^::ffff:/, '');
  return a === '::1' || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a) || /^(fe80|fd)/i.test(a);
}

/** Odrzuca żądania z obcych stron (CSRF); `lanOnly` — tylko z tego komputera lub sieci domowej. Zwraca true, gdy odrzucono. */
function reject(req, res, lanOnly = false) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' }), true;
  let originHost = '';
  try {
    originHost = new URL(req.headers.origin).host;
  } catch {
    /* brak Origin */
  }
  if (!originHost || originHost !== req.headers.host || !String(req.headers['content-type']).startsWith('application/json')) {
    return send(res, 403, { error: 'Żądanie spoza gry zostało odrzucone.' }), true;
  }
  if (lanOnly && !isPrivate(req.socket.remoteAddress)) {
    return send(res, 403, { error: 'Usuwać utwory można tylko z sieci domowej.' }), true;
  }
  return false;
}

const TYPES = { '.json': 'application/json', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'audio/webm', '.opus': 'audio/ogg', '.jpg': 'image/jpeg', '.png': 'image/png' };

/** Serwuje /songs/* prosto z dysku (nowo dodane utwory są dostępne bez restartu i przeładowania). */
function serveSongs(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let rel;
  try {
    rel = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    res.statusCode = 400;
    return res.end();
  }
  const file = path.join(SONGS, rel);
  const type = TYPES[path.extname(file).toLowerCase()];
  let stat;
  if (file.startsWith(SONGS + path.sep) && type && !rel.includes('\0')) {
    try {
      stat = fs.statSync(file);
    } catch {
      /* brak pliku */
    }
  }
  if (!stat?.isFile()) {
    res.statusCode = 404;
    return res.end();
  }
  res.setHeader('content-type', type);
  res.setHeader('content-length', stat.size);
  res.setHeader('cache-control', 'no-cache');
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

export default function importPlugin() {
  return {
    name: 'strobe-import',
    configureServer(server) {
      server.middlewares.use('/songs', serveSongs);

      server.middlewares.use('/api/health', (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'GET only' });
        send(res, 200, { ok: true, mode: 'dev', maxSeconds: MAX_SONG_SECONDS });
      });

      server.middlewares.use('/api/search', async (req, res) => {
        if (reject(req, res)) return;
        try {
          const { q } = await body(req);
          const query = String(q ?? '').trim().slice(0, 100);
          if (!query) return send(res, 400, { error: 'Wpisz, czego szukać.' });
          // fraza jest jednym argumentem procesu (bez powłoki)
          const out = await ytdlp([`ytsearch10:${query}`, '--flat-playlist', '--dump-single-json', '--no-warnings']);
          const results = (JSON.parse(out).entries ?? [])
            .filter((e) => /^[\w-]{11}$/.test(e.id ?? ''))
            .map((e) => ({ id: e.id, title: e.title ?? '', channel: e.channel || e.uploader || '', duration: Math.round(e.duration || 0) }));
          send(res, 200, { results });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e).slice(0, 300) });
        }
      });

      server.middlewares.use('/api/yt', async (req, res) => {
        if (reject(req, res)) return;
        try {
          const { url } = await body(req);
          const vid = videoId(String(url));
          if (!vid) return send(res, 400, { error: 'To nie wygląda na link do filmu YouTube.' });
          const id = `yt-${vid}`;
          const dir = path.join(SONGS, id);
          fs.mkdirSync(dir, { recursive: true });
          const out = await ytdlp([
            '--no-playlist', '--no-warnings', '--print-json', '--no-simulate',
            '-f', 'bestaudio[ext=m4a]/bestaudio',
            '-o', path.join(dir, 'audio.%(ext)s'),
            `https://www.youtube.com/watch?v=${vid}`,
          ]);
          const info = JSON.parse(out.trim().split('\n').pop());
          send(res, 200, { id, title: info.track || info.title, artist: info.artist || info.uploader || '', audio: `audio.${info.ext}` });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e), detail: String(e.stderr ?? '').slice(-400) });
        }
      });

      server.middlewares.use('/api/report', async (req, res) => {
        if (reject(req, res, true)) return;
        try {
          const report = await body(req);
          const text = JSON.stringify(report, null, 2);
          if (text.length > 20000) return send(res, 400, { error: 'za duży raport' });
          const dir = path.resolve('reports');
          fs.mkdirSync(dir, { recursive: true });
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
          const kind = report?.urzadzenie?.dotyk ? 'telefon' : 'komputer';
          fs.writeFileSync(path.join(dir, `${kind}-${stamp}.json`), text);
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e) });
        }
      });

      server.middlewares.use('/api/category', async (req, res) => {
        if (reject(req, res, true)) return;
        try {
          const { id, category } = await body(req);
          if (!/^yt-[\w-]{11}$/.test(String(id))) return send(res, 400, { error: 'Gatunek można zmieniać tylko w utworach z YouTube.' });
          if (!['rap', 'club', 'pop', 'classic'].includes(category)) return send(res, 400, { error: 'Nieznany gatunek.' });
          const file = path.join(SONGS, id, 'meta.json');
          const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
          meta.category = category;
          fs.writeFileSync(file, JSON.stringify(meta, null, 2));
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e) });
        }
      });

      server.middlewares.use('/api/delete', async (req, res) => {
        if (reject(req, res, true)) return;
        try {
          const { id } = await body(req);
          // tylko utwory zaimportowane z YouTube (yt-<11 znaków>) — nic innego nie jest kasowane
          if (!/^yt-[\w-]{11}$/.test(String(id))) return send(res, 400, { error: 'Można usuwać tylko utwory zaimportowane z YouTube.' });
          const dir = path.join(SONGS, id);
          if (path.dirname(dir) !== SONGS) return send(res, 400, { error: 'zła ścieżka' });
          fs.rmSync(dir, { recursive: true, force: true });
          const idxPath = path.join(SONGS, 'index.json');
          const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8')).filter((x) => x !== id);
          fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2));
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e) });
        }
      });

      server.middlewares.use('/api/save', async (req, res) => {
        if (reject(req, res)) return;
        try {
          const { id, meta, chart } = await body(req);
          if (!/^yt-[\w-]{11}$/.test(String(id))) return send(res, 400, { error: 'zły id' });
          const dir = path.join(SONGS, id);
          if (!fs.existsSync(dir)) return send(res, 400, { error: 'brak folderu utworu' });
          // kopia poprzedniej wersji na wypadek pomyłki
          for (const [name, backup] of [['meta.json', 'meta.poprzedni.json'], ['chart.json', 'chart.poprzedni.json']]) {
            if (fs.existsSync(path.join(dir, name))) fs.copyFileSync(path.join(dir, name), path.join(dir, backup));
          }
          fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
          fs.writeFileSync(path.join(dir, 'chart.json'), JSON.stringify(chart));
          const idxPath = path.join(SONGS, 'index.json');
          const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
          if (!idx.includes(id)) idx.push(id);
          fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2));
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 500, { error: String(e.message ?? e) });
        }
      });
    },
  };
}
