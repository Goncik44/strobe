// Różne urządzenia mogą dekodować M4A/OGG z innym przesunięciem początku (np. iPhone).
// „Odcisk” to czasy wyraźnych ataków z początku utworu, zapisane przy analizie; po wczytaniu
// porównujemy je z tym, co zdekodowało TO urządzenie, i o różnicę przesuwamy nuty.
import { detectOnsets, type Onset } from '../analysis/onsets';

const SECONDS = 30;
const MAX_SHIFT = 0.08;

function head(buf: AudioBuffer): Onset[] {
  const n = Math.min(buf.length ?? buf.getChannelData(0).length, Math.floor(SECONDS * buf.sampleRate));
  const view = {
    sampleRate: buf.sampleRate,
    numberOfChannels: buf.numberOfChannels,
    duration: n / buf.sampleRate,
    getChannelData: (c: number) => buf.getChannelData(c).subarray(0, n),
  } as unknown as AudioBuffer;
  return detectOnsets(view);
}

/** Odcisk do zapisania w meta.json: do 40 najwyraźniejszych ataków (sekundy). */
export function syncPrint(buf: AudioBuffer): number[] {
  return head(buf)
    .filter((o) => o.s > 2 && o.t > 0.2 && o.t < SECONDS - 0.5)
    .sort((a, b) => b.s - a.s)
    .slice(0, 40)
    .map((o) => +o.t.toFixed(4))
    .sort((a, b) => a - b);
}

/**
 * O ile sekund dźwięk na tym urządzeniu jest przesunięty względem odcisku (dodatnie = później).
 * Zwraca null, gdy dopasowanie nie jest pewne — wtedy nic nie ruszamy.
 */
export function measureShift(print: number[] | undefined, buf: AudioBuffer): number | null {
  if (!print || print.length < 6) return null;
  const now = head(buf)
    .filter((o) => o.s > 1)
    .map((o) => o.t)
    .sort((a, b) => a - b);
  if (now.length < 6) return null;
  // histogram różnic: prawdziwe przesunięcie powtarza się dla większości ataków
  const diffs: number[] = [];
  let j = 0;
  for (const r of print) {
    while (j < now.length && now[j] < r - MAX_SHIFT) j++;
    for (let i = j; i < now.length && now[i] <= r + MAX_SHIFT; i++) diffs.push(now[i] - r);
  }
  if (!diffs.length) return null;
  diffs.sort((a, b) => a - b);
  let best = 0;
  let count = 0;
  let lo = 0;
  for (let hi = 0; hi < diffs.length; hi++) {
    while (diffs[hi] - diffs[lo] > 0.008) lo++;
    const n = hi - lo + 1;
    const mid = diffs[(lo + hi) >> 1];
    // przy remisie wolimy mniejsze przesunięcie
    if (n > count || (n === count && Math.abs(mid) < Math.abs(best))) {
      count = n;
      best = mid;
    }
  }
  const matched = print.filter((r) => now.some((t) => Math.abs(t - r - best) <= 0.006)).length;
  if (matched < Math.max(6, print.length * 0.6)) return null;
  return Math.abs(best) < 0.004 ? 0 : +best.toFixed(4);
}
