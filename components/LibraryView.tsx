"use client";

import { useRef, useState } from "react";
import type { LocalTrack } from "@/lib/localdb";
import { formatBytes, formatDuration } from "@/lib/localLibrary";
import {
  IconArrowRight,
  IconDisc,
  IconFolder,
  IconPause,
  IconPlay,
  IconSparkle,
  IconTrash,
  IconUpload,
} from "./Icons";

export interface LibraryViewProps {
  tracks: LocalTrack[];
  importing: boolean;
  progress: { done: number; total: number } | null;
  storage: { usage: number; quota: number; persisted: boolean } | null;
  playingId: string | null;
  deckIsLocal: boolean;
  onImport: (files: File[]) => void;
  onDelete: (id: string) => void;
  onPlay: (track: LocalTrack) => void;
  onUseInDeck: () => void;
  onDiscover: () => void;
  onAddDemo: () => void;
}

export function LibraryView({
  tracks,
  importing,
  progress,
  storage,
  playingId,
  deckIsLocal,
  onImport,
  onDelete,
  onPlay,
  onUseInDeck,
  onDiscover,
  onAddDemo,
}: LibraryViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const totalSize = tracks.reduce((sum, t) => sum + t.size, 0);

  const accept = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onImport(Array.from(files));
  };

  return (
    <section className="view">
      <header className="view-head">
        <div>
          <span className="eyebrow">
            <IconFolder size={13} /> Library <span className="sep">·</span> stored on this device
          </span>
          <h1 className="view-title">Your own songs</h1>
          <p className="view-sub">
            {tracks.length === 0
              ? "Nothing imported yet"
              : `${tracks.length} song${tracks.length === 1 ? "" : "s"}`}
            {tracks.length > 0 && (
              <>
                <span className="sep">·</span>
                {formatBytes(totalSize)}
              </>
            )}
            <span className="sep">·</span>
            plays offline
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="primary-btn primary-btn--sm" onClick={() => inputRef.current?.click()}>
            <IconUpload size={15} /> Add songs
          </button>
        </div>
      </header>

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.opus"
        multiple
        hidden
        onChange={(e) => {
          accept(e.target.files);
          e.target.value = "";
        }}
      />

      <div
        className={`dropzone ${dragging ? "is-dragging" : ""} ${importing ? "is-busy" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files);
        }}
        onClick={() => !importing && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        role="button"
        tabIndex={0}
        aria-label="Add audio files to your library"
      >
        <span className="dropzone-icon">
          <IconUpload size={20} />
        </span>
        <div className="dropzone-text">
          {importing ? (
            <>
              <strong>Storing your songs…</strong>
              <span>
                {progress ? `${progress.done} of ${progress.total}` : "reading files"} — kept in this browser only
              </span>
            </>
          ) : (
            <>
              <strong>Drop audio files here</strong>
              <span>MP3, M4A, WAV, OGG or FLAC — or click to browse. They stay on this device.</span>
            </>
          )}
        </div>
        {importing && progress && (
          <span className="dropzone-progress" aria-hidden="true">
            <i style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </span>
        )}
      </div>

      {storage && storage.quota > 0 && (
        <div className="storage-panel">
          <div className="storage-row">
            <span className="panel-label">
              <IconDisc size={12} /> Device storage
            </span>
            <span className="storage-figures">
              {formatBytes(storage.usage)} of {formatBytes(storage.quota)}
              {storage.persisted && <em>· persist granted</em>}
            </span>
          </div>
          <span className="storage-track">
            <i style={{ width: `${Math.min(100, (storage.usage / storage.quota) * 100)}%` }} />
          </span>
          <p className="storage-note">
            Songs live in this browser&rsquo;s IndexedDB. Nothing is uploaded, and playback needs no internet.
          </p>
        </div>
      )}

      {tracks.length === 0 ? (
        <div className="empty-card">
          <div className="empty-art">
            <IconDisc size={30} />
          </div>
          <h2>No songs on this device yet</h2>
          <p>
            Add a few files and SyncBeat turns them into deck cards you can swipe, save to Finds, and play with the
            network switched off.
          </p>
          <div className="empty-actions">
            <button type="button" className="primary-btn" onClick={() => inputRef.current?.click()}>
              <IconUpload size={16} /> Choose files
            </button>
            <button type="button" className="ghost-btn" onClick={onAddDemo}>
              <IconSparkle size={15} /> Generate a demo track
            </button>
          </div>
        </div>
      ) : (
        <ul className="lib-list">
          {tracks.map((track, index) => {
            const artistId = `local:${track.id}`;
            const playing = playingId === artistId;
            return (
              <li className={`lib-row ${playing ? "is-playing" : ""}`} key={track.id}>
                <span className="lib-index">{String(index + 1).padStart(2, "0")}</span>
                <button
                  type="button"
                  className="lib-play"
                  onClick={() => onPlay(track)}
                  aria-label={playing ? `Pause ${track.title}` : `Play ${track.title}`}
                >
                  {playing ? <IconPause size={15} /> : <IconPlay size={15} />}
                </button>
                <span className="lib-text">
                  <strong>{track.title}</strong>
                  <em>
                    {track.artist || "Unknown artist"}
                    {track.album ? ` · ${track.album}` : ""}
                  </em>
                </span>
                <span className="lib-duration">{formatDuration(track.duration)}</span>
                <span className="lib-size">{formatBytes(track.size)}</span>
                <button
                  type="button"
                  className="lib-delete"
                  onClick={() => onDelete(track.id)}
                  aria-label={`Remove ${track.title} from your library`}
                >
                  <IconTrash size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {tracks.length > 0 && (
        <div className="lib-footer">
          <button type="button" className="primary-btn primary-btn--sm" onClick={onUseInDeck}>
            {deckIsLocal ? <IconDisc size={15} /> : <IconSparkle size={15} />}
            {deckIsLocal ? "Back to your library deck" : "Include in the deck"}
            <IconArrowRight size={15} />
          </button>
          <button type="button" className="ghost-btn" onClick={onAddDemo}>
            <IconSparkle size={15} /> Generate a demo track
          </button>
          <button type="button" className="ghost-btn" onClick={onDiscover}>
            <IconDisc size={15} /> Discover the long tail
          </button>
        </div>
      )}
    </section>
  );
}
