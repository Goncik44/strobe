// Powtórka: zapis wejść gracza z jednej gry i ich ponowne podanie świeżemu `Gameplay`.
// Gra jest deterministyczna (te same nuty, mody i wejścia = ten sam wynik), więc nic więcej nie trzeba.
import type { Gameplay, Judge } from './gameplay';

export type Action =
  | { k: 'down' | 'up'; t: number; lane: number }
  /** tryb Kółka: konkretny cel (indeks w `game.notes`) */
  | { k: 'tap' | 'untap'; t: number; note: number }
  | { k: 'empty'; t: number; x: number; y: number };
/** `u` = czas ostatniej klatki gry przed wejściem; od niego zależy, czy pudło policzyło się przed kliknięciem. */
export type Input = Action & { u: number };

/** Jedna ocena z oryginalnej gry — do statystyk i osi czasu. */
export interface Mark {
  t: number;
  lane: number;
  /** sekundy, dodatnie = za późno */
  err: number;
  judge: Judge | 'ghost';
}

/**
 * Jedna klatka powtórki (zastępuje `game.update`): podaje wejścia aż do chwili `now`
 * i zwraca indeks pierwszego jeszcze niepodanego.
 */
export function feed(game: Gameplay, inputs: Input[], from: number, now: number, seen: (e: Input) => void = () => {}): number {
  let i = from;
  for (; i < inputs.length && inputs[i].t <= now; i++) {
    const e = inputs[i];
    game.update(e.u); // najpierw to, co przepadło przed tym wejściem — kolejność jak przy graniu
    if (e.k === 'down') game.press(e.lane, e.t);
    else if (e.k === 'up') game.release(e.lane, e.t);
    else if (e.k === 'tap') game.tapNote(game.notes[e.note], e.t);
    else if (e.k === 'untap') game.releaseNote(game.notes[e.note], e.t);
    else game.emptyTap(e.t);
    seen(e);
  }
  // nie wyprzedzać klatki, po której przyszło następne wejście
  game.update(Math.min(now, inputs[i]?.u ?? now));
  return i;
}

/** Liczby dla jednego toru na podstawie ocen do chwili `now`. */
export function laneStats(marks: Mark[], lanes: number, now: number) {
  const out = Array.from({ length: lanes }, () => ({ hits: 0, miss: 0, avg: 0, last: null as number | null }));
  for (const m of marks) {
    if (m.t > now) continue;
    const s = out[m.lane];
    if (!s) continue;
    if (m.judge === 'miss' || m.judge === 'ghost') s.miss++;
    else {
      s.hits++;
      s.avg += (m.err * 1000 - s.avg) / s.hits;
      s.last = m.err * 1000;
    }
  }
  return out;
}
