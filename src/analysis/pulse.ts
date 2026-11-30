// Która połówka jest uderzeniem (może się zmieniać w trakcie utworu) i równy puls pod łatwe poziomy.
// Sprawdzone na stukaniu do 5 utworów; jeden z nich reguła „widziała” dopiero po przewidywaniu.
import type { Onset } from './onsets';

/** decyzja zapada osobno dla każdych tylu uderzeń; zmiana zdania kosztuje SWITCH, żeby nie skakać */
const WINDOW = 8;
const SWITCH = 1;

/** Dla każdego okna: 0 = beat jak w siatce, 1 = pół uderzenia później. Wskazują stopa i werbel. */
export function beatPhase(buffer: AudioBuffer, bpm: number, offset: number, onsets: Onset[]): number[] {
  const beat = 60 / bpm;
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const k = Math.exp((-2 * Math.PI * 120) / sr);
  const low = new Float32Array(data.length);
  let y = 0;
  let y2 = 0;
  for (let i = 0; i < data.length; i++) {
    y = (1 - k) * data[i] + k * y;
    y2 = (1 - k) * y + k * y2;
    low[i] = y2;
  }
  const energy = (t: number) => {
    const from = Math.max(0, Math.round(t * sr));
    const to = Math.min(data.length, from + Math.round(0.09 * sr));
    let sum = 0;
    for (let i = from; i < to; i++) sum += low[i] * low[i];
    return sum;
  };
  const kick = (t: number) => Math.max(0, energy(t) - energy(t - 0.09));
  const snare = (t: number) => onsets.reduce((max, o) => (Math.abs(o.t - t) > 0.035 ? max : Math.max(max, Math.min(9, o.s) * Math.max(0, 1 - o.lo - o.hi))), 0);

  const win: number[][] = []; // [stopa na beacie, stopa w połówce, werbel na beacie, werbel w połówce]
  for (let i = 0, t = offset; t < buffer.duration - 0.3; i++, t = offset + i * beat) {
    const w = (win[Math.floor(i / WINDOW)] ??= [0, 0, 0, 0]);
    w[0] += kick(t);
    w[1] += kick(t + beat / 2);
    w[2] += snare(t);
    w[3] += snare(t + beat / 2);
  }
  const lean = (a: number, b: number) => (a - b) / (a + b + 1e-9);
  const evidence = win.map((w) => lean(w[0], w[1]) + lean(w[2], w[3]));
  if (!evidence.length) return [0];

  // Viterbi: najlepsza ścieżka przez okna przy koszcie za każdą zmianę
  let score = [evidence[0], -evidence[0]];
  const back: number[][] = [];
  for (const e of evidence.slice(1)) {
    back.push([score[0] >= score[1] - SWITCH ? 0 : 1, score[1] >= score[0] - SWITCH ? 1 : 0]);
    score = [Math.max(score[0], score[1] - SWITCH) + e, Math.max(score[1], score[0] - SWITCH) - e];
  }
  const path = [score[0] >= score[1] ? 0 : 1];
  for (let i = back.length - 1; i >= 0; i--) path.unshift(back[i][path[0]]);
  return path;
}

/** O ile przesunąć moment `t` siatki, żeby trafił w uderzenie. */
export function phaseShift(path: number[], bpm: number, offset: number) {
  const beat = 60 / bpm;
  return (t: number) => (path[Math.max(0, Math.min(path.length - 1, Math.floor((t - offset) / beat / WINDOW + 1e-6)))] * beat) / 2;
}

/** Każde uderzenie w taktach, w których coś gra (co najmniej 1/4 głośności najgłośniejszych). */
export function pulse(buffer: AudioBuffer, bpm: number, offset: number, path: number[] = [0]): number[] {
  const beat = 60 / bpm;
  const shift = phaseShift(path, bpm, offset);
  const beats: number[] = [];
  for (let i = 0, t = offset; t < buffer.duration - 0.3; i++, t = offset + i * beat) beats.push(t + shift(t));
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const rms: number[] = [];
  for (let i = 0; i < beats.length; i += 4) {
    const a = Math.floor(beats[i] * sr);
    const b = Math.min(data.length, Math.floor((beats[i] + 4 * beat) * sr));
    let sum = 0;
    for (let j = a; j < b; j++) sum += data[j] * data[j];
    rms.push(Math.sqrt(sum / Math.max(1, b - a)));
  }
  const loud = [...rms].sort((x, y) => x - y)[Math.floor(rms.length * 0.9)] || 0;
  return beats.filter((_, i) => rms[Math.floor(i / 4)] >= loud * 0.25);
}

/**
 * Trap i podobne: bas i werbel oba wyraźnie mocniejsze co drugie uderzenie, więc czuje się połowę
 * tempa — zostaje wtedy tylko to mocniejsze. Przy stopie na każdym uderzeniu nic się nie zmienia.
 */
export function halfTime(beats: number[], onsets: Onset[], bpm: number): number[] {
  if (bpm < 135 || beats.length < 32) return beats;
  const strength = (parity: number, part: (o: Onset) => number) =>
    beats.reduce((sum, t, i) => (i % 2 !== parity ? sum : sum + onsets.reduce((max, o) => (Math.abs(o.t - t) > 0.04 ? max : Math.max(max, Math.min(9, o.s) * part(o))), 0)), 0);
  for (const p of [0, 1]) {
    const bass = strength(p, (o) => o.lo) > 1.4 * strength(1 - p, (o) => o.lo);
    const snare = strength(p, (o) => Math.max(0, 1 - o.lo - o.hi)) > 1.4 * strength(1 - p, (o) => Math.max(0, 1 - o.lo - o.hi));
    if (bass && snare) return beats.filter((_, i) => i % 2 === p);
  }
  return beats;
}
