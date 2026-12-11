"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LibraryView } from "./LibraryView";
import { PlayerView } from "./PlayerView";
import { SpeakersView } from "./SpeakersView";
import { IconDisc, IconPlay, IconSpeaker } from "./Icons";
import { DEMO_TRACKS } from "@/lib/data";
import { demoFileName, renderDemoTrack } from "@/lib/demoAudio";
import { describeFile, isAudioFile } from "@/lib/metadata";
import { SyncClient, loadIdentity, type Identity, type SyncSnapshot } from "@/lib/sync";
import { SyncPlayer } from "@/lib/player";
import type { Track } from "@/lib/types";

type Tab = "player" | "library" | "speakers";

const EMPTY: SyncSnapshot = {
  status: "connecting",
  state: null,
  devices: [],
  you: null,
  library: null,
  offset: 0,
  rtt: 0,
};

const TABS: { id: Tab; label: string; Icon: typeof IconPlay }[] = [
  { id: "player", label: "Player", Icon: IconPlay },
  { id: "library", label: "Library", Icon: IconDisc },
  { id: "speakers", label: "Speakers", Icon: IconSpeaker },
];

export function AppShell() {
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState<Identity>({ id: "", name: "" });
  const [sync, setSync] = useState<SyncSnapshot>(EMPTY);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tab, setTab] = useState<Tab>("player");
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [position, setPosition] = useState({ positionMs: 0, durationMs: 0 });
  const [joinUrl, setJoinUrl] = useState("");

  const clientRef = useRef<SyncClient | null>(null);
  const playerRef = useRef<SyncPlayer | null>(null);
  const tracksRef = useRef<Track[]>([]);
  tracksRef.current = tracks;

  /* ---------------------------------------------------------------- session */

  useEffect(() => {
    setReady(true);
    const me = loadIdentity();
    setIdentity(me);

    const client = new SyncClient(me);
    clientRef.current = client;
    const unsubscribe = client.subscribe(setSync);

    const player = new SyncPlayer();
    playerRef.current = player;
    player.onBlockedChange = setBlocked;
    player.onEnded = () => {
      // Only the host decides that a track is over, so every speaker advances together.
      if (client.you && client.state && client.state.host === client.you.id) {
        client.command("ended");
      }
    };

    client.connect();
    setJoinUrl(`${window.location.protocol}//${window.location.host}/`);

    return () => {
      unsubscribe();
      client.disconnect();
      player.stop();
    };
  }, []);

  /* ---------------------------------------------------------------- library */

  const refreshLibrary = useCallback(async () => {
    try {
      const response = await fetch("/api/tracks", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { tracks?: Track[] };
      setTracks(Array.isArray(data.tracks) ? data.tracks : []);
    } catch {
      /* the sync socket will retry; keep what we have */
    }
  }, []);

  const libraryRev = sync.library?.rev ?? 0;

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary, libraryRev]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  /* ------------------------------------------------------------ room clock */

  useEffect(() => {
    const tick = () => {
      const client = clientRef.current;
      const player = playerRef.current;
      if (!client) return;
      const state = client.state;
      if (!state) {
        setPosition({ positionMs: 0, durationMs: 0 });
        return;
      }
      const now = client.serverNow();
      if (player) {
        const volume = state.volumes?.[client.identity.id] ?? state.volume;
        player.apply(state, tracksRef.current, now, volume);
      }
      setPosition({
        positionMs: state.playing ? state.positionMs + Math.max(0, now - state.updatedAt) : state.positionMs,
        durationMs: state.durationMs,
      });
    };

    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, []);

  /* --------------------------------------------------------------- actions */

  const command = useCallback((action: string, payload: Record<string, unknown> = {}) => {
    clientRef.current?.command(action, payload);
  }, []);

  const uploadFiles = useCallback(
    async (files: File[]) => {
      const audio = files.filter(isAudioFile);
      if (audio.length === 0) {
        setNotice("No audio files in that selection");
        return;
      }

      setUploading({ done: 0, total: audio.length });
      setNotice(null);
      let added = 0;

      try {
        for (const file of audio) {
          const info = await describeFile(file);
          const response = await fetch("/api/tracks", {
            method: "POST",
            headers: {
              "content-type": "application/octet-stream",
              "x-file-name": encodeURIComponent(file.name),
              "x-title": encodeURIComponent(info.title),
              "x-artist": encodeURIComponent(info.artist),
              "x-album": encodeURIComponent(info.album),
              "x-genre": encodeURIComponent(info.genre),
              "x-file-type": file.type || "audio/mpeg",
              "x-duration": String(info.duration),
            },
            body: file,
          });
          if (!response.ok) throw new Error(`Could not import ${file.name}`);
          added += 1;
          setUploading({ done: added, total: audio.length });
        }
        setNotice(added === 1 ? "1 track added to your library" : `${added} tracks added to your library`);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Import failed");
      } finally {
        setUploading(null);
        await refreshLibrary();
      }
    },
    [refreshLibrary],
  );

  const addDemo = useCallback(() => {
    const seed = DEMO_TRACKS[tracksRef.current.length % DEMO_TRACKS.length];
    const blob = renderDemoTrack(seed);
    const file = new File([blob], demoFileName(seed), { type: "audio/wav" });
    void uploadFiles([file]);
  }, [uploadFiles]);

  const deleteTrack = useCallback(
    async (trackId: string) => {
      const track = tracksRef.current.find((item) => item.id === trackId);
      const label = track ? `“${track.title}”` : "this track";
      if (typeof window !== "undefined" && !window.confirm(`Remove ${label} from the library?`)) return;
      try {
        await fetch(`/api/tracks/${trackId}`, { method: "DELETE" });
      } finally {
        await refreshLibrary();
      }
    },
    [refreshLibrary],
  );

  const rename = useCallback((name: string) => {
    clientRef.current?.rename(name);
    setIdentity((previous) => ({ ...previous, name }));
  }, []);

  /* ---------------------------------------------------------------- derived */

  const state = sync.state;
  const myId = sync.you?.id ?? identity.id;
  const myName = sync.you?.name ?? identity.name ?? "Speaker";
  const myVolume = state?.volumes?.[myId] ?? state?.volume ?? 0.8;
  const track = useMemo(
    () => (state?.trackId ? tracks.find((item) => item.id === state.trackId) ?? null : null),
    [state?.trackId, tracks],
  );
  const queue = useMemo(
    () =>
      (state?.queue ?? [])
        .map((id) => tracks.find((item) => item.id === id))
        .filter((item): item is Track => Boolean(item)),
    [state?.queue, tracks],
  );
  const sleepRemainingMs =
    state?.sleepUntil && state.sleepUntil > 0
      ? Math.max(0, state.sleepUntil - (Date.now() + sync.offset))
      : null;

  const connectionLabel =
    sync.status === "online"
      ? sync.devices.length + " speakers · " + Math.max(1, Math.round(sync.rtt)) + " ms"
      : sync.status === "connecting"
        ? "Connecting…"
        : "Offline";

  if (!ready) {
    return (
      <div className="boot">
        <div className="boot-mark" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p>SyncBeat</p>
        <p className="boot-sub">waking up your speakers</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <div className="brand-text">
            <strong>SyncBeat</strong>
            <span>one soundsystem, every device</span>
          </div>
        </div>

        <nav className="tabs" aria-label="Sections">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`tab ${tab === id ? "is-active" : ""}`}
              onClick={() => setTab(id)}
              aria-current={tab === id ? "page" : undefined}
            >
              <Icon size={16} />
              {label}
              {id === "library" && tracks.length > 0 && <span className="tab-count">{tracks.length}</span>}
            </button>
          ))}
        </nav>

        <div className={`conn conn--${sync.status}`}>
          <span className="status-dot" />
          <span>{connectionLabel}</span>
        </div>
      </header>

      <main className="stage">
        {tab === "player" && (
          <PlayerView
            state={state}
            track={track}
            queue={queue}
            devices={sync.devices}
            myId={myId}
            positionMs={position.positionMs}
            durationMs={position.durationMs || track?.durationMs || 0}
            myVolume={myVolume}
            sleepRemainingMs={sleepRemainingMs}
            blocked={blocked}
            onPlay={() => command("play")}
            onPause={() => command("pause")}
            onNext={() => command("next")}
            onPrev={() => command("prev")}
            onSeek={(positionMs) => command("seek", { positionMs })}
            onLoad={(trackId) => command("load", { trackId })}
            onDequeue={(index) => command("dequeue", { index })}
            onClearQueue={() => command("clearQueue")}
            onVolume={(value) => command("deviceVolume", { deviceId: myId, value })}
            onSleep={(minutes) => command("sleep", { minutes })}
            onUnlock={() => playerRef.current?.unlock()}
            onBrowseLibrary={() => setTab("library")}
            onShowSpeakers={() => setTab("speakers")}
          />
        )}

        {tab === "library" && (
          <LibraryView
            tracks={tracks}
            uploading={uploading}
            currentId={state?.trackId ?? null}
            onFiles={(files) => void uploadFiles(files)}
            onPlay={(trackId) => {
              command("load", { trackId });
              setTab("player");
            }}
            onEnqueue={(trackId) => {
              command("enqueue", { trackId });
              setNotice("Added to queue");
            }}
            onDelete={(trackId) => void deleteTrack(trackId)}
            onDemo={addDemo}
          />
        )}

        {tab === "speakers" && (
          <SpeakersView
            devices={sync.devices}
            myId={myId}
            myName={myName}
            hostId={state?.host ?? null}
            pendingMs={playerRef.current?.driftMs ?? 0}
            latencyMs={Math.round(sync.rtt)}
            status={sync.status}
            state={state}
            joinUrl={joinUrl}
            sleepRemainingMs={sleepRemainingMs}
            onRename={rename}
            onDeviceVolume={(deviceId, value) => command("deviceVolume", { deviceId, value })}
            onSleep={(minutes) => command("sleep", { minutes })}
          />
        )}
      </main>

      <nav className="tabbar" aria-label="Sections">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`tabbar-item ${tab === id ? "is-active" : ""}`}
            onClick={() => setTab(id)}
          >
            <Icon size={19} />
            {label}
          </button>
        ))}
      </nav>

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
