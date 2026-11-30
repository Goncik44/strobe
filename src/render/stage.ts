import { Application, Container, Filter, GlProgram, Rectangle, Sprite, Texture } from 'pixi.js';
import { AdvancedBloomFilter } from 'pixi-filters';
import { settings, type Quality } from '../core/settings';
import { Spring, clamp, damp, hexToRgb } from '../core/tween';
import type { Theme } from '../songs';
import { LOOKS, type LookFx, type LookId } from '../themes';
import { CircleField } from './circles';
import { Playfield } from './playfield';
import { backgroundFragment, filterVertex, postFragment } from './shaders';

export interface Fx {
  bass: number;
  mid: number;
  high: number;
  beat: number;
  intensity: number;
  flash: number;
  drop: number;
  glitch: number;
}

export const MENU_THEME: Theme = LOOKS.menu.theme;

const f32 = (n: number) => new Float32Array(n);

export class Stage {
  app!: Application;
  scene = new Container();
  camera = new Container();
  playfield = new Playfield();
  circles = new CircleField();
  /** która plansza jest w grze */
  field: 'tiles' | 'circles' = 'tiles';
  fx: Fx = { bass: 0, mid: 0, high: 0, beat: 0, intensity: 0.4, flash: 0, drop: 0, glitch: 0 };
  w = 1;
  h = 1;

  private bg!: Sprite;
  private dim!: Sprite;
  private bgFilter!: Filter;
  private postFilter!: Filter;
  private bloom: AdvancedBloomFilter | null = null;
  private time = 0;
  private seed = Math.random() * 100;
  private pan = { x: 0, y: 0 };

  // smoothed theme state
  private cur = { cols: f32(9), mix: f32(4), smoke: 0.5 };
  private tgt = { cols: f32(9), mix: f32(4), smoke: 0.5 };
  private intensityTarget = 0.4;

  // sceneria: wagi płynnie przechodzą do wybranej; siła efektów zależy od motywu
  look: LookId = 'menu';
  private sceneW = { menu: 1, rap: 0, club: 0, pop: 0, classic: 0 };
  private lookFx: LookFx = { ...LOOKS.menu.fx };

  // mocniej tłumione: uderzenie wraca płynnie, bez drgania
  private zoom = new Spring(0, 0, 180, 22);
  private rot = new Spring(0, 0, 90, 15);
  private sx = new Spring(0, 0, 320, 28);
  private sy = new Spring(0, 0, 320, 28);
  private shakeAmt = 0;
  playfieldAlpha = 0;
  private playfieldAlphaTarget = 0;
  private fpsAvg = 60;
  fpsEl: HTMLElement | null = null;

  async init(host: HTMLElement) {
    this.app = new Application();
    await this.app.init({
      resizeTo: host, // nie window: na iOS ze skrótu scena bywa wyższa niż okno (viewport.ts)
      // telefon: bez antyaliasingu — przy gęstych ekranach go nie widać, a kosztuje klatki
      antialias: !matchMedia('(pointer: coarse)').matches,
      backgroundColor: 0x050507,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      powerPreference: 'high-performance',
    });
    host.appendChild(this.app.canvas);

    this.bgFilter = new Filter({
      glProgram: GlProgram.from({ vertex: filterVertex, fragment: backgroundFragment, name: 'strobe-bg' }),
      resources: {
        u: {
          uTime: { value: 0, type: 'f32' },
          uRes: { value: f32(2), type: 'vec2<f32>' },
          uBass: { value: 0, type: 'f32' },
          uMid: { value: 0, type: 'f32' },
          uHigh: { value: 0, type: 'f32' },
          uBeat: { value: 0, type: 'f32' },
          uIntensity: { value: 0.4, type: 'f32' },
          uColA: { value: f32(3), type: 'vec3<f32>' },
          uColB: { value: f32(3), type: 'vec3<f32>' },
          uColC: { value: f32(3), type: 'vec3<f32>' },
          uMix: { value: f32(4), type: 'vec4<f32>' },
          uSmoke: { value: 0.5, type: 'f32' },
          uFlash: { value: 0, type: 'f32' },
          uDrop: { value: 0, type: 'f32' },
          uSeed: { value: this.seed, type: 'f32' },
          uScene: { value: new Float32Array(4), type: 'vec4<f32>' },
          uMenu: { value: 1, type: 'f32' },
          uPan: { value: f32(2), type: 'vec2<f32>' },
        },
      },
    });

    this.postFilter = new Filter({
      glProgram: GlProgram.from({ vertex: filterVertex, fragment: postFragment, name: 'strobe-post' }),
      resources: {
        u: {
          uTime: { value: 0, type: 'f32' },
          uRes: { value: f32(2), type: 'vec2<f32>' },
          uCA: { value: 0.0006, type: 'f32' },
          uGrain: { value: 0.035, type: 'f32' },
          uVig: { value: 0.5, type: 'f32' },
          uScan: { value: 0.12, type: 'f32' },
          uWarp: { value: 0, type: 'f32' },
          uGlitch: { value: 0, type: 'f32' },
        },
      },
    });

    this.bg = new Sprite(Texture.WHITE);
    this.bg.filters = [this.bgFilter];
    this.dim = new Sprite(Texture.WHITE);
    this.dim.tint = 0x000000;
    this.playfield.init();
    this.circles.init(this.playfield.tex);
    this.circles.container.visible = false;
    this.camera.addChild(this.playfield.container, this.circles.container);
    this.scene.addChild(this.bg, this.dim, this.camera);
    this.app.stage.addChild(this.scene);
    this.camera.alpha = 0;
    this.playfield.container.visible = false;

    this.applyQuality(settings.quality);
    this.setTheme(MENU_THEME, true);
    window.addEventListener('resize', () => this.resize());
    // tło płynie za myszą (na dotyku i przy ograniczeniu ruchu stoi)
    if (matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.addEventListener('pointermove', (e) => {
        this.pan.x = (e.clientX / this.w - 0.5) * 2;
        this.pan.y = (e.clientY / this.h - 0.5) * 2;
      }, { passive: true });
    }
    this.resize();
  }

  get canvas() {
    return this.app.canvas;
  }

  private loop = 0;
  private vsync = true;
  /**
   * Włączony: klatki w tempie ekranu (requestAnimationFrame). Wyłączony: tyle, ile sprzęt zdąży.
   * Przeglądarka i tak pokazuje obraz w tempie ekranu — wyłączenie daje tylko świeższą klatkę i większy pobór prądu.
   */
  setVsync(on: boolean) {
    if (on === this.vsync) return;
    this.vsync = on;
    this.refresh = 60;
    const id = ++this.loop; // poprzednia pętla kończy się sama
    const ticker = this.app.ticker;
    if (on) return ticker.start();
    ticker.stop();
    const channel = new MessageChannel();
    const next = () => channel.port2.postMessage(0);
    channel.port1.onmessage = () => {
      if (id !== this.loop) return channel.port1.close();
      if (document.hidden) return void setTimeout(next, 250); // w tle nie mielimy
      const now = performance.now();
      if (now - ticker.lastTime >= 1) ticker.update(now); // nie częściej niż co 1 ms
      next();
    };
    next();
  }

  /** faktycznie używana jakość (może być niższa niż wybrana, gdy auto) */
  quality: Quality = 'high';
  private slowTime = 0;
  /** odświeżanie ekranu zgadnięte z najszybszego tempa klatek (60, 90, 120…) */
  private refresh = 60;

  /** Wołane tylko w trakcie gry: po kilku sekundach poniżej 50 FPS schodzi o poziom (nie zapisuje ustawień). */
  autoQuality(dt: number) {
    if (!settings.autoQuality || document.hidden) return;
    if (this.vsync) this.refresh = Math.max(this.refresh, Math.min(120, this.fpsAvg));
    this.slowTime = this.fpsAvg < this.refresh * 0.8 ? this.slowTime + dt : Math.max(0, this.slowTime - dt * 2);
    if (this.slowTime < 4) return;
    this.slowTime = 0;
    const order: Quality[] = ['low', 'medium', 'high', 'ultra'];
    const i = order.indexOf(this.quality);
    if (i > 0) this.applyQuality(order[i - 1]);
  }

  applyQuality(q: Quality) {
    const dpr = window.devicePixelRatio || 1;
    const res = q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, matchMedia('(pointer: coarse)').matches ? 1.5 : 1.25) : q === 'high' ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
    if (this.app.renderer.resolution !== res) {
      this.app.renderer.resolution = res;
      this.app.renderer.resize(this.app.canvas.parentElement!.clientWidth, this.app.canvas.parentElement!.clientHeight);
    }
    this.bgFilter.resolution = q === 'low' || q === 'medium' ? 0.5 : q === 'high' ? 0.75 : 1;
    this.quality = q;
    this.playfield.quality = q;
    this.circles.quality = q;
    this.slowTime = 0;
    const filters: Filter[] = [];
    if (q === 'high' || q === 'ultra') {
      this.bloom = new AdvancedBloomFilter({
        threshold: q === 'ultra' ? 0.32 : 0.4,
        bloomScale: q === 'ultra' ? 1.0 : 0.8,
        brightness: 1,
        blur: q === 'ultra' ? 9 : 6,
        quality: q === 'ultra' ? 6 : 4,
      });
      filters.push(this.bloom);
    } else {
      this.bloom = null;
    }
    if (q !== 'low') filters.push(this.postFilter);
    this.scene.filters = filters;
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.app.canvas.parentElement!;
    this.w = w;
    this.h = h;
    this.bg.width = this.dim.width = w;
    this.bg.height = this.dim.height = h;
    this.scene.filterArea = new Rectangle(0, 0, w, h);
    this.camera.pivot.set(w / 2, h / 2);
    this.camera.position.set(w / 2, h / 2);
    this.playfield.layout(w, h);
    this.circles.layout(w, h);
    const bu = this.bgFilter.resources.u.uniforms;
    bu.uRes[0] = w;
    bu.uRes[1] = h;
    const pu = this.postFilter.resources.u.uniforms;
    pu.uRes[0] = w;
    pu.uRes[1] = h;
  }

  setTheme(t: Partial<Theme>, instant = false) {
    const write = (arr: Float32Array, off: number, hex?: string) => {
      if (!hex) return;
      const [r, g, b] = hexToRgb(hex);
      arr[off] = r;
      arr[off + 1] = g;
      arr[off + 2] = b;
    };
    write(this.tgt.cols, 0, t.a);
    write(this.tgt.cols, 3, t.b);
    write(this.tgt.cols, 6, t.c);
    if (t.tunnel !== undefined) this.tgt.mix[0] = t.tunnel;
    if (t.beams !== undefined) this.tgt.mix[1] = t.beams;
    if (t.grid !== undefined) this.tgt.mix[2] = t.grid;
    if (t.glitch !== undefined) this.tgt.mix[3] = t.glitch;
    if (t.smoke !== undefined) this.tgt.smoke = t.smoke;
    if (instant) {
      this.cur.cols.set(this.tgt.cols);
      this.cur.mix.set(this.tgt.mix);
      this.cur.smoke = this.tgt.smoke;
    }
  }

  /** Wybiera scenerię i charakter efektów (menu = zorza). */
  setScene(id: LookId, instant = false) {
    this.look = id;
    this.lookFx = LOOKS[id].fx;
    this.playfield.setLook(id);
    if (instant) {
      for (const k of Object.keys(this.sceneW) as LookId[]) this.sceneW[k] = k === id ? 1 : 0;
      this.setTheme(LOOKS[id].theme, true);
    }
  }

  setIntensity(v: number) {
    this.intensityTarget = clamp(v, 0, 1);
  }

  showPlayfield(on: boolean) {
    this.playfieldAlphaTarget = on ? 1 : 0;
    if (on) {
      this.playfield.container.visible = this.field === 'tiles';
      this.circles.container.visible = this.field === 'circles';
    }
  }

  // ---- camera / impact helpers ----
  /** mod FURIA */
  fury = false;
  /** siła efektów sceny; w furii dużo większa, także w spokojnych motywach */
  private get power(): LookFx {
    const f = this.lookFx;
    if (!this.fury || !this.playfieldAlphaTarget) return f;
    const up = (v: number) => Math.max(v, 0.7) * 1.8;
    return { ...f, impact: up(f.impact), shake: up(f.shake), flash: up(f.flash), kick: up(f.kick), glitch: up(f.glitch), aberration: up(f.aberration) * 1.5, bloom: f.bloom * 1.4 };
  }
  /** FURIA: uderzenie sceny na każdy beat; błysk tylko co 4, żeby nie migało częściej niż ~1 raz na sekundę */
  furyBeat(i: number) {
    // w kółkach plansza zostaje w miejscu, inaczej cele uciekałyby spod kursora
    const still = this.field === 'circles';
    this.fx.glitch = Math.min(1, this.fx.glitch + 0.35);
    this.fx.drop = Math.min(1.4, this.fx.drop + 0.3);
    if (i % 4 === 0) {
      this.strobe(0.35);
      if (!still) {
        this.impact(0.5);
        this.playfield.dropBurst();
      }
    } else if (!still) {
      this.kick(1.2);
      this.shake(0.6);
      this.rot.kick((i % 2 ? 1 : -1) * 0.12 * (settings.shake ? 1 : 0));
    }
  }
  kick(amount = 1) {
    this.zoom.kick(0.9 * amount * this.power.kick);
  }
  impact(amount = 1) {
    const f = this.power;
    this.zoom.kick(2.4 * amount * Math.max(f.impact, f.kick * 0.4));
    this.rot.kick((Math.random() - 0.5) * 0.35 * amount * f.impact * f.shake);
    this.fx.drop = Math.min(1.4, this.fx.drop + 0.9 * amount * f.impact);
    this.fx.glitch = Math.min(1, this.fx.glitch + 0.9 * amount * f.glitch);
    this.strobe(0.55 * amount);
    this.shake(1 * amount);
    this.playfield.flashLanes(Math.max(0.25, f.impact));
  }
  shake(a = 1) {
    a *= this.power.shake;
    if (!settings.shake || a <= 0) return;
    this.shakeAmt = Math.min(2, this.shakeAmt + a);
    this.sx.kick((Math.random() - 0.5) * 900 * a);
    this.sy.kick((Math.random() - 0.5) * 900 * a);
  }
  strobe(v = 0.5) {
    if (settings.flash) this.fx.flash = Math.min(1, this.fx.flash + v * this.power.flash);
  }

  update(dt: number, music: { bass: number; mid: number; high: number }, beat: number) {
    this.time += dt;
    const fx = this.fx;
    fx.bass = music.bass;
    fx.mid = music.mid;
    fx.high = music.high;
    fx.beat = beat;
    fx.intensity = damp(fx.intensity, this.intensityTarget, 1.4, dt);
    fx.flash = damp(fx.flash, 0, 7, dt);
    fx.drop = damp(fx.drop, 0, 2.6, dt);
    fx.glitch = damp(fx.glitch, 0, 4.5, dt);

    // theme smoothing (slow: scenery changes subtly with the music)
    const lam = 1.3;
    for (let i = 0; i < 9; i++) this.cur.cols[i] = damp(this.cur.cols[i], this.tgt.cols[i], lam, dt);
    for (let i = 0; i < 4; i++) this.cur.mix[i] = damp(this.cur.mix[i], this.tgt.mix[i], lam, dt);
    this.cur.smoke = damp(this.cur.smoke, this.tgt.smoke, lam, dt);

    const u = this.bgFilter.resources.u.uniforms;
    u.uTime = this.time;
    u.uBass = fx.bass;
    u.uMid = fx.mid;
    u.uHigh = fx.high;
    u.uBeat = fx.beat;
    u.uIntensity = fx.intensity;
    u.uColA.set(this.cur.cols.subarray(0, 3));
    u.uColB.set(this.cur.cols.subarray(3, 6));
    u.uColC.set(this.cur.cols.subarray(6, 9));
    u.uMix.set(this.cur.mix);
    // w trakcie grania obraz jest spokojniejszy, żeby nuty czytało się bez wysiłku (Furia ma być dzika)
    const playing = this.playfieldAlphaTarget === 1 && !this.fury;
    if (playing) (u.uMix as Float32Array)[3] *= 0.35;
    u.uSmoke = this.cur.smoke;
    u.uFlash = fx.flash;
    u.uDrop = fx.drop;
    const w = this.sceneW;
    for (const k of Object.keys(w) as LookId[]) {
      w[k] = damp(w[k], k === this.look ? 1 : 0, 3, dt);
      if (w[k] < 0.004 && k !== this.look) w[k] = 0; // niewidocznej sceny nie liczymy
    }
    const sw = u.uScene as Float32Array;
    sw[0] = w.rap;
    sw[1] = w.club;
    sw[2] = w.pop;
    sw[3] = w.classic;
    u.uMenu = w.menu;
    const pan = u.uPan as Float32Array;
    pan[0] = damp(pan[0], this.pan.x, 3, dt);
    pan[1] = damp(pan[1], this.pan.y, 3, dt);
    const lf = this.power;

    const q = this.quality;
    const pu = this.postFilter.resources.u.uniforms;
    pu.uTime = this.time;
    pu.uCA = (0.0005 + fx.bass * 0.0009 + fx.drop * 0.004 + fx.glitch * 0.003) * (q === 'ultra' ? 1.2 : 1) * lf.aberration;
    pu.uWarp = (fx.beat * 0.025 + fx.drop * 0.08) * lf.impact;
    pu.uGlitch = fx.glitch * 0.8 * lf.glitch;
    pu.uGrain = (0.03 + fx.drop * 0.03) * lf.grain;
    pu.uScan = 0.12 * lf.scanlines;
    if (playing) {
      pu.uCA *= 0.55;
      pu.uGrain *= 0.4;
      pu.uScan *= 0.3;
      pu.uGlitch *= 0.4;
    }
    if (this.bloom) this.bloom.bloomScale = (0.7 + fx.beat * 0.25 + fx.drop * 0.35) * lf.bloom;

    // w kółkach cele leżą na tle, więc przygaszamy je mocniej
    this.dim.alpha = this.playfieldAlphaTarget === 0 ? settings.bgDim : this.field === 'tiles' ? Math.min(0.8, settings.bgDim + (this.fury ? 0 : 0.15)) : Math.max(settings.bgDim, 0.5);

    // camera
    this.zoom.update(dt);
    this.rot.update(dt);
    this.sx.update(dt);
    this.sy.update(dt);
    this.shakeAmt = damp(this.shakeAmt, 0, 6, dt);
    const sc = 1 + this.zoom.x * 0.012 + fx.beat * 0.004 * lf.kick * (this.fury && this.field === 'tiles' ? 3 : 1);
    this.camera.scale.set(sc);
    this.camera.rotation = this.rot.x * 0.5;
    // plansza wjeżdża od dołu przy starcie i tak samo odjeżdża na koniec
    const away = (1 - this.playfieldAlpha) ** 2;
    this.camera.position.set(this.w / 2 + this.sx.x * 0.02, this.h / 2 + this.sy.x * 0.02 + away * 90);

    this.playfieldAlpha = damp(this.playfieldAlpha, this.playfieldAlphaTarget, 5, dt);
    this.camera.alpha = this.playfieldAlpha;
    if (this.playfieldAlpha < 0.01 && this.playfieldAlphaTarget === 0) this.playfield.container.visible = this.circles.container.visible = false;

    // fps
    if (dt > 0) this.fpsAvg = damp(this.fpsAvg, 1 / dt, 3, dt);
    if (this.fpsEl && settings.showFps) this.fpsEl.textContent = `${Math.round(this.fpsAvg)} FPS`;
  }

  render(dt: number, now: number) {
    if (this.field === 'circles') this.circles.update(dt, now, this.fx.beat);
    else this.playfield.update(dt, now, { beat: this.fx.beat, bass: this.fx.bass });
  }
}
