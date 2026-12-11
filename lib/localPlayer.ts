/**
 * Plays audio blobs straight from IndexedDB through an <audio> element.
 * Kept separate from the synth engine: the synth schedules Web Audio nodes,
 * this streams a real file the user provided. Both publish "now playing" ids
 * so the UI can treat them identically.
 */
export class LocalPlayer {
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private listeners = new Set<(id: string | null) => void>();

  currentId: string | null = null;
  volume = 0.95;

  subscribe(fn: (id: string | null) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) fn(this.currentId);
  }

  async play(artistId: string, blob: Blob) {
    if (this.currentId === artistId && this.audio && !this.audio.paused) return;

    this.stop();

    let url: string;
    try {
      url = URL.createObjectURL(blob);
    } catch {
      return;
    }

    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = this.volume;
    audio.src = url;

    audio.addEventListener("ended", () => {
      this.release();
      this.currentId = null;
      this.emit();
    });
    audio.addEventListener("error", () => {
      // Corrupt or unsupported file: fail quietly rather than trapping the UI.
      this.stop();
    });

    this.audio = audio;
    this.url = url;
    this.currentId = artistId;

    try {
      await audio.play();
      this.emit();
    } catch {
      // Blocked (autoplay policy) or unsupported — reset without claiming playback.
      this.release();
      this.currentId = null;
      this.emit();
    }
  }

  private release() {
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute("src");
        this.audio.load();
      } catch {
        /* ignore */
      }
      this.audio = null;
    }
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = null;
    }
  }

  stop() {
    const wasPlaying = this.currentId !== null;
    this.release();
    this.currentId = null;
    if (wasPlaying) this.emit();
  }

  toggle(artistId: string, blob: Blob) {
    if (this.currentId === artistId) this.stop();
    else void this.play(artistId, blob);
  }

  isPlaying(artistId: string) {
    return this.currentId === artistId;
  }

  /** Current playhead, for progress UI. */
  position(): { time: number; duration: number } {
    if (!this.audio) return { time: 0, duration: 0 };
    return {
      time: Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
    };
  }
}

let instance: LocalPlayer | null = null;

export function getLocalPlayer(): LocalPlayer {
  if (!instance) instance = new LocalPlayer();
  return instance;
}
