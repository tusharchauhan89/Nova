import { useEffect, useState } from "react";
import { getLikedSongs, unlikeSong } from "../../services/music";
import { isLoggedIn } from "../../services/auth";
import SongCard from "../../components/SongCard";
import { usePlayer, type Song } from "../../context/PlayerContext";
import "./LikedSongs.css";

function LikedSongs() {
  const [songs, setSongs] = useState<Song[]>([]);
  const { playSong } = usePlayer();

  useEffect(() => {
    if (!isLoggedIn()) return;
    getLikedSongs().then(setSongs).catch(console.error);
  }, []);

  return (
    <div className="collection-page">
      <div className="collection-header">
        <h1>Liked Songs</h1>
        {songs.length > 0 && (
          <button
            type="button"
            className="collection-play-all"
            onClick={() => playSong(songs[0], songs)}
          >
            Play all
          </button>
        )}
      </div>
      {songs.length === 0 ? (
        <p style={{ color: "#999" }}>
          {isLoggedIn()
            ? "No liked songs yet."
            : "Log in to see your liked songs."}
        </p>
      ) : (
        <div className="collection-songs-grid">
          {songs.map((s) => (
            <div key={s.id} className="collection-card-wrap">
              <SongCard song={s} queue={songs} />
              <button
                type="button"
                className="collection-remove-btn"
                onClick={() =>
                  unlikeSong(s.id).then(() =>
                    setSongs((p) => p.filter((x) => x.id !== s.id))
                  )
                }
              >
                Unlike
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export default LikedSongs;
