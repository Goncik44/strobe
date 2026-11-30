// Menu na szerokim ekranie: mała plansza, która sama gra (te same elementy co w grze).
import { prettyKey, settings } from '../core/settings';

/** krok pętli w sekundach (ósemki ~100 BPM) i czas lotu kafelka do linii */
const STEP = 0.3;
const TRAVEL = 1.5;
/** tor albo [tor, ile kroków trzymać]; pętla: schodki, akord, przytrzymanie */
const SONG: (number | [number, number])[][] = [
  [0], [1], [2], [3], [], [2], [1], [], [0, 3], [], [1], [2], [], [[0, 4]], [], [2], [], [3], [], [1], [0], [2], [1, 3], [],
];

interface Note { lane: number; t: number; len: number; done: boolean }
interface Bit { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }

export function startDemo(canvas: HTMLCanvasElement, menu: HTMLElement) {
  const g = canvas.getContext('2d')!;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let colors = ['#8a2bff', '#14e0ff'];
  let sprites: HTMLCanvasElement[] = [];
  let w = 0;
  let h = 0;
  let dpr = 1;
  const notes: Note[] = [];
  const bits: Bit[] = [];
  const rings: { lane: number; age: number }[] = [];
  const flash = [0, 0, 0, 0];
  let step = 0;
  let clock = 0;
  let combo = 0;
  let judge = 9;
  let shake = 0;
  let last = 0;

  const laneW = () => w / 4;
  const tileH = () => h * 0.13;
  const lineY = () => h * 0.77;
  const color = (lane: number) => colors[lane % 2];

  function round(c: CanvasRenderingContext2D, x: number, y: number, rw: number, rh: number, r: number) {
    c.beginPath();
    c.roundRect(x, y, rw, rh, Math.max(0, Math.min(r, rw / 2, rh / 2)));
  }

  /** Kafelek z poświatą rysujemy raz — cień co klatkę byłby drogi. */
  function sprite(tone: string) {
    const pad = 22;
    const tw = laneW() * 0.9;
    const th = tileH();
    const c = document.createElement('canvas');
    c.width = (tw + pad * 2) * dpr;
    c.height = (th + pad * 2) * dpr;
    const s = c.getContext('2d')!;
    s.scale(dpr, dpr);
    const fill = s.createLinearGradient(0, pad, 0, pad + th);
    fill.addColorStop(0, `color-mix(in srgb, ${tone} 55%, #12121e)`);
    fill.addColorStop(1, `color-mix(in srgb, ${tone} 16%, #0c0c14)`);
    round(s, pad, pad, tw, th, 13);
    s.shadowColor = tone;
    s.shadowBlur = 20;
    s.fillStyle = fill;
    s.fill();
    s.lineWidth = 2.5;
    s.strokeStyle = tone;
    s.stroke();
    s.shadowColor = '#fff';
    s.shadowBlur = 8;
    s.fillStyle = '#fff';
    round(s, pad + tw * 0.13, pad + th / 2 - 2.5, tw * 0.74, 5, 3);
    s.fill();
    return c;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(devicePixelRatio || 1, 2);
    if (Math.round(r.width) === w && Math.round(r.height) === h) return;
    w = Math.round(r.width);
    h = Math.round(r.height);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const css = getComputedStyle(canvas);
    colors = [css.getPropertyValue('--acc').trim() || colors[0], css.getPropertyValue('--acc2').trim() || colors[1]];
    sprites = colors.map(sprite);
  }

  function hit(lane: number) {
    combo = combo >= 444 ? 1 : combo + 1;
    judge = 0;
    flash[lane] = 1;
    shake = 1;
    rings.push({ lane, age: 0 });
    const x = (lane + 0.5) * laneW();
    for (let i = 0; i < 18; i++) {
      const a = -Math.PI * (0.08 + Math.random() * 0.84);
      const v = 90 + Math.random() * 330;
      bits.push({ x: x + (Math.random() - 0.5) * laneW() * 0.6, y: lineY(), vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, max: 0.7, size: 2 + Math.random() * 5, color: i % 3 ? color(lane) : '#fff' });
    }
  }

  function advance(dt: number) {
    clock += dt;
    while (step * STEP < clock + TRAVEL) {
      for (const n of SONG[step % SONG.length]) {
        const [lane, len] = typeof n === 'number' ? [n, 0] : n;
        notes.push({ lane, t: step * STEP, len: len * STEP, done: false });
      }
      step++;
    }
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      if (!n.done && clock >= n.t) {
        n.done = true;
        hit(n.lane);
      }
      if (n.done && clock >= n.t + n.len) {
        if (n.len) hit(n.lane);
        notes.splice(i, 1);
      } else if (n.done && n.len && Math.random() < dt * 40) {
        bits.push({ x: (n.lane + 0.5 + (Math.random() - 0.5) * 0.7) * laneW(), y: lineY(), vx: (Math.random() - 0.5) * 60, vy: -80 - Math.random() * 200, life: 0.45, max: 0.45, size: 2 + Math.random() * 3, color: color(n.lane) });
      }
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.life -= dt;
      if (b.life <= 0) { bits.splice(i, 1); continue; }
      b.vy += 520 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].age += dt) > 0.45) rings.splice(i, 1);
    for (let i = 0; i < 4; i++) flash[i] = Math.max(0, flash[i] - dt * 4);
    judge += dt;
    shake = Math.max(0, shake - dt * 7);
  }

  function draw() {
    const lw = laneW();
    const line = lineY();
    const th = tileH();
    const speed = line / TRAVEL;
    const beat = Math.pow(1 - ((clock / (STEP * 2)) % 1), 3);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.translate(0, shake * shake * 4);

    g.fillStyle = 'rgba(7,7,14,.58)';
    g.fillRect(0, 0, w, h);
    for (let i = 1; i < 4; i++) {
      g.fillStyle = 'rgba(255,255,255,.1)';
      g.fillRect(i * lw, 0, 1, h);
    }
    // linie rytmu jadą razem z kafelkami
    g.fillStyle = 'rgba(255,255,255,.07)';
    for (let t = Math.ceil((clock - 0.5) / (STEP * 2)) * STEP * 2; t < clock + TRAVEL; t += STEP * 2) g.fillRect(0, line - (t - clock) * speed, w, 1);
    g.fillStyle = colors[0];
    g.fillRect(0, 0, 2, h);
    g.fillStyle = colors[1];
    g.fillRect(w - 2, 0, 2, h);

    for (let i = 0; i < 4; i++) {
      if (!flash[i]) continue;
      const beam = g.createLinearGradient(0, line - h * 0.45, 0, line);
      beam.addColorStop(0, 'transparent');
      beam.addColorStop(1, `color-mix(in srgb, ${color(i)} ${Math.round(flash[i] * 55)}%, transparent)`);
      g.fillStyle = beam;
      g.fillRect(i * lw, line - h * 0.45, lw, h * 0.45);
    }

    // linia trafienia
    g.shadowColor = colors[1];
    g.shadowBlur = 16 + beat * 22;
    g.fillStyle = '#fff';
    g.fillRect(0, line - 2, w, 4);
    g.shadowBlur = 0;

    // narożniki celu
    const cw = lw * 0.9;
    const c = Math.min(cw, th) * 0.24;
    for (let i = 0; i < 4; i++) {
      const x = (i + 0.5) * lw;
      g.strokeStyle = flash[i] ? color(i) : '#fff';
      g.globalAlpha = 0.3 + flash[i] * 0.7;
      g.lineWidth = 2.5;
      const grow = 1 + flash[i] * 0.12;
      g.beginPath();
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const px = x + (sx * cw * grow) / 2;
          const py = line + (sy * th * grow) / 2;
          g.moveTo(px - sx * c, py);
          g.lineTo(px, py);
          g.lineTo(px, py - sy * c);
        }
      }
      g.stroke();
    }
    g.globalAlpha = 1;

    for (const n of notes) {
      const x = n.lane * lw + lw * 0.05;
      const head = n.done ? line : line - (n.t - clock) * speed;
      if (n.len) {
        const top = Math.min(head, line - (n.t + n.len - clock) * speed);
        const body = g.createLinearGradient(0, top, 0, head);
        body.addColorStop(0, `color-mix(in srgb, ${color(n.lane)} 12%, transparent)`);
        body.addColorStop(1, `color-mix(in srgb, ${color(n.lane)} 60%, transparent)`);
        round(g, x + cw * 0.12, top, cw * 0.76, head - top, 14);
        g.fillStyle = body;
        g.fill();
        g.strokeStyle = color(n.lane);
        g.lineWidth = 2;
        g.stroke();
        if (n.done) {
          // energia płynie w górę trzymanego kafelka
          g.fillStyle = 'rgba(255,255,255,.55)';
          for (let k = 0; k < 4; k++) {
            const y = head - (((clock * 1.7 + k / 4) % 1) * (head - top));
            g.fillRect(x + cw * 0.2, y, cw * 0.6, 2);
          }
        }
      }
      const s = sprites[n.lane % 2];
      g.drawImage(s, x - 22, head - th / 2 - 22, s.width / dpr, s.height / dpr);
    }

    g.globalCompositeOperation = 'lighter';
    for (const r of rings) {
      const t = r.age / 0.45;
      g.strokeStyle = color(r.lane);
      g.globalAlpha = 1 - t;
      g.lineWidth = 4 * (1 - t) + 1;
      g.beginPath();
      g.arc((r.lane + 0.5) * lw, line, lw * (0.25 + t * 0.75), 0, Math.PI * 2);
      g.stroke();
    }
    for (const b of bits) {
      g.globalAlpha = b.life / b.max;
      g.fillStyle = b.color;
      g.fillRect(b.x, b.y, b.size, b.size);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    // napis oceny i licznik combo
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (combo > 1) {
      g.font = `900 ${Math.round(h * 0.075)}px 'Barlow Condensed', sans-serif`;
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.fillText(String(combo), w / 2, h * 0.36);
      g.font = `700 11px 'JetBrains Mono', monospace`;
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.fillText('C O M B O', w / 2, h * 0.36 + h * 0.05);
    }
    if (judge < 0.5) {
      const pop = 1 + Math.max(0, 0.12 - judge) * 3.2;
      g.save();
      g.translate(w / 2, h * 0.54 - judge * 14);
      g.scale(pop, pop);
      g.globalAlpha = Math.min(1, (0.5 - judge) * 4);
      g.font = `900 ${Math.round(h * 0.062)}px 'Barlow Condensed', sans-serif`;
      g.letterSpacing = '0.3em';
      g.shadowColor = '#6ff5dc';
      g.shadowBlur = 22;
      g.fillStyle = '#eafffb';
      g.fillText('XLIV', 0, 0);
      g.restore();
    }

    g.font = `700 18px 'JetBrains Mono', monospace`;
    for (let i = 0; i < 4; i++) {
      g.fillStyle = flash[i] ? '#fff' : 'rgba(156,156,175,.9)';
      g.fillText(prettyKey(settings.keys[i]?.[0] || settings.keys[i]?.[1] || ''), (i + 0.5) * lw, h * 0.88 - flash[i] * 3);
    }
  }

  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // rysujemy tylko, gdy menu widać i plansza ma miejsce (na telefonie jest ukryta)
    if (!menu.classList.contains('on') || !canvas.offsetWidth) return;
    resize();
    if (!still) advance(dt);
    else if (!clock) advance(TRAVEL + STEP * 3);
    draw();
  }
  requestAnimationFrame(frame);
}
