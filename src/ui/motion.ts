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

/** Ramka jednej litery (albo całego napisu, gdy `i` pominięte). */
function glyph(el: Element, i?: number) {
  const range = document.createRange();
  if (i === undefined) range.selectNodeContents(el);
  else {
    range.setStart(el.firstChild!, i);
    range.setEnd(el.firstChild!, i + 1);
  }
  return range.getBoundingClientRect();
}

/** Rozchodzący się pierścień uderzeniowy. */
function shockwave(x: number, y: number, size: number, delay = 0) {
  const el = spawn(`left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;border-radius:50%;border:3px solid var(--acc2);box-shadow:0 0 40px var(--acc2),inset 0 0 30px var(--acc2);opacity:0`);
  el.animate([{ transform: 'scale(.1)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 0 }], { duration: 650, delay, easing: 'cubic-bezier(.1,.7,.2,1)' });
}

/**
 * Wejście do gry: lekkie mrugnięcie i fala, potem litery nazwy po kolei wyskakują, obracają się
 * i lądują na swoich miejscach w menu, ciągnąc kolorowe smugi. `show` odsłania menu.
 */
export function flyToMenu(gate: HTMLElement, show: () => void) {
  const menu = document.querySelector<HTMLElement>('#menu')!;
  const from = gate.querySelector<HTMLElement>('.logo')!;
  const to = menu.querySelector<HTMLElement>('.logo')!;
  const text = from.textContent!;
  // cel mierzymy tam, gdzie menu stanie po swoim wejściu
  menu.style.transition = 'none';
  menu.style.transform = 'none';
  const ends = [...text].map((_, i) => glyph(to, i));
  menu.style.transform = menu.style.transition = '';
  const starts = [...text].map((_, i) => glyph(from, i));
  const whole = glyph(from);
  const cx = whole.left + whole.width / 2;
  const cy = whole.top + whole.height / 2;
  const css = getComputedStyle(from);

  to.classList.add('flown');
  to.style.visibility = 'hidden';
  from.style.visibility = 'hidden';
  show();

  const STEP = 65;
  const FLY = 820;
  const flyers: HTMLElement[] = [];
  [...text].forEach((char, i) => {
    const a = starts[i];
    const b = ends[i];
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const k = b.height / a.height;
    const hop = -a.height * 0.22;
    // 0 = litera, 1 i 2 = jej smugi (spóźnione, w kolorach)
    for (const layer of [2, 1, 0]) {
      const el = document.createElement('div');
      el.textContent = char;
      const paint = layer === 0
        ? 'background:linear-gradient(180deg,#fff 35%,color-mix(in srgb,var(--acc2) 60%,#fff));-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 22px color-mix(in srgb,var(--acc) 70%,transparent))'
        : `color:${layer === 1 ? 'var(--acc2)' : '#ff2a6d'};mix-blend-mode:screen`;
      el.style.cssText = `position:fixed;pointer-events:none;z-index:${62 - layer};left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;line-height:${a.height}px;font-family:${css.fontFamily};font-weight:${css.fontWeight};font-size:${css.fontSize};text-align:center;white-space:pre;${paint}`;
      document.body.appendChild(el);
      flyers.push(el);
      const side = i % 2 ? 1 : -1;
      const at = (x: number, y: number, s: number, turn: number, tilt: number) => `perspective(900px) translate(${x}px, ${y}px) scale(${s}) rotateY(${turn}deg) rotateZ(${tilt}deg)`;
      const dim = layer ? 0.55 / layer : 1;
      el.animate(
        [
          { transform: at(0, 0, 1, 0, 0), opacity: dim, easing: 'cubic-bezier(.2,1.8,.4,1)' },
          { transform: at(0, hop, 1.28, 0, side * 7), opacity: dim, offset: 0.24, easing: 'cubic-bezier(.75,0,.15,1)' },
          { transform: at(dx, dy, k, 360, 0), opacity: layer ? 0 : 1 },
        ],
        { duration: FLY, delay: i * STEP + layer * 55, fill: 'both' },
      );
    }
  });

  if (settings.flash) {
    const flash = spawn('inset:0;background:#fff;opacity:0');
    // delikatne mrugnięcie, nie oślepiający błysk
    flash.animate([{ opacity: 0.14 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
  }
  const reach = Math.max(innerWidth, innerHeight) * 1.5;
  shockwave(cx, cy, reach);
  shockwave(cx, cy, reach * 0.6, 120);
  burst(cx, cy, 40, Math.min(innerWidth, 900) * 0.5);

  gate.animate([{ backgroundColor: '#05060f' }, { backgroundColor: 'rgba(5, 6, 15, 0)' }], { duration: 650, delay: 150, easing: 'ease-in-out', fill: 'forwards' });
  gate.querySelector('.label')!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });

  // timery, nie zdarzenia animacji: w ukrytej karcie animacje stoją
  setTimeout(() => {
    to.style.visibility = '';
    flyers.forEach((el) => el.remove());
    gate.remove();
    const end = glyph(to);
    shockwave(end.left + end.width / 2, end.top + end.height / 2, end.width * 1.6);
    burst(end.left + end.width / 2, end.top + end.height / 2, 24, end.width * 0.55);
    to.animate([{ scale: '1.09' }, { scale: '1' }], { duration: 360, easing: 'cubic-bezier(.2,1.7,.35,1)' });
  }, (text.length - 1) * STEP + FLY + 40);
}
