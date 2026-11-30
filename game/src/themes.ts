import { L } from './i18n';
// Jedno źródło prawdy o motywach: kolory, sceneria, siła efektów i kolory interfejsu.
import type { Section, SongMeta, Theme } from './songs';

export type Category = 'rap' | 'club' | 'pop' | 'classic';
export type LookId = 'menu' | Category;
export const CATEGORIES: Category[] = ['rap', 'club', 'pop', 'classic'];

export interface LookFx {
  /** mnożniki efektów: 0 = wyłączone, 1 = pełne */
  impact: number;
  shake: number;
  flash: number;
  kick: number;
  glitch: number;
  bloom: number;
  scanlines: number;
  aberration: number;
  grain: number;
  shards: boolean;
}

export interface Look {
  label: string;
  hint: string;
  /** kolor na liście i w zakładkach */
  tag: string;
  theme: Theme;
  /** zmiany scenerii w sekcjach utworu */
  sections: Partial<Record<Section['name'], Partial<Theme>>>;
  ui: { acc: string; acc2: string };
  /** kolor linii i krawędzi przy długim combo */
  fire: number;
  fx: LookFx;
}

const calm = { tunnel: 0, beams: 0, grid: 0, glitch: 0, smoke: 0.5, strobe: 0 };

export const LOOKS: Record<LookId, Look> = {
  menu: {
    label: L('Aurora', 'Zorza'),
    hint: '',
    tag: '#7c6bff',
    theme: { a: '#6a55ff', b: '#17c9b4', c: '#a45cff', ...calm },
    sections: {},
    ui: { acc: '#7c6bff', acc2: '#55e6d2' },
    fire: 0x55e6d2,
    fx: { impact: 0, shake: 0, flash: 0, kick: 0.2, glitch: 0, bloom: 0.55, scanlines: 0, aberration: 0.15, grain: 0.45, shards: false },
  },
  rap: {
    label: 'Rap',
    hint: 'rap · trap · hip-hop · drill',
    tag: '#e6b84e',
    theme: { a: '#a259ff', b: '#ffbe3d', c: '#4a1a8c', ...calm, smoke: 0.9 },
    sections: { drop: { a: '#ff5ac8', b: '#ffcc4d' }, break: { a: '#5b46e0', b: '#c79a55', smoke: 0.6 } },
    ui: { acc: '#8b4dff', acc2: '#e6b84e' },
    fire: 0xf0bd4c,
    fx: { impact: 0.45, shake: 0.35, flash: 0.2, kick: 1.1, glitch: 0.1, bloom: 0.8, scanlines: 0, aberration: 0.5, grain: 0.9, shards: true },
  },
  club: {
    label: L('Club', 'Klubowa'),
    hint: 'vixa · rawstyle · hardstyle · techno',
    tag: '#9b45ff',
    theme: { a: '#7a3cff', b: '#00e0ff', c: '#ff4fd8', tunnel: 0.7, beams: 0.55, grid: 0.45, glitch: 0.06, smoke: 0.65, strobe: 0.2 },
    sections: {
      drop: { a: '#ff2a6d', b: '#ff8a2b', c: '#7a3cff', beams: 0.9, glitch: 0.25 },
      break: { a: '#17f0c0', b: '#2f6bff', tunnel: 0.9, beams: 0.15, glitch: 0 },
    },
    ui: { acc: '#8a2bff', acc2: '#14e0ff' },
    fire: 0xff8a2b,
    fx: { impact: 1, shake: 0.85, flash: 0.65, kick: 1, glitch: 0.35, bloom: 1.1, scanlines: 0.15, aberration: 0.55, grain: 0.55, shards: true },
  },
  pop: {
    label: 'Pop',
    hint: L('hits · dance-pop · radio', 'hity · dance-pop · radio'),
    tag: '#ff4fa3',
    theme: { a: '#ff3d9a', b: '#29e7ff', c: '#9a5cff', ...calm },
    sections: { drop: { a: '#ff5f8a', b: '#3fd8ff' }, break: { a: '#b95cff', b: '#2fe0d2' } },
    ui: { acc: '#ff4fa3', acc2: '#35e2d4' },
    fire: 0xff4fa3,
    fx: { impact: 0.4, shake: 0.25, flash: 0.3, kick: 0.8, glitch: 0, bloom: 0.85, scanlines: 0, aberration: 0.35, grain: 0.5, shards: true },
  },
  classic: {
    label: L('Classical', 'Klasyczna'),
    hint: L('classical · piano · orchestra · film', 'klasyka · fortepian · orkiestra · filmowa'),
    tag: '#6f9ae6',
    theme: { a: '#edb552', b: '#5c9dff', c: '#ffe6b0', ...calm },
    sections: { drop: { a: '#e6b95c', b: '#79a8f0' }, break: { a: '#a8894a', b: '#486fb8' } },
    ui: { acc: '#c79a45', acc2: '#e8c97a' },
    fire: 0xf1dcaa,
    fx: { impact: 0, shake: 0, flash: 0, kick: 0.15, glitch: 0, bloom: 0.65, scanlines: 0, aberration: 0.1, grain: 0.35, shards: false },
  },
};

/** Utwory bez wybranej kategorii (starsze importy) są klubowe. */
export function categoryOf(meta: Pick<SongMeta, 'category'>): Category {
  return meta.category && CATEGORIES.includes(meta.category) ? meta.category : 'club';
}

export function themeFor(id: LookId, section?: Section['name']): Theme {
  const look = LOOKS[id];
  return { ...look.theme, ...(section ? look.sections[section] : undefined) };
}

/** Kolory interfejsu i nakładki zależne od motywu. */
let applied: LookId | null = null;
export function applyUiLook(id: LookId) {
  if (applied === id) return;
  applied = id;
  document.body.dataset.look = id;
  const root = document.documentElement.style;
  root.setProperty('--acc', LOOKS[id].ui.acc);
  root.setProperty('--acc2', LOOKS[id].ui.acc2);
}
