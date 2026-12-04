import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getUserPlaylist, removeSongFromPlaylist } from "../../services/playlist";
import { normalizeSong } from "../../services/music";
import SongCard from "../../components/SongCard";
import { usePlayer, type Song } from "../../context/PlayerContext";
import "../LikedSongs/LikedSongs.css";

function Playlist() {
  const { id } = useParams<{ id: string }>();
  const [name, setName] = useState("");
  const [songs, setSongs] = useState<Song[]>([]);
  const { playSong } = usePlayer();

  useEffect(() => {
    if (!id) return;
    getUserPlaylist(id)
      .then((pl) => {
        setName(pl?.name || "Playlist");
        setSongs(
          (pl?.songs || []).map((r: { song_data?: unknown }) =>
            normalizeSong(r.song_data || r)
          )
        );
      })
      .catch(console.error);
  }, [id]);

  return (
    <div className="collection-page">
      <div className="collection-header">
        <h1>{name || "Playlist"}</h1>
        {songs[0] && (
          <button
            type="button"
            className="collection-play-all"
            onClick={() => playSong(songs[0], songs)}
          >
            Play all
          </button>
        )}
      </div>
      <div className="collection-songs-grid">
        {songs.map((s) => (
          <div key={s.id} className="collection-card-wrap">
            <SongCard song={s} queue={songs} />
            <button
              type="button"
              className="collection-remove-btn"
              onClick={() =>
                id &&
                removeSongFromPlaylist(id, s.id).then(() =>
                  setSongs((p) => p.filter((x) => x.id !== s.id))
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
export default Playlist;
