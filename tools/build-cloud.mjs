// Paczka na Cloudflare: folder dist-cloud/ zawiera grę ORAZ API.
//  - Cloudflare Pages (Direct Upload / drag & drop): cały folder jako root projektu,
//    API działa z dist-cloud/_worker.js (Pages Advanced Mode) — bez żadnych ustawień.
//  - Cloudflare Workers: main = worker/index.js, dist-cloud/ jako static assets.
// Bez utworów pobranych z YouTube (cudze nagrania nie powinny trafiać publicznie do sieci) — tylko _test.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { bundleForPages, relativeImports } from './worker-modules.mjs';

const out = path.resolve('dist-cloud');
await build({ build: { outDir: out, emptyOutDir: true } });

const songs = path.join(out, 'songs');
for (const name of fs.readdirSync(songs)) {
  if (name !== '_test' && name !== 'index.json') fs.rmSync(path.join(songs, name), { recursive: true, force: true });
}
fs.writeFileSync(path.join(songs, 'index.json'), JSON.stringify(['_test']));

// API w jednym pliku _worker.js — Pages nie rozwiązuje importów poza folderem projektu,
// dlatego sklejamy worker/index.js z jego modułami (np. ../shared/limits.js).
fs.writeFileSync(path.join(out, '_worker.js'), bundleForPages(path.resolve('worker/index.js')));
const leftovers = relativeImports(path.join(out, '_worker.js'));
if (leftovers) throw new Error(`_worker.js nadal importuje ${leftovers} plik(ów) z zewnątrz — Pages tego nie rozwiąże.`);

// Worker ma własny `main`; nie chcemy, żeby wrangler wysyłał _worker.js jako publiczny plik.
fs.writeFileSync(path.join(out, '.assetsignore'), '_worker.js\n');

// Cloudflare Workers: plik statyczny do 25 MB, ale konto tymczasowe (deploy --temporary) przyjmuje 5 MB.
const LIMIT = 5 * 1024 * 1024;
for (const dir of [songs, path.join(songs, '_test')]) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (!fs.statSync(file).isFile()) continue;
    if (fs.statSync(file).size > LIMIT) {
      fs.rmSync(file, { force: true });
      console.log(`Pominięto zbyt duży plik: ${path.relative(out, file)}`);
    }
  }
}
console.log('Gotowe: dist-cloud/ (gra + API w _worker.js, utwory: _test)');
