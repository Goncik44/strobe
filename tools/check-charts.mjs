// Samokontrola poziomów trudności: node tools/check-charts.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent', optimizeDeps: { noDiscovery: true } });
const { notesFor } = await server.ssrLoadModule('/src/songs.ts');
const { circleNotes } = await server.ssrLoadModule('/src/game/circles.ts');
const doubles = (n) => n.filter((x, i) => i && x.t - n[i - 1].t < 0.03).length;

for (const id of JSON.parse(fs.readFileSync('public/songs/index.json'))) {
  const chart = JSON.parse(fs.readFileSync(`public/songs/${id}/chart.json`));
  const row = [];
  // udawane „uderzenia” w połowie przerw: dokładane nuty mogą stać tylko na nich
  const onsets = chart.notes.slice(1).map((n, i) => ({ t: (n.t + chart.notes[i].t) / 2, s: i % 3 ? 2 : 0.8, lo: 0, hi: 0 }));
  const real = new Set([...chart.notes, ...onsets].map((x) => x.t));
  for (const make of [notesFor, circleNotes]) {
    const all = [0, 1, 2, 3, 4].map((d) => make(chart, d, onsets));
    const psycho = make(chart, 5, onsets);
    assert.equal(doubles(psycho), 0, `${id}: PSYCHO ma dwie naraz`);
    assert.ok(psycho.length > 1.4 * all[3].length, `${id}: PSYCHO za rzadki ${psycho.length} / ${all[3].length}`);
    all.flat().forEach((n) => assert.ok(real.has(n.t), `${id}: nuta bez dźwięku w ${n.t}`));
    const rate = all.map((n) => n.length / (n.at(-1).t - n[0].t));
    all.slice(0, 4).forEach((n, d) => assert.equal(doubles(n), 0, `${id}: dwie naraz na poziomie ${d}`));
    assert.ok(rate[4] > rate[3] && rate[3] >= rate[2] && rate[2] >= rate[1], `${id}: zła kolejność ${rate}`);
    row.push(rate.map((r) => r.toFixed(1)).join(' '), `akordy DEMON ${doubles(all[4])}`);
  }
  console.log(id.padEnd(16), '| kafle', row[0], row[1], '| kółka', row[2]);
}
// NORMAL przy połowie tempa: puls plus dokładki, po kolei; łatwy i trudniejsze bez dokładek
const half = { version: 1, notes: [], pulse: [0, 1, 2, 3, 4, 5, 6, 7], extra: [3.5, 7.5] };
for (const make of [notesFor, circleNotes]) {
  const t = make(half, 1).map((n) => n.t);
  assert.ok(t.includes(3.5) && t.includes(7.5) && t.every((x, i) => !i || x > t[i - 1]), `dokładki na NORMAL: ${t}`);
  assert.ok(make(half, 0).every((n) => Number.isInteger(n.t)), 'EASY bez dokładek');
}
// Furia to tylko wygląd: rekord się liczy; inne mody go wyłączają
const { changesPlay, defaultSettings } = await server.ssrLoadModule('/src/core/settings.ts');
assert.equal(changesPlay({ ...defaultSettings.mods, furia: true }), false);
assert.equal(changesPlay({ ...defaultSettings.mods, furia: true, mirror: true }), true);
// PSYCHO z pulsu: 4 nuty na uderzenie (8 przy połowie tempa), bez powtórki toru, przerwa zostaje przerwą
for (const [gap, per] of [[0.47, 4], [0.84, 8]]) {
  const beats = [...Array.from({ length: 16 }, (_, i) => i * gap), 30, 30 + gap];
  const s = notesFor({ version: 1, notes: [], pulse: beats }, 5);
  assert.equal(s.length, beats.length * per, `strumień ${gap}`);
  assert.ok(s.every((n, i) => !i || (n.t > s[i - 1].t && n.l !== s[i - 1].l)), 'kolejność i tory');
  assert.ok(!s.some((n) => n.t > 16 * gap && n.t < 30), 'cisza bez nut');
}
const { noEmoji } = await server.ssrLoadModule('/src/songs.ts');
assert.equal(noEmoji('VIXA U DONALDA \u{1F61D}\u{1F44C}'), 'VIXA U DONALDA');
assert.equal(noEmoji('Żółć 3 AM (feat. X) ©'), 'Żółć 3 AM (feat. X) ©');
// 5 i 6 linii: wszystkie tory w użyciu, nigdy dwie nuty naraz na jednym
const { spreadLanes } = await server.ssrLoadModule('/src/game/gameplay.ts');
for (const k of [5, 6]) {
  const src = Array.from({ length: 300 }, (_, i) => ({ t: Math.floor(i / 2) * 0.2, l: i % 4, d: 0, len: i % 11 === 0 ? 0.5 : 0 }));
  const lanes = spreadLanes(src, k);
  assert.equal(new Set(lanes).size, k, `${k} torów: nie wszystkie użyte`);
  assert.ok(src.every((n, i) => i % 2 === 0 || lanes[i] !== lanes[i - 1]), `${k} torów: akord na jednym torze`);
}
// zegar do rysowania: wygładza skoki, ale nie odjeżdża od dźwięku i skacze po przewinięciu
const { smoothClock } = await server.ssrLoadModule('/src/core/tween.ts');
const clock = smoothClock();
let seen = clock(0, 0);
for (let i = 1; i <= 600; i++) {
  const raw = i / 60 + (i % 2 ? 0.006 : -0.006);
  const now = clock(raw, 1 / 60);
  assert.ok(Math.abs(now - seen - 1 / 60) < 0.003 && Math.abs(now - i / 60) < 0.01, `klatka ${i}: ${now - seen}`);
  seen = now;
}
assert.equal(clock(42, 1 / 60), 42);
// mody razem: żadna nuta nie wchodzi w trzymany kafelek na tym samym torze
const { Gameplay } = await server.ssrLoadModule('/src/game/gameplay.ts');
const holds = Array.from({ length: 800 }, (_, i) => ({ t: i * 0.11, l: i % 4, d: 0, len: i % 13 === 0 ? 0.3 : 0 }));
for (const extra of [{}, { mirror: true }, { lanes5: true }, { lanes6: true, mirror: true }]) {
  for (let seed = 1; seed < 20; seed++) {
    const g = new Gameplay(holds, { ...defaultSettings.mods, random: true, ...extra }, seed);
    for (const lane of g.byLane) lane.forEach((n, i) => i && assert.ok(n.t >= lane[i - 1].t + lane[i - 1].len + 0.05, `losowo ${seed}: kolizja w ${n.t}`));
    assert.equal(g.notes.length, 800);
  }
}
const { MOD_LIST } = await server.ssrLoadModule('/src/core/settings.ts');
const groups = fs.readFileSync('src/ui/ui.ts', 'utf8').match(/const MOD_GROUPS[\s\S]*?\n\];/)[0];
for (const [key] of MOD_LIST) assert.ok(groups.includes(`'${key}'`), `mod ${key} nie ma grupy`);
// dwie animacje o tej samej nazwie nadpisują się po cichu (tak zniknęło logo na ekranie startowym)
const names = [...fs.readFileSync('src/ui/style.css', 'utf8').matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]);
assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], 'powtórzone @keyframes');
// każdy układ torów ma tyle domyślnych klawiszy, ile torów
for (const n of [5, 6]) assert.equal(defaultSettings[`keys${n}`].length, n);
await server.close();
console.log('OK');
