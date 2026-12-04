import "./MobileNav.css";
import { NavLink } from "react-router-dom";
import { House, Search, Library, Disc3, SlidersHorizontal } from "lucide-react";

export default function MobileNav() {
  return (
    <nav className="mobile-nav">
      <NavLink to="/" end className="mobile-nav-item">
        <House size={20} />
        <span>Home</span>
      </NavLink>

      <NavLink to="/search" className="mobile-nav-item">
        <Search size={20} />
        <span>Search</span>
      </NavLink>

      <NavLink to="/library" className="mobile-nav-item">
        <Library size={20} />
        <span>Library</span>
      </NavLink>

      <NavLink to="/spotify" className="mobile-nav-item">
        <Disc3 size={20} />
        <span>Spotify</span>
      </NavLink>

      <NavLink to="/settings" className="mobile-nav-item">
        <SlidersHorizontal size={20} />
        <span>Sync</span>
      </NavLink>
    </nav>
  );
}
