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

/** Rozchodzący się pierścień uderzeniowy. */
function shockwave(x: number, y: number, size: number, delay = 0) {
  const el = spawn(`left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 40px var(--acc),inset 0 0 40px var(--acc2);opacity:0`);
  el.animate([{ transform: 'scale(.08)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 0 }], { duration: 850, delay, easing: 'cubic-bezier(.1,.7,.2,1)' });
}

const GLIDE = 'cubic-bezier(.76,0,.18,1)';
/** przysiad przed skokiem, lot napisu */
const CHARGE = 240;
const FLY = 950;

/**
 * Z ładowania do menu: kafelki i napis rozbłyskują, cztery tory rozjeżdżają się na przemian w górę i w dół,
 * a napis leci na swoje miejsce ze świetlnymi smugami. `show` odsłania menu (elementy: klasa `intro`, style.css).
 */
export function flyToMenu(gate: HTMLElement, show: () => void) {
  const menu = document.querySelector<HTMLElement>('#menu')!;
  const from = gate.querySelector<HTMLElement>('.logo')!;
  const to = menu.querySelector<HTMLElement>('.logo')!;
  const drop = gate.querySelector<HTMLElement>('.gdrop')!;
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

  const flash = { duration: CHARGE + 260, easing: 'ease-out' };
  from.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.5) drop-shadow(0 0 40px var(--acc))', offset: 0.5 }, { filter: 'brightness(1)' }], flash);
  drop.querySelectorAll('b').forEach((b, i) => b.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(3)', offset: 0.4 }, { filter: 'brightness(1)' }], { duration: CHARGE, delay: i * 25 }));

  setTimeout(() => {
    menu.classList.add('intro');
    show();
    const ring = drop.getBoundingClientRect();
    shockwave(ring.left + ring.width / 2, ring.bottom - 14, Math.max(innerWidth, innerHeight) * 1.5);
    shockwave(ring.left + ring.width / 2, ring.bottom - 14, Math.max(innerWidth, innerHeight) * 0.8, 110);
    gate.querySelectorAll('.gcols i').forEach((c, i) =>
      c.animate([{ transform: 'none' }, { transform: `translateY(${i % 2 ? 102 : -102}%)` }], { duration: 900, delay: i * 70, easing: GLIDE, fill: 'forwards' }),
    );
    for (const el of [drop, gate.querySelector<HTMLElement>('.label')!]) {
      el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(40px)' }], { duration: 320, easing: 'ease-in', fill: 'forwards' });
    }
    from.style.transformOrigin = `${start.left - own.left}px ${start.top - own.top}px`;
    const path = [{ transform: 'none' }, { transform: `translate(${end.left - start.left}px, ${end.top - start.top}px) scale(${end.height / start.height})` }];
    // dwie spóźnione kopie napisu = smuga
    for (const [delay, opacity] of [[70, 0.4], [140, 0.2]]) {
      const ghost = from.cloneNode(true) as HTMLElement;
      ghost.style.cssText = `position:fixed;left:${own.left}px;top:${own.top}px;width:${own.width}px;margin:0;animation:none;pointer-events:none;transform-origin:${from.style.transformOrigin};opacity:0`;
      gate.querySelector('.gmid')!.appendChild(ghost);
      ghost.animate(path, { duration: FLY, delay, easing: GLIDE, fill: 'both' });
      ghost.animate([{ opacity }, { opacity, offset: 0.55 }, { opacity: 0 }], { duration: FLY, delay, fill: 'forwards' });
    }
    from.style.position = 'relative';
    from.style.zIndex = '1';
    from.animate(path, { duration: FLY, easing: GLIDE, fill: 'forwards' });

    // timery, nie zdarzenia animacji: w ukrytej karcie animacje stoją
    setTimeout(() => {
      to.style.transition = 'opacity .3s ease';
      to.style.opacity = '';
      to.animate([{ scale: '1.06' }, { scale: '1' }], { duration: 420, easing: 'cubic-bezier(.2,1.6,.35,1)' });
      from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      burst(end.left + end.width / 2, end.top + end.height / 2, 28, end.width * 0.6);
    }, FLY);
    setTimeout(() => {
      gate.remove();
      to.style.transition = '';
    }, FLY + 340);
    setTimeout(() => menu.classList.remove('intro'), 2600);
  }, CHARGE);
}
