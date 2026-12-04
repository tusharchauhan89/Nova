import os
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from routers.playlists import get_user_id
from services import saavn
from utils.supabase_client import supabase

router = APIRouter()


class MatchTrackRequest(BaseModel):
    title: str
    artists: List[str] = []
    album: Optional[str] = None
    duration_ms: Optional[int] = None
    preview_url: Optional[str] = None


class ImportSpotifyPlaylistRequest(BaseModel):
    name: str
    description: Optional[str] = ""
    is_public: bool = False
    tracks: List[dict] = []


@router.get("/config")
async def get_spotify_config():
    """
    Returns public Spotify OAuth PKCE configuration (client_id only — never any secret).
    """
    client_id = (os.getenv("SPOTIFY_CLIENT_ID") or "").strip()
    return {
        "success": True,
        "data": {
            "configured": bool(client_id),
            "client_id": client_id or None,
        },
    }


def _score_candidate(
    cand: dict,
    target_title: str,
    target_artists: List[str],
    target_duration_sec: int,
) -> float:
    score = 0.0
    t_canon = saavn.canonical_title(target_title)
    c_canon = saavn.canonical_title(cand.get("name") or "")

    if t_canon and c_canon:
        if c_canon == t_canon:
            score += 60.0
        elif t_canon in c_canon or c_canon in t_canon:
            score += 35.0
        else:
            t_words = set(t_canon.split())
            c_words = set(c_canon.split())
            if t_words and c_words:
                overlap = len(t_words & c_words) / max(len(t_words), 1)
                score += overlap * 25.0

    cand_artists = [
        saavn.unescape_text(a.get("name") if isinstance(a, dict) else a).lower()
        for a in ((cand.get("artists") or {}).get("primary") or [])
        if a
    ]
    target_artists_lower = [a.strip().lower() for a in target_artists if a and a.strip()]
    for ta in target_artists_lower:
        if any(ta == ca or ta in ca or ca in ta for ca in cand_artists):
            score += 30.0
            break

    cand_dur = int(cand.get("duration") or 0)
    if target_duration_sec > 0 and cand_dur > 0:
        diff = abs(target_duration_sec - cand_dur)
        if diff <= 5:
            score += 15.0
        elif diff <= 15:
            score += 8.0
        elif diff > 45:
            score -= 10.0

    if cand.get("downloadUrl") or cand.get("media_url"):
        score += 5.0

    return score


@router.post("/match-track")
async def match_spotify_track(body: MatchTrackRequest):
    """
    Resolve a Spotify track metadata payload into a playable stream inside WAVE.
    Matches against WAVE's catalog first for full-length playback, with
    Spotify's official 30s preview_url as fallback.
    """
    title = (body.title or "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="Track title is required")

    primary_artist = body.artists[0].strip() if body.artists else ""
    query = f"{title} {primary_artist}".strip()
    target_duration_sec = int((body.duration_ms or 0) / 1000)

    best_song: Optional[dict] = None
    best_score = -1.0

    try:
        res = await saavn.search_native(query, page=0, limit=10)
        candidates = res.get("results") or []

        if not candidates and primary_artist:
            res = await saavn.search_native(title, page=0, limit=10)
            candidates = res.get("results") or []

        for cand in candidates:
            if not (cand.get("downloadUrl") or cand.get("media_url")):
                continue
            sc = _score_candidate(cand, title, body.artists, target_duration_sec)
            if sc > best_score:
                best_score = sc
                best_song = cand
    except Exception as e:
        print("Spotify track match search error:", e)

    if best_song and best_score >= 30.0:
        dl = best_song.get("downloadUrl") or []
        stream_url = ""
        if isinstance(dl, list) and dl:
            stream_url = dl[-1].get("url") or ""
        if not stream_url:
            stream_url = best_song.get("media_url") or ""

        if stream_url:
            return {
                "success": True,
                "data": {
                    "matched": True,
                    "source": "wave_catalog",
                    "streamUrl": stream_url,
                    "song": best_song,
                },
            }

    if body.preview_url:
        return {
            "success": True,
            "data": {
                "matched": True,
                "source": "spotify_preview",
                "streamUrl": body.preview_url,
                "song": None,
            },
        }

    return {
        "success": True,
        "data": {
            "matched": False,
            "source": None,
            "streamUrl": None,
            "song": None,
        },
    }


@router.post("/import-playlist")
async def import_spotify_playlist(
    body: ImportSpotifyPlaylistRequest,
    user_id: str = Depends(get_user_id),
):
    """
    Save tracks from a connected Spotify playlist into the user's WAVE Supabase library.
    """
    if not body.tracks:
        raise HTTPException(status_code=400, detail="No tracks provided to import.")

    pl_res = (
        supabase.table("playlists")
        .insert({
            "user_id": user_id,
            "name": (body.name or "Spotify Import").strip(),
            "description": (body.description or "Imported from Spotify").strip(),
            "is_public": body.is_public,
        })
        .execute()
    )

    if not pl_res.data:
        raise HTTPException(status_code=500, detail="Could not create playlist.")

    playlist = pl_res.data[0]
    playlist_id = playlist["id"]

    seen_ids = set()
    rows = []
    for pos, track in enumerate(body.tracks[:100]):
        sid = str(track.get("id") or "")
        if not sid or sid in seen_ids:
            continue
        seen_ids.add(sid)
        rows.append({
            "playlist_id": playlist_id,
            "song_id": sid,
            "song_data": track,
            "position": pos,
        })

    if rows:
        try:
            supabase.table("playlist_songs").insert(rows).execute()
        except Exception:
            fallback_rows = [
                {
                    "playlist_id": r["playlist_id"],
                    "song_id": r["song_id"],
                    "song_data": r["song_data"],
                }
                for r in rows
            ]
            supabase.table("playlist_songs").insert(fallback_rows).execute()

    return {
        "success": True,
        "data": {
            "playlist": playlist,
            "imported_count": len(rows),
        },
    }
