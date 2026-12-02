/**
 * YouTube links: pull the 11-character video id out of anything a phone's
 * Share sheet or address bar hands over, and look up a title through the
 * public oEmbed endpoint (no API key). A lookup that fails still queues the
 * video under a plain title, so a slow network never blocks the wall.
 */
const ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

export function youtubeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (ID.test(text)) return text;
  // A shared message can carry words around the link: take the first URL in it.
  const found = text.match(/https?:\/\/\S+/)?.[0] ?? (/^(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(text) ? `https://${text}` : null);
  if (!found) return null;
  let url: URL;
  try { url = new URL(found); } catch { return null; }
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  if (url.hostname.toLowerCase().endsWith('youtu.be')) {
    const id = url.pathname.split('/')[1] ?? '';
    return ID.test(id) ? id : null;
  }
  const v = url.searchParams.get('v');
  if (v && ID.test(v)) return v;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0]!) && ID.test(parts[1]!)) return parts[1]!;
  return null;
}

export type VideoInfo = { title: string; channel: string | null };

export async function videoInfo(id: string, fetcher: typeof fetch = fetch): Promise<VideoInfo> {
  const fallback = { title: 'YouTube video', channel: null };
  if (process.env.NODE_ENV === 'test') return fallback;
  try {
    const target = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const res = await fetcher(target, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return fallback;
    const body = (await res.json()) as { title?: unknown; author_name?: unknown };
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : fallback.title;
    const channel = typeof body.author_name === 'string' && body.author_name.trim() ? body.author_name.trim().slice(0, 120) : null;
    return { title, channel };
  } catch {
    return fallback;
  }
}
