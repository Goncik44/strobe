// Dokładne wykrywanie ataków (uderzeń) w nagraniu: energia w trzech pasmach co ~3 ms.
// Nuty beatmapy powstają WYŁĄCZNIE z tych chwil, więc zawsze coś w tym momencie słychać.

export interface Onset {
  /** czas ataku w sekundach */
  t: number;
  /** wyrazistość względem otoczenia (>0) */
  s: number;
  /** udział basu i góry w ataku (0..1) */
  lo: number;
  hi: number;
}

const HOP = 128;
/** stała korekta detektora wyznaczona na sygnałach o znanych czasach ataków */
const BIAS = 0.0002;

export function detectOnsets(buf: AudioBuffer): Onset[] {
  const a = buf.getChannelData(0);
  const b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a;
  const sr = buf.sampleRate;
  const n = Math.floor(a.length / HOP);
  const E = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const kl = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  const kh = 1 - Math.exp((-2 * Math.PI * 4000) / sr);
  let l1 = 0;
  let l2 = 0;
  let h = 0;
  for (let f = 0; f < n; f++) {
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < HOP; i++) {
      const x = (a[f * HOP + i] + b[f * HOP + i]) * 0.5;
      l1 += kl * (x - l1);
      l2 += kl * (l1 - l2);
      h += kh * (x - h);
      const hi = x - h;
      const mid = h - l1;
      s0 += l2 * l2;
      s1 += mid * mid;
      s2 += hi * hi;
    }
    E[0][f] = s0;
    E[1][f] = s1;
    E[2][f] = s2;
  }

  // wzrost log-energii w każdym paśmie (wygładzonej ~12 ms)
  const rise = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const weight = [1.3, 1, 0.6];
  for (let k = 0; k < 3; k++) {
    let max = 0;
    for (let f = 0; f < n; f++) if (E[k][f] > max) max = E[k][f];
    const L = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      let s = 0;
      for (let j = Math.max(0, f - 3); j <= f; j++) s += E[k][j];
      L[f] = Math.log(s / 4 + max * 0.002 + 1e-9);
    }
    for (let f = 4; f < n; f++) rise[k][f] = weight[k] * Math.max(0, L[f] - L[f - 4]);
  }
  const O = new Float32Array(n);
  for (let f = 0; f < n; f++) O[f] = rise[0][f] + rise[1][f] + rise[2][f];

  const prefix = new Float64Array(n + 1);
  for (let f = 0; f < n; f++) prefix[f + 1] = prefix[f] + O[f];
  const W = Math.round((0.4 * sr) / HOP);
  const minDist = Math.round((0.045 * sr) / HOP);

  const out: Onset[] = [];
  let lastPeak = -minDist;
  for (let i = 4; i < n - 3; i++) {
    const v = O[i];
    if (!(v >= O[i - 1] && v > O[i + 1] && v >= O[i - 3] && v >= O[i + 3])) continue;
    const lo = Math.max(0, i - W);
    const hiI = Math.min(n, i + W);
    const mean = (prefix[hiI] - prefix[lo]) / (hiI - lo);
    if (v <= mean * 2.1 + 0.45) continue;
    // początek ataku: pierwsza ramka przed szczytem, w której wzrost przekroczył 40% szczytu
    let start = i;
    while (start > i - 7 && start > 0 && O[start - 1] > v * 0.4) start--;
    const t = (start * HOP) / sr + BIAS;
    const tot = rise[0][i] + rise[1][i] + rise[2][i] + 1e-9;
    const o: Onset = { t, s: (v - mean) / (mean + 0.2), lo: rise[0][i] / tot, hi: rise[2][i] / tot };
    if (i - lastPeak < minDist) {
      if (out.length && o.s > out[out.length - 1].s) out[out.length - 1] = o;
      continue;
    }
    lastPeak = i;
    out.push(o);
  }
  return out;
}

/** Tylko uderzenia leżące w rytmie: na beacie albo dokładnie w połowie (±35 ms). */
export function onBeat(onsets: Onset[], bpm: number, offset: number): Onset[] {
  const half = 30 / bpm;
  return onsets.filter((o) => Math.abs(o.t - offset - Math.round((o.t - offset) / half) * half) <= 0.035);
}
