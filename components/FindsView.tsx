import { allSync } from "@/lib/social";
import { GENRE_BY_ID } from "@/lib/data";
import type { Artist } from "@/lib/types";
import type { Taste } from "@/lib/taste";
import { Artwork } from "./Artwork";
import { TastePanel } from "./TastePanel";
import { IconArrowRight, IconClose, IconDisc, IconHeart, IconPause, IconPlay, IconShare, IconSparkle } from "./Icons";

export function FindsView({
  savedArtists,
  taste,
  playingId,
  onPlayToggle,
  onRemove,
  onDiscover,
  onDrops,
  onShare,
}: {
  savedArtists: Artist[];
  taste: Taste;
  playingId: string | null;
  onPlayToggle: (artist: Artist) => void;
  onRemove: (id: string) => void;
  onDiscover: () => void;
  onDrops: () => void;
  onShare: () => void;
}) {
  const synced = allSync(savedArtists.map((a) => a.id));

  return (
    <section className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">
            <IconHeart size={13} /> Finds <span className="sep">·</span> your collection
          </span>
          <h1 className="view-title">Planted</h1>
          <p className="view-sub">
            {savedArtists.length === 0
              ? "Nothing here yet"
              : `${savedArtists.length} artist${savedArtists.length === 1 ? "" : "s"} kept`}
            <span className="sep">·</span>
            yours to take anywhere
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="ghost-btn" onClick={onShare} disabled={savedArtists.length === 0}>
            <IconShare size={15} /> Share finds
          </button>
        </div>
      </header>

      <div className="finds-layout">
        <div className="finds-main">
          {savedArtists.length === 0 ? (
            <div className="empty-card">
              <div className="empty-art">
                <IconHeart size={30} />
              </div>
              <h2>Your collection is empty</h2>
              <p>
                Every artist you keep while swiping lands here — with their preview, their city, and the reason you
                kept them.
              </p>
              <button type="button" className="primary-btn" onClick={onDiscover}>
                Start swiping <IconArrowRight size={16} />
              </button>
            </div>
          ) : (
            <div className="finds-grid">
              {savedArtists.map((artist) => {
                const primary = artist.genres[0] ? GENRE_BY_ID[artist.genres[0].id] : null;
                const playing = playingId === artist.id;
                return (
                  <article className="find-tile" key={artist.id}>
                    <div className="find-tile-art">
                      <Artwork artist={artist} variant="thumb" />
                      <div className="find-tile-actions">
                        <button
                          type="button"
                          className="find-action find-action--play"
                          onClick={() => onPlayToggle(artist)}
                          aria-label={playing ? `Pause ${artist.name}` : `Play ${artist.name}`}
                        >
                          {playing ? <IconPause size={15} /> : <IconPlay size={15} />}
                        </button>
                        <button
                          type="button"
                          className="find-action find-action--remove"
                          onClick={() => onRemove(artist.id)}
                          aria-label={`Remove ${artist.name} from Finds`}
                        >
                          <IconClose size={13} />
                        </button>
                      </div>
                      {playing && (
                        <span className="find-eq" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                    </div>
                    <div className="find-tile-info">
                      <strong>{artist.name}</strong>
                      <span>
                        {primary?.label ?? "Artist"} · {artist.city}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {savedArtists.length > 0 && (
            <div className="finds-footer">
              <button type="button" className="ghost-btn" onClick={onDiscover}>
                <IconDisc size={15} /> Keep discovering
              </button>
              <button type="button" className="ghost-btn" onClick={onDrops}>
                <IconSparkle size={15} /> Pull a friend&rsquo;s drop
              </button>
            </div>
          )}
        </div>

        <aside className="finds-side">
          <TastePanel taste={taste} finds={savedArtists.length} />

          <section className="panel sync-panel">
            <div className="panel-head">
              <span className="panel-label">In sync with</span>
            </div>
            {savedArtists.length === 0 ? (
              <p className="muted">Save a few artists to see who overlaps with you.</p>
            ) : (
              <ul className="sync-list">
                {synced.map(({ friend, pct, common }) => (
                  <li key={friend.id}>
                    <span className="avatar" style={{ background: friend.color }}>
                      {friend.name[0]}
                    </span>
                    <span className="sync-list-text">
                      <strong>{friend.name}</strong>
                      <em>{common.length > 0 ? `${common.length} artists in common` : "no overlap yet"}</em>
                    </span>
                    <span className={`sync-pct ${pct > 50 ? "is-high" : ""}`}>{pct}%</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}
