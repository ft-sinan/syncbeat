export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  /** Original file name on the machine that imported it. */
  name: string;
  mime: string;
  size: number;
  /** Duration in seconds, as probed in the browser. */
  duration: number;
  durationMs: number;
  addedAt: number;
  url: string;
}

export interface RoomState {
  trackId: string | null;
  playing: boolean;
  positionMs: number;
  updatedAt: number;
  durationMs: number;
  queue: string[];
  volume: number;
  volumes: Record<string, number>;
  sleepUntil: number | null;
  host: string | null;
  rev: number;
  serverTime?: number;
}

export interface Device {
  id: string;
  name: string;
  host: boolean;
  volume: number;
}

export type SyncStatus = "connecting" | "online" | "offline";

export interface LibraryInfo {
  rev: number;
  count: number;
}
