// Dwie rzeczy z wyglądu (look.css), których samym CSS-em się nie zrobi, bo panele rysują się od zera.
// 1) podświetlenie wyboru płynnie PRZESUWA się między pozycjami, 2) kolor utworu rozlewa się na całą grę.
const ui = document.getElementById('ui')!;
const mgla = document.createElement('div');
mgla.id = 'mgla';
mgla.innerHTML = '<i></i><i></i><i></i>';
document.getElementById('stage')!.after(mgla);

const spokojnie = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement.style;

const GRUPY: Record<string, string> = {
  trudnosc: '#select .diffs .diff.sel',
  tryb: '#select .gmodes .gmode.sel',
  utwor: '#select .songs .song.sel',
  zakladka: '#settings .tab.sel',
};
/** gdzie podświetlenie BYŁO NA EKRANIE tuż przed kliknięciem — także w połowie poprzedniego ruchu */
const widziane = new Map<string, DOMRect>();
function zapamietaj() {
  for (const [nazwa, sel] of Object.entries(GRUPY)) {
    const s = ui.querySelector(`${sel} > .soczewka`);
    if (s) widziane.set(nazwa, s.getBoundingClientRect());
  }
}
// faza przechwytywania: zanim gra przerysuje panel
addEventListener('click', zapamietaj, true);
addEventListener('keydown', zapamietaj, true);

function przesun(nazwa: string, wybrany: HTMLElement | null) {
  if (!wybrany || !wybrany.offsetParent || wybrany.querySelector(':scope > .soczewka')) return;
  wybrany.parentElement!.querySelectorAll('.soczewka').forEach((x) => x.remove());
  const s = document.createElement('i');
  s.className = 'soczewka';
  s.setAttribute('aria-hidden', 'true');
  s.style.setProperty('--lc', getComputedStyle(wybrany).getPropertyValue('--dc').trim() || getComputedStyle(wybrany).getPropertyValue('--c1').trim() || '#ececf2');
  wybrany.appendChild(s);
  const przed = widziane.get(nazwa);
  if (!przed?.width || spokojnie) return;
  const teraz = s.getBoundingClientRect();
  const dx = przed.left - teraz.left;
  const dy = przed.top - teraz.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  s.animate(
    [{ transform: `translate(${dx}px, ${dy}px) scale(${przed.width / teraz.width}, ${przed.height / teraz.height})` }, { transform: 'none' }],
    { duration: 380, easing: 'cubic-bezier(.2, 1.12, .3, 1)' },
  );
}

function ustaw(nazwa: string, wartosc: string) {
  if (wartosc && root.getPropertyValue(nazwa) !== wartosc) root.setProperty(nazwa, wartosc);
}

function odswiez() {
  const select = ui.querySelector<HTMLElement>('#select');
  if (!select) return;
  // w menu i ustawieniach wraca kolor menu — poświata po utworze nie może tam zostać
  const neutralny = ui.querySelector('#menu:not(.off), #settings:not(.off)');
  ustaw('--mgla', neutralny ? '#7c6bff' : select.style.getPropertyValue('--c1'));
  for (const [nazwa, sel] of Object.entries(GRUPY)) przesun(nazwa, ui.querySelector<HTMLElement>(sel));
  const poziom = select.querySelector('.diffs .diff.sel');
  if (poziom) ustaw('--poziom', getComputedStyle(poziom).getPropertyValue('--dc').trim());
}

let czeka = false;
new MutationObserver((zmiany) => {
  // menu pulsuje w każdej klatce — to nas nie obchodzi
  if (czeka || zmiany.every((z) => (z.target as Element).id === 'menu')) return;
  czeka = true;
  queueMicrotask(() => {
    czeka = false;
    odswiez();
  });
}).observe(ui, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
