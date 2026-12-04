import asyncio
import base64
import html
import math
import os
import re
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse

import httpx
from Crypto.Cipher import DES
from Crypto.Util.Padding import unpad
from dotenv import load_dotenv

load_dotenv()

# JioSaavn native API
JIOSAAVN_NATIVE = "https://www.jiosaavn.com/api.php"

# Kept for fallback compatibility on non-native endpoints
BASE = os.getenv("SAAVN_BASE", "https://saavn.sumit.co/api")
USE_NATIVE = os.getenv("SAAVN_USE_NATIVE", "true").lower() == "true"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.jiosaavn.com/",
    "Origin": "https://www.jiosaavn.com",
}


# ---------- Helpers ----------

def unescape_text(val: Any) -> str:
    if val is None:
        return ""
    return html.unescape(str(val)).strip()


_PAREN_RE = re.compile(r"\s*[\(\[\{][^\)\]\}]*[\)\]\}]")
_SUFFIX_RE = re.compile(
    r"\s*[-–—|:]\s*(?:from\s+.*|lofi|lo-fi|slowed.*|reverb.*|remix.*|"
    r"unplugged.*|acoustic.*|instrumental.*|reprise.*|karaoke.*|cover.*|"
    r"live.*|version.*|edit.*|radio\s+edit.*)\s*$",
    re.IGNORECASE,
)
_NON_ALNUM_RE = re.compile(r"[^\w\s\u0900-\u097F]")


def canonical_title(title: Optional[str]) -> str:
    """
    Normalize a song title to its canonical base form so re-releases,
    soundtrack variants ('Tum Hi Ho (From "Aashiqui 2")'), remixes,
    and lo-fi covers are recognized as the same underlying track.
    """
    if not title:
        return ""
    s = unescape_text(title).lower()
    # Strip parenthetical/bracketed qualifiers repeatedly
    prev = None
    while prev != s:
        prev = s
        s = _PAREN_RE.sub("", s).strip()
    s = _SUFFIX_RE.sub("", s).strip()
    s = _NON_ALNUM_RE.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def primary_artist_key(song: dict) -> str:
    artists = (song.get("artists") or {}).get("primary") or []
    if artists and isinstance(artists, list):
        first = artists[0]
        name = first.get("name") if isinstance(first, dict) else str(first)
        return unescape_text(name).lower()
    return ""


def fix_image_url(url: Any) -> list:
    if not url:
        return []
    if isinstance(url, list):
        return url

    url_str = str(url).replace("http://", "https://")
    qualities = ["50x50", "150x150", "500x500"]
    result = []

    for q in qualities:
        fixed = (
            url_str.replace("150x150", q)
            .replace("50x50", q)
            .replace("500x500", q)
        )
        result.append({"quality": q, "url": fixed})

    return result


def decrypt_saavn_url(
    encrypted_media_url: str,
    quality: str = "320",
) -> str:
    if not encrypted_media_url:
        return ""

    try:
        key = b"38346591"
        enc = base64.b64decode(encrypted_media_url.strip())
        cipher = DES.new(key, DES.MODE_ECB)
        dec = unpad(cipher.decrypt(enc), 8).decode("utf-8")

        for q in ("320", "160", "96", "48", "12"):
            dec = dec.replace(f"_{q}.mp4", f"_{quality}.mp4")

        return dec.replace("http://", "https://")
    except Exception as e:
        print("decrypt error:", e)
        return ""


def build_download_urls(encrypted_media_url: str) -> List[Dict[str, str]]:
    qualities = ["12", "48", "96", "160", "320"]
    base = decrypt_saavn_url(encrypted_media_url, "96")
    if not base:
        return []

    out = []
    for q in qualities:
        url = base
        for other in qualities:
            url = url.replace(f"_{other}.mp4", f"_{q}.mp4")
        out.append({"quality": f"{q}kbps", "url": url})

    return out


def _normalize_artist_list(raw_list: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    seen: Set[str] = set()
    if not isinstance(raw_list, list):
        return out
    for a in raw_list:
        if isinstance(a, dict):
            name = unescape_text(a.get("name") or a.get("title") or "")
            if not name:
                continue
            key = name.lower()
            if key in seen:
                continue
            seen.add(key)
            entry: Dict[str, Any] = {"name": name}
            if a.get("id"):
                entry["id"] = str(a["id"])
            if a.get("role"):
                entry["role"] = a["role"]
            if a.get("image"):
                entry["image"] = fix_image_url(a["image"])
            if a.get("perma_url") or a.get("url"):
                entry["url"] = a.get("perma_url") or a.get("url")
            out.append(entry)
        elif a:
            name = unescape_text(a)
            if name and name.lower() not in seen:
                seen.add(name.lower())
                out.append({"name": name})
    return out


def parse_artists(item: dict, more: dict) -> list:
    artist_map = more.get("artistMap") or {}
    mapped_primary = artist_map.get("primary_artists")
    if isinstance(mapped_primary, list) and mapped_primary:
        parsed = _normalize_artist_list(mapped_primary)
        if parsed:
            return parsed

    primary_raw = (
        more.get("primary_artists")
        or item.get("primary_artists")
        or more.get("singers")
        or more.get("singer")
        or item.get("subtitle")
        or ""
    )

    if isinstance(primary_raw, list):
        return _normalize_artist_list(primary_raw)

    text = unescape_text(primary_raw)
    if " - " in text and not more.get("primary_artists"):
        text = text.split(" - ")[0]

    out: List[Dict[str, Any]] = []
    for a in text.split(","):
        cleaned = a.strip()
        if cleaned and cleaned.lower() not in ("song", "album", "playlist"):
            out.append({"name": cleaned})
    return out


def enrich_song(song: dict) -> dict:
    if not isinstance(song, dict):
        return song

    if song.get("image") and isinstance(song["image"], str):
        song["image"] = fix_image_url(song["image"])

    if song.get("downloadUrl") or song.get("download_url"):
        return song

    enc = (
        song.get("encrypted_media_url")
        or song.get("encryptedMediaUrl")
        or (song.get("more_info") or {}).get("encrypted_media_url")
    )

    if enc:
        urls = build_download_urls(enc)
        song["downloadUrl"] = urls
        if urls:
            song["media_url"] = urls[-1]["url"]

    return song


def item_to_song(item: dict) -> dict:
    more = item.get("more_info") or {}
    artist_map = more.get("artistMap") or {}

    primary_artists = parse_artists(item, more)
    featured_artists = _normalize_artist_list(artist_map.get("featured_artists") or [])
    all_artists = _normalize_artist_list(artist_map.get("artists") or [])

    try:
        play_count = int(item.get("play_count") or more.get("play_count") or 0)
    except (TypeError, ValueError):
        play_count = 0

    try:
        duration_val = int(more.get("duration") or item.get("duration") or 0)
    except (TypeError, ValueError):
        duration_val = 0

    song = {
        "id": str(item.get("id") or ""),
        "name": unescape_text(
            item.get("title") or item.get("song") or item.get("name") or "Unknown"
        ),
        "subtitle": unescape_text(item.get("subtitle") or ""),
        "type": "song",
        "year": str(item.get("year") or ""),
        "duration": duration_val,
        "playCount": play_count,
        "language": unescape_text(item.get("language") or more.get("language") or "").lower(),
        "label": unescape_text(more.get("label") or item.get("label") or ""),
        "music": unescape_text(more.get("music") or item.get("music") or ""),
        "hasLyrics": str(more.get("has_lyrics") or item.get("has_lyrics") or "").lower() == "true",
        "image": fix_image_url(item.get("image")),
        "url": item.get("perma_url") or item.get("url") or "",
        "album": {
            "name": unescape_text(more.get("album") or item.get("album") or ""),
            "id": str(more.get("album_id") or item.get("albumid") or ""),
            "url": more.get("album_url") or "",
        },
        "artists": {
            "primary": primary_artists,
            "featured": featured_artists,
            "all": all_artists or primary_artists,
        },
        "encrypted_media_url": (
            more.get("encrypted_media_url") or item.get("encrypted_media_url")
        ),
        "320kbps": more.get("320kbps") or item.get("320kbps"),
    }

    return enrich_song(song)


# ---------- HTTP helpers ----------

async def _get(path: str, params: Optional[dict] = None) -> Any:
    async with httpx.AsyncClient(timeout=20.0, headers=HEADERS) as client:
        url = f"{BASE}{path}"
        resp = await client.get(url, params=params or {})
        resp.raise_for_status()
        return resp.json()


async def _native(params: dict, timeout: float = 20.0) -> Any:
    """Call JioSaavn native API safely."""
    async with httpx.AsyncClient(
        timeout=timeout,
        headers=HEADERS,
        follow_redirects=True,
    ) as client:
        resp = await client.get(JIOSAAVN_NATIVE, params=params)
        resp.raise_for_status()
        text = resp.text

        if text.startswith("{") or text.startswith("["):
            return resp.json()

        start_obj = text.find("{")
        end_obj = text.rfind("}")
        start_arr = text.find("[")
        end_arr = text.rfind("]")

        import json

        if start_arr != -1 and (start_obj == -1 or start_arr < start_obj) and end_arr != -1:
            return json.loads(text[start_arr:end_arr + 1])
        if start_obj != -1 and end_obj != -1:
            return json.loads(text[start_obj:end_obj + 1])

        return resp.json()


# ---------- Search ----------

async def search(query: str, page: int = 0, limit: int = 50) -> Any:
    return await search_native(query, page, limit)


async def search_songs(query: str, page: int = 0, limit: int = 50) -> Any:
    data = await search_native(query, page, limit)
    return {"path": "native", "data": data}


async def search_native(query: str, page: int = 0, limit: int = 50) -> Any:
    """
    Full JioSaavn native search (search.getResults + autocomplete fallback).
    JioSaavn page is 1-based, frontend page is 0-based.
    """
    p = max(1, int(page) + 1)
    n = min(max(int(limit) or 50, 1), 50)

    params = {
        "__call": "search.getResults",
        "p": p,
        "q": query,
        "n": n,
        "_format": "json",
        "_marker": "0",
        "api_version": "4",
        "ctx": "web6dot0",
    }

    raw = await _native(params)
    results = []
    total = 0

    if isinstance(raw, dict):
        total = int(raw.get("total") or 0)
        results = (
            raw.get("results")
            or raw.get("songs")
            or (raw.get("data") or {}).get("results")
            or []
        )
        if isinstance(results, dict):
            results = results.get("data") or results.get("results") or []

    if len(results) < 5:
        try:
            ac = await _native({
                "__call": "autocomplete.get",
                "query": query,
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            if isinstance(ac, dict):
                songs_block = ac.get("songs") or {}
                extra = []
                if isinstance(songs_block, dict):
                    extra = songs_block.get("data") or []
                elif isinstance(songs_block, list):
                    extra = songs_block

                seen = {str(r.get("id")) for r in results if isinstance(r, dict)}
                for item in extra:
                    if not isinstance(item, dict):
                        continue
                    sid = str(item.get("id") or "")
                    if sid and sid not in seen:
                        results.append(item)
                        seen.add(sid)
        except Exception as e:
            print("autocomplete fallback error:", e)

    enriched = []
    for item in results or []:
        if not isinstance(item, dict):
            continue
        t = (item.get("type") or "song").lower()
        if t not in ("song", "songs", ""):
            continue
        enriched.append(item_to_song(item))

    return {"total": total or len(enriched), "results": enriched}


# ---------- Song / Album / Playlist / Artist ----------

async def _get_song_raw_and_modules(song_id: str) -> Tuple[Optional[dict], dict]:
    raw = await _native({
        "__call": "song.getDetails",
        "pids": song_id,
        "api_version": "4",
        "_format": "json",
        "_marker": "0",
        "ctx": "web6dot0",
    })

    modules = raw.get("modules") if isinstance(raw, dict) else {}
    data = None
    if isinstance(raw, dict):
        data = raw.get(song_id)
        if not data:
            songs = raw.get("songs") or []
            data = songs[0] if songs else None
    return (data if isinstance(data, dict) else None), (modules if isinstance(modules, dict) else {})


async def get_song(song_id: str) -> Any:
    if USE_NATIVE:
        data, _ = await _get_song_raw_and_modules(song_id)
        if data:
            return item_to_song(data)

    data = await _get(f"/songs/{song_id}")
    if isinstance(data, dict):
        if "data" in data and isinstance(data["data"], list):
            data["data"] = [enrich_song(s) for s in data["data"]]
        else:
            data = enrich_song(data)
    return data


async def get_songs_by_ids(ids: str) -> Any:
    if USE_NATIVE:
        try:
            raw = await _native({
                "__call": "song.getDetails",
                "pids": ids,
                "api_version": "4",
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            songs = (raw.get("songs") or []) if isinstance(raw, dict) else []
            if songs:
                return {"songs": [item_to_song(s) for s in songs if isinstance(s, dict)]}
        except Exception:
            pass
    return await _get("/songs", {"ids": ids})


async def get_album(album_id: str) -> Any:
    if USE_NATIVE:
        try:
            raw = await _native({
                "__call": "content.getAlbumDetails",
                "albumid": album_id,
                "api_version": "4",
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            if isinstance(raw, dict) and (raw.get("list") or raw.get("title")):
                songs = [
                    item_to_song(s)
                    for s in (raw.get("list") or [])
                    if isinstance(s, dict)
                ]
                return {
                    "id": str(raw.get("id") or album_id),
                    "name": unescape_text(raw.get("title") or ""),
                    "subtitle": unescape_text(raw.get("subtitle") or ""),
                    "language": unescape_text(raw.get("language") or "").lower(),
                    "year": str(raw.get("year") or ""),
                    "image": fix_image_url(raw.get("image")),
                    "url": raw.get("perma_url") or "",
                    "songs": songs,
                }
        except Exception:
            pass
    try:
        return await _get("/albums", {"id": album_id})
    except Exception:
        return await _get(f"/albums/{album_id}")


async def get_playlist(playlist_id: str) -> Any:
    if USE_NATIVE:
        try:
            raw = await _native({
                "__call": "playlist.getDetails",
                "listid": playlist_id,
                "api_version": "4",
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            if isinstance(raw, dict) and (raw.get("list") or raw.get("title")):
                songs = [
                    item_to_song(s)
                    for s in (raw.get("list") or [])
                    if isinstance(s, dict)
                ]
                return {
                    "id": str(raw.get("id") or playlist_id),
                    "name": unescape_text(raw.get("title") or ""),
                    "subtitle": unescape_text(raw.get("subtitle") or ""),
                    "language": unescape_text(raw.get("language") or "").lower(),
                    "image": fix_image_url(raw.get("image")),
                    "url": raw.get("perma_url") or "",
                    "songs": songs,
                }
        except Exception:
            pass
    try:
        return await _get("/playlists", {"id": playlist_id})
    except Exception:
        return await _get(f"/playlists/{playlist_id}")


async def get_artist(artist_id: str) -> Any:
    if USE_NATIVE:
        try:
            raw = await _native({
                "__call": "artist.getArtistPageDetails",
                "artistId": artist_id,
                "n_song": 25,
                "n_album": 10,
                "api_version": "4",
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            if isinstance(raw, dict) and raw.get("name"):
                top_songs = [
                    item_to_song(s)
                    for s in (raw.get("topSongs") or [])
                    if isinstance(s, dict)
                ]
                return {
                    "id": str(raw.get("artistId") or artist_id),
                    "name": unescape_text(raw.get("name") or ""),
                    "image": fix_image_url(raw.get("image")),
                    "dominantLanguage": unescape_text(raw.get("dominantLanguage") or "").lower(),
                    "topSongs": top_songs,
                    "similarArtists": raw.get("similarArtists") or [],
                }
        except Exception:
            pass
    try:
        return await _get(f"/artists/{artist_id}")
    except Exception:
        return await _get("/artists", {"id": artist_id})


async def get_lyrics(song_id: str) -> Any:
    if USE_NATIVE:
        try:
            raw = await _native({
                "__call": "lyrics.getLyrics",
                "lyrics_id": song_id,
                "api_version": "4",
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            if isinstance(raw, dict) and raw.get("lyrics"):
                return raw
        except Exception:
            pass
    return await _get(f"/songs/{song_id}/lyrics")


async def get_home() -> Any:
    try:
        return await _get("/modules")
    except Exception:
        return {"data": []}


async def get_charts() -> Any:
    queries = [
        "trending hindi",
        "arijit singh",
        "punjabi hits",
        "english pop",
    ]
    results = {}
    for q in queries:
        try:
            results[q] = await search_songs(q, page=0, limit=20)
        except Exception:
            results[q] = None
    return results


async def search_artists(query: str, page: int = 0, limit: int = 20) -> Any:
    if USE_NATIVE:
        try:
            ac = await _native({
                "__call": "autocomplete.get",
                "query": query,
                "_format": "json",
                "_marker": "0",
                "ctx": "web6dot0",
            })
            artists = []
            if isinstance(ac, dict):
                block = ac.get("artists") or {}
                if isinstance(block, dict):
                    artists = block.get("data") or []
                elif isinstance(block, list):
                    artists = block
            return {"results": artists}
        except Exception:
            pass

    return await _get("/search/artists", {"query": query, "page": page, "limit": limit})


async def search_playlists(query: str, limit: int = 10) -> List[dict]:
    """Search public curated playlists on JioSaavn."""
    raw = await _native({
        "__call": "search.getPlaylistResults",
        "p": 1,
        "q": query,
        "n": min(max(limit, 1), 25),
        "_format": "json",
        "_marker": "0",
        "api_version": "4",
        "ctx": "web6dot0",
    })
    items = raw.get("results") if isinstance(raw, dict) else []
    out = []
    for p in items or []:
        if not isinstance(p, dict):
            continue
        out.append({
            "id": str(p.get("id") or ""),
            "name": unescape_text(p.get("title") or p.get("name") or "Playlist"),
            "subtitle": unescape_text(p.get("subtitle") or ""),
            "image": fix_image_url(p.get("image")),
            "url": p.get("perma_url") or "",
            "songCount": int((p.get("more_info") or {}).get("song_count") or p.get("list_count") or 0),
        })
    return out


# ---------- Public JioSaavn URL / ID Resolver (Legitimate Sync) ----------

_ALLOWED_SAAVN_HOSTS = {"jiosaavn.com", "www.jiosaavn.com", "m.jiosaavn.com"}


def _parse_saavn_url(url_or_id: str) -> Tuple[str, str]:
    """
    Validate and parse a public JioSaavn link or numeric playlist ID.
    Returns (entity_type, token_or_id).
    Raises ValueError for invalid or disallowed hosts (SSRF protection).
    """
    raw = (url_or_id or "").strip()
    if not raw:
        raise ValueError("Please provide a JioSaavn playlist, album, or song URL.")

    if raw.isdigit():
        return "playlist_id", raw

    if not raw.startswith(("http://", "https://")):
        # Treat bare alphanumeric token only if it doesn't look like a URL
        if "/" not in raw and "." not in raw and len(raw) >= 4:
            return "playlist_token", raw
        raw = "https://" + raw

    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or host not in _ALLOWED_SAAVN_HOSTS:
        raise ValueError(
            "Only official public JioSaavn links (jiosaavn.com) are supported."
        )

    parts = [p for p in parsed.path.split("/") if p]
    if not parts:
        raise ValueError("Invalid JioSaavn URL path.")

    # Patterns:
    # /featured/<slug>/<token>
    # /s/playlist/<user_hash>/<slug>/<token>
    # /album/<slug>/<token>
    # /song/<slug>/<token>
    # /artist/<slug>/<token>
    token = parts[-1]
    joined = "/".join(parts).lower()

    if parts[0].lower() in ("featured", "playlist") or "/playlist/" in f"/{joined}/":
        return "playlist_token", token
    if parts[0].lower() == "album":
        return "album_token", token
    if parts[0].lower() == "song":
        return "song_token", token
    if parts[0].lower() == "artist":
        return "artist_token", token

    return "playlist_token", token


async def resolve_jiosaavn_link(url_or_id: str) -> Dict[str, Any]:
    """
    Resolve a public JioSaavn share URL (playlist, album, or song) into
    normalized metadata and playable tracks using JioSaavn's public web endpoints.
    Does NOT access private accounts or require any user credentials.
    """
    kind, ident = _parse_saavn_url(url_or_id)

    if kind == "playlist_id":
        pl = await get_playlist(ident)
        songs = pl.get("songs") or []
        return {
            "kind": "playlist",
            "id": str(pl.get("id") or ident),
            "name": pl.get("name") or "Imported JioSaavn Playlist",
            "subtitle": pl.get("subtitle") or f"{len(songs)} songs",
            "image": pl.get("image") or [],
            "url": pl.get("url") or "",
            "songs": songs,
        }

    web_type = {
        "playlist_token": "playlist",
        "album_token": "album",
        "song_token": "song",
        "artist_token": "artist",
    }.get(kind, "playlist")

    raw = await _native({
        "__call": "webapi.get",
        "token": ident,
        "type": web_type,
        "n": 100,
        "p": 1,
        "includeMetaTags": "0",
        "ctx": "web6dot0",
        "api_version": "4",
        "_format": "json",
        "_marker": "0",
    })

    if not isinstance(raw, dict):
        raise ValueError("Could not resolve this JioSaavn link.")

    if web_type == "song":
        raw_songs = raw.get("songs") or []
        songs = [item_to_song(s) for s in raw_songs if isinstance(s, dict)]
        if not songs:
            raise ValueError("Song not found at that JioSaavn link.")
        return {
            "kind": "song",
            "id": songs[0]["id"],
            "name": songs[0]["name"],
            "subtitle": songs[0].get("subtitle") or "",
            "image": songs[0].get("image") or [],
            "url": songs[0].get("url") or url_or_id,
            "songs": songs,
        }

    if web_type == "artist":
        raw_songs = raw.get("topSongs") or []
        songs = [item_to_song(s) for s in raw_songs if isinstance(s, dict)]
        return {
            "kind": "artist",
            "id": str(raw.get("artistId") or ident),
            "name": unescape_text(raw.get("name") or "Artist Top Songs"),
            "subtitle": unescape_text(raw.get("subtitle") or "Artist Radio"),
            "image": fix_image_url(raw.get("image")),
            "url": url_or_id,
            "songs": songs,
        }

    # Playlist or Album
    raw_list = raw.get("list") or raw.get("songs") or []
    songs = [item_to_song(s) for s in raw_list if isinstance(s, dict)]
    if not songs and raw.get("id") and web_type == "playlist":
        pl = await get_playlist(str(raw["id"]))
        songs = pl.get("songs") or []

    if not songs:
        raise ValueError(
            "No playable tracks found. Make sure the JioSaavn playlist or album is set to Public."
        )

    return {
        "kind": web_type,
        "id": str(raw.get("id") or ident),
        "name": unescape_text(raw.get("title") or raw.get("name") or "Imported JioSaavn Collection"),
        "subtitle": unescape_text(raw.get("subtitle") or f"{len(songs)} songs"),
        "image": fix_image_url(raw.get("image")),
        "url": raw.get("perma_url") or url_or_id,
        "songs": songs,
    }


# ---------- Multi-Signal Related Songs & Recommendation Engine ----------

async def _safe_native(params: dict) -> Any:
    try:
        return await _native(params, timeout=8.0)
    except Exception:
        return None


def _extract_candidate_songs(raw: Any) -> List[dict]:
    if not raw:
        return []
    if isinstance(raw, list):
        return [item_to_song(x) for x in raw if isinstance(x, dict) and (x.get("id") or x.get("title") or x.get("song"))]
    if isinstance(raw, dict):
        items = (
            raw.get("results")
            or raw.get("topSongs")
            or raw.get("list")
            or raw.get("songs")
            or []
        )
        if isinstance(items, dict):
            items = items.get("data") or items.get("results") or []
        return [item_to_song(x) for x in items if isinstance(x, dict) and (x.get("id") or x.get("title") or x.get("song"))]
    return []


async def get_related_songs(
    song_id: Optional[str] = None,
    title: Optional[str] = None,
    artists: Optional[List[str]] = None,
    artist_ids: Optional[List[str]] = None,
    album_id: Optional[str] = None,
    album: Optional[str] = None,
    language: Optional[str] = None,
    year: Optional[str] = None,
    exclude_ids: Optional[List[str]] = None,
    exclude_titles: Optional[List[str]] = None,
    preferred_artists: Optional[List[str]] = None,
    preferred_languages: Optional[List[str]] = None,
    limit: int = 20,
) -> List[dict]:
    """
    Build a high-quality, deduplicated, diverse list of related tracks using
    multiple metadata signals: primary artists, similar artists, composer/label,
    album, language, release era, popularity (playCount), and user preferences.
    """
    seed_song: Optional[dict] = None
    seed_label = ""
    seed_music = ""

    if song_id:
        raw_item, _ = await _get_song_raw_and_modules(song_id)
        if raw_item:
            seed_song = item_to_song(raw_item)
            seed_label = (seed_song.get("label") or "").lower()
            seed_music = (seed_song.get("music") or "").lower()

    seed_title = title or (seed_song.get("name") if seed_song else "") or ""
    seed_canon = canonical_title(seed_title)

    seed_artist_objs = (seed_song.get("artists") or {}).get("primary") if seed_song else []
    eff_artist_ids: List[str] = [str(x) for x in (artist_ids or []) if x]
    eff_artist_names: List[str] = [unescape_text(x) for x in (artists or []) if x]

    for a in seed_artist_objs or []:
        if isinstance(a, dict):
            if a.get("id") and str(a["id"]) not in eff_artist_ids:
                eff_artist_ids.append(str(a["id"]))
            if a.get("name") and a["name"] not in eff_artist_names:
                eff_artist_names.append(a["name"])

    eff_album_id = album_id or ((seed_song.get("album") or {}).get("id") if seed_song else "") or ""
    eff_album_name = album or ((seed_song.get("album") or {}).get("name") if seed_song else "") or ""
    eff_language = (language or (seed_song.get("language") if seed_song else "") or "hindi").lower().strip()
    eff_year_str = str(year or (seed_song.get("year") if seed_song else "") or "")
    try:
        eff_year = int(eff_year_str) if eff_year_str.isdigit() else 0
    except ValueError:
        eff_year = 0

    pref_artists_set = {a.strip().lower() for a in (preferred_artists or []) if a.strip()}
    pref_langs_set = {l.strip().lower() for l in (preferred_languages or []) if l.strip()}

    # Stage 1: Gather candidate pools concurrently
    tasks: List[Any] = []

    if eff_artist_ids:
        tasks.append(
            _safe_native({
                "__call": "search.artistOtherTopSongs",
                "artist_ids": ",".join(eff_artist_ids[:3]),
                "song_id": song_id or "",
                "language": eff_language or "hindi",
                "_format": "json",
                "_marker": "0",
                "api_version": "4",
                "ctx": "web6dot0",
            })
        )
        tasks.append(
            _safe_native({
                "__call": "artist.getArtistPageDetails",
                "artistId": eff_artist_ids[0],
                "n_song": 25,
                "n_album": 5,
                "_format": "json",
                "_marker": "0",
                "api_version": "4",
                "ctx": "web6dot0",
            })
        )
    elif eff_artist_names:
        tasks.append(search_native(eff_artist_names[0], page=0, limit=25))

    if eff_album_id:
        tasks.append(
            _safe_native({
                "__call": "content.getAlbumDetails",
                "albumid": eff_album_id,
                "_format": "json",
                "_marker": "0",
                "api_version": "4",
                "ctx": "web6dot0",
            })
        )

    if song_id:
        tasks.append(
            _safe_native({
                "__call": "reco.getreco",
                "pid": song_id,
                "language": eff_language or "hindi",
                "_format": "json",
                "_marker": "0",
                "api_version": "4",
                "ctx": "web6dot0",
            })
        )

    # Language trending + mood/era discovery
    tasks.append(
        _safe_native({
            "__call": "content.getTrending",
            "entity_type": "song",
            "entity_language": eff_language or "hindi",
            "_format": "json",
            "_marker": "0",
            "api_version": "4",
            "ctx": "web6dot0",
        })
    )

    if eff_language and eff_year:
        tasks.append(search_native(f"best {eff_language} songs {eff_year}", page=0, limit=15))
    elif eff_artist_names:
        tasks.append(search_native(f"{eff_artist_names[0]} hits", page=0, limit=15))

    stage1_results = await asyncio.gather(*tasks, return_exceptions=True)

    candidates: List[dict] = []
    similar_artist_ids: List[str] = []
    similar_artist_names: Set[str] = set()

    for res in stage1_results:
        if isinstance(res, Exception) or not res:
            continue
        if isinstance(res, dict) and isinstance(res.get("similarArtists"), list):
            for sa in res["similarArtists"][:4]:
                if isinstance(sa, dict):
                    if sa.get("id") and str(sa["id"]) not in eff_artist_ids:
                        similar_artist_ids.append(str(sa["id"]))
                    if sa.get("name"):
                        similar_artist_names.add(unescape_text(sa["name"]).lower())
        candidates.extend(_extract_candidate_songs(res))

    # Stage 2: Fetch top songs from similar artists (and user's favorite artist if set) for variety
    stage2_tasks: List[Any] = []
    for sim_id in similar_artist_ids[:3]:
        stage2_tasks.append(
            _safe_native({
                "__call": "artist.getArtistPageDetails",
                "artistId": sim_id,
                "n_song": 12,
                "_format": "json",
                "_marker": "0",
                "api_version": "4",
                "ctx": "web6dot0",
            })
        )

    if pref_artists_set and len(candidates) < limit * 2:
        top_pref = next(iter(pref_artists_set))
        if top_pref not in {n.lower() for n in eff_artist_names}:
            stage2_tasks.append(search_native(top_pref, page=0, limit=10))

    if stage2_tasks:
        stage2_results = await asyncio.gather(*stage2_tasks, return_exceptions=True)
        for res in stage2_results:
            if isinstance(res, Exception) or not res:
                continue
            candidates.extend(_extract_candidate_songs(res))

    # Deduplicate and exclude seed + already-queued tracks
    blocked_ids: Set[str] = {str(x) for x in (exclude_ids or []) if x}
    if song_id:
        blocked_ids.add(str(song_id))

    blocked_titles: Set[str] = set()
    if seed_canon:
        blocked_titles.add(seed_canon)
    for t in (exclude_titles or []):
        ct = canonical_title(t)
        if ct:
            blocked_titles.add(ct)

    seed_artist_names_lower = {a.lower() for a in eff_artist_names if a}
    seed_artist_ids_set = set(eff_artist_ids)

    best_by_canon: Dict[str, Tuple[float, dict]] = {}

    for cand in candidates:
        cid = str(cand.get("id") or "")
        cname = cand.get("name") or ""
        ccanon = canonical_title(cname)
        if not cid or not ccanon:
            continue
        if cid in blocked_ids or ccanon in blocked_titles:
            continue
        # Ensure song has playable media URL or encrypted URL
        if not cand.get("downloadUrl") and not cand.get("media_url") and not cand.get("encrypted_media_url"):
            continue

        score = 0.0

        cand_artists = (cand.get("artists") or {}).get("primary") or []
        cand_artist_names = {
            unescape_text(a.get("name") if isinstance(a, dict) else a).lower()
            for a in cand_artists
            if a
        }
        cand_artist_ids = {
            str(a.get("id"))
            for a in cand_artists
            if isinstance(a, dict) and a.get("id")
        }

        if cand_artist_ids & seed_artist_ids_set or cand_artist_names & seed_artist_names_lower:
            score += 32.0
        elif cand_artist_names & similar_artist_names:
            score += 24.0

        cand_music = (cand.get("music") or "").lower()
        if seed_music and cand_music and any(m.strip() in cand_music for m in seed_music.split(",") if m.strip()):
            score += 14.0

        cand_label = (cand.get("label") or "").lower()
        if seed_label and cand_label and seed_label == cand_label:
            score += 6.0

        cand_album = cand.get("album") or {}
        if eff_album_id and str(cand_album.get("id") or "") == str(eff_album_id):
            score += 18.0
        elif eff_album_name and (cand_album.get("name") or "").lower() == eff_album_name.lower():
            score += 16.0

        cand_lang = (cand.get("language") or "").lower()
        if eff_language and cand_lang == eff_language:
            score += 20.0
        elif pref_langs_set and cand_lang in pref_langs_set:
            score += 12.0

        if cand_artist_names & pref_artists_set:
            score += 14.0

        play_count = int(cand.get("playCount") or 0)
        if play_count > 0:
            score += min(20.0, math.log10(play_count + 1) * 2.2)

        cand_year_str = str(cand.get("year") or "")
        if eff_year and cand_year_str.isdigit():
            diff = abs(eff_year - int(cand_year_str))
            score += max(0.0, 10.0 - diff * 0.8)

        existing = best_by_canon.get(ccanon)
        if not existing or score > existing[0]:
            best_by_canon[ccanon] = (score, cand)

    ranked = [item for _, item in sorted(best_by_canon.values(), key=lambda x: x[0], reverse=True)]

    # Diversify artist ordering so the same artist doesn't repeat > 2 times in a row
    # and same album doesn't monopolize the top of the queue
    final_list: List[dict] = []
    pool = list(ranked)
    album_counts: Dict[str, int] = {}

    while pool and len(final_list) < limit:
        picked_idx = 0
        last_two_artists = [primary_artist_key(s) for s in final_list[-2:]]

        for idx, cand in enumerate(pool):
            ak = primary_artist_key(cand)
            alb_id = str((cand.get("album") or {}).get("id") or "")
            too_many_artist = len(last_two_artists) == 2 and all(a == ak and ak for a in last_two_artists)
            too_many_album = bool(alb_id) and album_counts.get(alb_id, 0) >= 2
            if not too_many_artist and not too_many_album:
                picked_idx = idx
                break

        chosen = pool.pop(picked_idx)
        alb_id = str((chosen.get("album") or {}).get("id") or "")
        if alb_id:
            album_counts[alb_id] = album_counts.get(alb_id, 0) + 1
        final_list.append(chosen)

    return final_list
