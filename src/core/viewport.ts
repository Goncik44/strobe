// iOS 26, aplikacja ze skrótu: okno bywa niższe od ekranu dokładnie o pasek stanu i na dole zostaje
// czarny pas (błąd WebKita). Wtedy rozciągamy grę na cały ekran (--app-h, reguły w look.css).
export function needsStretch(standalone: boolean, inner: [number, number], screenSize: [number, number], insetTop: number): number {
  const [w, h] = inner;
  const full = Math.max(...screenSize); // iOS nie obraca screen.width/height
  const missing = full - h;
  return standalone && h > w && insetTop > 0 && missing > 1 && missing <= insetTop + 2 ? full : 0;
}

export function fitIosScreen() {
  if ((navigator as { standalone?: boolean }).standalone !== true) return;
  const root = document.documentElement;
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top)';
  const apply = () => {
    // po rozciągnięciu innerHeight może już równać się ekranowi, więc w pionie raz włączone zostaje
    if (innerWidth > innerHeight) return root.classList.remove('tall');
    const full = needsStretch(true, [innerWidth, innerHeight], [screen.width, screen.height], parseFloat(getComputedStyle(probe).paddingTop) || 0);
    if (!full) return;
    root.style.setProperty('--app-h', `${full}px`);
    root.classList.add('tall');
  };
  apply();
  addEventListener('resize', apply); // przed nasłuchem sceny, bo rejestrowany wcześniej
}
