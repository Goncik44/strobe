import { L } from '../i18n';
// Plansza trybu „Kółka”: jasne cele z domykającym się pierścieniem, ścieżka, ślad kursora i efekty.
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { clamp, hexToInt } from '../core/tween';
import { settings, type Quality } from '../core/settings';
import type { Spot } from '../game/circles';
import type { Gameplay, Judge, NoteState } from '../game/gameplay';
import type { Theme } from '../songs';
import { lerpColor } from './playfield';
import type { Textures } from './textures';

interface View {
  root: Container;
  glow: Sprite;
  body: Graphics;
  /** pierścień zbliżający się i łuk przytrzymania (rysowane co klatkę) */
  live: Graphics;
  label: Text;
  stamp: number;
}

interface Pop {
  ring: Sprite;
  glow: Sprite;
  disc: Graphics;
  text: Text;
  t: number;
  power: number;
  active: boolean;
}

interface Particle {
  s: Sprite;
  vx: number;
  vy: number;
  life: number;
  max: number;
  active: boolean;
}

const PREEMPT = [1.18, 1.0, 0.9, 0.76, 0.66, 0.6];
const MISS_RED = 0xff2a4d;
const JUDGE_TEXT: Record<Judge, string> = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };
const isTouch = () => matchMedia('(pointer: coarse)').matches;
const smooth = (v: number) => v * v * (3 - 2 * v);
const textStyle = (size: number) => ({
  fontFamily: 'Barlow Condensed, sans-serif',
  fontWeight: '900' as const,
  fontSize: size,
  fill: 0xffffff,
  letterSpacing: 2,
  dropShadow: { color: 0x000000, alpha: 0.9, blur: 6, distance: 0 },
  padding: 8,
});

export class CircleField {
  container = new Container();
  quality: Quality = 'high';
  /** promień celu w pikselach */
  radius = 48;

  private tex!: Textures;
  private path = new Graphics();
  private targets = new Container();
  private fx = new Container();
  private trailG = new Graphics();
  private game: Gameplay | null = null;
  private spots = new Map<NoteState, Spot>();
  private mirror = false;
  /** ile sekund przed uderzeniem pojawia się pierścień */
  private preempt = 1;
  private area = { x: 0, y: 0, w: 1, h: 1 };
  private colors = [0xffffff, 0xffffff];
  private views = new Map<NoteState, View>();
  private pool: View[] = [];
  private pops: Pop[] = [];
  private popCursor = 0;
  private particles: Particle[] = [];
  private partCursor = 0;
  private points: { x: number; y: number; at: number }[] = [];
  private warned = new Set<NoteState>();
  private clock = 0;
  private first = 0;
  private frame = 0;

  init(tex: Textures) {
    this.tex = tex;
    this.targets.sortableChildren = true;
    this.trailG.blendMode = 'add';
    this.container.addChild(this.path, this.targets, this.fx, this.trailG);
    for (let i = 0; i < 300; i++) {
      const s = new Sprite(tex.spark);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.fx.addChild(s);
      this.particles.push({ s, vx: 0, vy: 0, life: 0, max: 1, active: false });
    }
    for (let i = 0; i < 14; i++) {
      const glow = new Sprite(tex.glow);
      const ring = new Sprite(tex.ring);
      const disc = new Graphics();
      const text = new Text({ text: '', style: textStyle(28) });
      glow.anchor.set(0.5);
      ring.anchor.set(0.5);
      text.anchor.set(0.5);
      for (const x of [glow, disc, ring, text]) {
        x.visible = false;
        this.fx.addChild(x);
      }
      glow.blendMode = ring.blendMode = 'add';
      this.pops.push({ ring, glow, disc, text, t: 0, power: 1, active: false });
    }
  }

  layout(w: number, h: number) {
    if (isTouch()) {
      // telefon: cała szerokość, cele nisko — w zasięgu kciuków
      this.radius = clamp(w * 0.11, 38, 62) * settings.targetSize;
      const pad = this.radius * 1.2;
      const top = Math.max(h * 0.24, 160);
      this.area = { x: pad, y: top, w: w - pad * 2, h: Math.max(80, h * 0.87 - top) };
    } else {
      // komputer: kolumna na środku, żeby było to kołysanie ręką, a nie latanie po monitorze
      this.radius = clamp(Math.min(w, h) * 0.072, 34, 60) * settings.targetSize;
      const width = Math.min(w * 0.86, h * 1.2);
      const top = Math.max(h * 0.17, 120);
      this.area = { x: (w - width) / 2 + this.radius, y: top + this.radius, w: width - this.radius * 2, h: Math.max(80, h * 0.89 - top - this.radius * 2) };
    }
    for (const v of this.views.values()) this.drop(v);
    this.views.clear();
  }

  setTheme(t: Theme) {
    this.colors = [hexToInt(t.a), hexToInt(t.b)];
  }

  bind(game: Gameplay | null, spots: Spot[] = [], diff = 1) {
    this.game = game;
    this.spots.clear();
    game?.notes.forEach((n, i) => this.spots.set(n, spots[i]));
    this.mirror = !!game?.mods.mirror;
    this.preempt = ((PREEMPT[diff] ?? 1) + (isTouch() ? 0.1 : 0)) * clamp(7 / settings.scrollSpeed, 0.6, 1.6);
    this.first = 0;
    for (const v of this.views.values()) this.drop(v);
    this.views.clear();
    for (const p of this.particles) p.active = p.s.visible = false;
    for (const p of this.pops) p.active = p.ring.visible = p.glow.visible = p.disc.visible = p.text.visible = false;
    this.warned.clear();
    this.points = [];
    this.path.clear();
    this.trailG.clear();
  }

  position(n: NoteState) {
    const s = this.spots.get(n)!;
    return { x: this.area.x + (this.mirror ? 1 - s.x : s.x) * this.area.w, y: this.area.y + s.y * this.area.h };
  }

  /** Cele pod palcem/kursorem (od najstarszego); `off` = jak daleko od środka (w promieniach). */
  pick(x: number, y: number, t: number, touch: boolean): { note: NoteState; off: number }[] {
    const found: { note: NoteState; off: number }[] = [];
    if (!this.game) return found;
    const reach = touch ? 1.5 : 1.25;
    for (let i = this.first; i < this.game.notes.length; i++) {
      const n = this.game.notes[i];
      if (n.t - t > this.preempt) break;
      if (n.done || n.holding) continue;
      const p = this.position(n);
      const off = Math.hypot(p.x - x, p.y - y) / this.radius;
      if (off <= reach) found.push({ note: n, off });
    }
    return found;
  }

  /** Klik w koło przed czasem: za pierwszym razem tylko podpowiedź (true), potem już kara. */
  tooEarly(n: NoteState) {
    if (this.warned.has(n)) return false;
    this.warned.add(n);
    const p = this.position(n);
    this.pop(p.x, p.y, 0x9a9ab0, 0.2, L('TOO EARLY', 'ZA WCZEŚNIE'));
    return true;
  }

  /** punkt śladu kursora / palca */
  trail(x: number, y: number) {
    this.points.push({ x, y, at: this.clock });
    if (this.points.length > 60) this.points.shift();
  }

  // ---- efekty ----
  hit(n: NoteState, judge: Judge) {
    const { x, y } = this.position(n);
    if (judge === 'miss') return this.pop(x, y, MISS_RED, 0.5, JUDGE_TEXT.miss);
    const color = this.color(n);
    const power = judge === 'perfect' ? 1 : judge === 'great' ? 0.75 : 0.5;
    this.pop(x, y, judge === 'perfect' ? lerpColor(color, 0xffffff, 0.45) : color, power, JUDGE_TEXT[judge]);
    this.sparks(x, y, color, power);
    if (judge === 'perfect') this.sparks(x, y, 0xffffff, 0.5);
  }

  holdDone(n: NoteState) {
    const { x, y } = this.position(n);
    this.pop(x, y, 0xffffff, 1, 'HOLD ✓');
    this.sparks(x, y, this.color(n), 1.3);
  }

  emptyTap(x: number, y: number) {
    this.pop(x, y, MISS_RED, 0.25, '');
  }

  /** jedna seria (4 cele) = jeden kolor */
  private color(n: NoteState) {
    return this.colors[(this.spots.get(n)?.series ?? 0) % 2];
  }

  private pop(x: number, y: number, color: number, power: number, label: string) {
    const p = this.pops[this.popCursor];
    this.popCursor = (this.popCursor + 1) % this.pops.length;
    p.active = true;
    p.t = 0;
    p.power = power;
    for (const s of [p.ring, p.glow]) {
      s.position.set(x, y);
      s.tint = color;
      s.visible = true;
    }
    // sam krążek rozpływa się na boki — trafiony cel „pęka”, zamiast po prostu znikać
    p.disc.clear();
    p.disc.circle(0, 0, this.radius).fill({ color, alpha: 0.55 }).stroke({ width: 4, color: 0xffffff });
    p.disc.position.set(x, y);
    p.disc.visible = power >= 0.5 && label !== JUDGE_TEXT.miss;
    // napisy się nie piętrzą: nowy zastępuje te, które leżałyby na nim
    if (label) {
      for (const o of this.pops) {
        if (o !== p && o.text.visible && Math.abs(o.text.x - x) < this.radius * 2.4 && Math.abs(o.text.y - (y - this.radius * 1.6)) < this.radius * 1.2) o.text.visible = false;
      }
    }
    p.text.text = label;
    p.text.tint = label === JUDGE_TEXT.perfect ? 0xffffff : color;
    p.text.position.set(x, y - this.radius * 1.6);
    p.text.visible = !!label;
  }

  private sparks(x: number, y: number, color: number, power: number) {
    const q = this.quality;
    const count = Math.round((q === 'low' ? 6 : q === 'medium' ? 12 : q === 'high' ? 18 : 28) * power);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.partCursor];
      this.partCursor = (this.partCursor + 1) % this.particles.length;
      const a = Math.random() * Math.PI * 2;
      const speed = (140 + Math.random() * 420) * (this.radius / 50);
      p.active = true;
      p.vx = Math.cos(a) * speed;
      p.vy = Math.sin(a) * speed;
      p.life = p.max = 0.25 + Math.random() * 0.35;
      p.s.visible = true;
      p.s.position.set(x + Math.cos(a) * this.radius * 0.8, y + Math.sin(a) * this.radius * 0.8);
      p.s.tint = lerpColor(color, 0xffffff, Math.random() * 0.6);
      p.s.scale.set((0.25 + Math.random() * 0.45) * (this.radius / 50));
    }
  }

  // ---- cele ----
  private acquire(n: NoteState, order: number): View {
    let v = this.pool.pop();
    if (!v) {
      const root = new Container();
      const glow = new Sprite(this.tex.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      const label = new Text({ text: '', style: textStyle(36) });
      label.anchor.set(0.5);
      v = { root, glow, body: new Graphics(), live: new Graphics(), label, stamp: 0 };
      root.addChild(glow, v.body, v.live, label);
    }
    const r = this.radius;
    const color = this.color(n);
    v.glow.width = v.glow.height = r * 3.4;
    v.glow.tint = color;
    v.body.clear();
    // ciemny cień odcina cel od tła; jasny środek i biały rant widać od razu
    v.body.circle(0, 0, r * 1.2).fill({ color: 0x000000, alpha: 0.45 });
    v.body.circle(0, 0, r).fill({ color, alpha: 0.82 }).stroke({ width: r * 0.12, color: 0xffffff, alpha: 0.95 });
    v.body.circle(0, 0, r * 0.64).fill({ color: 0x0b0b16, alpha: 0.6 });
    // przytrzymanie: gruby krąg, żeby było widać przed kliknięciem
    if (n.len > 0) v.body.circle(0, 0, r * 0.44).stroke({ width: r * 0.12, color: 0xffffff, alpha: 0.85 });
    v.label.text = n.len > 0 ? '' : String(this.spots.get(n)!.nr);
    v.label.scale.set(r / 48);
    const p = this.position(n);
    v.root.position.set(p.x, p.y);
    v.root.zIndex = -order; // wcześniejszy cel zawsze na wierzchu
    v.root.visible = true;
    this.targets.addChild(v.root);
    return v;
  }

  private drop(v: View) {
    v.root.visible = false;
    v.root.removeFromParent();
    this.pool.push(v);
  }

  update(dt: number, now: number, beat: number) {
    this.frame++;
    this.clock += dt;
    const g = this.game;
    this.path.clear();
    if (g) this.updateTargets(g, now, beat);
    this.drawTrail();
    for (const p of this.pops) {
      if (!p.active) continue;
      p.t += dt;
      const k = p.t / 0.45;
      if (k >= 1) {
        p.active = p.ring.visible = p.glow.visible = p.disc.visible = p.text.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      p.ring.width = p.ring.height = this.radius * (2 + e * 2.6 * p.power);
      p.ring.alpha = (1 - k) * 0.9;
      p.glow.width = p.glow.height = this.radius * (3 + p.power * 2);
      p.glow.alpha = (1 - k) * (1 - k) * 0.55 * p.power;
      p.disc.scale.set(1 + e * 0.55);
      p.disc.alpha = Math.max(0, 1 - k * 2);
      p.text.y -= dt * 28;
      p.text.alpha = Math.min(1, (1 - k) * 2);
      p.text.scale.set(1 + (1 - Math.min(1, k * 5)) * 0.35);
    }
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = p.s.visible = false;
        continue;
      }
      const drag = Math.exp(-4 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      p.s.alpha = p.life / p.max;
    }
  }

  /** Świetlny ogon za kursorem/palcem: widać, jak ręka kołysze się w rytm. */
  private drawTrail() {
    const g = this.trailG;
    g.clear();
    const list = this.points;
    while (list.length && this.clock - list[0].at > 0.22) list.shift();
    if (!this.game) return;
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      const k = clamp(1 - (this.clock - b.at) / 0.22, 0, 1);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2 + k * 14, color: this.colors[0], alpha: k * 0.45, cap: 'round' });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1 + k * 3, color: 0xffffff, alpha: k * 0.8, cap: 'round' });
    }
  }

  private updateTargets(g: Gameplay, now: number, beat: number) {
    const notes = g.notes;
    while (this.first < notes.length) {
      const n = notes[this.first];
      if (!n.holding && now > n.t + n.len + 0.6) this.first++;
      else break;
    }
    const hidden = g.mods.hidden;
    const r = this.radius;
    let previous: NoteState | null = null;
    let order = 0;
    const shown: { x: number; y: number }[] = [];
    for (let i = this.first; i < notes.length; i++) {
      const n = notes[i];
      const left = n.t - now;
      if (left > this.preempt) {
        // sama kropka: dokąd płynąć dalej
        if (left < this.preempt + 0.45 && !hidden) {
          const p = this.position(n);
          this.path.circle(p.x, p.y, 6).fill({ color: 0xffffff, alpha: 0.4 });
        }
        break;
      }
      const missed = n.judge === 'miss' || n.dropped;
      if (n.done && !n.holding && !missed) continue; // trafione znikają (zostaje rozbłysk)
      let v = this.views.get(n);
      if (!v) {
        v = this.acquire(n, i);
        this.views.set(n, v);
      }
      v.stamp = this.frame;

      const p = this.position(n);
      const next = missed || n.holding ? -1 : order++;
      const appear = smooth(clamp((this.preempt - left) / 0.18, 0, 1));
      // najbliższy w pełni, dalsze bledsze; dalszy schowany pod bliższym prawie znika
      let alpha = appear * (next <= 0 ? 1 : next === 1 ? 0.72 : 0.45);
      if (next > 0 && shown.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < r * 1.7)) alpha *= 0.45;
      if (missed) alpha = 0.55 * clamp(1 - (now - n.t - 0.3) / 0.3, 0, 1);
      else if (hidden && !n.holding) alpha *= clamp((left - this.preempt * 0.2) / (this.preempt * 0.35), 0, 1);
      shown.push(p);
      v.root.alpha = alpha;
      const near = clamp(1 - Math.abs(left) / 0.12, 0, 1);
      v.root.scale.set(0.75 + 0.25 * appear + (next === 0 ? beat * 0.03 + near * 0.08 : 0));
      v.glow.alpha = n.holding ? 0.95 : next === 0 ? 0.3 + clamp(1 - left / 0.35, 0, 1) * 0.55 : 0.12;
      v.body.tint = missed ? MISS_RED : 0xffffff;

      v.live.clear();
      const color = this.color(n);
      if (n.holding) {
        const done = clamp((now - n.t) / n.len, 0, 1);
        v.live.circle(0, 0, r * 1.35).stroke({ width: r * 0.18, color: 0xffffff, alpha: 0.18 });
        v.live.arc(0, 0, r * 1.35, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, done)).stroke({ width: r * 0.18, color: 0xffffff });
      } else if (!missed && !hidden && next < 3) {
        const k = clamp(left / this.preempt, 0, 1);
        const soon = clamp(1 - left / 0.2, 0, 1);
        v.live
          .circle(0, 0, r * (1.06 + k * 1.7))
          .stroke({ width: 3 + soon * 3, color: lerpColor(color, 0xffffff, soon), alpha: (next === 0 ? 0.95 : 0.4) * (1 - k * 0.4) });
      }

      // kropkowana ścieżka prowadzi wzrok do kolejnego celu
      if (previous && !missed && next >= 0 && next < 3 && !hidden) {
        const a = this.position(previous);
        const len = Math.hypot(p.x - a.x, p.y - a.y);
        for (let d = r * 1.25; d < len - r * 1.25; d += 18) {
          this.path.circle(a.x + ((p.x - a.x) * d) / len, a.y + ((p.y - a.y) * d) / len, next === 1 ? 3.5 : 2.5);
        }
        this.path.fill({ color: 0xffffff, alpha: next === 1 ? 0.55 : 0.22 });
      }
      previous = missed ? null : n;
    }
    for (const [n, v] of this.views) {
      if (v.stamp !== this.frame) {
        this.drop(v);
        this.views.delete(n);
      }
    }
  }
}
