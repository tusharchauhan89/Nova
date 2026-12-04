from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from services import saavn

router = APIRouter()


class RecommendationRequest(BaseModel):
    song_id: Optional[str] = None
    title: Optional[str] = None
    artists: Optional[List[str]] = None
    artist_ids: Optional[List[str]] = None
    album_id: Optional[str] = None
    album: Optional[str] = None
    language: Optional[str] = None
    year: Optional[str] = None
    exclude_ids: Optional[List[str]] = None
    exclude_titles: Optional[List[str]] = None
    preferred_artists: Optional[List[str]] = None
    preferred_languages: Optional[List[str]] = None
    limit: int = 18


@router.get("/search")
async def search_music(
    query: str = Query(..., min_length=1),
    page: int = 0,
    limit: int = 50,
):
    try:
        # prefer songs-focused search for more results
        data = await saavn.search_songs(query, page, limit)
        return {"success": True, "data": data, "page": page, "limit": limit}
    except Exception as e:
        try:
            data = await saavn.search(query, page, limit)
            return {"success": True, "data": data, "page": page, "limit": limit}
        except Exception as e2:
            raise HTTPException(
                status_code=502, detail=f"Saavn search failed: {str(e2)}"
            )


@router.get("/song/{song_id}")
async def get_song(song_id: str):
    try:
        data = await saavn.get_song(song_id)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch song: {str(e)}")


@router.get("/song/{song_id}/lyrics")
async def get_lyrics(song_id: str):
    try:
        data = await saavn.get_lyrics(song_id)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=404, detail=f"Lyrics not found: {str(e)}")


@router.get("/songs")
async def get_songs(ids: str = Query(...)):
    try:
        data = await saavn.get_songs_by_ids(ids)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/album/{album_id}")
async def get_album(album_id: str):
    try:
        data = await saavn.get_album(album_id)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/playlist/{playlist_id}")
async def get_playlist(playlist_id: str):
    try:
        data = await saavn.get_playlist(playlist_id)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/artist/{artist_id}")
async def get_artist(artist_id: str):
    try:
        data = await saavn.get_artist(artist_id)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/home")
async def home():
    try:
        data = await saavn.get_home()
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.get("/charts")
async def charts():
    try:
        data = await saavn.get_charts()
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))
@router.get("/search/artists")
async def search_artists(
    query: str = Query(..., min_length=1),
    page: int = 0,
    limit: int = 20,
):
    try:
        data = await saavn.search_artists(query, page, limit)
        return {
            "success": True,
            "data": data,
            "page": page,
            "limit": limit
        }
    except Exception as e:
        raise HTTPException(
            status_code=502,
            detail=f"Artist search failed: {str(e)}"
        )


@router.get("/search/playlists")
async def search_playlists(
    query: str = Query(..., min_length=1),
    limit: int = 12,
):
    try:
        data = await saavn.search_playlists(query, limit)
        return {"success": True, "data": data}
    except Exception as e:
        raise HTTPException(
            status_code=502,
            detail=f"Playlist search failed: {str(e)}",
        )


@router.get("/related/{song_id}")
async def related_songs_by_id(
    song_id: str,
    limit: int = Query(18, ge=1, le=40),
    exclude_ids: Optional[str] = Query(None),
    language: Optional[str] = Query(None),
):
    try:
        ex_ids = [x.strip() for x in (exclude_ids or "").split(",") if x.strip()]
        songs = await saavn.get_related_songs(
            song_id=song_id,
            language=language,
            exclude_ids=ex_ids,
            limit=limit,
        )
        return {"success": True, "data": songs}
    except Exception as e:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to compute related songs: {str(e)}",
        )


@router.post("/recommendations")
async def recommend_songs(body: RecommendationRequest):
    try:
        songs = await saavn.get_related_songs(
            song_id=body.song_id,
            title=body.title,
            artists=body.artists,
            artist_ids=body.artist_ids,
            album_id=body.album_id,
            album=body.album,
            language=body.language,
            year=body.year,
            exclude_ids=body.exclude_ids,
            exclude_titles=body.exclude_titles,
            preferred_artists=body.preferred_artists,
            preferred_languages=body.preferred_languages,
            limit=min(max(body.limit, 1), 40),
        )
        return {"success": True, "data": songs}
    except Exception as e:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to compute recommendations: {str(e)}",
        )