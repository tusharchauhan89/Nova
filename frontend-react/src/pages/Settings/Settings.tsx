import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  Link2,
  Download,
  Play,
  Plus,
  X,
  Search,
  Radio,
  Sparkles,
  Check,
  ExternalLink,
  Disc3,
} from "lucide-react";
import { isSpotifyConnected, getSpotifyUserProfile } from "../../services/spotify";
import {
  getJioSaavnStatus,
  getSyncPreferences,
  importJioSaavnPlaylist,
  resolveJioSaavnLink,
  saveSyncPreferences,
  DEFAULT_SYNC_PREFS,
  type JioSaavnStatus,
  type JioSaavnSyncPreferences,
  type ResolvedJioSaavnLink,
} from "../../services/jiosaavn";
import { searchPlaylists } from "../../services/music";
import { isLoggedIn } from "../../services/auth";
import { usePlayer } from "../../context/PlayerContext";
import "./Settings.css";

interface DiscoveredPlaylist {
  id: string;
  name: string;
  subtitle?: string;
  image?: { quality: string; url: string }[];
  url?: string;
  songCount?: number;
}

function getApiErrorMessage(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response
    ?.data?.detail;
  return detail || fallback;
}

const AVAILABLE_LANGUAGES = [
  "hindi",
  "punjabi",
  "english",
  "tamil",
  "telugu",
  "marathi",
  "bengali",
  "bhojpuri",
];

const SUGGESTED_ARTISTS = [
  "Arijit Singh",
  "Pritam",
  "Mithoon",
  "Shreya Ghoshal",
  "Diljit Dosanjh",
  "A.R. Rahman",
  "Atif Aslam",
  "The Weeknd",
];

function Settings() {
  const navigate = useNavigate();
  const { playSong, autoplayRelated, toggleAutoplayRelated } = usePlayer();

  const [statusInfo, setStatusInfo] = useState<JioSaavnStatus | null>(null);
  const [linkInput, setLinkInput] = useState("");
  const [customPlaylistName, setCustomPlaylistName] = useState("");
  const [resolving, setResolving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resolved, setResolved] = useState<ResolvedJioSaavnLink | null>(null);
  const [linkMessage, setLinkMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [playlistQuery, setPlaylistQuery] = useState("");
  const [discoverResults, setDiscoverResults] = useState<DiscoveredPlaylist[]>([]);
  const [searchingPlaylists, setSearchingPlaylists] = useState(false);

  const [prefs, setPrefs] = useState<JioSaavnSyncPreferences>(DEFAULT_SYNC_PREFS);
  const [artistInput, setArtistInput] = useState("");
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMessage, setPrefsMessage] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    getJioSaavnStatus()
      .then(setStatusInfo)
      .catch(() => {});

    getSyncPreferences()
      .then(setPrefs)
      .catch(() => {});
  }, []);

  const handleResolveLink = async (overrideInput?: string) => {
    const target = (overrideInput ?? linkInput).trim();
    if (!target) return;

    setResolving(true);
    setLinkMessage(null);
    try {
      const data = await resolveJioSaavnLink(target);
      setResolved(data);
      setCustomPlaylistName(data.name || "");
      setLinkMessage({
        kind: "ok",
        text: `Found ${data.songs.length} playable track${
          data.songs.length === 1 ? "" : "s"
        } from "${data.name}".`,
      });
    } catch (err: unknown) {
      setResolved(null);
      setLinkMessage({
        kind: "err",
        text: getApiErrorMessage(
          err,
          "Could not resolve that JioSaavn link. Make sure it is a public playlist, album, or song URL."
        ),
      });
    } finally {
      setResolving(false);
    }
  };

  const handleImportToLibrary = async () => {
    if (!resolved) return;
    if (!isLoggedIn()) {
      navigate("/login");
      return;
    }

    setImporting(true);
    setLinkMessage(null);
    try {
      const target = linkInput.trim() || resolved.url || resolved.id;
      const result = await importJioSaavnPlaylist(
        target,
        customPlaylistName.trim() || resolved.name
      );

      // Record linked playlist in preferences
      const updatedLinked = [
        {
          id: resolved.id,
          name: customPlaylistName.trim() || resolved.name,
          url: resolved.url || target,
          songCount: result?.imported_count || resolved.songs.length,
        },
        ...prefs.linked_playlists.filter((p) => p.id !== resolved.id),
      ].slice(0, 15);

      const nextPrefs = { ...prefs, linked_playlists: updatedLinked };
      setPrefs(nextPrefs);
      void saveSyncPreferences(nextPrefs);

      setLinkMessage({
        kind: "ok",
        text: `Imported ${result?.imported_count || resolved.songs.length} songs into your WAVE playlist "${result?.playlist?.name || resolved.name}".`,
      });
    } catch (err: unknown) {
      setLinkMessage({
        kind: "err",
        text: getApiErrorMessage(err, "Failed to import playlist to your library."),
      });
    } finally {
      setImporting(false);
    }
  };

  const handleSearchPlaylists = async () => {
    const q = playlistQuery.trim();
    if (!q) return;
    setSearchingPlaylists(true);
    try {
      const list = await searchPlaylists(q, 8);
      setDiscoverResults(Array.isArray(list) ? list : []);
    } catch {
      setDiscoverResults([]);
    } finally {
      setSearchingPlaylists(false);
    }
  };

  const addArtist = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (
      prefs.favorite_artists.some(
        (a) => a.toLowerCase() === clean.toLowerCase()
      )
    ) {
      return;
    }
    setPrefs((prev) => ({
      ...prev,
      favorite_artists: [...prev.favorite_artists, clean],
    }));
    setArtistInput("");
  };

  const removeArtist = (name: string) => {
    setPrefs((prev) => ({
      ...prev,
      favorite_artists: prev.favorite_artists.filter((a) => a !== name),
    }));
  };

  const toggleLanguage = (lang: string) => {
    setPrefs((prev) => {
      const exists = prev.preferred_languages.includes(lang);
      const next = exists
        ? prev.preferred_languages.filter((l) => l !== lang)
        : [...prev.preferred_languages, lang];
      return {
        ...prev,
        preferred_languages: next.length ? next : [lang],
      };
    });
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    setPrefsMessage(null);
    try {
      const saved = await saveSyncPreferences({
        ...prefs,
        autoplay_radio: autoplayRelated,
      });
      setPrefs(saved);
      setPrefsMessage({
        kind: "ok",
        text: "Music sync preferences saved! Your Recommendations & Made For You feed will use these artists and languages.",
      });
    } catch {
      setPrefsMessage({
        kind: "err",
        text: "Saved locally, but could not sync to your account right now.",
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-header">
        <h1>Settings & Connected Accounts</h1>
        <p>
          Connect your Spotify account via OAuth 2.0, import public JioSaavn
          playlists, and personalize your smart queue autoplay.
        </p>
      </div>

      {/* Section 0: Spotify OAuth Account Connection */}
      <section className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <div className="settings-icon-badge">
              <Disc3 size={20} />
            </div>
            <div>
              <h2>Spotify Account Integration</h2>
              <span>
                {isSpotifyConnected()
                  ? `Connected as ${
                      getSpotifyUserProfile()?.display_name || "Spotify User"
                    }`
                  : "Official Spotify OAuth 2.0 PKCE — access your Liked Songs, Playlists & Top Tracks"}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn-green"
            onClick={() => navigate("/spotify")}
          >
            <Disc3 size={15} />
            {isSpotifyConnected() ? "Open Spotify Hub" : "Connect Spotify"}
          </button>
        </div>
      </section>

      {/* Section 1: JioSaavn Official Policy & Public Playlist Sync */}
      <section className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <div className="settings-icon-badge">
              <Link2 size={20} />
            </div>
            <div>
              <h2>JioSaavn Library & Playlist Sync</h2>
              <span>
                Safe, ToS-compliant integration without storing third-party
                passwords
              </span>
            </div>
          </div>
          <a
            href="https://www.jiosaavn.com"
            target="_blank"
            rel="noreferrer"
            className="btn-outline"
          >
            <ExternalLink size={14} />
            Open JioSaavn
          </a>
        </div>

        <div className="policy-banner">
          <ShieldCheck size={20} />
          <div>
            <strong>Why no JioSaavn password prompt?</strong>{" "}
            {statusInfo?.policy_note ||
              "JioSaavn does not offer a public OAuth 2.0 login for third-party apps. To protect your security and comply with JioSaavn's Terms of Service, WAVE never asks for your JioSaavn password or cookies. Instead, paste any public JioSaavn playlist, album, or song link below to play or import it directly into your WAVE library."}
          </div>
        </div>

        <div className="sync-form-row">
          <input
            type="text"
            className="sync-input"
            placeholder="Paste public JioSaavn playlist, album, or song URL (e.g. https://www.jiosaavn.com/featured/...)"
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleResolveLink()}
          />
          <button
            type="button"
            className="btn-green"
            onClick={() => handleResolveLink()}
            disabled={resolving || !linkInput.trim()}
          >
            {resolving ? "Loading..." : "Load Tracks"}
          </button>
        </div>

        {/* Quick public playlist discovery */}
        <div style={{ marginTop: 18 }}>
          <div className="sync-form-row">
            <input
              type="text"
              className="sync-input"
              placeholder="Or search public JioSaavn playlists (e.g. Arijit Singh, Bollywood 2010s, Punjabi Hits)..."
              value={playlistQuery}
              onChange={(e) => setPlaylistQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearchPlaylists()}
            />
            <button
              type="button"
              className="btn-outline"
              onClick={handleSearchPlaylists}
              disabled={searchingPlaylists || !playlistQuery.trim()}
            >
              <Search size={14} />
              {searchingPlaylists ? "Searching..." : "Find Playlists"}
            </button>
          </div>

          {discoverResults.length > 0 && (
            <div className="playlist-discover-grid">
              {discoverResults.map((pl) => (
                <div
                  key={pl.id}
                  className="discover-pl-card"
                  onClick={() => {
                    const target = pl.url || pl.id;
                    setLinkInput(target);
                    void handleResolveLink(target);
                  }}
                >
                  <img
                    src={pl.image?.[1]?.url || pl.image?.[0]?.url || ""}
                    alt={pl.name}
                  />
                  <div className="discover-pl-info">
                    <strong>{pl.name}</strong>
                    <span>{pl.subtitle || `${pl.songCount || ""} songs`}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {linkMessage && (
          <div className={`sync-status-msg ${linkMessage.kind}`}>
            {linkMessage.text}
          </div>
        )}

        {resolved && (
          <div className="resolved-preview">
            <div className="resolved-top">
              <img
                src={
                  resolved.image?.[2]?.url ||
                  resolved.image?.[1]?.url ||
                  resolved.image?.[0]?.url ||
                  ""
                }
                alt={resolved.name}
                className="resolved-cover"
              />
              <div className="resolved-meta">
                <h3>{resolved.name}</h3>
                <p>
                  {resolved.kind.toUpperCase()} · {resolved.songs.length} tracks
                </p>
              </div>
              <div className="resolved-actions">
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() =>
                    resolved.songs[0] &&
                    playSong(resolved.songs[0], resolved.songs, true)
                  }
                >
                  <Play size={14} fill="currentColor" />
                  Play All
                </button>
                <button
                  type="button"
                  className="btn-green"
                  onClick={handleImportToLibrary}
                  disabled={importing}
                >
                  <Download size={14} />
                  {importing ? "Importing..." : "Save to My Library"}
                </button>
              </div>
            </div>

            {isLoggedIn() && (
              <div style={{ marginTop: 12 }}>
                <input
                  type="text"
                  className="sync-input"
                  style={{ width: "100%" }}
                  placeholder="Playlist name in WAVE"
                  value={customPlaylistName}
                  onChange={(e) => setCustomPlaylistName(e.target.value)}
                />
              </div>
            )}

            <div className="resolved-tracks">
              {resolved.songs.slice(0, 25).map((song, idx) => (
                <div
                  key={`${song.id}-${idx}`}
                  className="resolved-track-row"
                  onClick={() => playSong(song, resolved.songs, true)}
                  style={{ cursor: "pointer" }}
                >
                  <div>
                    <div className="resolved-track-name">{song.name}</div>
                    <div className="resolved-track-artist">
                      {song.artists?.primary?.map((a) => a.name).join(", ") ||
                        "Unknown Artist"}
                    </div>
                  </div>
                  <Play size={14} color="#1db954" />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Personalized Taste & Auto-Queue Preferences */}
      <section className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <div className="settings-icon-badge">
              <Sparkles size={20} />
            </div>
            <div>
              <h2>Taste Profile & Smart Queue</h2>
              <span>
                Personalize your Made For You rows and continuous radio queue
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn-green"
            onClick={handleSavePrefs}
            disabled={savingPrefs}
          >
            <Check size={14} />
            {savingPrefs ? "Saving..." : "Save Preferences"}
          </button>
        </div>

        <label style={{ fontSize: 13, color: "#bbb", display: "block" }}>
          Favorite Artists (used to personalize recommendations)
        </label>
        <div className="sync-form-row" style={{ marginTop: 8 }}>
          <input
            type="text"
            className="sync-input"
            placeholder="Add an artist name (e.g. Arijit Singh, Pritam)..."
            value={artistInput}
            onChange={(e) => setArtistInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addArtist(artistInput)}
          />
          <button
            type="button"
            className="btn-outline"
            onClick={() => addArtist(artistInput)}
          >
            <Plus size={14} />
            Add Artist
          </button>
        </div>

        {prefs.favorite_artists.length > 0 && (
          <div className="chips-wrap">
            {prefs.favorite_artists.map((artist) => (
              <span key={artist} className="chip selected">
                {artist}
                <button
                  type="button"
                  className="chip-remove"
                  onClick={() => removeArtist(artist)}
                  title="Remove"
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="chips-wrap" style={{ marginTop: 12 }}>
          {SUGGESTED_ARTISTS.filter(
            (s) =>
              !prefs.favorite_artists.some(
                (a) => a.toLowerCase() === s.toLowerCase()
              )
          ).map((suggested) => (
            <button
              key={suggested}
              type="button"
              className="chip"
              onClick={() => addArtist(suggested)}
            >
              <Plus size={12} />
              {suggested}
            </button>
          ))}
        </div>

        <label
          style={{
            fontSize: 13,
            color: "#bbb",
            display: "block",
            marginTop: 20,
          }}
        >
          Preferred Languages
        </label>
        <div className="chips-wrap">
          {AVAILABLE_LANGUAGES.map((lang) => {
            const active = prefs.preferred_languages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                className={`chip ${active ? "selected" : ""}`}
                onClick={() => toggleLanguage(lang)}
              >
                {lang.charAt(0).toUpperCase() + lang.slice(1)}
              </button>
            );
          })}
        </div>

        <div className="toggle-row">
          <div>
            <h4>
              <Radio
                size={14}
                style={{ verticalAlign: -2, marginRight: 6, color: "#1db954" }}
              />
              Continuous Autoplay Radio
            </h4>
            <p>
              Automatically queue similar, non-duplicate songs based on artist,
              album, language, and popularity when playing a song.
            </p>
          </div>
          <button
            type="button"
            className={autoplayRelated ? "btn-green" : "btn-outline"}
            onClick={toggleAutoplayRelated}
          >
            {autoplayRelated ? "Enabled" : "Disabled"}
          </button>
        </div>

        {prefsMessage && (
          <div className={`sync-status-msg ${prefsMessage.kind}`}>
            {prefsMessage.text}
          </div>
        )}
      </section>
    </div>
  );
}

export default Settings;
