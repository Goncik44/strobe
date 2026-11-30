<div align="center">

# STROBE

**Gra rytmiczna do vixy, rawstyle i rave. Bez postaci: tylko tory, kafle i światło w rytm muzyki.**

### [▶ Zagraj w przeglądarce](https://strobe-game.pages.dev)

[**Android (APK)**](https://github.com/Goncik44/strobe/releases/latest/download/STROBE.apk) &nbsp;·&nbsp;
[**Windows**](https://github.com/Goncik44/strobe/releases/latest/download/STROBE-instalator.exe) &nbsp;·&nbsp;
[**Windows bez instalacji**](https://github.com/Goncik44/strobe/releases/latest/download/STROBE-portable.exe)

<img src=".github/img/gra.jpg" alt="Rozgrywka: kafle spadające po czterech torach, ocena PERFECT i combo" width="100%">

</div>

## O grze

- **Twoja muzyka.** Wyszukaj utwór albo wklej link z YouTube, albo dodaj własny plik. Gra sama układa nuty (utwory od 15 s do 6 min).
- **Dwa tryby:** kafle (4 tory) i kółka.
- **6 poziomów trudności:** od EASY po PSYCHO.
- **Mody:** tempo, lustro, losowe tory, bez przytrzymań, 5 i 6 torów i inne.
- **Tła na żywo**, które zmieniają się razem z utworem.
- **Powtórka** z Twoimi kliknięciami i statystykami oraz dopasowanie opóźnienia jednym przyciskiem.
- Polski i angielski.

<div align="center">

<img src=".github/img/menu.jpg" alt="Menu główne" width="49%"> <img src=".github/img/wynik.jpg" alt="Ekran wyniku z oceną S" width="49%">

## Na telefonie

<img src=".github/img/tel-menu.jpg" alt="Menu na telefonie" width="30%"> <img src=".github/img/tel-utwory.jpg" alt="Wybór trudności na telefonie" width="30%"> <img src=".github/img/tel-gra.jpg" alt="Rozgrywka na telefonie" width="30%">

</div>

## Jak grać

| | |
|---|---|
| **Komputer** | klawisze `D` `F` `J` `K` (można zmienić), `Esc` to pauza |
| **Android** | zainstaluj APK (trzeba zezwolić na instalację z przeglądarki) |
| **iPhone** | otwórz [stronę](https://strobe-game.pages.dev) w Safari → Udostępnij → Do ekranu początkowego |
| **Windows** | pełny ekran lub okno (Ustawienia → Grafika → Ekran, `F11`); pobierz plik z linków wyżej; przy ostrzeżeniu SmartScreen: Więcej informacji → Uruchom mimo to |

Aplikacje przy starcie same biorą najnowszą wersję gry. Bez internetu działa kopia wbudowana.

---

<details>
<summary>Dla programisty</summary>

Gra: `game/`. Aplikacje: `apps/`. TypeScript, Vite, PixiJS (WebGL), Web Audio. API: Cloudflare Pages.

```
cd game
npm install
npm run dev
```

Push na `master` publikuje stronę i buduje APK oraz programy na Windows.

</details>
