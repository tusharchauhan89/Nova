import { useEffect, useState } from "react";
import MusicRow from "../../components/layout/MusicRow";
import {
  getSyncPreferences,
  getLocalSyncPreferences,
  type JioSaavnSyncPreferences,
} from "../../services/jiosaavn";

export default function MadeForYou() {
  const [prefs, setPrefs] = useState<JioSaavnSyncPreferences>(
    getLocalSyncPreferences()
  );

  useEffect(() => {
    getSyncPreferences()
      .then(setPrefs)
      .catch(() => {});
  }, []);

  const primaryLang = prefs.preferred_languages?.[0] || "hindi";
  const topArtist = prefs.favorite_artists?.[0];
  const secondArtist = prefs.favorite_artists?.[1];

  return (
    <div style={{ padding: "24px 20px", color: "#fff" }}>
      <h1 style={{ fontSize: "32px", fontWeight: 800, marginBottom: "28px" }}>
        Made For You
      </h1>

      {topArtist ? (
        <MusicRow title={`More from ${topArtist}`} query={`${topArtist} top songs`} />
      ) : (
        <MusicRow
          title="Recommended For You"
          query={`trending ${primaryLang} songs`}
        />
      )}

      {secondArtist ? (
        <MusicRow title={`${secondArtist} Mix`} query={`${secondArtist} hits`} />
      ) : (
        <MusicRow
          title="Based on Your Taste"
          query={`best ${primaryLang} romantic hits`}
        />
      )}

      <MusicRow
        title="Discover Weekly"
        query={`new ${primaryLang} songs`}
      />
    </div>
  );
}
