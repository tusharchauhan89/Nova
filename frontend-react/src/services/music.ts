import api from "../api/axios";
import type { Song } from "../context/PlayerContext";
import { getLocalSyncPreferences } from "./jiosaavn";

function unwrapData(payload: any): any {
  let d = payload;
  if (d?.data !== undefined) d = d.data;
  if (d?.data !== undefined && (d.path || d.data?.songs || d.data?.results)) d = d.data;
  if (d?.data !== undefined && !Array.isArray(d) && !d.songs && !d.results && !d.id) d = d.data;
  return d;
}

export function canonicalSongTitle(title?: string): string {
  if (!title) return "";
  return String(title)
    .toLowerCase()
    .replace(/&quot;|&#039;|&amp;/g, " ")
    .replace(/\s*[([{][^)\]}]*[)\]}](\s*[([{][^)\]}]*[)\]}])*/g, "")
    .replace(
      /\s*[-–—|:]\s*(?:from\s+.*|lofi|lo-fi|slowed.*|reverb.*|remix.*|unplugged.*|acoustic.*|instrumental.*|reprise.*|karaoke.*|cover.*|live.*|version.*|edit.*)\s*$/i,
      ""
    )
    .replace(/[^\w\s\u0900-\u097F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function getPrimaryArtistName(song: any): string {
  const first =
    song?.artists?.primary?.[0]?.name ||
    song?.primaryArtists ||
    song?.singers ||
    song?.artist ||
    "";
  return String(first).split(",")[0].trim().toLowerCase();
}

export function isSameTrack(a?: Song | null, b?: Song | null): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && String(a.id) === String(b.id)) return true;

  const ta = canonicalSongTitle(a.name);
  const tb = canonicalSongTitle(b.name);
  if (!ta || !tb || ta !== tb) return false;

  const aa = getPrimaryArtistName(a);
  const ab = getPrimaryArtistName(b);
  if (!aa || !ab) return true;
  return aa === ab || aa.includes(ab) || ab.includes(aa);
}

export function normalizeSong(raw: any): Song {
  if (!raw) return { id: "", name: "Unknown" };
  const downloadUrl =
    raw.downloadUrl ||
    raw.download_url ||
    (raw.media_url ? [{ quality: "default", url: raw.media_url }] : undefined);
  let artists = raw.artists;
  if (!artists && (raw.primaryArtists || raw.singers || raw.artist)) {
    const names = String(raw.primaryArtists || raw.singers || raw.artist)
      .split(",")
      .map((n: string) => n.trim())
      .filter(Boolean);
    artists = { primary: names.map((name: string) => ({ name })) };
  }
  return {
    id: String(raw.id || raw.song_id || ""),
    name: raw.name || raw.title || raw.song || "Unknown",
    duration: Number(raw.duration) || 0,
    image: Array.isArray(raw.image)
      ? raw.image
      : raw.image
      ? [{ quality: "default", url: raw.image }]
      : undefined,
    downloadUrl,
    artists,
    album: raw.album,
    language: raw.language,
    ...raw,
  };
}

export function extractSongs(payload: any): Song[] {
  const d = unwrapData(payload);
  const list: any[] = [];
  const push = (arr: any) => {
    if (!Array.isArray(arr)) return;
    for (const s of arr) {
      if (!s) continue;
      if (s.type && s.type !== "song" && !s.downloadUrl && !s.name && !s.title) continue;
      list.push(s);
    }
  };
  if (d?.songs?.results) push(d.songs.results);
  else if (Array.isArray(d?.songs)) push(d.songs);
  if (d?.topQuery?.results) push(d.topQuery.results);
  if (Array.isArray(d?.results)) push(d.results);
  if (Array.isArray(d)) push(d);
  if (Array.isArray(d?.data)) push(d.data);

  const seen: Record<string, boolean> = {};
  return list
    .map(normalizeSong)
    .filter((s) => {
      if (!s.id || seen[s.id]) return false;
      seen[s.id] = true;
      return true;
    });
}

export function getBestStreamUrl(song: any): string {
  const dl = song?.downloadUrl || song?.download_url;
  if (Array.isArray(dl) && dl.length) {
    const best = dl[dl.length - 1];
    return best?.url || best?.link || "";
  }
  if (typeof dl === "string") return dl;
  if (song?.media_url) return song.media_url;
  return "";
}

export const searchMusic = async (
  query: string,
  limit = 20,
  page = 0
): Promise<Song[]> => {
  const res = await api.get("/api/music/search", {
    params: { query, limit, page },
  });
  return extractSongs(res.data);
};

export const searchAll = async (query: string, limit = 50) => {
  const res = await api.get("/api/music/search", {
    params: { query, limit },
  });
  return { songs: extractSongs(res.data), raw: res.data };
};

export const searchPlaylists = async (query: string, limit = 10) => {
  const res = await api.get("/api/music/search/playlists", {
    params: { query, limit },
  });
  return res.data?.data || [];
};

export const getSong = async (songId: string): Promise<Song> => {
  const res = await api.get(`/api/music/song/${songId}`);
  const data = unwrapData(res.data) || res.data?.data || res.data;
  if (Array.isArray(data)) return normalizeSong(data[0]);
  if (data?.songs) return normalizeSong(data.songs[0]);
  return normalizeSong(data);
};

export const likeSong = async (song: any) => {
  return (
    await api.post("/api/playlists/liked", {
      song_id: String(song.id),
      song_data: song,
    })
  ).data;
};

export const unlikeSong = async (songId: string) => {
  return (await api.delete(`/api/playlists/liked/${songId}`)).data;
};

export const getLikedSongs = async (): Promise<Song[]> => {
  const res = await api.get("/api/playlists/liked/list");
  return (res.data?.data || []).map((row: any) =>
    normalizeSong(row.song_data || row)
  );
};

export const addHistory = async (song: any) => {
  if (!localStorage.getItem("access_token")) return;
  try {
    await api.post("/api/playlists/history", {
      song_id: String(song.id),
      song_data: song,
    });
  } catch (e) {
    console.error("history save fail", e);
  }
};

export const getHistory = async () => {
  const res = await api.get("/api/playlists/history");
  const rows = res.data?.data || [];
  const seen: Record<string, boolean> = {};
  const out: any[] = [];
  for (const row of rows) {
    const s = normalizeSong(row.song_data || row);
    if (!s?.id || seen[s.id]) continue;
    seen[s.id] = true;
    out.push(s);
  }
  return out;
};

export interface RelatedOptions {
  excludeIds?: string[];
  excludeTitles?: string[];
}

export const getRelatedSongs = async (
  song: Song,
  limit = 15,
  options: RelatedOptions = {}
): Promise<Song[]> => {
  const prefs = getLocalSyncPreferences();
  const primaryArtists = Array.isArray(song.artists?.primary)
    ? song.artists.primary
    : [];

  const artistNames = primaryArtists
    .map((a: any) => a?.name)
    .filter(Boolean) as string[];
  const artistIds = primaryArtists
    .map((a: any) => a?.id)
    .filter(Boolean)
    .map(String) as string[];

  try {
    const res = await api.post("/api/music/recommendations", {
      song_id: song.id || undefined,
      title: song.name || undefined,
      artists: artistNames,
      artist_ids: artistIds,
      album_id: song.album?.id ? String(song.album.id) : undefined,
      album: song.album?.name || undefined,
      language: song.language || undefined,
      year: (song as any).year ? String((song as any).year) : undefined,
      exclude_ids: options.excludeIds || [],
      exclude_titles: options.excludeTitles || [],
      preferred_artists: prefs.favorite_artists || [],
      preferred_languages: prefs.preferred_languages || [],
      limit,
    });

    const rawList = res.data?.data;
    if (Array.isArray(rawList) && rawList.length > 0) {
      return rawList.map(normalizeSong);
    }
  } catch (err) {
    console.warn("Backend recommendations fallback:", err);
  }

  // Fallback if backend recommendations endpoint is unavailable
  try {
    const mainArtist = artistNames[0] || "";
    const albumName = song.album?.name || "";
    const lang = song.language || "hindi";
    const queries = [
      mainArtist ? `${mainArtist}` : "",
      albumName ? `${albumName}` : "",
      `top ${lang} songs`,
    ].filter(Boolean);

    const results: Song[] = [];
    for (const q of queries.slice(0, 2)) {
      const list = await searchMusic(q, limit + 10);
      results.push(...list);
    }

    const blockedIds = new Set<string>([
      String(song.id),
      ...(options.excludeIds || []).map(String),
    ]);
    const blockedTitles = new Set<string>([
      canonicalSongTitle(song.name),
      ...(options.excludeTitles || []).map(canonicalSongTitle),
    ]);

    const out: Song[] = [];
    for (const cand of results) {
      const canon = canonicalSongTitle(cand.name);
      if (!cand.id || blockedIds.has(cand.id) || (canon && blockedTitles.has(canon))) {
        continue;
      }
      blockedIds.add(cand.id);
      if (canon) blockedTitles.add(canon);
      out.push(cand);
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    console.error("Related songs fallback failed:", err);
    return [];
  }
};
