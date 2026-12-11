"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ARTIST_BY_ID, ARTISTS, FRIENDS } from "@/lib/data";
import { getEngine } from "@/lib/audio";
import { getLocalPlayer } from "@/lib/localPlayer";
import { renderDemoTrack } from "@/lib/demoAudio";
import { addFiles, deleteTrack, listTracks, requestPersistence, storageInfo, type LocalTrack } from "@/lib/localdb";
import {
  artistIdForTrack,
  buildLocalQueue,
  localArtists,
  localTrackToArtist,
} from "@/lib/localLibrary";
import { topUp } from "@/lib/feed";
import { DEFAULT_STATE, loadState, saveState, type PersistedState } from "@/lib/storage";
import { bumpTaste, unbumpTaste, type Taste } from "@/lib/taste";
import type { Artist, Drop, GenreId, Swipe } from "@/lib/types";
import { BottomNav, Sidebar, type Tab } from "./Sidebar";
import { DiscoverView } from "./DiscoverView";
import { FindsView } from "./FindsView";
import { DropsView } from "./DropsView";
import { RoomView } from "./RoomView";
import { RecapModal } from "./RecapModal";
import { Onboarding } from "./Onboarding";
import { RightRail } from "./RightRail";
import { LibraryView } from "./LibraryView";
import { IconChart, IconSparkle } from "./Icons";

type Source = "catalog" | "local";

export function AppShell() {
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<PersistedState>(DEFAULT_STATE);
  const [tab, setTab] = useState<Tab>("discover");
  const [queue, setQueue] = useState<string[]>([]);
  const [filter, setFilter] = useState<GenreId | "all">("all");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioReady, setAudioReady] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [banner, setBanner] = useState<{ title: string; note: string } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const [source, setSource] = useState<Source>("catalog");
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- derived -------------------------------------------------------------
  const localArtistList = useMemo(() => localArtists(tracks), [tracks]);
  const lookup = useMemo(() => {
    const map: Record<string, Artist> = { ...ARTIST_BY_ID };
    for (const artist of localArtistList) map[artist.id] = artist;
    return map;
  }, [localArtistList]);

  const savedArtists = useMemo(
    () =>
      state.swipes
        .filter((s) => s.verdict === "save")
        .map((s) => lookup[s.artistId])
        .filter(Boolean)
        .reverse(),
    [state.swipes, lookup],
  );
  const savedIds = useMemo(() => savedArtists.map((a) => a.id), [savedArtists]);
  const seen = useMemo(() => new Set(state.swipes.map((s) => s.artistId)), [state.swipes]);
  const passes = state.swipes.filter((s) => s.verdict === "skip").length;

  // ---- boot ----------------------------------------------------------------
  useEffect(() => {
    const loaded = loadState();
    setState(loaded);
    const seenIds = new Set(loaded.swipes.map((s) => s.artistId));
    setQueue(topUp([], { exclude: seenIds, filter: "all", taste: loaded.taste, min: 5 }));
    setHydrated(true);
    void listTracks().then(setTracks);
    void storageInfo().then(setStorage);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveState(state);
  }, [state, hydrated]);

  // ---- audio wiring --------------------------------------------------------
  useEffect(() => {
    const engine = getEngine();
    const player = getLocalPlayer();
    const offSynth = engine.subscribe(setPlayingId);
    const offFile = player.subscribe(setPlayingId);
    return () => {
      offSynth();
      offFile();
      engine.stop();
      player.stop();
    };
  }, []);

  useEffect(() => {
    const unlock = () => {
      void getEngine().unlock();
      setAudioReady(true);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (tab !== "discover") getEngine().stop();
  }, [tab]);

  const notify = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Auto-preview whatever is on top of the deck, from whichever source it uses.
  useEffect(() => {
    if (!hydrated || tab !== "discover" || !state.autoplay || !audioReady || !state.onboarded) return;
    const artist = queue[0] ? lookup[queue[0]] : null;
    const engine = getEngine();
    const player = getLocalPlayer();
    if (!artist) {
      engine.stop();
      player.stop();
      return;
    }
    if (artist.isLocal && artist.localId) {
      const track = tracks.find((t) => t.id === artist.localId);
      if (!track) return;
      engine.stop();
      void player.play(artist.id, track.blob);
    } else {
      player.stop();
      void engine.play(artist.id, artist.sound);
    }
    // Intentionally keyed on the top card only: changing tracks or imports must
    // not yank playback out from under the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue[0], tab, state.autoplay, audioReady, state.onboarded, hydrated]);

  // ---- actions -------------------------------------------------------------
  const handleVerdict = (verdict: "save" | "skip") => {
    const id = queue[0];
    const artist = lookup[id];
    if (!artist) return;
    const nextSwipes: Swipe[] = [...state.swipes, { artistId: id, verdict, at: Date.now() }];
    const nextTaste = bumpTaste(state.taste, artist, verdict);
    const nextSeen = new Set(nextSwipes.map((s) => s.artistId));
    setState((s) => ({ ...s, swipes: nextSwipes, taste: nextTaste, seenCoach: true }));
    setQueue((prev) =>
      source === "local"
        ? prev.slice(1)
        : topUp(prev.slice(1), { exclude: nextSeen, filter, taste: nextTaste, min: 4, strict: filter !== "all" }),
    );
    notify(verdict === "save" ? `${artist.name} planted in your Finds` : `Passed on ${artist.name}`);
  };

  const handleUndo = () => {
    const last = state.swipes[state.swipes.length - 1];
    if (!last) return;
    const artist = lookup[last.artistId];
    if (!artist) return;
    setState((s) => ({
      ...s,
      swipes: s.swipes.slice(0, -1),
      taste: unbumpTaste(s.taste, artist, last.verdict),
    }));
    setQueue((prev) => [last.artistId, ...prev.filter((id) => id !== last.artistId)]);
    notify(`Undid ${last.verdict === "save" ? "keep" : "pass"} on ${artist.name}`);
  };

  const handleFilter = (next: GenreId | "all") => {
    setFilter(next);
    if (source === "local") {
      setQueue(buildLocalQueue(localArtistList, seen, next));
      return;
    }
    setQueue((prev) => {
      const keep = prev.filter(
        (id) => next === "all" || lookup[id]?.genres.some((g) => g.id === next),
      );
      return topUp(keep, { exclude: seen, filter: next, taste: state.taste, min: 4, strict: next !== "all" });
    });
  };

  const handleSourceChange = (next: Source) => {
    if (next === "local" && tracks.length === 0) {
      notify("Your library is empty — add a song first");
      setTab("library");
      return;
    }
    if (next === source) {
      if (next === "local") setTab("discover");
      return;
    }
    setSource(next);
    setFilter("all");
    getEngine().stop();
    getLocalPlayer().stop();
    setQueue(
      next === "local"
        ? buildLocalQueue(localArtistList, seen, "all")
        : topUp([], { exclude: seen, filter: "all", taste: state.taste, min: 5 }),
    );
    notify(next === "local" ? "Swiping your own library" : "Back to the long tail");
  };

  const handleToggleAutoplay = () => {
    const next = !state.autoplay;
    setState((s) => ({ ...s, autoplay: next }));
    if (!next) {
      getEngine().stop();
      getLocalPlayer().stop();
      notify("Previews off");
      return;
    }
    void getEngine().unlock();
    setAudioReady(true);
    notify("Previews on — each card plays itself");
  };

  const handlePlayToggle = (artist: Artist) => {
    void getEngine().unlock();
    setAudioReady(true);
    if (artist.isLocal && artist.localId) {
      const track = tracks.find((t) => t.id === artist.localId);
      if (!track) {
        notify("That file is no longer on this device");
        return;
      }
      getEngine().stop();
      getLocalPlayer().toggle(artist.id, track.blob);
      return;
    }
    getLocalPlayer().stop();
    getEngine().toggle(artist.id, artist.sound);
  };

  const handleResetDeck = () => {
    setState((s) => ({ ...s, swipes: [], seenCoach: true }));
    setFilter("all");
    setQueue(
      source === "local"
        ? buildLocalQueue(localArtistList, new Set(), "all")
        : topUp([], { exclude: new Set(), filter: "all", taste: state.taste, min: 5 }),
    );
    notify("Deck reset. Your taste profile stayed.");
  };

  const handlePullDrop = (drop: Drop) => {
    const fresh = drop.artistIds.filter((id) => !seen.has(id));
    if (fresh.length === 0) {
      notify(`You have already heard every artist in ${drop.title}`);
      return;
    }
    setSource("catalog");
    setQueue((prev) => [...new Set([...fresh, ...prev.filter((id) => !id.startsWith("local:"))])].slice(0, 8));
    setBanner({ title: `${drop.title}, pulled into your deck`, note: `${drop.curator} · ${fresh.length} new artists` });
    setTab("discover");
    notify(`Loading ${fresh.length} artists from ${drop.title}`);
  };

  const handleOnboardComplete = (picked: GenreId[]) => {
    const nextTaste: Taste = { ...state.taste };
    for (const id of picked) nextTaste[id] = (nextTaste[id] ?? 0) + 2.4;
    setState((s) => ({ ...s, onboarded: true, taste: nextTaste }));
    setQueue(topUp([], { exclude: seen, filter: "all", taste: nextTaste, min: 5 }));
  };

  const handleRemoveFind = (artistId: string) => {
    const artist = lookup[artistId];
    setState((s) => ({
      ...s,
      swipes: s.swipes.filter((sw) => !(sw.artistId === artistId && sw.verdict === "save")),
      taste: artist ? unbumpTaste(s.taste, artist, "save") : s.taste,
    }));
    notify(`${artist?.name ?? "Artist"} removed from Finds`);
  };

  const handleClearAll = () => {
    setState({ ...DEFAULT_STATE, onboarded: true });
    setSource("catalog");
    setQueue(topUp([], { exclude: new Set(), filter: "all", taste: {}, min: 5 }));
    setRecapOpen(false);
    notify("Everything reset. Your imported songs were left alone.");
  };

  // ---- local library -------------------------------------------------------
  const handleImport = async (files: File[]) => {
    if (files.length === 0 || importing) return;
    setImporting(true);
    setImportProgress({ done: 0, total: files.length });
    try {
      await requestPersistence();
      const added = await addFiles(files, (done, total) => setImportProgress({ done, total }));
      if (added.length === 0) {
        notify("No playable audio found in that selection");
        return;
      }
      const nextTracks = [...tracks, ...added];
      setTracks(nextTracks);
      const nextLocal = localArtists(nextTracks);
      setQueue((prev) => {
        if (source !== "local") return prev;
        const fresh = added.map((t) => artistIdForTrack(t.id)).filter((id) => !seen.has(id));
        return [...prev, ...fresh];
      });
      setStorage(await storageInfo());
      notify(`${added.length} song${added.length === 1 ? "" : "s"} stored on this device`);
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      notify(name === "QuotaExceededError" ? "Not enough space for those files" : "Could not store those files");
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleDeleteTrack = async (id: string) => {
    const removed = tracks.find((t) => t.id === id);
    try {
      await deleteTrack(id);
    } catch {
      /* the UI should still forget it */
    }
    const artistId = artistIdForTrack(id);
    setTracks((prev) => prev.filter((t) => t.id !== id));
    setQueue((prev) => prev.filter((qid) => qid !== artistId));
    setState((s) => ({ ...s, swipes: s.swipes.filter((sw) => sw.artistId !== artistId) }));
    if (playingId === artistId) getLocalPlayer().stop();
    setStorage(await storageInfo());
    notify(`${removed?.title ?? "Song"} removed from this device`);
  };

  const handleAddDemo = async () => {
    // Rendered locally as a real WAV, then stored through the normal import path.
    const artist = ARTISTS[tracks.length % ARTISTS.length];
    const blob = renderDemoTrack(artist);
    const file = new File([blob], `${artist.name} - Demo Sketch.wav`, { type: "audio/wav" });
    await handleImport([file]);
  };

  const handleLibraryPlay = (track: LocalTrack) => {
    handlePlayToggle(lookup[artistIdForTrack(track.id)] ?? localTrackToArtist(track));
  };

  // ---- render --------------------------------------------------------------
  if (!hydrated) {
    return (
      <div className="boot">
        <div className="boot-mark">
          <span />
          <span />
          <span />
        </div>
        <p>Waking up your seed…</p>
      </div>
    );
  }

  const showOnboarding = !state.onboarded;
  const localMode = source === "local";

  return (
    <div className="app-shell">
      <Sidebar
        tab={tab}
        onTab={setTab}
        finds={savedArtists.length}
        library={tracks.length}
        taste={state.taste}
        onRecap={() => setRecapOpen(true)}
        inRoom={state.joinedRoom}
      />

      <main className="stage">
        <div className="mobile-head">
          <span className="brand brand--sm">
            <span className="brand-mark">
              <span />
              <span />
              <span />
            </span>
            <span className="brand-word">
              sync<span>beat</span>
            </span>
          </span>
          <button type="button" className="icon-btn" onClick={() => setRecapOpen(true)} aria-label="Open recap">
            <IconChart size={17} />
          </button>
        </div>

        {tab === "discover" && (
          <DiscoverView
            queue={queue}
            artists={lookup}
            taste={state.taste}
            savedArtists={savedArtists}
            filter={filter}
            onFilterChange={handleFilter}
            onVerdict={handleVerdict}
            onUndo={handleUndo}
            canUndo={state.swipes.length > 0}
            seenCount={state.swipes.length}
            total={localMode ? tracks.length : ARTISTS.length}
            playingId={playingId}
            onPlayToggle={handlePlayToggle}
            autoplay={state.autoplay}
            onToggleAutoplay={handleToggleAutoplay}
            source={source}
            onSourceChange={handleSourceChange}
            libraryCount={tracks.length}
            onOpenLibrary={() => setTab("library")}
            banner={banner}
            onClearBanner={() => setBanner(null)}
            onResetDeck={handleResetDeck}
            coachVisible={!state.seenCoach}
            onDismissCoach={() => setState((s) => ({ ...s, seenCoach: true }))}
            onOpenRecap={() => setRecapOpen(true)}
          />
        )}

        {tab === "finds" && (
          <FindsView
            savedArtists={savedArtists}
            taste={state.taste}
            playingId={playingId}
            onPlayToggle={handlePlayToggle}
            onRemove={handleRemoveFind}
            onDiscover={() => setTab("discover")}
            onDrops={() => setTab("drops")}
            onShare={() => {
              const names = savedArtists.slice(0, 6).map((a) => a.name).join(", ");
              const text = `My SyncBeat finds: ${names || "nothing yet"}`;
              try {
                void navigator.clipboard?.writeText(text).then(
                  () => notify("Finds copied to clipboard"),
                  () => notify(text),
                );
              } catch {
                notify(text);
              }
            }}
          />
        )}

        {tab === "library" && (
          <LibraryView
            tracks={tracks}
            importing={importing}
            progress={importProgress}
            storage={storage}
            playingId={playingId}
            deckIsLocal={localMode}
            onImport={handleImport}
            onDelete={handleDeleteTrack}
            onPlay={handleLibraryPlay}
            onUseInDeck={() => {
              handleSourceChange("local");
              setTab("discover");
            }}
            onDiscover={() => {
              handleSourceChange("catalog");
              setTab("discover");
            }}
            onAddDemo={handleAddDemo}
          />
        )}

        {tab === "drops" && (
          <DropsView
            playingId={playingId}
            onPlayToggle={handlePlayToggle}
            onPull={handlePullDrop}
            savedIds={savedIds}
          />
        )}

        {tab === "room" && (
          <RoomView
            joined={state.joinedRoom}
            onJoin={() => {
              setState((s) => ({ ...s, joinedRoom: true }));
              notify(`Joined Late Night Rotation with ${FRIENDS.map((f) => f.name.split(" ")[0]).join(", ")}`);
            }}
            onLeave={() => {
              getEngine().stop();
              getLocalPlayer().stop();
              setState((s) => ({ ...s, joinedRoom: false }));
            }}
            savedIds={savedIds}
            savedArtists={savedArtists}
            playingId={playingId}
            onPlayToggle={handlePlayToggle}
            onDiscover={() => setTab("discover")}
          />
        )}
      </main>

      <RightRail
        taste={state.taste}
        finds={savedArtists.length}
        passes={passes}
        savedIds={savedIds}
        inRoom={state.joinedRoom}
        onOpenRoom={() => setTab("room")}
        onOpenDrops={() => setTab("drops")}
      />

      <BottomNav tab={tab} onTab={setTab} finds={savedArtists.length} library={tracks.length} inRoom={state.joinedRoom} />

      {toast && (
        <div className="toast" key={toast.id} role="status">
          <IconSparkle size={14} />
          <span>{toast.text}</span>
          <button type="button" className="toast-undo" onClick={handleUndo}>
            Undo
          </button>
        </div>
      )}

      {showOnboarding && (
        <Onboarding
          taste={state.taste}
          onComplete={handleOnboardComplete}
          onSkip={() => setState((s) => ({ ...s, onboarded: true }))}
        />
      )}

      {recapOpen && (
        <RecapModal
          state={state}
          savedArtists={savedArtists}
          savedIds={savedIds}
          onClose={() => setRecapOpen(false)}
          onDiscover={() => {
            setRecapOpen(false);
            setTab("discover");
          }}
          onClearAll={handleClearAll}
        />
      )}
    </div>
  );
}
