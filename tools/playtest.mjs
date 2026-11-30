// Mastr bot v2: gra ~60 s na wdrożonej stronie. Wciska D F J K w chwili, gdy nuta mija linię trafienia
// (czas odczytywany z zegara gry przez DOM: ile furtek torów widać w każdej klatce → interpolacja).
// node tools/playtest.mjs <adres> ["fraza"] [sekundy]
const base = process.argv[2] || 'https://strobe-2de.pages.dev';
const query = process.argv[3] || 'warface taste the blade';
const seconds = Number(process.argv[4] || 60);

const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
  }
});
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params = {}) => {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
};
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (expr, ms, label) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await evalJs(expr).catch(() => false);
    if (v) return v;
    await sleep(200);
  }
  throw new Error('Timeout: ' + label);
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.mkdirSync('reports', { recursive: true });
  fs.writeFileSync(`reports/${name}.png`, Buffer.from(s.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: base });
await waitFor(`document.getElementById('gate')`, 30000, 'ekran startowy');
await evalJs(`document.getElementById('gate').click(); true`);
await sleep(1500);
await evalJs(`document.querySelector('[data-a="play"]').click(); true`);
await sleep(1200);
console.log('Strona:', base);

await evalJs(`(() => { const i = document.querySelector('#ytu'); i.value = ${JSON.stringify(query)}; document.querySelector('#yt').requestSubmit(); return true; })()`);
await waitFor(`!document.querySelector('#found').hidden`, 60000, 'wyniki wyszukiwania');
const added = await evalJs(`(() => { const b=[...document.querySelectorAll('#flist .hadd')].find((x)=>!x.disabled); if(!b) return null; const t=b.closest('.hit').innerText.replace(/\\s+/g,' ').slice(0,70); b.click(); return t; })()`);
if (!added) throw new Error('brak wyniku do dodania');
await waitFor(`!!document.querySelector('.ask .ctile')`, 10000, 'wybór gatunku');
await evalJs(`document.querySelector('.ask .ctile[data-c="club"]').click(); true`);
const impr = await waitFor(
  `(() => { const s=document.querySelector('#ytst').textContent; return /Added:|Dodano:|Error|Nie |too long|can ?'?t/i.test(s) ? s : false; })()`,
  180000,
  'koniec importu',
);
console.log('Import:', added, '->', impr);
await evalJs(`document.querySelector('#fclose')?.click(); true`);
await sleep(500);

const picked = await evalJs(`(() => {
  const songs = [...document.querySelectorAll('#songs .song')];
  const yt = songs.find((s) => /taste the blade/i.test(s.innerText) && /WARFACE/i.test(s.innerText)) || songs[songs.length - 1];
  if (!yt) return null;
  yt.click(); yt.click();
  return yt.innerText.replace(/\\s+/g, ' ').slice(0, 70);
})()`);
await sleep(400);
await evalJs(`document.querySelector('#go')?.click(); true`);
await waitFor(`document.body.classList.contains('playing')`, 20000, 'start grania');
console.log('Gramy:', picked);
await sleep(3000); // odliczanie

// Bot: wciska D F J K w chwili, gdy nuta mija linię trafienia. Czyta stan gry z okna debug
// (?debug ustawia window.__strobe = { game }); bez niego zgłasza brak dostępu.
await evalJs(`(() => {
  if (window.__bot) window.__bot.stop = true;
  const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
  const bot = { hits: 0, notes: 0, stop: false, err: null, hasGame: false };
  window.__bot = bot;
  const tick = () => {
    if (bot.stop) return;
    try {
      const g = window.__strobe && window.__strobe.game;
      if (g) {
        bot.hasGame = true;
        const now = typeof g.timeNow === 'function' ? g.timeNow() : g.time ?? 0;
        const notes = g.notes || [];
        bot.notes = notes.length;
        for (const n of notes) {
          if (n.done || n.hit || n.missed) continue;
          if (Math.abs(n.t - now) < 0.03) {
            bot.hits++;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: KEYS[n.l], bubbles: true }));
            setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: KEYS[n.l], bubbles: true })), 40);
            n.done = true;
          }
        }
      }
    } catch (e) { bot.err = String(e); }
    requestAnimationFrame(tick);
  };
  tick();
  return true;
})()`, { userGesture: true });
console.log('Bot uruchomiony (D F J K)...');
await shot('mastr-0s');

const t0 = Date.now();
let last = 0;
while ((Date.now() - t0) / 1000 < seconds) {
  await sleep(1000);
  const st = await evalJs(`({
    playing: document.body.classList.contains('playing'),
    score: document.querySelector('.scoreblock .sc')?.textContent || '',
    acc: document.querySelector('.scoreblock .ac')?.textContent || '',
    combo: document.querySelector('.combo b')?.textContent || '',
    fps: document.querySelector('.fps')?.textContent || '',
    rank: document.querySelector('.rank')?.textContent || '',
    results: !!document.querySelector('#results') && !document.querySelector('#results').classList.contains('off'),
  })`);
  const s = Math.floor((Date.now() - t0) / 1000);
  if (s - last >= 10 || st.results || !st.playing) {
    last = s;
    console.log(`  +${s}s  score=${st.score || '-'}  acc=${st.acc || '-'}  combo=${st.combo || '0'}  ${st.fps ? 'fps=' + st.fps : ''}${st.results ? ' [wyniki: ' + st.rank + ']' : ''}`);
    await shot(`mastr-${s}s`);
  }
  if (st.results) break;
}
const bot = await evalJs(`({ hits: window.__bot?.hits, frames: window.__bot?.noteCount, err: window.__bot?.err || null })`);
await evalJs(`window.__bot && (window.__bot.stop = true); true`);
console.log('Bot:', bot);
ws.close();
