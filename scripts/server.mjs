/**
 * SyncBeat server.
 *
 * One process that:
 *   1. serves the app (Next dev in development, the static export in production)
 *   2. stores the music library on this machine (library/files)
 *   3. streams audio with HTTP range support
 *   4. runs the WebSocket sync hub that keeps every connected speaker on the
 *      same millisecond of the same song
 *
 * Everything is LAN-local: no external services, no accounts, no internet.
 *
 *   node scripts/server.mjs --dev     # Next dev + sync hub on :3000
 *   node scripts/server.mjs           # static export + sync hub on :4173
 */
import { createServer } from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { hostname, networkInterfaces } from "node:os";
import { WebSocketServer } from "ws";

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, "out");
const LIB = join(ROOT, "library");
const FILES = join(LIB, "files");
const INDEX = join(LIB, "index.json");
const DEV = process.argv.includes("--dev");
const PORT = Number(process.env.PORT || (DEV ? 3000 : 4173));

mkdirSync(FILES, { recursive: true });

/* -------------------------------------------------------------------------- */
/* Library                                                                    */
/* -------------------------------------------------------------------------- */

const MIME_BY_EXT = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/opus",
  ".flac": "audio/flac",
  ".webm": "audio/webm",
  ".3gp": "audio/3gpp",
};

const EXT_BY_MIME = {
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/mp4": ".m4a",
  "audio/aac": ".aac",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/ogg": ".ogg",
  "audio/opus": ".opus",
  "audio/flac": ".flac",
  "audio/webm": ".webm",
};

function loadIndex() {
  try {
    const parsed = JSON.parse(readFileSync(INDEX, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveIndex(list) {
  writeFileSync(INDEX, JSON.stringify(list, null, 2));
}

/** Public shape sent to clients (never leaks filesystem paths). */
function publicTrack(track) {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album || "",
    genre: track.genre || "",
    name: track.name,
    mime: track.mime,
    size: track.size,
    duration: track.duration,
    durationMs: Math.round((track.duration || 0) * 1000),
    addedAt: track.addedAt,
    url: `/api/audio/${track.id}`,
  };
}

let tracks = loadIndex();
let libraryRev = 1;

const trackById = (id) => tracks.find((t) => t.id === id) ?? null;

const decodeHeader = (value) => {
  if (!value) return "";
  try {
    return decodeURIComponent(String(value));
  } catch {
    return String(value);
  }
};

function safeExt(name, mime) {
  const fromName = extname(String(name || "")).toLowerCase();
  if (MIME_BY_EXT[fromName]) return fromName;
  return EXT_BY_MIME[String(mime || "").toLowerCase()] ?? ".mp3";
}

/* -------------------------------------------------------------------------- */
/* Room state                                                                 */
/* -------------------------------------------------------------------------- */

const devices = new Map(); // deviceId -> { id, name, joinedAt, ws }
const volumes = new Map(); // deviceId -> 0..1

const state = {
  trackId: null,
  playing: false,
  positionMs: 0,
  updatedAt: Date.now(),
  durationMs: 0,
  queue: [],
  volume: 0.8,
  sleepUntil: null,
  host: null,
  rev: 0,
};

let sleepTimer = null;

function positionNow() {
  return state.playing
    ? Math.max(0, state.positionMs + (Date.now() - state.updatedAt))
    : state.positionMs;
}

function stateSnapshot(bump = true) {
  return {
    trackId: state.trackId,
    playing: state.playing,
    positionMs: positionNow(),
    updatedAt: Date.now(),
    durationMs: state.durationMs,
    queue: [...state.queue],
    volume: state.volume,
    volumes: Object.fromEntries(volumes),
    sleepUntil: state.sleepUntil,
    host: state.host,
    rev: bump ? (state.rev += 1) : state.rev,
    serverTime: Date.now(),
  };
}

/**
 * Registers a speaker. Socket clients pass their WebSocket; browsers that fall
 * back to HTTP polling (no WebSocket through the network) pass null and are
 * expired after 20 s without a request.
 */
function joinDevice(rawId, rawName, ws, announce = true) {
  const id = String(rawId || "").slice(0, 64) || `dev_${Math.random().toString(36).slice(2, 8)}`;
  const name = String(rawName || "").trim().slice(0, 32) || "Speaker";
  const existing = devices.get(id);
  if (existing && existing.ws && existing.ws !== ws) {
    try {
      existing.ws.close();
    } catch {
      /* ignore */
    }
  }
  devices.set(id, { id, name, joinedAt: Date.now(), lastSeen: Date.now(), ws });
  if (!state.host) state.host = id;
  if (!volumes.has(id)) volumes.set(id, state.volume);
  if (announce) broadcastDevices();
  return devices.get(id);
}

function deviceList() {
  return [...devices.values()].map((device) => ({
    id: device.id,
    name: device.name,
    host: device.id === state.host,
    volume: volumes.get(device.id) ?? state.volume,
  }));
}

/* -------------------------------------------------------------------------- */
/* WebSocket hub                                                              */
/* -------------------------------------------------------------------------- */

const wss = new WebSocketServer({ noServer: true });

function send(ws, message) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(message));
}

function broadcast(message) {
  for (const device of devices.values()) send(device.ws, message);
}

function broadcastState() {
  broadcast({ t: "state", state: stateSnapshot() });
}

function broadcastDevices() {
  broadcast({ t: "devices", devices: deviceList() });
}

function currentTrack() {
  return trackById(state.trackId);
}

function loadTrack(track) {
  state.trackId = track.id;
  state.durationMs = Math.round((track.duration || 0) * 1000);
  state.positionMs = 0;
  state.updatedAt = Date.now();
}

function advance() {
  const nextId = state.queue.shift();
  const next = nextId ? trackById(nextId) : null;
  if (next) {
    loadTrack(next);
    state.playing = true;
  } else {
    state.playing = false;
    state.positionMs = state.durationMs || 0;
    state.updatedAt = Date.now();
  }
}

function setSleep(minutes) {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) {
    state.sleepUntil = null;
    return;
  }
  const ms = Math.min(mins, 600) * 60_000;
  state.sleepUntil = Date.now() + ms;
  sleepTimer = setTimeout(() => {
    state.positionMs = positionNow();
    state.playing = false;
    state.updatedAt = Date.now();
    state.sleepUntil = null;
    sleepTimer = null;
    broadcastState();
  }, ms);
}

function applyCommand(device, msg) {
  const value = Number(msg.value);
  switch (msg.action) {
    case "play": {
      if (!state.trackId && state.queue.length > 0) {
        advance();
        break;
      }
      if (!state.trackId) break;
      state.playing = true;
      state.updatedAt = Date.now();
      break;
    }
    case "pause":
      state.positionMs = positionNow();
      state.playing = false;
      state.updatedAt = Date.now();
      break;
    case "seek": {
      const position = Number(msg.positionMs);
      const max = state.durationMs > 0 ? state.durationMs : Infinity;
      state.positionMs = Number.isFinite(position) ? Math.min(Math.max(0, position), max) : 0;
      state.updatedAt = Date.now();
      break;
    }
    case "next":
      advance();
      break;
    case "prev":
      state.positionMs = 0;
      state.updatedAt = Date.now();
      break;
    case "load": {
      const track = trackById(msg.trackId);
      if (track) {
        loadTrack(track);
        state.playing = true;
        state.host = state.host ?? device.id;
      }
      break;
    }
    case "enqueue": {
      const track = trackById(msg.trackId);
      if (track) state.queue.push(track.id);
      break;
    }
    case "dequeue": {
      const index = Number(msg.index);
      if (Number.isInteger(index) && index >= 0 && index < state.queue.length) {
        state.queue.splice(index, 1);
      }
      break;
    }
    case "clearQueue":
      state.queue = [];
      break;
    case "volume":
      if (Number.isFinite(value)) state.volume = Math.min(1, Math.max(0, value));
      break;
    case "deviceVolume": {
      if (Number.isFinite(value) && msg.deviceId) {
        volumes.set(String(msg.deviceId), Math.min(1, Math.max(0, value)));
      }
      break;
    }
    case "sleep":
      setSleep(msg.minutes);
      break;
    case "rename": {
      const name = String(msg.name || "").trim().slice(0, 32);
      if (name) {
        const entry = devices.get(device.id);
        if (entry) entry.name = name;
        broadcastDevices();
      }
      break;
    }
    case "ended":
      // Only the host reports end-of-track; everyone else is following it.
      if (device.id === state.host) advance();
      break;
    default:
      return;
  }
  broadcastState();
}

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    try {
      handleSocketMessage(ws, msg);
    } catch (error) {
      console.error("socket message failed:", error instanceof Error ? error.message : error);
    }
  });

  ws.on("close", () => {
    if (!ws.deviceId) return;
    const known = devices.get(ws.deviceId);
    // Only remove if this socket is still the current one for that device.
    if (known && known.ws === ws) {
      devices.delete(ws.deviceId);
      volumes.delete(ws.deviceId);
      if (state.host === ws.deviceId) {
        const next = devices.values().next();
        state.host = next.done ? null : next.value.id;
      }
      broadcastDevices();
      broadcastState();
    }
  });
});

function handleSocketMessage(ws, msg) {
  if (msg.t === "ping") {
    send(ws, { t: "pong", t0: msg.t0, t1: Date.now() });
    return;
  }

  if (msg.t === "hello") {
    const device = joinDevice(msg.deviceId, msg.name, ws, false);
    ws.deviceId = device.id;

    send(ws, {
      t: "welcome",
      you: { id: device.id, name: device.name },
      devices: deviceList(),
      state: stateSnapshot(),
      library: { rev: libraryRev, count: tracks.length },
    });
    broadcastDevices();
    broadcastState();
    return;
  }

  const device = ws.deviceId ? devices.get(ws.deviceId) : null;
  if (!device) return;

  if (msg.t === "cmd") {
    applyCommand(device, msg);
    broadcastDevices();
  }
}

setInterval(() => {
  const cutoff = Date.now() - 20_000;
  let dropped = false;
  for (const [id, device] of devices) {
    if (!device.ws && (device.lastSeen ?? 0) < cutoff) {
      devices.delete(id);
      volumes.delete(id);
      if (state.host === id) {
        const next = devices.values().next();
        state.host = next.done ? null : next.value.id;
      }
      dropped = true;
    }
  }
  if (dropped) broadcastDevices();

  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      /* ignore */
    }
  }
}, 30_000).unref();

function notifyLibrary() {
  libraryRev += 1;
  broadcast({ t: "library", library: { rev: libraryRev, count: tracks.length } });
}

/* -------------------------------------------------------------------------- */
/* HTTP                                                                       */
/* -------------------------------------------------------------------------- */

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function readBody(req, limitBytes = 512 * 1024 * 1024) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error("File is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolvePromise(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const body = await readBody(req, 256 * 1024);
  if (!body.length) return {};
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return {};
  }
}

async function handleApi(req, res, url) {
  const path = url.pathname;

  // HTTP fallback for networks (and proxies) that drop WebSockets: the same
  // room state, read by polling and written with plain POSTs.
  if (path === "/api/hello" && req.method === "POST") {
    const body = await readJson(req);
    const device = joinDevice(body.deviceId, body.name, null);
    return json(res, 200, {
      you: { id: device.id, name: device.name },
      devices: deviceList(),
      state: stateSnapshot(false),
      library: { rev: libraryRev, count: tracks.length },
    });
  }

  if (path === "/api/state" && req.method === "GET") {
    const id = url.searchParams.get("deviceId");
    const known = id ? devices.get(id) : null;
    if (known) known.lastSeen = Date.now();
    return json(res, 200, {
      state: stateSnapshot(false),
      devices: deviceList(),
      library: { rev: libraryRev, count: tracks.length },
    });
  }

  if (path === "/api/command" && req.method === "POST") {
    const body = await readJson(req);
    // `deviceId` is the command target (e.g. remote volume); `speakerId` is who sent it.
    const device = joinDevice(body.speakerId || body.deviceId, body.name, null, false);
    applyCommand(device, body);
    return json(res, 200, { ok: true, state: stateSnapshot(false), devices: deviceList() });
  }

  if (path === "/api/network" && req.method === "GET") {
    return json(res, 200, { port: PORT, interfaces: networkInfo() });
  }

  if (path === "/api/health" && req.method === "GET") {
    return json(res, 200, { ok: true, tracks: tracks.length, devices: devices.size, appleTouch: false });
  }

  if (path === "/api/tracks" && req.method === "GET") {
    return json(res, 200, { tracks: tracks.map(publicTrack), rev: libraryRev });
  }

  if (path === "/api/tracks" && req.method === "POST") {
    try {
      const body = await readBody(req);
      if (!body.length) return json(res, 400, { error: "Empty upload" });

      const name = decodeHeader(req.headers["x-file-name"]) || "track";
      const title = decodeHeader(req.headers["x-title"]) || name.replace(/\.[a-z0-9]+$/i, "");
      const artist = decodeHeader(req.headers["x-artist"]);
      const album = decodeHeader(req.headers["x-album"]);
      const genre = decodeHeader(req.headers["x-genre"]);
      const mime = decodeHeader(req.headers["x-file-type"]) || "audio/mpeg";
      const duration = Number(decodeHeader(req.headers["x-duration"])) || 0;

      const id = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const ext = safeExt(name, mime);
      const file = `${id}${ext}`;
      writeFileSync(join(FILES, file), body);

      const track = {
        id,
        title: title.slice(0, 120),
        artist: artist.slice(0, 120),
        album: album.slice(0, 120),
        genre: genre.slice(0, 60),
        name: name.slice(0, 200),
        mime: mime.startsWith("audio/") ? mime : (MIME_BY_EXT[ext] ?? "audio/mpeg"),
        size: body.length,
        duration,
        addedAt: Date.now(),
        file,
      };
      tracks.push(track);
      saveIndex(tracks);
      notifyLibrary();
      return json(res, 201, { track: publicTrack(track) });
    } catch (error) {
      return json(res, 500, { error: error instanceof Error ? error.message : "Upload failed" });
    }
  }

  if (path.startsWith("/api/tracks/") && req.method === "DELETE") {
    const id = path.split("/").pop();
    const track = trackById(id);
    if (!track) return json(res, 404, { error: "Not found" });
    try {
      unlinkSync(join(FILES, track.file));
    } catch {
      /* file may already be gone */
    }
    tracks = tracks.filter((t) => t.id !== id);
    saveIndex(tracks);
    state.queue = state.queue.filter((qid) => qid !== id);
    if (state.trackId === id) {
      state.trackId = null;
      state.playing = false;
      state.positionMs = 0;
      state.durationMs = 0;
      state.updatedAt = Date.now();
      broadcastState();
    }
    notifyLibrary();
    return json(res, 200, { ok: true });
  }

  if (path.startsWith("/api/audio/") && req.method === "GET") {
    const id = path.split("/").pop();
    const track = trackById(id);
    if (!track) return json(res, 404, { error: "Not found" });

    const filePath = join(FILES, track.file);
    if (!existsSync(filePath)) return json(res, 404, { error: "File missing" });

    const stat = statSync(filePath);
    const type = track.mime || MIME_BY_EXT[extname(filePath)] || "application/octet-stream";
    const range = req.headers.range;

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match && match[1] ? Number(match[1]) : 0;
      const end = match && match[2] ? Number(match[2]) : stat.size - 1;
      if (start >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "Content-Type": type,
        "Content-Length": end - start + 1,
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      });
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  return json(res, 404, { error: "Unknown endpoint" });
}

const STATIC_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  let filePath = join(OUT, normalize(pathname));
  if (!filePath.startsWith(OUT + sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    const html = join(OUT, `${pathname.replace(/\/$/, "")}.html`);
    filePath = existsSync(html) ? html : join(OUT, "index.html");
  }
  if (!existsSync(filePath)) {
    res.writeHead(404).end("Build the app first: npm run build");
    return;
  }

  const ext = extname(filePath);
  res.writeHead(200, {
    "Content-Type": STATIC_TYPES[ext] ?? "application/octet-stream",
    "Cache-Control": ext === ".html" || filePath.endsWith("sw.js") ? "no-cache" : "public, max-age=3600",
  });
  createReadStream(filePath).pipe(res);
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */

let nextHandler = null;
if (DEV) {
  const { default: next } = await import("next");
  const app = next({ dev: true, dir: ROOT });
  await app.prepare();
  nextHandler = app.getRequestHandler();
} else if (!existsSync(join(OUT, "index.html"))) {
  console.warn("! No static build found. Run `npm run build` first, or use --dev.");
}

/** Every address a speaker could use to reach this machine. */
function networkInfo() {
  const list = [];
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const address = entry.address;
      // Android hotspots hand out 192.168.43.x, iPhones 172.20.10.x.
      const hotspot = /^192\.168\.43\./.test(address) || /^172\.20\.10\./.test(address);
      const priv =
        hotspot ||
        /^10\./.test(address) ||
        /^192\.168\./.test(address) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(address);
      list.push({ name, address, url: `http://${address}:${PORT}/`, private: priv, hotspot });
    }
  }
  // Real networks first; link-local (169.254.x) last, it usually means no DHCP.
  list.sort((a, b) => Number(b.private) - Number(a.private));
  return list;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url).catch(() => {
      if (!res.headersSent) json(res, 500, { error: "Server error" });
    });
    return;
  }
  if (nextHandler) {
    nextHandler(req, res);
    return;
  }
  serveStatic(req, res, url);
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`\n  SyncBeat ${DEV ? "(dev)" : "(static)"} → http://localhost:${PORT}`);

  const interfaces = networkInfo();
  if (interfaces.length === 0) {
    console.log("  No network interface found — connect to Wi-Fi or a hotspot first.");
  } else {
    console.log("  Speakers on the same Wi-Fi or hotspot open:");
    for (const entry of interfaces) {
      const kind = entry.hotspot ? "mobile hotspot" : entry.private ? "Wi-Fi" : "network";
      console.log(`    ${entry.name.padEnd(10)} ${entry.url}  (${kind})`);
    }
  }

  console.log(`  Library: ${tracks.length} track${tracks.length === 1 ? "" : "s"} in ${LIB}`);
  console.log("  No internet required: everything above is local.\n");

  announce();
});

/**
 * Advertise `_syncbeat._tcp` on the LAN so the Android speaker app can find
 * this machine without anyone typing an IP. Best effort: if multicast is not
 * available, the HTTP routes still work.
 */
let bonjour = null;

async function announce() {
  try {
    const { Bonjour } = await import("bonjour-service");
    bonjour = new Bonjour();
    bonjour.publish({
      name: `SyncBeat on ${hostname()}`.slice(0, 63),
      type: "syncbeat",
      port: PORT,
      txt: { app: "syncbeat", path: "/" },
    });
  } catch (error) {
    console.warn(
      "  mDNS announcement skipped:",
      error instanceof Error ? error.message : String(error),
    );
  }
}

function shutdown() {
  try {
    bonjour?.destroy();
  } catch {
    /* ignore */
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
