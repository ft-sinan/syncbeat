import { ARTIST_BY_ID, FRIENDS, GENRE_BY_ID } from "@/lib/data";
import { bestSync } from "@/lib/social";
import { dominantGenre, type Taste } from "@/lib/taste";
import { Artwork } from "./Artwork";
import { IconArrowRight, IconBolt, IconRadio, IconUsers } from "./Icons";

export function RightRail({
  taste,
  finds,
  passes,
  savedIds,
  inRoom,
  onOpenRoom,
  onOpenDrops,
}: {
  taste: Taste;
  finds: number;
  passes: number;
  savedIds: string[];
  inRoom: boolean;
  onOpenRoom: () => void;
  onOpenDrops: () => void;
}) {
  const liveFriend = FRIENDS[0];
  const liveTrack = ARTIST_BY_ID[liveFriend.listeningNowId];
  const sync = bestSync(savedIds);
  const dom = dominantGenre(taste);

  return (
    <aside className="rail rail--right">
      <section className="panel room-mini">
        <div className="panel-head">
          <span className="panel-label">
            <span className="pulse" /> Live now
          </span>
          <span className="panel-count">{FRIENDS.length} friends</span>
        </div>

        {liveTrack && (
          <div className="mini-track">
            <div className="mini-track-art">
              <Artwork artist={liveTrack} variant="thumb" />
              <span className="mini-track-eq" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </div>
            <div className="mini-track-text">
              <strong>{liveTrack.name}</strong>
              <span>{liveFriend.name} is listening</span>
            </div>
          </div>
        )}

        <div className="listener-row">
          {FRIENDS.map((f) => (
            <span key={f.id} className="avatar" style={{ background: f.color }} title={`${f.name} · ${f.handle}`}>
              {f.name[0]}
            </span>
          ))}
          <span className="avatar avatar--ghost">+</span>
          <em>Ana, Teo &amp; Mai are in Late Night Rotation</em>
        </div>

        <button type="button" className="panel-cta" onClick={onOpenRoom}>
          <IconUsers size={15} />
          {inRoom ? "Back to the room" : "Join the room"}
          <IconArrowRight size={15} />
        </button>
      </section>

      <section className="panel week-panel">
        <div className="panel-head">
          <span className="panel-label">
            <IconBolt size={13} /> This session
          </span>
        </div>
        <div className="stat-row">
          <div className="stat">
            <strong>{finds}</strong>
            <span>kept</span>
          </div>
          <div className="stat">
            <strong>{passes}</strong>
            <span>passed</span>
          </div>
          <div className="stat">
            <strong>{sync ? `${sync.pct}%` : "—"}</strong>
            <span>in sync</span>
          </div>
        </div>
        <p className="week-line">
          {dom ? (
            <>
              You are leaning <b style={{ color: GENRE_BY_ID[dom].color }}>{GENRE_BY_ID[dom].label}</b> harder than
              anything else right now.
            </>
          ) : (
            "Your profile is still a blank page. That is a good place to start."
          )}
        </p>
        <button type="button" className="panel-link" onClick={onOpenDrops}>
          <IconRadio size={14} /> Borrow a friend&rsquo;s taste
        </button>
      </section>

      <section className="panel hints-panel">
        <div className="panel-head">
          <span className="panel-label">Shortcuts</span>
        </div>
        <ul className="hint-list">
          <li>
            <kbd>←</kbd> <kbd>→</kbd> <span>pass / keep</span>
          </li>
          <li>
            <kbd>space</kbd> <span>preview</span>
          </li>
          <li>
            <kbd>z</kbd> <span>undo</span>
          </li>
        </ul>
        <p className="hints-note">
          Every preview is synthesized live in your browser from the artist&rsquo;s sound DNA — no audio files.
        </p>
      </section>
    </aside>
  );
}
