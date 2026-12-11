import type { Device, LibraryInfo, RoomState, SyncStatus } from "./types";

export interface SyncSnapshot {
  status: SyncStatus;
  state: RoomState | null;
  devices: Device[];
  you: { id: string; name: string } | null;
  library: LibraryInfo | null;
  offset: number;
  rtt: number;
}

export interface Identity {
  id: string;
  name: string;
}

// A speaker is one browser tab. The id lives only as long as the page, so two
// tabs (or two duplicated tabs) on one computer are two independent speakers;
// the name is remembered so they are easy to tell apart.
const NAME_KEY = "syncbeat.name.v1";

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `dev_${Math.random().toString(36).slice(2, 10)}`;
}

function defaultName(): string {
  if (typeof navigator === "undefined") return "Speaker";
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Android phone";
  if (/Macintosh/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "PC";
  if (/Linux/i.test(ua)) return "Linux device";
  return "Speaker";
}

export function saveIdentity(identity: Identity) {
  try {
    window.localStorage.setItem(NAME_KEY, identity.name);
  } catch {
    /* private mode */
  }
}

export function loadIdentity(): Identity {
  if (typeof window === "undefined") return { id: "", name: "" };

  let name = "";
  try {
    name = window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    /* private mode */
  }

  return { id: newId(), name: name || defaultName() };
}

/**
 * WebSocket client for the sync hub.
 *
 * Latency to the server matters far more than wall-clock accuracy, so we
 * estimate the offset between this device's clock and the server's with a
 * ping/pong loop and keep the best (lowest-RTT) sample.
 */
export class SyncClient {
  identity: Identity;
  status: SyncStatus = "connecting";
  state: RoomState | null = null;
  devices: Device[] = [];
  you: { id: string; name: string } | null = null;
  library: LibraryInfo | null = null;
  offset = 0;
  rtt = 0;

  private ws: WebSocket | null = null;
  private listeners = new Set<(snapshot: SyncSnapshot) => void>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private samples: { rtt: number; offset: number }[] = [];
  private attempts = 0;
  private closed = false;
  /** Falls back to HTTP polling when WebSockets are blocked on the network. */
  private http = false;
  private poll: ReturnType<typeof setInterval> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;

  constructor(identity: Identity) {
    this.identity = identity;
  }

  snapshot(): SyncSnapshot {
    return {
      status: this.status,
      state: this.state,
      devices: this.devices,
      you: this.you,
      library: this.library,
      offset: this.offset,
      rtt: this.rtt,
    };
  }

  subscribe(listener: (snapshot: SyncSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  serverNow(): number {
    return Date.now() + this.offset;
  }

  connect() {
    if (this.closed || typeof window === "undefined") return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    // The Android app serves the player from inside the phone and has no
    // WebSocket endpoint; its pages say so, so skip the socket entirely.
    const flag = (window as Window & { __SYNCBEAT_TRANSPORT__?: string }).__SYNCBEAT_TRANSPORT__;
    if (flag === "http" && !this.http) {
      this.http = true;
      void this.httpHello();
      return;
    }

    this.status = "connecting";
    this.emit();

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    } catch {
      this.goOffline();
      return;
    }
    this.ws = socket;

    socket.onopen = () => {
      this.attempts = 0;
      this.send({ t: "hello", deviceId: this.identity.id, name: this.identity.name });
      this.startPing();
    };

    // Some networks and proxies silently drop WebSocket upgrades; if the room
    // never answers, switch to plain HTTP instead of spinning forever.
    this.clearWatchdog();
    this.watchdog = setTimeout(() => {
      this.watchdog = null;
      if (this.status !== "online") this.startHttp();
    }, 3500);

    socket.onmessage = (event) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.handle(message);
    };

    socket.onclose = () => {
      this.ws = null;
      this.stopPing();
      if (this.http) return;
      this.goOffline();
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    };
  }

  private goOffline() {
    const wasOnline = this.status !== "offline";
    this.status = "offline";
    this.you = null;
    this.devices = [];
    if (wasOnline) this.emit();
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer) return;
    const delay = Math.min(5000, 400 * Math.pow(1.8, this.attempts));
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.http) void this.httpHello();
      else this.connect();
    }, delay);
  }

  disconnect() {
    this.closed = true;
    this.stopPing();
    this.stopPolling();
    this.clearWatchdog();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }

  private startPing() {
    this.stopPing();
    this.ping();
    this.pingTimer = setInterval(() => this.ping(), 3000);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private ping() {
    this.send({ t: "ping", t0: Date.now() });
  }

  send(message: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
      return;
    }
    if (this.http && message.t === "cmd") void this.httpCommand(message);
  }

  /* ------------------------------------------------------------- HTTP mode */

  private clearWatchdog() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }

  private startHttp() {
    if (this.http || this.closed) return;
    this.http = true;
    this.clearWatchdog();
    void this.httpHello();
  }

  private async httpHello() {
    try {
      const response = await fetch("/api/hello", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: this.identity.id, name: this.identity.name }),
      });
      if (!response.ok) throw new Error(`hello failed (${response.status})`);
      const data = (await response.json()) as {
        you?: { id: string; name: string };
        devices?: Device[];
        state?: RoomState;
        library?: LibraryInfo;
      };
      this.you = data.you ?? { id: this.identity.id, name: this.identity.name };
      this.devices = data.devices ?? [];
      this.state = data.state ?? this.state;
      this.library = data.library ?? this.library;
      this.status = "online";
      this.emit();
      this.startPolling();
    } catch {
      this.goOffline();
    }
  }

  private startPolling() {
    this.stopPolling();
    this.poll = setInterval(() => void this.httpPoll(), 1200);
  }

  private async httpPoll() {
    const started = Date.now();
    try {
      // The device id keeps this speaker alive in the room while polling.
      const response = await fetch(`/api/state?deviceId=${encodeURIComponent(this.identity.id)}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`poll failed (${response.status})`);
      const data = (await response.json()) as {
        state?: RoomState;
        devices?: Device[];
        library?: LibraryInfo;
      };
      const now = Date.now();
      const rtt = now - started;
      if (data.state?.serverTime) {
        this.rtt = rtt;
        this.offset = data.state.serverTime + rtt / 2 - now;
      }
      this.state = data.state ?? this.state;
      this.devices = data.devices ?? this.devices;
      this.library = data.library ?? this.library;
      this.status = "online";
      this.emit();
    } catch {
      this.stopPolling();
      this.http = false;
      this.goOffline();
    }
  }

  private async httpCommand(message: Record<string, unknown>) {
    const payload: Record<string, unknown> = { ...message, speakerId: this.identity.id, name: this.identity.name };
    delete payload.t;
    try {
      const response = await fetch("/api/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) return;
      const data = (await response.json()) as { state?: RoomState; devices?: Device[] };
      if (data.state) {
        this.state = data.state;
        this.devices = data.devices ?? this.devices;
        this.status = "online";
        this.emit();
      }
    } catch {
      /* the next poll will resynchronise */
    }
  }

  command(action: string, payload: Record<string, unknown> = {}) {
    this.send({ t: "cmd", action, ...payload });
  }

  rename(name: string) {
    const clean = name.trim().slice(0, 32);
    if (!clean) return;
    this.identity = { ...this.identity, name: clean };
    if (this.you) this.you = { ...this.you, name: clean };
    saveIdentity(this.identity);
    this.command("rename", { name: clean });
    this.emit();
  }

  private handle(message: Record<string, unknown>) {
    switch (message.t) {
      case "welcome": {
        this.clearWatchdog();
        this.you = (message.you as { id: string; name: string }) ?? null;
        this.devices = (message.devices as Device[]) ?? [];
        this.state = (message.state as RoomState) ?? null;
        this.library = (message.library as LibraryInfo) ?? null;
        if (this.state?.serverTime) {
          this.offset = this.state.serverTime - Date.now();
        }
        this.status = "online";
        this.samples = [];
        this.emit();
        break;
      }
      case "state": {
        this.state = (message.state as RoomState) ?? this.state;
        this.status = "online";
        this.emit();
        break;
      }
      case "devices": {
        this.devices = (message.devices as Device[]) ?? [];
        this.emit();
        break;
      }
      case "library": {
        this.library = (message.library as LibraryInfo) ?? this.library;
        this.emit();
        break;
      }
      case "pong": {
        const t0 = Number(message.t0);
        const t1 = Number(message.t1);
        if (!Number.isFinite(t0) || !Number.isFinite(t1)) return;
        const now = Date.now();
        const rtt = now - t0;
        const offset = t1 + rtt / 2 - now;
        this.rtt = rtt;
        this.samples.push({ rtt, offset });
        if (this.samples.length > 7) this.samples.shift();
        const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        this.offset = best.offset;
        this.emit();
        break;
      }
      default:
        break;
    }
  }
}
