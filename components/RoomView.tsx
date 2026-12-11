"use client";

import { useEffect, useRef, useState } from "react";
import { ARTIST_BY_ID, FRIENDS, GENRE_BY_ID } from "@/lib/data";
import { getEngine } from "@/lib/audio";
import { allSync, roomQueue } from "@/lib/social";
import { timeLabel } from "@/lib/format";
import type { Artist } from "@/lib/types";
import { Artwork } from "./Artwork";
import { IconArrowRight, IconDisc, IconHeart, IconPause, IconPlay, IconRadio, IconSparkle, IconUsers } from "./Icons";

const TRACK_MS = 28_000;

export function RoomView({
  joined,
  onJoin,
  onLeave,
  savedIds,
  savedArtists,
  playingId,
  onPlayToggle,
  onDiscover,
}: {
  joined: boolean;
  onJoin: () => void;
  onLeave: () => void;
  savedIds: string[];
  savedArtists: Artist[];
  playingId: string | null;
  onPlayToggle: (artist: Artist) => void;
  onDiscover: () => void;
}) {
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const friend = FRIENDS[0];
  const queue = roomQueue(friend, savedIds);
  const index = now ? Math.floor(now / TRACK_MS) % Math.max(1, queue.length) : 0;
  const track = ARTIST_BY_ID[queue[index]];
  const elapsed = now ? now % TRACK_MS : 0;
  const progress = elapsed / TRACK_MS;
  const synced = allSync(savedIds);
  const isPlaying = track ? playingId === track.id : false;

  // Keep listen-along in step with the room clock: when the room rolls to the
  // next track while you are listening, follow it instead of going silent.
  const listenAlong = useRef(false);
  const lastIndex = useRef(index);
  useEffect(() => {
    if (lastIndex.current === index) return;
    lastIndex.current = index;
    if (listenAlong.current && track) void getEngine().play(track.id, track.sound);
  }, [index, track]);
  const primary = track?.genres[0] ? GENRE_BY_ID[track.genres[0].id] : null;

  if (!joined) {
    return (
      <section className="view room">
        <div className="room-hero">
          <div className="room-hero-glow" aria-hidden="true" />
          <span className="eyebrow">
            <span className="pulse" /> {FRIENDS.length} listening now
          </span>
          <h1 className="room-title">Late Night Rotation</h1>
          <p className="room-lede">
            A shared room where you and three friends hear the same track at the same second. Keep what they kept and
            it lands in both collections.
          </p>

          <div className="room-stack" aria-hidden="true">
            {[FRIENDS[2].listeningNowId, FRIENDS[1].listeningNowId, track?.id ?? "mira-sol"].map((id, i) => {
              const a = ARTIST_BY_ID[id];
              if (!a) return null;
              return (
                <span key={a.id} style={{ transform: `rotate(${-7 + i * 7}deg) translateY(${i === 1 ? -14 : 0}px)` }}>
                  <Artwork artist={a} variant="thumb" />
                </span>
              );
            })}
          </div>

          <button type="button" className="primary-btn primary-btn--lg" onClick={onJoin}>
            <IconUsers size={17} /> Join the room
          </button>
          <p className="room-fine">Demo room · synced to the clock, no account needed</p>
        </div>

        <div className="room-friends">
          {FRIENDS.map((f) => {
            const live = ARTIST_BY_ID[f.listeningNowId];
            return (
              <article className="friend-card" key={f.id}>
                <span className="avatar avatar--lg" style={{ background: f.color }}>
                  {f.name[0]}
                </span>
                <div>
                  <strong>{f.name}</strong>
                  <em>{f.handle}</em>
                </div>
                <div className="friend-now">
                  <IconRadio size={13} />
                  {live?.name ?? "Listening"}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="view room">
      <header className="room-live-head">
        <div>
          <span className="live-badge">
            <span className="pulse" /> Live · synced
          </span>
          <h1 className="view-title">Late Night Rotation</h1>
          <p className="view-sub">
            {track ? `Everyone is on the same second of ${track.name}` : "Waiting for the next track"}
          </p>
        </div>
        <div className="room-members">
          <div className="avatar-row">
            {FRIENDS.map((f) => (
              <span key={f.id} className="avatar" style={{ background: f.color }} title={f.name}>
                {f.name[0]}
              </span>
            ))}
            <span className="avatar avatar--me" title="You">
              Y
            </span>
          </div>
          <button type="button" className="ghost-btn ghost-btn--sm" onClick={onLeave}>
            Leave
          </button>
        </div>
      </header>

      {track && (
        <div className="room-player">
          <div className={`room-player-art ${isPlaying ? "is-playing" : ""}`}>
            <Artwork artist={track} />
            <span className="room-player-eq" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>

          <div className="room-player-body">
            <span className="eyebrow">
              <IconSparkle size={12} /> Now playing · synced for everyone
            </span>
            <h2>{track.name}</h2>
            <p className="room-track-meta">
              {primary?.label} <span className="sep">·</span> {track.city}, {track.country}
            </p>
            <p className="room-track-tag">{track.tagline}</p>

            <div className="room-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${progress * 100}%` }} />
              <span className="room-progress-dot" style={{ left: `${progress * 100}%` }} />
            </div>
            <div className="room-times">
              <span>{timeLabel(elapsed)}</span>
              <span>{timeLabel(TRACK_MS)}</span>
            </div>

            <div className="room-player-controls">
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  listenAlong.current = !isPlaying;
                  onPlayToggle(track);
                }}
              >
                {isPlaying ? <IconPause size={16} /> : <IconPlay size={16} />}
                {isPlaying ? "Pause listen-along" : "Listen along"}
              </button>
              <button type="button" className="ghost-btn ghost-btn--sm" onClick={onDiscover}>
                <IconDisc size={15} /> Back to the deck
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="room-columns">
        <section className="panel">
          <div className="panel-head">
            <span className="panel-label">Up next in the room</span>
            <span className="panel-count">rotating</span>
          </div>
          <ul className="room-queue">
            {queue.slice(index + 1, index + 4).map((id, i) => {
              const a = ARTIST_BY_ID[id];
              if (!a) return null;
              const badge = savedIds.includes(id);
              return (
                <li key={`${id}-${i}`}>
                  <span className="room-queue-art">
                    <Artwork artist={a} variant="thumb" />
                  </span>
                  <span className="room-queue-text">
                    <strong>{a.name}</strong>
                    <em>{a.tagline}</em>
                  </span>
                  {badge && (
                    <span className="room-queue-saved">
                      <IconHeart size={12} /> yours
                    </span>
                  )}
                  <button
                    type="button"
                    className="track-play"
                    onClick={() => onPlayToggle(a)}
                    aria-label={`Play ${a.name}`}
                  >
                    {playingId === a.id ? <IconPause size={12} /> : <IconPlay size={12} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="panel-label">Your overlap with the room</span>
          </div>
          {savedArtists.length === 0 ? (
            <div className="room-empty">
              <p>You have not kept anything yet, so there is nothing to compare. The room is a good place to start.</p>
              <button type="button" className="panel-link" onClick={onDiscover}>
                Go find something <IconArrowRight size={14} />
              </button>
            </div>
          ) : (
            <ul className="sync-list sync-list--room">
              {synced.map(({ friend: f, pct, common }) => (
                <li key={f.id}>
                  <span className="avatar" style={{ background: f.color }}>
                    {f.name[0]}
                  </span>
                  <span className="sync-list-text">
                    <strong>{f.name}</strong>
                    <em>{common.length > 0 ? common.map((a) => a.name).join(", ") : "nothing shared yet"}</em>
                  </span>
                  <span className={`sync-pct ${pct > 50 ? "is-high" : ""}`}>{pct}%</span>
                </li>
              ))}
            </ul>
          )}
          <p className="room-foot">Room playback is simulated on a shared clock so every listener sees the same progress.</p>
        </section>
      </div>
    </section>
  );
}
