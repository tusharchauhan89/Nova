from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import os

load_dotenv()

from routers import music, playlists, voice, auth, chat, jiosaavn_sync, spotify

app = FastAPI(
    title="WAVE Music API",
    description="Music streaming platform powered by JioSaavn + Supabase + Voice AI + Nova Chat",
    version="1.1.0"
)

# Get frontend URL(s) from environment variable (for production)
raw_frontend_urls = os.getenv("FRONTEND_URL", "http://localhost:5173")
extra_origins = [u.strip().rstrip("/") for u in raw_frontend_urls.split(",") if u.strip()]

allowed_origins = list(dict.fromkeys([
    *extra_origins,
    "https://wave-gamma-two.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
]))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(music.router, prefix="/api/music", tags=["Music"])
app.include_router(playlists.router, prefix="/api/playlists", tags=["Playlists & Liked"])
app.include_router(voice.router, prefix="/api/voice", tags=["Voice Assistant"])
app.include_router(auth.router, prefix="/api/auth", tags=["Auth"])
app.include_router(chat.router, prefix="/api/chat", tags=["Nova Chat"])
app.include_router(jiosaavn_sync.router, prefix="/api/jiosaavn", tags=["JioSaavn Sync"])
app.include_router(spotify.router, prefix="/api/spotify", tags=["Spotify Integration"])


@app.get("/")
def root():
    return {
        "status": "ok",
        "message": "Spotify Clone API is running",
        "docs": "/docs"
    }


@app.get("/health")
def health():
    return {"status": "healthy"}