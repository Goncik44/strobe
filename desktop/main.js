// STROBE na PC. Gra jest w środku aplikacji, ale otwiera się pod adresem strony: dzięki temu /api/*
// (wyszukiwanie i pobieranie) idzie do prawdziwego serwera bez żadnej zmiany w kodzie gry.
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const HOST = 'strobe-game.pages.dev';
const WEB = path.join(__dirname, 'web');

app.whenReady().then(() => {
  protocol.handle('https', (request) => {
    const url = new URL(request.url);
    if (url.host === HOST && !url.pathname.startsWith('/api/')) {
      const file = path.join(WEB, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
      // tylko pliki gry z folderu web
      if (file.startsWith(WEB + path.sep) && fs.existsSync(file)) return net.fetch(pathToFileURL(file).toString());
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });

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
