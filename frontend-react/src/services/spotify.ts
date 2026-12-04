import api from "../api/axios";
import type { Song } from "../context/PlayerContext";

const SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_API_BASE = "https://api.spotify.com/v1";

const TOKEN_STORAGE_KEY = "wave-spotify-tokens";
const PROFILE_STORAGE_KEY = "wave-spotify-profile";
const VERIFIER_STORAGE_KEY = "wave-spotify-pkce-verifier";
const STATE_STORAGE_KEY = "wave-spotify-pkce-state";
const CLIENT_ID_OVERRIDE_KEY = "wave-spotify-client-id";
const CONSUMED_CODE_KEY = "wave-spotify-consumed-code";

const SCOPES = [
  "user-read-private",
  "user-read-email",
  "user-library-read",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-top-read",
  "user-read-recently-played",
].join(" ");

export interface SpotifyTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope?: string;
}

export interface SpotifyProfile {
  id: string;
  display_name?: string;
  email?: string;
  product?: string;
  country?: string;
  images?: { url: string; width?: number; height?: number }[];
  external_urls?: { spotify?: string };
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  description?: string;
  images?: { url: string }[];
  tracks?: { total: number };
  owner?: { display_name?: string };
  external_urls?: { spotify?: string };
}

export interface SpotifyTrackRaw {
  id: string;
  name: string;
  duration_ms?: number;
  preview_url?: string | null;
  uri?: string;
  external_urls?: { spotify?: string };
  artists?: { id?: string; name: string }[];
  album?: {
    id?: string;
    name?: string;
    release_date?: string;
    images?: { url: string; width?: number; height?: number }[];
  };
}

export function getSpotifyRedirectUri(): string {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/spotify/callback`;
}

export function setLocalSpotifyClientId(clientId: string) {
  if (typeof window === "undefined") return;
  const clean = clientId.trim();
  if (clean) {
    localStorage.setItem(CLIENT_ID_OVERRIDE_KEY, clean);
  } else {
    localStorage.removeItem(CLIENT_ID_OVERRIDE_KEY);
  }
}

export async function resolveSpotifyClientId(): Promise<string | null> {
  const envId = (import.meta.env.VITE_SPOTIFY_CLIENT_ID || "").trim();
  if (envId) return envId;

  if (typeof window !== "undefined") {
    const localOverride = (localStorage.getItem(CLIENT_ID_OVERRIDE_KEY) || "").trim();
    if (localOverride) return localOverride;
  }

  try {
    const res = await api.get("/api/spotify/config");
    const cid = (res.data?.data?.client_id || "").trim();
    return cid || null;
  } catch {
    return null;
  }
}

function generateRandomString(length: number): string {
  const possible =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const values = window.crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (v) => possible[v % possible.length]).join("");
}

async function generateCodeChallenge(codeVerifier: string): Promise<string> {
  const data = new TextEncoder().encode(codeVerifier);
  const digest = await window.crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function getStoredSpotifyTokens(): SpotifyTokens | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SpotifyTokens) : null;
  } catch {
    return null;
  }
}

export function getSpotifyUserProfile(): SpotifyProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SpotifyProfile) : null;
  } catch {
    return null;
  }
}

export function isSpotifyConnected(): boolean {
  const tokens = getStoredSpotifyTokens();
  return Boolean(tokens?.access_token);
}

export function disconnectSpotify() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
  sessionStorage.removeItem(STATE_STORAGE_KEY);
  sessionStorage.removeItem(CONSUMED_CODE_KEY);
}

export async function redirectToSpotifyLogin(overrideClientId?: string) {
  if (overrideClientId) {
    setLocalSpotifyClientId(overrideClientId);
  }
  const clientId = await resolveSpotifyClientId();
  if (!clientId) {
    throw new Error(
      "Spotify Client ID is not configured yet. Add SPOTIFY_CLIENT_ID / VITE_SPOTIFY_CLIENT_ID or enter your Spotify App Client ID."
    );
  }

  const codeVerifier = generateRandomString(96);
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = generateRandomString(32);

  localStorage.setItem(VERIFIER_STORAGE_KEY, codeVerifier);
  localStorage.setItem(STATE_STORAGE_KEY, state);
  sessionStorage.removeItem(CONSUMED_CODE_KEY);

  const authUrl = new URL(SPOTIFY_AUTH_URL);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", getSpotifyRedirectUri());
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("scope", SCOPES);
  authUrl.searchParams.set("show_dialog", "true");

  window.location.href = authUrl.toString();
}

export async function handleSpotifyCallback(
  code: string,
  returnedState?: string | null
): Promise<SpotifyProfile> {
  const expectedState = localStorage.getItem(STATE_STORAGE_KEY);
  if (expectedState && returnedState && expectedState !== returnedState) {
    throw new Error("OAuth state mismatch. Please try connecting Spotify again.");
  }

  // Prevent React StrictMode double invocation from failing on a one-time code
  if (sessionStorage.getItem(CONSUMED_CODE_KEY) === code) {
    const existing = getSpotifyUserProfile();
    if (existing) return existing;
  }
  sessionStorage.setItem(CONSUMED_CODE_KEY, code);

  const codeVerifier = localStorage.getItem(VERIFIER_STORAGE_KEY);
  const clientId = await resolveSpotifyClientId();

  if (!codeVerifier || !clientId) {
    throw new Error("Missing PKCE verifier or Spotify Client ID.");
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "authorization_code",
    code,
    redirect_uri: getSpotifyRedirectUri(),
    code_verifier: codeVerifier,
  });

  const resp = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || "Spotify token exchange failed."
    );
  }

  const tokens: SpotifyTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scope: data.scope,
  };

  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
  localStorage.removeItem(VERIFIER_STORAGE_KEY);
  localStorage.removeItem(STATE_STORAGE_KEY);

  const profile = await fetchSpotifyMe();
  return profile;
}

export async function refreshSpotifyToken(): Promise<string | null> {
  const existing = getStoredSpotifyTokens();
  const clientId = await resolveSpotifyClientId();
  if (!existing?.refresh_token || !clientId) {
    return null;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "refresh_token",
    refresh_token: existing.refresh_token,
  });

  const resp = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!resp.ok) {
    disconnectSpotify();
    return null;
  }

  const data = await resp.json();
  if (!data.access_token) {
    disconnectSpotify();
    return null;
  }

  const updated: SpotifyTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || existing.refresh_token,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scope: data.scope || existing.scope,
  };
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(updated));
  return updated.access_token;
}

async function getValidSpotifyAccessToken(): Promise<string> {
  const tokens = getStoredSpotifyTokens();
  if (!tokens?.access_token) {
    throw new Error("Spotify account not connected.");
  }
  if (Date.now() > tokens.expires_at - 60_000) {
    const refreshed = await refreshSpotifyToken();
    if (!refreshed) {
      throw new Error("Spotify session expired. Please reconnect.");
    }
    return refreshed;
  }
  return tokens.access_token;
}

async function spotifyFetch<T>(path: string): Promise<T> {
  let token = await getValidSpotifyAccessToken();
  let resp = await fetch(`${SPOTIFY_API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (resp.status === 401) {
    const refreshed = await refreshSpotifyToken();
    if (!refreshed) {
      throw new Error("Spotify session expired. Please reconnect.");
    }
    token = refreshed;
    resp = await fetch(`${SPOTIFY_API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Spotify API error (${resp.status})`
    );
  }

  return (await resp.json()) as T;
}

export async function fetchSpotifyMe(): Promise<SpotifyProfile> {
  const profile = await spotifyFetch<SpotifyProfile>("/me");
  localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  return profile;
}

export function spotifyTrackToWaveSong(raw: SpotifyTrackRaw): Song {
  const imgs = (raw.album?.images || []).slice().reverse().map((img) => ({
    quality: img.width ? `${img.width}x${img.height || img.width}` : "default",
    url: img.url,
  }));

  return {
    id: `spotify:${raw.id}`,
    name: raw.name || "Unknown Track",
    duration: Math.round((raw.duration_ms || 0) / 1000),
    image: imgs,
    artists: {
      primary: (raw.artists || []).map((a) => ({
        id: a.id,
        name: a.name,
      })),
    },
    album: {
      id: raw.album?.id,
      name: raw.album?.name,
    },
    year: raw.album?.release_date?.slice(0, 4),
    url: raw.external_urls?.spotify,
    _source: "spotify",
    spotifyId: raw.id,
    spotifyUri: raw.uri,
    durationMs: raw.duration_ms,
    previewUrl: raw.preview_url || undefined,
  };
}

export async function getSpotifyPlaylists(
  limit = 30
): Promise<SpotifyPlaylistSummary[]> {
  const data = await spotifyFetch<{ items?: SpotifyPlaylistSummary[] }>(
    `/me/playlists?limit=${limit}`
  );
  return data.items || [];
}

export async function getSpotifyPlaylistTracks(
  playlistId: string,
  limit = 50
): Promise<Song[]> {
  const data = await spotifyFetch<{ items?: { track?: SpotifyTrackRaw | null }[] }>(
    `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}`
  );
  return (data.items || [])
    .map((item) => item.track)
    .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id))
    .map(spotifyTrackToWaveSong);
}

export async function getSpotifySavedTracks(limit = 40): Promise<Song[]> {
  const data = await spotifyFetch<{ items?: { track?: SpotifyTrackRaw | null }[] }>(
    `/me/tracks?limit=${limit}`
  );
  return (data.items || [])
    .map((item) => item.track)
    .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id))
    .map(spotifyTrackToWaveSong);
}

export async function getSpotifyTopTracks(limit = 25): Promise<Song[]> {
  const data = await spotifyFetch<{ items?: SpotifyTrackRaw[] }>(
    `/me/top/tracks?limit=${limit}&time_range=medium_term`
  );
  return (data.items || []).filter((t) => t?.id).map(spotifyTrackToWaveSong);
}

export async function getSpotifyRecentlyPlayed(limit = 25): Promise<Song[]> {
  const data = await spotifyFetch<{ items?: { track?: SpotifyTrackRaw | null }[] }>(
    `/me/player/recently-played?limit=${limit}`
  );
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const item of data.items || []) {
    const t = item.track;
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(spotifyTrackToWaveSong(t));
  }
  return out;
}

export async function searchSpotifyTracks(
  query: string,
  limit = 24
): Promise<Song[]> {
  const data = await spotifyFetch<{
    tracks?: { items?: SpotifyTrackRaw[] };
  }>(`/search?type=track&limit=${limit}&q=${encodeURIComponent(query)}`);
  return (data.tracks?.items || []).filter((t) => t?.id).map(spotifyTrackToWaveSong);
}

export async function matchSpotifyTrackForPlayback(song: Song): Promise<{
  streamUrl: string;
  matchedSong?: Song | null;
}> {
  const artists = (song.artists?.primary || []).map((a) => a.name).filter(Boolean);
  const res = await api.post("/api/spotify/match-track", {
    title: song.name,
    artists,
    album: song.album?.name,
    duration_ms:
      typeof song.durationMs === "number"
        ? song.durationMs
        : (song.duration || 0) * 1000,
    preview_url: typeof song.previewUrl === "string" ? song.previewUrl : undefined,
  });

  const payload = res.data?.data;
  if (payload?.matched && payload?.streamUrl) {
    return {
      streamUrl: payload.streamUrl,
      matchedSong: payload.song || null,
    };
  }

  if (typeof song.previewUrl === "string" && song.previewUrl) {
    return { streamUrl: song.previewUrl, matchedSong: null };
  }

  throw new Error(
    `Could not find a playable stream for "${song.name}" in WAVE.`
  );
}

export async function importSpotifyPlaylistToWave(
  name: string,
  tracks: Song[],
  description = "Imported from Spotify"
) {
  const res = await api.post("/api/spotify/import-playlist", {
    name,
    description,
    tracks,
  });
  return res.data?.data;
}
