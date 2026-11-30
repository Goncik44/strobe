import { L } from './i18n';
// „Sprawdź urządzenie”: płynność każdej sceny, dane o dźwięku i ekranie oraz przesunięcie dekodowania.
import { audio } from './audio/engine';
import { measureShift } from './audio/sync';
import { defaultSettings } from './core/settings';
import { Gameplay } from './game/gameplay';
import type { Stage } from './render/stage';
import { loadBuffer, type SongMeta } from './songs';
import { CATEGORIES, LOOKS, themeFor, type LookId } from './themes';

export interface Report {
  kiedy: string;
  urzadzenie: { przegladarka: string; ekran: string; gestosc: number; dotyk: boolean; jakosc: string };
  plynnosc: { scena: string; fps: number; najwolniejsze: number }[];
  dzwiek: { czestotliwosc: number; opoznienieBazowe_ms: number; opoznienieWyjscia_ms: number };
  dekodowanie: { utwor: string; przesuniecie_ms: number | null } | null;
}

const SECONDS_PER_SCENE = 3.2;

/**
 * Uruchamia sceny z kafelkami i efektami. `clock` podaje czas nut głównej pętli renderowania
 * (main.ts), dzięki czemu mierzymy dokładnie to, co dzieje się w grze.
 */
export async function runDiagnostics(stage: Stage, library: SongMeta[], progress: (msg: string) => void, setClock: (f: ((dt: number) => number) | null) => void): Promise<Report> {
  const scenes: LookId[] = ['menu', ...CATEGORIES];
  const plynnosc: Report['plynnosc'] = [];
  for (const id of scenes) {
    progress(`${L('Smoothness', 'Płynność')}: ${LOOKS[id].label}…`);
    const play = id !== 'menu';
    const notes = Array.from({ length: 40 }, (_, i) => ({ t: 1 + i * 0.22, l: (i % 4) as 0 | 1 | 2 | 3, d: 0 as const }));
    const game = new Gameplay(notes, { ...defaultSettings.mods, noFail: true });
    stage.field = 'tiles';
    stage.setScene(id);
    stage.setTheme(themeFor(id, 'drop'));
    stage.setIntensity(0.9);
    stage.playfield.bind(play ? game : null);
    stage.playfield.setTheme(themeFor(id));
    stage.showPlayfield(play);

    const frames: number[] = [];
    let t = 0.4;
    let next = 0;
    await new Promise<void>((resolve) => {
      let elapsed = 0;
      let last = performance.now();
      setClock(() => {
        const now = performance.now();
        const real = (now - last) / 1000;
        last = now;
        elapsed += real;
        t += Math.min(real, 0.05);
        if (elapsed > 0.7) frames.push(real); // pierwsze klatki to kompilacja i przejście
        while (play && next < game.notes.length && game.notes[next].t <= t) {
          const n = game.notes[next++];
          game.press(n.lane, n.t);
          game.release(n.lane, n.t);
          stage.playfield.hit(n.lane, 'perfect', n);
        }
        if (elapsed > SECONDS_PER_SCENE) {
          setClock(null);
          resolve();
        }
        return t;
      });
    });
    const sorted = [...frames].sort((a, b) => b - a);
    const sum = frames.reduce((a, b) => a + b, 0);
    plynnosc.push({
      scena: LOOKS[id].label,
      fps: sum ? Math.round(frames.length / sum) : 0,
      najwolniejsze: sorted.length ? Math.round(1 / sorted[Math.floor(sorted.length * 0.05)]) : 0,
    });
  }
  stage.playfield.bind(null);
  stage.showPlayfield(false);
  stage.setScene('menu');
  stage.setTheme(themeFor('menu'));
  stage.setIntensity(0.4);

  progress(L('Checking audio decoding…', 'Sprawdzam dekodowanie dźwięku…'));
  let dekodowanie: Report['dekodowanie'] = null;
  const song = library.find((m) => m.sync?.length && m.audio.endsWith('.m4a')) ?? library.find((m) => m.sync?.length);
  if (song) {
    try {
      const shift = measureShift(song.sync, await loadBuffer(song));
      dekodowanie = { utwor: song.title.slice(0, 60), przesuniecie_ms: shift === null ? null : Math.round(shift * 1000) };
    } catch {
      dekodowanie = { utwor: song.title.slice(0, 60), przesuniecie_ms: null };
    }
  }

  const ctx = audio.ctx;
  return {
    kiedy: new Date().toISOString(),
    urzadzenie: {
      przegladarka: navigator.userAgent,
      ekran: `${innerWidth}×${innerHeight}`,
      gestosc: devicePixelRatio,
      dotyk: matchMedia('(pointer: coarse)').matches,
      jakosc: stage.quality,
    },
    plynnosc,
    dzwiek: {
      czestotliwosc: ctx.sampleRate,
      opoznienieBazowe_ms: Math.round((ctx.baseLatency || 0) * 1000),
      opoznienieWyjscia_ms: Math.round((ctx.outputLatency || 0) * 1000),
    },
    dekodowanie,
  };
}

/** Krótki opis wyniku po polsku. */
export function describe(r: Report): string[] {
  const slow = r.plynnosc.filter((p) => p.fps < 50);
  const lines = [
    `${L('Smoothness', 'Płynność')}: ${r.plynnosc.map((p) => `${p.scena} ${p.fps}`).join(' · ')} ${L('(frames per second)', '(klatek na sekundę)')}`,
    r.plynnosc.every((p) => p.fps < 8)
      ? L('A result this low usually means the game was in the background — keep the screen on and repeat the test.', 'Tak niski wynik zwykle znaczy, że gra była w tle — trzymaj ekran włączony i powtórz test.')
      : slow.length
        ? `${L('Too slow', 'Za wolno')}: ${slow.map((p) => p.scena).join(', ')}. ${L('Lower quality will help.', 'Pomoże niższa jakość.')}`
        : L('All scenes run smoothly.', 'Wszystkie sceny działają płynnie.'),
    `${L('Screen', 'Ekran')} ${r.urzadzenie.ekran}, ${L('density', 'gęstość')} ${r.urzadzenie.gestosc}, ${L('quality', 'jakość')}: ${r.urzadzenie.jakosc}.`,
    `${L('Audio latency reported by the browser', 'Opóźnienie dźwięku wg przeglądarki')}: ${r.dzwiek.opoznienieBazowe_ms + r.dzwiek.opoznienieWyjscia_ms} ms.`,
  ];
  const d = r.dekodowanie;
  if (!d) lines.push(L('No song to check decoding with.', 'Brak utworu do sprawdzenia dekodowania.'));
  else if (d.przesuniecie_ms === null) lines.push(L('The decoding shift could not be measured reliably.', 'Przesunięcia dekodowania nie dało się pewnie zmierzyć.'));
  else if (d.przesuniecie_ms === 0) lines.push(L('Audio decodes the same as on the computer.', 'Dźwięk dekoduje się tak samo jak na komputerze.'));
  else lines.push(`${L('This device decodes audio with a shift of', 'To urządzenie dekoduje dźwięk z przesunięciem')} ${d.przesuniecie_ms} ms — ${L('the game corrects it automatically.', 'gra koryguje je sama.')}`);
  return lines;
}
