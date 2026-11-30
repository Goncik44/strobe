import { JUDGE_WEIGHT, WINDOWS } from '../config';
import { rng } from '../core/tween';
import type { Mods } from '../core/settings';
import { laneCount } from '../core/settings';
import type { Note } from '../songs';

export type Judge = 'perfect' | 'great' | 'good' | 'miss';

export interface NoteState {
  t: number;
  lane: number;
  len: number;
  /** judged / finished */
  done: boolean;
  judge: Judge | null;
  holding: boolean;
  holdEnded: boolean;
  /** hold dropped early */
  dropped: boolean;
}

export interface JudgeEvent {
  lane: number;
  judge: Judge;
  /** punkty za to trafienie (z mnożnikiem) */
  gain: number;
  /** signed timing error in seconds (positive = late) */
  err: number;
  combo: number;
  note: NoteState;
}

export interface HitLog {
  t: number;
  err: number;
  judge: Judge;
}

const MULT_AT = [10, 25, 50, 100];

/** Rozkłada nuty z 4 torów na `k`: figura przesuwa się co ~1,7 s, tor zajęty (akord, hold) jest omijany. */
export function spreadLanes(src: Note[], k: number): number[] {
  const free = new Array<number>(k).fill(-Infinity);
  let prev = { from: -1, to: -1 };
  return src.map((n) => {
    const base = (n.l + Math.floor(n.t / 1.7)) % k;
    const open = Array.from({ length: k }, (_, i) => (base + i) % k).filter((l) => free[l] <= n.t);
    // różne nuty pod rząd nie mogą wylądować na jednym torze
    const to = open.find((l) => l !== prev.to || n.l === prev.from) ?? open[0] ?? base;
    free[to] = n.t + (n.len ?? 0) + 0.08;
    prev = { from: n.l, to };
    return to;
  });
}

export class Gameplay {
  notes: NoteState[] = [];
  /** liczba torów: 4, albo 5/6 z modem */
  readonly lanes: number;
  byLane: NoteState[][] = [[], [], [], [], [], []];
  private head = [0, 0, 0, 0, 0, 0];
  counts: Record<Judge, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  score = 0;
  combo = 0;
  maxCombo = 0;
  /** kolejne PERFECT z rzędu i najdłuższa taka seria */
  streak = 0;
  bestStreak = 0;
  maxMult = 1;
  health = 0.6;
  failed = false;
  finished = false;
  /** kliknięcia w pusty tor */
  ghosts = 0;
  private lastTap = [-1, -1, -1, -1, -1, -1];
  hitLog: HitLog[] = [];
  held = [false, false, false, false, false, false];
  private totalNotes: number;
  private weighted = 0;
  private judged = 0;

  onJudge: (e: JudgeEvent) => void = () => {};
  onHoldEnd: (lane: number, ok: boolean, note: NoteState) => void = () => {};
  onFail: () => void = () => {};
  onComboBreak: (combo: number) => void = () => {};
  onGhost: (lane: number) => void = () => {};

  /** mnożnik okien trafień: EASY/NORMAL bardziej wyrozumiałe */
  private ws = 1;
  private dmg = 1;

  constructor(src: Note[], public mods: Mods, seed = 1337, diff = 1, touch = false) {
    // palec na szkle jest mniej precyzyjny niż klawisz
    this.ws = ([1.35, 1.2, 1.08, 0.98, 0.92, 0.9][diff] ?? 1) * (touch ? 1.2 : 1);
    this.dmg = [0.6, 0.9, 1.15, 1.35, 1.55, 1.55][diff] ?? 0.9;
    this.ws *= mods.tempo; // okna liczone w czasie utworu; w czasie rzeczywistym zostają takie same
    const rand = rng(seed);
    const K = (this.lanes = laneCount(mods));
    const wide = K > 4 ? spreadLanes(src, K) : null;
    // lane permutation per 6s window for "random"
    const perms = new Map<number, number[]>();
    const permFor = (w: number) => {
      let p = perms.get(w);
      if (!p) {
        p = Array.from({ length: K }, (_, i) => i);
        for (let i = K - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [p[i], p[j]] = [p[j], p[i]];
        }
        perms.set(w, p);
      }
      return p;
    };
    // „Losowo”: przy zmianie tasowania nuta nie może wpaść pod trzymany kafelek ani powtórzyć toru z rozpędu
    const busy = new Array<number>(K).fill(-Infinity);
    let last = { from: -1, to: -1, t: -Infinity };
    for (const [i, n] of src.entries()) {
      let lane: number = wide ? wide[i] : n.l;
      if (mods.random) lane = permFor(Math.floor(n.t / 6))[lane];
      if (mods.mirror) lane = K - 1 - lane;
      const len = !mods.noHolds && n.len && n.len > 0.12 ? n.len : 0;
      if (mods.random) {
        const open = (l: number) => busy[l] <= n.t && !(l === last.to && n.l !== last.from && n.t - last.t < 0.2);
        if (!open(lane)) lane = [...Array(K).keys()].find(open) ?? lane;
      }
      busy[lane] = n.t + len + 0.08;
      last = { from: n.l, to: lane, t: n.t };
      this.notes.push({
        t: n.t,
        lane,
        len,
        done: false,
        judge: null,
        holding: false,
        holdEnded: false,
        dropped: false,
      });
    }
    this.notes.sort((a, b) => a.t - b.t);
    for (const n of this.notes) this.byLane[n.lane].push(n);
    this.totalNotes = this.notes.length;
  }

  /** Poszerza okna czasowe (tryb „Kółka”: celowanie trwa). */
  widen(k: number) {
    this.ws *= k;
  }

  /** x2 od 10 combo, x3 od 25, x4 od 50, x5 od 100 */
  get mult() {
    return 1 + MULT_AT.filter((c) => this.combo >= c).length;
  }

  /** postęp do następnego mnożnika, 0..1 */
  get multProgress() {
    const next = MULT_AT[this.mult - 1];
    const from = MULT_AT[this.mult - 2] ?? 0;
    return next === undefined ? 1 : (this.combo - from) / (next - from);
  }

  get judgedCount() {
    return this.judged;
  }

  get total() {
    return this.totalNotes;
  }

  get accuracy() {
    return this.judged === 0 ? 1 : this.weighted / this.judged;
  }

  /** Final accuracy against the whole chart (unjudged notes count as misses). */
  get finalAccuracy() {
    return this.totalNotes === 0 ? 1 : this.weighted / this.totalNotes;
  }

  get rank() {
    const a = this.finalAccuracy * 100;
    if (this.failed) return 'F';
    if (a >= 98.5) return 'SS';
    if (a >= 95) return 'S';
    if (a >= 90) return 'A';
    if (a >= 80) return 'B';
    if (a >= 70) return 'C';
    if (a >= 60) return 'D';
    return 'F';
  }

  get fullCombo() {
    return this.counts.miss === 0 && this.ghosts === 0 && this.judged === this.totalNotes;
  }

  private nextNote(lane: number): NoteState | null {
    const arr = this.byLane[lane];
    let i = this.head[lane];
    while (i < arr.length && arr[i].done) i++;
    this.head[lane] = i;
    return i < arr.length ? arr[i] : null;
  }

  private addHealth(d: number) {
    if (d < 0 && this.mods.sudden) d = -1;
    this.health = Math.min(1, Math.max(0, this.health + d));
    if (this.health <= 0 && !this.mods.noFail && !this.failed) {
      this.failed = true;
      this.onFail();
    }
  }

  private award(n: NoteState, judge: Judge, err: number, t: number) {
    n.judge = judge;
    this.counts[judge]++;
    this.judged++;
    this.weighted += JUDGE_WEIGHT[judge];
    if (judge === 'miss') {
      if (this.combo >= 10) this.onComboBreak(this.combo);
      this.combo = 0;
      this.addHealth(-0.05 * this.dmg);
    } else {
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.addHealth(judge === 'perfect' ? 0.018 : judge === 'great' ? 0.012 : 0.005);
      this.hitLog.push({ t: n.t, err, judge });
    }
    this.streak = judge === 'perfect' ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.maxMult = Math.max(this.maxMult, this.mult);
    const gain = ((JUDGE_WEIGHT[judge] * 1_000_000) / this.totalNotes) * this.mult;
    this.score += gain;
    this.onJudge({ lane: n.lane, judge, err, combo: this.combo, note: n, gain });
    void t;
  }

  /** Dotrzymany hold: trochę życia i sygnał dla efektów. */
  private holdBonus(n: NoteState) {
    this.addHealth(0.018);
    this.onHoldEnd(n.lane, true, n);
  }

  press(lane: number, t: number) {
    if (this.failed || this.finished) return;
    this.held[lane] = true;
    const previous = this.lastTap[lane];
    this.lastTap[lane] = t;
    if (!this.nextNote(lane)) return this.ghost(lane, t, previous);
    // sądzimy NAJBLIŻSZĄ nutę w oknie, nie pierwszą nierozliczoną
    const arr = this.byLane[lane];
    const win = WINDOWS.good * this.ws;
    let best = -1;
    let bestA = win;
    for (let i = this.head[lane]; i < arr.length; i++) {
      const c = arr[i];
      if (c.holding) return;
      if (c.done) continue;
      if (c.t - t > win) break;
      const d = Math.abs(t - c.t);
      if (d <= bestA) {
        best = i;
        bestA = d;
      }
    }
    if (best < 0) return this.ghost(lane, t, previous);
    // starsze, pominięte nuty to miss
    for (let i = this.head[lane]; i < best; i++) {
      const old = arr[i];
      if (old.done) continue;
      old.done = true;
      this.award(old, 'miss', t - old.t, t);
      if (this.failed) return;
    }
    this.judge(arr[best], t);
  }

  private judge(n: NoteState, t: number) {
    const err = t - n.t;
    const a = Math.abs(err);
    const judge: Judge = a <= WINDOWS.perfect * this.ws ? 'perfect' : a <= WINDOWS.great * this.ws ? 'great' : 'good';
    if (n.len > 0) {
      n.holding = true; // note stays "open" until the hold ends
      n.judge = judge;
      this.award(n, judge, err, t);
      n.done = false;
    } else {
      n.done = true;
      this.award(n, judge, err, t);
    }
  }

  /**
   * Kliknięcie, gdy w tym torze nie ma czego trafić: zrywa combo i kosztuje życie, żeby klikanie na
   * oślep nie przechodziło utworów. Wybaczamy drgnięcie palca i stukanie w przerwach bez nut.
   */
  private ghost(lane: number, t: number, previous: number) {
    if (t - previous < 0.07) return;
    if (!this.notes.some((n) => Math.abs(n.t - t) < 1)) return;
    this.ghosts++;
    if (this.combo >= 10) this.onComboBreak(this.combo);
    this.combo = 0;
    this.health = Math.max(0, this.health - 0.03 * this.dmg);
    this.onGhost(lane);
    this.addHealth(0); // sprawdza porażkę (bez „nagłej śmierci” za puste kliknięcie)
  }

  release(lane: number, t: number) {
    this.held[lane] = false;
    for (const n of this.byLane[lane]) this.releaseNote(n, t);
  }

  /** Puszczenie przytrzymania (jeśli ta nuta jest trzymana). */
  releaseNote(n: NoteState, t: number) {
    if (!n.holding || n.holdEnded) return;
    n.holding = false;
    n.holdEnded = true;
    n.done = true;
    if (t >= n.t + n.len - 0.2) {
      this.holdBonus(n);
    } else {
      n.dropped = true;
      this.onHoldEnd(n.lane, false, n);
      if (this.combo >= 10) this.onComboBreak(this.combo);
      this.combo = 0;
      this.addHealth(-0.03 * this.dmg);
    }
  }

  // ---- tryb „Kółka”: gracz wskazuje konkretny cel zamiast toru ----
  /** false = za wcześnie, za późno albo cel już rozliczony. */
  tapNote(n: NoteState, t: number): boolean {
    if (this.failed || this.finished || n.done || n.holding || Math.abs(t - n.t) > WINDOWS.good * this.ws) return false;
    this.lastTap[0] = t;
    this.judge(n, t);
    return true;
  }

  /** Kliknięcie obok celów — kosztuje tyle, co puste kliknięcie w torze. */
  emptyTap(t: number) {
    if (this.failed || this.finished) return;
    const previous = this.lastTap[0];
    this.lastTap[0] = t;
    this.ghost(0, t, previous);
  }

  /** Advance state; `t` is the gameplay time (seconds). */
  update(t: number) {
    if (this.failed || this.finished) return;
    for (let lane = 0; lane < this.lanes; lane++) {
      const arr = this.byLane[lane];
      for (let i = this.head[lane]; i < arr.length; i++) {
        const n = arr[i];
        if (n.done && !n.holding) continue;
        if (n.t > t + 0.3) break;
        if (n.holding) {
          if (t >= n.t + n.len) {
            n.holding = false;
            n.holdEnded = true;
            n.done = true;
            this.holdBonus(n);
          }
          continue;
        }
        if (!n.done && t - n.t > WINDOWS.miss * this.ws) {
          n.done = true;
          this.award(n, 'miss', t - n.t, t);
        }
      }
    }
    const last = this.notes.length ? this.notes[this.notes.length - 1] : null;
    if (!last || (this.judged >= this.totalNotes && this.notes.every((n) => n.done))) this.finished = true;
  }
}
