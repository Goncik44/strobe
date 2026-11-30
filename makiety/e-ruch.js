// Makieta E: dwie rzeczy, których samym CSS-em się nie zrobi, bo gra przerysowuje panele od zera.
// 1) podświetlenie wyboru płynnie PRZESUWA się między pozycjami, 2) kolor utworu rozlewa się na całą grę.
const ui = document.getElementById('ui');
const mgla = document.createElement('div');
mgla.id = 'mgla';
mgla.innerHTML = '<i></i><i></i><i></i>';
document.getElementById('stage').after(mgla);

const spokojnie = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement.style;
/** ostatnie położenie podświetlenia w każdej grupie */
const byly = new Map();

function przesun(nazwa, wybrany) {
  if (!wybrany || !wybrany.offsetParent) return;
  const teraz = { x: wybrany.offsetLeft, y: wybrany.offsetTop, w: wybrany.offsetWidth, h: wybrany.offsetHeight, kolor: getComputedStyle(wybrany).getPropertyValue('--dc').trim() || getComputedStyle(wybrany).getPropertyValue('--c1').trim() || '#ececf2' };
  const przed = byly.get(nazwa);
  let s = wybrany.querySelector(':scope > .soczewka');
  const nowa = !s;
  if (nowa) {
    wybrany.parentElement.querySelectorAll('.soczewka').forEach((x) => x.remove());
    s = document.createElement('i');
    s.className = 'soczewka';
    s.setAttribute('aria-hidden', 'true');
    wybrany.appendChild(s);
  }
  s.style.setProperty('--lc', teraz.kolor);
  byly.set(nazwa, teraz);
  if (!nowa || !przed || spokojnie || (przed.x === teraz.x && przed.y === teraz.y)) return;
  s.animate(
    [
      { transform: `translate(${przed.x - teraz.x}px, ${przed.y - teraz.y}px) scale(${przed.w / teraz.w}, ${przed.h / teraz.h})`, '--lc': przed.kolor },
      { transform: 'none', '--lc': teraz.kolor },
    ],
    { duration: 750, easing: getComputedStyle(document.documentElement).getPropertyValue('--sprezyna').trim() || 'ease-out' },
  );
}

function odswiez() {
  const select = ui.querySelector('#select');
  if (!select) return;
  const kolor = select.style.getPropertyValue('--c1');
  if (kolor && root.getPropertyValue('--mgla') !== kolor) root.setProperty('--mgla', kolor);
  przesun('trudnosc', select.querySelector('.diffs .diff.sel'));
  przesun('tryb', select.querySelector('.gmodes .gmode.sel'));
  przesun('utwor', select.querySelector('.songs .song.sel'));
  przesun('zakladka', ui.querySelector('#settings .tab.sel'));
  const poziom = select.querySelector('.diffs .diff.sel');
  if (poziom) {
    const c = getComputedStyle(poziom).getPropertyValue('--dc').trim();
    if (root.getPropertyValue('--poziom') !== c) root.setProperty('--poziom', c);
  }
}

let czeka = false;
new MutationObserver((zmiany) => {
  // menu pulsuje w każdej klatce — to nas nie obchodzi
  if (czeka || zmiany.every((z) => z.target.id === 'menu')) return;
  czeka = true;
  queueMicrotask(() => {
    czeka = false;
    odswiez();
  });
}).observe(ui, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
