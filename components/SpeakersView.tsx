"use client";

import { useEffect, useState } from "react";
import { IconCheck, IconCopy, IconMute, IconSpeaker, IconVolume, IconWifi } from "./Icons";
import { formatClock } from "@/lib/format";
import type { Device, RoomState, SyncStatus } from "@/lib/types";

interface SpeakersViewProps {
  devices: Device[];
  myId: string;
  myName: string;
  hostId: string | null;
  pendingMs: number;
  latencyMs: number;
  status: SyncStatus;
  state: RoomState | null;
  joinUrl: string;
  sleepRemainingMs: number | null;
  onRename: (name: string) => void;
  onDeviceVolume: (deviceId: string, value: number) => void;
  onSleep: (minutes: number | null) => void;
}

function quality(pendingMs: number): { label: string; tone: string } {
  const abs = Math.abs(pendingMs);
  if (abs <= 25) return { label: "Locked", tone: "good" };
  if (abs <= 80) return { label: "Good", tone: "ok" };
  return { label: "Syncing", tone: "warn" };
}

export function SpeakersView({
  devices,
  myId,
  myName,
  hostId,
  pendingMs,
  latencyMs,
  status,
  state,
  joinUrl,
  sleepRemainingMs,
  onRename,
  onDeviceVolume,
  onSleep,
}: SpeakersViewProps) {
  const [name, setName] = useState(myName);
  const [copied, setCopied] = useState(false);

  useEffect(() => setName(myName), [myName]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
    } catch {
      window.prompt("Open this address on your other devices:", joinUrl);
    }
  };

  const q = quality(pendingMs);
  const online = status === "online";

  return (
    <div className="speakers">
      <section className="panel ambient">
        <div className="ambient-main">
          <span className={`status-dot status-dot--${online ? q.tone : "bad"}`} />
          <div>
            <h2>{online ? `Group is ${q.label.toLowerCase()}.` : "Reconnecting to the group…"}</h2>
            <p className="muted">
              {online
                ? `${devices.length} ${devices.length === 1 ? "speaker" : "speakers"} on this network · ${
                    pendingMs >= 0 ? "+" : ""
                  }${pendingMs} ms offset · ${latencyMs} ms round-trip`
                : "The sync hub is not answering. Check that the computer running SyncBeat is awake."}
            </p>
          </div>
        </div>
        <dl className="ambient-stats">
          <div>
            <dt>Master volume</dt>
            <dd>{Math.round((state?.volume ?? 1) * 100)}%</dd>
          </div>
          <div>
            <dt>Sleep timer</dt>
            <dd>{sleepRemainingMs ? formatClock(sleepRemainingMs) : "Off"}</dd>
          </div>
          <div>
            <dt>Room updates</dt>
            <dd>#{state?.rev ?? 0}</dd>
          </div>
        </dl>
      </section>

      <div className="speakers-grid">
        <section className="panel device-list">
          <header className="panel-head">
            <h2>
              <IconSpeaker size={16} /> Speakers
              <span className="count">{devices.length}</span>
            </h2>
          </header>

          <ul className="device-rows">
            {devices.map((device) => {
              const isMe = device.id === myId;
              const isHost = device.id === hostId;
              const volume = state?.volumes?.[device.id] ?? state?.volume ?? 1;
              return (
                <li key={device.id} className={`device-row ${isMe ? "is-me" : ""}`}>
                  <div className="device-top">
                    <span className="device-avatar">{device.name.slice(0, 2).toUpperCase()}</span>
                    <div className="device-id">
                      <span className="device-name">
                        {device.name}
                        {isMe && <span className="chip">This device</span>}
                        {isHost && <span className="chip chip--host">Host</span>}
                      </span>
                      <span className="device-sub">
                        {volume > 0 ? `Volume ${Math.round(volume * 100)}%` : "Muted"}
                        {device.id !== myId ? " · remote control" : ""}
                      </span>
                    </div>
                    <div className="device-volume">
                      <span className="device-volume-icon">
                        {volume > 0 ? <IconVolume size={15} /> : <IconMute size={15} />}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(volume * 100)}
                        onChange={(event) => onDeviceVolume(device.id, Number(event.target.value) / 100)}
                        aria-label={`Volume for ${device.name}`}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="rename">
            <label htmlFor="device-name">Name this speaker</label>
            <div className="rename-row">
              <input
                id="device-name"
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => name.trim() && name.trim() !== myName && onRename(name.trim())}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn--ghost"
                disabled={!name.trim() || name.trim() === myName}
                onClick={() => name.trim() && onRename(name.trim())}
              >
                Save
              </button>
            </div>
          </div>
        </section>

        <section className="panel join">
          <header className="panel-head">
            <h2>
              <IconWifi size={16} /> Add a speaker
            </h2>
          </header>
          <p className="muted">
            Open this address in the browser of any phone, tablet, laptop or Raspberry Pi on the same
            Wi-Fi. It becomes another speaker in the group — no app store, no account, no internet.
          </p>
          <div className="join-url">
            <code>{joinUrl}</code>
            <button type="button" className="btn btn--primary btn--sm" onClick={copyLink}>
              {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <ol className="join-steps">
            <li>Connect the device to this Wi-Fi network.</li>
            <li>Open the address above in its browser.</li>
            <li>It joins the group automatically and follows the host clock.</li>
          </ol>

          <div className="sleep-quick">
            <span className="sleep-quick-label">
              Sleep timer
              {sleepRemainingMs ? <em> · {formatClock(sleepRemainingMs)} left</em> : null}
            </span>
            <div className="sleep-quick-options">
              {[null, 15, 30, 60].map((minutes) => (
                <button
                  key={String(minutes)}
                  type="button"
                  className={`pill ${minutes === null && !sleepRemainingMs ? "is-active" : ""}`}
                  onClick={() => onSleep(minutes)}
                >
                  {minutes === null ? "Off" : `${minutes}m`}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
