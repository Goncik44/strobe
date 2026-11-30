// Ekran powtórki: po lewej przebieg gry (oceny, celność kliknięć, ostatnie 10 s),
// po prawej klawisze (co wciśnięte, trafienia, błąd) i lista ostatnich kliknięć.
import { WINDOWS } from '../config';
import type { Gameplay, Judge } from '../game/gameplay';
import { laneStats, type Mark } from '../game/replay';
import { L } from '../i18n';
import { h } from './ui';

const KOLOR = { perfect: '#6ff5dc', great: '#6cc4ff', good: '#ffc861', miss: '#ff5c7a', ghost: '#b9b9cc' } as const;
const OCENY: Judge[] = ['perfect', 'great', 'good', 'miss'];
/** ile sekund widać na wykresie i ile z tego przed nami */
const OKNO = 10;
const NAPRZOD = 2;

const znak = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}`;
const set = (el: Element, v: string) => { if (el.textContent !== v) el.textContent = v; };

export function replayView(host: HTMLElement) {
  const box = h('div', 'rp', `
    <div class="rp-badge"><b>${L('REPLAY', 'POWTÓRKA')}</b><span>${L('ESC: pause or leave', 'ESC: pauza lub wyjście')}</span></div>
    <section class="rp-card rp-left">
      <div class="rp-top"><div><b data-combo>0</b><span>combo</span></div><div><b data-max>0</b><span>${L('best combo', 'najlepsze')}</span></div><div><b data-err>–</b><span>${L('avg error, ms', 'śr. błąd, ms')}</span></div></div>
      <ul class="rp-judges">${OCENY.map((j) => `<li data-j="${j}" style="--k:${KOLOR[j]}"><span>${j.toUpperCase()}</span><i><u></u></i><b>0</b></li>`).join('')}</ul>
      <figure><canvas></canvas><figcaption><span>${L('early ↑  late ↓', 'za wcześnie ↑  za późno ↓')}</span><span>${L('last 10 seconds', 'ostatnie 10 sekund')}</span></figcaption></figure>
    </section>
    <section class="rp-card rp-right">
      <div class="rp-keys"></div>
      <h3>${L('Last clicks', 'Ostatnie kliknięcia')}</h3>
      <ol class="rp-log"></ol>
    </section>`);
  host.appendChild(box);
  const q = (s: string) => box.querySelector<HTMLElement>(s)!;
  const canvas = box.querySelector('canvas')!;
  const keysBox = q('.rp-keys');
  const log = q('.rp-log');
  const rows = OCENY.map((j) => q(`[data-j="${j}"]`));
  let marks: Mark[] = [];
  let keys: string[] = [];
  let caps: HTMLElement[] = [];
  let logged = -1;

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
    const from = now - (OKNO - NAPRZOD);
    const x = (t: number) => ((t - from) / OKNO) * w;
    const mid = hh / 2;
    const half = mid - 10;
    // pas „perfect” i linia idealnego momentu
    const band = (WINDOWS.perfect / WINDOWS.good) * half;
    g.fillStyle = 'rgba(111,245,220,.09)';
    g.fillRect(0, mid - band, w, band * 2);
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.fillRect(0, mid - 0.5, w, 1);
    for (const m of marks) {
      if (m.t < from || m.t > from + OKNO) continue;
      g.globalAlpha = m.t <= now ? 1 : 0.25;
      g.fillStyle = KOLOR[m.judge];
      g.beginPath();
      if (m.judge === 'miss' || m.judge === 'ghost') g.roundRect(x(m.t) - 2, mid - half, 4, half * 2, 2);
      else g.arc(x(m.t), mid + Math.max(-1, Math.min(1, m.err / WINDOWS.good)) * half, 5, 0, Math.PI * 2);
      if (m.judge === 'miss' || m.judge === 'ghost') g.globalAlpha *= 0.45;
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.fillRect(x(now) - 1, 0, 2, hh);
  }

  return {
    show(m: Mark[], laneKeys: string[]) {
      marks = m;
      keys = laneKeys;
      logged = -1;
      log.innerHTML = '';
      keysBox.innerHTML = '';
      keysBox.style.setProperty('--n', String(keys.length || 1));
      caps = keys.map((k) => {
        const el = h('div', 'rp-key', '<kbd></kbd><b>0</b><span></span><i><u></u></i><em>–</em>');
        el.querySelector('kbd')!.textContent = k;
        keysBox.appendChild(el);
        return el;
      });
    },
    press(lane: number, down: boolean) {
      caps[lane]?.classList.toggle('down', down);
    },
    update(now: number, game: Gameplay) {
      draw(now);
      set(q('[data-combo]'), String(game.combo));
      set(q('[data-max]'), String(game.maxCombo));
      const hits = game.hitLog;
      set(q('[data-err]'), hits.length ? znak((hits.reduce((a, l) => a + l.err, 0) / hits.length) * 1000 / game.mods.tempo) : '–');
      const top = Math.max(1, ...OCENY.map((j) => game.counts[j]));
      OCENY.forEach((j, i) => {
        set(rows[i].querySelector('b')!, String(game.counts[j]));
        rows[i].querySelector('u')!.style.transform = `scaleX(${(game.counts[j] / top).toFixed(3)})`;
      });
      laneStats(marks, keys.length, now).forEach((s, i) => {
        const el = caps[i];
        set(el.querySelector('b')!, String(s.hits));
        set(el.querySelector('span')!, `${s.miss} ${L('missed', 'pudeł')}`);
        set(el.querySelector('em')!, s.hits ? `${znak(s.avg)} ms` : '–');
        // kropka od środka: w lewo za wcześnie, w prawo za późno
        el.querySelector('u')!.style.left = `${50 + Math.max(-1, Math.min(1, s.avg / (WINDOWS.good * 1000))) * 50}%`;
      });
      const past = marks.filter((m) => m.t <= now);
      if (past.length === logged) return;
      logged = past.length;
      log.innerHTML = '';
      for (const m of past.slice(-6).reverse()) {
        const li = h('li');
        li.style.setProperty('--k', KOLOR[m.judge]);
        for (const text of [keys[m.lane] ?? '', m.judge === 'ghost' ? L('EMPTY', 'PUSTE') : m.judge.toUpperCase(), m.judge === 'miss' || m.judge === 'ghost' ? '–' : `${znak(m.err * 1000)} ms`]) li.appendChild(h('span')).textContent = text;
        log.appendChild(li);
      }
    },
  };
}
