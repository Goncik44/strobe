// Samokontrola pulsu na sygnałach o znanych uderzeniach: node tools/check-pulse.mjs
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent', optimizeDeps: { noDiscovery: true } });
const { pulse, beatPhase, halfTime } = await server.ssrLoadModule('/src/analysis/pulse.ts');
const { detectOnsets } = await server.ssrLoadModule('/src/analysis/onsets.ts');

const SR = 44100;
const BPM = 128;
const beat = 60 / BPM;
const OFF = 0.2;
const BARS = 16;

/** Stopa na każdym uderzeniu, cichy hi-hat na „i”; takty 12–15 ciche. `clap`: mocny akcent na „i” po 2;
 * `moved`: stopa z 2. uderzenia przesunięta na ten akcent (synkopa). */
function song(clap, moved = false) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const a = new Float32Array(Math.ceil((OFF + BARS * 4 * beat + 1) * SR));
  const add = (t, dur, f) => {
    const s = Math.round(t * SR);
    for (let i = 0; i < dur * SR && s + i < a.length; i++) a[s + i] += f(i / SR);
  };
  for (let i = 0; i < 12 * 4; i++) {
    const t = OFF + i * beat;
    let ph = 0;
    if (!(moved && i % 4 === 1)) add(t, 0.16, (x) => ((ph += (2 * Math.PI * (50 + 110 * Math.exp(-x * 40))) / SR), 0.8 * Math.exp(-x * 18) * Math.sin(ph)));
    let prev = 0;
    add(t + beat / 2, 0.04, (x) => {
      const n = rnd() * 2 - 1;
      const y = n - prev;
      prev = n;
      return 0.06 * Math.exp(-x * 90) * y;
    });
    if (clap && i % 4 === 1) {
      let p2 = 0;
      add(t + beat / 2, 0.2, (x) => ((p2 += (2 * Math.PI * 90) / SR), 0.95 * Math.exp(-x * 14) * Math.sin(p2) + 0.4 * Math.exp(-x * 30) * (rnd() * 2 - 1)));
    }
  }
  return { sampleRate: SR, numberOfChannels: 1, length: a.length, duration: a.length / SR, getChannelData: () => a };
}

/** Pierwsze 6 taktów normalnie, dalej wszystko o pół uderzenia później. */
function jumping() {
  const a = song(false).getChannelData(0);
  const out = new Float32Array(a.length);
  const cut = Math.round((OFF + 24 * beat) * SR);
  const half = Math.round((beat / 2) * SR);
  out.set(a.subarray(0, cut));
  out.set(a.subarray(cut, a.length - half), cut + half);
  return { sampleRate: SR, numberOfChannels: 1, length: out.length, duration: out.length / SR, getChannelData: () => out };
}

const offBeats = (times) => times.filter((t) => Math.abs((t - OFF) / beat - Math.round((t - OFF) / beat)) > 0.1);

const plain = song(false);
const base = pulse(plain, BPM, OFF);
assert.equal(base.length, 12 * 4, 'każde uderzenie w głośnych taktach, nic w cichych');
assert.equal(offBeats(base).length, 0);
assert.ok(beatPhase(plain, BPM, OFF, detectOnsets(plain)).slice(0, 6).every((p) => p === 0), 'dobra siatka zostaje');
// ta sama muzyka, siatka podana pół uderzenia za wcześnie: trzeba ją przesunąć
const early = OFF - beat / 2;
const path = beatPhase(plain, BPM, early, detectOnsets(plain));
assert.ok(path.slice(0, 5).every((p) => p === 1), `faza nie poprawiona: ${path}`);
assert.ok(pulse(plain, BPM, early, path).every((t) => Math.abs((t - OFF) / beat - Math.round((t - OFF) / beat)) < 0.02), 'po poprawce puls na uderzeniach');
// w połowie utworu uderzenie przeskakuje o pół (jak w przeróbkach)
const jump = beatPhase(jumping(), BPM, OFF, detectOnsets(jumping()));
assert.ok(jump.slice(0, 2).every((p) => p === 0) && jump.slice(3, 6).every((p) => p === 1), `zmiana połówki niewykryta: ${jump}`);

// połowa tempa tylko wtedy, gdy bas i werbel są wyraźnie co drugie uderzenie
const grid = Array.from({ length: 64 }, (_, i) => i * 0.42);
const hit = (t, lo) => ({ t, s: 5, lo, hi: 0.1 });
const trap = grid.flatMap((t, i) => (i % 2 ? [hit(t, 0.6), hit(t + 0.01, 0.2)] : [{ t, s: 0.5, lo: 0.1, hi: 0.8 }]));
assert.deepEqual(halfTime(grid, trap, 142), grid.filter((_, i) => i % 2 === 1), 'trap: zostaje co drugie');
assert.equal(halfTime(grid, grid.map((t, i) => hit(t, i % 2 ? 0.6 : 0.55)), 142).length, 64, 'stopa na każdym: bez zmian');
assert.equal(halfTime(grid, trap, 128).length, 64, 'wolniejsze utwory: bez zmian');

await server.close();
console.log('OK');
