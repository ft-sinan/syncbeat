# SyncBeat

A local, offline, multi-room music player — the idea behind SoundSeeder
(`com.kattwinkel.android.soundseeder.player`), built twice from one codebase:

| You have | What you run | How devices join |
| --- | --- | --- |
| **Phones only** | The SyncBeat Android app | Open it, press **Host from this phone**. Other phones open the app and find the group by itself. No computer, no IP addresses. |
| **A computer** | `npm run dev` or `npm run start` | Other devices open the address it prints (or scan the QR code) in a browser. |

Either way one device keeps the music and the clock, everyone else follows it. Press play once: every
speaker starts on the same millisecond and stays there through pauses, seeks and track changes.

- **Your files, your disk.** Songs are imported into a library folder on the machine running SyncBeat
  and streamed over the LAN with HTTP range requests. Nothing is uploaded anywhere.
- **No internet.** No accounts, no cloud, no CDN fonts, no telemetry. The sync socket and the audio
  both live on the local network.
- **Real sync, not "roughly together".** The server stamps the room clock; each browser estimates the
  offset with a ping/pong loop and keeps the best of the last seven samples. Drift under 300 ms is
  corrected by a small `playbackRate` nudge (inaudible); larger drift is a seek.
- **Remote control.** Any device can play, pause, seek, skip, queue, change the sleep timer and set
  the volume of *every other* speaker.

```bash
npm install
npm run dev        # Next dev + sync hub on http://localhost:3000
npm run offline    # build the static app, then serve it on http://localhost:4173
npm run typecheck
npm run smoke      # renders every view, then boots the server and tests the API + sync hub
```

The server prints the addresses to open on other devices at boot:

```
  SyncBeat (static) → http://localhost:4173
  Other devices on this Wi-Fi → http://192.168.1.20:4173
  Library: 3 tracks in /path/to/syncbeat/library
```

---

## Native engine (`live/`)

`live/` holds the next generation, `app.syncbeat.live`: a Kotlin engine that decodes local files on
the host phone and streams timestamped 20 ms PCM chunks to every speaker over TCP, with NTP-style
clock sync, a 400 ms jitter buffer, QR/NSD join and a self-hosted APK download page. See
[`live/README.md`](live/README.md). The web player and the WebView APK described above still work
and are unchanged.

## The Android app

`android/` is the whole product on a phone, not a thin client: the APK bundles this repo's web player
(`npm run build` output, packed into `assets/web.zip` by Gradle) **and** a small server written in
plain Java — `SyncServer`/`Room`/`Library` — that stores the music, streams it, and runs the same room
API the browser build talks to. The zip is unpacked into app storage on startup, because aapt rewrites
asset paths and silently drops `_next/` when the export is shipped loose.

- **Host from this phone** starts a `ServerSocket` on port 4173 (next free port if taken), points the
  WebView at `http://127.0.0.1:<port>/`, and advertises `_syncbeat._tcp` over Android's NSD.
- **Other phones** open the app, browse for `_syncbeat._tcp`, and join by service name. Nobody types
  an IP; if a group is already up when the app opens, it joins automatically.
- **Music** comes from the system file picker (`<input type="file">` in the web UI is wired to
  `ACTION_GET_CONTENT`), is copied into the app's private storage, and is served with HTTP range
  requests. Files never leave the phone except as local audio streams.
- **Sync** works over the same HTTP routes with the client's polling transport: the phone stamps every
  state with `serverTime`, each device estimates its offset, and drift is corrected by playbackRate
  nudges. (There is no WebSocket server in the APK — the hosted page sets
  `window.__SYNCBEAT_TRANSPORT__ = 'http'` so the client skips straight to polling.)

### Download

Every build of this repo is published here (debug-signed APK, `app.syncbeat.speaker`):

**https://github.com/ft-sinan/syncbeat/releases/download/apk-latest/syncbeat-android.apk**

The release notes carry the build's own `aapt` badging, `apksigner` result and sha256 so the file can
be checked before installing. Sideload it: allow "install unknown apps" for the browser or file
manager, then open the APK. Play Store listings need your own keystore.

### Build it yourself

Open `android/` in Android Studio (it bundles `../out` automatically if you ran `npm run build`), or:

```bash
gh workflow run android.yml --ref main     # Actions tab → Android APK → Run workflow
gh run download -n syncbeat-apk            # -> app-debug.apk
```

### Limits worth knowing

- Playback lives in the WebView, so Android may pause it when the app is fully backgrounded. Keep the
  app open (the screen stays awake while it is), or use the browser version on a laptop for long
  sessions. A foreground media service would be the next step.
- Discovery uses NSD/mDNS. A hotspot with client isolation, or a network that blocks multicast, will
  hide the host; that is the only case where the phones cannot see each other.

## How it works

```
phone ─┐
tablet ─┼── HTTP ──▶ scripts/server.mjs ──▶ library/files/*.mp3
TV ─────┘   WS  ──▶   (room clock, queue, volumes)
```

`scripts/server.mjs` is a single Node process that does four jobs:

1. serves the app (Next in development, the static `out/` export in production),
2. stores the library (`library/index.json` + `library/files/`),
3. streams audio with `Range` support so seeking works on every device,
4. runs the WebSocket sync hub on `/ws`.

## Wi-Fi or mobile hotspot

SyncBeat only needs a network that both devices are on — no router, no internet.

**Home Wi-Fi.** Run SyncBeat on the computer or laptop, then open the printed address on the phones:

```
  Speakers on the same Wi-Fi or hotspot open:
    wlan0       http://192.168.1.20:4173  (Wi-Fi)
```

**Mobile hotspot.** Turn the hotspot on from a phone and join it from the machine running SyncBeat;
every other device joins the same hotspot. The server prints *every* interface it is reachable at,
including the hotspot address itself (`192.168.43.1` on Android, `172.20.10.1` from an iPhone) when
it is the hotspot host.

In the app, **Speakers → Add a speaker** shows a QR code of the address the next device should open,
plus a copyable row per network interface. Scan it with a phone camera and that phone is a speaker.

Two notes that save time on hotspots:

- Some hotspots isolate clients from each other. If a device cannot reach the address, turn off
  client isolation, or run SyncBeat on the phone that owns the hotspot.
- Over plain `http://` on a LAN the service worker does not register (browsers only allow it on
  secure origins), so "install to home screen" caching is skipped. Playback and sync are unaffected.
- If the phone asks to allow local network access, allow it.

### Sync protocol

```jsonc
// client → server
{ "t": "hello", "deviceId": "…", "name": "Kitchen" }
{ "t": "ping", "t0": 1734000000000 }
{ "t": "cmd", "action": "play" }        // play | pause | seek | next | prev | load | enqueue
                                        // dequeue | clearQueue | volume | deviceVolume | sleep
                                        // rename | ended
// server → client
{ "t": "welcome", "you": {…}, "devices": [...], "state": {…}, "library": {…} }
{ "t": "state", "state": { "trackId", "playing", "positionMs", "updatedAt",
                           "durationMs", "queue", "volume", "volumes", "sleepUntil",
                           "host", "rev", "serverTime" } }
{ "t": "devices", "devices": [...] }
{ "t": "library", "library": { "rev", "count" } }
{ "t": "pong", "t0": ..., "t1": ... }
```

`serverTime` in every state broadcast is what makes the group a group: clients compute
`offset = t1 + rtt/2 - now` and derive the position from the server's timeline rather than from their
own audio element. Only the host reports `ended`, so track changes happen together.

### Library API

| Method   | Route              | Notes                                                              |
| -------- | ------------------ | ------------------------------------------------------------------ |
| `GET`    | `/api/health`      | `{ ok, tracks, devices }`                                          |
| `GET`    | `/api/tracks`      | Library list                                                       |
| `POST`   | `/api/tracks`      | Body = file bytes; `x-file-name`, `x-title`, `x-artist`, `x-album`, `x-genre`, `x-file-type`, `x-duration` (all URI-encoded) |
| `DELETE` | `/api/tracks/:id`  | Removes the file and the index entry                               |
| `GET`    | `/api/audio/:id`   | `206` + `Content-Range`, `Accept-Ranges: bytes`                    |

Supported: mp3, m4a, mp4, aac, wav, ogg, opus, flac, webm, 3gp.

Tags are read in the browser *before* upload (`lib/metadata.ts` parses ID3v2 title/artist/album/genre
and probes the real duration), so the server never has to decode audio.

---

## Files worth knowing

| Path                | What it is                                                                |
| ------------------- | ------------------------------------------------------------------------- |
| `scripts/server.mjs`| Computer-side server: app files + library API + WebSocket sync hub         |
| `android/…/SyncServer.java` | The same server on the phone (HTTP + range streaming + room API)    |
| `android/…/Room.java` | Room clock, queue, volumes, sleep timer, ported from `server.mjs`       |
| `android/…/Nsd.java` | `_syncbeat._tcp` advertising and discovery, so phones join by name       |
| `lib/sync.ts`       | `SyncClient`: socket, reconnect, clock offset, commands                    |
| `lib/player.ts`     | `SyncPlayer`: the `<audio>` element, drift correction, autoplay unlock     |
| `lib/metadata.ts`   | ID3v2 reader, filename fallback, duration probe                            |
| `lib/demoAudio.ts`  | Renders a real WAV demo track offline, for testing sync on two tabs        |
| `lib/covers.ts`     | Deterministic generative cover art per track (no image files needed)       |
| `components/`       | `AppShell`, `PlayerView`, `LibraryView`, `SpeakersView`, `JoinPanel` (QR)  |
| `public/sw.js`      | Offline shell cache — never caches `/api/*` or `/ws`                       |

## Differences from SoundSeeder

Same core idea, different runtime: this is a web app, so a "speaker" is a browser tab rather than the
native Android speaker app. Radio stations and UPnP/DLNA browsing are not included, because both need
the internet or a discovery stack that would break the offline promise. Everything else in the list —
synced playback, party-style grouping, per-speaker volume, remote control, queue, sleep timer — is
here, with no 2-speaker limit.
