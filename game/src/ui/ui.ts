import { leave } from './motion';
import { canFullscreen, desktop, type ScreenState } from '../core/shell';
import { startDemo } from './demo';
import { L, LOCALE, type Lang } from '../i18n';
import { DIFFICULTIES, MAX_SONG_SECONDS, TITLE } from '../config';
import { audio } from '../audio/engine';
import { input } from '../core/input';
import { activeMods, changesPlay, hasKeyboard, GAME_MODES, getRecord, HIT_SOUNDS, UI_SOUNDS, recordId, MOD_LIST, prettyKey, resetSettings, saveSettings, settings, TEMPOS, type GameMode, type Quality, type Settings } from '../core/settings';
import { levelsFor, type SongMeta } from '../songs';
import { CATEGORIES, categoryOf, LOOKS, themeFor, type Category } from '../themes';
import type { Gameplay } from '../game/gameplay';

type H = HTMLElement;
export function h(tag: string, cls = '', html = ''): H {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function hoverSfx(root: H) {
  root.querySelectorAll('button').forEach((b) => b.addEventListener('pointerenter', () => audio.ready && audio.sfx.hover()));
}

/** Kafelki modów (w ustawieniach i w oknie na liście utworów). */
/** mody pogrupowane tematami (klucze z MOD_LIST) */
const MOD_GROUPS: [string, string[]][] = [
  [L('Challenge', 'Wyzwanie'), ['sudden', 'hidden', 'noFail']],
  [L('Notes', 'Nuty'), ['mirror', 'random', 'noHolds']],
  [L('Lanes', 'Linie'), ['lanes5', 'lanes6']],
  [L('Show', 'Widowisko'), ['furia']],
];

function modPanel(changed: () => void): H {
  const box = h('div', 'mods');
  const draw = () => {
    const m = settings.mods;
    box.innerHTML = `<div class="tempo"><div><b>${L('Tempo', 'Tempo')}</b><span>${L('Faster = higher pitch too', 'Szybciej = też wyższy dźwięk')}</span></div>
        <div class="seg">${TEMPOS.map((t) => `<button type="button" class="${m.tempo === t ? 'sel' : ''}" data-t="${t}">${t}×</button>`).join('')}</div></div>
      ${MOD_GROUPS.map(([title, keys]) => `<div class="modgroup"><h4>${title}</h4><div class="modgrid">${MOD_LIST.filter(([k]) => keys.includes(k)).map(([k, name, desc]) => `<button type="button" class="modcard ${m[k] ? 'on' : ''}" data-m="${k}" aria-pressed="${m[k]}"><b>${name}</b><span>${desc}</span></button>`).join('')}</div></div>`).join('')}
      <div class="modfoot"><span class="label">${changesPlay(m) ? L('Records are not saved with mods', 'Z modami rekord się nie zapisuje') : L('Clean run — records are saved', 'Czysta gra — rekordy się zapisują')}</span>
        <button type="button" class="pill" data-off ${activeMods(m).length ? '' : 'disabled'}>${L('TURN ALL OFF', 'WYŁĄCZ WSZYSTKIE')}</button></div>`;
    hoverSfx(box);
  };
  box.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    const m = settings.mods;
    if (b.dataset.t) m.tempo = +b.dataset.t;
    else if (b.dataset.m) {
      const k = b.dataset.m as (typeof MOD_LIST)[number][0];
      m[k] = !m[k];
      // te dwa się wykluczają
      if (m[k] && k === 'noFail') m.sudden = false;
      if (m[k] && k === 'sudden') m.noFail = false;
      if (m[k] && k === 'lanes5') m.lanes6 = false;
      if (m[k] && k === 'lanes6') m.lanes5 = false;
    } else Object.assign(m, { noFail: false, mirror: false, random: false, tempo: 1, hidden: false, sudden: false, noHolds: false, furia: false, lanes5: false, lanes6: false });
    audio.sfx.click();
    saveSettings();
    changed();
    draw();
  });
  draw();
  return box;
}

export class Screen {
  el: H;
  private token = 0;
  constructor(id: string, parent: H) {
    this.el = h('div', 'screen off');
    this.el.id = id;
    parent.appendChild(this.el);
  }
  show() {
    const tk = ++this.token;
    this.el.classList.remove('off');
    requestAnimationFrame(() => requestAnimationFrame(() => { if (tk === this.token) this.el.classList.add('on'); }));
  }
  hide() {
    this.token++;
    this.el.classList.remove('on');
    this.el.classList.add('off');
  }
}

export interface MenuCbs { play(): void; settings(): void; editor(): void; fullscreen(): void; }
export function buildMenu(parent: H, cb: MenuCbs) {
  const s = new Screen('menu', parent);
  const icon = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="${d}"/></svg>`;
  s.el.innerHTML = `
    <div class="mtop"><span class="label">${TITLE} / beta v4.4</span></div>
    <div class="mcol">
      <div class="mhead">
        <div class="logo" data-t="${TITLE}" id="logo">${TITLE}</div>
        <div class="tagline"><i></i><span class="label">${L('rhythm game', 'gra rytmiczna')}</span></div>
      </div>
      <nav class="mdeck">
        <button class="mbtn play" data-a="play"><b>${L('PLAY', 'GRAJ')}</b>${icon('M8 5l11 7-11 7z')}</button>
        <button class="mbtn" data-a="settings">${icon('M4 7h10M18 7h2M4 17h4M12 17h8M16 4.5v5M10 14.5v5')}<b>${L('SETTINGS', 'USTAWIENIA')}</b></button>
        ${desktop ? `<button class="mbtn" data-a="quit">${icon('M12 3v9M6.5 6.5a8 8 0 1011 0')}<b>${L('EXIT', 'WYJŚCIE')}</b></button>` : ''}
        ${canFullscreen ? `<button class="mbtn" data-a="full">${icon('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5')}<b class="full-off">${L('FULLSCREEN', 'PEŁNY EKRAN')}</b><b class="full-on">${L('WINDOW', 'W OKNIE')}</b></button>` : ''}
      </nav>
      <button type="button" class="aboutlink" id="about">${L('about', 'o projekcie')}</button>
    </div>
    <canvas class="mart" aria-hidden="true"></canvas>
    <div class="mfoot"><span><kbd>↑</kbd><kbd>↓</kbd> ${L('select', 'wybór')}</span><span><kbd>ENTER</kbd> ${L('confirm', 'zatwierdź')}</span><span>${L('or just click', 'albo po prostu kliknij')}</span></div>`;
  startDemo(s.el.querySelector<HTMLCanvasElement>('.mart')!, s.el);
  const btns = [...s.el.querySelectorAll<H>('.mbtn')];
  let sel = 0;
  const mark = () => btns.forEach((b, i) => b.classList.toggle('sel', i === sel));
  const act = (a: string) => {
    audio.sfx.click();
    if (a === 'play') cb.play();
    else if (a === 'settings') cb.settings();
    else if (a === 'full') cb.fullscreen();
    else if (a === 'quit') desktop?.quit();
  };
  btns.forEach((b, i) => {
    b.addEventListener('pointerenter', () => { sel = i; mark(); audio.ready && audio.sfx.hover(); });
    // po zjechaniu myszą podświetlenie wraca na GRAJ, żeby kafel nie wyglądał na wciśnięty
    b.addEventListener('pointerleave', () => { sel = 0; mark(); });
    b.addEventListener('click', () => act(b.dataset.a!));
  });
  mark();
  const logo = s.el.querySelector<H>('#logo')!;
  // logo stoi; za kursorem lekko płynie tło (zorza w Stage) i plansza po prawej
  window.addEventListener('pointermove', (e) => {
    if (s.el.classList.contains('off')) return;
    s.el.style.setProperty('--tx', ((e.clientX / innerWidth - 0.5) * 2).toFixed(3));
    s.el.style.setProperty('--ty', ((e.clientY / innerHeight - 0.5) * 2).toFixed(3));
  });
  let about: H | null = null;
  const closeAbout = () => { if (about) leave(about); about = null; };
  s.el.querySelector('#about')!.addEventListener('click', () => {
    audio.sfx.click();
    about = h('div', 'ask');
    about.innerHTML = `<div class="askbox aboutbox"><div class="label">${L('ABOUT', 'O PROJEKCIE')}</div>
      <p>${TITLE} ${L('is a free browser rhythm game — no ads, accounts, installs or other slop. It has two modes, tiles and circles, and six difficulty levels.', 'to darmowa przeglądarkowa gra rytmiczna, bez reklam, kont, instalacji i innego slopu. Ma dwa tryby, kafle i kółka, oraz sześć poziomów trudności.')}</p>
      <div class="author">${L('Author:', 'Autor:')} <b>GONCIK / XLIV</b><br>${L('Testers:', 'Testerzy:')} <b>GONCIK / XLIV</b> ${L('and', 'i')} <b>G4RNEK</b></div>
      <button type="button" class="pill">${L('CLOSE', 'ZAMKNIJ')}</button></div>`;
    about.addEventListener('click', (e) => {
      if (e.target === about || (e.target as Element).closest('button')) { audio.sfx.back(); closeAbout(); }
    });
    s.el.appendChild(about);
  });
  const hide = s.hide.bind(s);
  s.hide = () => { closeAbout(); sel = 0; mark(); hide(); };
  const key = (e: KeyboardEvent) => {
    if (s.el.classList.contains('off')) return;
    if (about) {
      // otwarte okno: klawisze nie sterują menu pod spodem
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { audio.sfx.back(); closeAbout(); }
      return;
    }
    if (e.code === 'ArrowDown' || e.code === 'ArrowRight') { sel = (sel + 1) % btns.length; mark(); audio.sfx.hover(); }
    else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') { sel = (sel + btns.length - 1) % btns.length; mark(); audio.sfx.hover(); }
    else if (e.code === 'Enter' || e.code === 'Space') { e.stopImmediatePropagation(); act(btns[sel].dataset.a!); }
  };
  window.addEventListener('keydown', key);
  return Object.assign(s, { pulse(v: number) { logo.style.setProperty('--split', `${2 + v * 7}px`); s.el.style.setProperty('--beat', v.toFixed(2)); } });
}

export interface YtResult { id: string; title: string; channel: string; duration: number; }

/** komunikat importu; z `done` (0..1) pod spodem widać pasek etapu */
export type ImportStatus = (msg: string, done?: number) => void;

/** licznik znikania na element — status bywa ustawiany przez kilka wywołań `importStatus` */
const hideTimers = new WeakMap<H, number>();

/** Postęp wygląda jak pozycja na liście utworów; po dodaniu sam znika (zostaje powiadomienie i utwór). */
function importStatus(el: H): ImportStatus {
  const clear = () => {
    el.classList.remove('imp', 'wait', 'done', 'out');
    el.textContent = '';
  };
  return (msg, done) => {
    clearTimeout(hideTimers.get(el));
    // trwa praca: jest postęp albo komunikat kończy się „…” / procentami; reszta to zwykły tekst (np. błąd)
    const busy = done !== undefined || /(…|%|MB)$/.test(msg);
    if (!busy) {
      clear();
      el.textContent = msg;
      return;
    }
    if (!el.querySelector('.imp-msg')) {
      el.innerHTML = '<span class="imp-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="imp-msg" role="status"></span><b class="imp-pct"></b><span class="imp-bar" aria-hidden="true"><u></u></span>';
    }
    el.classList.remove('out');
    el.classList.add('imp');
    el.classList.toggle('wait', done === undefined);
    el.classList.toggle('done', done === 1);
    el.querySelector('.imp-msg')!.textContent = msg;
    el.querySelector('.imp-pct')!.textContent = done === undefined ? '' : `${Math.round(done * 100)}%`;
    el.querySelector<H>('.imp-bar u')!.style.width = `${(done ?? 0) * 100}%`;
    if (done === 1) {
      hideTimers.set(el, window.setTimeout(() => {
        el.classList.add('out');
        hideTimers.set(el, window.setTimeout(clear, 450));
      }, 2200));
    }
  };
}

export interface SelectCbs {
  back(): void;
  start(m: SongMeta, d: number): void;
  focus(m: SongMeta): void;
  importYt(url: string, status: ImportStatus, category: Category): Promise<void>;
  importFile(file: File, status: ImportStatus, category: Category): Promise<void>;
  setCategory(m: SongMeta, category: Category): Promise<void>;
  searchYt(query: string): Promise<YtResult[]>;
  deleteSong(m: SongMeta): Promise<void>;
}

const FAV_KEY = 'strobe.favs';
function loadFavs(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]')); } catch { return new Set(); }
}
function saveFavs(f: Set<string>) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...f])); } catch { /* ignore */ }
}

export function buildSelect(parent: H, allSongs: SongMeta[], cb: SelectCbs, serverAvailable = false) {
  const s = new Screen('select', parent);
  const all = [...allSongs];
  const favs = loadFavs();
  let filter: 'all' | 'fav' | Category = 'all';
  let songs: SongMeta[] = [];
  let cards: H[] = [];
  let idx = 0;
  let diff = 1;
  let shownId = '';
  const touch = matchMedia('(pointer: coarse)').matches;
  let settleTimer = 0;
  const trash = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/></svg>';
  const star = (on: boolean) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.6l6.1-.8z"/></svg>`;
  s.el.innerHTML = `
    <div class="panel-head"><button class="back" id="sb">← MENU</button><h2 class="h1">${L('SONGS', 'UTWORY')}</h2><nav class="cats" id="cats" aria-label="${L('Categories', 'Kategorie')}"></nav></div>
    <div class="selbody">
      <div class="songlist">
        <form class="yt" id="yt"><input id="ytu" type="text" maxlength="200" placeholder="${L('Search or paste a link…', 'Szukaj lub wklej link…')}" aria-label="${L('Search YouTube or paste a link', 'Szukaj na YouTube lub wklej link')}" spellcheck="false" autocomplete="off" enterkeyhint="search"><button type="submit" class="ytbtn" id="ytgo">${L('SEARCH', 'SZUKAJ')}</button><div class="ytst" id="ytst"></div></form>
        <div class="filerow"><button type="button" class="filebtn" id="filebtn">${L('+ ADD A FILE FROM YOUR DEVICE', '+ DODAJ PLIK Z URZĄDZENIA')}</button><input type="file" id="fileinput" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden><div class="ytst" id="filest"></div></div>
        <div class="listwrap">
          <div class="songs" id="songs"></div>
          <div class="found" id="found" hidden><div class="fhead"><span class="label">${L('YOUTUBE RESULTS', 'WYNIKI Z YOUTUBE')}</span><button class="fclose" id="fclose" aria-label="${L('Close', 'Zamknij')}">✕</button></div><div class="flist" id="flist"></div></div>
        </div>
      </div>
      <div class="detail" id="detail"></div>
    </div>`;
  const list = s.el.querySelector<H>('#songs')!;
  const detail = s.el.querySelector<H>('#detail')!;
  const catsEl = s.el.querySelector<H>('#cats')!;
  s.el.querySelector('#sb')!.addEventListener('click', () => { audio.sfx.back(); cb.back(); });
  const ytForm = s.el.querySelector<HTMLFormElement>('#yt')!;
  // wyszukiwanie/import z YouTube wymagają serwera: plugin Vite w dev albo Worker na Cloudflare.
  // Gdy serwera nie ma, zamiast chować pole mówimy wprost, że wyszukiwanie jest niedostępne —
  // ciche ukrycie wyglądało jak brak funkcji.
  const hasServer = serverAvailable;
  if (!hasServer) {
    ytForm.classList.add('offline');
    const input = ytForm.querySelector<HTMLInputElement>('#ytu')!;
    const btn = ytForm.querySelector<HTMLButtonElement>('#ytgo')!;
    input.placeholder = L('YouTube search is not available on this hosting', 'Wyszukiwanie z YouTube niedostępne na tym hostingu');
    input.setAttribute('aria-disabled', 'true');
    btn.textContent = L('SEARCH', 'SZUKAJ');
    btn.setAttribute('disabled', '');
    s.el.querySelector('#ytst')!.textContent = L('YouTube search and import are not available here — add a file from your device.', 'Szukanie i import z YouTube wymagają Workera Cloudflare — wgraj grę przez niego (npm run deploy) albo dodaj plik z dysku.');
  }
  // dodawanie z własnego pliku działa wszędzie; utwór zostaje tylko w tej przeglądarce
  const fileBtn = s.el.querySelector<HTMLButtonElement>('#filebtn')!;
  const fileIn = s.el.querySelector<HTMLInputElement>('#fileinput')!;
  const fileSt = s.el.querySelector<H>('#filest')!;
  fileBtn.addEventListener('click', () => { audio.sfx.click(); fileIn.click(); });
  fileIn.addEventListener('change', async () => {
    const file = fileIn.files?.[0];
    fileIn.value = '';
    if (!file) return;
    const category = await askCategory(file.name, null);
    if (!category) return;
    fileBtn.disabled = true;
    try {
      await cb.importFile(file, importStatus(fileSt), category);
    } catch (err) {
      importStatus(fileSt)(String((err as Error).message ?? err));
    }
    fileBtn.disabled = false;
  });
  const ytIn = s.el.querySelector<HTMLInputElement>('#ytu')!;
  const ytGo = s.el.querySelector<H>('#ytgo')!;
  const ytSt = s.el.querySelector<H>('#ytst')!;
  // bez serwera pole jest tylko informacją — wpisywanie nic nie da
  if (!hasServer) {
    ytIn.readOnly = true;
    ytIn.addEventListener('focus', () => ytIn.blur());
  }
  const found = s.el.querySelector<H>('#found')!;
  const flist = s.el.querySelector<H>('#flist')!;
  const isLink = (v: string) => /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(v);
  const say = importStatus(ytSt);
  let importing = false;
  const listWrap = s.el.querySelector<H>('#songs')!.parentElement!;
  const closeFound = () => {
    found.hidden = true;
    listWrap.classList.remove('stacked');
  };
  ['keydown', 'keyup'].forEach((ev) => ytIn.addEventListener(ev, (e) => {
    e.stopPropagation();
    if (ev === 'keydown' && (e as KeyboardEvent).code === 'Escape') { closeFound(); ytIn.blur(); }
  }));
  ytIn.addEventListener('input', () => (ytGo.textContent = isLink(ytIn.value.trim()) ? L('ADD', 'DODAJ') : L('SEARCH', 'SZUKAJ')));
  s.el.querySelector('#fclose')!.addEventListener('click', () => { audio.sfx.back(); closeFound(); });

  /** Jeden import naraz; zwraca true, gdy się udał. */
  async function runImport(url: string, category: Category) {
    if (importing) { say(L('Wait, the previous song is still being added…', 'Poczekaj, trwa dodawanie poprzedniego utworu…')); return false; }
    importing = true;
    ytForm.classList.add('working');
    try {
      await cb.importYt(/^https?:/i.test(url) ? url : `https://${url}`, say, category);
      return true;
    } catch (err) {
      say(String((err as Error).message ?? err));
      return false;
    } finally {
      importing = false;
      ytForm.classList.remove('working');
    }
  }

  function showResults(results: YtResult[]) {
    flist.innerHTML = results.length ? '' : `<div class="empty">${L('Nothing found.', 'Nic nie znaleziono.')}</div>`;
    // podpowiedź przygotowana przed wypełnianiem listy (w innym wypadku innerHTML = '' by ją usunął)
    const allLong = results.length > 0 && !results.some((r) => r.duration > 0 && r.duration <= MAX_SONG_SECONDS);
    if (allLong) {
      flist.innerHTML = `<div class="fnote">${L('All results are longer than 6 minutes — type the full title, e.g. “artist - title”.', 'Wszystkie wyniki są dłuższe niż 6 minut — wpisz pełny tytuł, np. „wykonawca - tytuł”.')}</div>`;
    }
    for (const r of results) {
      const have = all.some((m) => m.id === `yt-${r.id}` || m.id === `local-yt-${r.id}`);
      const long = r.duration > MAX_SONG_SECONDS;
      const row = h('div', 'hit');
      row.innerHTML = `<img src="https://i.ytimg.com/vi/${esc(r.id)}/mqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer">
        <div class="hmeta"><div class="ht">${esc(r.title)}</div><div class="hc">${esc(r.channel)} · ${Math.floor(r.duration / 60)}:${String(r.duration % 60).padStart(2, '0')}</div></div>
        <button class="hadd" ${have || long ? 'disabled' : ''} title="${long ? L('Longer than 6 minutes', 'Utwór dłuższy niż 6 minut') : L('Add this song', 'Dodaj ten utwór')}">${have ? L('ADDED', 'DODANE') : long ? L('TOO LONG', 'ZA DŁUGI') : L('ADD', 'DODAJ')}</button>`;
      const btn = row.querySelector<HTMLButtonElement>('.hadd')!;
      btn.addEventListener('click', async () => {
        if (importing) { say(L('Wait, the previous song is still being added…', 'Poczekaj, trwa dodawanie poprzedniego utworu…')); return; }
        audio.sfx.click();
        const category = await askCategory(r.title, null);
        if (!category) return;
        btn.disabled = true;
        btn.textContent = L('DOWNLOADING…', 'POBIERAM…');
        const ok = await runImport(`https://www.youtube.com/watch?v=${r.id}`, category);
        btn.textContent = ok ? L('ADDED', 'DODANE') : L('RETRY', 'PONÓW');
        btn.disabled = ok;
      });
      flist.appendChild(row);
    }
    found.hidden = false;
    listWrap.classList.add('stacked');
    flist.scrollTop = 0;
  }

  ytForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!hasServer) {
      say(L('YouTube search is not available here — add a file from your device.', 'Wyszukiwanie z YouTube działa po wdrożeniu na Cloudflare Workers (npm run deploy). Bez tego zostaje dodawanie plików z dysku.'));
      return;
    }
    const v = ytIn.value.trim();
    if (!v) return;
    ytIn.blur();
    if (isLink(v)) {
      const category = await askCategory(L('Song from the pasted link', 'Utwór z wklejonego linku'), null);
      if (category && (await runImport(v, category))) { ytIn.value = ''; ytGo.textContent = L('SEARCH', 'SZUKAJ'); closeFound(); }
      return;
    }
    say(L('Searching…', 'Szukam…'));
    ytGo.setAttribute('disabled', '');
    try {
      showResults(await cb.searchYt(v));
      say('');
    } catch (err) {
      say(String((err as Error).message ?? err));
    }
    ytGo.removeAttribute('disabled');
  });
  /** Zakładki: Wszystkie, Ulubione i tylko te gatunki, które mają utwory. */
  function renderTabs() {
    const tabs: ['all' | 'fav' | Category, string][] = [['all', L('All', 'Wszystkie')], ['fav', L('★ Favourites', '★ Ulubione')]];
    for (const c of CATEGORIES) if (all.some((m) => categoryOf(m) === c)) tabs.push([c, LOOKS[c].label]);
    if (!tabs.some(([id]) => id === filter)) filter = 'all';
    catsEl.innerHTML = '';
    for (const [id, label] of tabs) {
      const b = h('button', `cat ${id === filter ? 'on' : ''}`, label);
      if (id !== 'all' && id !== 'fav') b.style.setProperty('--cc', LOOKS[id].tag);
      b.addEventListener('click', () => {
        filter = id;
        audio.sfx.click();
        rebuild();
      });
      catsEl.appendChild(b);
    }
    catsEl.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // telefon: lista na cały ekran, a szczegóły utworu w panelu wysuwanym od dołu
  const narrow = matchMedia('(max-width: 700px), (max-aspect-ratio: 3/4)');
  const sheetBg = h('div', 'sheetbg');
  s.el.appendChild(sheetBg);
  const openSheet = (on: boolean) => {
    detail.style.translate = '';
    s.el.classList.toggle('sheet', on);
  };
  sheetBg.addEventListener('click', () => { audio.sfx.back(); openSheet(false); });
  /** Przeciągnięcie nagłówka panelu w dół zamyka go. */
  const swipeToClose = (head: H) => {
    let from = 0;
    let dy = 0;
    head.addEventListener('touchstart', (e) => { from = e.touches[0].clientY; dy = 0; detail.style.transition = 'none'; }, { passive: true });
    head.addEventListener('touchmove', (e) => { dy = Math.max(0, e.touches[0].clientY - from); detail.style.translate = `0 ${dy}px`; }, { passive: true });
    const end = () => {
      detail.style.transition = '';
      detail.style.translate = '';
      if (dy > 70) { audio.sfx.back(); openSheet(false); }
    };
    head.addEventListener('touchend', end);
    head.addEventListener('touchcancel', end);
  };

  /** Układa listę: ulubione na górze, opcjonalnie tylko ulubione. */
  function rebuild(keepId?: string) {
    const cur = keepId ?? songs[idx]?.id;
    renderTabs();
    songs = all.filter((m) => filter === 'all' || (filter === 'fav' ? favs.has(m.id) : categoryOf(m) === filter)).sort((x, y) => Number(favs.has(y.id)) - Number(favs.has(x.id)));
    idx = Math.max(0, songs.findIndex((m) => m.id === cur));
    list.innerHTML = '';
    cards = songs.map((m, i) => {
      const b = h('button', 'song');
      b.style.setProperty('--c1', LOOKS[categoryOf(m)].tag);
      b.innerHTML = `<div class="num">${String(i + 1).padStart(2, '0')}</div><div class="bar"></div><div><div class="t">${favs.has(m.id) ? '<span class="fv">★</span> ' : ''}${esc(m.title)}</div><div class="a">${esc(m.artist)}</div><div class="eq"><i></i><i></i><i></i><i></i><i></i></div></div>
        <div class="g">${LOOKS[categoryOf(m)].label}<b>${Math.round(m.bpm)}</b></div>`;
      // dotyk nigdy nie włącza gry od razu: na telefonie otwiera panel, na dużym ekranie tylko wybiera
      b.addEventListener('click', () => {
        if (idx !== i) { idx = i; render(true); audio.sfx.click(); }
        else if (!narrow.matches && !touch) start();
        if (narrow.matches) openSheet(true);
      });
      b.addEventListener('pointermove', (e) => { const r = b.getBoundingClientRect(); b.style.setProperty('--lx', `${e.clientX - r.left}px`); b.style.setProperty('--ly', `${e.clientY - r.top}px`); });
      list.appendChild(b);
      return b;
    });
    if (!songs.length) list.innerHTML = `<div class="empty">${filter === 'fav' ? L('No favourites yet.<br>Tap the star next to a song.', 'Brak ulubionych.<br>Kliknij gwiazdkę przy utworze.') : L('No songs yet.<br>Add a file with the button above.', 'Brak utworów.<br>Dodaj plik przyciskiem powyżej.')}</div>`;
    hoverSfx(list);
    render(!s.el.classList.contains('off'));
  }

  const start = () => { if (songs[idx]) { audio.sfx.go(); cb.start(songs[idx], diff); } };
  const setMode = (g: GameMode) => {
    settings.gameMode = g;
    saveSettings();
    audio.sfx.click();
    render();
  };
  const toggleFav = () => {
    const m = songs[idx];
    if (!m) return;
    if (favs.has(m.id)) favs.delete(m.id); else favs.add(m.id);
    saveFavs(favs);
    audio.sfx.click();
    rebuild(m.id);
  };

  function render(focus = false) {
    const m = songs[idx];
    cards.forEach((c, i) => c.classList.toggle('sel', i === idx));
    if (!m) { detail.innerHTML = ''; return; }
    const cat = categoryOf(m);
    s.el.style.setProperty('--c1', LOOKS[cat].tag);
    // wjazd panelu tylko przy zmianie utworu — nie przy każdym kliknięciu trudności czy modów
    detail.classList.toggle('swap', m.id !== shownId);
    shownId = m.id;
    const rec = getRecord(recordId(m.id, settings.gameMode), diff);
    const levels = settings.gameMode !== 'tiles' ? [m.levels[0], m.levels[2], m.levels[3], m.levels[3] + 1, m.levels[3] + 3, (m.levels[3] + 1) * 2] : levelsFor(m.levels);
    const fav = favs.has(m.id);
    const canDel = m.id.startsWith('local-') || (hasServer && m.id.startsWith('yt-'));
    const on = activeMods(settings.mods);
    detail.innerHTML = `
      <div class="shead">
        <i class="grab"></i>
        <div class="label genre">${LOOKS[cat].label}</div>
        <div class="big">${esc(m.title)}</div>
        <div class="art"><span>${esc(m.artist)}</span><span>${Math.round(m.bpm)} BPM</span></div>
        <button type="button" class="dclose" id="dclose" aria-label="${L('Close', 'Zamknij')}">✕</button>
      </div>
      <div class="dpanel">
      <div class="flabel">${L('Game mode', 'Tryb gry')}</div>
      <div class="gmodes" role="group" aria-label="${L('Game mode', 'Tryb gry')}">${GAME_MODES.map(([id, name]) => `<button type="button" class="gmode ${settings.gameMode === id ? 'sel' : ''}" data-g="${id}" aria-pressed="${settings.gameMode === id}">${name}</button>`).join('')}</div>
      <div class="flabel">${L('Difficulty', 'Trudność')}</div>
      <div class="diffs">${DIFFICULTIES.map((d, i) => `<button class="diff ${i === 4 ? 'demon ' : i === 5 ? 'psycho ' : ''}${i === diff ? 'sel' : ''}" style="--lv:${Math.min(100, levels[i] * 7)}%" data-d="${i}"><span class="dn">${d}</span><b>${levels[i]}</b><span class="dm" aria-hidden="true">${DIFFICULTIES.map((_, k) => `<i${k <= i ? ' class="lit"' : ''} style="--k:${k}"></i>`).join('')}</span></button>`).join('')}</div>
      <div class="flabel">${L('Mods', 'Mody')}</div>
      <div class="modline"><button type="button" class="modbtn ${on.length ? 'on' : ''}" id="mods" title="${esc(on.join(', '))}"><span class="mlabel">${L('MODS', 'MODY')}</span><span class="chips">${on.length ? on.slice(0, 3).map((n) => `<i>${n}</i>`).join('') + (on.length > 3 ? `<i>+${on.length - 3}</i>` : '') : `<em>${L('None', 'Brak')}</em>`}</span><b>›</b></button></div>
      <div class="record ${rec ? '' : 'none'}">${rec ? `${L('BEST', 'REKORD')} <em>${Math.round(rec.score).toLocaleString(LOCALE)}</em> · ${(rec.accuracy * 100).toFixed(2)}% · <em>${rec.rank}</em> · ${rec.maxCombo}x` : L('NO RECORD YET', 'BRAK REKORDU')}</div>
      <div class="actions"><button class="cta" id="go">START</button>
        <button class="pill fvb ${fav ? 'on' : ''}" id="fv" aria-label="${L('Favourite', 'Ulubiony')}" title="${L('Favourite', 'Ulubiony')}">${star(fav)}<span>${fav ? L('SAVED', 'ZAPISANY') : L('FAVOURITE', 'ULUBIONY')}</span></button>
        ${canDel ? `<button class="pill catb" id="cat" aria-label="${L('Change genre', 'Zmień gatunek')}" title="${L('Change genre', 'Zmień gatunek')}"><i></i><span>${LOOKS[cat].label.toUpperCase()} ▾</span></button><button class="pill del" id="dl" aria-label="${L('Delete song', 'Usuń utwór')}" title="${L('Delete song', 'Usuń utwór')}">${trash}<span>${L('DELETE', 'USUŃ')}</span></button>` : ''}</div>
      </div>
      <div class="hint"><span><kbd>←</kbd><kbd>→</kbd> ${L('difficulty', 'trudność')}</span><span><kbd>↑</kbd><kbd>↓</kbd> ${L('song', 'utwór')}</span><span><kbd>M</kbd> ${L('mode', 'tryb')}</span><span><kbd>F</kbd> ${L('favourite', 'ulubiony')}</span><span><kbd>ENTER</kbd> start</span><span><kbd>ESC</kbd> ${L('back', 'wstecz')}</span></div>`;
    detail.querySelectorAll<H>('.diff').forEach((b) => b.addEventListener('click', () => { diff = +b.dataset.d!; audio.sfx.click(); render(); }));
    detail.querySelectorAll<H>('.gmode').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.g as GameMode)));
    detail.querySelector('#go')!.addEventListener('click', start);
    detail.querySelector('#dclose')!.addEventListener('click', () => { audio.sfx.back(); openSheet(false); });
    swipeToClose(detail.querySelector<H>('.shead')!);
    detail.querySelector('#fv')!.addEventListener('click', toggleFav);
    detail.querySelector('#mods')!.addEventListener('click', () => { audio.sfx.click(); askMods(); });
    detail.querySelector('#dl')?.addEventListener('click', () => { audio.sfx.back(); askDelete(m); });
    detail.querySelector('#cat')?.addEventListener('click', async () => {
      audio.sfx.click();
      const next = await askCategory(m.title, categoryOf(m), true);
      if (!next || next === categoryOf(m)) return;
      try {
        await cb.setCategory(m, next);
      } catch (e) {
        say(String((e as Error).message ?? e));
        return;
      }
      m.category = next;
      settled();
      rebuild(m.id);
    });
    hoverSfx(detail);
    cards[idx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (focus) cb.focus(m);
  }
  /** Wybór gatunku (4 kafelki w kolorach motywów). Zwraca null po anulowaniu. */
  function askCategory(title: string, preselect: Category | null, current = false): Promise<Category | null> {
    closeAsk?.();
    return new Promise((resolve) => {
      const box = h('div', 'ask');
      box.innerHTML = `<div class="askbox catask"><div class="label">${current ? L('CHANGE GENRE', 'ZMIEŃ GATUNEK') : L('WHAT GENRE IS IT?', 'JAKI TO GATUNEK?')}</div><div class="askt">${esc(title)}</div>
        <div class="catgrid">${CATEGORIES.map((c) => `<button class="ctile ${c === preselect ? 'pre' : ''}" data-c="${c}" style="--ca:${themeFor(c).a};--cb:${themeFor(c).b}">
          <b>${LOOKS[c].label}</b><span>${LOOKS[c].hint}</span>${c === preselect ? `<em>${L('now', 'teraz')}</em>` : ''}</button>`).join('')}</div>
        <button class="pill cancel" data-a="no">${L('CANCEL', 'ANULUJ')}</button></div>`;
      const done = (v: Category | null) => {
        leave(box);
        closeAsk = null;
        resolve(v);
      };
      closeAsk = () => done(null);
      box.addEventListener('click', (e) => {
        const el = (e.target as Element).closest<H>('[data-c], [data-a]');
        if (el?.dataset.c) { audio.sfx.click(); done(el.dataset.c as Category); }
        else if (e.target === box || el?.dataset.a === 'no') { audio.sfx.back(); done(null); }
      });
      s.el.appendChild(box);
    });
  }

  function askMods() {
    closeAsk?.();
    const box = h('div', 'ask');
    box.innerHTML = `<div class="askbox modask"><div class="label">${L('MODS', 'MODY')}</div></div>`;
    const inner = box.firstElementChild as H;
    inner.appendChild(modPanel(() => {}));
    inner.appendChild(h('button', 'pill', L('DONE', 'GOTOWE'))).setAttribute('data-a', 'no');
    const close = () => { leave(box); closeAsk = null; render(); };
    closeAsk = close;
    box.addEventListener('click', (e) => {
      // kafelki przerysowują się w trakcie kliknięcia, więc sprawdzamy tylko tło i „GOTOWE”
      if (e.target === box || (e.target as H).dataset.a === 'no') { audio.sfx.back(); close(); }
    });
    s.el.appendChild(box);
  }

  /** Okno potwierdzenia (na telefonie wysuwa się od dołu). */
  let closeAsk: (() => void) | null = null;
  function askDelete(m: SongMeta) {
    closeAsk?.();
    const box = h('div', 'ask');
    box.innerHTML = `<div class="askbox"><div class="label">${L('DELETE THIS SONG?', 'USUNĄĆ UTWÓR?')}</div><div class="askt">${esc(m.title)}</div>
      <p>${m.id.startsWith('local-') ? L('The song will be removed from this browser (the file on your device stays).', 'Utwór zniknie z pamięci tej przeglądarki (plik na urządzeniu zostaje).') : L('The file and beatmap will be deleted from disk. This cannot be undone.', 'Plik i beatmapa znikną z dysku. Tego nie da się cofnąć.')}</p><div class="askerr"></div>
      <div class="askbtns"><button class="pill" data-a="no">${L('CANCEL', 'ANULUJ')}</button><button class="pill yes" data-a="yes">${trash}<span>${L('DELETE', 'USUŃ')}</span></button></div></div>`;
    const close = () => { leave(box); closeAsk = null; };
    closeAsk = close;
    box.addEventListener('click', async (e) => {
      const act = (e.target as Element).closest<H>('[data-a]')?.dataset.a;
      if (e.target === box || act === 'no') { audio.sfx.back(); close(); return; }
      if (act !== 'yes') return;
      const yes = box.querySelector<HTMLButtonElement>('.yes')!;
      yes.disabled = true;
      try {
        await cb.deleteSong(m);
        close();
        openSheet(false);
        await removeSong(m);
      } catch (err) {
        yes.disabled = false;
        box.querySelector('.askerr')!.textContent = String((err as Error).message ?? err);
      }
    });
    s.el.appendChild(box);
  }

  /** Karta płynnie znika, reszta listy zostaje na miejscu (bez ponownego „wjazdu”). */
  async function removeSong(m: SongMeta) {
    const at = songs.findIndex((x) => x.id === m.id);
    const card = cards[at];
    if (card) await card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-60px)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
    const next = songs[at + 1] ?? songs[at - 1];
    const top = list.scrollTop;
    const i = all.findIndex((x) => x.id === m.id);
    if (i >= 0) all.splice(i, 1);
    favs.delete(m.id);
    saveFavs(favs);
    settled();
    rebuild(next?.id);
    list.scrollTop = top;
  }

  const settled = () => { clearTimeout(settleTimer); s.el.classList.add('static'); };
  const baseShow = s.show.bind(s);
  s.show = () => {
    clearTimeout(settleTimer);
    s.el.classList.remove('static');
    openSheet(false);
    baseShow();
    settleTimer = window.setTimeout(settled, 800);
  };
  const baseHide = s.hide.bind(s);
  s.hide = () => { closeAsk?.(); baseHide(); };

  const key = (e: KeyboardEvent) => {
    if (s.el.classList.contains('off')) return;
    if (closeAsk) {
      if (e.code === 'Escape') { e.stopImmediatePropagation(); closeAsk(); }
      return;
    }
    if (!found.hidden) {
      // otwarte wyniki: klawisze nie sterują listą pod spodem
      if (e.code === 'Escape') { e.stopImmediatePropagation(); audio.sfx.back(); closeFound(); }
      return;
    }
    if (e.code === 'Escape') {
      e.stopImmediatePropagation();
      audio.sfx.back();
      if (narrow.matches && s.el.classList.contains('sheet')) openSheet(false);
      else cb.back();
      return;
    }
    if (!songs.length) return;
    if (e.code === 'ArrowDown') { idx = (idx + 1) % songs.length; audio.sfx.hover(); render(true); }
    else if (e.code === 'ArrowUp') { idx = (idx + songs.length - 1) % songs.length; audio.sfx.hover(); render(true); }
    else if (e.code === 'ArrowRight') { diff = Math.min(DIFFICULTIES.length - 1, diff + 1); audio.sfx.hover(); render(); }
    else if (e.code === 'ArrowLeft') { diff = Math.max(0, diff - 1); audio.sfx.hover(); render(); }
    else if (e.code === 'KeyF') toggleFav();
    else if (e.code === 'KeyM') setMode(GAME_MODES[(GAME_MODES.findIndex(([id]) => id === settings.gameMode) + 1) % GAME_MODES.length][0]);
    else if (e.code === 'Enter') { e.stopImmediatePropagation(); start(); }
  };
  window.addEventListener('keydown', key);
  hoverSfx(s.el);
  rebuild();
  /** Nowy utwór od razu na liście (bez przeładowania strony). */
  const addSong = (m: SongMeta) => {
    const i = all.findIndex((x) => x.id === m.id);
    if (i >= 0) all[i] = m; else all.push(m);
    filter = 'all';
    settled();
    rebuild(m.id);
  };
  return Object.assign(s, { addSong, current: () => songs[idx], refresh: () => render(), focusCurrent: () => songs[idx] && cb.focus(songs[idx]) });
}

// ---------------- settings ----------------
export function buildSettings(parent: H, cb: { fullscreen(): void; diagnose(): void; back(): void; changed(): void; calibrate(on: boolean, onTap: (offMs: number) => void): void }) {
  const s = new Screen('settings', parent);
  const tabs: [string, string, string][] = [
    [L('Controls', 'Sterowanie'), L('keys', 'klawisze'), 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8'],
    [L('Game', 'Gra'), L('language, speed, timing', 'język, prędkość, timing'), 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3'],
    [L('Sound', 'Dźwięk'), L('volume, hit sounds', 'głośność, kliknięcia'), 'M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6M19 6a8 8 0 010 12'],
    [L('Graphics', 'Grafika'), L('quality, effects', 'jakość, efekty'), 'M3 5h18v12H3zM9 21h6M12 17v4'],
  ];
  let tab = 0;
  s.el.innerHTML = `
    <div class="panel-head"><button class="back" id="stb">← MENU</button><h2 class="h1">${L('SETTINGS', 'USTAWIENIA')}</h2></div>
    <div class="setbody"><div class="tabs" id="tabs"></div><div class="setpane" id="pane"></div></div>`;
  const tabsEl = s.el.querySelector<H>('#tabs')!;
  const pane = s.el.querySelector<H>('#pane')!;
  s.el.querySelector('#stb')!.addEventListener('click', () => { audio.sfx.back(); cb.back(); });
  tabs.forEach(([name, sub, icon], i) => {
    const b = h('button', 'tab', `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg><span><b>${name}</b><em>${sub}</em></span>`);
    b.addEventListener('click', () => { tab = i; audio.sfx.click(); render(); });
    tabsEl.appendChild(b);
  });
  const commit = () => { saveSettings(); cb.changed(); };

  const row = (name: string, desc: string, ctl: H) => {
    const r = h('div', 'row');
    r.innerHTML = `<div><div class="n">${name}</div><div class="d">${desc}</div></div>`;
    r.appendChild(ctl);
    return r;
  };
  /** karta z tytułem i wierszami */
  const group = (title: string, ...rows: (H | string)[]) => {
    const g = h('section', 'sgroup', `<h3>${title}</h3>`);
    g.append(...rows);
    return g;
  };
  const button = (label: string, click: () => void) => {
    const b = h('button', 'pill', label);
    b.addEventListener('click', () => { audio.sfx.click(); click(); });
    return b;
  };
  const slider = (get: () => number, set: (v: number) => void, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const w = h('div', 'slider');
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(get());
    const out = h('output');
    const upd = () => { out.textContent = fmt(+inp.value); inp.style.setProperty('--p', `${((+inp.value - min) / (max - min)) * 100}%`); };
    inp.addEventListener('input', () => { set(+inp.value); upd(); commit(); });
    inp.addEventListener('change', () => audio.ready && audio.sfx.hit());
    upd();
    w.append(inp, out);
    return w;
  };
  const toggle = (get: () => boolean, set: (v: boolean) => void) => {
    const t = h('button', 'toggle' + (get() ? ' on' : ''));
    t.addEventListener('click', () => { set(!get()); t.classList.toggle('on', get()); audio.sfx.click(); commit(); });
    return t;
  };
  const seg = <T extends string>(opts: [T, string][], get: () => T, set: (v: T) => void) => {
    const d = h('div', 'seg');
    opts.forEach(([v, l]) => {
      const b = h('button', get() === v ? 'sel' : '', l);
      b.addEventListener('click', () => { set(v); d.querySelectorAll('button').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); audio.sfx.click(); commit(); });
      d.appendChild(b);
    });
    return d;
  };

  const resetBtn = (fields: (keyof Settings)[], label: string = L('RESTORE DEFAULTS', 'PRZYWRÓĆ DOMYŚLNE')) => {
    const b = h('button', 'pill reset', label);
    b.addEventListener('click', () => { resetSettings(fields); input.rebuild(); cb.changed(); audio.sfx.click(); render(); });
    return b;
  };

  /** Kliknięty przycisk czeka na klawisz (Esc anuluje). */
  const listen = (b: H, assign: (code: string) => void) => {
    b.addEventListener('click', () => {
      // inny przycisk czekał na klawisz: przywracamy mu napis
      pane.querySelectorAll<H>('.cap').forEach((x) => { x.classList.remove('cap'); x.textContent = x.dataset.was!; });
      b.dataset.was = b.textContent!;
      b.textContent = L('PRESS…', 'NACIŚNIJ…'); b.classList.add('cap');
      input.capture((code) => {
        if (code !== 'Escape') {
          assign(code);
          input.rebuild(); commit();
        }
        render();
      });
    });
  };

  /** Tylko aplikacja na PC: pełny ekran albo okno w wybranej rozdzielczości. */
  let redrawScreen = (_: ScreenState) => {};
  const screenGroup = () => {
    const g = group(L('Screen', 'Ekran'));
    redrawScreen = (st) => {
      g.querySelectorAll('.row').forEach((r) => r.remove());
      const apply = (patch: { fullscreen?: boolean; size?: string }) => void desktop!.set(patch).then(redrawScreen);
      const mode = row(L('Display mode', 'Tryb wyświetlania'), 'F11', seg<'full' | 'window'>([['full', L('FULLSCREEN', 'PEŁNY EKRAN')], ['window', L('WINDOW', 'W OKNIE')]], () => (st.fullscreen ? 'full' : 'window'), (v) => apply({ fullscreen: v === 'full' })));
      const size = row(L('Resolution', 'Rozdzielczość'), st.fullscreen ? L('Picking one switches to a window; fullscreen uses the monitor’s own', 'Wybór przełącza w okno; pełny ekran ma rozdzielczość monitora') : L('Window size', 'Rozmiar okna'), seg<string>(st.sizes.map((v) => [v, v.replace('x', '×')]), () => (st.fullscreen ? '' : st.size), (v) => apply({ size: v, fullscreen: false })));
      size.classList.add('wide');
      g.append(mode, size);
    };
    void desktop!.get().then(redrawScreen);
    return g;
  };
  desktop?.onChange((st) => redrawScreen(st)); // F11

  function render() {
    // bez klawiatury (telefon) zakładka sterowania nie ma czego pokazać
    if (tab === 0 && !hasKeyboard()) tab = 1;
    input.cancelCapture();
    [...tabsEl.children].forEach((c, i) => c.classList.toggle('sel', i === tab));
    pane.innerHTML = '';
    cb.calibrate(false, () => {});
    if (tab === 0) {
      const wrap = h('div', 'keys');
      const arrows = [1, 2, 3, 4].map((i) => `${L('LANE', 'TOR')} ${i}`);
      for (let l = 0; l < 4; l++) {
        const col = h('div', 'keycol');
        col.appendChild(h('div', 'ar', arrows[l]));
        for (let slot = 0; slot < 2; slot++) {
          const b = h('button', 'keybtn', prettyKey(settings.keys[l][slot] ?? '—'));
          listen(b, (code) => {
            settings.keys.forEach((arr) => arr.forEach((c, i) => { if (c === code) arr[i] = ''; }));
            settings.keys[l][slot] = code;
          });
          col.appendChild(b);
        }
        wrap.appendChild(col);
      }
      /** klawisze dla 5/6 linii: po jednym na tor; zajęty klawisz zamienia się miejscami */
      const wide = (n: 5 | 6) => {
        const keys = n === 5 ? settings.keys5 : settings.keys6;
        const box = h('div', 'kbds');
        keys.forEach((code, lane) => {
          const b = h('button', 'keybtn', prettyKey(code));
          b.setAttribute('aria-label', `${L('LANE', 'TOR')} ${lane + 1}`);
          listen(b, (next) => {
            const taken = keys.indexOf(next);
            if (taken >= 0) keys[taken] = keys[lane];
            keys[lane] = next;
          });
          box.appendChild(b);
        });
        const r = row(L(`${n} lanes`, `${n} linii`), L('Used with the mod', 'Działają z modem'), box);
        r.classList.add('wide');
        return r;
      };
      pane.append(
        group(L('Your keys, 4 lanes', 'Twoje klawisze, 4 tory'), wrap, h('div', 'hint', L('Click a key, then press the new one. On a phone you tap the lanes.', 'Kliknij klawisz i naciśnij nowy. Na telefonie dotykasz torów.'))),
        group(L('Extra lanes', 'Więcej linii'), wide(5), wide(6)),
        resetBtn(['keys', 'keys5', 'keys6']),
      );
    } else if (tab === 1) {
      const cal = h('div', 'calbox');
      cal.innerHTML = `<div class="n">${L('Calibration', 'Kalibracja')}</div>
        <div class="d">${L('Start it, then tap SPACE or the screen along with the clicks. After 8 taps the offset sets itself.', 'Uruchom, a potem stukaj SPACJĘ lub ekran równo z kliknięciem. Po 8 stuknięciach offset ustawi się sam.')}</div>
        <div class="calbar" id="calbar"></div><div class="btns"><button class="pill" id="calgo">START</button><span class="label" id="calout"></span></div>`;
      pane.append(
        group(L('Language / Język', 'Język / Language'),
          row(L('Language', 'Język'), L('The page reloads after switching', 'Po zmianie strona się przeładuje'), seg<Lang>([['en', 'ENGLISH'], ['pl', 'POLSKI']], () => settings.lang, (v) => {
            if (v === settings.lang) return;
            settings.lang = v;
            setTimeout(() => location.reload(), 200);
          })),
        ),
        group(L('Notes', 'Nuty'),
          row(L('Note speed', 'Prędkość nut'), L('Higher = faster notes', 'Im wyżej, tym nuty szybsze'), slider(() => settings.scrollSpeed, (v) => (settings.scrollSpeed = v), 2, 14, 0.5, (v) => v.toFixed(1))),
          row(L('Direction', 'Kierunek'), L('Where the hit line is', 'Gdzie leży linia trafienia'), seg<'down' | 'up'>([['down', L('BOTTOM', 'DÓŁ')], ['up', L('TOP', 'GÓRA')]], () => (settings.downscroll ? 'down' : 'up'), (v) => (settings.downscroll = v === 'down'))),
          row(L('Target size', 'Wielkość celów'), L('Circles mode. Smaller = aim training', 'Tryb Kółka. Mniejsze = trening celności'), slider(() => settings.targetSize, (v) => (settings.targetSize = v), 0.6, 1.4, 0.05, (v) => `${Math.round(v * 100)}%`)),
        ),
        group(L('Timing', 'Timing'),
          row(L('Audio offset', 'Offset audio'), L('Positive value = notes later', 'Dodatnia wartość = nuty później'), slider(() => settings.offsetMs, (v) => (settings.offsetMs = v), -200, 200, 1, (v) => `${v > 0 ? '+' : ''}${v} ms`)),
          cal,
        ),
        resetBtn(['scrollSpeed', 'downscroll', 'targetSize'], L('RESTORE GAME DEFAULTS', 'DOMYŚLNE USTAWIENIA GRY')),
      );
      const go = cal.querySelector<H>('#calgo')!;
      const out = cal.querySelector<H>('#calout')!;
      const bar = cal.querySelector<H>('#calbar')!;
      let running = false;
      let taps: number[] = [];
      go.addEventListener('click', () => {
        taps = [];
        running = !running;
        go.textContent = running ? 'STOP' : 'START';
        bar.innerHTML = '';
        out.textContent = '';
        cb.calibrate(running, (ms) => {
          taps.push(ms);
          const i = h('i'); i.style.left = `${50 + Math.max(-45, Math.min(45, ms / 4))}%`; bar.appendChild(i);
          out.textContent = `${bar.children.length}/8 · ${ms > 0 ? '+' : ''}${Math.round(ms)} ms`;
          if (bar.children.length >= 8) {
            const vals = [...taps].sort((a, b) => a - b);
            const med = (vals[3] + vals[4]) / 2;
            // gra liczy t = czas - offset, więc offset = o ile później stukasz względem dźwięku
            settings.offsetMs = Math.round(Math.max(-200, Math.min(200, med)));
            commit(); running = false; go.textContent = 'START'; cb.calibrate(false, () => {});
            out.textContent = `${L('SET TO', 'USTAWIONO')} ${settings.offsetMs} ms`;
          }
        });
      });
    } else if (tab === 2) {
      const pct = (v: number) => `${Math.round(v * 100)}%`;
      const sounds = h('div', 'sounds');
      for (const [id, name] of [['', L('OFF', 'WYŁ')], ...HIT_SOUNDS] as [Settings['hitType'] | '', string][]) {
        const on = id ? settings.hitsound && settings.hitType === id : !settings.hitsound;
        const b = h('button', `sound ${on ? 'sel' : ''}`, name);
        b.addEventListener('click', () => {
          settings.hitsound = !!id;
          if (id) { settings.hitType = id; audio.sfx.hit(1, id); }
          commit();
          sounds.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b));
        });
        sounds.appendChild(b);
      }
      const hitRow = row(L('Sound', 'Brzmienie'), L('Click to listen', 'Kliknij, żeby posłuchać'), sounds);
      hitRow.classList.add('wide');
      const clicks = h('div', 'sounds');
      for (const [id, name] of UI_SOUNDS) {
        const b = h('button', `sound ${settings.uiSound === id ? 'sel' : ''}`, name);
        b.addEventListener('click', () => {
          settings.uiSound = id;
          commit();
          audio.sfx.click(); // od razu słychać wybrane brzmienie
          clicks.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b));
        });
        clicks.appendChild(b);
      }
      const clickRow = row(L('Menu clicks', 'Klikanie w menu'), L('Click to listen', 'Kliknij, żeby posłuchać'), clicks);
      clickRow.classList.add('wide');
      pane.append(
        group(L('Volume', 'Głośność'),
          row(L('Master', 'Główna'), '', slider(() => settings.volMaster, (v) => (settings.volMaster = v), 0, 1, 0.01, pct)),
          row(L('Music', 'Muzyka'), '', slider(() => settings.volMusic, (v) => (settings.volMusic = v), 0, 1, 0.01, pct)),
          row(L('Effects', 'Efekty'), L('Hits and interface sounds', 'Kliknięcia, dźwięki interfejsu'), slider(() => settings.volSfx, (v) => (settings.volSfx = v), 0, 1, 0.01, pct)),
        ),
        group(L('Hit sound', 'Dźwięk kliknięcia'),
          hitRow,
          row(L('Hit volume', 'Głośność kliknięć'), '', slider(() => settings.volHit, (v) => (settings.volHit = v), 0.1, 2, 0.05, pct)),
        ),
        group(L('Interface', 'Interfejs'), clickRow),
        group(L('Phone', 'Telefon'),
          row(L('Vibration', 'Wibracje'), L('On hit (Android; not supported on iPhone)', 'Przy trafieniu (Android; iPhone nie obsługuje)'), toggle(() => settings.vibrate, (v) => (settings.vibrate = v))),
        ),
        resetBtn(['volMaster', 'volMusic', 'volSfx', 'volHit', 'hitsound', 'hitType', 'uiSound', 'vibrate']),
      );
    } else {
      if (desktop) pane.append(screenGroup());
      pane.append(
        group(L('Performance', 'Wydajność'),
          row(L('Quality', 'Jakość'), L('Bloom, resolution, particles', 'Bloom, rozdzielczość, cząsteczki'), seg<Quality>([['low', L('LOW', 'NISKA')], ['medium', L('MEDIUM', 'ŚREDNIA')], ['high', L('HIGH', 'WYSOKA')], ['ultra', 'ULTRA']], () => settings.quality, (v) => (settings.quality = v))),
          row(L('Auto quality', 'Auto jakość'), L('Lowers effects when frames drop', 'Obniża efekty, gdy gra zaczyna tracić klatki'), toggle(() => settings.autoQuality, (v) => (settings.autoQuality = v))),
          row('V-Sync', L('Off: draws more frames than the screen shows, uses more power', 'Wyłączony: rysuje więcej klatek, niż pokazuje ekran, zużywa więcej prądu'), toggle(() => settings.vsync, (v) => (settings.vsync = v))),
          row(L('FPS counter', 'Licznik FPS'), '', toggle(() => settings.showFps, (v) => (settings.showFps = v))),
          row(L('Check device', 'Sprawdź urządzenie'), L('About 20 s: smoothness, sound, screen', 'Ok. 20 s: płynność, dźwięk, ekran'), button(L('RUN', 'URUCHOM'), cb.diagnose)),
        ),
        group(L('Look', 'Wygląd'),
          ...(canFullscreen ? [row(L('Fullscreen', 'Pełny ekran'), L('Esc leaves it', 'Esc z niego wychodzi'), button(L('TOGGLE', 'PRZEŁĄCZ'), cb.fullscreen))] : []),
          row(L('Combo effects', 'Efekty combo'), L('Floating points, streaks and multiplier flashes', 'Pływające punkty, serie i błyski mnożnika'), toggle(() => settings.extraFx, (v) => (settings.extraFx = v))),
          row(L('Background dim', 'Ściemnienie tła'), '', slider(() => settings.bgDim, (v) => (settings.bgDim = v), 0, 0.8, 0.01, (v) => `${Math.round(v * 100)}%`)),
          row(L('Lane opacity', 'Przezroczystość torów'), '', slider(() => settings.laneOpacity, (v) => (settings.laneOpacity = v), 0.1, 1, 0.01, (v) => `${Math.round(v * 100)}%`)),
        ),
        group(L('Comfort', 'Komfort'),
          row(L('Screen shake', 'Drżenie ekranu'), L('Turn off if uncomfortable', 'Wyłącz przy dyskomforcie'), toggle(() => settings.shake, (v) => (settings.shake = v))),
          row(L('Flashes and strobe', 'Błyski i stroboskop'), L('Turn off if light sensitive', 'Wyłącz przy światłowrażliwości'), toggle(() => settings.flash, (v) => (settings.flash = v))),
        ),
        resetBtn(['vsync', 'autoQuality', 'quality', 'bgDim', 'laneOpacity', 'shake', 'flash', 'showFps', 'extraFx']),
      );
    }
    hoverSfx(pane);
  }
  window.addEventListener('keydown', (e) => { if (!s.el.classList.contains('off') && e.code === 'Escape') { audio.sfx.back(); cb.back(); } });
  hoverSfx(s.el);
  render();
  return Object.assign(s, { refresh: render });
}

// ---------------- HUD ----------------
export function buildHud(parent: H) {
  const el = h('div', 'hud');
  el.innerHTML = `
    <div class="progress"><i id="hp"></i></div>
    <button class="pausebtn" id="hpause" aria-label="${L('Pause', 'Pauza')}"><i></i><i></i></button>
    <div class="songtag"><span class="chip" id="hdiff"></span><b id="htitle"></b><div class="label" id="hart"></div></div>
    <div class="scoreblock"><div class="sc" id="hscore">0</div><div class="ac"><span id="hacc">100.00%</span><em id="hrank">SS</em></div><div class="mult" id="hmult" data-lvl="1"><b id="hmx"></b><i><u id="hmb"></u></i></div></div>
    <div class="health" id="hhealth"><span class="label">HP</span><div class="hbar"><i id="hhi"></i></div></div>
    <div class="combo" id="hcombo"><b id="hcn"></b><span class="label" id="hcl"></span></div>
    <div class="judge" id="hj"></div>
    <div class="early label" id="he"></div>
    <div class="ebar" id="hebar"><u></u></div>
    <div class="countdown" id="hcount"></div>
    <div class="howto" id="hhow">${L('Hit when the <b>tile mark</b> touches the line', 'Klikaj, gdy <b>kreska kafelka</b> dotknie linii')}</div>
    <div class="fps" id="hfps"></div>`;
  parent.appendChild(el);
  const q = <T extends H>(id: string) => el.querySelector<T>('#' + id)!;
  const r = {
    el, prog: q('hp'), title: q('htitle'), art: q('hart'), score: q('hscore'), acc: q('hacc'),
    health: q('hhealth'), hi: q('hhi'), combo: q('hcn'), comboLbl: q('hcl'), comboBox: q('hcombo'), judge: q('hj'), early: q('he'), count: q('hcount'), howto: q('hhow'), fps: q('hfps'),
    mult: q('hmult'), multText: q('hmx'), multBar: q('hmb'),
    shownScore: 0, pauseBtn: q('hpause'), diff: q('hdiff'), rank: q('hrank'), ebar: q('hebar'),
  };
  return r;
}
export type Hud = ReturnType<typeof buildHud>;

export function buildPause(parent: H, cb: { resume(): void; retry(): void; fullscreen(): void; quit(): void }) {
  const s = new Screen('pause', parent);
  s.el.innerHTML = `<div class="pausebox"><h2 class="h1">${L('PAUSED', 'PAUZA')}</h2>
    <div class="pinfo"><b class="pt"></b><span class="label ps"></span><div class="pbar"><i></i></div></div>
    <button class="navbtn" data-a="r">${L('RESUME', 'WZNÓW')}</button><button class="navbtn" data-a="t">${L('RESTART', 'OD NOWA')}</button><button class="navbtn" data-a="q">${L('QUIT', 'WYJDŹ')}</button></div>
    ${canFullscreen ? '<button class="pfull" data-a="f"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path/></svg><span></span></button>' : ''}`;
  s.el.querySelectorAll<H>('.navbtn, .pfull').forEach((b) => b.addEventListener('click', () => {
    audio.sfx.click();
    ({ r: cb.resume, t: cb.retry, f: cb.fullscreen, q: cb.quit })[b.dataset.a as 'r'|'t'|'f'|'q']();
  }));
  // wyjście z pełnego ekranu (np. przypadkowy Esc) pauzuje grę — stąd da się wrócić jednym kliknięciem
  const full = s.el.querySelector<H>('.pfull');
  const fullLabel = () => {
    if (!full) return;
    const on = !!document.fullscreenElement;
    full.querySelector('span')!.textContent = on ? L('Window', 'W oknie') : L('Fullscreen', 'Pełny ekran');
    full.querySelector('path')!.setAttribute('d', on ? 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5' : 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5');
  };
  document.addEventListener('fullscreenchange', fullLabel);
  fullLabel();
  hoverSfx(s.el);
  return Object.assign(s, {
    info(title: string, sub: string, progress: number) {
      s.el.querySelector('.pt')!.textContent = title;
      s.el.querySelector('.ps')!.textContent = sub;
      s.el.querySelector<H>('.pbar i')!.style.width = `${Math.round(progress * 100)}%`;
    },
  });
}

export function buildResults(parent: H, cb: { retry(): void; replay(): void; back(): void }) {
  const s = new Screen('results', parent);
  /** Gdy gracz trafia stale za wcześnie/za późno (opóźnienie sprzętu), jednym przyciskiem poprawia offset. */
  function suggestOffset(g: Gameplay) {
    const box = s.el.querySelector<H>('#rlag')!;
    const errs = g.hitLog.map((l) => (l.err * 1000) / g.mods.tempo).sort((a, b) => a - b);
    if (errs.length < 30) return;
    const med = Math.round(errs[errs.length >> 1]);
    if (Math.abs(med) < 20) return;
    box.hidden = false;
    box.innerHTML = `<span>${L('You tap on average', 'Stukasz średnio')} <b>${Math.abs(med)} ms ${med > 0 ? L('late', 'za późno') : L('early', 'za wcześnie')}</b> — ${L('usually device latency.', 'to zwykle opóźnienie sprzętu.')}</span><button class="pill" id="rfix">${L('ADJUST THE GAME', 'DOPASUJ GRĘ')}</button>`;
    box.querySelector('#rfix')!.addEventListener('click', () => {
      settings.offsetMs = Math.round(Math.max(-200, Math.min(200, settings.offsetMs + med)));
      saveSettings();
      audio.sfx.click();
      box.innerHTML = `<span>${L('Done: offset', 'Gotowe: offset')} <b>${settings.offsetMs > 0 ? '+' : ''}${settings.offsetMs} ms</b>. ${L('Play again and check.', 'Zagraj jeszcze raz i sprawdź.')}</span>`;
    });
  }
  const show = (meta: SongMeta, diff: number, g: Gameplay, newBest: boolean, accent: string, reached: number, modeLabel = '', stats: [string, string][] = []) => {
    const rankCol: Record<string, string> = { SS: '#ffffff', S: '#14e0ff', A: '#8bff6a', B: '#ffe14a', C: '#ff9a3c', D: '#ff5a5a', F: '#ff2a6d' };
    s.el.innerHTML = `
      <div class="resbox">
        <div class="rank" id="rrank" style="--rc:${rankCol[g.rank] ?? '#fff'}">${g.rank}</div>
        <div class="res">
          <div class="label">${[...(modeLabel ? [modeLabel] : []), DIFFICULTIES[diff], LOOKS[categoryOf(meta)].label, ...activeMods(g.mods)].join(' · ')}</div>
          <h2>${esc(meta.title)}${newBest ? `<span class="badge">${L('NEW RECORD', 'NOWY REKORD')}</span>` : ''}${g.fullCombo ? '<span class="badge">FULL COMBO</span>' : ''}</h2>
          <div class="sub label">${esc(meta.artist)}${g.failed ? L(' · FAILED', ' · NIEZALICZONE') : ''}</div>
          ${g.failed ? `<div class="reached"><span>${L('REACHED', 'DOTĄD')} <b>${Math.floor(reached * 100)}%</b> ${L('OF THE SONG', 'UTWORU')}</span><i><u style="width:${reached * 100}%"></u></i></div>` : ''}
          <div class="big" id="rscore">0</div>
          <div class="label">${(g.finalAccuracy * 100).toFixed(2)}% · MAX COMBO ${g.maxCombo}${g.ghosts ? ` · ${L('EMPTY TAPS', 'PUSTE KLIKNIĘCIA')} ${g.ghosts}` : ''}</div>
          <div class="label">${L('BEST PERFECT STREAK', 'NAJDŁUŻSZA SERIA PERFECT')} ${g.bestStreak} · ${L('MAX MULTIPLIER', 'MAKS. MNOŻNIK')} ×${g.maxMult}</div>
          <div class="counts">
            <div><span class="label">PERFECT</span><b data-n="${g.counts.perfect}">0</b></div>
            <div><span class="label">GREAT</span><b data-n="${g.counts.great}">0</b></div>
            <div><span class="label">GOOD</span><b data-n="${g.counts.good}">0</b></div>
            <div><span class="label">MISS</span><b data-n="${g.counts.miss}">0</b></div>
          </div>
          ${stats.length ? `<div class="counts train">${stats.map(([k, v]) => `<div><span class="label">${k}</span><b>${v}</b></div>`).join('')}</div>` : ''}
          <div class="chartbox"><canvas id="rchart" width="900" height="90"></canvas></div>
          <div class="lag" id="rlag" hidden></div>
          <div class="btns"><button class="cta" id="rr">${L('RETRY', 'PONÓW')}</button><button class="cta ghost" id="rp">${L('REPLAY', 'POWTÓRKA')}</button><button class="cta ghost" id="rb">${L('SONG SELECT', 'WYBÓR UTWORU')}</button></div>
        </div>
      </div>`;
    s.el.querySelector('#rr')!.addEventListener('click', () => { audio.sfx.click(); cb.retry(); });
    s.el.querySelector('#rp')!.addEventListener('click', () => { audio.sfx.click(); cb.replay(); });
    s.el.querySelector('#rb')!.addEventListener('click', () => { audio.sfx.back(); cb.back(); });
    hoverSfx(s.el);
    // hit distribution chart
    const c = s.el.querySelector<HTMLCanvasElement>('#rchart')!;
    const x = c.getContext('2d')!;
    x.strokeStyle = 'rgba(255,255,255,.15)'; x.beginPath(); x.moveTo(450, 0); x.lineTo(450, 90); x.stroke();
    const bins = new Array(60).fill(0);
    for (const l of g.hitLog) bins[Math.max(0, Math.min(59, Math.floor((l.err / 0.15 + 1) * 30)))]++;
    const mx = Math.max(1, ...bins);
    x.fillStyle = accent;
    bins.forEach((v, i) => { const hh = (v / mx) * 78; x.globalAlpha = 0.85; x.fillRect(i * 15 + 2, 88 - hh, 11, hh); });
    // animated score
    const counts = [...s.el.querySelectorAll<H>('.counts b[data-n]')];
    suggestOffset(g);
    const out = s.el.querySelector<H>('#rscore')!;
    const target = Math.round(g.score);
    const t0 = performance.now();
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / 1400);
      out.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString(LOCALE);
      counts.forEach((el) => (el.textContent = String(Math.round(+el.dataset.n! * (1 - Math.pow(1 - p, 3))))));
      // present() działa przed show(), więc nie przerywamy tylko dlatego, że ekran jest jeszcze ukryty
      if (p < 1 && out.isConnected) requestAnimationFrame(step);
    };
    step();
    // gdyby przeglądarka dławiła klatki, i tak pokaż wartości końcowe
    setTimeout(() => {
      out.textContent = target.toLocaleString(LOCALE);
      counts.forEach((el) => (el.textContent = el.dataset.n!));
    }, 1600);
    audio.sfx.rank();
  };
  return Object.assign(s, { present: show });
}
