import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Disc3,
  ShieldCheck,
  Heart,
  ListMusic,
  TrendingUp,
  Clock,
  Search,
  LogOut,
  Play,
  Download,
  ArrowLeft,
  RefreshCw,
} from "lucide-react";
import {
  disconnectSpotify,
  fetchSpotifyMe,
  getSpotifyPlaylists,
  getSpotifyPlaylistTracks,
  getSpotifyRecentlyPlayed,
  getSpotifyRedirectUri,
  getSpotifySavedTracks,
  getSpotifyTopTracks,
  getSpotifyUserProfile,
  importSpotifyPlaylistToWave,
  isSpotifyConnected,
  redirectToSpotifyLogin,
  resolveSpotifyClientId,
  searchSpotifyTracks,
  type SpotifyPlaylistSummary,
  type SpotifyProfile,
} from "../../services/spotify";
import { isLoggedIn } from "../../services/auth";
import { usePlayer, type Song } from "../../context/PlayerContext";
import SongCard from "../../components/SongCard";
import "./SpotifyPage.css";

type SpotifyTab = "liked" | "playlists" | "top" | "recent" | "search";

export default function SpotifyPage() {
  const navigate = useNavigate();
  const { playSong } = usePlayer();

  const [connected, setConnected] = useState(isSpotifyConnected());
  const [profile, setProfile] = useState<SpotifyProfile | null>(
    getSpotifyUserProfile()
  );
  const [clientIdConfigured, setClientIdConfigured] = useState<boolean>(true);
  const [customClientId, setCustomClientId] = useState("");
  const [connecting, setConnecting] = useState(false);

  const [activeTab, setActiveTab] = useState<SpotifyTab>("liked");
  const [loading, setLoading] = useState(() => isSpotifyConnected());
  const [error, setError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const [likedTracks, setLikedTracks] = useState<Song[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [topTracks, setTopTracks] = useState<Song[]>([]);
  const [recentTracks, setRecentTracks] = useState<Song[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Song[]>([]);

  const [selectedPlaylist, setSelectedPlaylist] =
    useState<SpotifyPlaylistSummary | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Song[]>([]);
  const [importingPlaylist, setImportingPlaylist] = useState(false);

  useEffect(() => {
    resolveSpotifyClientId().then((cid) => setClientIdConfigured(Boolean(cid)));
  }, []);

  const loadConnectedData = async () => {
    if (!isSpotifyConnected()) return;
    setLoading(true);
    setError("");
    try {
      const [me, saved, pls, top, recent] = await Promise.all([
        fetchSpotifyMe(),
        getSpotifySavedTracks(40).catch(() => []),
        getSpotifyPlaylists(30).catch(() => []),
        getSpotifyTopTracks(25).catch(() => []),
        getSpotifyRecentlyPlayed(25).catch(() => []),
      ]);
      setProfile(me);
      setLikedTracks(saved);
      setPlaylists(pls);
      setTopTracks(top);
      setRecentTracks(recent);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to load Spotify data.";
      setError(msg);
      if (!isSpotifyConnected()) {
        setConnected(false);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;

    Promise.all([
      fetchSpotifyMe(),
      getSpotifySavedTracks(40).catch(() => []),
      getSpotifyPlaylists(30).catch(() => []),
      getSpotifyTopTracks(25).catch(() => []),
      getSpotifyRecentlyPlayed(25).catch(() => []),
    ])
      .then(([me, saved, pls, top, recent]) => {
        if (cancelled) return;
        setProfile(me);
        setLikedTracks(saved);
        setPlaylists(pls);
        setTopTracks(top);
        setRecentTracks(recent);
        setError("");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Failed to load Spotify data.";
        setError(msg);
        if (!isSpotifyConnected()) {
          setConnected(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [connected]);

  const handleConnect = async () => {
    setConnecting(true);
    setError("");
    try {
      await redirectToSpotifyLogin(customClientId || undefined);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to start Spotify login."
      );
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    disconnectSpotify();
    setConnected(false);
    setProfile(null);
    setLikedTracks([]);
    setPlaylists([]);
    setTopTracks([]);
    setRecentTracks([]);
    setSelectedPlaylist(null);
    setPlaylistTracks([]);
  };

  const handleOpenPlaylist = async (pl: SpotifyPlaylistSummary) => {
    setSelectedPlaylist(pl);
    setLoading(true);
    setError("");
    try {
      const tracks = await getSpotifyPlaylistTracks(pl.id, 50);
      setPlaylistTracks(tracks);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not load playlist tracks."
      );
      setPlaylistTracks([]);
    } finally {
      setLoading(false);
    }
  };

  const handleImportToWave = async () => {
    if (!selectedPlaylist || !playlistTracks.length) return;
    if (!isLoggedIn()) {
      navigate("/login");
      return;
    }
    setImportingPlaylist(true);
    setError("");
    setInfoMsg("");
    try {
      const res = await importSpotifyPlaylistToWave(
        selectedPlaylist.name,
        playlistTracks,
        selectedPlaylist.description || "Imported from Spotify"
      );
      setInfoMsg(
        `Saved ${res?.imported_count || playlistTracks.length} songs into your WAVE library as "${selectedPlaylist.name}".`
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to save playlist to WAVE."
      );
    } finally {
      setImportingPlaylist(false);
    }
  };

  const handleSpotifySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setActiveTab("search");
    setSelectedPlaylist(null);
    setLoading(true);
    setError("");
    try {
      const tracks = await searchSpotifyTracks(q, 24);
      setSearchResults(tracks);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Spotify search failed.");
    } finally {
      setLoading(false);
    }
  };

  if (!connected) {
    return (
      <div className="spotify-page">
        <div className="spotify-connect-box">
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
            <Disc3 size={34} color="#1db954" />
            <h1 style={{ margin: 0 }}>Connect Your Spotify</h1>
          </div>
          <p>
            Log in securely with your official Spotify account using OAuth 2.0
            PKCE. WAVE never asks for or stores your Spotify password. Once
            connected, you can access and stream your Spotify playlists, liked
            tracks, top songs, and search results right inside WAVE.
          </p>

          <ul className="spotify-feature-list">
            <li>
              <Heart size={16} />
              <span>Your Spotify Liked Songs</span>
            </li>
            <li>
              <ListMusic size={16} />
              <span>Your Personal & Saved Playlists</span>
            </li>
            <li>
              <TrendingUp size={16} />
              <span>Your Top Tracks & Artists</span>
            </li>
            <li>
              <ShieldCheck size={16} />
              <span>Official Spotify OAuth 2.0 PKCE</span>
            </li>
          </ul>

          {error && <div className="spotify-error">{error}</div>}

          <button
            type="button"
            className="spotify-btn-primary"
            onClick={handleConnect}
            disabled={connecting}
          >
            <Disc3 size={18} />
            {connecting ? "Redirecting to Spotify…" : "Login with Spotify"}
          </button>

          {!clientIdConfigured && (
            <div className="spotify-setup-box">
              <strong>Spotify App Setup (for Developer / Local Testing):</strong>
              <br />
              Set <code>SPOTIFY_CLIENT_ID</code> on your backend (or{" "}
              <code>VITE_SPOTIFY_CLIENT_ID</code> on Vercel), and add this
              Redirect URI in your Spotify Developer Dashboard:
              <br />
              <code>{getSpotifyRedirectUri()}</code>
              <div className="spotify-client-row">
                <input
                  type="text"
                  className="spotify-input"
                  placeholder="Or paste Spotify Client ID here to connect now..."
                  value={customClientId}
                  onChange={(e) => setCustomClientId(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const avatarUrl = profile?.images?.[0]?.url;
  const displayName = profile?.display_name || profile?.id || "Spotify User";
  const initial = displayName.charAt(0).toUpperCase();

  const activeSongs =
    activeTab === "liked"
      ? likedTracks
      : activeTab === "top"
      ? topTracks
      : activeTab === "recent"
      ? recentTracks
      : activeTab === "search"
      ? searchResults
      : [];

  return (
    <div className="spotify-page">
      <div className="spotify-hero-card">
        <div className="spotify-hero-left">
          {avatarUrl ? (
            <img src={avatarUrl} alt={displayName} className="spotify-avatar" />
          ) : (
            <div className="spotify-avatar">{initial}</div>
          )}
          <div className="spotify-hero-meta">
            <h1>{displayName}</h1>
            <p>{profile?.email || "Connected via Spotify OAuth 2.0"}</p>
            <span className="spotify-badge">
              <Disc3 size={12} />
              Spotify{" "}
              {profile?.product === "premium" ? "Premium" : "Connected"}
            </span>
          </div>
        </div>

        <div className="spotify-hero-actions">
          <button
            type="button"
            className="spotify-btn-outline"
            onClick={() => void loadConnectedData()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            type="button"
            className="spotify-btn-outline"
            onClick={handleDisconnect}
          >
            <LogOut size={14} />
            Disconnect
          </button>
        </div>
      </div>

      {error && <div className="spotify-error">{error}</div>}
      {infoMsg && <div className="spotify-info-msg">{infoMsg}</div>}

      <div className="spotify-toolbar">
        <div className="spotify-tabs">
          <button
            type="button"
            className={`spotify-tab ${activeTab === "liked" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("liked");
              setSelectedPlaylist(null);
            }}
          >
            <Heart size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Liked ({likedTracks.length})
          </button>
          <button
            type="button"
            className={`spotify-tab ${
              activeTab === "playlists" ? "active" : ""
            }`}
            onClick={() => setActiveTab("playlists")}
          >
            <ListMusic
              size={13}
              style={{ verticalAlign: -2, marginRight: 5 }}
            />
            Playlists ({playlists.length})
          </button>
          <button
            type="button"
            className={`spotify-tab ${activeTab === "top" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("top");
              setSelectedPlaylist(null);
            }}
          >
            <TrendingUp
              size={13}
              style={{ verticalAlign: -2, marginRight: 5 }}
            />
            Top Tracks
          </button>
          <button
            type="button"
            className={`spotify-tab ${activeTab === "recent" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("recent");
              setSelectedPlaylist(null);
            }}
          >
            <Clock size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
            Recently Played
          </button>
          {searchResults.length > 0 && (
            <button
              type="button"
              className={`spotify-tab ${activeTab === "search" ? "active" : ""}`}
              onClick={() => {
                setActiveTab("search");
                setSelectedPlaylist(null);
              }}
            >
              Search ({searchResults.length})
            </button>
          )}
        </div>

        <form className="spotify-search-form" onSubmit={handleSpotifySearch}>
          <input
            type="text"
            className="spotify-input"
            placeholder="Search Spotify catalog..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button type="submit" className="spotify-btn-outline">
            <Search size={15} />
          </button>
        </form>
      </div>

      {loading && <p style={{ color: "#aaa" }}>Loading Spotify library…</p>}

      {!loading && activeTab === "playlists" && !selectedPlaylist && (
        <div className="spotify-playlists-grid">
          {playlists.map((pl) => (
            <div
              key={pl.id}
              className="spotify-playlist-card"
              onClick={() => void handleOpenPlaylist(pl)}
            >
              <img
                src={pl.images?.[0]?.url || ""}
                alt={pl.name}
              />
              <div>
                <h3>{pl.name}</h3>
                <p>
                  {pl.tracks?.total ?? 0} tracks ·{" "}
                  {pl.owner?.display_name || "Spotify"}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && activeTab === "playlists" && selectedPlaylist && (
        <div>
          <div className="spotify-playlist-detail-header">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button
                type="button"
                className="spotify-btn-outline"
                onClick={() => {
                  setSelectedPlaylist(null);
                  setPlaylistTracks([]);
                }}
              >
                <ArrowLeft size={15} />
                Back
              </button>
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  {selectedPlaylist.name}
                </h2>
                <span style={{ fontSize: 12, color: "#999" }}>
                  {playlistTracks.length} tracks
                </span>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {playlistTracks[0] && (
                <button
                  type="button"
                  className="spotify-btn-primary"
                  onClick={() =>
                    void playSong(playlistTracks[0], playlistTracks, true)
                  }
                >
                  <Play size={15} fill="currentColor" />
                  Play All
                </button>
              )}
              <button
                type="button"
                className="spotify-btn-outline"
                onClick={handleImportToWave}
                disabled={importingPlaylist || !playlistTracks.length}
              >
                <Download size={15} />
                {importingPlaylist ? "Saving…" : "Save to WAVE Library"}
              </button>
            </div>
          </div>

          <div className="spotify-songs-grid">
            {playlistTracks.map((song) => (
              <SongCard key={song.id} song={song} queue={playlistTracks} />
            ))}
          </div>
        </div>
      )}

      {!loading && activeTab !== "playlists" && (
        <>
          {activeSongs.length === 0 ? (
            <p style={{ color: "#888" }}>
              {activeTab === "search"
                ? "Search for any song or artist on Spotify above."
                : "No tracks found in this section."}
            </p>
          ) : (
            <div className="spotify-songs-grid">
              {activeSongs.map((song) => (
                <SongCard
                  key={song.id}
                  song={song}
                  queue={activeTab === "search" ? undefined : activeSongs}
                  mode={activeTab === "search" ? "search" : "playlist"}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
