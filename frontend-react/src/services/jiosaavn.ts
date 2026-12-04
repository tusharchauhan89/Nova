import api from "../api/axios";
import type { Song } from "../context/PlayerContext";

export interface JioSaavnSyncPreferences {
  favorite_artists: string[];
  preferred_languages: string[];
  autoplay_radio: boolean;
  linked_playlists: {
    id: string;
    name: string;
    url: string;
    songCount?: number;
  }[];
}

export interface JioSaavnStatus {
  service: string;
  direct_oauth_supported: boolean;
  policy_note: string;
  supported_features: string[];
}

export interface ResolvedJioSaavnLink {
  kind: "playlist" | "album" | "song" | "artist";
  id: string;
  name: string;
  subtitle: string;
  image: { quality: string; url: string }[];
  url: string;
  songs: Song[];
}

const PREFS_STORAGE_KEY = "wave-jiosaavn-sync-prefs";

export const DEFAULT_SYNC_PREFS: JioSaavnSyncPreferences = {
  favorite_artists: [],
  preferred_languages: ["hindi", "english"],
  autoplay_radio: true,
  linked_playlists: [],
};

export function getLocalSyncPreferences(): JioSaavnSyncPreferences {
  if (typeof window === "undefined") return DEFAULT_SYNC_PREFS;
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_SYNC_PREFS;
    return { ...DEFAULT_SYNC_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SYNC_PREFS;
  }
}

export function saveLocalSyncPreferences(prefs: JioSaavnSyncPreferences) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

export async function getJioSaavnStatus(): Promise<JioSaavnStatus> {
  const res = await api.get("/api/jiosaavn/status");
  return res.data?.data;
}

export async function resolveJioSaavnLink(
  urlOrId: string
): Promise<ResolvedJioSaavnLink> {
  const res = await api.post("/api/jiosaavn/resolve", {
    url_or_id: urlOrId.trim(),
  });
  return res.data?.data;
}

export async function importJioSaavnPlaylist(
  urlOrId: string,
  customName?: string,
  isPublic = false
) {
  const res = await api.post("/api/jiosaavn/import-playlist", {
    url_or_id: urlOrId.trim(),
    custom_name: customName?.trim() || undefined,
    is_public: isPublic,
  });
  return res.data?.data;
}

export async function getSyncPreferences(): Promise<JioSaavnSyncPreferences> {
  try {
    const res = await api.get("/api/jiosaavn/preferences");
    const prefs = { ...DEFAULT_SYNC_PREFS, ...(res.data?.data || {}) };
    saveLocalSyncPreferences(prefs);
    return prefs;
  } catch {
    return getLocalSyncPreferences();
  }
}

export async function saveSyncPreferences(
  prefs: JioSaavnSyncPreferences
): Promise<JioSaavnSyncPreferences> {
  saveLocalSyncPreferences(prefs);
  if (localStorage.getItem("access_token")) {
    try {
      const res = await api.put("/api/jiosaavn/preferences", prefs);
      const saved = { ...DEFAULT_SYNC_PREFS, ...(res.data?.data || prefs) };
      saveLocalSyncPreferences(saved);
      return saved;
    } catch {
      // Keep local fallback if backend update fails
    }
  }
  return prefs;
}
