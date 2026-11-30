import { settings } from './settings';
import { audio } from '../audio/engine';

export type LaneEvent = (lane: number, down: boolean, songTime: number) => void;

/** Lane input (keyboard + pointer). Event times are converted to song time. */
class Input {
  enabled = false;
  pressed = [false, false, false, false, false, false];
  private lanes = 4;
  private keyMap = new Map<string, number>();
  private handlers = new Set<LaneEvent>();
  private pointers = new Map<number, number>();
  /** returns the lane for an x coordinate, or -1 */
  laneAtX: (x: number, y: number) => number = () => -1;
  private captureCb: ((code: string) => void) | null = null;
  /** tryb „Kółka”: wskazania w dowolnym miejscu ekranu zamiast torów (klawisze wtedy nie grają) */
  point: ((id: number, x: number, y: number, down: boolean, songTime: number) => void) | null = null;
  private pointDown = new Set<number>();
  /** tryb „Kółka”: pozycja kursora/palca w ruchu (ślad) */
  hover: ((x: number, y: number) => void) | null = null;
  private mouse = { x: -100, y: -100 };

  constructor() {
    this.rebuild();
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('pointerdown', (e) => this.onPointer(e, true));
    window.addEventListener('pointerup', (e) => this.onPointer(e, false));
    window.addEventListener('pointercancel', (e) => this.onPointer(e, false));
    window.addEventListener('pointermove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (this.enabled) this.hover?.(e.clientX, e.clientY);
    });
  }

  rebuild(lanes = this.lanes) {
    this.lanes = lanes;
    this.keyMap.clear();
    const keys = lanes === 5 ? settings.keys5.map((c) => [c]) : lanes === 6 ? settings.keys6.map((c) => [c]) : settings.keys;
    keys.forEach((codes, lane) => codes.forEach((c) => c && this.keyMap.set(c, lane)));
  }

  on(h: LaneEvent) {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }

  /** capture the next key press (for rebinding). */
  capture(cb: (code: string) => void) {
    this.captureCb = cb;
  }
  cancelCapture() {
    this.captureCb = null;
  }

  private emit(lane: number, down: boolean, domTs: number) {
    if (this.pressed[lane] === down) return;
    this.pressed[lane] = down;
    this.dispatch(lane, down, domTs);
  }

  private songTime(domTs: number) {
    const ago = Math.max(0, (performance.now() - domTs) / 1000);
    return audio.ready && audio.playing ? audio.time() - ago * audio.rate : 0;
  }

  private dispatch(lane: number, down: boolean, domTs: number) {
    const t = this.songTime(domTs);
    for (const h of this.handlers) h(lane, down, t);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    if (this.captureCb && down) {
      e.preventDefault();
      e.stopImmediatePropagation(); // Esc anuluje tylko przypisywanie, nie wychodzi z ustawień
      const cb = this.captureCb;
      this.captureCb = null;
      cb(e.code);
      return;
    }
    if (!this.enabled) return;
    if (this.point) {
      // jak w osu: klawisz klika tam, gdzie stoi kursor (Z, X albo klawisze torów)
      if (e.code !== 'KeyZ' && e.code !== 'KeyX' && !this.keyMap.has(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      const id = -1 - [...e.code].reduce((a, c) => a + c.charCodeAt(0), 0);
      if (down) this.pointDown.add(id);
      else if (!this.pointDown.delete(id)) return;
      this.point(id, this.mouse.x, this.mouse.y, down, this.songTime(e.timeStamp));
      return;
    }
    const lane = this.keyMap.get(e.code);
    if (lane === undefined) return;
    if (e.repeat) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    this.emit(lane, down, e.timeStamp);
  }

  private onPointer(e: PointerEvent, down: boolean) {
    if (!this.enabled) return;
    // przyciski interfejsu (np. pauza) nie są uderzeniem w tor
    if (down && (e.target as Element | null)?.closest?.('button, input, a')) return;
    if (this.point) {
      if (down) this.pointDown.add(e.pointerId);
      else if (!this.pointDown.delete(e.pointerId)) return;
      this.point(e.pointerId, e.clientX, e.clientY, down, this.songTime(e.timeStamp));
      return;
    }
    if (down) {
      const lane = this.laneAtX(e.clientX, e.clientY);
      if (lane < 0) return;
      this.pointers.set(e.pointerId, lane);
      // drugi palec w już wciśniętym torze to też uderzenie
      if (this.pressed[lane]) this.dispatch(lane, true, e.timeStamp);
      else this.emit(lane, true, e.timeStamp);
    } else {
      const lane = this.pointers.get(e.pointerId);
      if (lane === undefined) return;
      this.pointers.delete(e.pointerId);
      // only release if no other pointer or key keeps the lane held
      if (![...this.pointers.values()].includes(lane)) this.emit(lane, false, e.timeStamp);
    }
  }

  releaseAll() {
    for (let l = 0; l < this.pressed.length; l++) if (this.pressed[l]) this.emit(l, false, performance.now());
    this.pointers.clear();
    for (const id of this.pointDown) this.point?.(id, 0, 0, false, this.songTime(performance.now()));
    this.pointDown.clear();
  }
}

export const input = new Input();
