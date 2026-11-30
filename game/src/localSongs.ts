import { L } from './i18n';
// Utwory dodane przez gracza z własnych plików. Zapisane WYŁĄCZNIE w jego przeglądarce (IndexedDB):
// nic nie jest wysyłane na serwer, każda osoba i każde urządzenie ma swoją listę.
import type { Chart, SongMeta } from './songs';

export interface LocalSong {
  id: string;
  meta: SongMeta;
  chart: Chart;
  audio: Blob;
  added: number;
}

export const isLocal = (id: string) => id.startsWith('local-');

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('strobe', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('songs', mode);
    const req = op(tx.objectStore('songs'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
  });
}

export async function listLocal(): Promise<SongMeta[]> {
  try {
    const all = await run<LocalSong[]>('readonly', (s) => s.getAll());
    return all.sort((a, b) => a.added - b.added).map((x) => ({ ...x.meta, id: x.id }));
  } catch (e) {
    console.warn('local songs unavailable', e); // np. tryb prywatny
    return [];
  }
}

export async function getLocal(id: string): Promise<LocalSong> {
  const x = await run<LocalSong | undefined>('readonly', (s) => s.get(id));
  if (!x) throw new Error(L('This song is no longer stored in the browser.', 'Tego utworu nie ma już w pamięci przeglądarki.'));
  return x;
}

export async function saveLocal(song: LocalSong) {
  try {
    await run('readwrite', (s) => s.put(song));
  } catch (e) {
    console.error(e);
    throw new Error(L('The browser did not save the song (no space left or private mode).', 'Przeglądarka nie zapisała utworu (brak miejsca albo tryb prywatny).'));
  }
  // prośba, żeby przeglądarka nie kasowała danych przy braku miejsca
  void navigator.storage?.persist?.().catch(() => false);
}

export async function removeLocal(id: string) {
  await run('readwrite', (s) => s.delete(id));
}

export async function updateLocalMeta(id: string, patch: Partial<SongMeta>) {
  const x = await getLocal(id);
  await run('readwrite', (s) => s.put({ ...x, meta: { ...x.meta, ...patch } }));
}
