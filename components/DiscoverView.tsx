"use client";

import { useEffect, useRef, useState } from "react";
import { GENRES, GENRE_BY_ID } from "@/lib/data";
import { getEngine } from "@/lib/audio";
import { getLocalPlayer } from "@/lib/localPlayer";
import { affinity, dominantGenre, matchReason, type Taste } from "@/lib/taste";
import type { Artist, GenreId } from "@/lib/types";
import { ArtistCard } from "./ArtistCard";
import {
  IconChart,
  IconDisc,
  IconFolder,
  IconHeart,
  IconMute,
  IconPause,
  IconPlay,
  IconRadio,
  IconSparkle,
  IconUndo,
  IconVolume,
  IconX,
} from "./Icons";

export type DeckSource = "catalog" | "local";

interface Props {
  queue: string[];
  artists: Record<string, Artist>;
  taste: Taste;
  savedArtists: Artist[];
  filter: GenreId | "all";
  onFilterChange: (filter: GenreId | "all") => void;
  onVerdict: (verdict: "save" | "skip") => void;
  onUndo: () => void;
  canUndo: boolean;
  seenCount: number;
  total: number;
  playingId: string | null;
  onPlayToggle: (artist: Artist) => void;
  autoplay: boolean;
  onToggleAutoplay: () => void;
  source: DeckSource;
  onSourceChange: (source: DeckSource) => void;
  libraryCount: number;
  onOpenLibrary: () => void;
  banner: { title: string; note: string } | null;
  onClearBanner: () => void;
  onResetDeck: () => void;
  coachVisible: boolean;
  onDismissCoach: () => void;
  onOpenRecap: () => void;
}

const THRESHOLD = 104;

export function DiscoverView(props: Props) {
  const {
    queue,
    artists,
    taste,
    savedArtists,
    filter,
    onFilterChange,
    onVerdict,
    onUndo,
    canUndo,
    seenCount,
    total,
    playingId,
    onPlayToggle,
    autoplay,
    onToggleAutoplay,
    source,
    onSourceChange,
    libraryCount,
    onOpenLibrary,
    banner,
    onClearBanner,
    onResetDeck,
    coachVisible,
    onDismissCoach,
    onOpenRecap,
  } = props;

  const top = queue[0] ? artists[queue[0]] : undefined;
  const behind = queue[1] ? artists[queue[1]] : undefined;

  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [fly, setFly] = useState<"save" | "skip" | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const commit = (verdict: "save" | "skip") => {
    if (busy.current || !top) return;
    busy.current = true;
    setFly(verdict);
    setDrag({ x: verdict === "save" ? THRESHOLD : -THRESHOLD, y: 0, active: false });
    getEngine().stop();
    getLocalPlayer().stop();
    onDismissCoach();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      onVerdict(verdict);
      setFly(null);
      setDrag({ x: 0, y: 0, active: false });
      busy.current = false;
    }, 260);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".overlay")) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        commit("skip");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        commit("save");
      } else if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        onUndo();
      } else if (e.code === "Space" && top) {
        e.preventDefault();
        onPlayToggle(top);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busy.current) return;
    if ((e.target as HTMLElement).closest("button")) return;
    start.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ x: 0, y: 0, active: true });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y, active: true });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    start.current = null;
    if (dx > THRESHOLD) commit("save");
    else if (dx < -THRESHOLD) commit("skip");
    else setDrag({ x: 0, y: 0, active: false });
  };

  const dominant = dominantGenre(taste);
  const match = top ? affinity(top, taste) : 0;
  const reason = top
    ? top.isLocal
      ? "From your device · plays offline"
      : matchReason(top, taste, savedArtists)
    : "";

  const localMode = source === "local";
  const nothingImported = localMode && libraryCount === 0;

  return (
    <section className="view view--discover">
      <header className="view-head">
        <div>
          <span className="eyebrow">
            <IconRadio size={13} /> {localMode ? "Your library" : "For you"} <span className="sep">·</span>{" "}
            {localMode
              ? `${libraryCount} song${libraryCount === 1 ? "" : "s"} on device`
              : dominant
                ? `${GENRE_BY_ID[dominant].label} lean`
                : "still listening"}
          </span>
          <h1 className="view-title">{localMode ? "Your own rotation" : "Today’s seed"}</h1>
          <p className="view-sub">
            {localMode ? `${queue.length} queued` : `${seenCount} of ${total} heard`}
            {!localMode && (
              <>
                <span className="sep">·</span>
                {queue.length > 0 ? `${queue.length} queued` : "deck finished"}
              </>
            )}
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="ghost-btn ghost-btn--icon"
            onClick={onToggleAutoplay}
            aria-pressed={autoplay}
            aria-label={autoplay ? "Turn preview autoplay off" : "Turn preview autoplay on"}
            title={autoplay ? "Previews on" : "Previews off"}
          >
            {autoplay ? <IconVolume size={15} /> : <IconMute size={15} />}
          </button>
          <button type="button" className="ghost-btn" onClick={onOpenRecap}>
            <IconChart size={15} /> <span className="ghost-btn-label">Recap</span>
          </button>
        </div>
      </header>

      <div className="source-switch" role="group" aria-label="Choose the deck source">
        <button
          type="button"
          className={`source-option ${!localMode ? "is-active" : ""}`}
          onClick={() => onSourceChange("catalog")}
          aria-pressed={!localMode}
        >
          <IconSparkle size={13} /> Long tail
        </button>
        <button
          type="button"
          className={`source-option ${localMode ? "is-active" : ""}`}
          onClick={() => onSourceChange("local")}
          aria-pressed={localMode}
        >
          <IconFolder size={13} /> My library
          {libraryCount > 0 && <em>{libraryCount}</em>}
        </button>
      </div>

      <div className="filter-row" role="tablist" aria-label="Filter the deck by genre">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          className={`filter-chip ${filter === "all" ? "is-active" : ""}`}
          onClick={() => onFilterChange("all")}
        >
          All
        </button>
        {GENRES.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={filter === g.id}
            className={`filter-chip ${filter === g.id ? "is-active" : ""}`}
            style={filter === g.id ? { borderColor: `${g.color}88`, color: g.color } : undefined}
            onClick={() => onFilterChange(filter === g.id ? "all" : g.id)}
          >
            {g.short}
          </button>
        ))}
      </div>

      {banner && (
        <div className="deck-banner">
          <IconSparkle size={14} />
          <div>
            <strong>{banner.title}</strong>
            <span>{banner.note}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClearBanner} aria-label="Clear drop">
            <IconX size={14} />
          </button>
        </div>
      )}

      <div className="deck">
        {top ? (
          <>
            <div className="deck-stage">
              {behind && (
                <div className="deck-behind" aria-hidden="true">
                  <ArtistCard
                    artist={behind}
                    reason=""
                    match={0.6}
                    playing={false}
                    onPlayToggle={() => {}}
                    interactive={false}
                    compactMode
                  />
                </div>
              )}
              <div
                className={`deck-top ${drag.active ? "is-dragging" : ""}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{ cursor: drag.active ? "grabbing" : "grab" }}
              >
                <ArtistCard
                  artist={top}
                  reason={reason}
                  match={match}
                  playing={playingId === top.id}
                  onPlayToggle={() => onPlayToggle(top)}
                  dragX={drag.x}
                  dragY={drag.y}
                  fly={fly}
                />
              </div>
            </div>

            <div className="deck-controls">
              <button
                type="button"
                className="round-btn round-btn--sm"
                onClick={onUndo}
                disabled={!canUndo}
                aria-label="Undo last swipe"
              >
                <IconUndo size={17} />
              </button>
              <button
                type="button"
                className="round-btn round-btn--skip"
                onClick={() => commit("skip")}
                aria-label="Pass on this artist"
              >
                <IconX size={24} />
              </button>
              <button
                type="button"
                className="round-btn round-btn--play"
                onClick={() => onPlayToggle(top)}
                aria-label={playingId === top.id ? "Pause preview" : "Play preview"}
              >
                {playingId === top.id ? <IconPause size={20} /> : <IconPlay size={20} />}
              </button>
              <button
                type="button"
                className="round-btn round-btn--save"
                onClick={() => commit("save")}
                aria-label="Keep this artist"
              >
                <IconHeart size={24} />
              </button>
              <button
                type="button"
                className="round-btn round-btn--sm"
                onClick={onResetDeck}
                aria-label="Restart the deck"
              >
                <IconDisc size={17} />
              </button>
            </div>

            <p className="deck-hint">
              <span>Drag the card</span>
              <kbd>←</kbd> pass <kbd>→</kbd> keep <kbd>space</kbd> preview <kbd>z</kbd> undo
            </p>

            {coachVisible && (
              <div className="coach">
                <IconSparkle size={14} />
                <span>
                  {localMode
                    ? "Swipe right to keep a song in Finds. Files never leave this device."
                    : "Swipe right to plant an artist in your Finds. Left passes."}
                </span>
                <button type="button" onClick={onDismissCoach}>
                  Got it
                </button>
              </div>
            )}
          </>
        ) : nothingImported ? (
          <div className="deck-empty">
            <div className="deck-empty-art">
              <IconFolder size={34} />
            </div>
            <h2>Nothing on this device yet</h2>
            <p>
              Add songs from your device and they become deck cards — stored in the browser, playable with the
              network off, and never uploaded anywhere.
            </p>
            <div className="deck-empty-actions">
              <button type="button" className="primary-btn" onClick={onOpenLibrary}>
                <IconFolder size={16} /> Add songs
              </button>
              <button type="button" className="ghost-btn" onClick={() => onSourceChange("catalog")}>
                <IconSparkle size={15} /> Back to the long tail
              </button>
            </div>
          </div>
        ) : filter !== "all" && !localMode ? (
          <div className="deck-empty">
            <div className="deck-empty-art">
              <IconDisc size={38} />
            </div>
            <h2>Nothing left in {GENRE_BY_ID[filter].short}</h2>
            <p>
              You have heard every unheard artist in this lane. Widen the net and SyncBeat will keep pulling from
              the rest of the long tail.
            </p>
            <div className="deck-empty-actions">
              <button type="button" className="primary-btn" onClick={() => onFilterChange("all")}>
                <IconSparkle size={15} /> Show every genre
              </button>
              <button type="button" className="ghost-btn" onClick={onOpenRecap}>
                <IconChart size={15} /> Open recap
              </button>
            </div>
          </div>
        ) : (
          <div className="deck-empty">
            <div className="deck-empty-art">
              <IconDisc size={38} />
            </div>
            <h2>{localMode ? "You have been through your library" : "That’s the whole catalog"}</h2>
            <p>
              {localMode
                ? "Every song on this device has had a swipe. Add more files, or reset the deck to run through them again."
                : `You have heard all ${total} artists in this build. Your Finds and your taste profile are saved — reset the deck to run it again with what SyncBeat now knows about you.`}
            </p>
            <div className="deck-empty-actions">
              <button type="button" className="primary-btn" onClick={onResetDeck}>
                <IconUndo size={16} /> Reset deck
              </button>
              {localMode ? (
                <button type="button" className="ghost-btn" onClick={onOpenLibrary}>
                  <IconFolder size={15} /> Manage library
                </button>
              ) : (
                <button type="button" className="ghost-btn" onClick={onOpenRecap}>
                  <IconChart size={15} /> Open recap
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
