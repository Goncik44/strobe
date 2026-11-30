// Test UI przez Chrome DevTools Protocol (bez zależności).
// Uruchom: node tools/e2e-check.mjs http://127.0.0.1:8787
const base = process.argv[2] || 'http://127.0.0.1:8787';
const query = process.argv[3] || 'warface taste the blade';
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((x) => x.type === 'page' && x.url === 'about:blank') || list.find((x) => x.type === 'page');
if (!page) throw new Error('Brak karty Chrome');

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id) {
    const p = pending.get(msg.id);
    if (p) {
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
  } else if (msg.method === 'Runtime.exceptionThrown') {
    console.log('EXC', msg.params.exceptionDetails?.text, msg.params.exceptionDetails?.exception?.description?.slice(0, 300));
  } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    console.log('CONSOLE', msg.params.type, msg.params.args?.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
  }
});
await new Promise((r, j) => {
  ws.addEventListener('open', r, { once: true });
  ws.addEventListener('error', j, { once: true });
});
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(expression, ms = 30000, label = expression) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await evalJs(expression).catch(() => false);
    if (v) return v;
    await sleep(250);
  }
  throw new Error(`Timeout: ${label}`);
}

await send('Page.enable');
await send('Runtime.enable');
try {
  await send('Storage.clearDataForOrigin', { origin: new URL(base).origin, storageTypes: 'indexeddb' });
} catch {
  /* starsza wersja Chrome */
}
await send('Page.navigate', { url: base });
await waitFor(`document.getElementById('gate')?.textContent?.includes('STROBE')`, 30000, 'ekran startowy');
await evalJs(`document.getElementById('gate')?.click(); true`);
await sleep(1500);
await evalJs(`document.querySelector('[data-a="play"]')?.click(); true`);
await sleep(1200);
const ytVisible = await evalJs(`!!document.querySelector('#yt') && getComputedStyle(document.querySelector('#yt')).display !== 'none'`);
const songsBefore = await evalJs(`document.querySelectorAll('#songs .song').length`);
console.log('SELECT', { ytVisible, songsBefore });
if (!ytVisible) throw new Error('Pole wyszukiwania jest ukryte');

const t0 = Date.now();
await evalJs(`(() => { const i=document.querySelector('#ytu'); i.value=${JSON.stringify(query)}; document.querySelector('#yt').requestSubmit(); return true; })()`);
await waitFor(`!document.querySelector('#found').hidden`, 60000, 'wyniki wyszukiwania');
const hits = await evalJs(`[...document.querySelectorAll('#flist .hit')].slice(0,3).map(h => h.innerText.replace(/\\s+/g,' ').slice(0,120))`);
console.log('HITS', Date.now() - t0, '(ms)', hits);
if (process.argv.includes('--only-search')) {
  const states = await evalJs(
    `[...document.querySelectorAll('#flist .hadd')].map(b => b.textContent + (b.disabled ? ' (zablokowany)' : ' (klikalny)'))`,
  );
  const hint = await evalJs(`document.querySelector('#flist .fnote, #flist .empty')?.innerText || ''`);
  console.log('PRZYCISKI', states);
  console.log('PODPOWIEDŹ', hint.replace(/\s+/g, ' ') || '(brak)');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.mkdirSync('reports', { recursive: true });
  fs.writeFileSync('reports/e2e-search.png', Buffer.from(shot.data, 'base64'));
  ws.close();
  process.exit(0);
}
const clicked = await evalJs(`(() => { const b=[...document.querySelectorAll('#flist .hadd')].find(b=>!b.disabled); if(!b) return -1; b.click(); return 1; })()`);
if (clicked !== 1) {
  const hint = await evalJs(`document.querySelector('#flist .empty')?.innerText || 'brak podpowiedzi'`);
  console.log('NO ADDABLE | podpowiedź:', hint.replace(/\s+/g, ' '));
  process.exit(3);
}
await waitFor(`!!document.querySelector('.ask .ctile')`, 10000, 'wybór gatunku');
await evalJs(`document.querySelector('.ask .ctile[data-c="club"]').click(); true`);
const statuses = [];
const t1 = Date.now();
const importResult = await waitFor(
  `(() => { const s=document.querySelector('#ytst').textContent; if (/Dodano:|Added:|Nie |Error|błąd|za długi|too long|za duże|nie czyta|can ?'?t|zerwał|przerwan/i.test(s)) return s; return false; })()`,
  180000,
  'koniec importu',
);
statuses.push(importResult);
console.log('IMPORT', Date.now() - t1, '(ms)', importResult);
await sleep(800);
const songsAfter = await evalJs(`document.querySelectorAll('#songs .song').length`);
console.log('SONGS', { songsBefore, songsAfter });
const shot = await send('Page.captureScreenshot', { format: 'png' });
const fs = await import('node:fs');
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/e2e-select.png', Buffer.from(shot.data, 'base64'));

if (songsAfter > songsBefore) {
  await evalJs(`document.querySelector('#go')?.click(); true`);
  await sleep(6000);
  const playing = await evalJs(`({ body: document.body.className, hud: document.querySelector('.hud')?.className, loading: !!document.querySelector('.songload') })`);
  console.log('PLAYING', playing);
  const shot2 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('reports/e2e-play.png', Buffer.from(shot2.data, 'base64'));
  if (!String(playing.body).includes('playing')) throw new Error('Utwór nie wystartował');
}
ws.close();
