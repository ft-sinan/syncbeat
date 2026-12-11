import { ARTIST_BY_ID, DROPS, GENRE_BY_ID } from "@/lib/data";
import type { Artist, Drop } from "@/lib/types";
import { Artwork } from "./Artwork";
import { IconArrowRight, IconCheck, IconLayers, IconPause, IconPlay, IconSparkle } from "./Icons";

export function DropsView({
  playingId,
  onPlayToggle,
  onPull,
  savedIds,
}: {
  playingId: string | null;
  onPlayToggle: (artist: Artist) => void;
  onPull: (drop: Drop) => void;
  savedIds: string[];
}) {
  return (
    <section className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">
            <IconLayers size={13} /> Drops <span className="sep">·</span> playlists from people, not algorithms
          </span>
          <h1 className="view-title">Borrow an ear</h1>
          <p className="view-sub">Pull a drop and the deck re-seeds around someone else&rsquo;s taste.</p>
        </div>
      </header>

      <div className="drop-grid">
        {DROPS.map((drop) => {
          const owned = drop.artistIds.filter((id) => savedIds.includes(id)).length;
          const trackArtists = drop.artistIds.map((id) => ARTIST_BY_ID[id]).filter(Boolean).slice(0, 4);
          return (
            <article className="drop-card" key={drop.id}>
              <div
                className="drop-cover"
                style={{
                  background: `radial-gradient(120% 140% at 12% 8%, ${drop.tint[0]} 0%, ${drop.tint[1]} 72%)`,
                }}
              >
                <span className="drop-kicker">
                  <IconSparkle size={12} /> Drop · {drop.saves.toLocaleString()} saves
                </span>
                <h2>{drop.title}</h2>
                <span className="drop-curator">
                  {drop.curator} <em>{drop.curatorHandle}</em>
                </span>
                <span className="drop-glyphs" aria-hidden="true">
                  {trackArtists.slice(0, 3).map((a, i) => (
                    <span key={a.id} style={{ transform: `rotate(${-8 + i * 7}deg) translateX(${i * 18}px)` }}>
                      <Artwork artist={a} variant="thumb" />
                    </span>
                  ))}
                </span>
              </div>

              <p className="drop-note">&ldquo;{drop.note}&rdquo;</p>

              <ul className="drop-tracks">
                {trackArtists.map((artist, i) => {
                  const primary = artist.genres[0] ? GENRE_BY_ID[artist.genres[0].id] : null;
                  const playing = playingId === artist.id;
                  return (
                    <li key={artist.id}>
                      <span className="track-index">{String(i + 1).padStart(2, "0")}</span>
                      <span className="track-name">
                        <strong>{artist.name}</strong>
                        <em style={{ color: primary?.color }}>{primary?.label ?? "Artist"}</em>
                      </span>
                      <button
                        type="button"
                        className={`track-play ${playing ? "is-playing" : ""}`}
                        onClick={() => onPlayToggle(artist)}
                        aria-label={playing ? `Pause ${artist.name}` : `Play ${artist.name}`}
                      >
                        {playing ? <IconPause size={13} /> : <IconPlay size={13} />}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="drop-actions">
                <button type="button" className="primary-btn primary-btn--sm" onClick={() => onPull(drop)}>
                  Pull into deck <IconArrowRight size={15} />
                </button>
                {owned > 0 ? (
                  <span className="drop-owned">
                    <IconCheck size={13} /> {owned} already in Finds
                  </span>
                ) : (
                  <span className="drop-owned drop-owned--muted">{drop.artistIds.length} artists</span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
