import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { handleSpotifyCallback } from "../../services/spotify";

export default function SpotifyCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const errParam = params.get("error");
  const code = params.get("code");
  const state = params.get("state");

  const syncError = errParam
    ? `Spotify authorization denied (${errParam}).`
    : !code
    ? "Missing authorization code from Spotify."
    : "";

  const [asyncError, setAsyncError] = useState("");
  const error = syncError || asyncError;

  useEffect(() => {
    if (syncError || !code) return;

    let active = true;
    handleSpotifyCallback(code, state)
      .then(() => {
        if (active) navigate("/spotify", { replace: true });
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Could not complete Spotify login.";
        setAsyncError(msg);
      });

    return () => {
      active = false;
    };
  }, [code, navigate, state, syncError]);

  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        color: "#fff",
        padding: 24,
        textAlign: "center",
      }}
    >
      {error ? (
        <>
          <h2 style={{ marginBottom: 10 }}>Spotify Connection Failed</h2>
          <p style={{ color: "#ff8a8a", marginBottom: 20, maxWidth: 420 }}>
            {error}
          </p>
          <button
            type="button"
            onClick={() => navigate("/spotify", { replace: true })}
            style={{
              background: "#1db954",
              color: "#000",
              border: "none",
              borderRadius: 999,
              padding: "10px 22px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Back to Spotify Connect
          </button>
        </>
      ) : (
        <>
          <h2 style={{ marginBottom: 8 }}>Connecting your Spotify account…</h2>
          <p style={{ color: "#b3b3b3" }}>
            Completing secure OAuth PKCE verification
          </p>
        </>
      )}
    </div>
  );
}
