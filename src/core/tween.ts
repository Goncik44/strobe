export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inCubic: (t: number) => t * t * t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  outExpo: (t: number) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t: number) =>
    t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
};

interface Tw {
  obj: any;
  from: Record<string, number>;
  to: Record<string, number>;
  dur: number;
  t: number;
  delay: number;
  ease: Ease;
  done?: () => void;
  dead?: boolean;
}

const active: Tw[] = [];

/** Animates numeric properties of `obj` towards `to`. */
export function tween(
  obj: any,
  to: Record<string, number>,
  dur: number,
  easeFn: Ease = ease.outCubic,
  delay = 0,
  done?: () => void,
): Tw {
  const from: Record<string, number> = {};
  for (const k of Object.keys(to)) from[k] = obj[k];
  // Cancel conflicting tweens on the same props.
  for (const tw of active) {
    if (tw.obj === obj) for (const k of Object.keys(to)) delete tw.to[k];
  }
  const tw: Tw = { obj, from, to, dur: Math.max(dur, 0.0001), t: -delay, delay, ease: easeFn, done };
  active.push(tw);
  return tw;
}

export function updateTweens(dt: number) {
  for (let i = active.length - 1; i >= 0; i--) {
    const tw = active[i];
    tw.t += dt;
    if (tw.t < 0) continue;
    const p = Math.min(tw.t / tw.dur, 1);
    const e = tw.ease(p);
    for (const k of Object.keys(tw.to)) tw.obj[k] = tw.from[k] + (tw.to[k] - tw.from[k]) * e;
    if (p >= 1) {
      active.splice(i, 1);
      tw.done?.();
    }
  }
}

/** Frame-rate independent exponential smoothing. */
export function damp(cur: number, target: number, lambda: number, dt: number) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Critically-damped-ish spring for camera/shake. */
export class Spring {
  v = 0;
  constructor(public x = 0, public target = 0, public k = 120, public d = 14) {}
  update(dt: number) {
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = -this.k * (this.x - this.target) - this.d * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  }
  kick(impulse: number) {
    this.v += impulse;
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function hexToInt(hex: string): number {
  return parseInt(hex.replace('#', ''), 16);
}

/** Seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Równy zegar do rysowania: idzie co klatkę o jej długość i łagodnie dogania zegar dźwięku, który
 * potrafi przeskakiwać o kilka ms (kafelki wtedy drgają). Ocenianie trafień go nie używa.
 */
export function smoothClock() {
  let t = NaN;
  return (raw: number, dt: number, rate = 1) => {
    const next = t + dt * rate;
    // start, pauza, przewinięcie albo zacięcie: od razu prawdziwy czas
    t = Number.isNaN(next) || Math.abs(raw - next) > 0.05 ? raw : next + (raw - next) * Math.min(1, dt * 6);
    return t;
  };
}
