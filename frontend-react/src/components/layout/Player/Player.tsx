import "./Player.css";

import {
  Heart,
  Shuffle,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  ListMusic,
  Laptop2,
  Volume2,
  VolumeX,
  X,
  Radio,
  Trash2,
  Music,
} from "lucide-react";

import { useEffect, useState } from "react";

import { usePlayer, type Song } from "../../../context/PlayerContext";

import {
  likeSong,
  unlikeSong,
  getLikedSongs,
} from "../../../services/music";

type PlayerProps = {
  showQueue: boolean;
  setShowQueue: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenNowPlaying?: () => void;
};

function formatTime(seconds: number) {
  if (!seconds || Number.isNaN(seconds)) {
    return "0:00";
  }

  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);

  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getSongImage(song?: Song | null) {
  return (
    song?.image?.[2]?.url ||
    song?.image?.[1]?.url ||
    song?.image?.[0]?.url ||
    ""
  );
}

function getSongArtists(song?: Song | null) {
  return (
    song?.artists?.primary?.map((artist) => artist.name).join(", ") ||
    (song ? "Unknown Artist" : "Tap any song to start")
  );
}

function Player({ showQueue, setShowQueue, onOpenNowPlaying }: PlayerProps) {
  const {
    currentSong,
    queue,
    currentIndex,

    isPlaying,
    isLoading,
    isLoadingRelated,
    isMuted,

    progress,
    duration,

    volume,

    shuffle,
    repeat,
    autoplayRelated,

    play,
    pause,

    next,
    previous,

    seek,

    setVolume,
    toggleMute,

    toggleShuffle,
    cycleRepeat,
    toggleAutoplayRelated,

    jumpToIndex,
    removeFromQueue,
  } = usePlayer();

  const [likedSongs, setLikedSongs] = useState<string[]>([]);

  useEffect(() => {
    const loadLikedSongs = async () => {
      try {
        const response = await getLikedSongs();
        const songs = Array.isArray(response) ? response : [];
        setLikedSongs(songs.map((song: Song) => String(song.id)));
      } catch (error) {
        console.error("Failed to load liked songs", error);
      }
    };

    loadLikedSongs();
  }, []);

  const handleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentSong) return;

    try {
      if (likedSongs.includes(currentSong.id)) {
        await unlikeSong(currentSong.id);
        setLikedSongs((prev) =>
          prev.filter((id) => id !== currentSong.id)
        );
      } else {
        await likeSong(currentSong);
        setLikedSongs((prev) => [...prev, currentSong.id]);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const image = getSongImage(currentSong);
  const artist = getSongArtists(currentSong);
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (progress / duration) * 100)) : 0;

  const upcomingEntries =
    currentIndex >= 0
      ? queue
          .slice(currentIndex + 1)
          .map((song, offset) => ({
            song,
            actualIndex: currentIndex + 1 + offset,
          }))
      : [];

  const manualEntries = upcomingEntries.filter(
    (entry) => entry.song._queueSource === "manual"
  );
  const upNextEntries = upcomingEntries.filter(
    (entry) => entry.song._queueSource !== "manual"
  );

  const renderQueueItem = (song: Song, actualIndex: number) => (
    <div
      key={`${song.id}-${actualIndex}`}
      className="queue-item"
      onClick={() => void jumpToIndex(actualIndex)}
    >
      {getSongImage(song) ? (
        <img src={getSongImage(song)} alt={song.name} />
      ) : (
        <div className="queue-cover-fallback">
          <Music size={18} />
        </div>
      )}

      <div className="queue-song-info">
        <strong>{song.name}</strong>
        <p>{getSongArtists(song)}</p>
      </div>

      <button
        type="button"
        className="queue-remove-btn"
        title="Remove from queue"
        onClick={(e) => {
          e.stopPropagation();
          removeFromQueue(actualIndex);
        }}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );

  return (
    <>
      <footer className="player">
        {/* Interactive Top Edge Progress Bar for Mobile */}
        <div className="mobile-progress-track">
          <div
            className="mobile-progress-fill"
            style={{ width: `${progressPct}%` }}
          />
          <input
            type="range"
            aria-label="Seek track position"
            className="mobile-progress-slider"
            min={0}
            max={duration || 0}
            step={0.5}
            value={progress}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </div>

        {/* LEFT */}
        <div
          className="player-left"
          onClick={() => {
            if (window.innerWidth <= 768 && currentSong && onOpenNowPlaying) {
              onOpenNowPlaying();
            }
          }}
        >
          {image ? (
            <img
              src={image}
              alt={currentSong?.name || ""}
              className="player-cover"
            />
          ) : (
            <div className="player-cover player-cover-fallback">
              <Music size={20} />
            </div>
          )}

          <div className="player-song">
            <h4>{currentSong?.name ?? "Nothing Playing"}</h4>
            <p>{artist}</p>
          </div>

          <button
            type="button"
            className={`icon-button player-like-btn ${
              likedSongs.includes(currentSong?.id || "") ? "active" : ""
            }`}
            onClick={handleLike}
            aria-label="Like song"
          >
            <Heart
              size={18}
              fill={
                likedSongs.includes(currentSong?.id || "")
                  ? "#1DB954"
                  : "none"
              }
            />
          </button>
        </div>

        {/* CENTER */}
        <div className="player-center">
          <div className="player-controls">
            <button
              type="button"
              className={`icon-button desktop-control ${shuffle ? "active" : ""}`}
              onClick={toggleShuffle}
              aria-label="Shuffle"
            >
              <Shuffle size={18} />
            </button>

            <button
              type="button"
              className="icon-button"
              onClick={() => void previous()}
              aria-label="Previous track"
            >
              <SkipBack size={19} />
            </button>

            <button
              type="button"
              className="play-button-main"
              onClick={() => void (isPlaying ? pause() : play())}
              disabled={!currentSong || isLoading}
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <Pause size={18} fill="black" />
              ) : (
                <Play size={18} fill="black" />
              )}
            </button>

            <button
              type="button"
              className="icon-button"
              onClick={() => void next()}
              aria-label="Next track"
            >
              <SkipForward size={19} />
            </button>

            <button
              type="button"
              className={`icon-button desktop-control ${
                repeat !== "off" ? "active" : ""
              }`}
              onClick={cycleRepeat}
              aria-label="Repeat mode"
            >
              <div className="repeat-icon">
                <Repeat size={18} />
                {repeat === "one" && <span className="repeat-badge">1</span>}
              </div>
            </button>
          </div>

          <div className="progress-row">
            <span>{formatTime(progress)}</span>

            <input
              type="range"
              className="progress-bar"
              min={0}
              max={duration || 0}
              value={progress}
              onChange={(e) => seek(Number(e.target.value))}
            />

            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* RIGHT */}
        <div className="player-right">
          <button
            type="button"
            className={`icon-button queue-toggle-btn ${showQueue ? "active" : ""}`}
            onClick={() => setShowQueue((prev) => !prev)}
            title="Playing Queue"
            aria-label="Playing Queue"
          >
            <ListMusic size={19} />
          </button>

          <button type="button" className="icon-button desktop-only-btn">
            <Laptop2 size={18} />
          </button>

          <button
            type="button"
            className="icon-button desktop-only-btn"
            onClick={toggleMute}
            aria-label="Mute"
          >
            {isMuted || volume === 0 ? (
              <VolumeX size={18} />
            ) : (
              <Volume2 size={18} />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={100}
            value={(isMuted ? 0 : volume) * 100}
            className="volume-slider desktop-only-btn"
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
          />
        </div>
      </footer>

      {/* QUEUE */}
      {showQueue && (
        <div className="queue-panel">
          <div className="queue-header">
            <h3>Playing Queue</h3>

            <div className="queue-header-actions">
              <button
                type="button"
                className={`queue-radio-btn ${autoplayRelated ? "active" : ""}`}
                onClick={toggleAutoplayRelated}
                title={
                  autoplayRelated
                    ? "Autoplay related songs: ON"
                    : "Autoplay related songs: OFF"
                }
              >
                <Radio size={14} />
                <span>Autoplay</span>
              </button>

              <button
                type="button"
                className="icon-button"
                onClick={() => setShowQueue(false)}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="queue-list">
            {queue.length === 0 ? (
              <p className="queue-empty">No songs in queue.</p>
            ) : (
              <>
                {currentSong && (
                  <>
                    <div className="queue-section-title">Now Playing</div>

                    <div
                      className="queue-item active"
                      onClick={() => void jumpToIndex(currentIndex)}
                    >
                      {image ? (
                        <img src={image} alt={currentSong.name} />
                      ) : (
                        <div className="queue-cover-fallback">
                          <Music size={18} />
                        </div>
                      )}

                      <div className="queue-song-info">
                        <strong>{currentSong.name}</strong>
                        <p>{artist}</p>
                        <span className="now-playing">● Playing</span>
                      </div>
                    </div>
                  </>
                )}

                {manualEntries.length > 0 && (
                  <>
                    <div className="queue-section-title">Added to Queue</div>
                    {manualEntries.map(({ song, actualIndex }) =>
                      renderQueueItem(song, actualIndex)
                    )}
                  </>
                )}

                {upNextEntries.length > 0 && (
                  <>
                    <div className="queue-section-title">
                      {upNextEntries.some((e) => e.song._queueSource === "auto")
                        ? "Next Up · Recommended"
                        : "Next Up"}
                    </div>
                    {upNextEntries.map(({ song, actualIndex }) =>
                      renderQueueItem(song, actualIndex)
                    )}
                  </>
                )}

                {isLoadingRelated && (
                  <p className="queue-loading">Finding similar tracks…</p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export default Player;
