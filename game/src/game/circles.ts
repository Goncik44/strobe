import type { Onset } from '../analysis/onsets';
// Tryb „Kółka”: które nuty z beatmapy stają się celami i gdzie leżą.
import type { Difficulty } from '../config';
import { rng } from '../core/tween';
import { fillGaps, fitsDensity, notesFor, pulseNotes, type Chart, type Note } from '../songs';

export interface Spot {
  /** pozycja 0..1 w polu gry */
  x: number;
  y: number;
  /** numer w serii 1..4 */
  nr: number;
  /** która to seria (kolor) */
  series: number;
}

/** najwyższe `d` z beatmapy i najmniejszy odstęp (s) między celami */
const MAX_D = [1, 2, 3, 3, 3];
const GAP = [0.55, 0.3, 0.21, 0.17, 0.15];
/** najwięcej celów w dowolnych 2 sekundach */
const PEAK = [3, 5, 6, 10, 12];

/** Rzadziej niż w kaflach: rękę trzeba przenieść. Ważniejsze nuty (niższe `d`) mają pierwszeństwo. */
export function circleNotes(chart: Chart, diff: Difficulty, onsets: Onset[] = []): Note[] {
  if (diff === 5) return notesFor(chart, 5, onsets); // ten sam strumień co w kaflach
  // EASY: co drugie uderzenie, NORMAL: 3 z 4, HARD: każde
  if (chart.pulse && diff <= 2) return pulseNotes(chart.pulse, [(i: number) => i % 2 === 0, (i: number) => i % 4 !== 1, () => true][diff], diff === 1 ? chart.extra : []);
  return pickNotes(chart, diff, onsets);
}

/** Wybór nut z odstępami i limitem gęstości. */
function pickNotes(chart: Chart, diff: Difficulty, onsets: Onset[]): Note[] {
  const picked: Note[] = [];
  const times: number[] = [];
  const gap = GAP[diff];
  const pool = chart.notes.filter((x) => x.d <= MAX_D[diff]).sort((a, b) => a.t - b.t);
  // w kółkach nigdy dwóch naraz (jedna ręka); DEMON dostaje dodatkowe cele w przerwach
  for (const n of (diff < 3 ? pool : fillGaps(pool, onsets, diff)).sort((a, b) => a.d - b.d || a.t - b.t)) {
    const end = n.t + (n.len ?? 0);
    if (picked.some((m) => n.t < m.t + (m.len ?? 0) + gap && m.t < end + gap)) continue;
    if (fitsDensity(times, n.t, PEAK[diff])) picked.push(n);
  }
  return picked.sort((a, b) => a.t - b.t);
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** o tyle szersze niż w kaflach są okna czasowe (rękę trzeba dopiero przenieść) */
export const CIRCLE_LENIENCY = 1.35;

/**
 * Układ „bujany”: kolejne cele leżą na huśtawce w tempie utworu (lewo–prawo na uderzenie, ósemki
 * przechodzą przez środek), więc ręka kołysze się razem z muzyką. Co 16 kroków figura się zmienia:
 * wahadło, ósemka, koło.
 */
export function swaySpots(notes: { t: number }[], beat: number, swing: number): Spot[] {
  let phase = 0;
  let prev: number | null = null;
  return notes.map((n, i) => {
    // krok o pół albo całe uderzenie: dłuższa przerwa to nadal jedno przechylenie
    if (prev !== null) phase += clamp(Math.round(((n.t - prev) / beat) * 2) / 2, 0.5, 1);
    prev = n.t;
    const figure = Math.floor(phase / 16) % 3;
    const wide = swing * (1 + 0.2 * Math.sin((phase * Math.PI) / 6));
    // wolne dryfowanie w pionie, żeby co drugi cel nie lądował dokładnie w tym samym miejscu
    const drift = Math.cos((phase * Math.PI) / 3.1);
    let x: number;
    let y: number;
    if (figure === 0) {
      x = wide * Math.cos(Math.PI * phase);
      y = 0.55 - 0.11 * Math.cos(2 * Math.PI * phase) + 0.2 * drift;
    } else if (figure === 1) {
      x = (wide + 0.07) * Math.cos((Math.PI * phase) / 2);
      y = 0.5 + 0.24 * Math.sin(Math.PI * phase) + 0.14 * drift;
    } else {
      x = wide * Math.cos((Math.PI * phase) / 2);
      y = 0.5 + 0.3 * Math.sin((Math.PI * phase) / 2) + 0.07 * drift;
    }
    return { x: clamp(0.5 + x, 0.02, 0.98), y: clamp(y, 0.04, 0.96), nr: (i % 4) + 1, series: Math.floor(i / 4) };
  });
}

/** Układ celów: zawsze ten sam dla tych samych nut, kolejne blisko siebie i nie jeden na drugim. */
export function layoutSpots(notes: { t: number; len?: number }[], seed = 4211): Spot[] {
  const rand = rng(seed);
  const out: Spot[] = [];
  let x = 0.5;
  let y = 0.6;
  let angle = rand() * Math.PI * 2;
  let nr = 0;
  let series = -1;
  let prevEnd = -10;
  for (const n of notes) {
    const gap = n.t - prevEnd;
    const fresh = gap > 1.2;
    nr = fresh || nr >= 4 ? 1 : nr + 1;
    if (nr === 1) series++;
    const dist = clamp(0.24 + gap * 0.2, 0.27, 0.46);
    let best = { x: 0.5, y: 0.5, a: angle, score: -1 };
    for (let k = 0; k < 16; k++) {
      // najpierw łagodny skręt, a gdy się nie mieści — dowolny kierunek
      const a = angle + (rand() - 0.5) * (k < 6 && !fresh ? 1.7 : Math.PI * 2);
      const nx = x + Math.cos(a) * dist;
      const ny = y + Math.sin(a) * dist * 0.8;
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) continue;
      const near = Math.min(1, ...out.slice(-3).map((s) => Math.hypot(s.x - nx, (s.y - ny) * 1.3)));
      if (near > best.score) best = { x: nx, y: ny, a, score: near };
      if (near >= 0.26) break;
    }
    x = best.x;
    y = best.y;
    angle = best.a;
    out.push({ x, y, nr, series });
    prevEnd = n.t + (n.len ?? 0);
  }
  return out;
}
