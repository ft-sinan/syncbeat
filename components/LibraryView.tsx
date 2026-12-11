"use client";

import { useMemo, useRef, useState } from "react";
import { CoverArt } from "./CoverArt";
import { IconBolt, IconDisc, IconPlay, IconPlus, IconSearch, IconTrash, IconUpload, IconX } from "./Icons";
import { formatBytes, formatClock } from "@/lib/format";
import type { Track } from "@/lib/types";

interface LibraryViewProps {
  tracks: Track[];
  uploading: { done: number; total: number } | null;
  currentId: string | null;
  onFiles: (files: File[]) => void;
  onPlay: (trackId: string) => void;
  onEnqueue: (trackId: string) => void;
  onDelete: (trackId: string) => void;
  onDemo: () => void;
}

const ACCEPT = "audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.webm,.mp4,.3gp";

export function LibraryView({
  tracks,
  uploading,
  currentId,
  onFiles,
  onPlay,
  onEnqueue,
  onDelete,
  onDemo,
}: LibraryViewProps) {
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);

  const totalBytes = useMemo(() => tracks.reduce((sum, track) => sum + (track.size ?? 0), 0), [tracks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((track) =>
      [track.title, track.artist, track.album, track.genre]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [tracks, query]);

  const pick = (files: FileList | null) => {
    if (!files) return;
    onFiles(Array.from(files));
  };

  return (
    <div className="library">
      <section
        className={`dropzone ${dragging ? "is-dragging" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current -= 1;
          if (dragDepth.current <= 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          pick(event.dataTransfer.files);
        }}
      >
        <div className="dropzone-icon">
          <IconUpload size={22} />
        </div>
        <div className="dropzone-copy">
          <h2>Add music from this device</h2>
          <p>
            Files stay on your LAN — they are stored in the library on the computer running SyncBeat
            and streamed to every speaker. Nothing is uploaded to the internet.
          </p>
          <div className="dropzone-actions">
            <button type="button" className="btn btn--primary" onClick={() => inputRef.current?.click()}>
              Choose files
            </button>
            <button type="button" className="btn btn--ghost" onClick={onDemo}>
              <IconBolt size={16} /> Generate demo track
            </button>
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            pick(event.target.files);
            event.target.value = "";
          }}
        />
      </section>

      {uploading && (
        <div className="upload-bar">
          <div className="upload-fill" style={{ width: `${(uploading.done / Math.max(1, uploading.total)) * 100}%` }} />
          <span>
            Importing {Math.min(uploading.done + 1, uploading.total)} of {uploading.total}…
          </span>
        </div>
      )}

      <section className="panel">
        <header className="panel-head panel-head--wrap">
          <h2>
            <IconDisc size={16} /> Your library
            <span className="count">{tracks.length}</span>
          </h2>
          <div className="lib-tools">
            <span className="lib-size">
              {tracks.length ? `${formatBytes(totalBytes)} on disk` : "No files yet"}
            </span>
            <label className="search">
              <IconSearch size={15} />
              <input
                type="search"
                placeholder="Search title, artist, album"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search library"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                  <IconX size={13} />
                </button>
              )}
            </label>
          </div>
        </header>

        {tracks.length === 0 ? (
          <div className="lib-empty">
            <p>Your library is empty.</p>
            <p className="muted">
              Add MP3, M4A, FLAC, WAV, OGG or Opus files. They play directly from this machine.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="lib-empty">
            <p>No song matches “{query}”.</p>
          </div>
        ) : (
          <ul className="lib-list">
            {filtered.map((track) => (
              <li key={track.id} className={`lib-row ${track.id === currentId ? "is-current" : ""}`}>
                <button type="button" className="lib-main" onClick={() => onPlay(track.id)}>
                  <span className="lib-art">
                    <CoverArt seed={track.id} variant="thumb" />
                    <span className="lib-play">
                      <IconPlay size={14} />
                    </span>
                  </span>
                  <span className="lib-text">
                    <span className="lib-title">{track.title}</span>
                    <span className="lib-sub">
                      {track.artist || "Unknown artist"}
                      {track.album ? ` · ${track.album}` : ""}
                      {track.genre ? ` · ${track.genre}` : ""}
                    </span>
                  </span>
                  <span className="lib-meta">
                    <span>{formatClock(track.durationMs)}</span>
                    <span className="lib-bytes">{formatBytes(track.size)}</span>
                  </span>
                </button>
                <div className="lib-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onEnqueue(track.id)}
                    aria-label={`Add ${track.title} to queue`}
                    title="Add to queue"
                  >
                    <IconPlus size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    onClick={() => onDelete(track.id)}
                    aria-label={`Delete ${track.title}`}
                    title="Delete from library"
                  >
                    <IconTrash size={16} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
