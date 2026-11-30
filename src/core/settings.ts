import { LANE_KEYS } from '../config';
import { L, type Lang } from '../i18n';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Mods {
  noFail: boolean;
  mirror: boolean;
  random: boolean;
  /** szybkość utworu (zmienia też wysokość dźwięku) */
  tempo: number;
  hidden: boolean;
  sudden: boolean;
  noHolds: boolean;
  /** tylko wygląd: mocniejsze efekty na ekranie */
  furia: boolean;
  lanes5: boolean;
  lanes6: boolean;
}

export const HIT_SOUNDS = [
  ['klik', L('CLICK', 'KLIK')],
  ['stuk', L('KNOCK', 'STUK')],
  ['clap', L('CLAP', 'KLASK')],
  ['hat', 'HI-HAT'],
  ['stopa', L('KICK', 'STOPA')],
  ['szklo', L('GLASS', 'SZKŁO')],
] as const;
export type HitSound = (typeof HIT_SOUNDS)[number][0];

export const UI_SOUNDS = [
  ['miekki', L('SOFT', 'MIĘKKI')],
  ['drewno', L('WOOD', 'DREWNO')],
  ['szklo', L('GLASS', 'SZKŁO')],
  ['brak', L('OFF', 'WYŁ')],
] as const;
export type UiSound = (typeof UI_SOUNDS)[number][0];

export const TEMPOS = [0.8, 1, 1.2, 1.4];

export const MOD_LIST = [
  ['lanes5', L('5 lanes', '5 linii'), L('Tiles only. Keys: Settings → Controls', 'Tylko kafle. Klawisze: Ustawienia → Sterowanie')],
  ['lanes6', L('6 lanes', '6 linii'), L('Tiles only. Keys: Settings → Controls', 'Tylko kafle. Klawisze: Ustawienia → Sterowanie')],
  ['furia', L('Fury', 'Furia'), L('Heavy flashes, shaking and glitches. Records still count', 'Mocne błyski, trzęsienie i zakłócenia. Rekordy się liczą')],
  ['noFail', L('No fail', 'Bez porażki'), L('The health bar never ends the game', 'Pasek życia nie kończy gry')],
  ['sudden', L('Sudden death', 'Nagła śmierć'), L('One miss and it is over', 'Jedno pudło i koniec')],
  ['hidden', L('Hidden', 'Ukryte'), L('Notes fade out before the hit', 'Kafelki gasną przed linią')],
  ['mirror', L('Mirror', 'Lustro'), L('Left and right swapped', 'Lewa i prawa zamienione')],
  ['random', L('Random', 'Losowo'), L('Tiles: lanes reshuffle every few seconds. Circles: scattered targets', 'Kafle: tory tasują się co kilka sekund. Kółka: rozrzucone cele')],
  ['noHolds', L('No holds', 'Bez przytrzymań'), L('Long notes become short (HARD to DEMON have them)', 'Długie kafelki stają się krótkie (są od HARD do DEMON)')],
] as const;

/** Nazwy włączonych modów (pusta lista = czysta gra, zapisuje rekordy). */
export function activeMods(m: Mods): string[] {
  const out: string[] = MOD_LIST.filter(([k]) => m[k]).map(([, name]) => name);
  if (m.tempo !== 1) out.unshift(`${m.tempo}×`);
  return out;
}

export const laneCount = (m: Mods) => (m.lanes6 ? 6 : m.lanes5 ? 5 : 4);

/** Mody zmieniające samą grę (wtedy rekord się nie zapisuje). */
export const changesPlay = (m: Mods) => activeMods({ ...m, furia: false }).length > 0;

export interface Settings {
  keys: string[][]; // per lane: up to 2 KeyboardEvent.code values
  /** po jednym klawiszu na tor, dla modów 5 i 6 linii */
  keys5: string[];
  keys6: string[];
  volMaster: number;
  volMusic: number;
  volSfx: number;
  hitsound: boolean;
  hitType: HitSound;
  /** dźwięk klikania w menu */
  uiSound: UiSound;
  /** wyłączony: gra rysuje tyle klatek, ile zdąży, a nie w tempie ekranu */
  vsync: boolean;
  volHit: number;
  scrollSpeed: number; // 1..12
  downscroll: boolean;
  offsetMs: number; // positive = notes later (compensate output latency)
  quality: Quality;
  shake: boolean;
  flash: boolean;
  bgDim: number; // 0..0.8
  laneOpacity: number; // 0.2..1
  showFps: boolean;
  vibrate: boolean;
  autoQuality: boolean;
  /** wersja zapisu (migracje) */
  v: number;
  mods: Mods;
  gameMode: GameMode;
  lang: Lang;
  /** pływające punkty, serie i błyski mnożnika */
  extraFx: boolean;
  /** delikatne wykresy po bokach planszy (komputer) */
  sidePanels: boolean;
  /** wielkość kółek (1 = domyślna) */
  targetSize: number;
}

export type GameMode = 'tiles' | 'circles';
export const GAME_MODES: [GameMode, string][] = [['tiles', L('TILES', 'KAFLE')], ['circles', L('CIRCLES', 'KÓŁKA')]];
/** Rekordy każdego trybu są osobne. */
export const recordId = (song: string, mode: GameMode) => (mode === 'circles' ? `${song}~kolka~r2` : `${song}~r2`);

/** true, gdy skasowano offset z wadliwej (odwróconej) kalibracji */
export let offsetWasReset = false;

export const defaultSettings: Settings = {
  keys: [['KeyD', 'ArrowLeft'], ['KeyF', 'ArrowDown'], ['KeyJ', 'ArrowUp'], ['KeyK', 'ArrowRight']],
  keys5: [...LANE_KEYS[5]],
  keys6: [...LANE_KEYS[6]],
  volMaster: 0.85,
  volMusic: 0.9,
  volSfx: 0.6,
  hitsound: true,
  hitType: 'klik',
  uiSound: 'miekki',
  vsync: true,
  volHit: 1,
  scrollSpeed: 7,
  downscroll: true,
  offsetMs: 0,
  // telefon: lżejsza grafika
  quality: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'medium' : 'high',
  shake: true,
  flash: true,
  bgDim: 0.15,
  laneOpacity: 0.85,
  showFps: false,
  vibrate: true,
  autoQuality: true,
  v: 3,
  gameMode: 'tiles',
  lang: 'en',
  extraFx: true,
  sidePanels: true,
  targetSize: 1,
  mods: { noFail: false, mirror: false, random: false, tempo: 1, hidden: false, sudden: false, noHolds: false, furia: false, lanes5: false, lanes6: false },
};

const KEY = 'strobe.settings.v1';
type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if ((p.v ?? 0) < 2) {
        if (!p._hs2) p.hitsound = true; // dźwięk trafienia domyślnie włączony
        if (p.offsetMs) {
          p.offsetMs = 0; // stara kalibracja zapisywała offset z odwróconym znakiem
          offsetWasReset = true;
        }
        p.v = 2;
      }
      if (p.v < 3) {
        if (p.scrollSpeed === 8) p.scrollSpeed = 7; // kafelek widać dłużej
        p.v = 3;
        try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
      }
      if (p.laneOpacity === 0.55) p.laneOpacity = 0.85;
      return {
        ...defaultSettings,
        ...p,
        keys: Array.isArray(p.keys) && p.keys.length === 4 ? p.keys : defaultSettings.keys,
        keys5: Array.isArray(p.keys5) && p.keys5.length === 5 ? p.keys5 : [...LANE_KEYS[5]],
        keys6: Array.isArray(p.keys6) && p.keys6.length === 6 ? p.keys6 : [...LANE_KEYS[6]],
        mods: { ...defaultSettings.mods, ...(p.mods ?? {}) },
        gameMode: 'tiles', // po uruchomieniu zawsze kafle
      };
    }
  } catch {
    /* storage unavailable */
  }
  return structuredClone(defaultSettings);
}

export const settings: Settings = load();

export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
  for (const l of listeners) l(settings);
}

export function onSettings(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Przywraca domyślne tylko wskazane pola (np. z jednej zakładki). */
export function resetSettings(fields: (keyof Settings)[]) {
  const d = structuredClone(defaultSettings);
  Object.assign(settings, Object.fromEntries(fields.map((k) => [k, d[k]])));
  saveSettings();
}

/** Czy jest sens pokazywać klawisze: nie na dotyku i nie w pionowym (telefonowym) układzie. */
export const hasKeyboard = () =>
  typeof matchMedia !== 'function' || (!matchMedia('(pointer: coarse)').matches && !matchMedia('(max-width: 700px), (max-aspect-ratio: 3/4)').matches);

export function prettyKey(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: 'SPACE',
    Semicolon: ';',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
  };
  return map[code] ?? code.toUpperCase();
}

// ---- Records (local high scores) ----
export interface Record_ {
  score: number;
  accuracy: number;
  rank: string;
  maxCombo: number;
}
const RKEY = 'strobe.records.v1';
function loadRecords(): Record<string, Record_> {
  try {
    return JSON.parse(localStorage.getItem(RKEY) ?? '{}');
  } catch {
    return {};
  }
}
export function getRecord(song: string, diff: number): Record_ | undefined {
  return loadRecords()[`${song}:${diff}`];
}
export function submitRecord(song: string, diff: number, r: Record_): boolean {
  const all = loadRecords();
  const k = `${song}:${diff}`;
  const isBest = !all[k] || r.score > all[k].score;
  if (isBest) {
    all[k] = r;
    try {
      localStorage.setItem(RKEY, JSON.stringify(all));
    } catch {
      /* ignore */
    }
  }
  return isBest;
}
