# STROBE na Cloudflare Pages — instrukcja krok po kroku

**Gra online:** https://strobe-game.pages.dev (projekt Pages: `strobe`)

Pages jest wdrożone i sprawdzone: wyszukiwanie z YouTube, dodawanie utworów i granie działają.

---

## Krok 1. Graj

1. Otwórz https://strobe-game.pages.dev
2. **GRAJ** → **UTWORY**
3. Wpisz tytuł w pole **„Szukaj lub wklej link…”** → **SZUKAJ**
4. Przy wyniku kliknij **DODAJ** → wybierz gatunek → **START**

Test, czy API żyje (podmień adres na swój):

```
https://strobe-game.pages.dev/api/health
```

Ma zwrócić: `{"ok":true,"mode":"cloud","version":2,"maxSeconds":360}`.

| Co widzisz | Co to znaczy | Co robić |
|---|---|---|
| `{"ok":true,…}` | wszystko działa | nic |
| `404` / HTML strony | wgrane bez `_worker.js` → brak wyszukiwania | `npm run deploy:pages` |
| Pole zablokowane z czerwonym komunikatem | brak API na hostingu | `npm run deploy:pages` |

---

## Krok 2. Wgraj zmiany (terminal — zalecane)

```
cd C:\Users\Ignacy\Downloads\strobe
npm run deploy:pages
```

To jedno polecenie robi build i wdraża do istniejącego projektu `strobe`. Adres pozostaje ten sam.

Pierwsze wdrożenie od zera (nowe konto / nowy komputer):

```
npx wrangler login
npm run build:cloud
npx wrangler pages project create strobe --production-branch main
npm run deploy:pages
```

---

## Krok 3. Wgrywanie z dashboardu (bez terminala)

Wgrywa się **zawartość folderu `dist-cloud/`** (powstaje po `npm run build:cloud`):

```
index.html
manifest.webmanifest
_worker.js
assets/     icons/     songs/
```

Nie może tam być: `wrangler.jsonc`, `package.json`, `README.md`, `.assetsignore`, folderu `dist-cloud` jako podfolderu.

1. Cloudflare → **Workers & Pages** → projekt Pages **strobe** → **Create new deployment** → **Upload assets**
2. Zaznacz **wszystkie** pliki i foldery i przeciągnij je razem — nie przeciągaj folderu nadrzędnego
3. **Deploy**
4. Sprawdź `/api/health`

**Najważniejsze: `_worker.js` musi być na hostingu.** On obsługuje wyszukiwanie, linki do YouTube i pobieranie audio. Bez niego zostaje sama gra i „+ DODAJ PLIK Z URZĄDZENIA”.

Ekran ma pisać u góry **„Upload and deploy”** z polem *Project*, nie „Worker name”. Jeśli jest „Worker name” — to kreator Workers, nie Pages.

---

## Krok 4. Użycie gry

- Utwór: **15 sekund – 6 minut**. Miksy dłuższe niż 6 minut mają ZA DŁUGI — wpisz wtedy pełny tytuł: „wykonawca - tytuł”.
- Dodane utwory zostają **w pamięci tej przeglądarki** (IndexedDB). Inny telefon = własna lista.
- Importuj tylko materiał, do którego masz prawa. Pobrane audio nie trafia na serwer — zostaje w przeglądarce.

---

## Wszystkie komendy projektu

### Lokalnie
```
npm install
npm run dev            # http://localhost:5173 — gra z lokalnym importem (yt-dlp)
npm run typecheck      # sprawdzenie typów
npm run build          # build do dist/ (podgląd)
npm run preview        # podgląd dist/
```

### Pages (główna droga)
```
npm run build:cloud    # przygotowanie dist-cloud/ (gra + API w _worker.js)
npm run preview:pages  # lokalny emulator Pages
npm run deploy:pages   # wdrożenie na Pages (projekt "strobe")
```

### Workers (opcjonalnie)
```
npm run deploy:worker      # wariant Worker
npm run dev:worker         # lokalny podgląd Workera
npm run deploy:temporary   # adres na ~60 minut bez własnego projektu
```

### Diagnostyka
```
curl https://strobe-game.pages.dev/api/health
```

---

## Jeśli coś nie działa

| Objaw | Przyczyna | Rozwiązanie |
|---|---|---|
| Pole wyszukiwania zablokowane | brak `_worker.js` na hostingu | `npm run deploy:pages` |
| „Ten utwór jest dłuższy niż 6 minut” | limit długości | wybierz krótszy wynik |
| „Wszystkie wyniki są dłuższe niż 6 minut” | YouTube zwrócił same miksy | wpisz „wykonawca - tytuł” |
| „Ta przeglądarka nie czyta audio z YouTube” | starsza przeglądarka / blokada YouTube | dodaj plik przyciskiem **+ DODAJ PLIK Z URZĄDZENIA** |
| „YouTube nie odpowiedział” | chwilowy błąd | spróbuj ponownie za minutę |
| Wdrożenie na złą stronę („Worker name”) | polecenie `wrangler deploy` zamiast `deploy:pages` | użyj `npm run deploy:pages` |
