from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from routers.playlists import get_user_id
from services import saavn
from utils.supabase_client import supabase

router = APIRouter()


class ResolveLinkRequest(BaseModel):
    url_or_id: str


class ImportPlaylistRequest(BaseModel):
    url_or_id: str
    custom_name: Optional[str] = None
    is_public: bool = False


class SyncPreferences(BaseModel):
    favorite_artists: List[str] = Field(default_factory=list)
    preferred_languages: List[str] = Field(default_factory=lambda: ["hindi", "english"])
    autoplay_radio: bool = True
    linked_playlists: List[dict] = Field(default_factory=list)


def _get_auth_user(authorization: Optional[str] = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.replace("Bearer ", "")
    try:
        res = supabase.auth.get_user(token)
        if not res or not res.user:
            raise HTTPException(status_code=401, detail="Invalid token")
        return res.user
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Auth check failed: {str(e)}")


@router.get("/status")
async def jiosaavn_integration_status():
    """
    Transparently reports JioSaavn integration capabilities and policy status.
    JioSaavn does not offer a public OAuth 2.0 / third-party account login API,
    so WAVE never collects or stores JioSaavn passwords or session cookies.
    Instead, WAVE provides legitimate public playlist/album import and taste sync.
    """
    return {
        "success": True,
        "data": {
            "service": "JioSaavn",
            "direct_oauth_supported": False,
            "policy_note": (
                "JioSaavn restricts its private account APIs to official first-party "
                "apps and does not provide a public OAuth login for third-party platforms. "
                "To keep your credentials safe and respect JioSaavn's Terms of Service, "
                "WAVE never asks for your JioSaavn password or cookies."
            ),
            "supported_features": [
                "Import any public JioSaavn playlist, album, or song link into your WAVE library",
                "Discover & search curated JioSaavn playlists",
                "Sync favorite artists & language preferences for personalized Radio and Made For You",
            ],
        },
    }


@router.post("/resolve")
async def resolve_public_link(body: ResolveLinkRequest):
    try:
        resolved = await saavn.resolve_jiosaavn_link(body.url_or_id)
        return {"success": True, "data": resolved}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to resolve JioSaavn link: {str(e)}")


@router.post("/import-playlist")
async def import_public_playlist(
    body: ImportPlaylistRequest,
    user_id: str = Depends(get_user_id),
):
    try:
        resolved = await saavn.resolve_jiosaavn_link(body.url_or_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch JioSaavn link: {str(e)}")

    songs = resolved.get("songs") or []
    if not songs:
        raise HTTPException(status_code=400, detail="No playable tracks found in this JioSaavn link.")

    playlist_name = (body.custom_name or "").strip() or resolved.get("name") or "Imported from JioSaavn"
    description = f"Synced from JioSaavn ({resolved.get('kind', 'playlist')})"

    pl_res = (
        supabase.table("playlists")
        .insert({
            "user_id": user_id,
            "name": playlist_name,
            "description": description,
            "is_public": body.is_public,
        })
        .execute()
    )

    if not pl_res.data:
        raise HTTPException(status_code=500, detail="Could not create playlist in library.")

    playlist = pl_res.data[0]
    playlist_id = playlist["id"]

    seen_ids = set()
    rows = []
    for pos, song in enumerate(songs):
        sid = str(song.get("id") or "")
        if not sid or sid in seen_ids:
            continue
        seen_ids.add(sid)
        rows.append({
            "playlist_id": playlist_id,
            "song_id": sid,
            "song_data": song,
            "position": pos,
        })

    if rows:
        try:
            supabase.table("playlist_songs").insert(rows).execute()
        except Exception:
            # Fallback in case schema omits `position` column on insert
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
            "source": {
                "kind": resolved.get("kind"),
                "name": resolved.get("name"),
                "url": resolved.get("url"),
            },
        },
    }


@router.get("/preferences")
async def get_sync_preferences(authorization: Optional[str] = Header(None)):
    user = _get_auth_user(authorization)
    meta = getattr(user, "user_metadata", None) or {}
    saved = meta.get("jiosaavn_sync") if isinstance(meta, dict) else None
    prefs = SyncPreferences(**(saved or {}))
    return {"success": True, "data": prefs.model_dump()}


@router.put("/preferences")
async def update_sync_preferences(
    body: SyncPreferences,
    authorization: Optional[str] = Header(None),
):
    user = _get_auth_user(authorization)
    cleaned = SyncPreferences(
        favorite_artists=[a.strip() for a in body.favorite_artists if a and a.strip()][:20],
        preferred_languages=[l.strip().lower() for l in body.preferred_languages if l and l.strip()][:10] or ["hindi"],
        autoplay_radio=body.autoplay_radio,
        linked_playlists=body.linked_playlists[:20],
    )
    meta = dict(getattr(user, "user_metadata", None) or {})
    meta["jiosaavn_sync"] = cleaned.model_dump()
    try:
        supabase.auth.admin.update_user_by_id(
            str(user.id),
            {"user_metadata": meta},
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not save preferences to account: {str(e)}",
        )
    return {"success": True, "data": cleaned.model_dump()}
