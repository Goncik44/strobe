// Wspólne zachowanie makiet: dane, przełączanie ekranów, plansza, ustawienia i profil.
// To tylko makiety do wyboru wyglądu — nic z tego nie jest podpięte do gry.

export const UTWORY = [
  { t: 'The Riddle (remix)', a: 'itzbassking', bpm: 128, g: 'Klub', best: '92,40% A', kolor: '#ff4d2e' },
  { t: 'Vixa u Donalda', a: 'Aviiler', bpm: 134, g: 'Klub', best: '88,15% B', kolor: '#1546ff' },
  { t: 'PTPA ptpe ptpi ptpo funk', a: 'DJ FZN da ZL', bpm: 130, g: 'Klub', best: '', kolor: '#00a86b' },
  { t: 'Test Signal', a: 'STROBE', bpm: 148, g: 'Klub', best: '97,02% S', kolor: '#8b2fff' },
  { t: '3 AM (freestyle)', a: 'prod. Sober', bpm: 142, g: 'Rap', best: '', kolor: '#e0a100' },
  { t: 'Rawstyle Overdrive', a: 'przykład', bpm: 155, g: 'Klub', best: '', kolor: '#e0136e' },
];
export const POZIOMY = [['Easy', 2], ['Normal', 4], ['Hard', 6], ['Insane', 7], ['Demon', 10], ['Psycho', 14]];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const spokojnie = matchMedia('(prefers-reduced-motion: reduce)').matches;

let wybrany = 0;
let naWybor = () => {};
let ekran = '';

export function wybierz(i, cicho = false) {
  wybrany = (i + UTWORY.length) % UTWORY.length;
  const u = UTWORY[wybrany];
  const pola = { tytul: u.t, autor: u.a, bpm: u.bpm, rekord: u.best || 'brak rekordu', gatunek: u.g };
  for (const [k, v] of Object.entries(pola)) $$(`[data-f="${k}"]`).forEach((e) => (e.textContent = v));
  document.documentElement.style.setProperty('--song', u.kolor);
  document.documentElement.style.setProperty('--beat', `${60 / u.bpm}s`);
  $$('[data-song]').forEach((e) => e.setAttribute('aria-selected', String(+e.dataset.song === wybrany)));
  naWybor(wybrany, u, cicho);
}

export function idz(nazwa) {
  const el = $(`[data-screen="${nazwa}"]`);
  if (!el || ekran === nazwa) return;
  const zmien = () => {
    $$('[data-screen]').forEach((s) => (s.hidden = s !== el));
    ekran = nazwa;
    document.body.dataset.ekran = nazwa;
    if (location.hash !== `#${nazwa}`) history.replaceState(null, '', `#${nazwa}`);
    el.dispatchEvent(new CustomEvent('pokaz'));
  };
  if (ekran && document.startViewTransition && !spokojnie && !document.hidden) {
    const p = document.startViewTransition(zmien);
    // przeglądarka może porzucić animację (np. karta w tle) — sam ekran i tak się zmienia
    for (const o of [p.ready, p.finished, p.updateCallbackDone]) o.catch(() => {});
  } else zmien();
}

// ---------- ustawienia i profil (te same dane, wygląd nadaje każda makieta) ----------
const suwak = (v) => `<input type="range" value="${v}" aria-label="wartość">`;
const wybor = (...o) => `<span class="seg" data-seg>${o.map((t, i) => `<button type="button" aria-pressed="${i === 0}">${t}</button>`).join('')}</span>`;
const przel = (on) => `<button type="button" class="przel" role="switch" aria-checked="${on}" aria-label="włącz lub wyłącz"></button>`;
const klawisze = `<span class="klawisze"><kbd>D</kbd><kbd>F</kbd><kbd>J</kbd><kbd>K</kbd></span>`;
const USTAWIENIA = [
  ['Gra', [['Prędkość nut', suwak(55)], ['Kierunek nut', wybor('W dół', 'W górę')], ['Wysokość linii trafienia', suwak(70)], ['Szerokość planszy', suwak(50)], ['Wielkość kółek', suwak(50)], ['Opóźnienie dźwięku', `${suwak(50)}<button type="button" class="mini">Kalibruj</button>`], ['Klawisze', klawisze]]],
  ['Dźwięk', [['Muzyka', suwak(90)], ['Efekty', suwak(60)], ['Dźwięk trafienia', wybor('Klik', 'Klask', 'Stopa', 'Brak')], ['Wibracje', przel(true)]]],
  ['Obraz', [['Grafika', wybor('Auto', 'Płynność', 'Jakość')], ['Efekty', wybor('Pełne', 'Spokojne')], ['Tło w grze', wybor('Pełne', 'Proste', 'Czarne')], ['Ściemnienie tła', suwak(15)], ['Limit klatek', wybor('Bez limitu', '60')], ['Licznik FPS', przel(false)], ['Język', wybor('Polski', 'English')]]],
  ['Dane', [['Kopia zapasowa', `<button type="button" class="mini">Zapisz do pliku</button><button type="button" class="mini">Wczytaj</button>`]]],
];
function ustawienia(box) {
  box.innerHTML = USTAWIENIA.map(([tytul, wiersze]) => `<section class="grupa"><h2>${tytul}</h2>${wiersze.map(([n, k]) => `<div class="wiersz"><span class="nazwa">${n}</span><span class="pole">${k}</span></div>`).join('')}</section>`).join('');
}

function profil(box) {
  const cel = [82, 84, 83, 88, 86, 90, 89, 93, 91, 94, 92, 96];
  const linia = cel.map((v, i) => `${(i / (cel.length - 1)) * 300},${90 - (v - 78) * 4.4}`).join(' ');
  box.innerHTML = `
    <div class="poziom"><b>Poziom 14</b><span>2 340 / 3 000 XP</span><i class="pasek"><u style="width:78%"></u></i></div>
    <div class="liczby"><div><b>126</b><span>rozegranych gier</span></div><div><b>5 h 12 min</b><span>czasu w grze</span></div><div><b>91,3%</b><span>średnia celność</span></div><div><b>+14 ms</b><span>zwykle za późno</span></div></div>
    <figure class="trend"><figcaption>Celność w ostatnich 12 grach</figcaption><svg viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="celność rośnie z 82 do 96 procent"><polyline points="${linia}"/></svg></figure>
    <ol class="ostatnie">${UTWORY.slice(0, 4).map((u, i) => `<li><span>${u.t}</span><span>${POZIOMY[(i + 2) % 5][0]}</span><b>${['96,0%', '88,2%', '92,4%', '79,5%'][i]}</b></li>`).join('')}</ol>`;
}

function wykres(box) {
  const h = [1, 2, 2, 4, 6, 9, 15, 24, 38, 52, 61, 70, 58, 44, 30, 19, 12, 8, 5, 3, 2, 1];
  box.innerHTML = h.map((v, i) => `<i style="height:${(v / 70) * 100}%;--i:${i}"></i>`).join('');
}

// ---------- plansza: nuty lecą same, klawisze i palec rozświetlają tory ----------
function plansza(canvas, styl) {
  const g = canvas.getContext('2d');
  const demo = canvas.dataset.board === 'demo';
  const wcisniete = [0, 0, 0, 0];
  const blysk = [0, 0, 0, 0];
  let nuty = [], t = 0, ostatni = 0, nastepna = 0, nr = 0, combo = 0, wynik = 0, ocena = 9;
  const wzor = [0, 1, 2, 3, 2, 1, 3, 0, 1, 2, 0, 3];
  const szybkosc = 0.62; // wysokości planszy na sekundę
  const rysujNute = (x, y, w, h, c) => {
    g.fillStyle = c;
    g.beginPath();
    if (styl.ksztalt === 'pigulka') g.roundRect(x, y - h / 2, w, h, h / 2);
    else if (styl.ksztalt === 'kolo') g.arc(x + w / 2, y, Math.min(w, h * 2.4) / 2, 0, 7);
    else if (styl.ksztalt === 'kreska') g.rect(x, y - h * 0.14, w, h * 0.28);
    else g.roundRect(x, y - h / 2, w, h, 3);
    if (styl.poswiata) { g.shadowColor = c; g.shadowBlur = 24; }
    g.fill();
    g.shadowBlur = 0;
  };
  function klatka(czas) {
    requestAnimationFrame(klatka);
    const dt = Math.min(0.05, (czas - ostatni) / 1000 || 0);
    ostatni = czas;
    if (!canvas.offsetWidth) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.offsetWidth, h = canvas.offsetHeight;
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    t += dt;
    const takt = 60 / UTWORY[wybrany].bpm;
    const linia = h * 0.82, lw = w / 4, nh = Math.max(14, h * 0.028);
    while (nastepna < t + 1.6) { nuty.push({ tor: wzor[nr % wzor.length], t: nastepna + 1.2 }); nastepna += nr % 5 === 4 ? takt / 2 : takt; nr++; }
    g.strokeStyle = styl.tory;
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(Math.round(i * lw) + 0.5, 0); g.lineTo(Math.round(i * lw) + 0.5, h); g.stroke(); }
    for (let i = 0; i < 4; i++) {
      const s = Math.max(wcisniete[i], blysk[i]);
      if (s > 0.01) {
        const gr = g.createLinearGradient(0, linia, 0, linia - h * 0.35);
        gr.addColorStop(0, styl.nuty[i]);
        gr.addColorStop(1, 'transparent');
        g.globalAlpha = s * 0.32;
        g.fillStyle = gr;
        g.fillRect(i * lw, linia - h * 0.35, lw, h * 0.35);
        g.globalAlpha = 1;
      }
      blysk[i] = Math.max(0, blysk[i] - dt * 4);
    }
    g.fillStyle = styl.linia;
    g.fillRect(0, linia - 1, w, 2);
    nuty = nuty.filter((n) => {
      if (t >= n.t) { blysk[n.tor] = 1; combo++; wynik += 1340; ocena = 0; return false; }
      const y = linia - (n.t - t) * szybkosc * h;
      if (y > -nh) rysujNute(n.tor * lw + lw * 0.12, y, lw * 0.76, nh, styl.nuty[n.tor]);
      return true;
    });
    ocena += dt;
    if (demo) {
      if (ocena < 0.4) { // napis na planszy demo — tak jak w obecnym menu
        g.globalAlpha = Math.min(1, (0.4 - ocena) * 4);
        g.font = `700 ${h * 0.05}px sans-serif`;
        g.fillStyle = styl.linia;
        g.textAlign = 'center';
        g.fillText('X L I V', w / 2, h * 0.5);
        g.globalAlpha = 1;
      }
    } else {
      $$('[data-combo]').forEach((e) => (e.textContent = combo));
      $$('[data-score]').forEach((e) => (e.textContent = wynik.toLocaleString('pl')));
      $$('[data-judge]').forEach((e) => (e.style.opacity = Math.max(0, 1 - ocena * 3)));
      $$('[data-prog]').forEach((e) => (e.style.transform = `scaleX(${Math.min(1, t / 90)})`));
    }
  }
  if (!demo) {
    const klaw = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
    addEventListener('keydown', (e) => { const i = klaw.indexOf(e.code); if (i >= 0) wcisniete[i] = 1; });
    addEventListener('keyup', (e) => { const i = klaw.indexOf(e.code); if (i >= 0) wcisniete[i] = 0; });
    const tor = (e) => Math.min(3, Math.max(0, Math.floor((e.offsetX / canvas.offsetWidth) * 4)));
    canvas.addEventListener('pointerdown', (e) => { blysk[tor(e)] = 1; });
  }
  requestAnimationFrame(klatka);
}

export function start({ styl, onSelect = () => {} }) {
  naWybor = onSelect;
  $$('[data-ustawienia]').forEach(ustawienia);
  $$('[data-profil]').forEach(profil);
  $$('[data-wykres]').forEach(wykres);
  $$('[data-poziomy]').forEach((b) => (b.innerHTML = POZIOMY.map(([n, l], i) => `<button type="button" aria-pressed="${i === 2}">${n}<small>${l}</small></button>`).join('')));
  $$('canvas[data-board]').forEach((c) => plansza(c, styl));
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-go], [data-song], [data-seg] button, [data-poziomy] button, [role="switch"]');
    if (!el) return;
    if (el.dataset.go) idz(el.dataset.go);
    else if (el.dataset.song !== undefined) wybierz(+el.dataset.song);
    else if (el.getAttribute('role') === 'switch') el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true'));
    else [...el.parentElement.children].forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape') idz(ekran === 'gra' || ekran === 'wyniki' ? 'utwory' : 'menu');
    if (ekran !== 'utwory') return;
    const krok = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code];
    if (krok) { e.preventDefault(); wybierz(wybrany + krok); }
    else if (e.code === 'Enter') { e.preventDefault(); idz('gra'); }
  });
  addEventListener('hashchange', () => idz(location.hash.slice(1) || 'menu'));
  wybierz(0, true);
  idz(location.hash.slice(1) || 'menu');
  if (!ekran) idz('menu');
}
