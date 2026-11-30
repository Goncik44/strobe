// Panele po bokach planszy (tylko szeroki ekran): po lewej wykres trafień w czasie, po prawej kliknięcia.
import { WINDOWS } from '../config';
import { input } from '../core/input';
import { prettyKey, settings } from '../core/settings';
import type { Gameplay, Judge } from '../game/gameplay';
import { L } from '../i18n';

const JUDGES: [Judge, string, string][] = [['perfect', 'PERFECT', '#6ff5dc'], ['great', 'GREAT', '#6cc4ff'], ['good', 'GOOD', '#ffc861'], ['miss', 'MISS', '#ff5c7a']];
/** ile sekund kliknięć widać na wykresie */
const SPAN = 1.8;

interface Press { lane: number; from: number; to: number }

export function sidePanels(host: HTMLElement) {
  const make = (side: 'left' | 'right') => {
    const c = document.createElement('canvas');
    c.className = `side side-${side}`;
    c.hidden = true;
    c.setAttribute('aria-hidden', 'true');
    host.appendChild(c);
    return c;
  };
  const left = make('left');
  const right = make('right');
  let presses: Press[] = [];
  let total = 0;
  let current: Gameplay | null = null;

  const press = (lane: number, down: boolean) => {
    const now = performance.now() / 1000;
    if (down) {
      presses.push({ lane, from: now, to: Infinity });
      total++;
    } else for (const p of presses) if (p.lane === lane && p.to === Infinity) p.to = now;
  };
  input.on(press);

  /** Płótno w rozdzielczości ekranu; zwraca kontekst w pikselach CSS. */
  function prepare(c: HTMLCanvasElement, w: number, h: number) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }

  function small(g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = 'left', color = 'rgba(220,220,235,.55)') {
    g.font = `400 10px 'JetBrains Mono', monospace`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(text, x, y);
  }

  /** Lewy panel: gdzie względem idealnego momentu wpadają trafienia i ile ich było. */
  function drawTiming(g: CanvasRenderingContext2D, w: number, h: number, game: Gameplay) {
    small(g, L('TIMING', 'TIMING'), 0, 10);
    const top = 22;
    const gh = h * 0.5;
    const mid = top + gh / 2;
    const range = WINDOWS.good * 1.1;
    const y = (err: number) => mid + Math.max(-1, Math.min(1, err / range)) * (gh / 2 - 3);
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.fillRect(0, mid, w, 1);
    const shown = game.hitLog.slice(-28);
    const step = w / 28;
    shown.forEach((hit, i) => {
      g.globalAlpha = (0.8 * (i + 1)) / shown.length;
      g.fillStyle = JUDGES.find((j) => j[0] === hit.judge)![2];
      g.beginPath();
      g.arc(w - 3 - (shown.length - 1 - i) * step, y(hit.err / game.mods.tempo), 2, 0, Math.PI * 2);
      g.fill();
    });
    g.globalAlpha = 1;
    JUDGES.forEach(([key, name, color], i) => {
      const ry = top + gh + 24 + i * 17;
      g.fillStyle = color;
      g.fillRect(0, ry - 6, 5, 5);
      small(g, name, 12, ry);
      small(g, String(game.counts[key]), w, ry, 'right', 'rgba(255,255,255,.8)');
    });
  }

  /** Prawy panel: kliknięcia płyną w górę, osobna cienka kolumna na każdy tor. */
  function drawClicks(g: CanvasRenderingContext2D, w: number, h: number, game: Gameplay, colors: number[]) {
    const now = performance.now() / 1000;
    presses = presses.filter((p) => p.to > now - SPAN);
    small(g, L('CLICKS', 'KLIKNIĘCIA'), 0, 10);
    small(g, `${presses.filter((p) => p.from > now - 1).length}/s · ${total}`, w, 10, 'right');
    const n = game.lanes;
    const cw = w / n;
    const bar = Math.min(10, cw * 0.4);
    const top = 22;
    const bottom = h - 22;
    const keys = n === 5 ? settings.keys5 : n === 6 ? settings.keys6 : settings.keys.map((k) => k[0] || k[1]);
    for (let lane = 0; lane < n; lane++) {
      const x = lane * cw + (cw - bar) / 2;
      const color = `#${colors[lane].toString(16).padStart(6, '0')}`;
      g.fillStyle = color;
      for (const p of presses) {
        if (p.lane !== lane) continue;
        const low = bottom - ((now - Math.min(p.to, now)) / SPAN) * (bottom - top);
        const high = Math.max(top, bottom - ((now - p.from) / SPAN) * (bottom - top));
        g.globalAlpha = 0.7 * Math.max(0, (low - top) / (bottom - top));
        g.fillRect(x, high, bar, Math.max(3, low - high));
      }
      g.globalAlpha = 1;
      const down = presses.some((p) => p.lane === lane && p.to === Infinity);
      small(g, prettyKey(keys[lane] || '').slice(0, 3), x + bar / 2, h - 6, 'center', down ? color : 'rgba(220,220,235,.45)');
    }
  }

  return {
    /** kliknięcie z powtórki (przy graniu przychodzą same z `input`) */
    press,
    /** Co klatkę w trakcie gry; `game` = null chowa panele. */
    draw(game: Gameplay | null, fieldW: number, colors: number[], always = false) {
      const room = (innerWidth - fieldW) / 2 - 110;
      const on = (always || settings.sidePanels) && !!game && room >= 130 && matchMedia('(hover: hover) and (pointer: fine)').matches;
      left.hidden = right.hidden = !on;
      host.classList.toggle('sides', on);
      if (!on) return;
      if (game !== current) {
        current = game;
        presses = [];
        total = 0;
      }
      const w = Math.min(170, room);
      const h = Math.min(270, innerHeight * 0.4);
      drawTiming(prepare(left, w, h), w, h, game!);
      drawClicks(prepare(right, w, h), w, h, game!, colors);
    },
  };
}
