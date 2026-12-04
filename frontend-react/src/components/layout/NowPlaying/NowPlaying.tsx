import "./NowPlaying.css";
import {
  X,
  Heart,
  ListMusic,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
} from "lucide-react";
import { usePlayer, type Song } from "../../../context/PlayerContext";
import { useEffect, useState } from "react";
import { likeSong, unlikeSong, getLikedSongs } from "../../../services/music";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenQueue?: () => void;
};

function formatTime(seconds: number) {
  if (!seconds || Number.isNaN(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getImage(song: Song) {
  if (!song?.image) return "";
  if (typeof song.image === "string") return song.image;
  const arr = song.image;
  return (
    arr.find((i) => i.quality === "500x500")?.url ||
    arr[2]?.url ||
    arr[1]?.url ||
    arr[0]?.url ||
    ""
  );
}

function getArtist(song: Song) {
  return (
    song?.artists?.primary?.map((a) => a.name).join(", ") || "Unknown Artist"
  );
}

export default function NowPlaying({ open, onClose, onOpenQueue }: Props) {
  const {
    currentSong,
    isPlaying,
    progress,
    duration,
    shuffle,
    repeat,
    play,
    pause,
    next,
    previous,
    seek,
    toggleShuffle,
    cycleRepeat,
  } = usePlayer();
  const [liked, setLiked] = useState<string[]>([]);

  useEffect(() => {
    getLikedSongs()
      .then((res) => {
        const songs = Array.isArray(res) ? res : [];
        setLiked(songs.map((s) => String(s.id)));
      })
      .catch(() => {});
  }, []);

  if (!open || !currentSong) return null;

  const isLiked = liked.includes(currentSong.id);

  const toggleLike = async () => {
    try {
      if (isLiked) {
        await unlikeSong(currentSong.id);
        setLiked((p) => p.filter((id) => id !== currentSong.id));
      } else {
        await likeSong(currentSong);
        setLiked((p) => [...p, currentSong.id]);
      }
    } catch {
      // ignore
    }
  };

  return (
    <aside className={`now-playing-panel ${open ? "open" : ""}`}>
      <div className="np-header">
        <span className="np-title">
          {currentSong.album?.name || "Now Playing"}
        </span>
        <div className="np-actions">
          {onOpenQueue && (
            <button
              className="np-btn"
              onClick={onOpenQueue}
              type="button"
              title="Open Queue"
            >
              <ListMusic size={18} />
            </button>
          )}
          <button
            className="np-btn"
            onClick={onClose}
            type="button"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="np-body">
        <div className={`np-cover-wrap ${isPlaying ? "playing" : ""}`}>
          <img src={getImage(currentSong)} alt="" className="np-cover" />
        </div>

        <div className="np-meta">
          <div className="np-row">
            <div style={{ minWidth: 0 }}>
              <h2 className="np-name">{currentSong.name}</h2>
              <p className="np-artist">{getArtist(currentSong)}</p>
            </div>
            <button
              className={`np-btn ${isLiked ? "liked" : ""}`}
              onClick={toggleLike}
              type="button"
            >
              <Heart
                size={20}
                fill={isLiked ? "#1DB954" : "none"}
                color={isLiked ? "#1DB954" : "currentColor"}
              />
            </button>
          </div>
          {currentSong.album?.name && (
            <p className="np-album">Album · {currentSong.album.name}</p>
          )}
        </div>

        {/* Mobile Full Controls inside Now Playing sheet */}
        <div className="np-mobile-controls">
          <div className="np-seek-row">
            <span>{formatTime(progress)}</span>
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={progress}
              onChange={(e) => seek(Number(e.target.value))}
              className="np-seek-slider"
            />
            <span>{formatTime(duration)}</span>
          </div>

          <div className="np-transport-row">
            <button
              type="button"
              className={`np-ctrl-btn ${shuffle ? "active" : ""}`}
              onClick={toggleShuffle}
              aria-label="Shuffle"
            >
              <Shuffle size={18} />
            </button>
            <button
              type="button"
              className="np-ctrl-btn"
              onClick={() => void previous()}
              aria-label="Previous"
            >
              <SkipBack size={22} />
            </button>
            <button
              type="button"
              className="np-play-main"
              onClick={() => void (isPlaying ? pause() : play())}
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <Pause size={22} fill="black" />
              ) : (
                <Play size={22} fill="black" />
              )}
            </button>
            <button
              type="button"
              className="np-ctrl-btn"
              onClick={() => void next()}
              aria-label="Next"
            >
              <SkipForward size={22} />
            </button>
            <button
              type="button"
              className={`np-ctrl-btn ${repeat !== "off" ? "active" : ""}`}
              onClick={cycleRepeat}
              aria-label="Repeat"
            >
              <Repeat size={18} />
              {repeat === "one" && <span className="np-repeat-one">1</span>}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
