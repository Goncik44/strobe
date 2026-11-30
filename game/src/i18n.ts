// Dwa języki gry. Domyślnie angielski; polski wybiera się w ustawieniach (zmiana przeładowuje stronę).
export type Lang = 'en' | 'pl';

function stored(): Lang {
  try {
    return JSON.parse(localStorage.getItem('strobe.settings.v1') ?? '{}').lang === 'pl' ? 'pl' : 'en';
  } catch {
    return 'en';
  }
}

export const lang: Lang = stored();
/** do zapisu liczb */
export const LOCALE = lang === 'pl' ? 'pl' : 'en-US';
/** Tekst w wybranym języku. */
export const L = (en: string, pl: string) => (lang === 'pl' ? pl : en);
