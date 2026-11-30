// Samokontrola powtórki: node tools/check-replay.mjs
// Gra „na żywo” z drobnymi klatkami musi dać to samo, co jej powtórka z klatkami rzadkimi i nierównymi.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent', optimizeDeps: { noDiscovery: true } });
const { Gameplay } = await server.ssrLoadModule('/src/game/gameplay.ts');
const { feed, laneStats } = await server.ssrLoadModule('/src/game/replay.ts');
const { defaultSettings } = await server.ssrLoadModule('/src/core/settings.ts');
const { rng } = await server.ssrLoadModule('/src/core/tween.ts');

const mods = { ...defaultSettings.mods, noFail: true };
const result = (g) => ({ score: g.score, counts: { ...g.counts }, maxCombo: g.maxCombo, ghosts: g.ghosts, health: g.health.toFixed(9) });

for (let seed = 1; seed <= 40; seed++) {
  const rand = rng(seed);
  const notes = Array.from({ length: 120 }, (_, i) => ({ t: 1 + i * 0.31, l: Math.floor(rand() * 4), d: 0, len: i % 11 === 5 ? 0.6 : 0 }));
  // gracz: gubi nuty, spóźnia się, czasem klika obok i za wcześnie puszcza
  const inputs = [];
  for (const n of notes) {
    if (rand() < 0.12) continue;
    const t = n.t + (rand() - 0.5) * 0.34;
    inputs.push({ k: 'down', t, lane: n.l }, { k: 'up', t: t + (n.len ? n.len * (0.4 + rand()) : 0.05), lane: n.l });
    if (rand() < 0.08) {
      const lane = (n.l + 2) % 4;
      inputs.push({ k: 'down', t: t + 0.1, lane }, { k: 'up', t: t + 0.13, lane });
    }
  }
  inputs.sort((a, b) => a.t - b.t);

  const live = new Gameplay(notes, mods);
  let i = 0;
  let last = 0;
  for (let frame = 0; frame < 42; frame += 0.008) {
    // jak w grze: wejścia przychodzą między klatkami i pamiętają czas poprzedniej
    for (; i < inputs.length && inputs[i].t <= frame; i++) {
      inputs[i].u = last;
      live[inputs[i].k === 'down' ? 'press' : 'release'](inputs[i].lane, inputs[i].t);
    }
    live.update((last = frame));
  }

  const replay = new Gameplay(notes, mods);
  let at = 0;
  for (let frame = 0; frame < 42; frame += 0.016 + rand() * 0.2) {
    at = feed(replay, inputs, at, frame);
  }
  at = feed(replay, inputs, at, 42);

  assert.equal(at, inputs.length, `seed ${seed}: nie wszystkie wejścia podane`);
  assert.deepEqual(result(replay), result(live), `seed ${seed}: powtórka rozjechała się z grą`);
}

const s = laneStats([{ t: 1, lane: 0, err: 0.02, judge: 'perfect' }, { t: 2, lane: 0, err: -0.04, judge: 'great' }, { t: 3, lane: 0, err: 0, judge: 'miss' }, { t: 9, lane: 0, err: 0.5, judge: 'good' }], 4, 5);
assert.deepEqual([s[0].hits, s[0].miss, Math.round(s[0].avg), Math.round(s[0].last)], [2, 1, -10, -40]);

console.log('powtórka: OK');
await server.close();
