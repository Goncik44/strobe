// Gdzie gra działa: w przeglądarce, w aplikacji na PC (desktop/preload.js) albo w APK (android/).
export interface ScreenState { fullscreen: boolean; size: string; sizes: string[] }
export interface DesktopShell {
  get(): Promise<ScreenState>;
  set(patch: { fullscreen?: boolean; size?: string }): Promise<ScreenState>;
  onChange(cb: (state: ScreenState) => void): void;
  quit(): void;
}

export const desktop = (window as { strobeDesktop?: DesktopShell }).strobeDesktop;
const inApp = !!desktop || navigator.userAgent.includes('StrobeApp');
/** Przyciski pełnego ekranu mają sens tylko w przeglądarce: aplikacje są na pełnym ekranie same z siebie. */
export const canFullscreen = !inApp && 'requestFullscreen' in document.documentElement;
