import { Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import { LANES, MAX_LANES } from '../config';
import { clamp, damp, hexToInt, lerp } from '../core/tween';
import { hasKeyboard, prettyKey, settings, type Quality } from '../core/settings';
import type { Gameplay, Judge, NoteState } from '../game/gameplay';
import type { Theme } from '../songs';
import { LOOKS, type LookId } from '../themes';
import { makeTextures, TILE_PAD, TILE_SLICE, TILE_TEX_W, type Textures } from './textures';

interface Tile {
  root: Container;
  body: NineSliceSprite;
  fill: NineSliceSprite;
  edge: NineSliceSprite;
  /** jasna kreska: gdy dotknie linii = klikaj */
  mark: Sprite;
  stamp: number;
}

interface Burst {
  tile: Tile;
  t: number;
  x: number;
  y: number;
  h: number;
  active: boolean;
}

interface Particle {
  s: Sprite;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  drag: number;
  active: boolean;
}

interface Ring {
  s: Sprite;
  t: number;
  dur: number;
  from: number;
  to: number;
  a: number;
  active: boolean;
}

interface Shard {
  s: Sprite;
  vx: number;
  vy: number;
  vr: number;
  life: number;
  max: number;
  active: boolean;
}

interface Wave {
  s: Sprite;
  x: number;
  t: number;
  power: number;
  active: boolean;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plansza w stylu „piano tiles”: 4 tory, szklane kafelki z neonową krawędzią, linia trafienia. */
export class Playfield {
  /** liczba torów w tej grze */
  private n = LANES;
  container = new Container();
  tex!: Textures;
  laneW = 100;
  left = 0;
  fieldW = 400;
  recY = 0;
  w = 1;
  h = 1;
  pps = 600;
  dirSign = -1;
  /** bazowa wysokość kafelka */
  tileH = 120;
  colors: number[] = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xffffff];
  accent = 0xffffff;
  bpm = 120;
  beatOffset = 0;
  visible_ = true;
  /** faktyczna jakość (ustawia Stage) */
  quality: Quality = 'high';

  private beatLines: Sprite[] = [];
  private shards: Shard[] = [];
  private shardCursor = 0;
  private waves: Wave[] = [];
  private waveCursor = 0;
  private edges: Sprite[] = [];
  private holdFx: { root: Container; glow: Sprite; bars: Sprite[] }[] = [];
  private fire = 0;
  private fireColor = LOOKS.club.fire;
  private shardsOn = true;
  /** siła pierścieni i fal (klasyczna: delikatnie) */
  private punch = 1;
  private fireTarget = 0;
  private intro = 1;
  private sparkAcc = [0, 0, 0, 0, 0, 0];
  private time = 0;
  private reduced = false;

  private laneBg = new Graphics();
  private beatG = new Container();
  private lineG = new Graphics();
  private lineGlow = new Graphics();
  /** narożniki celu w każdym torze */
  private targets: Graphics[] = [];
  private targetFlash = [0, 0, 0, 0, 0, 0];
  private laneLayer = new Container();
  private noteLayer = new Container();
  private holdLayer = new Container();
  private fxLayer = new Container();
  private beams: Sprite[] = [];
  private missBeams: Sprite[] = [];
  private keyLabels: Text[] = [];
  private caps: Graphics[] = [];
  private press = [0, 0, 0, 0, 0, 0];
  private flash = [0, 0, 0, 0, 0, 0];
  private missFlash = [0, 0, 0, 0, 0, 0];
  private pool: Tile[] = [];
  private views = new Map<NoteState, Tile>();
  /** maks. wysokość kafelka (czas do następnego w tym samym torze) */
  private gapAfter = new Map<NoteState, number>();
  private bursts: Burst[] = [];
  private burstCursor = 0;
  private firstIdx = 0;
  /** per tor: pierwsza nuta, która może jeszcze być na ekranie (bez przeglądania całego utworu co klatkę) */
  private laneFrom = [0, 0, 0, 0, 0, 0];
  private frame = 0;
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private partCursor = 0;
  private ringCursor = 0;
  private laneFlash = 0;
  private lastNow = 0;
  private game: Gameplay | null = null;

  init() {
    this.tex = makeTextures();
    this.reduced = reducedMotion();
    const targetLayer = new Container();
    for (let i = 0; i < MAX_LANES; i++) {
      const t = new Graphics();
      targetLayer.addChild(t);
      this.targets.push(t);
    }
    this.container.addChild(this.laneBg, this.beatG, this.laneLayer, this.lineGlow, this.lineG, targetLayer, this.noteLayer, this.holdLayer, this.fxLayer);
    for (let i = 0; i < 40; i++) {
      const s = new Sprite(Texture.WHITE);
      s.visible = false;
      this.beatG.addChild(s);
      this.beatLines.push(s);
    }
    // poświata krawędzi planszy (puls, fire)
    for (let i = 0; i < 2; i++) {
      const e = new Sprite(this.tex.glow);
      e.anchor.set(0.5);
      e.blendMode = 'add';
      e.alpha = 0;
      this.laneLayer.addChild(e);
      this.edges.push(e);
    }
    // energia płynąca w trzymanym kafelku
    for (let i = 0; i < MAX_LANES; i++) {
      const root = new Container();
      const glow = new Sprite(this.tex.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      const bars: Sprite[] = [];
      for (let k = 0; k < 4; k++) {
        const b = new Sprite(this.tex.glow);
        b.anchor.set(0.5);
        b.blendMode = 'add';
        bars.push(b);
        root.addChild(b);
      }
      root.addChild(glow);
      root.visible = false;
      this.holdLayer.addChild(root);
      this.holdFx.push({ root, glow, bars });
    }
    for (let i = 0; i < MAX_LANES; i++) {
      for (const list of [this.beams, this.missBeams]) {
        const beam = new Sprite(this.tex.beam);
        beam.anchor.set(0.5, 1);
        beam.blendMode = 'add';
        beam.alpha = 0;
        this.laneLayer.addChild(beam);
        list.push(beam);
      }
      const cap = new Graphics();
      this.laneLayer.addChild(cap);
      this.caps.push(cap);
      const lab = new Text({ text: '', style: { fontFamily: 'JetBrains Mono, monospace', fontWeight: '700', fontSize: 22, fill: 0xffffff, letterSpacing: 2 } });
      lab.anchor.set(0.5);
      this.laneLayer.addChild(lab);
      this.keyLabels.push(lab);
    }
    for (let i = 0; i < 12; i++) {
      const tile = this.makeTile();
      tile.body.visible = false;
      tile.root.visible = false;
      this.fxLayer.addChild(tile.root);
      this.bursts.push({ tile, t: 0, x: 0, y: 0, h: 0, active: false });
    }
    for (let i = 0; i < 500; i++) {
      const s = new Sprite(this.tex.spark);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.fxLayer.addChild(s);
      this.particles.push({ s, vx: 0, vy: 0, life: 0, max: 1, size: 1, drag: 2, active: false });
    }
    for (let i = 0; i < 160; i++) {
      const s = new Sprite(Texture.WHITE);
      s.anchor.set(0.5);
      s.visible = false;
      this.fxLayer.addChild(s);
      this.shards.push({ s, vx: 0, vy: 0, vr: 0, life: 0, max: 1, active: false });
    }
    for (let i = 0; i < 10; i++) {
      const s = new Sprite(this.tex.glow);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.fxLayer.addChild(s);
      this.waves.push({ s, x: 0, t: 0, power: 1, active: false });
    }
    for (let i = 0; i < 24; i++) {
      const s = new Sprite(this.tex.ring);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.fxLayer.addChild(s);
      this.rings.push({ s, t: 0, dur: 0.4, from: 0.3, to: 1.5, a: 1, active: false });
    }
    this.refreshKeyLabels();
  }

  /** Litera klawisza pod linią trafienia (tylko na komputerze). */
  refreshKeyLabels() {
    const show = hasKeyboard();
    this.keyLabels.forEach((t, i) => {
      const code = this.n === 5 ? settings.keys5[i] : this.n === 6 ? settings.keys6[i] : settings.keys[i]?.[0] || settings.keys[i]?.[1];
      t.text = show ? prettyKey(code || '—') : '';
      t.style.fontSize = Math.round(clamp(this.laneW * 0.22, 14, 30));
    });
    this.positionStatic();
  }

  /** Charakter efektów trafień zależy od motywu. */
  setLook(id: LookId) {
    const l = LOOKS[id];
    this.fireColor = l.fire;
    this.shardsOn = l.fx.shards;
    this.punch = l.fx.shards ? 1 : 0.55;
  }

  setBeat(bpm: number, offset: number) {
    this.bpm = bpm;
    this.beatOffset = offset;
  }

  setTheme(t: Theme) {
    const a = hexToInt(t.a);
    const b = hexToInt(t.b);
    this.colors = [a, b, a, b, a, b];
    this.accent = hexToInt(t.c);
    this.drawLanes();
  }

  layout(w: number, h: number) {
    this.w = w;
    this.h = h;
    // pion (telefon): cała szerokość; poziom/desktop: kolumna na środku
    this.fieldW = Math.round(Math.min(w, h * 0.56 * (1 + (this.n - 4) * 0.15)));
    this.laneW = this.fieldW / this.n;
    this.left = Math.round((w - this.fieldW) / 2);
    this.tileH = h * 0.17;
    this.applyScroll();
    this.drawLanes();
  }

  applyScroll() {
    this.dirSign = settings.downscroll ? -1 : 1;
    this.recY = settings.downscroll ? this.h * 0.77 : this.h * 0.23;
    this.pps = settings.scrollSpeed * this.h * 0.135;
    this.positionStatic();
  }

  laneX(i: number) {
    return this.left + i * this.laneW + this.laneW / 2;
  }

  /** Pointer x -> tor, -1 poza planszą. Wysokość dotknięcia nie ma znaczenia. */
  laneAtX(x: number, _y: number): number {
    const pad = this.laneW * 0.4;
    if (x < this.left - pad || x > this.left + this.fieldW + pad) return -1;
    return clamp(Math.floor((x - this.left) / this.laneW), 0, this.n - 1);
  }

  private positionStatic() {
    for (let i = 0; i < this.n; i++) {
      for (const b of [this.beams[i], this.missBeams[i]]) {
        if (!b) continue;
        b.position.set(this.laneX(i), this.recY);
        b.width = this.laneW;
        b.height = this.h * 0.5;
        b.scale.y = Math.abs(b.scale.y) * (settings.downscroll ? 1 : -1);
      }
      const key = this.keyLabels[i];
      key?.position.set(this.laneX(i), this.recY - this.dirSign * this.tileH * 0.8);
      const cap = this.caps[i];
      if (!cap) continue;
      cap.clear();
      if (!key.text) continue;
      const w = Math.min(this.laneW * 0.72, Math.max(40, key.width + 22));
      const hh = Math.max(34, key.height + 12);
      cap.roundRect(-w / 2, -hh / 2, w, hh, 10).fill({ color: 0xffffff, alpha: 0.09 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.35 });
      cap.position.copyFrom(key.position);
    }
    this.drawLine();
  }

  private drawLine() {
    const y = Math.round(this.recY);
    const g = this.lineG;
    g.clear();
    g.rect(this.left, y - 6, this.fieldW, 12).fill({ color: 0xffffff, alpha: 0.1 });
    g.rect(this.left, y - 2.5, this.fieldW, 5).fill({ color: 0xffffff, alpha: 0.95 });
    this.drawTargets();
    const glow = this.lineGlow;
    glow.clear();
    // miękka strefa trafienia
    const zone = this.tileH * 0.5;
    for (let k = 4; k >= 1; k--) {
      const d = (zone * k) / 4;
      glow.rect(this.left, y - d, this.fieldW, d * 2).fill({ color: this.accent, alpha: 0.035 });
    }
  }

  /** Narożniki w kształcie kafelka: idealny moment to kafelek dokładnie w nich. */
  private drawTargets() {
    const w = this.laneW - Math.max(4, this.laneW * 0.05);
    const hh = this.tileH / 2;
    const c = Math.min(w, this.tileH) * 0.22;
    this.targets.forEach((t, i) => {
      const x = this.laneX(i);
      const y = this.recY;
      t.clear();
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const px = x + (sx * w) / 2;
          const py = y + sy * hh;
          t.moveTo(px - sx * c, py).lineTo(px, py).lineTo(px, py - sy * c);
        }
      }
      t.stroke({ width: 3, color: 0xffffff, alignment: 0.5 });
      t.alpha = 0.3;
    });
  }

  private drawLanes() {
    const g = this.laneBg;
    g.clear();
    const op = settings.laneOpacity;
    // tafla szkła: tło z efektami prześwituje
    g.rect(this.left, -20, this.fieldW, this.h + 40).fill({ color: 0x06060c, alpha: 0.28 + 0.5 * op });
    // poświata torów przy linii, w ich kolorach
    const reach = this.h * 0.2;
    for (let i = 0; i < this.n; i++) {
      for (let k = 1; k <= 5; k++) {
        const hh = (reach * k) / 5;
        // od linii w stronę nadlatujących nut
        g.rect(this.left + i * this.laneW + 2, this.dirSign < 0 ? this.recY - hh : this.recY, this.laneW - 4, hh).fill({ color: this.colors[i], alpha: 0.012 });
      }
    }
    for (let i = 0; i <= this.n; i++) {
      const x = Math.round(this.left + i * this.laneW);
      const edge = i === 0 || i === this.n;
      g.rect(x - (edge ? 1 : 0.5), -20, edge ? 2 : 1, this.h + 40).fill({ color: edge ? this.colors[i === 0 ? 0 : this.n - 1] : 0xffffff, alpha: edge ? 0.55 : 0.13 });
    }
    this.positionStatic();
  }

  bind(game: Gameplay | null) {
    this.game = game;
    this.n = game?.lanes ?? LANES;
    // nadmiarowe elementy torów chowamy
    [this.targets, this.beams, this.missBeams, this.keyLabels, this.caps].forEach((list) => list.forEach((o, i) => (o.visible = i < this.n)));
    this.layout(this.w, this.h);
    this.refreshKeyLabels();
    this.firstIdx = 0;
    this.laneFrom = [0, 0, 0, 0, 0, 0];
    for (const [, v] of this.views) this.release(v);
    this.views.clear();
    this.gapAfter.clear();
    for (const lane of game?.byLane ?? []) {
      for (let i = 0; i + 1 < lane.length; i++) this.gapAfter.set(lane[i], lane[i + 1].t - lane[i].t);
    }
    for (const p of this.particles) {
      p.active = false;
      p.s.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.s.visible = false;
    }
    for (const b of this.bursts) {
      b.active = false;
      b.tile.root.visible = false;
    }
    for (const sh of this.shards) {
      sh.active = false;
      sh.s.visible = false;
    }
    for (const w of this.waves) {
      w.active = false;
      w.s.visible = false;
    }
    for (const h of this.holdFx) h.root.visible = false;
    this.fire = this.fireTarget = 0;
    this.intro = game && !this.reduced ? 0 : 1; // wejście planszy
    this.missFlash.fill(0);
    this.targetFlash.fill(0);
    this.flash.fill(0);
    this.press.fill(0);
  }

  setPressed(lane: number, down: boolean) {
    if (down) this.press[lane] = 1;
  }

  /** Tryb „fire” przy długim combo: rozżarzona linia i krawędzie. */
  setFire(on: boolean) {
    this.fireTarget = on ? 1 : 0;
  }

  /** Wejście w refren: odłamki z całej linii. */
  dropBurst() {
    this.flashLanes(1);
    for (let i = 0; i < this.n; i++) {
      this.burstShards(this.laneX(i), this.colors[i], 1);
      this.spawnWave(this.laneX(i), 1);
    }
  }

  /** Dotrzymany hold. */
  holdDone(lane: number) {
    const x = this.laneX(lane);
    this.flash[lane] = 1;
    this.spawnRing(x, this.recY, this.colors[lane], 1, true);
    this.spawnWave(x, 1);
    this.burstShards(x, this.colors[lane], 1);
  }

  private burstShards(x: number, color: number, power: number) {
    if (this.reduced || !this.shardsOn) return;
    const q = this.quality;
    const n = Math.round((q === 'low' ? 3 : q === 'medium' ? 6 : q === 'high' ? 10 : 14) * power);
    const k = this.laneW / 120;
    for (let i = 0; i < n; i++) {
      const sh = this.shards[this.shardCursor];
      this.shardCursor = (this.shardCursor + 1) % this.shards.length;
      sh.active = true;
      sh.life = sh.max = 0.35 + Math.random() * 0.35;
      // głównie na boki i w stronę „pod linię”, żeby nie zasłaniać nadlatujących kafelków
      const side = Math.random() < 0.5 ? -1 : 1;
      sh.vx = side * (80 + Math.random() * 360) * k * power;
      sh.vy = -this.dirSign * (-120 + Math.random() * 200) * k;
      sh.vr = (Math.random() - 0.5) * 18;
      sh.s.visible = true;
      sh.s.position.set(x + (Math.random() - 0.5) * this.laneW * 0.8, this.recY + (Math.random() - 0.5) * this.tileH * 0.4);
      sh.s.width = (4 + Math.random() * 12) * k;
      sh.s.height = (2 + Math.random() * 6) * k;
      sh.s.rotation = Math.random() * Math.PI;
      sh.s.tint = lerpColor(color, 0xffffff, Math.random() * 0.7);
    }
  }

  private spawnWave(x: number, power: number) {
    if (this.reduced) return;
    const w = this.waves[this.waveCursor];
    this.waveCursor = (this.waveCursor + 1) % this.waves.length;
    w.active = true;
    w.t = 0;
    w.x = x;
    w.power = power;
    w.s.visible = true;
  }

  flashLanes(v = 1) {
    this.laneFlash = Math.max(this.laneFlash, v);
  }

  // ---- kafelki ----
  private slice(texture: Texture) {
    return new NineSliceSprite({ texture, leftWidth: TILE_SLICE, topHeight: TILE_SLICE, rightWidth: TILE_SLICE, bottomHeight: TILE_SLICE });
  }

  private makeTile(): Tile {
    const root = new Container();
    const body = this.slice(this.tex.tileBody);
    const fill = this.slice(this.tex.tileFill);
    const edge = this.slice(this.tex.tileEdge);
    const mark = new Sprite(this.tex.tileMark);
    mark.anchor.set(0.5);
    mark.visible = false;
    root.addChild(body, fill, edge, mark);
    return { root, body, fill, edge, mark, stamp: 0 };
  }

  /** Ustawia kafelek: środek w poziomie `x`, góra `top`, wysokość `h` (bez marginesu na poświatę). */
  private shape(v: Tile, x: number, top: number, h: number, markY?: number) {
    const w = this.laneW - Math.max(4, this.laneW * 0.05);
    const s = w / (TILE_TEX_W - 2 * TILE_PAD);
    const sw = TILE_TEX_W;
    const sh = Math.max(h / s + 2 * TILE_PAD, TILE_SLICE * 2);
    for (const part of [v.body, v.fill, v.edge]) {
      part.width = sw;
      part.height = sh;
    }
    v.root.scale.set(s);
    v.root.position.set(x - (sw * s) / 2, top - TILE_PAD * s);
    v.mark.visible = markY !== undefined;
    if (markY !== undefined) {
      v.mark.position.set(sw / 2, (markY - v.root.position.y) / s);
      // tekstura ma margines na poświatę: pastylka to 280×20 z 320×48
      v.mark.width = (w * 0.68 * (320 / 280)) / s;
      v.mark.height = (Math.max(6, this.laneW * 0.065) * (48 / 20)) / s;
    }
  }

  private acquire(): Tile {
    const v = this.pool.pop() ?? this.makeTile();
    v.root.visible = true;
    this.noteLayer.addChild(v.root);
    return v;
  }

  private release(v: Tile) {
    v.root.visible = false;
    v.root.removeFromParent();
    this.pool.push(v);
  }

  private heightFor(n: NoteState) {
    const gap = this.gapAfter.get(n);
    const max = gap === undefined ? Infinity : gap * this.pps - 6;
    return clamp(Math.min(this.tileH, max - n.len * this.pps), this.tileH * 0.28, this.tileH);
  }

  // ---- efekty ----
  hit(lane: number, judge: Judge, note?: NoteState) {
    if (judge === 'miss') {
      this.missFlash[lane] = 1;
      return;
    }
    const x = this.laneX(lane);
    const col = this.colors[lane];
    const strength = judge === 'perfect' ? 1 : judge === 'great' ? 0.75 : 0.5;
    this.flash[lane] = Math.max(this.flash[lane], strength);
    // kafelek rozbłyska tam, gdzie był w chwili trafienia
    const offset = note ? clamp((note.t - this.lastNow) * this.pps, -this.tileH, this.tileH) : 0;
    const y = this.recY + this.dirSign * offset;
    const b = this.bursts[this.burstCursor];
    this.burstCursor = (this.burstCursor + 1) % this.bursts.length;
    b.active = true;
    b.t = 0;
    b.x = x;
    b.y = y;
    b.h = note ? this.heightFor(note) : this.tileH;
    b.tile.fill.tint = lerpColor(col, 0xffffff, judge === 'perfect' ? 0.55 : 0.2);
    b.tile.edge.tint = lerpColor(col, 0xffffff, 0.4);
    this.spawnRing(x, this.recY, col, strength, judge === 'perfect');
    this.spawnWave(x, strength);
    this.burstShards(x, col, judge === 'perfect' ? 1.2 : strength * 0.7);
    if (judge === 'perfect') this.spawnRing(x, this.recY, 0xffffff, 0.35, true);
    const q = this.quality;
    const n = Math.round((q === 'low' ? 4 : q === 'medium' ? 8 : q === 'high' ? 14 : 22) * (0.5 + strength * 0.6));
    for (let i = 0; i < n; i++) {
      const px = x + (Math.random() - 0.5) * this.laneW * 0.8;
      const sp = (80 + Math.random() * 320) * (0.6 + strength * 0.6) * (this.laneW / 120);
      this.spawn(px, this.recY, (Math.random() - 0.5) * sp, this.dirSign * sp, 0.25 + Math.random() * 0.4, col, 0.25 + Math.random() * 0.45, 2.6);
    }
  }

  holdSpark(lane: number) {
    const x = this.laneX(lane) + (Math.random() - 0.5) * this.laneW * 0.8;
    this.spawn(x, this.recY, (Math.random() - 0.5) * 60, this.dirSign * (60 + Math.random() * 180), 0.28 + Math.random() * 0.25, this.colors[lane], 0.2 + Math.random() * 0.3, 1.5);
  }

  private spawn(x: number, y: number, vx: number, vy: number, life: number, color: number, size: number, drag: number) {
    const p = this.particles[this.partCursor];
    this.partCursor = (this.partCursor + 1) % this.particles.length;
    p.active = true;
    p.vx = vx;
    p.vy = vy;
    p.life = p.max = life;
    p.size = size;
    p.drag = drag;
    p.s.visible = true;
    p.s.position.set(x, y);
    p.s.tint = lerpColor(color, 0xffffff, 0.35);
    p.s.alpha = 1;
    p.s.scale.set(size * (this.laneW / 120));
  }

  private spawnRing(x: number, y: number, color: number, strength: number, perfect: boolean) {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    r.active = true;
    r.t = 0;
    r.dur = 0.34 + strength * 0.12;
    r.from = (this.laneW * 0.4) / 256;
    r.to = (this.laneW * (1.1 + strength * 0.7)) / 256;
    r.a = (0.3 + strength * 0.3) * this.punch;
    r.s.visible = true;
    r.s.position.set(x, y);
    r.s.tint = perfect ? lerpColor(color, 0xffffff, 0.5) : color;
  }

  // ---- klatka ----
  update(dt: number, now: number, fx: { beat: number; bass: number }) {
    this.frame++;
    this.time += dt;
    this.updateTargets(dt, now);
    this.lastNow = now;
    this.fire = damp(this.fire, this.fireTarget, 4, dt);
    this.updateIntro(dt);
    this.updateEdges(fx.beat);
    const g = this.game;
    this.laneFlash = damp(this.laneFlash, 0, 6, dt);
    this.lineG.alpha = 0.7 + fx.beat * 0.3;
    this.lineG.tint = lerpColor(0xffffff, this.fireColor, this.fire);
    this.lineGlow.alpha = 0.7 + fx.beat * 0.8 + this.fire * 0.6;

    for (let i = 0; i < this.n; i++) {
      const held = g ? g.held[i] : false;
      this.press[i] = damp(this.press[i], held ? 0.7 : 0, held ? 18 : 12, dt);
      this.flash[i] = damp(this.flash[i], 0, 7, dt);
      this.missFlash[i] = damp(this.missFlash[i], 0, 5, dt);
      const act = clamp(this.press[i] + this.flash[i] * 0.6, 0, 1);
      const b = this.beams[i];
      b.tint = this.colors[i];
      b.alpha = clamp(this.press[i] * 0.5 + this.flash[i] * 0.45 + this.laneFlash * 0.3, 0, 1);
      const m = this.missBeams[i];
      m.tint = 0xff2a4d;
      m.alpha = this.missFlash[i] * 0.55;
      const kl = this.keyLabels[i];
      kl.tint = lerpColor(0x9a9aa8, this.colors[i], act);
      kl.alpha = 0.75 + act * 0.25;
      const cap = this.caps[i];
      cap.visible = kl.visible && !!kl.text;
      cap.tint = lerpColor(0xffffff, this.colors[i], act);
      cap.alpha = 0.7 + act * 0.3;
      cap.scale.set(1 + act * 0.1);
    }

    // linie rytmu (słabe): pokazują puls — pula sprite'ów, bez przerysowywania geometrii co klatkę
    let used = 0;
    if (g) {
      const spb = 60 / this.bpm;
      const ahead = (this.h * 1.1) / this.pps;
      const k0 = Math.ceil((now - 0.1 - this.beatOffset) / spb);
      for (let k = k0; this.beatOffset + k * spb < now + ahead && used < this.beatLines.length; k++) {
        const l = this.beatLines[used++];
        l.visible = true;
        l.position.set(this.left, this.recY + this.dirSign * (this.beatOffset + k * spb - now) * this.pps - 0.5);
        l.width = this.fieldW;
        l.height = 1;
        l.alpha = ((k % 4) + 4) % 4 === 0 ? 0.14 : 0.05;
      }
    }
    for (let i = used; i < this.beatLines.length; i++) this.beatLines[i].visible = false;

    if (g) this.updateNotes(g, now);
    this.updateHoldFx(g, now, dt);

    for (const sh of this.shards) {
      if (!sh.active) continue;
      sh.life -= dt;
      if (sh.life <= 0) {
        sh.active = false;
        sh.s.visible = false;
        continue;
      }
      sh.vy -= this.dirSign * 900 * (this.laneW / 120) * dt; // grawitacja w stronę linii i dalej
      sh.s.x += sh.vx * dt;
      sh.s.y += sh.vy * dt;
      sh.s.rotation += sh.vr * dt;
      sh.s.alpha = Math.min(1, (sh.life / sh.max) * 1.6);
    }
    for (const w of this.waves) {
      if (!w.active) continue;
      w.t += dt;
      const t = w.t / 0.4;
      if (t >= 1) {
        w.active = false;
        w.s.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - t, 4);
      w.s.position.set(w.x, this.recY);
      w.s.width = this.laneW * (0.8 + e * 3.4 * w.power);
      w.s.height = 26 * (1 - e) + 3;
      w.s.alpha = (1 - t) * (1 - t) * (0.4 + w.power * 0.4) * this.punch;
      w.s.tint = lerpColor(0xffffff, this.fireColor, this.fire);
    }

    for (const b of this.bursts) {
      if (!b.active) continue;
      b.t += dt;
      const t = b.t / 0.26;
      if (t >= 1) {
        b.active = false;
        b.tile.root.visible = false;
        continue;
      }
      // wystrzela i miękko gaśnie
      const grow = 1 + (1 - Math.pow(1 - t, 4)) * 0.16;
      const fade = (1 - t) * (1 - t);
      this.shape(b.tile, b.x, b.y - (b.h * grow) / 2, b.h * grow);
      b.tile.root.visible = true;
      b.tile.root.alpha = fade * 0.75;
      b.tile.fill.alpha = 0.3 * this.punch * fade;
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.s.visible = false;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      const t = p.life / p.max;
      p.s.alpha = t * (2 - t);
      p.s.scale.set(p.size * (this.laneW / 120) * (0.4 + t * 0.6));
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const t = r.t / r.dur;
      if (t >= 1) {
        r.active = false;
        r.s.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - t, 4);
      r.s.scale.set(lerp(r.from, r.to, e));
      r.s.alpha = (1 - t) * (1 - t) * r.a * 0.8;
    }
  }

  /** Płynne wejście planszy: linia rozwija się od środka, tory wjeżdżają. */
  private updateIntro(dt: number) {
    this.intro = Math.min(1, this.intro + dt / 0.9);
    const e = 1 - Math.pow(1 - this.intro, 3);
    const cx = this.left + this.fieldW / 2;
    for (const line of [this.lineG, this.lineGlow]) {
      line.pivot.x = line.position.x = cx;
      line.scale.x = e;
    }
    this.laneBg.alpha = Math.min(1, e * 1.4);
    this.laneBg.y = (1 - e) * -this.h * 0.25;
    for (let i = 0; i < this.n; i++) this.keyLabels[i].visible = this.intro > 0.35 + i * 0.12;
  }

  private updateEdges(beat: number) {
    for (let i = 0; i < 2; i++) {
      const e = this.edges[i];
      e.position.set(this.left + i * this.fieldW, this.recY);
      e.width = this.laneW * (0.5 + this.fire * 0.7 + beat * 0.25);
      e.height = this.h * (1.1 + this.fire * 0.4);
      e.tint = lerpColor(this.colors[i ? this.n - 1 : 0], this.fireColor, this.fire);
      e.alpha = 0.12 + beat * 0.22 + this.fire * (0.4 + 0.15 * Math.sin(this.time * 14 + i * 2));
    }
  }

  private updateHoldFx(g: Gameplay | null, now: number, dt: number) {
    for (let lane = 0; lane < this.n; lane++) {
      const h = this.holdFx[lane];
      let note: NoteState | undefined;
      if (g) {
        for (const n of this.upcoming(g, lane, now)) {
          if (n.holding) {
            note = n;
            break;
          }
          if (n.t > now + 0.3) break;
        }
      }
      h.root.visible = !!note;
      if (!note) continue;
      const x = this.laneX(lane);
      const col = this.colors[lane];
      const len = Math.max(0, (note.t + note.len - now) * this.pps);
      h.glow.position.set(x, this.recY);
      h.glow.width = h.glow.height = this.laneW * (1.7 + Math.sin(this.time * 22) * 0.12);
      h.glow.tint = col;
      h.glow.alpha = 0.75;
      // pasy energii płyną od linii w górę kafelka
      h.bars.forEach((b, k) => {
        const f = (this.time * 1.6 + k / 4) % 1;
        b.position.set(x, this.recY + this.dirSign * f * len);
        b.width = this.laneW * 0.95;
        b.height = this.laneW * 0.28;
        b.tint = lerpColor(col, 0xffffff, 0.5);
        b.alpha = len > 4 ? (1 - f) * 0.8 : 0;
      });
      // iskry zależne od czasu, nie od liczby klatek
      this.sparkAcc[lane] += dt * (this.quality === 'low' ? 14 : 36);
      while (this.sparkAcc[lane] >= 1) {
        this.sparkAcc[lane] -= 1;
        this.holdSpark(lane);
      }
    }
  }

  private *upcoming(g: Gameplay, lane: number, now: number) {
    const arr = g.byLane[lane];
    let i = this.laneFrom[lane];
    while (i < arr.length && !arr[i].holding && arr[i].t + arr[i].len < now - 1) i++;
    this.laneFrom[lane] = i;
    for (; i < arr.length; i++) yield arr[i];
  }

  private updateTargets(dt: number, now: number) {
    const g = this.game;
    for (let lane = 0; lane < this.n; lane++) {
      let approach = 0;
      for (const n of g ? this.upcoming(g, lane, now) : []) {
        if (n.t > this.lastNow && n.t <= now && now - this.lastNow < 0.25) this.targetFlash[lane] = 1;
        if (n.t < now) continue;
        approach = clamp(1 - ((n.t - now) * this.pps) / (this.tileH * 2.5), 0, 1);
        break;
      }
      this.targetFlash[lane] = damp(this.targetFlash[lane], 0, 12, dt);
      const t = this.targets[lane];
      const f = this.targetFlash[lane];
      t.alpha = clamp((0.28 + approach * 0.55 + f) * this.intro, 0, 1);
      t.tint = lerpColor(lerpColor(0xffffff, this.colors[lane], approach), 0xffffff, f);
    }
  }

  private updateNotes(g: Gameplay, now: number) {
    const notes = g.notes;
    const horizon = (this.h * 1.2) / this.pps;
    while (this.firstIdx < notes.length) {
      const n = notes[this.firstIdx];
      if (!n.holding && now > n.t + n.len + 0.8) this.firstIdx++;
      else break;
    }
    for (let i = this.firstIdx; i < notes.length; i++) {
      const n = notes[i];
      if (n.t - now > horizon) break;
      // trafione krótkie kafelki i dokończone holdy znikają (zostaje rozbłysk)
      const gone = n.done && !n.holding && n.judge !== 'miss' && !n.dropped;
      if (gone) continue;
      let v = this.views.get(n);
      if (!v) {
        v = this.acquire();
        this.views.set(n, v);
      }
      v.stamp = this.frame;
      this.positionNote(v, n, now);
    }
    for (const [n, v] of this.views) {
      if (v.stamp !== this.frame) {
        this.release(v);
        this.views.delete(n);
      }
    }
  }

  private positionNote(v: Tile, n: NoteState, now: number) {
    const col = this.colors[n.lane];
    const base = this.heightFor(n);
    const headY = n.holding ? this.recY : this.recY + this.dirSign * (n.t - now) * this.pps;
    const endY = this.recY + this.dirSign * (n.t + n.len - now) * this.pps;
    const tailY = n.len > 0 ? endY : headY;
    const top = Math.min(headY, tailY) - base / 2;
    const height = Math.abs(tailY - headY) + base;
    this.shape(v, this.laneX(n.lane), top, height, headY);

    const missed = n.judge === 'miss' || n.dropped;
    // blisko linii kafelek się rozjaśnia — sygnał „teraz”
    const near = clamp(1 - Math.abs(headY - this.recY) / (this.tileH * 1.2), 0, 1);
    v.edge.tint = missed ? 0xff2a4d : lerpColor(col, 0xffffff, near * 0.35);
    v.fill.tint = missed ? 0xff2a4d : col;
    v.fill.alpha = missed ? 0.25 : n.holding ? 0.8 + Math.sin(now * 28) * 0.1 : n.len > 0 ? 0.46 : 0.5 + near * 0.28;
    v.root.alpha = missed ? 0.4 * clamp(1 - (now - n.t - 0.3) / 0.5, 0, 1) : 1;
    v.mark.tint = missed ? 0xff2a4d : 0xffffff;
    // kafelek wyłania się zza krawędzi ekranu zamiast pojawiać się nagle
    const fromEdge = this.dirSign < 0 ? headY : this.h - headY;
    if (!n.holding && !missed) v.root.alpha *= clamp((fromEdge + base * 0.5) / (this.h * 0.16), 0, 1);
    if (this.game?.mods.hidden && !n.holding && !missed) {
      const dist = (n.t - now) * this.pps;
      v.root.alpha = clamp((dist - this.tileH * 0.9) / (this.tileH * 1.4), 0, 1);
    }
  }
}

function lerpColor(a: number, b: number, t: number) {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return ((ar + (br - ar) * t) << 16) | ((ag + (bg - ag) * t) << 8) | (ab + (bb - ab) * t) | 0;
}
export { lerpColor };
