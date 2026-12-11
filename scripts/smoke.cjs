/**
 * SyncBeat smoke test.
 *
 * There is no browser in the sandbox, so we check three things that break real
 * apps but never show up in a type error:
 *
 *   1. render     — every view, with real props, including empty states
 *   2. parsers    — ID3 tags, filenames, formatting, WAV rendering
 *   3. runtime    — boot scripts/server.mjs and exercise the library API and the
 *                   WebSocket sync hub with two clients
 *
 * Run with: npm run smoke
 */
const path = require("path");
const Module = require("module");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, ".smoke");

const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) return original.call(this, path.join(OUT, request.slice(2)), ...rest);
  return original.call(this, request, ...rest);
};

const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const { DEMO_TRACKS } = require(path.join(OUT, "lib/data"));
const { renderDemoTrack, demoFileName } = require(path.join(OUT, "lib/demoAudio"));
const { readTags, parseFileName, isAudioFile } = require(path.join(OUT, "lib/metadata"));
const { formatBytes, formatDuration, formatClock } = require(path.join(OUT, "lib/format"));
const { coverFor } = require(path.join(OUT, "lib/covers"));

const load = (file, name) => require(path.join(OUT, "components", file))[name];
const AppShell = load("AppShell", "AppShell");
const PlayerView = load("PlayerView", "PlayerView");
const LibraryView = load("LibraryView", "LibraryView");
const SpeakersView = load("SpeakersView", "SpeakersView");
const CoverArt = load("CoverArt", "CoverArt");

let failures = 0;
const fail = (message) => {
  failures += 1;
  console.log(`  FAIL ${message}`);
};

const check = (name, element, mustInclude = []) => {
  try {
    const html = renderToStaticMarkup(element);
    if (html.length < 20) throw new Error("output suspiciously small");
    for (const needle of mustInclude) {
      if (!html.includes(needle)) throw new Error(`missing expected copy: ${needle}`);
    }
    console.log(`  ok  ${name}`);
    return html;
  } catch (error) {
    fail(`${name} — ${error.message}`);
    return "";
  }
};

const noop = () => {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -------------------------------------------------------------------------- */
/* fixtures                                                                   */
/* -------------------------------------------------------------------------- */

const track = {
  id: "tr_smoke",
  title: "Midnight Drive",
  artist: "A Friend's Band",
  album: "Basement Tapes",
  genre: "r&b",
  name: "A Friend's Band - Midnight Drive.mp3",
  mime: "audio/mpeg",
  size: 5 * 1024 * 1024,
  duration: 214,
  durationMs: 214000,
  addedAt: 1,
  url: "/api/audio/tr_smoke",
};

const roomState = {
  trackId: track.id,
  playing: true,
  positionMs: 42000,
  updatedAt: Date.now(),
  durationMs: track.durationMs,
  queue: ["tr_second"],
  volume: 0.8,
  volumes: { dev_phone: 0.65, dev_tv: 0.35 },
  sleepUntil: null,
  host: "dev_phone",
  rev: 12,
};

const second = { ...track, id: "tr_second", title: "Tide", artist: "SyncBeat demo" };

const devices = [
  { id: "dev_phone", name: "Pixel 7", host: true, volume: 0.65 },
  { id: "dev_tv", name: "Living room TV", host: false, volume: 0.35 },
];

const playerProps = {
  state: roomState,
  track,
  queue: [second],
  devices,
  myId: "dev_phone",
  positionMs: 42000,
  durationMs: track.durationMs,
  myVolume: 0.65,
  sleepRemainingMs: null,
  blocked: false,
  onPlay: noop,
  onPause: noop,
  onNext: noop,
  onPrev: noop,
  onSeek: noop,
  onLoad: noop,
  onDequeue: noop,
  onClearQueue: noop,
  onVolume: noop,
  onSleep: noop,
  onUnlock: noop,
  onBrowseLibrary: noop,
  onShowSpeakers: noop,
};

/* -------------------------------------------------------------------------- */
/* render                                                                     */
/* -------------------------------------------------------------------------- */

console.log("rendering views…");

check("CoverArt", React.createElement(CoverArt, { seed: "tr_smoke", title: "Midnight Drive" }), []);
check(
  "PlayerView (empty)",
  React.createElement(PlayerView, { ...playerProps, state: null, track: null, queue: [] }),
  ["Nothing playing yet", "Open library"],
);
check("PlayerView (playing)", React.createElement(PlayerView, { ...playerProps }), [
  "Midnight Drive",
  "Playing on 2 speakers",
  "Up next",
  "Tide",
  "0:42",
]);
check(
  "PlayerView (blocked audio)",
  React.createElement(PlayerView, { ...playerProps, blocked: true, sleepRemainingMs: 600000 }),
  ["enable audio", "10:00"],
);
check(
  "LibraryView (empty)",
  React.createElement(LibraryView, {
    tracks: [],
    uploading: null,
    currentId: null,
    onFiles: noop,
    onPlay: noop,
    onEnqueue: noop,
    onDelete: noop,
    onDemo: noop,
  }),
  ["Add music from this device", "library is empty", "Generate demo track"],
);
check(
  "LibraryView (with a track)",
  React.createElement(LibraryView, {
    tracks: [track],
    uploading: { done: 1, total: 3 },
    currentId: track.id,
    onFiles: noop,
    onPlay: noop,
    onEnqueue: noop,
    onDelete: noop,
    onDemo: noop,
  }),
  ["Midnight Drive", "3:34", "5.0 MB", "Importing 2 of 3"],
);
check(
  "SpeakersView (online)",
  React.createElement(SpeakersView, {
    devices,
    myId: "dev_phone",
    myName: "Pixel 7",
    hostId: "dev_phone",
    pendingMs: 12,
    latencyMs: 6,
    status: "online",
    state: roomState,
    joinUrl: "http://192.168.1.20:3000/",
    sleepRemainingMs: null,
    onRename: noop,
    onDeviceVolume: noop,
    onSleep: noop,
  }),
  ["Group is locked", "Pixel 7", "Living room TV", "Add a speaker", "192.168.1.20:3000", "remote control", "Scan to join", "<svg"],
);
check(
  "SpeakersView (offline)",
  React.createElement(SpeakersView, {
    devices: [],
    myId: "dev_phone",
    myName: "Pixel 7",
    hostId: null,
    pendingMs: 0,
    latencyMs: 0,
    status: "offline",
    state: null,
    joinUrl: "http://192.168.1.20:3000/",
    sleepRemainingMs: null,
    onRename: noop,
    onDeviceVolume: noop,
    onSleep: noop,
  }),
  ["Reconnecting to the group"],
);
check("AppShell (boot)", React.createElement(AppShell), ["SyncBeat", "waking up your speakers"]);

/* -------------------------------------------------------------------------- */
/* parsers                                                                    */
/* -------------------------------------------------------------------------- */

console.log("\nchecking parsers…");

const text = Buffer.from("Midnight Drive", "latin1");
const frame = Buffer.concat([
  Buffer.from("TIT2", "latin1"),
  Buffer.from([0, 0, 0, 1 + text.length]),
  Buffer.from([0, 0]),
  Buffer.from([0]),
  text,
]);
const tagBody = frame;
const syncsafe = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
const id3 = Buffer.concat([Buffer.from("ID3", "latin1"), Buffer.from([3, 0, 0]), Buffer.from(syncsafe(tagBody.length)), tagBody]);

const tags = readTags(id3.buffer.slice(id3.byteOffset, id3.byteOffset + id3.byteLength));
if (tags.title !== "Midnight Drive") fail(`ID3 title parse (got ${JSON.stringify(tags.title)})`);
else console.log("  ok  ID3v2 title frame");

const parsed = parseFileName("03 - A Friend's Band - Midnight Drive.mp3");
if (parsed.artist !== "A Friend's Band" || parsed.title !== "Midnight Drive") {
  fail(`filename parse (${JSON.stringify(parsed)})`);
} else console.log("  ok  filename fallback");

if (!isAudioFile({ name: "song.flac", type: "" })) fail("isAudioFile by extension");
else if (isAudioFile({ name: "notes.txt", type: "text/plain" })) fail("isAudioFile accepts text");
else console.log("  ok  audio file detection");

if (formatBytes(5 * 1024 * 1024) !== "5.0 MB") fail(`formatBytes (${formatBytes(5 * 1024 * 1024)})`);
else if (formatDuration(214) !== "3:34") fail(`formatDuration (${formatDuration(214)})`);
else if (formatClock(600000) !== "10:00") fail(`formatClock (${formatClock(600000)})`);
else console.log("  ok  formatting");

const coverA = coverFor("tr_smoke");
const coverB = coverFor("tr_smoke");
if (coverA.colors.join() !== coverB.colors.join() || coverA.blobs.length !== 3) fail("cover determinism");
else console.log("  ok  cover art is deterministic per track");

/* -------------------------------------------------------------------------- */
/* runtime                                                                    */
/* -------------------------------------------------------------------------- */

async function waitForHealth(port) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return response.json();
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error("server did not become healthy");
}

function openSocket(port) {
  const { WebSocket } = require("ws");
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const inbox = [];
  const waiters = [];
  socket.on("message", (raw) => {
    const message = JSON.parse(String(raw));
    inbox.push(message);
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      if (waiters[i].match(message)) {
        waiters[i].resolve(message);
        waiters.splice(i, 1);
      }
    }
  });
  const next = (match, timeout = 3000) =>
    new Promise((resolve, reject) => {
      const hit = inbox.find(match);
      if (hit) return resolve(hit);
      const timer = setTimeout(() => reject(new Error("timed out waiting for a message")), timeout);
      waiters.push({
        match,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
      });
    });
  const opened = new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  return { socket, inbox, next, opened, send: (message) => socket.send(JSON.stringify(message)) };
}

async function runtime() {
  console.log("\nstarting the server…");
  const port = 4311;
  const child = spawn(process.execPath, ["scripts/server.mjs"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLog = "";
  child.stdout.on("data", (chunk) => {
    serverLog += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    serverLog += String(chunk);
  });

  try {
    const health = await waitForHealth(port);
    if (!health.ok) fail("health endpoint");
    else console.log(`  ok  /api/health (${health.tracks} tracks, ${health.devices} devices)`);

    /* library ------------------------------------------------------------- */

    const audio = Buffer.from("RIFF----WAVEfmt ", "latin1");
    const upload = await fetch(`http://127.0.0.1:${port}/api/tracks`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent("Smoke Test - One Second.wav"),
        "x-title": encodeURIComponent("One Second"),
        "x-artist": encodeURIComponent("Smoke Test"),
        "x-album": encodeURIComponent("Checks"),
        "x-genre": encodeURIComponent("test"),
        "x-file-type": "audio/wav",
        "x-duration": "1.5",
      },
      body: audio,
    });
    if (upload.status !== 201) throw new Error(`upload returned ${upload.status}`);
    const { track: saved } = await upload.json();

    if (saved.title !== "One Second" || saved.artist !== "Smoke Test" || saved.album !== "Checks") {
      fail(`uploaded metadata (${JSON.stringify(saved)})`);
    } else if (saved.durationMs !== 1500) {
      fail(`durationMs (${saved.durationMs})`);
    } else {
      console.log("  ok  upload stores tags and duration");
    }

    const list = await (await fetch(`http://127.0.0.1:${port}/api/tracks`)).json();
    if (!list.tracks.some((item) => item.id === saved.id)) fail("uploaded track missing from /api/tracks");
    else console.log(`  ok  library lists ${list.tracks.length} track(s)`);

    const network = await (await fetch(`http://127.0.0.1:${port}/api/network`)).json();
    if (!Array.isArray(network.interfaces) || network.port !== port) {
      fail(`network info (${JSON.stringify(network).slice(0, 120)})`);
    } else if (!network.interfaces.every((entry) => entry.url.startsWith("http://") && entry.name)) {
      fail("network info is missing interface names or urls");
    } else {
      console.log(`  ok  /api/network lists ${network.interfaces.length} join address(es)`);
    }

    const ranged = await fetch(`http://127.0.0.1:${port}/api/audio/${saved.id}`, {
      headers: { range: "bytes=0-3" },
    });
    const rangeBody = await ranged.text();
    if (ranged.status !== 206 || rangeBody !== "RIFF") fail(`range streaming (${ranged.status} ${rangeBody})`);
    else console.log("  ok  audio streams with HTTP range requests");

    /* sync hub ------------------------------------------------------------ */

    const a = openSocket(port);
    const b = openSocket(port);
    await Promise.all([a.opened, b.opened]);

    a.send({ t: "hello", deviceId: "dev_a", name: "Kitchen" });
    b.send({ t: "hello", deviceId: "dev_b", name: "Bedroom" });

    const welcomeA = await a.next((m) => m.t === "welcome");
    const welcomeB = await b.next((m) => m.t === "welcome");
    if (!welcomeA.you || welcomeA.you.id !== "dev_a") fail("welcome for first client");
    else if (!welcomeA.state || typeof welcomeA.state.serverTime !== "number") fail("welcome carries room clock");
    else if (!welcomeB.devices || welcomeB.devices.length < 2) fail("welcome omits the group");
    else console.log(`  ok  two speakers joined (host ${welcomeB.state.host})`);

    const devicesMessage = await a.next((m) => m.t === "devices" && m.devices.length >= 2);
    if (!devicesMessage.devices.some((device) => device.name === "Bedroom")) fail("device list broadcast");
    else console.log("  ok  device list broadcasts joins");

    a.send({ t: "ping", t0: Date.now() });
    const pong = await a.next((m) => m.t === "pong");
    if (typeof pong.t1 !== "number") fail("pong missing server time");
    else console.log("  ok  clock sync ping/pong");

    a.send({ t: "cmd", action: "load", trackId: saved.id });
    const loaded = await b.next((m) => m.t === "state" && m.state.trackId === saved.id);
    if (!loaded.state.playing) fail("load did not start playback");
    else console.log("  ok  play command reaches every speaker");

    a.send({ t: "cmd", action: "deviceVolume", deviceId: "dev_b", value: 0.25 });
    const volume = await b.next((m) => m.t === "state" && m.state.volumes && m.state.volumes.dev_b === 0.25);
    if (!volume) fail("remote volume");
    else console.log("  ok  remote volume control per speaker");

    a.send({ t: "cmd", action: "enqueue", trackId: saved.id });
    const queued = await b.next((m) => m.t === "state" && Array.isArray(m.state.queue) && m.state.queue.length > 0);
    if (!queued) fail("queue command");
    else console.log("  ok  queue updates broadcast");

    a.send({ t: "cmd", action: "sleep", minutes: 0.5 });
    const sleepy = await b.next((m) => m.t === "state" && typeof m.state.sleepUntil === "number");
    if (!sleepy) fail("sleep timer command");
    else console.log("  ok  sleep timer is shared state");

    b.send({ t: "cmd", action: "rename", name: "Nursery" });
    const renamed = await a.next(
      (m) => m.t === "devices" && m.devices.some((device) => device.name === "Nursery"),
    );
    if (!renamed) fail("rename broadcast");
    else console.log("  ok  speakers can be renamed remotely");

    a.socket.close();
    const remaining = await b.next((m) => m.t === "devices" && m.devices.length === 1, 1500).catch(() => null);
    if (!remaining) fail("leaving speaker is not removed from the group");
    else console.log("  ok  leaving speakers are removed from the group");
    b.socket.close();

    /* HTTP fallback ------------------------------------------------------- */

    const hello = await (
      await fetch(`http://127.0.0.1:${port}/api/hello`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: "http_dev", name: "Hallway" }),
      })
    ).json();
    if (hello.you?.id !== "http_dev" || !hello.state) fail("HTTP hello");
    else if (!hello.devices.some((device) => device.id === "http_dev")) fail("HTTP speaker not in the group");
    else console.log("  ok  HTTP fallback registers a speaker (no WebSocket needed)");

    const polled = await (
      await fetch(`http://127.0.0.1:${port}/api/state?deviceId=http_dev`)
    ).json();
    if (!polled.state || typeof polled.state.serverTime !== "number") fail("HTTP state poll");
    else console.log("  ok  room state is readable over plain HTTP");

    const commanded = await (
      await fetch(`http://127.0.0.1:${port}/api/command`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ speakerId: "http_dev", action: "deviceVolume", deviceId: "http_dev", value: 0.42 }),
      })
    ).json();
    if (commanded.state?.volumes?.http_dev !== 0.42) fail("HTTP command did not apply");
    else console.log("  ok  commands work over plain HTTP");

    const removed = await fetch(`http://127.0.0.1:${port}/api/tracks/${saved.id}`, { method: "DELETE" });
    if (!removed.ok) fail(`delete returned ${removed.status}`);
    else console.log("  ok  tracks can be deleted from the library");
  } catch (error) {
    fail(`runtime — ${error.message}`);
    if (serverLog.trim()) console.log(serverLog.trim().split("\n").slice(-12).join("\n"));
  } finally {
    child.kill("SIGTERM");
  }
}

(async () => {
  /* demo audio ------------------------------------------------------------- */

  try {
    const wav = renderDemoTrack(DEMO_TRACKS[0], 2);
    const bytes = Buffer.from(await wav.arrayBuffer());
    const riff = bytes.toString("ascii", 0, 4);
    const wave = bytes.toString("ascii", 8, 12);
    if (riff !== "RIFF" || wave !== "WAVE" || wav.type !== "audio/wav") {
      throw new Error(`bad wav header (${riff}/${wave}/${wav.type})`);
    }
    if (demoFileName(DEMO_TRACKS[0]) !== "SyncBeat demo - Ember.wav") {
      throw new Error(`unexpected file name (${demoFileName(DEMO_TRACKS[0])})`);
    }
    console.log(`\n  ok  demo track renders a valid WAV (${Math.round(bytes.length / 1024)} KB)`);
  } catch (error) {
    fail(`demo track — ${error.message}`);
  }

  await runtime();

  console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})();
