import { burst, flyToMenu, initMotion } from './ui/motion';
import { replayView } from './ui/replayview';
import { feed, type Action, type Input, type Mark } from './game/replay';
import type { Spot } from './game/circles';
import { detectOnsets, onBeat, type Onset } from './analysis/onsets';
import { L, lang, LOCALE } from './i18n';
import './ui/style.css';
import './ui/look.css'; // po style.css: nadpisuje go
import './ui/look';
import { audio } from './audio/engine';
import { DIFFICULTIES, MAX_SONG_SECONDS, MIN_SONG_SECONDS, TITLE, WINDOWS, type Difficulty } from './config';
import { input } from './core/input';
import { fitIosScreen } from './core/viewport';
import { canFullscreen } from './core/shell';
import { activeMods, changesPlay, GAME_MODES, getRecord, recordId, offsetWasReset, onSettings, prettyKey, saveSettings, settings, submitRecord, type GameMode, type Mods } from './core/settings';
import { clamp, damp, updateTweens, smoothClock } from './core/tween';
import { describe, runDiagnostics } from './diag';
import { CIRCLE_LENIENCY, circleNotes, layoutSpots, swaySpots } from './game/circles';
import { Gameplay, type Judge, type NoteState } from './game/gameplay';
import { Stage } from './render/stage';
import { isLocal, removeLocal, saveLocal, updateLocalMeta } from './localSongs';
import { applyUiLook, categoryOf, LOOKS, themeFor, type LookId } from './themes';
import { analyze, ANALYZER_VERSION } from './analysis/analyze';
import { alignToDevice, forgetBuffer, loadBuffer, loadChart, loadLibrary, notesFor, songAssetUrl, sectionAt, type LoadedSong, type SongMeta } from './songs';
import { buildHud, buildMenu, buildPause, buildResults, buildSelect, buildSettings, h, type Hud } from './ui/ui';
import { detectServer, downloadAudio, infoYt, searchYt as searchYtApi, warmServer, type ServerMode } from './api';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

type Mode = 'menu' | 'select' | 'settings' | 'loading' | 'count' | 'play' | 'pause' | 'results';

const stage = new Stage();
let mode: Mode = 'menu';
let library: SongMeta[] = [];
let hud: Hud;
let game: Gameplay | null = null;
let cur: { song: LoadedSong; diff: number; gm: GameMode; onsets: Onset[] } | null = null;
let sectIdx = -1;
let beatVal = 0;
let lastBeatIdx = -1;
let resultTimer = 0;
let calibrating = false;
let calTapCb: ((ms: number) => void) | null = null;
let calBeatTimes: number[] = [];
let calStart = 0;
let calNext = 0;
let previewToken = 0;

document.title = TITLE;
document.documentElement.lang = lang;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchDevice = matchMedia('(pointer: coarse)').matches;

const modeName = (gm: GameMode) => GAME_MODES.find(([id]) => id === gm)![1];

/** Zapis do DOM tylko wtedy, gdy wartość się zmieniła (mniej pracy w każdej klatce). */
const domCache = new WeakMap<HTMLElement, Record<string, string>>();
function setDom(el: HTMLElement, key: string, value: string, apply: (v: string) => void) {
  let c = domCache.get(el);
  if (!c) domCache.set(el, (c = {}));
  if (c[key] === value) return;
  c[key] = value;
  apply(value);
}
const setText = (el: HTMLElement, v: string) => setDom(el, 'text', v, (x) => (el.textContent = x));
const setStyle = (el: HTMLElement, prop: string, v: string) => setDom(el, prop, v, (x) => el.style.setProperty(prop, x));

function toast(msg: string, ms = 5000) {
  const t = h('div', 'toast');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 500);
}

function vibrate(pattern: number | number[]) {
  if (touchDevice && settings.vibrate) navigator.vibrate?.(pattern);
}

/** Przejście między ekranami: smuga światła. */
function wipe() {
  if (reducedMotion) return;
  const w = h('div', 'wipe');
  document.body.appendChild(w);
  w.addEventListener('animationend', () => w.remove());
}

const JUDGE_LABEL: Record<Judge, string> = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };

function initCursor() {
  const c = document.createElement('div');
  c.id = 'cursor';
  c.innerHTML = '<i></i>';
  const glow = document.createElement('div');
  glow.id = 'glow';
  document.body.append(glow, c);
  let x = -100;
  let y = -100;
  let hot = false;
  let queued = false;
  // pozycja zapisywana natychmiast w zdarzeniu, rysowana w najbliższej klatce (bez opóźnienia i bez transition)
  const draw = () => {
    queued = false;
    c.style.transform = `translate3d(${x}px,${y}px,0)`;
    glow.style.transform = `translate3d(${x}px,${y}px,0)`;
  };
  const move = (e: PointerEvent) => {
    x = e.clientX;
    y = e.clientY;
    const h = !!(e.target as HTMLElement).closest?.('button, a, input, .song, .navbtn');
    if (h !== hot) {
      hot = h;
      c.classList.toggle('hot', h);
    }
    if (!queued) {
      queued = true;
      requestAnimationFrame(draw);
    }
  };
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerdown', move, { passive: true });
}

/** Pełny ekran tylko na życzenie (przycisk w rogu albo ustawienia). Esc wychodzi z niego po cichu. */
export function toggleFullscreen() {
  if (!canFullscreen) return;
  if (document.fullscreenElement) void document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().then(lockPortrait, () => {});
}

const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

/** Android potrafi zablokować obrót w pełnym ekranie; gdzie nie umie, zostaje plansza „obróć telefon”. */
function lockPortrait() {
  if (isPhone()) (screen.orientation as any)?.lock?.('portrait')?.catch(() => {});
}

async function boot() {
  const bootAt = performance.now();
  initMotion();
  initCursor();
  applyUiLook('menu');
  // ekran ładowania: logo i pasek; do menu przechodzi sam, bez klikania
  const gate = h('div');
  gate.id = 'gate';
  gate.innerHTML = `<div class="gcols" aria-hidden="true"><i><b></b></i><i><b></b></i><i><b></b></i><i><b></b></i></div><div class="gmid"><div class="logo" data-t="${TITLE}">${TITLE}</div><div class="label" role="status">${L('loading', 'ładowanie')}</div></div>`;
  document.body.appendChild(gate);
  document.getElementById('loading')?.classList.add('gone');
  // postęp = kolejne kafelki spadające na linię (po jednym na etap)
  const tiles = [...gate.querySelectorAll<HTMLElement>('.gcols b')];
  let landed = 0;
  const progress = (v: number) => {
    const want = [0.25, 0.55, 0.85, 1].filter((at) => v >= at).length;
    for (let k = 0; landed < want; landed++, k++) {
      tiles[landed].style.animationDelay = `${k * 160}ms, ${k * 160 + 460}ms`;
      tiles[landed].classList.add('on');
    }
  };
  progress(0.25);
  fitIosScreen(); // przed sceną: od tego zależy jej wysokość
  await stage.init(document.getElementById('stage')!);
  stage.setVsync(settings.vsync);
  progress(0.55);
  const ui = document.getElementById('ui')!;
  const hudHost = document.getElementById('hud')!;
  hud = buildHud(hudHost);
  stage.fpsEl = hud.fps;
  input.laneAtX = (x, y) => stage.playfield.laneAtX(x, y);
  input.on(onLane);
  // zapis ostatniej gry (tylko w pamięci) i stan jej odtwarzania
  let tape: { mods: Mods; spots: Spot[]; offsetMs: number; inputs: Input[]; marks: Mark[] } | null = null;
  let replaying = false;
  let tapeAt = 0;
  const view = replayView(hud.el);
  const offsetNow = () => (replaying && tape ? tape.offsetMs : settings.offsetMs);
  let updatedAt = 0;
  const record = (a: Action) => tape?.inputs.push({ ...a, u: updatedAt });

  let serverMode: ServerMode = 'off';
  const [detected, loaded] = await Promise.all([
    detectServer(),
    loadLibrary().catch((e) => {
      console.error(e);
      return [] as SongMeta[];
    }),
  ]);
  progress(0.85);
  serverMode = detected;
  // sesję YouTube na serwerze bierzemy od razu, żeby pierwsze wyszukanie/import nie czekały
  if (serverMode !== 'off') warmServer();
  library = loaded;
  library = library.filter((m) => !m.hidden || new URLSearchParams(location.search).has('debug'));

  const menu = buildMenu(ui, {
    fullscreen: () => toggleFullscreen(), play: () => go('select'), settings: () => go('settings'), editor: () => {} });
  const select = buildSelect(ui, library, {
    back: () => go('menu'),
    start: (m, d) => {
      startSong(m, d);
    },
    focus: (m) => previewSong(m),
    deleteSong: async (meta) => {
      previewToken++;
      audio.stopPreview();
      if (isLocal(meta.id)) {
        await removeLocal(meta.id);
        forgetBuffer(meta.id);
        return;
      }
      const r = await fetch('api/delete', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id: meta.id }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({ error: L('Could not delete the song.', 'Nie udało się usunąć utworu.') }))).error);
    },
    searchYt: async (q) => (await searchYtApi(q)).results,
    setCategory: async (meta, category) => {
      if (isLocal(meta.id)) return updateLocalMeta(meta.id, { category, genre: LOOKS[category].label });
      const r = await fetch('api/category', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id: meta.id, category }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({ error: L('Could not change the genre.', 'Nie udało się zmienić gatunku.') }))).error);
    },
    importFile: async (file, status, category) => {
      if (file.size > 80 * 1024 * 1024) throw new Error(L('The file is too large (over 80 MB).', 'Plik jest za duży (ponad 80 MB).'));
      status(L('1/3 Reading the file…', '1/3 Czytam plik…'), 0.2);
      let buf: AudioBuffer;
      try {
        buf = await audio.decode(await file.arrayBuffer());
      } catch {
        throw new Error(L('This file cannot be read. Use MP3, M4A, WAV or OGG.', 'Tego pliku nie da się odczytać. Użyj MP3, M4A, WAV albo OGG.'));
      }
      if (buf.duration > MAX_SONG_SECONDS) throw new Error(L('The song is longer than 6 minutes.', 'Utwór jest dłuższy niż 6 minut.'));
      if (buf.duration < MIN_SONG_SECONDS) throw new Error(L('The song is too short (under 15 seconds).', 'Utwór jest za krótki (mniej niż 15 sekund).'));
      status(L('2/3 Finding the beat and building the notes…', '2/3 Szukam beatu i układam nuty…'), 0.7);
      await new Promise((res) => setTimeout(res, 60));
      const name = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || L('Song', 'Utwór');
      const dash = name.indexOf(' - ');
      const title = dash > 0 ? name.slice(dash + 3) : name;
      const artist = dash > 0 ? name.slice(0, dash) : L('My file', 'Mój plik');
      const res = analyze(buf, { title, artist, audio: file.name, category });
      const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const meta: SongMeta = { ...res.meta, artist, id };
      status(L('3/3 Saving…', '3/3 Zapisuję…'), 0.9);
      await saveLocal({ id, meta, chart: res.chart, audio: file, added: Date.now() });
      select.addSong(meta);
      status(`${L('Added', 'Dodano')}: ${title} (${Math.round(meta.bpm)} BPM, ${res.chart.notes.length} ${L('notes', 'nut')})`, 1);
      toast(`${L('Added', 'Dodano')}: ${title}`, 3000);
    },
    importYt: async (url, status, category) => {
      if (serverMode === 'cloud') {
        // YouTube odrzuca część żądań losowo (blokady centrów Cloudflare) — ponawiamy sami
        const attempts = 4;
        const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
        let info = null as Awaited<ReturnType<typeof infoYt>> | null;
        let infoError = '';
        for (let n = 1; n <= attempts && !info; n++) {
          status(
            n === 1
              ? L('Checking the song…', 'Sprawdzam utwór…')
              : L(`YouTube refused, retrying (${n}/${attempts})…`, `YouTube odrzucił — próbuję jeszcze raz (${n}/${attempts})…`),
            0.06,
          );
          try {
            info = await infoYt(url);
          } catch (e) {
            infoError = String((e as Error).message ?? e);
            // odmowa „za długi / zły link” nie mija od ponawiania
            if (/dłuższy niż|too long|nie wygląda|not a link/i.test(infoError)) throw e;
            if (n < attempts) await wait(1200 * n);
          }
        }
        if (!info) throw new Error(infoError || L('YouTube refused the download.', 'YouTube odrzucił pobieranie.'));
        // DASH z YouTube bywa czytany tylko przez jeden z formatów: WebM/Opus (Chrome, Android)
        // albo MP4/AAC (Safari). Próbujemy oba, zanim odmówimy.
        const webm = info.streams?.webm;
        const m4a = info.streams?.m4a || info.stream;
        const prefersWebm = document.createElement('audio').canPlayType('audio/webm; codecs="opus"') !== '';
        const urls = [prefersWebm ? webm : m4a, prefersWebm ? m4a : webm].filter((u): u is string => !!u);
        let decoded: { buf: AudioBuffer; blob: Blob; mime: string } | null = null;
        let lastError = '';
        // ostatni w kolejce: zapas przez noTube — jeden gotowy plik MP3 zamiast strumieni YouTube
        const sources = [...urls.map((u) => ({ url: u, headers: undefined as Record<string, string> | undefined }))];
        if (info.alt) sources.push({ url: info.alt, headers: info.cookie ? { 'x-strobe-cookies': info.cookie } : undefined });
        for (const source of sources) {
          for (let n = 1; n <= 3 && !decoded; n++) {
            try {
              status(L('Downloading audio…', 'Pobieram audio…'), 0.12);
              const { bytes, mime } = await downloadAudio(
                source.url,
                (got, total) => {
                  status(
                    total
                      ? `${L('Downloading audio…', 'Pobieram audio…')} ${Math.min(100, Math.round((got / total) * 100))}%`
                      : `${L('Downloading audio…', 'Pobieram audio…')} ${(got / 1048576).toFixed(1)} MB`,
                    // bez rozmiaru zgadujemy z typowych ~5 MB, żeby pasek pokazywał „mniej więcej”
                    0.12 + 0.55 * Math.min(1, got / (total || 5 * 1048576)),
                  );
                },
                source.headers,
              );
              if (bytes.byteLength > 30 * 1024 * 1024) throw new Error(L('The audio is too large (over 30 MB).', 'Audio jest za duże (ponad 30 MB).'));
              status(L('Decoding audio…', 'Dekoduję audio…'), 0.72);
              // decodeAudioData odłącza ArrayBuffer, więc Blob tworzymy PRZED dekodowaniem
              const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
              decoded = { buf: await audio.decode(bytes.buffer as ArrayBuffer), blob, mime };
            } catch (e) {
              lastError = String((e as Error).message ?? e);
              if (n < 3) await wait(800 * n);
            }
          }
          if (decoded) break;
        }
        if (!decoded) {
          throw new Error(
            `${L('Could not download this song from YouTube. Try again or add a file from your device.', 'Nie udało się pobrać tego utworu z YouTube. Spróbuj ponownie albo dodaj plik z urządzenia.')}${lastError ? ` (${lastError})` : ''}`,
          );
        }
        const { buf, blob, mime } = decoded;
        // YouTube mógł odmówić — wtedy meta pochodzi z noTube (bez długości: użycia poprawna z pliku)
        if (buf.duration > MAX_SONG_SECONDS) throw new Error(L('The song is longer than 6 minutes.', 'Utwór jest dłuższy niż 6 minut.'));
        if (buf.duration < MIN_SONG_SECONDS) throw new Error(L('The song is too short (under 15 seconds).', 'Utwór jest za krótki (mniej niż 15 sekund).'));
        status(L('Building the notes…', 'Układam nuty…'), 0.86);
        await new Promise((res) => setTimeout(res, 30));
        const audioName = mime.includes('webm') ? 'audio.webm' : 'audio.m4a';
        const res = analyze(buf, { title: info.title, artist: info.artist, audio: audioName, category });
        const id = `local-yt-${info.videoId}`;
        const meta: SongMeta = { ...res.meta, id };
        await saveLocal({
          id,
          meta,
          chart: res.chart,
          audio: blob,
          added: Date.now(),
        });
        forgetBuffer(id);
        select.addSong(meta);
        status(`${L('Added', 'Dodano')}: ${meta.title} (${Math.round(meta.bpm)} BPM, ${res.chart.notes.length} ${L('notes', 'nut')})`, 1);
        toast(`${L('Added', 'Dodano')}: ${meta.title}`, 3000);
        return;
      }
      if (serverMode !== 'dev') throw new Error(L('YouTube import is disabled on this hosting.', 'Import z YouTube jest wyłączony na tym hostingu.'));

      status(L('1/3 Downloading audio from YouTube…', '1/3 Pobieram audio z YouTube…'), 0.35);
      const r = await fetch('api/yt', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ url }) });
      const j = await r.json().catch(() => ({ error: L('Import only works in npm run dev mode.', 'Import działa tylko w trybie npm run dev.') }));
      if (!r.ok) throw new Error(j.error + (j.detail ? ` — ${j.detail}` : ''));
      // analiza obciąża procesor: nie w trakcie grania
      const playing = () => mode === 'loading' || mode === 'count' || mode === 'play' || mode === 'pause';
      if (playing()) status(L('Downloaded. It will be analysed after you leave the song…', 'Pobrane. Przeanalizuję po wyjściu z utworu…'), 0.5);
      while (playing()) await new Promise((res) => setTimeout(res, 500));
      status(L('2/3 Finding the beat and building the notes…', '2/3 Szukam beatu i układam nuty…'), 0.75);
      const tmp = { id: j.id, audio: j.audio } as SongMeta;
      const buf = await audio.load(songAssetUrl(tmp, j.audio));
      await new Promise((res) => setTimeout(res, 30));
      const res = analyze(buf, { title: j.title, artist: j.artist, audio: j.audio, category });
      status(L('3/3 Saving…', '3/3 Zapisuję…'), 0.92);
      const sv = await fetch('api/save', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id: j.id, meta: res.meta, chart: res.chart }) });
      if (!sv.ok) throw new Error(L('Could not save the beatmap.', 'Nie udało się zapisać beatmapy.'));
      forgetBuffer(j.id);
      select.addSong({ ...res.meta, id: j.id });
      status(`${L('Added', 'Dodano')}: ${res.meta.title} (${Math.round(res.meta.bpm)} BPM, ${res.chart.notes.length} ${L('notes', 'nut')})`, 1);
      toast(`${L('Added', 'Dodano')}: ${res.meta.title}`, 3000);
    },
  }, serverMode !== 'off');
  /** gdy ustawione, główna pętla renderuje nuty wg tego zegara (test urządzenia) */
  let diagClock: ((dt: number) => number) | null = null;
  async function diagnose() {
    if (mode !== 'settings') return;
    mode = 'loading';
    previewToken++;
    audio.stopPreview();
    show(null);
    const box = h('div', 'diag');
    box.innerHTML = `<div class="diagmsg">${L('Checking the device…', 'Sprawdzam urządzenie…')}</div>`;
    document.body.appendChild(box);
    const msg = box.querySelector<HTMLElement>('.diagmsg')!;
    try {
      const report = await runDiagnostics(stage, library, (m) => (msg.textContent = m), (f) => (diagClock = f));
      let saved = L('Could not save the result on the computer.', 'Nie udało się zapisać wyniku na komputerze.');
      try {
        const r = await fetch('api/report', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(report) });
        if (r.ok) saved = L('Result saved on the computer.', 'Wynik zapisany na komputerze.');
      } catch {
        /* brak serwera deweloperskiego */
      }
      box.className = 'ask diagres';
      box.innerHTML = `<div class="askbox"><div class="label">${L('DEVICE CHECK', 'SPRAWDZENIE URZĄDZENIA')}</div><div class="difflines"></div><p></p><button class="pill" data-a="ok">${L('DONE', 'GOTOWE')}</button></div>`;
      const lines = box.querySelector('.difflines')!;
      for (const text of describe(report)) lines.appendChild(h('div', 'diffline')).textContent = text;
      box.querySelector('p')!.textContent = saved;
      box.querySelector('button')!.addEventListener('click', () => {
        box.remove();
        mode = 'results';
        go('settings');
      });
    } catch (e) {
      console.error(e);
      diagClock = null;
      box.remove();
      mode = 'results';
      go('settings');
      toast(L('The device check failed.', 'Test urządzenia się nie udał.'));
    }
  }

  let chosenQuality = settings.quality;
  const setScreen = buildSettings(ui, {
    fullscreen: toggleFullscreen,
    diagnose: () => void diagnose(),
    back: () => go('menu'),
    changed: () => {
      // przebudowa filtrów tylko przy zmianie jakości, nie przy każdym ruchu suwaka
      if (settings.quality !== chosenQuality) stage.applyQuality((chosenQuality = settings.quality));
      stage.setVsync(settings.vsync);
      if (!settings.flash) stage.fx.flash = 0;
      stage.playfield.applyScroll();
      stage.playfield.layout(stage.w, stage.h);
      stage.playfield.refreshKeyLabels();
      audio.applyVolumes();
    },
    calibrate: (on, onTap) => {
      calibrating = on;
      calTapCb = onTap;
      calBeatTimes = [];
      if (on) {
        audio.stop();
        calStart = audio.ctx.currentTime + 0.8;
        calNext = 0;
      }
    },
  });
  // w powtórce „od nowa” zaczyna powtórkę, a „wyjdź” wraca do wyniku
  const pause = buildPause(ui, { resume: () => resume(), retry: () => retry(), fullscreen: toggleFullscreen, quit: () => (replaying ? backToResults() : quitToSelect()) });
  const results = buildResults(ui, {
    retry: () => { replaying = false; retry(); },
    replay: () => { replaying = true; retry(); },
    back: () => quitToSelect(),
  });

  const screens = { menu, select, settings: setScreen, pause, results };
  function show(which: keyof typeof screens | null) {
    (Object.keys(screens) as (keyof typeof screens)[]).forEach((k) => (k === which ? screens[k].show() : screens[k].hide()));
  }

  (window as any).__go = go;
  function go(m: 'menu' | 'select' | 'settings') {
    document.body.classList.remove('playing');
    if (m !== 'settings') {
      calibrating = false;
      input.cancelCapture();
    }
    if (m !== mode) wipe();
    // po wyjściu z menu logo wraca do zwykłej animacji wejścia
    if (m !== 'menu') {
      // razem z ukryciem menu, więc nic się nie odgrywa ponownie na oczach
      document.querySelector('#menu .logo')?.classList.remove('flown');
      document.querySelector('#menu')?.classList.remove('intro');
    }
    mode = m;
    show(m);
    stage.showPlayfield(false);
    hud.el.classList.remove('on');
    audio.sfx.swoosh();
    showLook('menu');
    stage.setIntensity(0.4);
    if (m === 'select') select.focusCurrent();
    else {
      previewToken++;
      audio.ready && audio.stopPreview();
    }
    if (m === 'settings') setScreen.refresh();
  }

  /** Przełącza scenerię, kolory planszy i interfejsu na dany motyw. */
  function showLook(id: LookId) {
    stage.setScene(id);
    stage.setTheme(themeFor(id));
    applyUiLook(id);
  }

  async function previewSong(m: SongMeta) {
    const tok = ++previewToken;
    showLook(categoryOf(m));
    stage.setIntensity(0.55);
    audio.ready && audio.stopPreview();
    // dekodowanie całego utworu jest ciężkie: dopiero, gdy gracz się na nim zatrzyma
    await new Promise((res) => setTimeout(res, 400));
    if (tok !== previewToken || mode !== 'select') return;
    try {
      const b = await loadBuffer(m);
      if (tok !== previewToken || mode !== 'select') return;
      audio.playPreview(b, m.previewStart, 24);
    } catch (e) {
      console.warn('preview failed', e);
    }
  }

  async function startSong(meta: SongMeta, diff: number) {
    if (mode !== 'select') return; // ochrona przed podwójnym startem
    mode = 'loading';
    previewToken++;
    audio.stopPreview();
    wipe();
    show(null);
    const loader = h('div', 'songload');
    loader.innerHTML = '<div><div class="t"></div><div class="label"></div><div class="bar"><i></i></div></div>';
    loader.querySelector('.t')!.textContent = meta.title;
    loader.querySelector('.label')!.textContent = meta.artist;
    loader.style.setProperty('--c1', themeFor(categoryOf(meta)).a);
    document.body.appendChild(loader);
    try {
      const [chart, buffer] = await Promise.all([loadChart(meta), loadBuffer(meta)]);
      if (!chart?.notes?.length) throw new Error(L('the beatmap is empty', 'beatmapa jest pusta'));
      let fit = alignToDevice(meta, chart, buffer); // korekta dekodera tego urządzenia
      // beatmapy ze starszej analizy układamy od nowa (ręczne, bez `analyzer`, zostają)
      // shortcut: liczone przy każdym starcie (~0,3 s na PC), zapisać dopiero gdyby telefony odczuły
      if (meta.analyzer && meta.analyzer < ANALYZER_VERSION) {
        const r = analyze(buffer, { title: meta.title, artist: meta.artist, audio: meta.audio, category: meta.category });
        fit = { meta: { ...meta, ...r.meta, id: meta.id, title: meta.title, artist: meta.artist }, chart: r.chart, shift: 0 };
      }
      cur = { song: { meta: fit.meta, chart: fit.chart, buffer }, diff, gm: settings.gameMode, onsets: diff >= 3 ? onBeat(detectOnsets(buffer), fit.meta.bpm, fit.meta.offset) : [] };
      begin();
    } catch (e) {
      console.error(e);
      go('select');
      toast(`${L('Could not load the song', 'Nie udało się wczytać utworu')} “${meta.title}”. ${L('Delete it and import it again.', 'Usuń go i zaimportuj ponownie.')}`);
    } finally {
      loader.classList.add('out');
      setTimeout(() => loader.remove(), 350);
    }
  }

  function begin() {
    if (!cur) return;
    const { song, diff, gm, onsets } = cur;
    const d = diff as Difficulty;
    const notes = gm === 'circles' ? circleNotes(song.chart, d, onsets) : notesFor(song.chart, d, onsets);
    // kółka nie mają torów, więc mody 5/6 linii ich nie dotyczą (i nie kasują rekordu)
    const modsNow = replaying && tape ? tape.mods : { ...settings.mods, ...(gm === 'circles' ? { lanes5: false, lanes6: false } : {}) };
    input.releaseAll();
    holds.clear();
    game = new Gameplay(notes, modsNow, 1337, diff, touchDevice);
    input.rebuild(game.lanes);
    stage.field = gm; // przed wireGame: efekty zależą od planszy
    stage.fury = modsNow.furia;
    if (gm === 'circles') game.widen(CIRCLE_LENIENCY);
    wireGame(game);
    stage.playfield.bind(gm === 'tiles' ? game : null);
    const circles = gm === 'circles';
    // układ „bujany” w rytm; mod „Losowo” = rozrzut do treningu celności, inny co grę
    const spots = replaying && tape ? tape.spots : !circles ? [] : modsNow.random ? layoutSpots(game.notes, 1 + Math.floor(Math.random() * 1e6)) : swaySpots(game.notes, 60 / song.meta.bpm, touchDevice ? 0.36 : 0.27);
    stage.circles.bind(circles ? game : null, spots, diff);
    stage.circles.setTheme(themeFor(categoryOf(song.meta)));
    train.err = [];
    train.aim = [];
    trainer.textContent = '';
    trainer.hidden = !circles || touchDevice;
    input.point = circles && !replaying ? onPoint : null;
    input.hover = circles && !replaying ? (x, y) => stage.circles.trail(x, y) : null;
    if (!replaying) tape = { mods: { ...modsNow }, spots, offsetMs: settings.offsetMs, inputs: [], marks: [] };
    tapeAt = 0;
    updatedAt = -10;
    hud.el.classList.toggle('replay', replaying);
    if (replaying) {
      const keys = game.lanes === 5 ? settings.keys5 : game.lanes === 6 ? settings.keys6 : settings.keys.map((k) => k[0] || k[1]);
      view.show(tape!.marks, circles ? [] : keys.map((k) => prettyKey(k || '')), song.buffer.duration);
    }
    hud.el.classList.toggle('circles', gm !== 'tiles');
    hud.howto.innerHTML = gm === 'circles' ? `${touchDevice ? L('Tap', 'Stuknij') : L('Click (mouse, Z or X)', 'Kliknij (mysz, Z lub X)')}${L(' when the <b>ring</b> meets the circle', ', gdy <b>pierścień</b> dojdzie do koła')}` : L('Hit when the <b>tile mark</b> touches the line', 'Klikaj, gdy <b>kreska kafelka</b> dotknie linii');
    const look = categoryOf(song.meta);
    showLook(look);
    stage.playfield.setTheme(themeFor(look));
    stage.playfield.setBeat(song.meta.bpm, song.meta.offset);
    stage.playfield.applyScroll();
    stage.setIntensity(0.3);
    stage.showPlayfield(true);
    input.enabled = !replaying;
    document.body.classList.add('playing');
    const mods = activeMods(game.mods);
    // krótko, żeby nie zasłaniać planszy na telefonie
    hud.diff.textContent = DIFFICULTIES[diff] + (mods.length ? ` · ${mods.length === 1 ? mods[0] : `${L('MODS', 'MODY')} ${mods.length}`}` : '');
    hud.rank.textContent = '';
    hud.ebar.querySelectorAll('i').forEach((n) => n.remove());
    hud.title.textContent = song.meta.title;
    hud.art.textContent = song.meta.artist;
    hud.howto.classList.add('on');
    hud.judge.textContent = '';
    hud.early.textContent = '';
    hud.combo.textContent = '';
    hud.comboLbl.textContent = '';
    hud.shownScore = 0;
    hud.comboBox.classList.remove('fire');
    shownMult = 1;
    hud.mult.dataset.lvl = '1';
    hud.multText.textContent = '';
    hud.el.querySelectorAll('.reward, .holdtag, .gain').forEach((n) => n.remove());
    for (const el of [hud.mult, hud.multText, hud.multBar, hud.score, hud.acc, hud.rank, hud.combo, hud.comboLbl, hud.prog, hud.hi, hud.health]) domCache.delete(el);
    hud.score.textContent = '0';
    hud.el.classList.add('on');
    sectIdx = -1;
    lastBeatIdx = -1;
    // lead-in of 4 beats
    const rate = game.mods.tempo;
    const beat = 60 / song.meta.bpm / rate;
    const lead = Math.max(beat * 4, 2.0);
    audio.play(song.buffer, 0, lead, rate);
    countdownBeats = 4;
    countdownBeat = beat;
    countdownLast = -1;
    mode = 'count';
    show(null);
  }
  let countdownBeats = 4;
  let countdownBeat = 0.5;
  let countdownLast = -1;

  function wireGame(g: Gameplay) {
    const circles = stage.field !== 'tiles';
    const board = stage.circles;
    g.onJudge = (e) => {
      if (!replaying) tape?.marks.push({ t: e.note.t, lane: e.lane, err: e.judge === 'miss' ? 0 : e.err, judge: e.judge });
      if (circles) board.hit(e.note, e.judge);
      else stage.playfield.hit(e.lane, e.judge, e.note);
      if (e.judge === 'miss') {
        audio.sfx.miss();
        stage.shake(circles ? 0.08 : 0.25);
        vibrate(35);
        setFire(false);
        popJudge('miss', 0);
      } else {
        if (settings.hitsound) audio.sfx.hit(e.judge === 'perfect' ? 1 : e.judge === 'great' ? 0.75 : 0.45);
        popJudge(e.judge, e.err);
        vibrate(e.judge === 'perfect' ? 12 : 8);
        reward(g, e.gain, e.combo, circles);
        if (g.mods.furia && !circles) stage.shake(0.2);
        if (e.combo === 50) setFire(true);
      }
    };
    g.onGhost = (lane) => {
      if (!replaying) tape?.marks.push({ t: tape.inputs.at(-1)?.t ?? 0, lane, err: 0, judge: 'ghost' });
      if (!circles) stage.playfield.hit(lane, 'miss');
      audio.sfx.miss();
      vibrate(20);
      setFire(false);
      popJudge('miss', 0);
    };
    g.onComboBreak = () => {
      stage.shake(0.4);
      setFire(false);
    };
    g.onHoldEnd = (lane, ok, note) => {
      if (circles) {
        if (ok) {
          board.holdDone(note);
          vibrate([10, 30, 10]);
        } else board.hit(note, 'miss');
        return;
      }
      if (!ok) {
        stage.playfield.hit(lane, 'miss');
        return;
      }
      stage.playfield.holdDone(lane);
      vibrate([10, 30, 10]);
      const tag = h('div', 'holdtag');
      tag.textContent = 'HOLD ✓';
      tag.style.left = `${(stage.playfield.laneX(lane) / stage.w) * 100}%`;
      hud.el.appendChild(tag);
      tag.addEventListener('animationend', () => tag.remove());
    };
    g.onFail = () => {
      audio.sfx.fail();
      stage.impact(1.4);
      endSong(true);
    };
  }

  /** Pływające punkty i JEDEN baner nagrody naraz (próg combo > nowy mnożnik > seria PERFECT) — nic się nie nakłada. */
  let shownMult = 1;
  function reward(g: Gameplay, gain: number, combo: number, circles: boolean) {
    if (settings.extraFx) {
      const pop = h('div', 'gain');
      pop.textContent = `+${Math.round(gain).toLocaleString(LOCALE)}`;
      hud.el.querySelectorAll('.gain').forEach((n) => n.remove());
      hud.el.appendChild(pop);
      pop.addEventListener('animationend', () => pop.remove());
    }
    const milestone = combo === 25 || (combo > 0 && combo % 50 === 0);
    const multUp = g.mult > shownMult;
    if (multUp) {
      shownMult = g.mult;
      audio.sfx.multiplier(g.mult);
      stage.kick(1.4);
      stage.strobe(0.1);
      if (!circles) stage.playfield.dropBurst();
    }
    if (milestone) {
      stage.kick(1.2);
      if (combo >= 50) stage.strobe(0.12);
      banner(String(combo), combo >= 100 ? 'UNSTOPPABLE' : combo >= 50 ? 'ON FIRE' : 'COMBO', combo >= 50 ? 'fire' : 'gold', multUp ? `×${g.mult}` : '');
    } else if (!settings.extraFx) return;
    else if (multUp) banner(`×${g.mult}`, L('MULTIPLIER', 'MNOŻNIK'), 'mult');
    else if (g.streak && g.streak % 10 === 0) {
      stage.kick(0.8);
      banner(String(g.streak), L('PERFECT STREAK', 'SERIA PERFECT'), 'streak');
    }
  }

  function banner(big: string, label: string, tier: 'streak' | 'mult' | 'gold' | 'fire', extra = '') {
    hud.el.querySelectorAll('.reward').forEach((n) => n.remove());
    const el = h('div', `reward ${tier}`, '<i class="rays"></i><i class="ring"></i><b></b><span></span><em></em>');
    el.querySelector('b')!.textContent = big;
    el.querySelector('span')!.textContent = label;
    el.querySelector('em')!.textContent = extra;
    hud.el.appendChild(el);
    el.addEventListener('animationend', (ev) => ev.target === el && el.remove());
    if (tier !== 'streak') {
      const r = el.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, tier === 'fire' ? 30 : 18, Math.min(innerWidth * 0.42, 260));
    }
  }

  function countPop(text: string) {
    hud.count.innerHTML = `<div class="cd" style="--d:${text === 'GO' ? 0.6 : countdownBeat}s"><i></i><b>${text}</b></div>`;
    if (text === 'GO') hud.count.firstElementChild!.addEventListener('animationend', (ev) => ev.target === ev.currentTarget && (hud.count.innerHTML = ''));
  }

  function setFire(on: boolean) {
    stage.playfield.setFire(on);
    hud.comboBox.classList.toggle('fire', on);
  }

  function popJudge(j: Judge, err: number) {
    hud.judge.className = `judge ${j}`;
    hud.judge.textContent = JUDGE_LABEL[j];
    hud.judge.animate(
      [
        { transform: 'translate(-50%,-50%) scale(.72)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1.12)', opacity: 1, offset: 0.16 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.32 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.66 },
        { transform: 'translate(-50%,-74%) scale(.96)', opacity: 0 },
      ],
      { duration: 620, easing: 'ease-out', fill: 'forwards' },
    );
    if (j === 'miss' || j === 'perfect') hud.early.textContent = '';
    else {
      hud.early.textContent = err < 0 ? 'EARLY' : 'LATE';
      hud.early.dataset.s = err < 0 ? 'e' : 'l';
    }
    if (j !== 'miss') {
      const tick = document.createElement('i');
      tick.className = j;
      tick.style.left = `${50 + clamp(err / WINDOWS.good, -1, 1) * 50}%`;
      hud.ebar.appendChild(tick);
      tick.addEventListener('animationend', () => tick.remove());
      if (hud.ebar.childElementCount > 24) hud.ebar.firstElementChild?.nextElementSibling?.remove();
    }
    const hot = Number(hud.comboBox.dataset.tier ?? 0);
    hud.combo.animate([{ transform: `translateY(-5px) scale(${1.2 + hot * 0.06})` }, { transform: 'translateY(1px) scale(.97)', offset: 0.55 }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
  }

  function onLane(lane: number, down: boolean, t: number) {
    if (!game || replaying || (mode !== 'play' && mode !== 'count')) return;
    stage.playfield.setPressed(lane, down);
    if (mode === 'count') return;
    const gt = t - (settings.offsetMs / 1000) * audio.rate;
    record({ k: down ? 'down' : 'up', t: gt, lane });
    if (down) game.press(lane, gt);
    else game.release(lane, gt);
  }

  /** trzymane cele (palec/przycisk myszy -> nuta) */
  const holds = new Map<number, NoteState>();
  function onPoint(id: number, x: number, y: number, down: boolean, t: number) {
    if (!game || mode !== 'play') return;
    const gt = t - (settings.offsetMs / 1000) * audio.rate;
    if (!down) {
      const held = holds.get(id);
      holds.delete(id);
      if (held) {
        record({ k: 'untap', t: gt, note: game.notes.indexOf(held) });
        game.releaseNote(held, gt);
      }
      return;
    }
    const found = stage.circles.pick(x, y, gt, touchDevice);
    // najpierw najstarszy; jeśli już go nie da się trafić, nie może zasłaniać następnego
    const hit = found.find((f) => {
      // zapis przed wywołaniem: ocena (i ewentualna porażka) dzieje się w środku `tapNote`
      record({ k: 'tap', t: gt, note: game!.notes.indexOf(f.note) });
      const ok = game!.tapNote(f.note, gt);
      if (!ok) tape?.inputs.pop();
      return ok;
    });
    if (hit) {
      if (hit.note.holding) holds.set(id, hit.note);
      const err = ((gt - hit.note.t) / audio.rate) * 1000;
      train.err.push(Math.abs(err));
      train.aim.push(clamp(1 - hit.off, 0, 1) * 100);
      trainer.textContent = `${L('AIM', 'CELNOŚĆ')} ${average(train.aim)}% · ${L('AVG ERROR', 'BŁĄD ŚR.')} ${average(train.err)} ms · ${L('LAST', 'OSTATNI')} ${err > 0 ? '+' : ''}${Math.round(err)} ms`;
      return;
    }
    // trafiony w koło, tylko przed czasem: pierwszy raz bez kary
    if (found.length && stage.circles.tooEarly(found[0].note)) return;
    const before = game.ghosts;
    record({ k: 'empty', t: gt, x, y });
    game.emptyTap(gt);
    if (game && game.ghosts > before) stage.circles.emptyTap(x, y);
  }
  const train = { err: [] as number[], aim: [] as number[] };
  const average = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0);
  const trainer = h('div', 'trainer');
  hud.el.appendChild(trainer);

  function calibrateTap() {
    if (!calTapCb) return;
    const now = audio.heardNow(); // moment, w którym tyknięcie jest słyszalne (ten sam zegar co w grze)
    // nearest scheduled tick
    const period = 0.5;
    const k = Math.round((now - calStart) / period);
    const ms = (now - (calStart + k * period)) * 1000;
    calTapCb(ms);
  }

  // kalibracja: stuknięcie w ekran albo SPACJA (wejście gry jest w ustawieniach wyłączone)
  window.addEventListener('pointerdown', (e) => {
    if (calibrating && audio.ready && !(e.target as Element).closest('button, input')) calibrateTap();
  });
  window.addEventListener('keydown', (e) => {
    if (calibrating && audio.ready && e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      calibrateTap();
    }
  });
  hud.pauseBtn.addEventListener('click', () => pauseGame());
  // iOS: bez powiększania gestem
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  function pauseGame() {
    if (mode !== 'play' && mode !== 'count') return;
    audio.pause();
    mode = 'pause';
    input.releaseAll();
    input.enabled = false;
    if (cur) pause.info(cur.song.meta.title, `${cur.song.meta.artist} · ${DIFFICULTIES[cur.diff]}${cur.gm === 'tiles' ? '' : ` · ${modeName(cur.gm)}`}`, clamp(audio.time() / cur.song.buffer.duration, 0, 1));
    pause.show();
    document.body.classList.remove('playing');
  }
  function resume() {
    if (mode !== 'pause') return;
    pause.hide();
    audio.resume(1.8);
    game?.held.fill(false);
    countdownBeats = 3;
    countdownBeat = 0.6;
    countdownLast = -1;
    mode = 'count';
    input.enabled = !replaying;
    document.body.classList.add('playing');
  }
  function retry() {
    clearTimeout(resultTimer);
    wipe();
    audio.stop();
    results.hide();
    pause.hide();
    begin();
  }
  /** Koniec powtórki: z powrotem ten sam ekran wyniku (rekord się nie zapisuje). */
  function backToResults() {
    mode = 'results';
    input.enabled = false;
    audio.stop();
    pause.hide();
    hud.el.classList.remove('on');
    stage.showPlayfield(false);
    document.body.classList.remove('playing');
    stage.setIntensity(0.4);
    results.show();
  }
  function quitToSelect() {
    clearTimeout(resultTimer);
    replaying = false;
    audio.stop();
    game = null;
    stage.playfield.bind(null);
    stage.circles.bind(null);
    input.point = null;
    input.hover = null;
    pause.hide();
    results.hide();
    input.enabled = false;
    go('select');
  }

  function endSong(failed: boolean) {
    if (mode === 'results' || !game || !cur) return;
    mode = 'results';
    input.enabled = false;
    if (replaying) {
      clearTimeout(resultTimer);
      resultTimer = window.setTimeout(backToResults, failed ? 1400 : 900);
      return;
    }
    const g = game;
    const { song, diff, gm } = cur;
    const key = recordId(song.meta.id, gm);
    const clean = !changesPlay(g.mods);
    const rec = { score: g.score, accuracy: g.finalAccuracy, rank: g.rank, maxCombo: g.maxCombo };
    const best = !failed && clean ? submitRecord(key, diff, rec) : false;
    const reached = clamp(audio.time() / song.buffer.duration, 0, 1);
    clearTimeout(resultTimer);
    resultTimer = window.setTimeout(() => {
      hud.el.classList.remove('on');
      stage.showPlayfield(false);
      audio.stop();
      results.present(song.meta, diff, g, best && !!getRecord(key, diff), themeFor(categoryOf(song.meta)).a, reached, gm === 'tiles' ? '' : modeName(gm), gm === 'circles' && train.aim.length ? [[L('AIM', 'CELNOŚĆ'), `${average(train.aim)}%`], [L('AVG ERROR', 'ŚR. BŁĄD'), `${average(train.err)} ms`]] : []);
      results.show();
      if (!failed && (best || g.finalAccuracy >= 0.9))
        window.setTimeout(() => {
          const r = document.querySelector('#rrank')?.getBoundingClientRect();
          if (mode === 'results' && r) burst(r.left + r.width / 2, r.top + r.height / 2, 46, 260);
        }, 850);
      stage.setIntensity(0.4);
    }, failed ? 1400 : 900);
  }

  // Pełny ekran w menu to kafel (ui.ts); na liście i w ustawieniach siedzi w nagłówku — niczego nie zasłania (okna dialogowe są nad nim).
  if (canFullscreen) {
    for (const head of document.querySelectorAll('#select .panel-head, #settings .panel-head')) {
      const fsBtn = h('button', 'back fsbtn', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>' + `<span>${L('FULLSCREEN', 'PEŁNY EKRAN')}</span>`);
      fsBtn.setAttribute('aria-label', L('Fullscreen', 'Pełny ekran'));
      fsBtn.addEventListener('click', () => {
        fsBtn.blur(); // żeby Enter/spacja nie przełączały go ponownie
        toggleFullscreen();
      });
      // przed zakładkami gatunków, żeby na telefonie został w pierwszym rzędzie
      head.insertBefore(fsBtn, head.querySelector('.cats'));
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) pauseGame();
  });

  // Telefon nie ma trybu poziomego: pauza i prośba o obrócenie.
  const rotate = h('div', 'rotate', `<div><i></i><b>${L('ROTATE YOUR PHONE', 'OBRÓĆ TELEFON')}</b><span class="label">${L('the game works in portrait only', 'gra działa tylko w pionie')}</span></div>`);
  rotate.hidden = true;
  document.body.appendChild(rotate);
  const checkOrientation = () => {
    // orientacja urządzenia, nie okna — otwarta klawiatura ekranowa nie udaje poziomu
    const type = screen.orientation?.type;
    const landscape = type ? type.startsWith('landscape') : innerWidth > innerHeight;
    const block = isPhone() && landscape;
    if (block === !rotate.hidden) return;
    rotate.hidden = !block;
    if (block) pauseGame();
  };
  screen.orientation?.addEventListener('change', checkOrientation);
  window.addEventListener('resize', checkOrientation);
  checkOrientation();

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (mode === 'play' || mode === 'count') pauseGame();
      else if (mode === 'pause') resume();
      else if (mode === 'results' && game) quitToSelect();
    }
  });
  document.addEventListener('visibilitychange', () => document.hidden && pauseGame());
  window.addEventListener('blur', () => pauseGame());

  // ------------- main loop -------------
  let last = performance.now();
  const drawTime = smoothClock();
  stage.app.ticker.add(() => {
    const nowMs = performance.now();
    const dt = Math.min(0.05, (nowMs - last) / 1000);
    last = nowMs;
    updateTweens(dt);
    if (audio.ready) audio.update(dt);

    const music = audio.ready ? audio.bands : { bass: 0, mid: 0, high: 0 };
    let t = 0;

    if (calibrating && audio.ready) {
      const ct = audio.ctx.currentTime;
      while (calStart + calNext * 0.5 < ct + 0.25) {
        const when = calStart + calNext * 0.5;
        if (when >= ct - 0.05) audio.sfx.tick(calNext % 4 === 0, when); // dokładnie w zaplanowanej chwili
        calNext++;
      }
    }

    if ((mode === 'count' || mode === 'play') && cur && game) {
      t = audio.time() - (offsetNow() / 1000) * audio.rate;
      const meta = cur.song.meta;
      const spb = 60 / meta.bpm;
      // beat envelope locked to the song grid
      if (t > -10) {
        const bi = Math.floor((audio.time() - meta.offset) / spb);
        const ph = (audio.time() - meta.offset) / spb - bi;
        beatVal = Math.pow(1 - clamp(ph, 0, 1), 3);
        if (bi !== lastBeatIdx && mode === 'play' && audio.time() > 0) {
          lastBeatIdx = bi;
          if (stage.fury) stage.furyBeat(bi);
          else if (bi % 4 === 0) stage.kick(0.5);
        }
      }
      if (mode === 'count') {
        const remain = audio.leadRemaining();
        const n = Math.ceil(remain / countdownBeat);
        if (remain > 0) {
          if (n !== countdownLast && n <= countdownBeats) {
            countdownLast = n;
            countPop(String(n));
            audio.sfx.count();
          }
        } else {
          countPop('GO');
          hud.howto.classList.remove('on');
          audio.sfx.go();
          stage.kick(1);
          mode = 'play';
        }
      }
      if (mode === 'play') {
        if (replaying && tape) {
          tapeAt = feed(game, tape.inputs, tapeAt, t, (e) => {
            if (e.k === 'down' || e.k === 'up') {
              stage.playfield.setPressed(e.lane, e.k === 'down');
            } else if (e.k === 'empty' && stage.field === 'circles') stage.circles.emptyTap(e.x, e.y);
          });
          view.update(t, game);
        } else game.update((updatedAt = t));
        if (game.mult < shownMult) shownMult = game.mult; // po zerwaniu combo nowy wzrost znów świętujemy
        const tier = game.combo >= 100 ? 4 : game.combo >= 50 ? 3 : game.combo >= 25 ? 2 : game.combo >= 10 ? 1 : 0;
        setDom(hud.comboBox, 'tier', String(tier), (v) => (hud.comboBox.dataset.tier = v));
        setText(hud.multText, game.mult > 1 ? `×${game.mult}` : '');
        setStyle(hud.multBar, 'transform', `scaleX(${game.multProgress.toFixed(2)})`);
        setDom(hud.mult, 'lvl', String(game.mult), (v) => (hud.mult.dataset.lvl = v));
        const sInfo = sectionAt(meta, t);
        if (sInfo.idx !== sectIdx) {
          sectIdx = sInfo.idx;
          const th = themeFor(categoryOf(meta), sInfo.cur.name);
          stage.setTheme(th);
          stage.setIntensity(sInfo.cur.intensity);
          stage.playfield.setTheme(th);
          stage.circles.setTheme(th);
          if (sInfo.cur.name === 'drop' && t > 1) {
            stage.impact(1);
            stage.playfield.dropBurst();
            vibrate([20, 40, 30]);
          }
          else if (sInfo.cur.name === 'break') stage.strobe(0.15);
        }
        if (audio.ended || (t > cur.song.buffer.duration - 0.05 && game.finished)) endSong(false);
        else if (game.finished && t > (game.notes.at(-1)?.t ?? 0) + (game.notes.at(-1)?.len ?? 0) + 2.5) endSong(false);

        // hud
        setStyle(hud.prog, 'transform', `scaleX(${clamp(t / cur.song.buffer.duration, 0, 1).toFixed(3)})`);
        hud.shownScore = damp(hud.shownScore, game.score, 12, dt);
        setText(hud.score, Math.round(hud.shownScore).toLocaleString('pl'));
        setText(hud.acc, `${(game.accuracy * 100).toFixed(2)}%`);
        const ra = game.accuracy * 100;
        setText(hud.rank, game.judgedCount === 0 ? '' : ra >= 98.5 ? 'SS' : ra >= 95 ? 'S' : ra >= 90 ? 'A' : ra >= 80 ? 'B' : ra >= 70 ? 'C' : 'D');
        const hp = `${Math.round(game.health * 100)}%`;
        setStyle(hud.hi, 'height', hp);
        setStyle(hud.health, '--hp', hp); // poziomy pasek w pionie
        setDom(hud.health, 'low', String(game.health < 0.22), (v) => hud.health.classList.toggle('low', v === 'true'));
        const shown = game.combo >= 5;
        setText(hud.combo, shown ? String(game.combo) : '');
        setText(hud.comboLbl, shown ? 'COMBO' : '');
        stage.autoQuality(dt);
      }
    } else {
      // menu pulse from preview audio
      beatVal = damp(beatVal, music.bass > 0.75 ? 1 : 0, music.bass > 0.75 ? 30 : 6, dt);
      menu.pulse(beatVal);
    }

    if (diagClock) {
      t = diagClock(dt);
      beatVal = Math.pow(1 - ((t * 2.2) % 1), 3);
    }
    // szerokość planszy (4, 5 albo 6 torów) dla paska życia i paneli bocznych
    if (game) setDom(hud.el, 'fw', `${stage.playfield.fieldW}px`, (v) => hud.el.style.setProperty('--fw', v));
    stage.update(dt, diagClock ? { bass: 0.8, mid: 0.5, high: 0.4 } : music, beatVal);
    // test urządzenia ma własny zegar; w grze rysujemy wygładzonym
    stage.render(dt, !diagClock && mode === 'play' ? drawTime(t, dt, audio.rate) : t);
  });

  // Przeglądarka puszcza dźwięk dopiero po geście: budzimy go przy pierwszym dotknięciu albo klawiszu, gdziekolwiek.
  // „touchend” i „click” — gesty akceptowane przez Safari na iPhonie.
  const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  const wakeAudio = () => {
    void audio.unlock().then(() => {
      if (audio.ctx.state === 'running') gestures.forEach((g) => window.removeEventListener(g, wakeAudio, true));
    });
  };
  gestures.forEach((g) => window.addEventListener(g, wakeAudio, true));

  // czcionki muszą być gotowe, zanim logo poleci do menu (mierzone są litery)
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  progress(1);
  // chwila na zobaczenie pełnego paska, także gdy wszystko wczytało się natychmiast
  await new Promise((r) => setTimeout(r, Math.max(850, 1600 - (performance.now() - bootAt))));
  mode = 'menu';
  if (reducedMotion) {
    gate.remove();
    show('menu');
  } else flyToMenu(gate, () => show('menu'));
  if (offsetWasReset) {
    saveSettings();
    toast(L('Offset calibration was fixed (the sign was inverted). The offset was reset — set it again: Settings → Game → Calibration.', 'Naprawiłem kalibrację offsetu (miała odwrócony znak). Offset wyzerowany — ustaw go ponownie: Ustawienia → Gra → Kalibracja.'), 9000);
  }
  onSettings(() => stage.playfield.applyScroll());
}

boot().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:0;padding:24px;color:#ff2a6d;background:#050507;z-index:99;white-space:pre-wrap">${String(e?.stack ?? e)}</pre>`);
});
