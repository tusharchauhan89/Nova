import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  getSong,
  getBestStreamUrl,
  addHistory,
  getRelatedSongs,
  isSameTrack,
  canonicalSongTitle,
} from "../services/music";
import { matchSpotifyTrackForPlayback } from "../services/spotify";

export interface SongImage {
  quality: string;
  url: string;
}

export interface DownloadUrl {
  quality: string;
  url: string;
}

export interface Artist {
  id?: string;
  name: string;
}

export type QueueSource = "seed" | "playlist" | "manual" | "auto";

export interface Song {
  id: string;
  name: string;
  duration?: number;

  image?: SongImage[];

  downloadUrl?: DownloadUrl[];

  artists?: {
    primary?: Artist[];
  };

  album?: {
    id?: string;
    name?: string;
  };

  language?: string;
  _queueSource?: QueueSource;

  [key: string]: unknown;
}

export type RepeatMode = "off" | "all" | "one";

export interface PlaySongOptions {
  autoRadio?: boolean;
}

interface PlayerContextValue {
  queue: Song[];
  currentSong: Song | null;
  currentIndex: number;

  isPlaying: boolean;
  isLoading: boolean;
  isLoadingRelated: boolean;
  isMuted: boolean;

  shuffle: boolean;
  repeat: RepeatMode;
  autoplayRelated: boolean;

  volume: number;
  progress: number;
  duration: number;
  buffered: number;
  playbackRate: number;

  play: () => Promise<void>;
  pause: () => void;
  togglePlay: () => Promise<void>;

  playSong: (
    song: Song,
    queue?: Song[],
    autoplay?: boolean,
    options?: PlaySongOptions
  ) => Promise<void>;

  playQueue: (
    queue: Song[],
    startIndex?: number
  ) => Promise<void>;

  jumpToIndex: (index: number) => Promise<void>;

  next: () => Promise<void>;
  previous: () => Promise<void>;

  seek: (time: number) => void;

  setVolume: (value: number) => void;
  toggleMute: () => void;

  setPlaybackRate: (value: number) => void;

  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleAutoplayRelated: () => void;

  clearQueue: () => void;
  clearAutoQueue: () => void;

  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;

  addToQueue: (song: Song) => boolean;
  addNext: (song: Song) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

const STORAGE_KEY = "grove-player";

interface PersistedState {
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  playbackRate: number;
  autoplayRelated: boolean;
}

const DEFAULT_STATE: PersistedState = {
  volume: 1,
  muted: false,
  shuffle: false,
  repeat: "off",
  playbackRate: 1,
  autoplayRelated: true,
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function dedupeSongList(songs: Song[], seedSong?: Song): Song[] {
  const out: Song[] = [];
  for (const s of songs) {
    if (!s || !s.id) continue;
    if (seedSong && s.id !== seedSong.id && isSameTrack(s, seedSong)) {
      continue;
    }
    if (out.some((existing) => isSameTrack(existing, s))) {
      continue;
    }
    out.push(s);
  }
  return out;
}

function tagSong(song: Song, source: QueueSource): Song {
  return { ...song, _queueSource: source };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const getAudio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = "auto";
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  const persisted = useMemo<PersistedState>(() => {
    if (typeof window === "undefined") return DEFAULT_STATE;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_STATE;
      return { ...DEFAULT_STATE, ...JSON.parse(raw) };
    } catch {
      return DEFAULT_STATE;
    }
  }, []);

  const [queue, setQueue] = useState<Song[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingRelated, setIsLoadingRelated] = useState(false);

  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);

  const [volume, setVolumeState] = useState(persisted.volume);
  const [isMuted, setMuted] = useState(persisted.muted);
  const [shuffle, setShuffle] = useState(persisted.shuffle);
  const [repeat, setRepeat] = useState<RepeatMode>(persisted.repeat);
  const [playbackRate, setPlaybackRateState] = useState(persisted.playbackRate);
  const [autoplayRelated, setAutoplayRelated] = useState(persisted.autoplayRelated);

  const queueRef = useRef<Song[]>(queue);
  const currentIndexRef = useRef<number>(currentIndex);
  const playGenerationRef = useRef(0);
  const fetchingRelatedRef = useRef(false);
  const shuffledHistory = useRef<number[]>([]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  const currentSong =
    currentIndex >= 0 ? queue[currentIndex] ?? null : null;

  useEffect(() => {
    const audio = getAudio();
    audio.volume = volume;
    audio.muted = isMuted;
    audio.playbackRate = playbackRate;
  }, [getAudio, volume, isMuted, playbackRate]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const state: PersistedState = {
      volume,
      muted: isMuted,
      shuffle,
      repeat,
      playbackRate,
      autoplayRelated,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [volume, isMuted, shuffle, repeat, playbackRate, autoplayRelated]);

  const loadSong = useCallback(
    async (song: Song) => {
      let streamUrl = getBestStreamUrl(song);

      if (!streamUrl && song._source === "spotify") {
        try {
          const resolved = await matchSpotifyTrackForPlayback(song);
          streamUrl = resolved.streamUrl;
          song.downloadUrl = [{ quality: "320kbps", url: streamUrl }];
          if (resolved.matchedSong?.language && !song.language) {
            song.language = resolved.matchedSong.language;
          }
          if (resolved.matchedSong?.album?.id && song.album && !song.album.id) {
            song.album.id = resolved.matchedSong.album.id;
          }
        } catch (err) {
          console.error("Failed to match Spotify stream URL", err);
        }
      } else if (!streamUrl && song.id && !String(song.id).startsWith("spotify:")) {
        try {
          const full = await getSong(song.id);
          streamUrl = getBestStreamUrl(full);
          if (full.downloadUrl) song.downloadUrl = full.downloadUrl;
          if (full.image) song.image = full.image;
          if (full.artists) song.artists = full.artists;
          if (full.name) song.name = full.name;
          if (full.album) song.album = full.album;
          if (full.language) song.language = full.language;
        } catch (err) {
          console.error("Failed to resolve stream URL", err);
        }
      }

      if (!streamUrl) throw new Error("Audio stream URL not found.");

      const audio = getAudio();
      if (audio.src !== streamUrl) {
        audio.pause();
        audio.src = streamUrl;
        audio.load();
        setProgress(0);
        setDuration(0);
        setBuffered(0);
      }

      void addHistory(song);
    },
    [getAudio]
  );

  const play = useCallback(async () => {
    try {
      setIsLoading(true);
      await getAudio().play();
      setIsPlaying(true);
    } finally {
      setIsLoading(false);
    }
  }, [getAudio]);

  const pause = useCallback(() => {
    getAudio().pause();
    setIsPlaying(false);
  }, [getAudio]);

  const togglePlay = useCallback(async () => {
    if (isPlaying) {
      pause();
      return;
    }
    await play();
  }, [isPlaying, pause, play]);

  const fetchAndAppendRelated = useCallback(
    async (
      seed: Song,
      generation: number,
      limit = 15
    ): Promise<Song[]> => {
      if (fetchingRelatedRef.current) return [];
      fetchingRelatedRef.current = true;
      setIsLoadingRelated(true);

      try {
        const snapshot = queueRef.current;
        const excludeIds = snapshot.map((s) => String(s.id)).filter(Boolean);
        const excludeTitles = snapshot
          .map((s) => canonicalSongTitle(s.name))
          .filter(Boolean);

        const related = await getRelatedSongs(seed, limit, {
          excludeIds,
          excludeTitles,
        });

        if (playGenerationRef.current !== generation) {
          return [];
        }

        const tagged: Song[] = [];
        setQueue((prev) => {
          const fresh = related.filter(
            (cand) =>
              cand?.id &&
              !prev.some((existing) => isSameTrack(existing, cand))
          );
          if (!fresh.length) return prev;
          const newlyTagged = fresh.map((s) => tagSong(s, "auto"));
          tagged.push(...newlyTagged);
          const nextQ = [...prev, ...newlyTagged];
          queueRef.current = nextQ;
          return nextQ;
        });

        return tagged;
      } catch (err) {
        console.error("Failed to append related songs:", err);
        return [];
      } finally {
        fetchingRelatedRef.current = false;
        setIsLoadingRelated(false);
      }
    },
    []
  );

  const playSong = useCallback(
    async (
      song: Song,
      songsQueue?: Song[],
      autoplay = true,
      options?: PlaySongOptions
    ) => {
      const generation = ++playGenerationRef.current;
      fetchingRelatedRef.current = false;
      shuffledHistory.current = [];

      let nextQueue: Song[];
      let index: number;

      if (songsQueue && songsQueue.length > 1) {
        const deduped = dedupeSongList(songsQueue, song);
        const foundIdx = deduped.findIndex((item) => item.id === song.id);
        if (foundIdx === -1) {
          nextQueue = [
            tagSong(song, "seed"),
            ...deduped.map((s) => tagSong(s, "playlist")),
          ];
          index = 0;
        } else {
          nextQueue = deduped.map((s, i) =>
            tagSong(s, i === foundIdx ? "seed" : "playlist")
          );
          index = foundIdx;
        }
      } else {
        nextQueue = [tagSong(song, "seed")];
        index = 0;
      }

      queueRef.current = nextQueue;
      currentIndexRef.current = index;
      setQueue(nextQueue);
      setCurrentIndex(index);

      await loadSong(nextQueue[index]);
      if (playGenerationRef.current !== generation) return;

      setProgress(0);

      if (autoplay) {
        await play();
      }

      const shouldAutoRadio =
        options?.autoRadio ?? (autoplayRelated && nextQueue.length - 1 - index < 5);

      if (shouldAutoRadio && autoplayRelated) {
        void fetchAndAppendRelated(nextQueue[index], generation, 15);
      }
    },
    [autoplayRelated, fetchAndAppendRelated, loadSong, play]
  );

  const playQueue = useCallback(
    async (songs: Song[], startIndex = 0) => {
      if (!songs.length) return;
      const safeIndex = clamp(startIndex, 0, songs.length - 1);
      await playSong(songs[safeIndex], songs, true);
    },
    [playSong]
  );

  const jumpToIndex = useCallback(
    async (index: number) => {
      const q = queueRef.current;
      if (index < 0 || index >= q.length) return;
      const generation = ++playGenerationRef.current;
      currentIndexRef.current = index;
      setCurrentIndex(index);

      const song = q[index];
      await loadSong(song);
      if (playGenerationRef.current !== generation) return;
      await play();

      const remaining = q.length - 1 - index;
      if (autoplayRelated && repeat !== "one" && remaining < 5) {
        void fetchAndAppendRelated(song, generation, 12);
      }
    },
    [autoplayRelated, fetchAndAppendRelated, loadSong, play, repeat]
  );

  const getNextIndex = useCallback(
    (q: Song[], idx: number) => {
      if (!q.length) return -1;
      if (repeat === "one") return idx;

      if (shuffle) {
        if (q.length === 1) return 0;
        const available: number[] = [];
        for (let i = 0; i < q.length; i++) {
          if (i !== idx) available.push(i);
        }
        const random =
          available[Math.floor(Math.random() * available.length)];
        shuffledHistory.current.push(idx);
        return random;
      }

      const candidate = idx + 1;
      if (candidate < q.length) return candidate;
      if (repeat === "all") return 0;
      return -1;
    },
    [repeat, shuffle]
  );

  const getPreviousIndex = useCallback(() => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (!q.length) return -1;

    if (shuffle) {
      const prevIdx = shuffledHistory.current.pop();
      if (prevIdx !== undefined) return prevIdx;
    }

    if (idx > 0) return idx - 1;
    if (repeat === "all") return q.length - 1;
    return idx;
  }, [repeat, shuffle]);

  const next = useCallback(async () => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    const nextIndex = getNextIndex(q, idx);

    if (nextIndex === -1) {
      const seed = q[idx];
      if (autoplayRelated && seed) {
        const generation = playGenerationRef.current;
        const added = await fetchAndAppendRelated(seed, generation, 15);
        if (playGenerationRef.current !== generation) return;

        const updatedQ = queueRef.current;
        if (added.length > 0 && idx + 1 < updatedQ.length) {
          const newIdx = idx + 1;
          currentIndexRef.current = newIdx;
          setCurrentIndex(newIdx);
          await loadSong(updatedQ[newIdx]);
          await play();
          return;
        }
      }

      pause();
      getAudio().currentTime = 0;
      setProgress(0);
      return;
    }

    currentIndexRef.current = nextIndex;
    setCurrentIndex(nextIndex);

    const song = q[nextIndex];
    await loadSong(song);
    await play();

    // Auto-replenish related radio tracks when < 5 tracks remain ahead
    const remaining = q.length - 1 - nextIndex;
    if (autoplayRelated && repeat !== "one" && remaining < 5) {
      void fetchAndAppendRelated(song, playGenerationRef.current, 12);
    }
  }, [
    autoplayRelated,
    fetchAndAppendRelated,
    getAudio,
    getNextIndex,
    loadSong,
    pause,
    play,
    repeat,
  ]);

  const previous = useCallback(async () => {
    const audio = getAudio();
    if (audio.currentTime > 5) {
      audio.currentTime = 0;
      return;
    }

    const previousIndex = getPreviousIndex();
    if (previousIndex === -1) return;

    currentIndexRef.current = previousIndex;
    setCurrentIndex(previousIndex);

    const song = queueRef.current[previousIndex];
    await loadSong(song);
    await play();
  }, [getAudio, getPreviousIndex, loadSong, play]);

  const seek = useCallback(
    (time: number) => {
      getAudio().currentTime = clamp(time, 0, duration || 0);
    },
    [duration, getAudio]
  );

  const setVolume = useCallback(
    (value: number) => {
      const nextVolume = clamp(value, 0, 1);
      setVolumeState(nextVolume);
      if (nextVolume > 0 && isMuted) {
        setMuted(false);
      }
    },
    [isMuted]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => !prev);
  }, []);

  const toggleShuffle = useCallback(() => {
    shuffledHistory.current = [];
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((prev) => {
      switch (prev) {
        case "off":
          return "all";
        case "all":
          return "one";
        default:
          return "off";
      }
    });
  }, []);

  const toggleAutoplayRelated = useCallback(() => {
    setAutoplayRelated((prev) => !prev);
  }, []);

  const setPlaybackRate = useCallback((value: number) => {
    setPlaybackRateState(clamp(value, 0.5, 2));
  }, []);

  const addToQueue = useCallback((song: Song): boolean => {
    if (!song?.id) return false;
    let added = false;

    setQueue((prev) => {
      const idx = currentIndexRef.current;

      if (idx >= 0 && prev[idx] && isSameTrack(prev[idx], song)) {
        return prev;
      }

      // Check upcoming songs
      const upcomingStart = Math.max(0, idx + 1);
      const upcoming = prev.slice(upcomingStart);

      const existingPosInUpcoming = upcoming.findIndex((s) =>
        isSameTrack(s, song)
      );

      // Already in manual or playlist upcoming queue -> skip duplicate
      if (
        existingPosInUpcoming !== -1 &&
        upcoming[existingPosInUpcoming]._queueSource !== "auto"
      ) {
        return prev;
      }

      // Remove from auto zone if it was auto-recommended, so we can promote it to manual
      const cleaned = [...prev];
      if (existingPosInUpcoming !== -1) {
        cleaned.splice(upcomingStart + existingPosInUpcoming, 1);
      }

      // Insert after current song + all non-auto tracks, right before the first "auto" track
      let insertAt = cleaned.length;
      for (let i = upcomingStart; i < cleaned.length; i++) {
        if (cleaned[i]._queueSource === "auto") {
          insertAt = i;
          break;
        }
      }

      cleaned.splice(insertAt, 0, tagSong(song, "manual"));
      added = true;
      queueRef.current = cleaned;
      return cleaned;
    });

    return added;
  }, []);

  const addNext = useCallback((song: Song) => {
    if (!song?.id) return;

    setQueue((prev) => {
      const idx = currentIndexRef.current;
      if (idx < 0 || !prev.length) {
        const nextQ = [tagSong(song, "manual")];
        queueRef.current = nextQ;
        return nextQ;
      }

      if (prev[idx] && isSameTrack(prev[idx], song)) {
        return prev;
      }

      // Remove duplicate from upcoming queue if present
      const beforeAndCurrent = prev.slice(0, idx + 1);
      const after = prev
        .slice(idx + 1)
        .filter((s) => !isSameTrack(s, song));

      const nextQ = [...beforeAndCurrent, tagSong(song, "manual"), ...after];
      queueRef.current = nextQ;
      return nextQ;
    });
  }, []);

  const removeFromQueue = useCallback(
    (index: number) => {
      const curIdx = currentIndexRef.current;
      setQueue((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        const copy = [...prev];
        copy.splice(index, 1);
        queueRef.current = copy;
        return copy;
      });

      if (index < curIdx) {
        const nextIdx = curIdx - 1;
        currentIndexRef.current = nextIdx;
        setCurrentIndex(nextIdx);
      } else if (index === curIdx) {
        pause();
      }
    },
    [pause]
  );

  const moveQueueItem = useCallback((from: number, to: number) => {
    const curIdx = currentIndexRef.current;
    setQueue((prev) => {
      if (
        from < 0 ||
        to < 0 ||
        from >= prev.length ||
        to >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      queueRef.current = copy;
      return copy;
    });

    if (curIdx === from) {
      currentIndexRef.current = to;
      setCurrentIndex(to);
    }
  }, []);

  const clearAutoQueue = useCallback(() => {
    const idx = currentIndexRef.current;
    setQueue((prev) => {
      const nextQ = prev.filter(
        (s, i) => i <= idx || s._queueSource !== "auto"
      );
      queueRef.current = nextQ;
      return nextQ;
    });
  }, []);

  const clearQueue = useCallback(() => {
    playGenerationRef.current += 1;
    pause();
    const audio = getAudio();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();

    queueRef.current = [];
    currentIndexRef.current = -1;
    setQueue([]);
    setCurrentIndex(-1);
    setProgress(0);
    setDuration(0);
    setBuffered(0);
    shuffledHistory.current = [];
  }, [getAudio, pause]);

  useEffect(() => {
    const audio = getAudio();
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleWaiting = () => setIsLoading(true);
    const handlePlaying = () => setIsLoading(false);
    const handleLoadedMetadata = () => setDuration(audio.duration || 0);
    const handleTimeUpdate = () => setProgress(audio.currentTime);
    const handleProgress = () => {
      try {
        if (audio.buffered.length) {
          setBuffered(audio.buffered.end(audio.buffered.length - 1));
        }
      } catch {
        setBuffered(0);
      }
    };
    const handleEnded = () => {
      void next();
    };

    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("progress", handleProgress);
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("progress", handleProgress);
      audio.removeEventListener("ended", handleEnded);
    };
  }, [getAudio, next]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentSong,
      currentIndex,
      isPlaying,
      isLoading,
      isLoadingRelated,
      isMuted,
      shuffle,
      repeat,
      autoplayRelated,
      volume,
      progress,
      duration,
      buffered,
      playbackRate,
      play,
      pause,
      togglePlay,
      playSong,
      playQueue,
      jumpToIndex,
      next,
      previous,
      seek,
      setVolume,
      toggleMute,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeat,
      toggleAutoplayRelated,
      clearQueue,
      clearAutoQueue,
      removeFromQueue,
      moveQueueItem,
      addToQueue,
      addNext,
    }),
    [
      queue,
      currentSong,
      currentIndex,
      isPlaying,
      isLoading,
      isLoadingRelated,
      isMuted,
      shuffle,
      repeat,
      autoplayRelated,
      volume,
      progress,
      duration,
      buffered,
      playbackRate,
      play,
      pause,
      togglePlay,
      playSong,
      playQueue,
      jumpToIndex,
      next,
      previous,
      seek,
      setVolume,
      toggleMute,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeat,
      toggleAutoplayRelated,
      clearQueue,
      clearAutoQueue,
      removeFromQueue,
      moveQueueItem,
      addToQueue,
      addNext,
    ]
  );

  return (
    <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>
  );
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error("usePlayer must be used within PlayerProvider");
  }
  return context;
}
