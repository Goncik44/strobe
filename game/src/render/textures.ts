import { Texture } from 'pixi.js';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement) {
  const t = Texture.from(c);
  t.source.scaleMode = 'linear';
  t.source.autoGenerateMipmaps = false;
  return t;
}

/** Margines na poświatę wokół kafelka (px tekstury) i szerokość narożnika 9-slice. */
export const TILE_PAD = 20;
export const TILE_SLICE = 48;
/** Szerokość tekstury kafelka (razem z marginesami). */
export const TILE_TEX_W = 200;
const TILE_TEX_H = 200;

function roundRect(g: CanvasRenderingContext2D, inset = 0) {
  const x = TILE_PAD + inset;
  const w = TILE_TEX_W - 2 * x;
  const h = TILE_TEX_H - 2 * x;
  g.beginPath();
  // pad + promień nie może przekroczyć TILE_SLICE, inaczej narożniki się rozciągną
  g.roundRect(x, x, w, h, Math.max(4, TILE_SLICE - TILE_PAD - inset));
}

export interface Textures {
  tileBody: Texture; // ciemne szkło (nietintowane)
  tileEdge: Texture; // neonowa krawędź z poświatą (tint = kolor toru)
  tileFill: Texture; // wypełnienie (tint = kolor toru)
  tileMark: Texture; // świecąca pastylka: moment trafienia
  glow: Texture; // miękka kropka
  ring: Texture; // cienki pierścień
  beam: Texture; // pionowy gradient błysku toru
  spark: Texture;
}

export function makeTextures(): Textures {
  const inner = TILE_TEX_W - 2 * TILE_PAD;
  const end = TILE_TEX_H - TILE_PAD;
  // --- szkło ---
  let { c, g } = canvas(TILE_TEX_W, TILE_TEX_H);
  roundRect(g);
  let lg = g.createLinearGradient(0, TILE_PAD, 0, end);
  lg.addColorStop(0, 'rgba(30,30,54,0.9)');
  lg.addColorStop(1, 'rgba(8,8,18,0.94)');
  g.fillStyle = lg;
  g.fill();
  const tileBody = tex(c);

  // --- neonowa krawędź: mocna obwódka i cienka jasna linia w środku ---
  ({ c, g } = canvas(TILE_TEX_W, TILE_TEX_H));
  g.strokeStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = 18;
  g.lineWidth = 5;
  roundRect(g, 2.5);
  g.stroke();
  g.stroke();
  g.shadowBlur = 0;
  g.globalAlpha = 0.42;
  g.lineWidth = 2;
  roundRect(g, 10);
  g.stroke();
  const tileEdge = tex(c);

  // --- wypełnienie: kolor mocny u góry i na dole, jak podświetlona od środka tafla ---
  ({ c, g } = canvas(TILE_TEX_W, TILE_TEX_H));
  roundRect(g, 3);
  lg = g.createLinearGradient(0, TILE_PAD, 0, end);
  lg.addColorStop(0, 'rgba(255,255,255,0.96)');
  lg.addColorStop(0.28, 'rgba(255,255,255,0.7)');
  lg.addColorStop(0.62, 'rgba(255,255,255,0.46)');
  lg.addColorStop(1, 'rgba(255,255,255,0.8)');
  g.fillStyle = lg;
  g.fill();
  g.save();
  g.clip();
  // wypukły połysk w górnej części
  lg = g.createLinearGradient(0, TILE_PAD, 0, TILE_PAD + 44);
  lg.addColorStop(0, 'rgba(255,255,255,0.6)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.beginPath();
  g.roundRect(TILE_PAD + 11, TILE_PAD + 9, inner - 22, 34, 16);
  g.fill();
  g.restore();
  const tileFill = tex(c);

  // --- pastylka ---
  ({ c, g } = canvas(320, 48));
  g.shadowColor = '#fff';
  g.shadowBlur = 14;
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(20, 14, 280, 20, 10);
  g.fill();
  g.fill();
  const tileMark = tex(c);

  // --- kropka ---
  ({ c, g } = canvas(128, 128));
  let rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.2, 'rgba(255,255,255,0.55)');
  rg.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const glow = tex(c);

  // --- pierścień ---
  ({ c, g } = canvas(256, 256));
  rg = g.createRadialGradient(128, 128, 90, 128, 128, 126);
  rg.addColorStop(0, 'rgba(255,255,255,0)');
  rg.addColorStop(0.78, 'rgba(255,255,255,0.9)');
  rg.addColorStop(0.9, 'rgba(255,255,255,0.25)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 256, 256);
  const ring = tex(c);

  // --- promień toru (jasny na dole, gaśnie w górę) ---
  ({ c, g } = canvas(64, 256));
  lg = g.createLinearGradient(0, 256, 0, 0);
  lg.addColorStop(0, 'rgba(255,255,255,0.85)');
  lg.addColorStop(0.35, 'rgba(255,255,255,0.22)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.fillRect(0, 0, 64, 256);
  const beam = tex(c);

  // --- iskra ---
  ({ c, g } = canvas(32, 32));
  rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 32, 32);
  const spark = tex(c);

  return { tileBody, tileEdge, tileFill, tileMark, glow, ring, beam, spark };
}
