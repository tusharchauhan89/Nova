import "./SongCard.css";
import { useState } from "react";
import { Play, Heart, ListPlus, ListEnd, Check } from "lucide-react";
import { usePlayer } from "../../context/PlayerContext";
import { likeSong } from "../../services/music";
import { listPlaylists, addSongToPlaylist } from "../../services/playlist";
import { isLoggedIn } from "../../services/auth";

function SongCard({
  song,
  queue,
  mode = "playlist",
}: {
  song: any;
  queue?: any[];
  mode?: "search" | "playlist";
}) {
  const { playSong, addToQueue } = usePlayer();
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [loadingPl, setLoadingPl] = useState(false);
  const [queuedFlash, setQueuedFlash] = useState(false);

  const image =
    song?.image?.[2]?.url ||
    song?.image?.[1]?.url ||
    song?.image?.[0]?.url ||
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Crect fill='%23333' width='160' height='160'/%3E%3C/svg%3E";

  const artist =
    song?.artists?.primary?.map((a: any) => a.name).join(", ") || "Unknown";

  const onPlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (mode === "search" || !queue || queue.length <= 1) {
        await playSong(song, [song], true, { autoRadio: true });
      } else {
        await playSong(song, queue, true);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const onQueue = (e: React.MouseEvent) => {
    e.stopPropagation();
    addToQueue(song);
    setQueuedFlash(true);
    setTimeout(() => setQueuedFlash(false), 1400);
  };

  const onLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isLoggedIn()) {
      alert("Please log in first");
      return;
    }
    try {
      await likeSong(song);
      alert("Liked");
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Like fail");
    }
  };

  const onAddClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isLoggedIn()) {
      alert("Please log in first");
      return;
    }
    setLoadingPl(true);
    try {
      const list = await listPlaylists();
      setPlaylists(Array.isArray(list) ? list : []);
      setMenuOpen(true);
      if (!list?.length) {
        alert("Create a playlist from Library first");
      }
    } catch (err: any) {
      console.error(err);
      alert(
        err?.response?.data?.detail ||
          "Could not load playlists (check login)"
      );
      setMenuOpen(false);
    } finally {
      setLoadingPl(false);
    }
  };

  const addTo = async (playlistId: string) => {
    try {
      await addSongToPlaylist(playlistId, song);
      setMenuOpen(false);
      alert("Added to playlist");
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Add fail");
    }
  };

  return (
    <div className="song-card" onClick={onPlay}>
      <div className="song-image">
        <img src={image} alt={song?.name || ""} />
        <button type="button" className="play-button" onClick={onPlay}>
          <Play size={22} fill="black" />
        </button>
      </div>

      <div className="song-info">
        <h3>{song?.name || "Unknown"}</h3>
        <p>{artist}</p>
      </div>

      <div className="song-card-actions">
        <button
          type="button"
          className="song-action-btn"
          onClick={onLike}
          title="Like"
        >
          <Heart size={16} />
        </button>
        <button
          type="button"
          className={`song-action-btn ${queuedFlash ? "active" : ""}`}
          onClick={onQueue}
          title={queuedFlash ? "Added to queue" : "Add to queue"}
        >
          {queuedFlash ? <Check size={16} /> : <ListEnd size={16} />}
        </button>
        <button
          type="button"
          className="song-action-btn"
          onClick={onAddClick}
          title="Add to playlist"
          disabled={loadingPl}
        >
          <ListPlus size={16} />
        </button>
      </div>

      {menuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            marginTop: 8,
            background: "#282828",
            borderRadius: 8,
            padding: 8,
          }}
        >
          {playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => addTo(pl.id)}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                background: "none",
                border: "none",
                color: "#fff",
                padding: "8px",
                cursor: "pointer",
              }}
            >
              {pl.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            style={{
              width: "100%",
              background: "none",
              border: "none",
              color: "#888",
              padding: 6,
              cursor: "pointer",
            }}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}

export default SongCard;
