import "./Layout.css";
import { useState, useEffect } from "react";
import { Outlet } from "react-router-dom";

import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import Player from "./Player";
import NowPlaying from "./NowPlaying/NowPlaying";
import MobileNav from "./MobileNav/MobileNav";
import { usePlayer } from "../../context/PlayerContext";

function Layout() {
  const [showQueue, setShowQueue] = useState(false);
  const [showNowPlaying, setShowNowPlaying] = useState(false);
  const { currentSong } = usePlayer();
  const currentSongId = currentSong?.id;

  useEffect(() => {
    if (!currentSongId || window.innerWidth <= 768) {
      return;
    }
    const timer = window.setTimeout(() => {
      setShowNowPlaying(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentSongId]);

  const nowPlayingOpen = Boolean(currentSongId) && showNowPlaying;

  return (
    <div className={`app-layout ${nowPlayingOpen ? "np-open" : ""}`}>
      <Sidebar />

      <div className="content-area">
        <Topbar />

        <main className="page-content">
          <Outlet />
        </main>

        <Player
          showQueue={showQueue}
          setShowQueue={setShowQueue}
          onOpenNowPlaying={() => {
            setShowQueue(false);
            setShowNowPlaying((prev) => !prev);
          }}
        />

        <MobileNav />
      </div>

      <NowPlaying
        open={nowPlayingOpen}
        onClose={() => setShowNowPlaying(false)}
        onOpenQueue={() => {
          setShowNowPlaying(false);
          setShowQueue(true);
        }}
      />
    </div>
  );
}

export default Layout;
