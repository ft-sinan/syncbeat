"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CoverArt } from "./CoverArt";
import {
  IconClock,
  IconMute,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconQueue,
  IconSpeaker,
  IconVolume,
  IconX,
} from "./Icons";
import { formatClock } from "@/lib/format";
import type { Device, RoomState, Track } from "@/lib/types";

interface PlayerViewProps {
  state: RoomState | null;
  track: Track | null;
  queue: Track[];
  devices: Device[];
  myId: string;
  positionMs: number;
  durationMs: number;
  myVolume: number;
  sleepRemainingMs: number | null;
  blocked: boolean;
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (positionMs: number) => void;
  onLoad: (trackId: string) => void;
  onDequeue: (index: number) => void;
  onClearQueue: () => void;
  onVolume: (value: number) => void;
  onSleep: (minutes: number | null) => void;
  onUnlock: () => void;
  onBrowseLibrary: () => void;
  onShowSpeakers: () => void;
}

const SLEEP_OPTIONS: { label: string; minutes: number | null }[] = [
  { label: "Off", minutes: null },
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "1 hour", minutes: 60 },
];

export function PlayerView({
  state,
  track,
  queue,
  devices,
  myId,
  positionMs,
  durationMs,
  myVolume,
  sleepRemainingMs,
  blocked,
  onPlay,
  onPause,
  onNext,
  onPrev,
  onSeek,
  onLoad,
  onDequeue,
  onClearQueue,
  onVolume,
  onSleep,
  onUnlock,
  onBrowseLibrary,
  onShowSpeakers,
}: PlayerViewProps) {
  const [scrub, setScrub] = useState<number | null>(null);
  const [sleepOpen, setSleepOpen] = useState(false);
  const sleepRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sleepOpen) return;
    const close = (event: MouseEvent) => {
      if (!sleepRef.current?.contains(event.target as Node)) setSleepOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [sleepOpen]);

  const playing = Boolean(state?.playing);
  const duration = Math.max(durationMs || track?.durationMs || 0, 1);
  const shown = Math.min(scrub ?? positionMs, duration);
  const progress = Math.min(100, (shown / duration) * 100);
  const overline = useMemo(() => {
    if (devices.length <= 1) return "Playing on this device";
    return `Playing on ${devices.length} speakers`;
  }, [devices.length]);

  const commitScrub = () => {
    if (scrub === null) return;
    onSeek(Math.round(scrub));
    setScrub(null);
  };

  if (!track && !state?.trackId) {
    return (
      <div className="player">
        <section className="empty-stage">
          <div className="empty-art">
            <CoverArt seed="syncbeat-empty" variant="full" />
          </div>
          <h1>Nothing playing yet</h1>
          <p>
            Add songs from your device, then every phone, tablet and laptop on this Wi-Fi or hotspot
            plays them in perfect sync.
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn--primary" onClick={onBrowseLibrary}>
              Open library
            </button>
            <button type="button" className="btn btn--ghost" onClick={onShowSpeakers}>
              <IconSpeaker size={16} /> Speakers
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="player">
      <section className="now-card">
        <div className="now-art">
          <CoverArt seed={track?.id ?? state?.trackId ?? "track"} variant="full" title={track?.title} />
          {playing && (
            <div className="now-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          )}
        </div>

        <div className="now-body">
          <p className="eyebrow">
            <IconSpeaker size={14} /> {overline}
          </p>
          <h1 className="now-title">{track?.title ?? "Unknown track"}</h1>
          <p className="now-artist">
            {track?.artist || "Unknown artist"}
            {track?.album ? <span className="now-album"> · {track.album}</span> : null}
          </p>

          <div className="scrub">
            <div className="scrub-track">
              <div className="scrub-fill" style={{ width: `${progress}%` }} />
              <div className="scrub-knob" style={{ left: `${progress}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={Math.round(duration)}
              step={250}
              value={Math.round(shown)}
              onChange={(event) => setScrub(Number(event.target.value))}
              onPointerUp={commitScrub}
              onKeyUp={commitScrub}
              onBlur={commitScrub}
              aria-label="Seek"
            />
          </div>
          <div className="times">
            <span>{formatClock(shown)}</span>
            <span>-{formatClock(Math.max(0, duration - shown))}</span>
          </div>

          <div className="transport">
            <button type="button" className="tbtn" onClick={onPrev} aria-label="Previous track">
              <IconPrev size={22} />
            </button>
            <button
              type="button"
              className="tbtn tbtn--play"
              onClick={playing ? onPause : onPlay}
              aria-label={playing ? "Pause all speakers" : "Play on all speakers"}
            >
              {playing ? <IconPause size={26} /> : <IconPlay size={26} />}
            </button>
            <button type="button" className="tbtn" onClick={onNext} aria-label="Next track">
              <IconNext size={22} />
            </button>

            <div className="volume">
              <button
                type="button"
                className="volume-icon"
                onClick={() => onVolume(myVolume > 0 ? 0 : 0.8)}
                aria-label={myVolume > 0 ? "Mute this speaker" : "Unmute this speaker"}
              >
                {myVolume > 0 ? <IconVolume size={18} /> : <IconMute size={18} />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(myVolume * 100)}
                onChange={(event) => onVolume(Number(event.target.value) / 100)}
                aria-label="Volume on this speaker"
              />
            </div>

            <div className="sleep" ref={sleepRef}>
              <button
                type="button"
                className={`sleep-btn ${sleepRemainingMs ? "is-on" : ""}`}
                onClick={() => setSleepOpen((open) => !open)}
                aria-expanded={sleepOpen}
              >
                <IconClock size={16} />
                {sleepRemainingMs ? formatClock(sleepRemainingMs) : "Sleep"}
              </button>
              {sleepOpen && (
                <div className="sleep-menu" role="menu">
                  <p className="sleep-head">Sleep timer</p>
                  {SLEEP_OPTIONS.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      role="menuitem"
                      className="sleep-item"
                      onClick={() => {
                        onSleep(option.minutes);
                        setSleepOpen(false);
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {blocked && (
            <button type="button" className="unlock" onClick={onUnlock}>
              <IconPlay size={16} /> Tap to enable audio on this device
            </button>
          )}

          <p className="now-foot">
            <button type="button" className="link" onClick={onShowSpeakers}>
              {devices.length === 1 ? "1 speaker connected" : `${devices.length} speakers connected`}
            </button>
            {state?.host === myId ? <span className="chip chip--host">Host</span> : null}
          </p>
        </div>
      </section>

      <section className="panel queue">
        <header className="panel-head">
          <h2>
            <IconQueue size={16} /> Up next
            <span className="count">{queue.length}</span>
          </h2>
          {queue.length > 0 && (
            <button type="button" className="link" onClick={onClearQueue}>
              Clear
            </button>
          )}
        </header>
        {queue.length === 0 ? (
          <div className="queue-empty">
            <p>Queue is empty.</p>
            <button type="button" className="link" onClick={onBrowseLibrary}>
              Add songs from your library
            </button>
          </div>
        ) : (
          <ol className="queue-list">
            {queue.map((item, index) => (
              <li key={`${item.id}-${index}`} className="queue-row">
                <button type="button" className="queue-main" onClick={() => onLoad(item.id)}>
                  <span className="queue-index">{index + 1}</span>
                  <CoverArt seed={item.id} variant="thumb" />
                  <span className="queue-text">
                    <span className="queue-title">{item.title}</span>
                    <span className="queue-artist">{item.artist || "Unknown artist"}</span>
                  </span>
                  <span className="queue-time">{formatClock(item.durationMs)}</span>
                </button>
                <button
                  type="button"
                  className="queue-remove"
                  onClick={() => onDequeue(index)}
                  aria-label={`Remove ${item.title} from queue`}
                >
                  <IconX size={14} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
