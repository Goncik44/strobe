// Powtórka jest częścią planszy, nie osobnym oknem: kliknięcia leżą na pasku postępu,
// błąd każdego klawisza pod jego torem, oceny z lewej strony toru, a ostatnie kliknięcia pod combo.
import type { Gameplay, Judge } from '../game/gameplay';
import { laneStats, type Mark } from '../game/replay';
import { L } from '../i18n';
import { h } from './ui';

const KOLOR = { perfect: '#6ff5dc', great: '#6cc4ff', good: '#ffc861', miss: '#ff5c7a', ghost: '#b9b9cc' } as const;
const OCENY: Judge[] = ['perfect', 'great', 'good', 'miss'];

const znak = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`;
const set = (el: Element, v: string) => { if (el.textContent !== v) el.textContent = v; };

export function replayView(host: HTMLElement) {
  const box = h('div', 'rp', `
    <canvas class="rp-line" aria-hidden="true"></canvas>
    <div class="rp-badge">${L('REPLAY', 'POWTÓRKA')}<span>${L('ESC: pause or leave', 'ESC: pauza lub wyjście')}</span></div>
    <ul class="rp-judges">${OCENY.map((j) => `<li data-j="${j}" style="--k:${KOLOR[j]}"><b>0</b><span>${j.toUpperCase()}</span></li>`).join('')}
      <li class="rp-avg"><b>–</b><span>${L('AVG MS', 'ŚR. MS')}</span></li></ul>
    <ol class="rp-feed"></ol>
    <div class="rp-lanes"></div>`);
  host.appendChild(box);
  const q = (s: string) => box.querySelector<HTMLElement>(s)!;
  const canvas = box.querySelector('canvas')!;
  const feedEl = q('.rp-feed');
  const lanesEl = q('.rp-lanes');
  const rows = OCENY.map((j) => q(`[data-j="${j}"] b`));
  let marks: Mark[] = [];
  let keys: string[] = [];
  let lanes: HTMLElement[] = [];
  let length = 1;
  let seen = -1;

  /** Cały utwór na górnej krawędzi: każde kliknięcie jako kreska, przed nami blado. */
  function draw(now: number) {
    const w = canvas.clientWidth;
    const hh = canvas.clientHeight;
    if (!w) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hh);
    for (const m of marks) {
      const bad = m.judge === 'miss' || m.judge === 'ghost';
      g.globalAlpha = m.t <= now ? (bad ? 1 : 0.85) : 0.22;
      g.fillStyle = KOLOR[m.judge];
      g.fillRect((Math.max(0, m.t) / length) * w, 0, 2, bad ? hh : hh * 0.55);
    }
    g.globalAlpha = 1;
  }

  return {
    show(m: Mark[], laneKeys: string[], duration: number) {
      marks = m;
      keys = laneKeys;
      length = duration || 1;
      seen = -1;
      feedEl.innerHTML = '';
      lanesEl.innerHTML = '';
      lanes = keys.map(() => lanesEl.appendChild(h('div', '', '<b></b><span></span>')));
    },
    update(now: number, game: Gameplay) {
      draw(now);
      OCENY.forEach((j, i) => set(rows[i], String(game.counts[j])));
      const hits = game.hitLog;
      set(q('.rp-avg b'), hits.length ? znak((hits.reduce((a, l) => a + l.err, 0) / hits.length / game.mods.tempo) * 1000) : '–');
      laneStats(marks, keys.length, now).forEach((s, i) => {
        const el = lanes[i];
        set(el.firstElementChild!, s.hits ? `${znak(s.avg)} ms` : '–');
        set(el.lastElementChild!, `${s.hits} · ${s.miss}`);
      });
      const past = marks.filter((m) => m.t <= now);
      if (past.length === seen) return;
      // tylko nowe wpisy dostają animację wejścia
      const nowe = seen < 0 ? past.slice(-5) : past.slice(Math.max(seen, past.length - 5));
      seen = past.length;
      for (const m of nowe) {
        const li = h('li');
        li.style.setProperty('--k', KOLOR[m.judge]);
        const bad = m.judge === 'miss' || m.judge === 'ghost';
        for (const text of [keys[m.lane] ?? '', m.judge === 'ghost' ? L('EMPTY', 'PUSTE') : m.judge.toUpperCase(), bad ? '' : znak(m.err * 1000)]) li.appendChild(h('span')).textContent = text;
        feedEl.prepend(li);
      }
      while (feedEl.childElementCount > 5) feedEl.lastElementChild!.remove();
    },
  };
}
