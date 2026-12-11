"use client";

import { useState } from "react";
import { GENRES } from "@/lib/data";
import type { GenreId } from "@/lib/types";
import type { Taste } from "@/lib/taste";
import { IconArrowRight, IconCheck, IconDisc, IconSparkle } from "./Icons";

const MAX_PICKS = 3;

export function Onboarding({
  taste,
  onComplete,
  onSkip,
}: {
  taste: Taste;
  onComplete: (picked: GenreId[]) => void;
  onSkip: () => void;
}) {
  const [picked, setPicked] = useState<GenreId[]>([]);

  const toggle = (id: GenreId) => {
    setPicked((prev) => {
      if (prev.includes(id)) return prev.filter((p) => p !== id);
      if (prev.length >= MAX_PICKS) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const ready = picked.length > 0;
  const remaining = MAX_PICKS - picked.length;

  return (
    <div className="overlay overlay--onboard" role="dialog" aria-modal="true" aria-labelledby="onboard-title">
      <div className="onboard">
        <div className="onboard-intro">
          <span className="brand">
            <span className="brand-mark">
              <span />
              <span />
              <span />
            </span>
            <span className="brand-word">
              sync<span>beat</span>
            </span>
          </span>

          <div>
            <span className="eyebrow">
              <IconDisc size={13} /> A different way to find music
            </span>
            <h1 id="onboard-title">
              Start with what you
              <br />
              already <em>love</em>.
            </h1>
            <p>
              SyncBeat is a swipe-first artist feed built on the long tail — the people with 18k followers and one
              perfect single. Pick a few sounds and the deck tunes itself as you go.
            </p>
          </div>

          <ul className="onboard-points">
            <li>
              <IconSparkle size={14} />
              <span>
                <strong>Live previews.</strong> Every artist plays a real 15-second sketch, synthesized in your
                browser.
              </span>
            </li>
            <li>
              <IconSparkle size={14} />
              <span>
                <strong>Your taste, visible.</strong> Watch the profile shift with every keep and pass.
              </span>
            </li>
            <li>
              <IconSparkle size={14} />
              <span>
                <strong>Friends in the loop.</strong> Rooms, drops, and a Friday-style recap of what you found.
              </span>
            </li>
          </ul>

          <p className="onboard-note">
            {picked.length > 0
              ? `${picked.length} of ${MAX_PICKS} picked`
              : "Nothing locked in — you can start cold too."}
          </p>
        </div>

        <div className="onboard-picker">
          <div className="onboard-picker-head">
            <span className="panel-label">What pulls you in?</span>
            <span className="onboard-hint">{remaining > 0 ? `Pick ${remaining} more` : "Nice. That is a seed."}</span>
          </div>

          <div className="genre-grid">
            {GENRES.map((g) => {
              const active = picked.includes(g.id);
              const warmth = taste[g.id] ?? 0;
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`genre-card ${active ? "is-active" : ""}`}
                  style={active ? { borderColor: g.color, background: `${g.color}14` } : undefined}
                  onClick={() => toggle(g.id)}
                  aria-pressed={active}
                >
                  <span className="genre-card-top">
                    <i style={{ background: g.color }} />
                    <span className="genre-check">{active ? <IconCheck size={14} /> : null}</span>
                  </span>
                  <strong>{g.label}</strong>
                  <em>{g.blurb}</em>
                  {warmth > 0 && <span className="genre-warmth">already leaning in</span>}
                </button>
              );
            })}
          </div>

          <div className="onboard-actions">
            <button
              type="button"
              className="primary-btn primary-btn--lg"
              disabled={!ready}
              onClick={() => onComplete(picked)}
            >
              Build my seed <IconArrowRight size={17} />
            </button>
            <button type="button" className="ghost-btn" onClick={onSkip}>
              Skip — just start swiping
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
