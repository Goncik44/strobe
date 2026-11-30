// Generates a synthetic test track (140 BPM, rave-ish) + chart + meta into public/songs/_test.
// Purpose: verify sync, gameplay, effects before real songs are added.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SR = 44100;
const BPM = 140;
const BEAT = 60 / BPM;
const OFFSET = 0.0;
// sections in bars
const plan = [
  ['intro', 4], ['build', 4], ['drop', 8], ['break', 4], ['build', 4], ['drop', 8], ['outro', 4],
];
const totalBars = plan.reduce((a, [, n]) => a + n, 0);
const dur = totalBars * 4 * BEAT + 2;
const N = Math.ceil(dur * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

function add(t0, buf, gain = 1, pan = 0) {
  const s0 = Math.floor(t0 * SR);
  const gl = gain * (1 - Math.max(0, pan));
  const gr = gain * (1 + Math.min(0, pan));
  for (let i = 0; i < buf.length; i++) {
    const k = s0 + i;
    if (k < 0 || k >= N) continue;
    L[k] += buf[i] * gl;
    R[k] += buf[i] * gr;
  }
}

function kick() {
  const n = Math.floor(0.42 * SR);
  const b = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 42 + 140 * Math.exp(-t * 32);
    ph += (2 * Math.PI * f) / SR;
    const env = Math.exp(-t * 7.5);
    b[i] = Math.tanh(Math.sin(ph) * 1.8) * env + (i < 120 ? (Math.random() - 0.5) * 0.4 : 0);
  }
  return b;
}
function hat(open) {
  const n = Math.floor((open ? 0.16 : 0.045) * SR);
  const b = new Float32Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const x = rnd();
    const hp = x - p;
    p = x;
    b[i] = hp * Math.exp(-(i / SR) * (open ? 22 : 90));
  }
  return b;
}
function clap() {
  const n = Math.floor(0.22 * SR);
  const b = new Float32Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const x = rnd();
    const bp = x - p * 0.7;
    p = x;
    const e = (t < 0.012 ? 1 : 0) + (t > 0.012 && t < 0.024 ? 0.8 : 0) + (t > 0.024 ? Math.exp(-(t - 0.024) * 28) : 0);
    b[i] = bp * e * 0.7;
  }
  return b;
}
function bass(freq, len) {
  const n = Math.floor(len * SR);
  const b = new Float32Array(n);
  let lp = 0;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += freq / SR;
    ph -= Math.floor(ph);
    const saw = ph * 2 - 1;
    lp += (saw - lp) * (0.08 + 0.18 * Math.exp(-t * 14));
    b[i] = Math.tanh(lp * 2.2) * Math.min(1, t * 400) * Math.exp(-t * 3.2);
  }
  return b;
}
function stab(freqs, len) {
  const n = Math.floor(len * SR);
  const b = new Float32Array(n);
  for (const f of freqs) {
    for (const det of [-0.012, -0.004, 0.004, 0.012]) {
      let ph = Math.random();
      const inc = (f * (1 + det)) / SR;
      let lp = 0;
      for (let i = 0; i < n; i++) {
        ph += inc;
        ph -= Math.floor(ph);
        const t = i / SR;
        lp += ((ph * 2 - 1) - lp) * (0.25 + 0.5 * Math.exp(-t * 18));
        b[i] += lp * Math.exp(-t * 7) * 0.14;
      }
    }
  }
  return b;
}
function pad(freqs, len) {
  const n = Math.floor(len * SR);
  const b = new Float32Array(n);
  for (const f of freqs) {
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = Math.min(1, t * 3) * Math.min(1, (len - t) * 3);
      b[i] += (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * f * 2.003 * t)) * env * 0.09;
    }
  }
  return b;
}
function riser(len) {
  const n = Math.floor(len * SR);
  const b = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR / len;
    const x = rnd();
    lp += (x - lp) * (0.02 + 0.6 * t * t);
    b[i] = (x - lp) * t * t * 0.7;
  }
  return b;
}

const K = kick();
const H = hat(false);
const HO = hat(true);
const C = clap();
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const chords = [
  [57, 60, 64], // Am
  [55, 59, 62], // G
  [53, 57, 60], // F
  [55, 59, 62], // G
];
const roots = [33, 31, 29, 31];

const notes = [];
const sections = [];
const lanePat = [0, 3, 1, 2, 3, 0, 2, 1];
let laneIdx = 0;
const pushNote = (t, d, len) => {
  const l = lanePat[laneIdx++ % lanePat.length];
  const n = { t: +t.toFixed(4), l, d };
  if (len) n.len = +len.toFixed(4);
  notes.push(n);
};

let bar = 0;
const intens = { intro: 0.3, build: 0.62, drop: 0.95, break: 0.2, outro: 0.25 };
for (const [name, bars] of plan) {
  sections.push({ t: +(bar * 4 * BEAT + OFFSET).toFixed(3), name, intensity: intens[name] });
  for (let bi = 0; bi < bars; bi++, bar++) {
    const t0 = bar * 4 * BEAT + OFFSET;
    const ch = chords[bar % 4];
    const root = roots[bar % 4];
    const isDrop = name === 'drop';
    // drums
    if (name === 'intro' || name === 'drop' || name === 'outro') {
      for (let b = 0; b < 4; b++) {
        add(t0 + b * BEAT, K, 1.0);
        pushNote(t0 + b * BEAT, b % 2 === 0 ? 0 : 1);
      }
      for (let b = 0; b < 4; b++) {
        add(t0 + (b + 0.5) * BEAT, b % 2 ? HO : H, 0.28);
        if (name !== 'intro' || bi >= 2) pushNote(t0 + (b + 0.5) * BEAT, 2);
      }
    }
    if (name === 'build') {
      const dens = bi < 2 ? 0.5 : bi === 2 ? 0.25 : 0.125;
      for (let t = 0; t < 4; t += dens) {
        add(t0 + t * BEAT, C, 0.28 + (bi / bars) * 0.3);
        const d = dens >= 0.5 ? 2 : 3; // przed refrenem nie gęściej niż w refrenie
        if (Math.abs(t % 1) < 1e-6 || dens >= 0.25 || Math.floor(t * 8) % 2 === 0) pushNote(t0 + t * BEAT, Math.abs(t % 1) < 1e-6 ? (t % 2 === 0 ? 0 : 1) : d);
      }
      for (let b = 0; b < 4; b++) add(t0 + b * BEAT, K, 0.6);
      if (bi === 0) add(t0, riser(bars * 4 * BEAT), 0.55);
    }
    if (isDrop) {
      for (let b = 0; b < 4; b++) {
        add(t0 + (b + 0.5) * BEAT, bass(midi(root), BEAT * 0.45), 0.55 );
        if (b % 2 === 1) add(t0 + b * BEAT, C, 0.5);
      }
      for (let s = 0; s < 8; s++) {
        const tt = t0 + s * BEAT * 0.5;
        if ([0, 3, 6].includes(s)) {
          add(tt, stab(ch.map((m) => midi(m + 12)), BEAT * 0.5), 0.8, s % 2 ? 0.3 : -0.3);
          if (s !== 0) pushNote(tt, 2);
        }
      }
      // 16th syncopations (hard / insane)
      for (let b = 0; b < 4; b++) {
        add(t0 + (b + 0.75) * BEAT, H, 0.18);
        pushNote(t0 + (b + 0.75) * BEAT, 2);
        if (b % 2 === 0) pushNote(t0 + (b + 0.25) * BEAT, 3);
        else pushNote(t0 + (b + 0.125) * BEAT, 3);
      }
    }
    if (name === 'break') {
      add(t0, pad(ch.map((m) => midi(m)), 4 * BEAT), 1.0);
      const lane = bi % 2 === 0 ? 1 : 2;
      notes.push({ t: +t0.toFixed(4), l: lane, d: 0, len: +(3 * BEAT).toFixed(4) });
      pushNote(t0 + 3.5 * BEAT, 1);
      if (bi % 2 === 1) pushNote(t0 + 1 * BEAT, 2);
    }
    if (name === 'outro') {
      add(t0, pad(ch.map((m) => midi(m)), 4 * BEAT), 0.5);
    }
  }
}
notes.sort((a, b) => a.t - b.t);

// normalize
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.92 / peak;
const out = Buffer.alloc(44 + N * 4);
out.write('RIFF', 0);
out.writeUInt32LE(36 + N * 4, 4);
out.write('WAVEfmt ', 8);
out.writeUInt32LE(16, 16);
out.writeUInt16LE(1, 20);
out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24);
out.writeUInt32LE(SR * 4, 28);
out.writeUInt16LE(4, 32);
out.writeUInt16LE(16, 34);
out.write('data', 36);
out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(Math.tanh(L[i] * g) * 32767))), 44 + i * 4);
  out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(Math.tanh(R[i] * g) * 32767))), 46 + i * 4);
}

const dir = path.resolve('public/songs/_test');
fs.mkdirSync(dir, { recursive: true });
const wav = path.join(dir, 'audio.wav');
fs.writeFileSync(wav, out);
let audioFile = 'audio.wav';
try {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', '5', path.join(dir, 'audio.ogg')]);
  fs.unlinkSync(wav);
  audioFile = 'audio.ogg';
} catch {
  // bez ffmpeg: istniejący OGG zostaje głównym plikiem, WAV jest zapasem (np. starsze iPhone'y)
  if (fs.existsSync(path.join(dir, 'audio.ogg'))) audioFile = 'audio.ogg';
  console.warn('ffmpeg/libvorbis unavailable, keeping WAV');
}

const meta = {
  title: 'TEST SIGNAL',
  artist: 'STROBE',
  genre: 'rave',
  bpm: BPM,
  offset: OFFSET,
  audio: audioFile,
  previewStart: 24,
  levels: [3, 6, 9, 12],
  theme: { a: '#8a2bff', b: '#14e0ff', c: '#d9d9ff', tunnel: 0.8, beams: 0.5, grid: 0.3, glitch: 0.3, smoke: 0.5, strobe: 0.2 },
  sections: sections.map((s) => ({
    ...s,
    theme:
      s.name === 'drop'
        ? { a: '#ff2a6d', b: '#8a2bff', beams: 0.9, glitch: 0.6 }
        : s.name === 'break'
          ? { a: '#14e0ff', b: '#3b2bff', tunnel: 0.9, beams: 0.15, glitch: 0.1 }
          : undefined,
  })),
};
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
fs.writeFileSync(path.join(dir, 'chart.json'), JSON.stringify({ version: 1, notes }));
// dopisz _test, nie kasując pozostałych (zaimportowanych) utworów
const indexPath = path.resolve('public/songs/index.json');
let index = [];
try {
  index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
} catch {
  /* brak listy */
}
if (!index.includes('_test')) index.unshift('_test');
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
console.log(`demo: ${notes.length} notes, ${dur.toFixed(1)}s, ${audioFile}`);
