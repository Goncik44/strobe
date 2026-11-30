// Cache adresów audio YouTube w Workers KV.
// YouTube dławi powtórne żądania z centrów Cloudflare — gdy adres już znamy (zapisany przez
// poprzednie żądanie), kolejne pobrania nie pytają YouTube wcale. TTL krótszy niż `expire` linku.
//
// Bez bindingu KV (np. lokalny emulator) wszystko działa jak zwykle, tylko bez cache.
const KEY = (id) => `audio:${id}`;
const TTL_SECONDS = 20 * 60;

export async function readCachedAudio(env, videoId) {
  const kv = env?.STROBE_KV;
  if (!kv) return null;
  try {
    const raw = await kv.get(KEY(videoId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function writeCachedAudio(env, info) {
  const kv = env?.STROBE_KV;
  if (!kv || !info?.formats) return;
  try {
    await kv.put(KEY(info.videoId), JSON.stringify(info), { expirationTtl: TTL_SECONDS });
  } catch {
    /* cache nie może psuć pobierania */
  }
}

export async function dropCachedAudio(env, videoId) {
  const kv = env?.STROBE_KV;
  if (!kv) return;
  try {
    await kv.delete(KEY(videoId));
  } catch {
    /* ignoruj */
  }
}
