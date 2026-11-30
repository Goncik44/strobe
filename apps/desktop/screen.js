// Ustawienia okna na PC: jakie rozdzielczości pokazać i co przyjąć od gry.
const PRESETS = [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440]];

/** Rozmiary okna w pikselach ekranu, mniejsze niż sam ekran (równe ekranowi to po prostu pełny ekran). */
function sizesFor(screenW, screenH) {
  const fit = PRESETS.filter(([w, h]) => w < screenW && h < screenH);
  return (fit.length ? fit : PRESETS.slice(0, 1)).map(([w, h]) => `${w}x${h}`);
}

/** Zapisany albo przysłany przez grę stan: tylko znane wartości, reszta zostaje jak była. */
function merge(state, patch, sizes) {
  const fullscreen = typeof patch?.fullscreen === 'boolean' ? patch.fullscreen : state.fullscreen;
  const wanted = sizes.includes(patch?.size) ? patch.size : state.size;
  return { fullscreen, size: sizes.includes(wanted) ? wanted : sizes[sizes.length - 1] };
}

module.exports = { sizesFor, merge };
