# STROBE

Przeglądarkowa gra rytmiczna (4 tory, bez postaci): vixa / rawstyle / rave. Pixi.js + shadery GLSL, Web Audio.

**Gra online:** https://strobe-game.pages.dev (Cloudflare Pages, projekt `strobe`)

**Aplikacje:** [Android (APK)](https://github.com/Goncik44/strobe/releases/latest/download/STROBE.apk) · [Windows, bez instalacji](https://github.com/Goncik44/strobe/releases/latest/download/STROBE-portable.exe) · [Windows, instalator](https://github.com/Goncik44/strobe/releases/latest/download/STROBE-instalator.exe)

Gra jest w środku aplikacji; internet jest potrzebny do wyszukiwania i pobierania utworów. **Aktualizacje:** push na `master` uruchamia GitHub Actions (`.github/workflows/release.yml`), które publikują stronę (potrzebne sekrety `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID`) i budują świeże pliki. Zainstalowane aplikacje przy starcie biorą najnowszą grę ze strony, a bez internetu uruchamiają wbudowaną kopię. Ponowna instalacja jest potrzebna tylko po zmianach w `android/` lub `desktop/`. Programy na Windows nie są podpisane, więc system może pokazać ostrzeżenie SmartScreen.

Wgrywanie zmian na serwer: `npm run deploy:pages`. Uruchomienie lokalnie: `npm run dev` → http://localhost:5173.

---

## Gdzie co jest
```
src/                    kod gry (TypeScript)
worker/index.js         API: wyszukiwanie YouTube, audio, health
shared/limits.js        wspólne limity (15 s – 6 min) dla gry i serwera
public/songs/           utwory na stałe (id w index.json; wzór: _test)
tools/                  build-cloud.mjs (build dla Pages), import-plugin.mjs (lokalny import)
wrangler.jsonc          konfiguracja Pages (pages_build_output_dir = dist-cloud)
wrangler.workers.jsonc  konfiguracja opcjonalnego wariantu Workers
dist-cloud/             wynik builda — to, co idzie na serwer (generowany, nie edytuj ręcznie)
INSTRUKCJA-PAGES.md     instrukcja krok po kroku dla Pages
```

`dist-cloud/` powstaje z `npm run build:cloud` — można go bezpiecznie usunąć, odtworzy się przy kolejnym buildzie.

---

## Uruchomienie lokalnie
```
npm install
npm run dev        # tryb deweloperski -> http://localhost:5173
npm run build      # produkcyjny build do dist/
npm run preview    # podgląd builda
```

W trybie `npm run dev` wyszukiwanie i pobieranie z YouTube obsługuje lokalny plugin Vite (yt-dlp). Dodane utwory lądują w `public/songs/` na dysku.

## Cloudflare Pages (wybrana platforma)
Cały folder `dist-cloud/` to **root projektu Pages**: gra (index.html + assets/) i API w `_worker.js` (Pages Advanced Mode). Wyszukiwanie i dodawanie utworów działają na Pages, bo `_worker.js` obsługuje `/api/*`, a resztę przekazuje do `env.ASSETS`.

Projekt `strobe` już istnieje na koncie, więc kolejne wdrożenie to jedna komenda:
```
npm run deploy:pages                # = wrangler pages deploy (konfiguracja z wrangler.jsonc)
```
Pierwsze wdrożenie od zera (gdyby projekt nie istniał):
```
npx wrangler login
npx wrangler pages project create strobe --production-branch main
npm run deploy:pages
```

Z dashboardu, bez terminala: **Workers & Pages → Twój projekt Pages → Create new deployment → Upload assets** i wgraj **zawartość** `dist-cloud/`. Musi w nim być `_worker.js` — on daje wyszukiwanie. Sam `index.html` + `assets/` = gra bez wyszukiwania, a pole w grze powie wprost, że wyszukiwanie jest niedostępne.

Lokalny podgląd wersji Pages: `npm run preview:pages` (emulator Pages Functions z `wrangler pages dev`).

**Uwaga o budowaniu:** Pages nie rozwiązuje importów poza folderem projektu, dlatego `_worker.js` jest budowany jako jeden plik (sklejony `worker/index.js` + `shared/limits.js`, z jednym eksportem). Pilnuje tego `tools/build-cloud.mjs`.

## Cloudflare Workers (opcjonalnie)
Ten sam kod działa też jako Worker — osobna konfiguracja `wrangler.workers.jsonc`:
```
npm run deploy:worker       # wrangler deploy -c wrangler.workers.jsonc
npm run dev:worker          # lokalny podgląd Workera
npm run deploy:temporary    # adres na ~60 minut, bez własnego projektu
```

### Co robi API (Worker / Pages)
- `POST /api/search` — szuka filmów w YouTube (tylko metadane: tytuł, kanał, długość).
- `POST /api/yt` — sprawdza link/wynik i zwraca informacje o utworze oraz adresy audio. Gdy YouTube odmówi, te same dane zdobywa przez noTube.
- `GET /api/audio?v=...&fmt=m4a|webm` — audio prosto z YouTube (jedno żądanie + wznawianie Range).
- `GET /api/audio?v=...&via=notube` — **zapas**: ten sam utwór jako MP3 przez noTube (`worker/notube.js`).
- `POST /api/warm` — rozgrzewka: gra pobiera sesję YouTube przy starcie, żeby pierwsze wyszukanie było szybkie.
- `GET /api/health` — wykrywanie API w grze (bez niego pole wyszukiwania jest zablokowane z wyjaśnieniem).

Dwa źródła audio: (1) YouTube — szybkie, ale YouTube blokuje część żądań z centrów Cloudflare; (2) noTube — zewnętrzny konwerter, wolniejszy (~5 s), ale niezależny od blokad YouTube, więc dodawanie działa także, gdy YouTube odmówi. Gra próbuje najpierw YouTube, potem noTube.

Pobieranie w przeglądarce też jest odporne: używa zakresów bajtów i ponawia po zerwanym połączeniu.

Audio i wygenerowana beatmapa zapisują się **wyłącznie w IndexedDB przeglądarki** (`local-yt-<id>`), tak jak pliki dodawane z urządzenia. Na serwerze nie zostaje żaden plik muzyczny ani beatmapa; każdy gość ma własną bibliotekę. Dzięki temu hosting nie rozdaje cudzych nagrań.

Utwory z lokalnego `public/songs/` (te pobrane wcześniej przez `npm run dev`) **nie trafiają do wersji cloud** — są cudzymi nagraniami. Na Cloudflare dodaj je przez wyszukiwanie albo przyciskiem **+ DODAJ PLIK Z URZĄDZENIA**; zostaną w pamięci tej przeglądarki.

### Ograniczenia importu
- Utwór może mieć maks. **6 minut** (i min. 15 sekund); pobierane audio maks. 30 MB. Miksy i sety nie przejdą — wpisz pełny tytuł, np. „wykonawca - tytuł”. Limit jest wspólny dla gry, Workera i trybu `npm run dev` ([shared/limits.js](shared/limits.js)).
- Miara BPM wynosi zwykle 50–100 lub 150–200 (np. 160 dla 80 BPM). To nie błąd.
- YouTube potrafi blokować adresy centrów danych albo zmieniać API. Wtedy gra pokaże błąd, a utwór nadal można dodać przyciskiem **+ DODAJ PLIK Z URZĄDZENIA** (MP3, M4A, WAV, OGG, FLAC).
- Importuj tylko materiał, do którego masz prawa. Nie publikuj pobranych plików ani nie udostępniaj ich jako własnej biblioteki.
- `_test/audio.wav` (11 MB) nie trafia do `dist-cloud/` (limit pliku na koncie tymczasowym Cloudflare to 5 MB). Wersja OGG wystarcza.

### Test UI po wdrożeniu
```
node tools/e2e-check.mjs https://twoj-adres.workers.dev "wykonawca - tytuł"
```
Skrypt (wymaga Chrome z `--remote-debugging-port=9222`) przechodzi przez wyszukanie, dodanie utworu i start grania.

## Dodawanie utworów na stałe (do repozytorium)
1. Utwórz `public/songs/<nazwa>/` z `audio.mp3` (lub .ogg), `meta.json`, `chart.json` (wzór: `public/songs/_test`).
2. Dopisz `<nazwa>` do `public/songs/index.json`.
Utwór testowy generuje `npm run demo`.

## Sterowanie
D F J K lub strzałki, ESC = pauza. Dotyk: tory na ekranie. Klawisze, offset i grafikę zmienisz w USTAWIENIACH.
