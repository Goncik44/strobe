// STROBE na PC. Przy starcie sprawdza stronę: jest internet → gra zawsze w najnowszej wersji ze strony
// (aktualizacja bez instalowania), brak → kopia wbudowana w aplikację. Adres w obu przypadkach ten sam,
// więc utwory i rekordy zostają, a /api/* działa bez zmian w kodzie gry.
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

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

app.whenReady().then(async () => {
  if (!(await siteUp())) serveBundled();

  const win = new BrowserWindow({ width: 1280, height: 800, backgroundColor: '#05060f', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png') });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({ url }) => (url.startsWith('https://') && shell.openExternal(url), { action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => new URL(url).host !== HOST && e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  void win.loadURL(`https://${HOST}/`);
});

app.on('window-all-closed', () => app.quit());
