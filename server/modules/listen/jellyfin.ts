/**
 * Jellyfin, read-only, for Music (2026-12). The key lives in the server's own
 * environment (BURROW_JELLYFIN_URL, BURROW_JELLYFIN_KEY) and travels only in the
 * X-Emby-Token header to Jellyfin; no browser ever sees it. Audio and cover art
 * reach the wall through the app's own routes, which call these.
 */
export type JellyfinConfig = { base: string; key: string };

export function jellyfinConfig(): JellyfinConfig | null {
  const base = process.env.BURROW_JELLYFIN_URL?.trim().replace(/\/+$/, '');
  const key = process.env.BURROW_JELLYFIN_KEY?.trim();
  return base && key ? { base, key } : null;
}

export class JellyfinError extends Error {
  constructor(public status: number | null, message: string) { super(message); }
}

const DEADLINE_MS = 8000;
const ID = /^[0-9a-f]{32}$/i;
export const jellyfinId = (raw: unknown): string | null => (typeof raw === 'string' && ID.test(raw) ? raw.toLowerCase() : null);

async function get(cfg: JellyfinConfig, path: string, init: { range?: string | null; stream?: boolean; signal?: AbortSignal } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'X-Emby-Token': cfg.key, accept: '*/*' };
  if (init.range) headers.range = init.range;
  // A deadline for Jellyfin to answer; a stream keeps flowing after that, for as long as the song (or the listener) lasts.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  try {
    return await fetch(cfg.base + path, { headers, redirect: 'error', signal });
  } catch {
    throw new JellyfinError(null, `Jellyfin could not be reached for ${path.split('?')[0]}`);
  } finally {
    if (init.stream) clearTimeout(timer);
    else setTimeout(() => clearTimeout(timer), 0);
  }
}

async function json<T>(cfg: JellyfinConfig, path: string, signal?: AbortSignal): Promise<T> {
  const res = await get(cfg, path, { signal });
  if (!res.ok) throw new JellyfinError(res.status, `Jellyfin answered ${res.status} for ${path.split('?')[0]}`);
  return (await res.json()) as T;
}

type RawUser = { Id: string; Name: string; Policy?: { IsAdministrator?: boolean } };
let userCache: { base: string; id: string } | null = null;

/** The Jellyfin user whose library is browsed: BURROW_JELLYFIN_USER by name, else the first administrator. */
export async function libraryUser(cfg: JellyfinConfig, signal?: AbortSignal): Promise<string> {
  if (userCache?.base === cfg.base) return userCache.id;
  const users = await json<RawUser[]>(cfg, '/Users', signal);
  const wanted = process.env.BURROW_JELLYFIN_USER?.trim().toLowerCase();
  const user = (wanted && users.find((u) => u.Name.toLowerCase() === wanted)) || users.find((u) => u.Policy?.IsAdministrator) || users[0];
  if (!user) throw new JellyfinError(200, 'Jellyfin has no users');
  userCache = { base: cfg.base, id: user.Id };
  return user.Id;
}

/** One song, album or artist as Music shows it. */
export type MusicEntry = {
  id: string;
  kind: 'album' | 'artist' | 'song';
  name: string;
  /** Album: its artist. Song: its artists. Artist: empty. */
  by: string;
  /** Song: its album's name and id. */
  album?: string;
  albumId?: string;
  year?: number | null;
  seconds?: number | null;
  /** Whether it has a picture (cover art or the album's). */
  art: string | null;
};

type RawItem = {
  Id: string; Name?: string; Type?: string; AlbumArtist?: string; Artists?: string[]; Album?: string; AlbumId?: string;
  ProductionYear?: number; RunTimeTicks?: number; ImageTags?: { Primary?: string }; AlbumPrimaryImageTag?: string;
};

export function entryOf(raw: RawItem): MusicEntry | null {
  const id = jellyfinId(raw.Id);
  if (!id) return null;
  const kind = raw.Type === 'MusicAlbum' ? 'album' : raw.Type === 'MusicArtist' ? 'artist' : raw.Type === 'Audio' ? 'song' : null;
  if (!kind) return null;
  const albumId = jellyfinId(raw.AlbumId) ?? undefined;
  const art = raw.ImageTags?.Primary ? id : raw.AlbumPrimaryImageTag && albumId ? albumId : null;
  return {
    id, kind, name: (raw.Name ?? 'Untitled').slice(0, 200),
    by: (kind === 'album' ? raw.AlbumArtist ?? '' : kind === 'song' ? (raw.Artists ?? []).join(', ') : '').slice(0, 200),
    ...(kind === 'song' ? { album: raw.Album?.slice(0, 200), albumId, seconds: raw.RunTimeTicks ? Math.round(raw.RunTimeTicks / 10_000_000) : null } : {}),
    ...(kind === 'album' ? { year: raw.ProductionYear ?? null } : {}),
    art,
  };
}

const TYPES = { album: 'MusicAlbum', artist: 'MusicArtist', song: 'Audio' } as const;
export type BrowseKind = keyof typeof TYPES;

/** Albums, artists or songs, A to Z, optionally matching words, a page at a time. */
export async function browse(cfg: JellyfinConfig, kind: BrowseKind, query: string, start: number, size: number, signal?: AbortSignal): Promise<{ items: MusicEntry[]; total: number }> {
  const user = await libraryUser(cfg, signal);
  const params = new URLSearchParams({
    IncludeItemTypes: TYPES[kind], Recursive: 'true', SortBy: kind === 'song' ? 'Album,ParentIndexNumber,IndexNumber,SortName' : 'SortName',
    StartIndex: String(start), Limit: String(size), Fields: 'PrimaryImageAspectRatio', EnableImageTypes: 'Primary',
  });
  if (query) params.set('searchTerm', query.slice(0, 100));
  const answer = await json<{ Items?: RawItem[]; TotalRecordCount?: number }>(cfg, `/Users/${user}/Items?${params}`, signal);
  return { items: (answer.Items ?? []).map(entryOf).filter((e): e is MusicEntry => e !== null), total: answer.TotalRecordCount ?? 0 };
}

/** An album's songs in disc and track order, or an artist's songs by album. */
export async function songsOf(cfg: JellyfinConfig, parent: { album?: string; artist?: string }, signal?: AbortSignal): Promise<MusicEntry[]> {
  const user = await libraryUser(cfg, signal);
  const params = new URLSearchParams({ IncludeItemTypes: 'Audio', Recursive: 'true', SortBy: 'Album,ParentIndexNumber,IndexNumber,SortName', Limit: '300' });
  if (parent.album) params.set('ParentId', parent.album);
  if (parent.artist) params.set('ArtistIds', parent.artist);
  const answer = await json<{ Items?: RawItem[] }>(cfg, `/Users/${user}/Items?${params}`, signal);
  return (answer.Items ?? []).map(entryOf).filter((e): e is MusicEntry => e !== null && e.kind === 'song');
}

/** A song's audio, as the browser can play it (Jellyfin transcodes what it cannot), honouring Range. */
export async function audio(cfg: JellyfinConfig, id: string, range: string | null, signal?: AbortSignal): Promise<Response> {
  const user = await libraryUser(cfg, signal);
  const params = new URLSearchParams({
    UserId: user, Container: 'mp3,aac,m4a|aac,m4b|aac,flac,webma,webm|webma,wav,ogg', TranscodingContainer: 'mp3',
    TranscodingProtocol: 'http', AudioCodec: 'mp3', MaxStreamingBitrate: '320000',
  });
  return get(cfg, `/Audio/${id}/universal?${params}`, { range, stream: true, signal });
}

/** An item's cover, small enough for the wall. */
export async function cover(cfg: JellyfinConfig, id: string, signal?: AbortSignal): Promise<Response> {
  return get(cfg, `/Items/${id}/Images/Primary?maxHeight=480&quality=88`, { signal });
}
