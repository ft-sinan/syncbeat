import type { CSSProperties } from "react";
import { GENRE_BY_ID } from "@/lib/data";
import { compact } from "@/lib/format";
import type { Artist } from "@/lib/types";
import { Artwork } from "./Artwork";
import { IconFolder, IconPause, IconPlay, IconSparkle } from "./Icons";

export interface ArtistCardProps {
  artist: Artist;
  reason: string;
  match: number;
  playing: boolean;
  onPlayToggle: () => void;
  dragX?: number;
  dragY?: number;
  fly?: "save" | "skip" | null;
  interactive?: boolean;
  compactMode?: boolean;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function ArtistCard({
  artist,
  reason,
  match,
  playing,
  onPlayToggle,
  dragX = 0,
  dragY = 0,
  fly = null,
  interactive = true,
  compactMode = false,
}: ArtistCardProps) {
  const saveOpacity = fly === "save" ? 1 : clamp01(dragX / 110);
  const skipOpacity = fly === "skip" ? 1 : clamp01(-dragX / 110);
  const rotate = dragX * 0.035;
  const transform = fly
    ? `translate3d(${fly === "save" ? 720 : -720}px, ${dragY * 0.4}px, 0) rotate(${fly === "save" ? 18 : -18}deg)`
    : `translate3d(${dragX}px, ${dragY * 0.55}px, 0) rotate(${rotate}deg)`;

  const style = {
    transform,
    transition: dragX === 0 && !fly ? "transform 420ms cubic-bezier(.22,1,.32,1)" : fly ? "transform 300ms cubic-bezier(.4,0,.6,1), opacity 300ms ease" : "none",
    opacity: fly ? 0.4 : 1,
  } as CSSProperties;

  const primary = artist.genres[0] ? GENRE_BY_ID[artist.genres[0].id] : null;
  const isLocal = Boolean(artist.isLocal);
  const isNew = !isLocal && new Date().getFullYear() - artist.since <= 2;

  return (
    <article
      className={`card ${compactMode ? "card--compact" : ""}`}
      style={style}
      aria-label={`${artist.name}, ${isLocal ? "local file" : primary?.label ?? "artist"}`}
    >
      <Artwork artist={artist} className="card-art" />
      <div className="card-scrim" />

      <header className="card-top">
        <div className="chip-row">
          {primary && (
            <span className="chip chip--genre" style={{ borderColor: `${primary.color}55` }}>
              <i style={{ background: primary.color }} />
              {primary.label}
            </span>
          )}
          {isNew && <span className="chip chip--new">New</span>}
          {isLocal && (
            <span className="chip chip--local">
              <IconFolder size={11} /> On device
            </span>
          )}
        </div>
        {interactive && (
          <button
            type="button"
            className={`play-dot ${playing ? "is-playing" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onPlayToggle();
            }}
            aria-label={playing ? `Pause preview of ${artist.name}` : `Play preview of ${artist.name}`}
          >
            {playing ? <IconPause size={16} /> : <IconPlay size={16} />}
            <span className="play-dot-ring" />
          </button>
        )}
      </header>

      {playing && (
        <div className="card-eq" aria-hidden="true">
          {Array.from({ length: 5 }).map((_, i) => (
            <span key={i} style={{ animationDelay: `${i * 90}ms`, animationDuration: `${700 + i * 110}ms` }} />
          ))}
          <em>Preview</em>
        </div>
      )}

      <div className="card-info">
        <span className="card-reason">
          <IconSparkle size={12} />
          {reason}
        </span>
        <h2 className="card-name">{artist.name}</h2>
        <p className="card-meta">
          {isLocal ? (
            <>
              Local file <span className="dot" /> {artist.vibes[0]}
            </>
          ) : (
            <>
              {artist.city}, {artist.country} <span className="dot" /> since {artist.since}
            </>
          )}
        </p>
        <p className="card-tag">{artist.tagline}</p>
        <div className="card-vibes">
          {artist.vibes.map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div className="card-foot">
          {isLocal ? (
            <span className="card-listeners">
              {artist.vibes[1]} <span className="dot" /> {artist.vibes[2]}
            </span>
          ) : (
            <span className="card-listeners">{compact(artist.followers)} following</span>
          )}
          {isLocal ? (
            <span className="card-match card-match--local">Plays offline</span>
          ) : (
            <span className="card-match">
              <span className="match-track">
                <i style={{ width: `${Math.round(match * 100)}%` }} />
              </span>
              <b>{Math.round(match * 100)}%</b> match
            </span>
          )}
        </div>
      </div>

      <div className="stamp stamp--save" style={{ opacity: saveOpacity }}>
        Keep
      </div>
      <div className="stamp stamp--skip" style={{ opacity: skipOpacity }}>
        Pass
      </div>
    </article>
  );
}
