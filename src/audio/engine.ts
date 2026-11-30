import { settings, onSettings, type HitSound } from '../core/settings';

export interface Bands {
  bass: number;
  mid: number;
  high: number;
  level: number;
}


class AudioEngine {
  ctx!: AudioContext;
  private master!: GainNode;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  private analyser!: AnalyserNode;
  private fft!: Uint8Array<ArrayBuffer>;
  private src: AudioBufferSourceNode | null = null;
  private startCtx = 0;
  private fromPos = 0;
  private pausedAt: number | null = null;
  /** szybkość odtwarzania utworu (mod „tempo”) */
  rate = 1;
  private buffer: AudioBuffer | null = null;
  private previewSrc: AudioBufferSourceNode | null = null;
  private previewGain: GainNode | null = null;
  ready = false;
  playing = false;
  bands: Bands = { bass: 0, mid: 0, high: 0, level: 0 };
  private peak = { bass: 0.3, mid: 0.3, high: 0.3 };
  private noiseBuf!: AudioBuffer;
  private send!: GainNode;

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.55;
    this.fft = new Uint8Array(this.analyser.frequencyBinCount);
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    this.musicGain.connect(this.analyser);
    this.musicGain.connect(this.master);
    this.sfxGain.connect(this.master);
    this.master.connect(limiter);
    limiter.connect(this.ctx.destination);
    // noise buffer for sfx
    const n = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // pogłos (syntetyczny pokój) dla dźwięków interfejsu
    const len = Math.floor(this.ctx.sampleRate * 1.7);
    const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * (0.55 - 0.45 * t); // ciemnieje z czasem
        ch[i] = lp * Math.pow(1 - t, 2.4) * (i < 400 ? i / 400 : 1);
      }
    }
    const conv = this.ctx.createConvolver();
    conv.buffer = ir;
    this.send = this.ctx.createGain();
    this.send.gain.value = 1;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.55;
    this.send.connect(conv).connect(wet).connect(this.sfxGain);
    this.applyVolumes();
    onSettings(() => this.applyVolumes());
    this.muteInBackground();
    this.ready = true;
  }

  /** Po zminimalizowaniu aplikacji albo zmianie karty gra milknie (rozgrywkę pauzuje już main.ts). */
  private muteInBackground() {
    const wake = () => {
      if (!document.hidden && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    };
    document.addEventListener('visibilitychange', () => (document.hidden ? void this.ctx.suspend() : wake()));
    window.addEventListener('pagehide', () => void this.ctx.suspend());
    window.addEventListener('pageshow', wake);
    // iPhone po powrocie czasem wznawia dźwięk dopiero z dotknięcia
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
  }

  async unlock() {
    // iPhone: „ambient” = dźwięk gry, nie odtwarzacz — nie pokazuje się w Dynamic Island ani na ekranie blokady.
    // Cena: przełącznik wyciszenia wycisza też grę („playback” grał mimo niego, ale był widoczny jako muzyka).
    const session = (navigator as any).audioSession;
    if (session) try { session.type = 'ambient'; } catch { /* ignore */ }
    this.init();
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* needs gesture */
      }
    }
  }

  applyVolumes() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.volMaster, t, 0.02);
    this.musicGain.gain.setTargetAtTime(settings.volMusic, t, 0.02);
    this.sfxGain.gain.setTargetAtTime(settings.volSfx, t, 0.02);
  }

  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    this.init();
    return await this.ctx.decodeAudioData(data);
  }

  async load(url: string): Promise<AudioBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`audio ${res.status}: ${url}`);
    return this.decode(await res.arrayBuffer());
  }

  // ---------- song playback ----------
  /** Starts a song. `leadIn` seconds of silence precede position `from`. */
  play(buffer: AudioBuffer, from = 0, leadIn = 0, rate = 1) {
    this.stopPreview();
    this.stop();
    this.buffer = buffer;
    this.rate = rate;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(this.musicGain);
    this.startCtx = this.ctx.currentTime + leadIn;
    this.fromPos = from;
    src.start(this.startCtx, from);
    this.src = src;
    this.pausedAt = null;
    this.playing = true;
  }

  /** Ile sekund zostało do usłyszenia dźwięku (po starcie lub wznowieniu). */
  leadRemaining(): number {
    if (!this.playing || this.pausedAt !== null) return 0;
    return this.startCtx - this.heardNow();
  }

  /** Current song position in seconds (negative during lead-in). */
  time(): number {
    if (this.pausedAt !== null) return this.pausedAt;
    if (!this.playing) return 0;
    return (this.heardNow() - this.startCtx) * this.rate + this.fromPos;
  }

  /**
   * Czas audio (w skali ctx.currentTime), który gracz FAKTYCZNIE słyszy w tej chwili.
   * getOutputTimestamp daje parę (czas audio, czas zegara) dla próbki wychodzącej z głośników,
   * a performance.now() wygładza schodkowy currentTime — nuty nie "drgają" i rytm jest równy.
   */
  heardNow(): number {
    const c = this.ctx;
    try {
      const ts = c.getOutputTimestamp?.();
      if (ts && ts.contextTime && ts.performanceTime) {
        const t = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
        // zabezpieczenie przed dziwnymi wartościami w niektórych przeglądarkach
        if (Math.abs(t - (c.currentTime - (c.outputLatency || 0))) < 0.25) return t;
      }
    } catch { /* fallback poniżej */ }
    return c.currentTime - (c.outputLatency || c.baseLatency || 0);
  }

  pause() {
    if (!this.playing || this.pausedAt !== null) return;
    this.pausedAt = this.time();
    this.src?.stop();
    this.src?.disconnect();
    this.src = null;
  }

  resume(leadIn = 0) {
    if (this.pausedAt === null || !this.buffer) return;
    if (this.ctx.state !== 'running') void this.ctx.resume(); // iOS usypia dźwięk w tle
    const from = Math.max(0, this.pausedAt - 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    src.connect(this.musicGain);
    this.startCtx = this.ctx.currentTime + leadIn;
    this.fromPos = from;
    src.start(this.startCtx, from);
    this.src = src;
    this.pausedAt = null;
  }

  stop() {
    try {
      this.src?.stop();
    } catch {
      /* already stopped */
    }
    this.src?.disconnect();
    this.src = null;
    this.playing = false;
    this.pausedAt = null;
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  /** True when the song finished playing. */
  get ended() {
    return this.playing && this.pausedAt === null && this.buffer !== null && this.time() >= this.buffer.duration + 0.1;
  }

  // ---------- preview ----------
  playPreview(buffer: AudioBuffer, start: number, len = 20) {
    this.stopPreview();
    this.stop();
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.connect(this.musicGain);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(g);
    const t = this.ctx.currentTime;
    g.gain.linearRampToValueAtTime(1, t + 0.8);
    g.gain.setValueAtTime(1, t + len - 1);
    g.gain.linearRampToValueAtTime(0, t + len);
    src.start(t, Math.max(0, Math.min(start, buffer.duration - 1)));
    src.stop(t + len);
    src.onended = () => {
      if (this.previewSrc === src) this.previewSrc = null;
    };
    this.previewSrc = src;
    this.previewGain = g;
  }

  stopPreview(fade = 0.25) {
    if (!this.previewSrc || !this.previewGain) return;
    const t = this.ctx.currentTime;
    const g = this.previewGain;
    const s = this.previewSrc;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + fade);
    try {
      s.stop(t + fade + 0.02);
    } catch {
      /* ignore */
    }
    this.previewSrc = null;
    this.previewGain = null;
  }

  // ---------- analysis ----------
  update(dt: number) {
    if (!this.ready) return;
    this.analyser.getByteFrequencyData(this.fft);
    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    const avg = (lo: number, hi: number) => {
      const a = Math.max(0, Math.floor(lo / hz));
      const b = Math.min(this.fft.length - 1, Math.ceil(hi / hz));
      let s = 0;
      for (let i = a; i <= b; i++) s += this.fft[i];
      return s / (b - a + 1) / 255;
    };
    const raw = { bass: avg(30, 140), mid: avg(160, 2200), high: avg(3500, 12000) };
    (['bass', 'mid', 'high'] as const).forEach((k) => {
      this.peak[k] = Math.max(raw[k], this.peak[k] - dt * 0.05, 0.12);
      const norm = Math.min(1, raw[k] / this.peak[k]);
      const cur = this.bands[k];
      // fast attack, slower release
      this.bands[k] = norm > cur ? cur + (norm - cur) * Math.min(1, dt * 40) : cur + (norm - cur) * Math.min(1, dt * 7);
    });
    this.bands.level = (this.bands.bass * 0.5 + this.bands.mid * 0.3 + this.bands.high * 0.2);
  }

  // ---------- synthesized sfx ----------
  private env(g: GainNode, t: number, a: number, d: number, peak: number) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private tone(freq: number, end: number, type: OscillatorType, dur: number, vol: number, delay = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(end, 20), t + dur);
    this.env(g, t, 0.004, dur, vol);
    o.connect(g).connect(this.sfxGain);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, hp: number, lp: number, delay = 0, sweep = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'highpass';
    f1.frequency.value = hp;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.setValueAtTime(lp, t);
    if (sweep) f2.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = this.ctx.createGain();
    this.env(g, t, 0.006, dur, vol);
    s.connect(f1).connect(f2).connect(g).connect(this.sfxGain);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  /** Miękki "dzwonek": kilka sinusów (nieharmonicznych), szybkie wejście, naturalny zanik, opcjonalny pogłos. */
  private bell(freq: number, dur: number, vol: number, wet = 0.5, delay = 0, partials: [number, number][] = [[1, 1], [2.01, 0.28], [3.97, 0.1]]) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const out = this.ctx.createGain();
    out.gain.value = vol;
    const dry = this.ctx.createGain();
    dry.gain.value = 1 - wet * 0.5;
    const w = this.ctx.createGain();
    w.gain.value = wet;
    out.connect(dry).connect(this.sfxGain);
    out.connect(w).connect(this.send);
    for (const [ratio, amp] of partials) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      const d = dur / (1 + (ratio - 1) * 0.6);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }

  /** Miękkie "puknięcie" (sinus spadający w tonie, bez ostrego ataku). */
  private thump(f0: number, f1: number, dur: number, vol: number, wet = 0.2, delay = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const s = this.ctx.createGain();
    s.gain.value = wet;
    o.connect(lp).connect(g);
    g.connect(this.sfxGain);
    g.connect(s).connect(this.send);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Gładki szum: pasmowy z przesuwanym środkiem i łagodną obwiednią (wejście/wyjście). */
  private air(dur: number, vol: number, from: number, to: number, q = 0.9, wet = 0.5, delay = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const w = this.ctx.createGain();
    w.gain.value = wet;
    s.connect(bp).connect(g);
    g.connect(this.sfxGain);
    g.connect(w).connect(this.send);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  /** Kliknięcie w menu w wybranym brzmieniu; `low` = „wstecz”, ton niżej. */
  private uiClick(low: boolean) {
    const f = low ? 392 : 587.33;
    switch (settings.uiSound) {
      case 'miekki': // ciepłe „pik” z odrobiną pogłosu
        this.bell(f, 0.16, 0.1, 0.28, 0, [[1, 1], [2, 0.14]]);
        this.thump(210, 120, 0.045, 0.07, 0);
        break;
      case 'drewno': // sucha pałeczka
        this.tone(f * 1.7, f * 1.25, 'triangle', 0.03, 0.15);
        this.noise(0.006, 0.07, 1800, 5200);
        break;
      case 'szklo': // jasne i krótkie
        this.bell(f * 2.3, 0.2, 0.055, 0.4, 0, [[1, 1], [2.76, 0.22]]);
        break;
    }
  }

  sfx = {
    // przy najeżdżaniu i zmianie ekranu cisza
    hover: () => {},
    click: () => this.uiClick(false),
    back: () => this.uiClick(true),
    swoosh: () => {},
    hit: (strength = 1, type: HitSound = settings.hitType) => {
      const v = strength * settings.volHit;
      if (v <= 0) return;
      // każde brzmienie: ostry początek (słychać moment) + krótkie „ciało” (czuć uderzenie), podobna głośność
      switch (type) {
        case 'stuk': // drewniany klocek
          this.noise(0.004, 0.12 * v, 2000, 6500);
          this.tone(830, 760, 'triangle', 0.055, 0.34 * v);
          this.tone(2080, 1960, 'sine', 0.022, 0.1 * v);
          break;
        case 'clap': // trzy szybkie „rączki”, ciało i ogon
          this.noise(0.009, 0.46 * v, 1100, 5200);
          this.noise(0.009, 0.4 * v, 1100, 5200, 0.009);
          this.noise(0.012, 0.46 * v, 1100, 5200, 0.018);
          this.noise(0.11, 0.28 * v, 900, 4200, 0.026);
          this.tone(240, 180, 'sine', 0.045, 0.1 * v);
          break;
        case 'hat': // jasny, krótki talerz
          this.noise(0.014, 0.3 * v, 9000, 18000);
          this.noise(0.065, 0.24 * v, 7000, 15000);
          break;
        case 'stopa': // stopa z kliknięciem na wejściu
          this.noise(0.006, 0.16 * v, 2000, 7000);
          this.tone(190, 48, 'sine', 0.17, 0.4 * v);
          this.tone(95, 44, 'sine', 0.14, 0.14 * v);
          break;
        case 'szklo': // kryształ z krótkim pogłosem
          this.noise(0.003, 0.07 * v, 6000, 14000);
          this.bell(1760, 0.34, 0.2 * v, 0.34, 0, [[1, 1], [1.5, 0.32], [2.76, 0.24], [5.4, 0.08]]);
          this.bell(880, 0.12, 0.085 * v, 0.1);
          break;
        default: // klik: jak dobry przełącznik
          this.noise(0.005, 0.17 * v, 3000, 9000);
          this.tone(1560, 930, 'sine', 0.036, 0.24 * v);
          this.tone(200, 110, 'sine', 0.05, 0.2 * v);
      }
    },
    multiplier: (level: number) => {
      const f = 523.25 * Math.pow(2, (level - 2) / 4);
      this.bell(f, 0.5, 0.09, 0.5);
      this.bell(f * 1.5, 0.6, 0.07, 0.6, 0.06);
    },
    miss: () => {
      this.thump(120, 48, 0.2, 0.22, 0.1);
    },
    fail: () => {
      this.bell(196, 1.4, 0.2, 0.8, 0, [[1, 1], [1.5, 0.5], [2, 0.3]]);
      this.bell(146.8, 1.8, 0.2, 0.8, 0.12, [[1, 1], [1.5, 0.5], [2, 0.3]]);
      this.thump(110, 30, 1.0, 0.3, 0.5);
      this.air(1.2, 0.1, 2200, 160, 0.6, 0.8);
    },
    tick: (accent = false, at?: number) => this.bell(accent ? 1760 : 1180, 0.12, accent ? 0.4 : 0.28, 0, at === undefined ? 0 : Math.max(0, at - this.ctx.currentTime), [[1, 1], [2, 0.2]]),
    rank: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.bell(f, 1.2, 0.07, 0.7, i * 0.09));
      this.air(0.7, 0.05, 400, 7000, 0.6, 0.7);
    },
    count: () => {
      this.bell(659.25, 0.3, 0.2, 0.4, 0, [[1, 1], [2, 0.25]]);
      this.thump(160, 70, 0.1, 0.12, 0.1);
    },
    go: () => {
      this.bell(659.25, 0.9, 0.16, 0.6);
      this.bell(987.77, 0.9, 0.14, 0.6, 0.02);
      this.bell(1318.5, 1.0, 0.12, 0.7, 0.04);
      this.thump(120, 45, 0.25, 0.26, 0.3);
      this.air(0.35, 0.1, 1500, 9000, 0.6, 0.6);
    },
  };
}

export const audio = new AudioEngine();
