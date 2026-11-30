// Sprawdza ekran UTWORY: czy pole wyszukiwania z YouTube jest widoczne i czy działa.
// node tools/check-search.mjs <adres> [--static]
const base = process.argv[2] || 'http://127.0.0.1:8787';
const offlineExpected = process.argv.includes('--static');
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
    await sleep(250);
  }
  throw new Error('Timeout: ' + label);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: base });
await waitFor(`document.getElementById('gate')`, 30000, 'ekran startowy');
await evalJs(`document.getElementById('gate').click(); true`);
await sleep(1500);
await evalJs(`document.querySelector('[data-a="play"]').click(); true`);
await sleep(1200);

const info = await evalJs(`(() => {
  const form = document.querySelector('#yt');
  const input = document.querySelector('#ytu');
  const btn = document.querySelector('#ytgo');
  return {
    widoczne: !!form && getComputedStyle(form).display !== 'none',
    wysokosc: form ? Math.round(form.getBoundingClientRect().height) : 0,
    placeholder: input?.placeholder,
    wpisywalne: input ? !input.readOnly && !input.disabled : false,
    przycisk: btn?.textContent,
    przyciskAktywny: btn ? !btn.disabled : false,
    komunikat: document.querySelector('#ytst')?.textContent || '',
  };
})()`);
console.log('POLE WYSZUKIWANIA', info);

if (!info.widoczne) {
  console.log('BŁĄD: pole wyszukiwania jest ukryte');
  process.exit(1);
}
if (offlineExpected) {
  if (info.wpisywalne) console.log('BŁĄD: pole nie powinno być wpisywalne bez serwera');
  if (!info.komunikat) console.log('BŁĄD: brak wyjaśnienia, dlaczego wyszukiwanie nie działa');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.mkdirSync('reports', { recursive: true });
  fs.writeFileSync('reports/search-offline.png', Buffer.from(shot.data, 'base64'));
  console.log('OK: pole widoczne z wyjaśnieniem');
  ws.close();
  process.exit(0);
}

await evalJs(`(() => { const i = document.querySelector('#ytu'); i.value = 'rawstyle warface'; document.querySelector('#yt').requestSubmit(); return true; })()`);
await waitFor(`!document.querySelector('#found').hidden`, 60000, 'wyniki');
const hits = await evalJs(`[...document.querySelectorAll('#flist .hit')].slice(0, 3).map(h => h.innerText.replace(/\\s+/g, ' ').slice(0, 90))`);
console.log('WYNIKI YOUTUBE', hits);
const shot = await send('Page.captureScreenshot', { format: 'png' });
const fs = await import('node:fs');
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/search-online.png', Buffer.from(shot.data, 'base64'));
if (!hits.length) process.exit(1);
console.log('OK: wyszukiwanie działa');
ws.close();
