"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ARTIST_BY_ID, ARTISTS, FRIENDS } from "@/lib/data";
import { getEngine } from "@/lib/audio";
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
import { IconChart, IconSparkle } from "./Icons";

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
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- boot: hydrate from localStorage -------------------------------------
  useEffect(() => {
    const loaded = loadState();
    setState(loaded);
    const seen = new Set(loaded.swipes.map((s) => s.artistId));
    setQueue(topUp([], { exclude: seen, filter: "all", taste: loaded.taste, min: 5 }));
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveState(state);
  }, [state, hydrated]);

  // ---- audio wiring --------------------------------------------------------
  useEffect(() => {
    const engine = getEngine();
    const unsub = engine.subscribe(setPlayingId);
    return () => {
      unsub();
      engine.stop();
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

  // Do not leave a card preview running on other tabs.
  useEffect(() => {
    if (tab !== "discover") getEngine().stop();
  }, [tab]);

  const notify = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // ---- derived -------------------------------------------------------------
  const savedArtists = useMemo(
    () =>
      state.swipes
        .filter((s) => s.verdict === "save")
        .map((s) => ARTIST_BY_ID[s.artistId])
        .filter(Boolean)
        .reverse(),
    [state.swipes],
  );
  const savedIds = useMemo(() => savedArtists.map((a) => a.id), [savedArtists]);
  const seen = useMemo(() => new Set(state.swipes.map((s) => s.artistId)), [state.swipes]);
  const passes = state.swipes.filter((s) => s.verdict === "skip").length;

  // ---- actions -------------------------------------------------------------
  const handleVerdict = (verdict: "save" | "skip") => {
    const id = queue[0];
    const artist = ARTIST_BY_ID[id];
    if (!artist) return;
    const nextSwipes: Swipe[] = [...state.swipes, { artistId: id, verdict, at: Date.now() }];
    const nextTaste = bumpTaste(state.taste, artist, verdict);
    const nextSeen = new Set(nextSwipes.map((s) => s.artistId));
    setState((s) => ({ ...s, swipes: nextSwipes, taste: nextTaste, seenCoach: true }));
    setQueue((prev) =>
      topUp(prev.slice(1), { exclude: nextSeen, filter, taste: nextTaste, min: 4, strict: filter !== "all" }),
    );
    notify(verdict === "save" ? `${artist.name} planted in your Finds` : `Passed on ${artist.name}`);
  };

  const handleUndo = () => {
    const last = state.swipes[state.swipes.length - 1];
    if (!last) return;
    const artist = ARTIST_BY_ID[last.artistId];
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
    setQueue((prev) => {
      const keep = prev.filter(
        (id) => next === "all" || ARTIST_BY_ID[id]?.genres.some((g) => g.id === next),
      );
      return topUp(keep, { exclude: seen, filter: next, taste: state.taste, min: 4, strict: next !== "all" });
    });
  };

  const handleToggleAutoplay = () => {
    const next = !state.autoplay;
    setState((s) => ({ ...s, autoplay: next }));
    if (!next) getEngine().stop();
    else {
      void getEngine().unlock();
      setAudioReady(true);
      const id = queue[0];
      const artist = id ? ARTIST_BY_ID[id] : null;
      if (artist) void getEngine().play(artist.id, artist.sound);
    }
    notify(next ? "Previews on — each card plays itself" : "Previews off");
  };

  const handlePlayToggle = (artist: Artist) => {
    void getEngine().unlock();
    setAudioReady(true);
    getEngine().toggle(artist.id, artist.sound);
  };

  const handleResetDeck = () => {
    setState((s) => ({ ...s, swipes: [], seenCoach: true }));
    setFilter("all");
    setQueue(topUp([], { exclude: new Set(), filter: "all", taste: state.taste, min: 5 }));
    notify("Deck reset. Your taste profile stayed.");
  };

  const handlePullDrop = (drop: Drop) => {
    const fresh = drop.artistIds.filter((id) => !seen.has(id));
    if (fresh.length === 0) {
      notify(`You have already heard every artist in ${drop.title}`);
      return;
    }
    setQueue((prev) => [...new Set([...fresh, ...prev])].slice(0, 8));
    setBanner({ title: `${drop.title}, pulled into your deck`, note: `${drop.curator} · ${fresh.length} new artists` });
    setTab("discover");
    notify(`Loading ${fresh.length} artists from ${drop.title}`);
  };

  const handleOnboardComplete = (picked: GenreId[]) => {
    const nextTaste: Taste = { ...state.taste };
    for (const id of picked) nextTaste[id] = (nextTaste[id] ?? 0) + 2.4;
    setState((s) => ({ ...s, onboarded: true, taste: nextTaste }));
    // Rebuild (not top up) so the picks actually reorder the very first deck
    // instead of leaving the boot-time queue in place.
    setQueue(topUp([], { exclude: seen, filter: "all", taste: nextTaste, min: 5 }));
  };

  const handleRemoveFind = (artistId: string) => {
    const artist = ARTIST_BY_ID[artistId];
    setState((s) => ({
      ...s,
      swipes: s.swipes.filter((sw) => !(sw.artistId === artistId && sw.verdict === "save")),
      taste: artist ? unbumpTaste(s.taste, artist, "save") : s.taste,
    }));
    notify(`${artist?.name ?? "Artist"} removed from Finds`);
  };

  const handleClearAll = () => {
    setState({ ...DEFAULT_STATE, onboarded: true });
    setQueue(topUp([], { exclude: new Set(), filter: "all", taste: {}, min: 5 }));
    setRecapOpen(false);
    notify("Everything reset. Fresh seed.");
  };

  const openRoom = () => setTab("room");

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

  return (
    <div className="app-shell">
      <Sidebar tab={tab} onTab={setTab} finds={savedArtists.length} taste={state.taste} onRecap={() => setRecapOpen(true)} inRoom={state.joinedRoom} />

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
            taste={state.taste}
            savedArtists={savedArtists}
            filter={filter}
            onFilterChange={handleFilter}
            onVerdict={handleVerdict}
            onUndo={handleUndo}
            canUndo={state.swipes.length > 0}
            seenCount={state.swipes.length}
            total={ARTISTS.length}
            playingId={playingId}
            onPlayToggle={handlePlayToggle}
            autoplay={state.autoplay}
            onToggleAutoplay={handleToggleAutoplay}
            audioReady={audioReady}
            paused={showOnboarding}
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
        onOpenRoom={openRoom}
        onOpenDrops={() => setTab("drops")}
      />

      <BottomNav tab={tab} onTab={setTab} finds={savedArtists.length} inRoom={state.joinedRoom} />

      {toast && (
        <div className="toast" key={toast.id} role="status">
          <IconSparkle size={14} />
          <span>{toast.text}</span>
          <button type="button" className="toast-undo" onClick={handleUndo}>
            Undo
          </button>
        </div>
      )}

      {showOnboarding && <Onboarding taste={state.taste} onComplete={handleOnboardComplete} onSkip={() => setState((s) => ({ ...s, onboarded: true }))} />}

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
