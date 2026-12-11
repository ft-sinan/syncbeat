import type { RoomState, Track } from "./types";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Plays the room's current track and keeps it aligned with the room clock.
 *
 * Corrections are graduated: small drift is absorbed by nudging playbackRate
 * (inaudible), medium drift is a seek. That is what makes several devices sound
 * like one system instead of an echo.
 */
export class SyncPlayer {
  driftMs = 0;
  blocked = false;
  onBlockedChange: ((blocked: boolean) => void) | null = null;
  onEnded: (() => void) | null = null;

  private audio: HTMLAudioElement | null = null;
  private loadedId: string | null = null;
  private target = 0;

  constructor() {
    if (typeof window === "undefined") return;
    const audio = new Audio();
    audio.preload = "auto";
    audio.autoplay = false;

    audio.addEventListener("loadedmetadata", () => {
      if (this.target > 0) {
        try {
          audio.currentTime = this.target;
        } catch {
          /* seek may fail before the file is ready */
        }
      }
    });

    audio.addEventListener("ended", () => {
      this.onEnded?.();
    });

    this.audio = audio;
  }

  private setBlocked(value: boolean) {
    if (this.blocked === value) return;
    this.blocked = value;
    this.onBlockedChange?.(value);
  }

  private async tryPlay() {
    const audio = this.audio;
    if (!audio || !this.loadedId) return;
    try {
      await audio.play();
      this.setBlocked(false);
    } catch {
      // Most often the browser's autoplay policy: wait for a tap.
      this.setBlocked(true);
    }
  }

  unlock() {
    void this.tryPlay();
  }

  apply(state: RoomState, tracks: Track[], serverNow: number, volume: number) {
    const audio = this.audio;
    if (!audio) return;

    audio.volume = clamp(volume, 0, 1);

    if (!state.trackId) {
      this.stop();
      return;
    }

    const track = tracks.find((t) => t.id === state.trackId);
    // The library may still be loading; keep the current audio untouched.
    if (!track) return;

    if (this.loadedId !== track.id) {
      this.loadedId = track.id;
      this.target = 0;
      audio.src = track.url;
      audio.load();
    }

    const target =
      (state.positionMs + (state.playing ? Math.max(0, serverNow - state.updatedAt) : 0)) / 1000;
    this.target = target;

    if (audio.readyState >= 1) {
      const diff = target - audio.currentTime;
      this.driftMs = Math.round(diff * 1000);

      if (Math.abs(diff) > 0.3) {
        try {
          audio.currentTime = Math.max(0, target);
        } catch {
          /* ignore */
        }
        audio.playbackRate = 1;
      } else if (state.playing) {
        const rate = 1 + clamp(diff * 0.4, -0.08, 0.08);
        audio.playbackRate = Math.abs(rate - 1) < 0.012 ? 1 : rate;
      }
    }

    if (state.playing) {
      if (audio.paused) void this.tryPlay();
    } else {
      if (!audio.paused) audio.pause();
      audio.playbackRate = 1;
    }
  }

  stop() {
    const audio = this.audio;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute("src");
    try {
      audio.load();
    } catch {
      /* ignore */
    }
    this.loadedId = null;
    this.target = 0;
    this.driftMs = 0;
  }

  currentTime(): number {
    return this.audio?.currentTime ?? 0;
  }
}
