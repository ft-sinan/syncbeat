"use client";

import { useEffect, useState } from "react";
import { GENRE_BY_ID } from "@/lib/data";
import { archetypeFor, tasteSlices } from "@/lib/taste";
import { bestSync } from "@/lib/social";
import type { PersistedState } from "@/lib/storage";
import type { Artist } from "@/lib/types";
import { Artwork } from "./Artwork";
import { IconArrowRight, IconChart, IconCheck, IconClose, IconDisc, IconShare, IconSparkle } from "./Icons";

export function RecapModal({
  state,
  savedArtists,
  savedIds,
  onClose,
  onDiscover,
  onClearAll,
}: {
  state: PersistedState;
  savedArtists: Artist[];
  savedIds: string[];
  onClose: () => void;
  onDiscover: () => void;
  onClearAll: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const passes = state.swipes.filter((s) => s.verdict === "skip").length;
  const archetype = archetypeFor(state.taste);
  const sync = bestSync(savedIds);
  const slices = tasteSlices(state.taste).filter((s) => s.value > 0.05).slice(0, 4);
  const max = slices[0]?.value ?? 1;
  const hasData = state.swipes.length > 0;

  const share = () => {
    const top = slices[0] ? GENRE_BY_ID[slices[0].id].label : "still undecided";
    const text = `My SyncBeat recap: ${savedArtists.length} finds, mostly ${top}${
      sync ? `, ${sync.pct}% in sync with ${sync.friend.name}` : ""
    }.`;
    try {
      void navigator.clipboard?.writeText(text).then(
        () => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2200);
        },
        () => setCopied(false),
      );
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Weekly recap">
      <button type="button" className="overlay-backdrop" onClick={onClose} aria-label="Close recap" />
      <div className="recap">
        <header className="recap-head">
          <span className="eyebrow">
            <IconChart size={13} /> Weekly recap
          </span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close recap">
            <IconClose size={16} />
          </button>
        </header>

        {hasData ? (
          <>
            <div className="recap-hero">
              <div>
                <span className="recap-kicker">You planted</span>
                <strong className="recap-big">{savedArtists.length}</strong>
                <span className="recap-kicker">artist{savedArtists.length === 1 ? "" : "s"} this week</span>
              </div>
              <div className="recap-archetype">
                <span className="panel-label">
                  <IconSparkle size={12} /> Your sound
                </span>
                <h3>{archetype.name}</h3>
                <p>{archetype.line}</p>
              </div>
            </div>

            <div className="recap-stats">
              <div className="stat">
                <strong>{state.swipes.length}</strong>
                <span>artists heard</span>
              </div>
              <div className="stat">
                <strong>{passes}</strong>
                <span>passed</span>
              </div>
              <div className="stat">
                <strong>{sync ? `${sync.pct}%` : "—"}</strong>
                <span>in sync{sync ? ` with ${sync.friend.name.split(" ")[0]}` : ""}</span>
              </div>
            </div>

            {slices.length > 0 && (
              <div className="recap-genres">
                {slices.map((s) => (
                  <div className="recap-genre" key={s.id}>
                    <span style={{ color: s.color }}>{s.label}</span>
                    <span className="recap-genre-track">
                      <i style={{ width: `${Math.max(8, (s.value / max) * 100)}%`, background: s.color }} />
                    </span>
                  </div>
                ))}
              </div>
            )}

            {savedArtists.length > 0 && (
              <div className="recap-finds">
                {savedArtists.slice(0, 6).map((a) => (
                  <span className="recap-find" key={a.id} title={a.name}>
                    <Artwork artist={a} variant="thumb" />
                    <em>{a.name}</em>
                  </span>
                ))}
              </div>
            )}

            <div className="recap-actions">
              <button type="button" className="primary-btn" onClick={share}>
                {copied ? <IconCheck size={16} /> : <IconShare size={16} />}
                {copied ? "Copied" : "Share recap"}
              </button>
              <button type="button" className="ghost-btn" onClick={onDiscover}>
                <IconDisc size={15} /> Keep swiping
              </button>
            </div>
          </>
        ) : (
          <div className="recap-empty">
            <h2>Nothing to recap yet</h2>
            <p>Swipe through a handful of artists and your recap will build itself — finds, top genres, and who you are in sync with.</p>
            <button type="button" className="primary-btn" onClick={onDiscover}>
              Find something <IconArrowRight size={16} />
            </button>
          </div>
        )}

        <footer className="recap-foot">
          {confirmReset ? (
            <span className="recap-confirm">
              Erase all finds and taste?{" "}
              <button type="button" onClick={onClearAll}>
                Yes, reset
              </button>
              <button type="button" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="recap-reset" onClick={() => setConfirmReset(true)}>
              Reset all data
            </button>
          )}
          <span>Stored on this device only</span>
        </footer>
      </div>
    </div>
  );
}
