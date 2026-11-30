// Most do serwera utworów: w `npm run dev` obsługuje go plugin Vite (yt-dlp),
// a po wdrożeniu Worker Cloudflare (worker/index.js). Interfejs jest ten sam.
export type ServerMode = 'off' | 'dev' | 'cloud';

export interface YtInfo {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  audio: string;
  mime: string;
  stream: string;
  /** dostępne warianty: m4a (Safari) i webm (Chrome/Android) */
  streams?: Record<string, string>;
  /** zapasowy dostawca (noTube) — strumień tego samego utworu jako MP3 */
  alt?: string;
  /** nagłówek ciasteczek dla `alt` (noTube wymaga sesji) */
  cookie?: string;
}

/** Sprawdza, czy wyszukiwanie/import są dostępne na tym hostingu. */
export async function detectServer(): Promise<ServerMode> {
  try {
    const r = await fetch('api/health', {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return 'off';
    const j = (await r.json()) as { ok?: boolean; mode?: string };
    if (!j?.ok) return 'off';
    return j.mode === 'dev' ? 'dev' : 'cloud';
  } catch {
    return 'off';
  }
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as { error?: string } & T;
  if (!r.ok) throw new Error(j?.error || `Serwer odpowiedział błędem ${r.status}.`);
  return j;
}

export function searchYt(query: string) {
  return postJson<{ results: { id: string; title: string; channel: string; duration: number }[] }>('api/search', {
    q: query,
  });
}

export function infoYt(url: string) {
  return postJson<YtInfo>('api/yt', { url });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function errorText(r: Response) {
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  return j?.error || `Serwer odpowiedział błędem ${r.status}.`;
}

/**
 * Pobiera cały plik audio z serwera i raportuje postęp w bajtach.
 * Używa zakresów (Range) i wznawia po przerwanym połączeniu.
 * Gdy serwer podał rozmiar, a przyszło mniej (YouTube potrafi oddać 0 bajtów),
 * pobranie jest ponawiane — niekompletny plik nie trafia nigdy do gry.
 */
export async function downloadAudio(
  url: string,
  onProgress?: (received: number, total: number) => void,
  extraHeaders?: Record<string, string>,
): Promise<{ bytes: Uint8Array; mime: string }> {
  let mime = 'audio/mp4';
  let total = 0;
  let received = 0;
  let attempts = 0;
  let lastProgress = 0;
  const chunks: Uint8Array[] = [];

  while (attempts < 4) {
    const headers: Record<string, string> = { 'cache-control': 'no-cache', ...extraHeaders };
    if (received > 0) headers.range = `bytes=${received}-`;
    const r = await fetch(url, { cache: 'no-store', headers });
    if (!r.ok && r.status !== 206) throw new Error(await errorText(r));
    mime = (r.headers.get('content-type') || mime).split(';')[0];
    const range = r.headers.get('content-range') || '';
    const rangeTotal = Number(/bytes\s+[\d?]+-\d+\/(\d+)/i.exec(range)?.[1]);
    if (!total) total = rangeTotal || Number(r.headers.get('content-length')) || 0;
    if (r.status === 200 && received > 0) {
      // serwer zignorował zakres — zaczynamy od nowa
      received = 0;
      chunks.length = 0;
    }

    const reader = r.body?.getReader();
    try {
      if (!reader) {
        const all = new Uint8Array(await r.arrayBuffer());
        chunks.push(all);
        received += all.byteLength;
        break;
      }
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        chunks.push(value);
        received += value.byteLength;
        const now = Date.now();
        if (now - lastProgress > 200) {
          lastProgress = now;
          onProgress?.(received, total);
        }
      }
    } catch {
      // połączenie zerwane — ponawiamy od miejsca, w którym stanęło
      attempts++;
      if (attempts >= 4) throw new Error('Połączenie z serwerem się zerwało. Spróbuj ponownie.');
      onProgress?.(received, total);
      await sleep(500 * attempts);
      continue;
    }
    // odpowiedź krótsza niż zapowiedziany rozmiar (np. puste 0 B) — dogrywamy od miejsca przerwania
    if (total && received < total) {
      attempts++;
      if (attempts >= 4) throw new Error('Pobieranie przerwane zbyt wiele razy. Spróbuj ponownie.');
      await sleep(300 * attempts);
      continue;
    }
    break;
  }

  if (!chunks.length || received === 0 || (total && received < total)) throw new Error('Nie udało się pobrać audio.');
  const bytes = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.byteLength;
  }
  onProgress?.(received, total || received);
  return { bytes, mime };
}

/** Rozgrzewka Workera (sesja YouTube), żeby pierwszy import trwał krócej. Niczego nie blokuje. */
export function warmServer() {
  fetch('api/warm', { method: 'POST' }).catch(() => {});
}
