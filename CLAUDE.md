# STROBE – kontekst projektu

Gra rytmiczna w przeglądarce (styl FNF/beat banger), BEZ postaci: tło + 4 tory ze strzałkami. Muzyka: tylko vixa, rawstyle, rave.
Stack: Vite + TypeScript + PixiJS v8 (WebGL, shadery GLSL w src/render/shaders.ts) + Web Audio. Język UI: polski.

## Ustalenia z użytkownikiem (obowiązują)
- Platforma: przeglądarka. Lokalnie `npm run dev`; publicznie **Cloudflare Pages**, projekt Pages `strobe-game` → https://strobe-game.pages.dev. Root projektu = `dist-cloud/`, API w `dist-cloud/_worker.js` (Pages Advanced Mode). Kolejne wdrożenia: `npm run deploy:pages`, lokalny podgląd `npm run preview:pages`. Wariant Workers działa dalej (`npm run deploy:worker`, konfiguracja `wrangler.workers.jsonc`), ale nie jest główny.
- Tytuł i metadane NIE zawierają nazwy ani nicku użytkownika. Tytuł: STROBE (src/config.ts + index.html). Wyjątek (decyzja użytkownika): „XLIV” na planszy demo w menu oraz autor i testerzy w oknie „o projekcie” zostają.
- Styl dorosły, nie dziecinny: klub/industrial + abstrakcyjne shadery, surowa typografia, bez maskotek/emoji/cukierkowych kolorów. Scenerie zmieniają się subtelnie z muzyką (sekcje intro/build/drop/break w meta.json).
- Grafika, animacje i efekty mają być bardzo dopracowane. Priorytet jakości wizualnej.
- Utwory dostarcza użytkownik (pliki audio z YT, sam je pobiera). Beatmapy do utworów w repozytorium układamy RĘCZNIE; analiza audio jest tylko podkładem. Import w grze generuje beatmapę automatycznie na potrzeby danego urządzenia.
- Edytor beatmap w grze: TODO. Mody: są. Tabele online: brak.

## Aktualizacje (decyzja użytkownika: „sprawdza update przy uruchomieniu, push na git automatyzuje”)
- Push na `master` → `.github/workflows/release.yml`: publikacja strony + APK i EXE w Releases. Push = publikacja dla wszystkich graczy, więc tylko gdy użytkownik każe.
- Aplikacje (`android/`, `desktop/`) przy starcie ładują grę ze strony; offline wbudowaną kopię. Zmiany w samych wrapperach wymagają ponownej instalacji.

## Import muzyki w grze
- `npm run dev`: plugin `tools/import-plugin.mjs` + yt-dlp. Pobrane utwory zapisuje na dysku w `public/songs/yt-<id>/`.
- Cloudflare (Pages i Workers): `worker/index.js` obsługuje `/api/search`, `/api/yt`, `/api/audio`, `/api/warm`, `/api/health`. Na Pages ten sam kod leży w `dist-cloud/_worker.js`. Audio pobiera przeglądarka i zapisuje w IndexedDB jako `local-yt-<id>` (bez plików na serwerze). Klient próbuje WebM/Opus, potem MP4/AAC.
- Dodawanie własnego pliku (MP3/M4A/WAV/OGG/FLAC) działa zawsze, także bez Workera, i zapisuje utwór w IndexedDB.
- Wyszukiwanie/import bez API (`/api/health` nie odpowiada): pole zostaje widoczne, ale zablokowane z wyjaśnieniem — nie chować go po cichu.
- Limit długości: **15 s – 6 min**, wspólny dla gry, Workera i pluginu dev (`shared/limits.js` + `shared/limits.d.ts`, re-eksport w `src/config.ts`).

## Stan
Gotowe: menu, wybór utworu, ustawienia (klawisze, offset+kalibracja, głośności, jakość, mody), rozgrywka (hold, oceny, życie), HUD, wyniki, tła w shaderach, cząsteczki, utwór testowy (npm run demo), import z YouTube + plików, wdrożenie Cloudflare.
TODO: tools/analyze (BPM/onsety/sekcje -> szkic chart.json), edytor beatmap w grze, prawdziwe utwory + ręczne beatmapy + dopasowanie syncu i motywów, test wydajności na prawdziwym GPU, polish.

## Utwory
public/songs/<id>/{audio.mp3|ogg, meta.json, chart.json}, id wpisane w public/songs/index.json. Wzór: public/songs/_test.
Build cloud (`npm run build:cloud`) skleja `_worker.js` z worker/index.js + shared/limits.js (Pages nie rozwiązuje importów poza projektem), zostawia tylko `_test` i pomija pliki >5 MB (limit Cloudflare). `wrangler.jsonc` to konfiguracja Pages (`pages_build_output_dir`), Workers używa `wrangler.workers.jsonc`.
Nuty: {t: sekundy, l: 0..3, d: min. trudność 0..3, len?: długość holda}. Sekcje i motywy: meta.json.
