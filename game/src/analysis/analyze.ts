import { beatPhase, halfTime, phaseShift, pulse } from './pulse';
import { noEmoji } from '../songs';
// Automatyczna analiza audio: siatka rytmu -> beatmapa (4 poziomy trudności) + sekcje.
import type { Chart, Note, Section, SongMeta } from '../songs';
import { LOOKS, themeFor, type Category } from '../themes';
import { detectOnsets } from './onsets';
import { buildNotes, findGrid } from './rhythm';
import { syncPrint } from '../audio/sync';

export const ANALYZER_VERSION = 6;
const HOP = 512;

/** Głośność w czasie (do sekcji i przytrzymań). */
function loudness(buf: AudioBuffer) {
  const a = buf.getChannelData(0);
  const b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a;
  const n = Math.floor(a.length / HOP);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * HOP; i < (f + 1) * HOP; i++) {
      const v = (a[i] + b[i]) * 0.5;
      e += v * v;
    }
    rms[f] = Math.sqrt(e / HOP);
  }
  return { rms, fps: buf.sampleRate / HOP };
}

export interface AnalysisResult {
  meta: Omit<SongMeta, 'id'>;
  chart: Chart;
}

export function analyze(buf: AudioBuffer, info: { title: string; artist: string; audio: string; category?: Category }): AnalysisResult {
  const category = info.category ?? 'club';
  const classic = category === 'classic'; // spokojniej: mniej nut, bez dokładania na siłę, długie dźwięki jako przytrzymania
  const fr = loudness(buf);
  const { fps } = fr;
  const dur = buf.duration;
  const onsets = detectOnsets(buf);
  const raw = findGrid(onsets, dur);
  const { bpm, beat } = raw;
  // tempo wychodzi dobrze, ale „która połówka to beat” trzeba rozstrzygać odcinkami
  const path = beatPhase(buf, bpm, raw.offset, onsets);
  const shift = phaseShift(path, bpm, raw.offset);
  const grid = { ...raw, at: (k: number) => { const t = raw.at(k); return t + shift(t); } };
  // siatka pokazywana w grze (linie, puls tła): ta połówka, która przeważa
  const offset = raw.offset + (path.filter(Boolean).length > path.length / 2 ? beat / 2 : 0);

  // --- sekcje wg energii na blokach 8 uderzeń ---
  const blockLen = beat * 8;
  const blocks = Math.max(1, Math.ceil((dur - offset) / blockLen));
  const energy: number[] = [];
  for (let b = 0; b < blocks; b++) {
    const a = Math.floor(((offset + b * blockLen) * fps));
    const z = Math.min(fr.rms.length, Math.floor(((offset + (b + 1) * blockLen) * fps)));
    let s = 0;
    for (let i = a; i < z; i++) s += fr.rms[i];
    energy.push(z > a ? s / (z - a) : 0);
  }
  const emax = Math.max(...energy, 1e-6);
  const en = energy.map((e) => e / emax);
  const names: Section['name'][] = en.map((e, i) => {
    if (i === 0) return 'intro';
    if (i === en.length - 1 && en.length > 3) return 'outro';
    if (e > 0.72) return 'drop';
    if (e < 0.42) return 'break';
    return en[i + 1] !== undefined && en[i + 1] > e + 0.15 ? 'build' : 'verse';
  });
  const intensity: Record<string, number> = { intro: 0.3, verse: 0.5, build: 0.62, drop: 0.95, break: 0.2, outro: 0.25 };
  const sections: Section[] = [];
  names.forEach((name, i) => {
    if (sections.length && sections[sections.length - 1].name === name) return;
    const sec: Section = { t: +Math.max(0, i === 0 ? 0 : offset + i * blockLen).toFixed(3), name, intensity: intensity[name] };
    sections.push(sec);
  });

  const notes: Note[] = buildNotes(onsets, grid, { dur, classic, sections })
    .map((n) => ({ t: +n.t.toFixed(4), l: n.lane as 0 | 1 | 2 | 3, d: n.d as 0 | 1 | 2 | 3 }))
    // w miejscu zmiany połówki dwie pozycje siatki mogą wypaść w tej samej chwili
    .sort((a, b) => a.t - b.t || a.d - b.d)
    .filter((n, i, all) => !i || n.t - all[i - 1].t > 0.05);

  // długa przerwa bez ataków, a muzyka gra dalej -> przytrzymanie zamiast ciszy
  let peak = 0;
  for (const v of fr.rms) if (v > peak) peak = v;
  const loud = peak * (classic ? 0.12 : 0.3);
  notes.forEach((n, i) => {
    const next = notes[i + 1]?.t ?? dur - 0.5;
    const gap = next - n.t;
    if (gap < Math.max(0.9, beat * (classic ? 1.5 : 2.5))) return;
    let sum = 0;
    let c = 0;
    for (let f = Math.floor(n.t * fps); f < Math.min(fr.rms.length, Math.floor((n.t + gap * 0.8) * fps)); f++) {
      sum += fr.rms[f];
      c++;
    }
    if (c && sum / c > loud) n.len = +Math.min(gap - 0.3, beat * 4).toFixed(3);
  });

  const perMin = [0, 1, 2, 3].map((d) => notes.filter((n) => n.d <= d).length / (dur / 60));
  const levels = perMin.map((v) => Math.max(1, Math.min(15, Math.round(v / 22)))) as [number, number, number, number];

  const beats = pulse(buf, bpm, raw.offset, path).filter((t) => t >= Math.max(0.4, beat));
  const felt = halfTime(beats, onsets, bpm);
  // przy połowie tempa NORMAL dostaje co czwarte z pominiętych uderzeń, bo sam puls był za łatwy
  const extra = felt === beats ? [] : beats.filter((t) => !felt.includes(t)).filter((_, i) => i % 4 === 3);
  const round = (t: number) => +t.toFixed(4);

  return {
    meta: {
      title: noEmoji(info.title),
      artist: noEmoji(info.artist || 'YouTube'),
      genre: LOOKS[category].label,
      category,
      bpm: +bpm.toFixed(3),
      offset: +offset.toFixed(4),
      audio: info.audio,
      analyzer: ANALYZER_VERSION,
      rhythm: +grid.confidence.toFixed(3),
      sync: syncPrint(buf),
      previewStart: Math.max(0, Math.round(sections.find((s) => s.name === 'drop')?.t ?? dur * 0.3)),
      levels,
      theme: themeFor(category),
      sections,
    },
    chart: { version: 1, notes, pulse: felt.map(round), extra: extra.map(round) },
  };
}
