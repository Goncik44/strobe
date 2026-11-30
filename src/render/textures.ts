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
  g.roundRect(x, x, w, h, Math.max(4, 22 - inset));
}

export interface Textures {
  tileBody: Texture; // ciemne szkło (nietintowane)
  tileEdge: Texture; // neonowa krawędź z poświatą (tint = kolor toru)
  tileFill: Texture; // jednolite wypełnienie (tint, niska alfa)
  glow: Texture; // miękka kropka
  ring: Texture; // cienki pierścień
  beam: Texture; // pionowy gradient błysku toru
  spark: Texture;
}

export function makeTextures(): Textures {
  // --- szkło ---
  let { c, g } = canvas(TILE_TEX_W, TILE_TEX_H);
  roundRect(g);
  let lg = g.createLinearGradient(0, TILE_PAD, 0, TILE_TEX_H - TILE_PAD);
  lg.addColorStop(0, 'rgba(34,34,52,0.88)');
  lg.addColorStop(0.5, 'rgba(10,10,18,0.9)');
  lg.addColorStop(1, 'rgba(4,4,10,0.94)');
  g.fillStyle = lg;
  g.fill();
  // połysk: jasna smuga przy lewej krawędzi i przy górze
  g.save();
  g.clip();
  lg = g.createLinearGradient(TILE_PAD, 0, TILE_TEX_W - TILE_PAD, 0);
  lg.addColorStop(0, 'rgba(255,255,255,0.16)');
  lg.addColorStop(0.35, 'rgba(255,255,255,0.04)');
  lg.addColorStop(0.36, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.fillRect(0, 0, TILE_TEX_W, TILE_TEX_H);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(TILE_PAD + 14, TILE_PAD + 4, TILE_TEX_W - 2 * TILE_PAD - 28, 2);
  g.restore();
  const tileBody = tex(c);

  // --- neonowa krawędź ---
  ({ c, g } = canvas(TILE_TEX_W, TILE_TEX_H));
  g.strokeStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = 16;
  g.lineWidth = 4;
  roundRect(g, 2);
  g.stroke();
  g.stroke();
  const tileEdge = tex(c);

  // --- wypełnienie ---
  ({ c, g } = canvas(TILE_TEX_W, TILE_TEX_H));
  roundRect(g, 3);
  lg = g.createLinearGradient(0, TILE_PAD, 0, TILE_TEX_H - TILE_PAD);
  lg.addColorStop(0, 'rgba(255,255,255,1)');
  lg.addColorStop(0.45, 'rgba(255,255,255,0.62)');
  lg.addColorStop(1, 'rgba(255,255,255,0.3)');
  g.fillStyle = lg;
  g.fill();
  // szklany połysk u góry
  g.save();
  g.clip();
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(TILE_PAD + 16, TILE_PAD + 7, TILE_TEX_W - 2 * TILE_PAD - 32, 3);
  g.restore();
  const tileFill = tex(c);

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

  return { tileBody, tileEdge, tileFill, glow, ring, beam, spark };
}
