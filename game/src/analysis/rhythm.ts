// Najpierw rytm: dokładna siatka tempa, a nuty wyłącznie na jej pozycjach i tylko tam, gdzie coś słychać.
import type { Section } from '../songs';
import type { Onset } from './onsets';

export interface Grid {
  bpm: number;
  beat: number;
  /** czas pierwszego uderzenia (>= 0) */
  offset: number;
  /** 0..1 — jak mocno uderzenia skupiają się na siatce */
  confidence: number;
  /** tempo stałe (muzyka z komputera) — nuty dokładnie na siatce */
  steady: boolean;
  /** czas k-tej szesnastki (z lokalną korektą, gdy utwór lekko pływa) */
  at(k: number): number;
}

interface Hit {
  t: number;
  w: number;
}

const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Jak mocno zdarzenia powtarzają się co `period` (0..1) i w jakiej fazie. */
function coherence(list: Hit[], period: number) {
  let x = 0;
  let y = 0;
  let w = 0;
  const k = (2 * Math.PI) / period;
  for (const h of list) {
    x += h.w * Math.cos(k * h.t);
    y += h.w * Math.sin(k * h.t);
    w += h.w;
  }
  return { r: w ? Math.hypot(x, y) / w : 0, phase: mod(Math.atan2(y, x) / k, period) };
}

export function findGrid(onsets: Onset[], dur: number): Grid {
  // bębny prowadzą: stopa najmocniej, werbel mniej, hi-haty prawie wcale
  // Do tempa liczą się tylko WYRAŹNE ataki: wokal i szum „rozwadniają” rytm (zwłaszcza w rapie).
  const strong = onsets.filter((o) => o.s > 3);
  const drums: Hit[] =
    strong.length >= Math.max(80, dur * 0.7)
      ? strong.map((o) => ({ t: o.t, w: Math.min(6, o.s) }))
      : onsets.map((o) => ({ t: o.t, w: Math.min(4, 0.3 + o.s) * (o.lo * 2.2 + Math.max(0, 1 - o.lo - o.hi) + o.hi * 0.15) }));
  const score = (bpm: number) => {
    const b = 60 / bpm;
    const prior = bpm >= 90 && bpm <= 175 ? 1 : 0.9;
    // najwięcej mówi siatka szesnastek: przy złym tempie (np. 5/4 prawdziwego) rozsypuje się
    return (0.25 * coherence(drums, b).r + 0.3 * coherence(drums, b / 2).r + 0.45 * coherence(drums, b / 4).r) * prior;
  };

  // zgrubnie co 0,04 BPM, potem dokładnie co 0,002 wokół najlepszych kandydatów
  const coarse: { bpm: number; s: number }[] = [];
  for (let i = 0; i <= 3000; i++) {
    const bpm = 70 + i * 0.04;
    coarse.push({ bpm, s: score(bpm) });
  }
  coarse.sort((a, b) => b.s - a.s);
  const tops: number[] = [];
  for (const c of coarse) {
    if (tops.every((t) => Math.abs(t - c.bpm) > 0.6)) tops.push(c.bpm);
    if (tops.length >= 5) break;
  }
  let bpm = tops[0] ?? 120;
  let best = -1;
  for (const t of tops) {
    for (let d = -0.05; d <= 0.05; d += 0.002) {
      const s = score(t + d);
      if (s > best) {
        best = s;
        bpm = t + d;
      }
    }
  }
  // muzyka z komputera ma zwykle okrągłe tempo
  const whole = Math.round(bpm);
  if (Math.abs(bpm - whole) < 0.06 && score(whole) >= best * 0.985) bpm = whole;

  const beat = 60 / bpm;
  const half = beat / 2;
  // faza: z siatki ósemek albo (przy rytmach łamanych) szesnastek; uderzeniem jest ta pozycja, na której są akcenty
  const eighth = coherence(drums, half);
  const sixteenth = coherence(drums, beat / 4);
  const base = sixteenth.r > eighth.r * 1.25 ? sixteenth : eighth;
  const step = base === sixteenth ? beat / 4 : half;
  const accent = (phase: number) => {
    let sum = 0;
    for (const o of onsets) {
      const d = mod(o.t - phase + half, beat) - half;
      if (Math.abs(d) < 0.04) sum += Math.min(6, o.s) * (o.lo * o.lo * 2 + (o.s > 3 ? 0.35 : 0));
    }
    return sum;
  };
  let offset = base.phase;
  let top = -1;
  for (let k = 0; k * step < beat - 1e-6; k++) {
    const v = accent(base.phase + k * step);
    if (v > top) {
      top = v;
      offset = base.phase + k * step;
    }
  }
  offset = mod(offset, beat);
  const halfPhase = mod(offset, half);

  // lokalna korekta fazy co 16 uderzeń (utwory z żywym lub lekko pływającym tempem)
  const win = beat * 12;
  const corr: { t: number; d: number }[] = [];
  for (let t0 = 0; t0 < dur; t0 += win / 3) {
    const part = drums.filter((h) => h.t >= t0 && h.t < t0 + win);
    if (part.length < 10) continue;
    const c = coherence(part, half);
    const d = mod(c.phase - halfPhase + half / 2, half) - half / 2;
    if (c.r > 0.35 && Math.abs(d) < 0.07) corr.push({ t: t0 + win / 2, d });
  }
  const smooth = corr.map((c, i) => {
    const v = [corr[i - 1]?.d, c.d, corr[i + 1]?.d].filter((x): x is number => x !== undefined).sort((a, b) => a - b);
    return { t: c.t, d: v[v.length >> 1] };
  });
  // tempo stałe: prawie wszystkie fragmenty zgadzają się z siatką (±14 ms) — wtedy bez korekt
  const off = smooth.map((c) => Math.abs(c.d)).sort((a, b) => a - b);
  const steady = !off.length || off[Math.floor(off.length * 0.85)] < 0.014;
  const shift = (t: number) => {
    if (steady || !smooth.length) return 0;
    if (t <= smooth[0].t) return smooth[0].d;
    for (let i = 1; i < smooth.length; i++) {
      if (t <= smooth[i].t) {
        const a = smooth[i - 1];
        const b = smooth[i];
        return a.d + ((b.d - a.d) * (t - a.t)) / (b.t - a.t);
      }
    }
    return smooth[smooth.length - 1].d;
  };

  const confidence = Math.max(eighth.r, sixteenth.r * 0.9);
  return {
    bpm,
    beat,
    offset,
    confidence,
    steady,
    at(k: number) {
      const t = offset + (k * beat) / 4;
      return t + shift(t);
    },
  };
}

export interface RawNote {
  t: number;
  d: number;
  lane: number;
}

interface Cell {
  val: number;
  kick: number;
  /** czas najmocniejszego ataku na tej pozycji */
  t: number;
  /** brzmi jak perkusja (bas lub szum z góry), nie jak głos */
  drum: boolean;
}

const RATE = [1.0, 1.8, 3.2, 5.4]; // nut na sekundę: EASY, NORMAL, HARD, INSANE

export function buildNotes(onsets: Onset[], grid: Grid, o: { dur: number; classic: boolean; sections: Section[] }): RawNote[] {
  const { dur, classic, sections } = o;
  const { beat } = grid;
  if (grid.confidence < 0.2) return freeNotes(onsets, beat, o);

  const step = beat / 4;
  const tol = Math.min(0.045, step * 0.45);
  const first = Math.ceil((Math.max(0.4, beat) - grid.offset) / step);
  const last = Math.floor((dur - 0.5 - grid.offset) / step);

  // co słychać na każdej szesnastce
  const cells = new Map<number, Cell>();
  let j = 0;
  for (let k = first; k <= last; k++) {
    const t = grid.at(k);
    while (j < onsets.length && onsets[j].t < t - tol) j++;
    for (let i = j; i < onsets.length && onsets[i].t <= t + tol; i++) {
      const x = onsets[i];
      const mid = Math.max(0, 1 - x.lo - x.hi);
      const val = Math.min(9, x.s + 0.3) * (x.lo * 2 + mid * 0.9 + x.hi * 0.7);
      const c = cells.get(k);
      if (!c || val > c.val) cells.set(k, { val, kick: x.lo, t: x.t, drum: x.lo > 0.2 || x.hi > 0.35 });
    }
  }

  // początek taktu: ta ćwierćnuta, na której akcenty są najmocniejsze
  let shift = 0;
  let bestAcc = -1;
  for (const s of [0, 4, 8, 12]) {
    let acc = 0;
    for (const [k, c] of cells) if (mod(k - s, 16) === 0) acc += c.val * (0.5 + c.kick);
    if (acc > bestAcc) {
      bestAcc = acc;
      shift = s;
    }
  }

  const section = (t: number) => sections.reduce((cur, sec) => (t >= sec.t ? sec : cur), sections[0])?.name;
  const kindWeight = (p: number) => (p % 4 === 0 ? 1.35 : p % 2 === 0 ? 1 : 0.6);
  const notes: RawNote[] = [];
  const PHRASE = 8 * 16;
  const laneMemory = new Map<string, number[]>();
  const startBar = Math.floor((first - shift) / PHRASE) * PHRASE + shift;

  for (let p0 = startBar; p0 <= last; p0 += PHRASE) {
    // profil frazy: jak mocne jest każde z 16 miejsc w takcie
    const P = new Array<number>(16).fill(0);
    const K = new Array<number>(16).fill(0);
    let bars = 0;
    for (let b = 0; b < 8; b++) {
      let any = false;
      for (let p = 0; p < 16; p++) {
        const c = cells.get(p0 + b * 16 + p);
        if (!c) continue;
        P[p] += c.val;
        K[p] += c.kick;
        any = true;
      }
      if (any) bars++;
    }
    if (!bars) continue;
    const kick = P.map((v, p) => (v ? K[p] / Math.max(1, bars) : 0));
    for (let p = 0; p < 16; p++) P[p] /= bars;
    const max = Math.max(...P);
    const sec = section(grid.at(p0 + 64));
    const energy = (sec === 'drop' ? 1.15 : sec === 'break' || sec === 'intro' || sec === 'outro' ? 0.8 : 1) * (classic ? 0.6 : 1);

    // wzór taktu: kolejne poziomy dokładają miejsca wg hierarchii rytmu
    const level = new Array<number>(16).fill(4);
    const ranked = (filter: (p: number) => boolean) =>
      [...Array(16).keys()].filter((p) => level[p] === 4 && P[p] > max * 0.14 && filter(p)).sort((a, b) => P[b] * kindWeight(b) - P[a] * kindWeight(a));
    let used = 0;
    const filters: ((p: number) => boolean)[][] = [
      [(p) => p % 4 === 0, (p) => p % 4 === 2],
      [(p) => p % 2 === 0],
      [(p) => p % 2 === 0, () => true],
      [() => true],
    ];
    for (let d = 0; d < 4; d++) {
      const want = Math.min(16, Math.max(1, Math.round(RATE[d] * energy * beat * 4)));
      for (const f of filters[d]) {
        for (const p of ranked(f)) {
          if (used >= want) break;
          level[p] = d;
          used++;
        }
      }
    }
    const picked = [...Array(16).keys()].filter((p) => level[p] < 4);
    if (!picked.length) continue;

    // tory: stopa w środku, reszta po bokach; ten sam wzór frazy = te same tory
    const sig = picked.map((p) => `${p}${kick[p] > 0.4 ? 'k' : ''}`).join('.');
    let lanes = laneMemory.get(sig);
    if (!lanes) {
      lanes = new Array<number>(16).fill(0);
      let inner = 0;
      let outer = 0;
      let prev = -1;
      for (const p of picked) {
        let lane = kick[p] > 0.4 ? [1, 2][inner++ % 2] : [0, 3, 2, 1][outer++ % 4];
        if (lane === prev) lane = (lane + 2) % 4;
        lanes[p] = lane;
        prev = lane;
      }
      laneMemory.set(sig, lanes);
    }

    for (let b = 0; b < 8; b++) {
      for (const p of picked) {
        const k = p0 + b * 16 + p;
        const cell = cells.get(k);
        // cisza albo dźwięk dużo słabszy niż zwykle w tym miejscu taktu (np. sam wokal) = brak nuty
        if (k < first || k > last || !cell || cell.val < P[p] * 0.4) continue;
        if (p % 2 === 1 && !cell.drum) continue; // szesnastki tylko od perkusji
        const mirror = b % 4 === 3; // co czwarty takt lustrzane odbicie figury
        // stałe tempo: dokładne miejsce w rytmie; gdy utwór pływa: chwila samego uderzenia
        const t = !grid.steady && cell.drum ? cell.t : grid.at(k);
        notes.push({ t, d: level[p], lane: mirror ? 3 - lanes[p] : lanes[p] });
      }
    }
  }

  // EASY nie może mieć długich dziur, jeśli na ćwierćnutach coś gra
  const maxGap = beat * (classic ? 6 : 4);
  notes.sort((a, b) => a.t - b.t);
  let prevEasy = notes[0]?.t ?? 0;
  for (const n of notes) {
    if (n.d === 0) prevEasy = n.t;
    else if (n.t - prevEasy >= maxGap && mod(Math.round((n.t - grid.offset) / step), 4) === 0) {
      n.d = 0;
      prevEasy = n.t;
    }
  }
  return notes;
}

/** Gdy rytmu nie da się pewnie ustalić: mniej nut, tylko wyraźna stopa i werbel w chwili ich uderzenia. */
function freeNotes(onsets: Onset[], beat: number, o: { dur: number; classic: boolean }): RawNote[] {
  const strong = onsets.filter((x) => x.t > Math.max(0.4, beat) && x.t < o.dur - 0.5 && (x.lo > 0.45 || (1 - x.lo - x.hi > 0.5 && x.s > 1)));
  const gaps = [0.6, 0.4, 0.26, 0.17].map((g) => (o.classic ? g * 1.5 : g));
  const level = new Map<Onset, number>();
  const taken: number[] = [];
  for (let d = 0; d < 4; d++) {
    for (const x of [...strong].sort((a, b) => b.s * (1 + b.lo) - a.s * (1 + a.lo))) {
      if (level.has(x) || taken.some((t) => Math.abs(t - x.t) < gaps[d])) continue;
      level.set(x, d);
      taken.push(x.t);
    }
  }
  let prev = 1;
  let i = 0;
  return strong
    .filter((x) => level.has(x))
    .map((x) => {
      let lane = x.lo > 0.45 ? [1, 2][i++ % 2] : [0, 3][i++ % 2];
      if (lane === prev) lane = 3 - lane;
      prev = lane;
      return { t: x.t, d: level.get(x)!, lane };
    });
}
