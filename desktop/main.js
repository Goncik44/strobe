// STROBE na PC. Przy starcie sprawdza stronę: jest internet → gra zawsze w najnowszej wersji ze strony
// (aktualizacja bez instalowania), brak → kopia wbudowana w aplikację. Adres w obu przypadkach ten sam,
// więc utwory i rekordy zostają, a /api/* działa bez zmian w kodzie gry.
const { app, BrowserWindow, protocol, net, shell, ipcMain, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { sizesFor, merge } = require('./screen');

const HOST = 'strobe-game.pages.dev';
const WEB = path.join(__dirname, 'web');

async function siteUp() {
  try {
    const r = await net.fetch(`https://${HOST}/`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return r.ok && (await r.text()).includes('<title>STROBE</title>'); // nie strona logowania z hotelowego Wi-Fi
  } catch {
    return false;
  }
}

/** Bez internetu: pliki gry z folderu web pod adresem strony. */
function serveBundled() {
  protocol.handle('https', (request) => {
    const url = new URL(request.url);
    if (url.host === HOST && !url.pathname.startsWith('/api/')) {
      const file = path.join(WEB, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
      // tylko pliki gry z folderu web
      if (file.startsWith(WEB + path.sep) && fs.existsSync(file)) return net.fetch(pathToFileURL(file).toString());
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

/** Okno gry: domyślnie pełny ekran; wybór gracza zapamiętany w profilu użytkownika. */
function createWindow() {
  const file = path.join(app.getPath('userData'), 'ekran.json');
  const display = screen.getPrimaryDisplay();
  const scale = display.scaleFactor; // rozdzielczości podajemy w prawdziwych pikselach
  const sizes = sizesFor(Math.round(display.size.width * scale), Math.round(display.size.height * scale));
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // pierwsze uruchomienie
  }
  let state = merge({ fullscreen: true, size: '' }, saved, sizes);
  const pixels = () => state.size.split('x').map((v) => Math.round(Number(v) / scale));

  const [width, height] = pixels();
  const win = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    fullscreen: state.fullscreen,
    backgroundColor: '#05060f',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.removeMenu();

  const fit = () => {
    win.setContentSize(...pixels());
    win.center();
  };
  win.on('leave-full-screen', fit);
  const change = (patch) => {
    state = merge(state, patch, sizes);
    if (win.isFullScreen() !== state.fullscreen) win.setFullScreen(state.fullscreen);
    else if (!state.fullscreen) fit();
    fs.writeFileSync(file, JSON.stringify(state));
    return { ...state, sizes };
  };
  // tylko strona gry może ruszać oknem
  const ours = (e) => new URL(e.senderFrame.url).host === HOST;
  ipcMain.handle('screen:get', (e) => (ours(e) ? { ...state, sizes } : null));
  ipcMain.handle('screen:set', (e, patch) => (ours(e) ? change(patch) : null));
  ipcMain.on('app:quit', (e) => ours(e) && app.quit());
  return { win, toggle: () => win.webContents.send('screen:changed', change({ fullscreen: !state.fullscreen })) };
}

app.whenReady().then(async () => {
  if (!(await siteUp())) serveBundled();

  const { win, toggle } = createWindow();
  win.webContents.setWindowOpenHandler(({ url }) => (url.startsWith('https://') && shell.openExternal(url), { action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => new URL(url).host !== HOST && e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') toggle();
  });
  void win.loadURL(`https://${HOST}/`);
});

app.on('window-all-closed', () => app.quit());
