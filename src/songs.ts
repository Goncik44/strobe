import type { Onset } from './analysis/onsets';
import { audio } from './audio/engine';
import { measureShift } from './audio/sync';
import { getLocal, isLocal, listLocal } from './localSongs';
import type { Difficulty } from './config';

export interface Theme {
  /** primary / secondary / tertiary accent colors (hex) */
  a: string;
  b: string;
  c: string;
  /** style mix 0..1 */
  tunnel: number;
  beams: number;
  grid: number;
  glitch: number;
  smoke: number;
  strobe: number;
}

export interface Section {
  t: number;
  name: 'intro' | 'build' | 'drop' | 'break' | 'outro' | 'verse';
  intensity: number;
  /** optional per-section theme overrides (partial) */
  theme?: Partial<Theme>;
}

export interface SongMeta {
  id: string;
  title: string;
  artist: string;
  genre: string;
  /** wersja analizatora, który ułożył nuty */
  analyzer?: number;
  /** pewność wykrytego rytmu 0..1 */
  rhythm?: number;
  /** odcisk początku utworu do wyrównania na innych urządzeniach */
  sync?: number[];
  /** wybrana przy dodawaniu; brak = klubowa */
  category?: 'rap' | 'club' | 'pop' | 'classic';
  bpm: number;
  /** time of the first beat (seconds) */
  offset: number;
  audio: string;
  cover?: string;
  previewStart: number;
  /** difficulty level labels shown in UI, per difficulty */
  levels: [number, number, number, number];
  theme: Theme;
  sections: Section[];
  /** hidden from the list unless debug */
  hidden?: boolean;
}

export interface Note {
  t: number;
  l: 0 | 1 | 2 | 3;
  /** hold length in seconds */
  len?: number;
  /** minimum difficulty on which the note appears */
  d: Difficulty;
}

export interface Chart {
  version: 1;
  notes: Note[];
  /** czasy uderzeń (równy puls) — z niego idą łatwe poziomy */
  pulse?: number[];
  /** utwory o połowie tempa: pojedyncze uderzenia pomiędzy, tylko dla NORMAL */
  extra?: number[];
}

export interface LoadedSong {
  meta: SongMeta;
  chart: Chart;
  buffer: AudioBuffer;
}

const base = import.meta.env.BASE_URL;
const url = (p: string) => `${base}${p}`.replace(/\/\//g, '/').replace(':/', '://');

export async function loadLibrary(): Promise<SongMeta[]> {
  const idx: string[] = await (await fetch(url('songs/index.json'))).json();
  const metas: SongMeta[] = [];
  for (const id of idx) {
    try {
      const m: SongMeta = await (await fetch(url(`songs/${id}/meta.json`))).json();
      m.id = id;
      metas.push(m);
    } catch (e) {
      console.warn('song failed', id, e);
    }
  }
  // utwory z własnych plików (tylko w tej przeglądarce)
  return [...metas, ...(await listLocal())].map((m) => ({ ...m, title: noEmoji(m.title), artist: noEmoji(m.artist) }));
}

/** Tytuły z YouTube bywają z emoji — w grze ich nie pokazujemy. */
export function noEmoji(text: string): string {
  const out = text.replace(/(?![©®™])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}‍️⃣]/gu, '');
  return out.replace(/\s+/g, ' ').trim() || text;
}

export function songAssetUrl(meta: SongMeta, file: string) {
  return url(`songs/${meta.id}/${file}`);
}

const CHART_OVERRIDE = (id: string) => `strobe.chart.${id}`;

export async function loadChart(meta: SongMeta): Promise<Chart> {
  if (isLocal(meta.id)) return structuredClone((await getLocal(meta.id)).chart);
  try {
    const o = localStorage.getItem(CHART_OVERRIDE(meta.id));
    if (o) return JSON.parse(o);
  } catch {
    /* ignore */
  }
  return await (await fetch(songAssetUrl(meta, 'chart.json'))).json();
}

export function saveChartOverride(meta: SongMeta, chart: Chart) {
  localStorage.setItem(CHART_OVERRIDE(meta.id), JSON.stringify(chart));
}
export function clearChartOverride(meta: SongMeta) {
  localStorage.removeItem(CHART_OVERRIDE(meta.id));
}
export function hasChartOverride(meta: SongMeta) {
  try {
    return !!localStorage.getItem(CHART_OVERRIDE(meta.id));
  } catch {
    return false;
  }
}

const bufferCache = new Map<string, AudioBuffer>();
export async function loadBuffer(meta: SongMeta): Promise<AudioBuffer> {
  const hit = bufferCache.get(meta.id);
  if (hit) {
    bufferCache.delete(meta.id);
    bufferCache.set(meta.id, hit); // ostatnio używany na koniec
    return hit;
  }
  let b: AudioBuffer;
  try {
    b = isLocal(meta.id) ? await audio.decode(await (await getLocal(meta.id)).audio.arrayBuffer()) : await audio.load(songAssetUrl(meta, meta.audio));
  } catch (e) {
    // starsze iPhone'y nie dekodują OGG — zapasowy WAV obok
    if (isLocal(meta.id) || !meta.audio.endsWith('.ogg')) throw e;
    b = await audio.load(songAssetUrl(meta, 'audio.wav'));
  }
  bufferCache.set(meta.id, b);
  // zdekodowany utwór to dziesiątki MB — trzymamy najwyżej 3 (ważne na telefonie)
  while (bufferCache.size > 3) bufferCache.delete(bufferCache.keys().next().value!);
  return b;
}

/** Po ponownym imporcie tego samego filmu stary zdekodowany bufor jest nieaktualny. */
export function forgetBuffer(id: string) {
  bufferCache.delete(id);
  deviceShifts.delete(id);
}

const deviceShifts = new Map<string, number>();

/** Przesuwa nuty i siatkę o tyle, o ile TO urządzenie inaczej zdekodowało dźwięk (zwykle 0). */
export function alignToDevice(meta: SongMeta, chart: Chart, buffer: AudioBuffer): { meta: SongMeta; chart: Chart; shift: number } {
  let shift = deviceShifts.get(meta.id);
  if (shift === undefined) {
    shift = measureShift(meta.sync, buffer) ?? 0;
    deviceShifts.set(meta.id, shift);
  }
  if (!shift) return { meta, chart, shift: 0 };
  const d = shift;
  return {
    meta: { ...meta, offset: meta.offset + d },
    chart: { ...chart, notes: chart.notes.map((n) => ({ ...n, t: n.t + d })), pulse: chart.pulse?.map((t) => t + d), extra: chart.extra?.map((t) => t + d) },
    shift: d,
  };
}

export async function loadSong(meta: SongMeta): Promise<LoadedSong> {
  const [chart, buffer] = await Promise.all([loadChart(meta), loadBuffer(meta)]);
  return { meta, chart, buffer };
}

/** Najwięcej nut w dowolnych 2 sekundach: EASY, NORMAL, HARD, INSANE (kafle, bez akordów). */
const TILE_PEAK = [4, 7, 9, 13, 16];

/**
 * Czy można dodać nutę w chwili `t` tak, by w żadnych 2 s nie było ich więcej niż `max`.
 * `times` to posortowane czasy już wybranych; przy zgodzie `t` jest do nich dopisywane.
 */
export function fitsDensity(times: number[], t: number, max: number): boolean {
  let at = times.length;
  while (at > 0 && times[at - 1] > t) at--;
  times.splice(at, 0, t);
  for (let i = Math.max(0, at - max); i <= at && i + max < times.length; i++) {
    if (times[i + max] - times[i] < 2) {
      times.splice(at, 1);
      return false;
    }
  }
  return true;
}

/** Ucina zbyt gęste fragmenty; najpierw zostają ważniejsze nuty (niższe `d`). */
function limitDensity(notes: Note[], max: number): Note[] {
  const times: number[] = [];
  const kept = new Set([...notes].sort((a, b) => a.d - b.d || a.t - b.t).filter((n) => fitsDensity(times, n.t, max)));
  return notes.filter((n) => kept.has(n));
}

/** Najsłabszy dźwięk, na którym INSANE i DEMON mogą dołożyć nutę. */
const FILL_STRENGTH = [0, 0, 0, 1.2, 0.5];

/**
 * Dodatkowe nuty w przerwach — wyłącznie tam, gdzie w nagraniu coś naprawdę uderza (inaczej
 * klikanie „nie pasuje do muzyki”). Bez listy uderzeń nic nie jest dokładane.
 */
export function fillGaps(notes: Note[], onsets: Onset[], diff: Difficulty): Note[] {
  const extra: Note[] = [];
  let j = 0;
  for (let i = 0; i + 1 < notes.length; i++) {
    const a = notes[i];
    const b = notes[i + 1];
    if (a.len) continue;
    while (j < onsets.length && onsets[j].t < a.t + 0.14) j++;
    let best: Onset | null = null;
    for (let k = j; k < onsets.length && onsets[k].t <= b.t - 0.14; k++) {
      if (onsets[k].s >= FILL_STRENGTH[diff] && (!best || onsets[k].s > best.s)) best = onsets[k];
    }
    if (!best) continue;
    const l = [0, 1, 2, 3].filter((x) => x !== a.l && x !== b.l)[i % 2] as Note['l'];
    extra.push({ t: best.t, l, d: 3 });
  }
  return [...notes, ...extra].sort((a, b) => a.t - b.t);
}

/**
 * EASY: nuty d<=1. NORMAL: d<=2. HARD: wszystkie nuty z beatmapy. INSANE: do tego dodatkowe nuty na
 * uderzeniach z nagrania, zawsze po jednej. DEMON: jeszcze gęściej i z akordami (dwa kafelki naraz).
 */
export function notesFor(chart: Chart, diff: Difficulty, onsets: Onset[] = []): Note[] {
  // PSYCHO: ok. 2× gęściej niż INSANE, nigdy dwie naraz
  if (diff === 5) return chart.pulse ? streamNotes(chart.pulse) : doubled(notesFor(chart, 3, onsets));
  // EASY: 3 z każdych 4 uderzeń, NORMAL: każde — nic pomiędzy
  if (chart.pulse && diff <= 1) return pulseNotes(chart.pulse, diff === 0 ? (i) => i % 4 !== 1 : () => true, diff === 1 ? chart.extra : []);
  const free = [0, 0, 0, 0]; // od kiedy tor jest wolny
  const playable = chart.notes
    .filter((n) => n.d <= diff + 1)
    .sort((a, b) => a.t - b.t)
    // dwóch nut na jednym torze naraz (albo w trakcie przytrzymania) nie da się zagrać;
    // poniżej DEMONA w ogóle nigdy dwóch naraz
    .filter((n, i, all) => {
      if (n.t < free[n.l] || (diff < 4 && i > 0 && n.t - all[i - 1].t < 0.03)) return false;
      free[n.l] = n.t + (n.len ?? 0) + 0.08;
      return true;
    });
  const notes = limitDensity(diff < 3 ? playable : fillGaps(playable, onsets, diff), TILE_PEAK[diff]);
  if (diff < 4) return notes;
  const busy = (lane: number, t: number) => notes.some((m) => m.l === lane && t > m.t - 0.15 && t < m.t + (m.len ?? 0) + 0.15);
  const extra: Note[] = [];
  for (const n of notes) {
    if (n.d > 1 || n.len) continue;
    if (notes.some((m) => m !== n && Math.abs(m.t - n.t) < 0.01)) continue;
    const lane = [3 - n.l, (n.l + 2) % 4].find((l) => l !== n.l && !busy(l, n.t));
    if (lane !== undefined) extra.push({ t: n.t, l: lane as Note['l'], d: n.d });
  }
  return [...notes, ...extra].sort((a, b) => a.t - b.t);
}

/** Wzory torów jednego taktu; zmieniają się co 4 takty. */
const LANE_PATTERNS = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 2, 1, 2], [0, 3, 1, 2]] as const;

export function pulseNotes(times: number[], keep: (i: number) => boolean, extra: number[] = []): Note[] {
  let picked = times.flatMap((t, i) => (keep(i) ? [{ t, i }] : []));
  // z dokładkami tory numerujemy od nowa, żeby wzór szedł po kolei
  if (extra.length) picked = [...picked.map((p) => p.t), ...extra].sort((a, b) => a - b).map((t, i) => ({ t, i }));
  return picked.map(({ t, i }) => ({ t, l: LANE_PATTERNS[Math.floor(i / 16) % 4][i % 4], d: 0 as const }));
}

/** Równy strumień szesnastek po uderzeniach; żaden tor dwa razy z rzędu. */
export function streamNotes(beats: number[]): Note[] {
  const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b);
  const usual = gaps[gaps.length >> 1] ?? 0.5;
  // przy połowie tempa puls idzie co dwa uderzenia, więc tnie się go na 8
  const parts = usual > 0.65 ? 8 : 4;
  const step = usual / parts;
  const out: Note[] = [];
  beats.forEach((t, i) => {
    const next = beats[i + 1] ?? t + usual;
    // w cichych przerwach między uderzeniami strumień się urywa
    for (let k = 0; k < parts && t + k * step < next - step / 2; k++) {
      let l: number = LANE_PATTERNS[Math.floor(i / 8) % 4][k % 4];
      if (l === out.at(-1)?.l) l = 3 - l;
      out.push({ t: t + k * step, l: l as Note['l'], d: 0 });
    }
  });
  return out;
}

/** Beatmapy bez pulsu (ręczne): nuta w połowie każdej przerwy między nutami INSANE. */
function doubled(notes: Note[]): Note[] {
  return notes.flatMap((n, i) => {
    const next = notes[i + 1];
    const gap = next ? next.t - n.t : 0;
    if (gap < 0.18 || gap > 1 || n.len) return [n];
    const l = [0, 1, 2, 3].filter((x) => x !== n.l && x !== next.l)[i % 2] as Note['l'];
    return [n, { t: n.t + gap / 2, l, d: 3 as const }];
  });
}

/** Poziomy pokazywane na liście, zgodne z tym, co zwraca notesFor. */
export function levelsFor(levels: SongMeta['levels']): number[] {
  const top = levels[3];
  return [levels[1], levels[2], top, top + 1, top + 4, (top + 1) * 2];
}

export function sectionAt(meta: SongMeta, t: number): { cur: Section; idx: number; next?: Section } {
  const s = meta.sections;
  let idx = 0;
  for (let i = 0; i < s.length; i++) if (t >= s[i].t) idx = i;
  return { cur: s[idx] ?? { t: 0, name: 'intro', intensity: 0.3 }, idx, next: s[idx + 1] };
}
