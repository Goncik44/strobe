// Nakładka podczas powtórki: napis, oś czasu wszystkich kliknięć i liczby dla każdego toru.
import { WINDOWS } from '../config';
import { laneStats, type Mark } from '../game/replay';
import { L } from '../i18n';
import { h } from './ui';

const KOLOR = { perfect: '#6ff5dc', great: '#6cc4ff', good: '#ffc861', miss: '#ff5c7a', ghost: '#c9c9d8' } as const;

export function replayView(host: HTMLElement) {
  const box = h('div', 'rp', `
    <div class="rp-badge"><b>${L('REPLAY', 'POWTÓRKA')}</b><span>${L('ESC: pause or leave', 'ESC: pauza lub wyjście')}</span></div>
    <figure class="rp-time"><figcaption>${L('Every click: above the line early, below late', 'Każde kliknięcie: nad linią za wcześnie, pod nią za późno')}</figcaption><canvas></canvas></figure>
    <table class="rp-lanes"><thead><tr><th>${L('Key', 'Klawisz')}</th><th>${L('Hits', 'Trafione')}</th><th>${L('Missed', 'Pudła')}</th><th>${L('Avg ms', 'Śr. ms')}</th><th>${L('Last', 'Ostatni')}</th></tr></thead><tbody></tbody></table>`);
  host.appendChild(box);
  const canvas = box.querySelector('canvas')!;
  const body = box.querySelector('tbody')!;
  let marks: Mark[] = [];
  let keys: string[] = [];
  let length = 1;

  const ms = (v: number | null) => (v === null ? '–' : `${v > 0 ? '+' : ''}${Math.round(v)}`);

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
    const x = (t: number) => 3 + (Math.max(0, t) / length) * (w - 6);
    const mid = hh / 2;
    g.fillStyle = 'rgba(255,255,255,.28)';
    g.fillRect(0, mid, w, 1);
    for (const m of marks) {
      g.globalAlpha = m.t <= now ? 1 : 0.22; // przyszłe kliknięcia widać blado
      g.fillStyle = KOLOR[m.judge];
      if (m.judge === 'miss' || m.judge === 'ghost') g.fillRect(x(m.t), 3, m.judge === 'miss' ? 2 : 1, hh - 6);
      else {
        const dy = Math.max(-1, Math.min(1, m.err / WINDOWS.good)) * (mid - 4);
        g.fillRect(x(m.t) - 1.5, mid + dy - 1.5, 3, 3);
      }
    }
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.fillRect(x(Math.min(now, length)), 0, 2, hh);
  }

  return {
    show(m: Mark[], laneKeys: string[], duration: number) {
      marks = m;
      keys = laneKeys;
      length = duration || 1;
      body.innerHTML = '';
      for (let i = 0; i < keys.length; i++) {
        const row = body.insertRow();
        for (let c = 0; c < 5; c++) row.insertCell();
        row.cells[0].textContent = keys[i];
      }
    },
    update(now: number) {
      draw(now);
      laneStats(marks, keys.length, now).forEach((s, i) => {
        const cells = body.rows[i].cells;
        const values = [String(s.hits), String(s.miss), s.hits ? ms(s.avg) : '–', ms(s.last)];
        values.forEach((v, k) => { if (cells[k + 1].textContent !== v) cells[k + 1].textContent = v; });
      });
    },
  };
}
