// Ruch interfejsu: fala po dotknięciu, światło i „magnes” za kursorem, iskry, znikanie okien.
// Wszystko na transform/opacity i wyłączone przy systemowym ograniczeniu ruchu.
import { settings } from '../core/settings';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** element efektu; sprząta go timer, bo w ukrytej karcie animacje (i ich zdarzenia) stoją */
function spawn(css: string) {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;pointer-events:none;z-index:60;${css}`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1000);
  return el;
}

/** Fala od miejsca dotknięcia, przycięta do kształtu przycisku (sam przycisk zostaje nietknięty). */
function ripple(target: Element, x: number, y: number) {
  const r = target.getBoundingClientRect();
  const box = spawn(`left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;overflow:hidden;border-radius:${getComputedStyle(target).borderRadius}`);
  const size = 2.3 * Math.max(r.width, r.height);
  const dot = document.createElement('div');
  dot.style.cssText = `position:absolute;left:${x - r.left - size / 2}px;top:${y - r.top - size / 2}px;width:${size}px;height:${size}px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--acc2) 55%,transparent),color-mix(in srgb,var(--acc2) 22%,transparent) 45%,transparent 70%)`;
  box.appendChild(dot);
  dot.animate([{ transform: 'scale(.08)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 560, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' });
}

/** Garść iskier z punktu (START, dobry wynik). */
export function burst(x: number, y: number, count = 22, reach = 150) {
  if (calm()) return;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const far = reach * (0.45 + Math.random() * 0.75);
    const s = 3 + Math.random() * 5;
    const el = spawn(`left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;border-radius:50%;background:${i % 3 ? 'var(--acc2)' : '#fff'};box-shadow:0 0 12px var(--acc2)`);
    el.animate(
      [{ transform: 'translate(0,0) scale(1.3)', opacity: 1 }, { transform: `translate(${Math.cos(a) * far}px,${Math.sin(a) * far + 30}px) scale(0)`, opacity: 0 }],
      { duration: 480 + Math.random() * 420, easing: 'cubic-bezier(.15,.8,.3,1)', fill: 'forwards' },
    );
  }
}

/** Okno znika płynnie zamiast przepaść w jednej klatce. */
export function leave(el: HTMLElement) {
  if (calm()) return el.remove();
  el.style.pointerEvents = 'none';
  el.firstElementChild?.animate([{ transform: 'none' }, { transform: 'translateY(40px) scale(.95)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
  el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
  // timer, nie onfinish: w ukrytej karcie animacje stoją
  setTimeout(() => el.remove(), 210);
}

export function initMotion() {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (calm() || document.body.classList.contains('playing')) return;
      const b = (e.target as Element | null)?.closest?.('button');
      if (!b || b.disabled) return;
      ripple(b, e.clientX, e.clientY);
      if (e.pointerType === 'touch' && settings.vibrate) navigator.vibrate?.(8);
      if (b.matches('#go, .mbtn.play')) burst(e.clientX, e.clientY);
    },
    true,
  );
  if (!matchMedia('(pointer: fine)').matches) return;
  let pulled: HTMLElement | null = null;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (calm() || document.body.classList.contains('playing')) return;
      const t = e.target as Element | null;
      const lit = t?.closest?.<HTMLElement>('.mbtn, .song, .modcard, .sgroup, .dpanel');
      if (lit) {
        const r = lit.getBoundingClientRect();
        lit.style.setProperty('--mx', `${e.clientX - r.left}px`);
        lit.style.setProperty('--my', `${e.clientY - r.top}px`);
      }
      const pull = t?.closest?.<HTMLElement>('.mbtn, .cta, .back') ?? null;
      if (pulled && pulled !== pull) pulled.style.translate = '';
      pulled = pull;
      if (pull) {
        const r = pull.getBoundingClientRect();
        pull.style.translate = `${((e.clientX - r.left) / r.width - 0.5) * 8}px ${((e.clientY - r.top) / r.height - 0.5) * 6}px`;
      }
    },
    { passive: true },
  );
}

/** Ramka samego napisu (element może być szerszy niż tekst). */
function textBox(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

const GLIDE = 'cubic-bezier(.76,0,.18,1)';
/** chwila „trafienia” kafelków przed ruchem */
const CHARGE = 300;
const FLY = 1000;
/** odstęp między torami */
const STEP = 80;

/**
 * Z ładowania do menu jednym pomysłem: cztery tory trafiają po kolei i tak samo, jeden po drugim, jadą w górę
 * ze swoimi kafelkami; napis płynie na swoje miejsce, a menu wjeżdża w tym samym kierunku (klasa `intro`).
 */
export function flyToMenu(gate: HTMLElement, show: () => void) {
  const menu = document.querySelector<HTMLElement>('#menu')!;
  const from = gate.querySelector<HTMLElement>('.logo')!;
  const to = menu.querySelector<HTMLElement>('.logo')!;
  const lanes = [...gate.querySelectorAll<HTMLElement>('.gcols i')];
  // cel mierzymy tam, gdzie menu stanie po swoim wejściu (klasa `flown` wyłącza własny ruch logo)
  to.classList.add('flown');
  menu.style.transition = 'none';
  menu.style.transform = 'none';
  const end = textBox(to);
  menu.style.transform = menu.style.transition = '';
  from.style.animation = 'none';
  const start = textBox(from);
  const own = from.getBoundingClientRect();
  to.style.opacity = '0';
  gate.style.pointerEvents = 'none';

  lanes.forEach((lane, i) => setTimeout(() => lane.classList.add('gflash'), i * (STEP / 2)));

  setTimeout(() => {
    menu.classList.add('intro');
    show();
    lanes.forEach((lane, i) => lane.animate([{ transform: 'none' }, { transform: 'translateY(-104%)' }], { duration: FLY - STEP, delay: i * STEP, easing: GLIDE, fill: 'forwards' }));
    gate.querySelector('.label')!.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-26px)' }], { duration: 320, easing: 'ease-in', fill: 'forwards' });
    from.style.transformOrigin = `${start.left - own.left}px ${start.top - own.top}px`;
    from.animate([{ transform: 'none' }, { transform: `translate(${end.left - start.left}px, ${end.top - start.top}px) scale(${end.height / start.height})` }], { duration: FLY, easing: GLIDE, fill: 'forwards' });

    // timery, nie zdarzenia animacji: w ukrytej karcie animacje stoją
    setTimeout(() => {
      to.style.transition = 'opacity .35s ease';
      to.style.opacity = '';
      from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' });
    }, FLY);
    setTimeout(() => {
      gate.remove();
      to.style.transition = '';
    }, FLY + 4 * STEP + 100);
    // `intro` zostaje do wyjścia z menu (main.ts): zdjęte w trakcie, uruchomiłoby zwykłe animacje wejścia od nowa
  }, CHARGE);
}
