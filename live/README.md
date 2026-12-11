# SyncBeat Live

A native Android engine for **one phone playing the same song on every phone in the room**, over
the host's own hotspot or home Wi-Fi. No internet, no accounts, no client limit, no ads.

`app.syncbeat.live` (1.1) is written from scratch in Kotlin: MediaExtractor/MediaCodec for decoding,
`AudioTrack` for output, TCP for transport, the platform NSD service for discovery, ZXing for QR.
Nothing from SoundSeeder, and no Snapcast code — this is not a Snapcast fork.

## How synced playback works

1. **Clock first.** The speaker sends `C_PING(t0)`. The host answers `S_PONG(t0, hostNow)` and the
   speaker stamps `t3` on arrival:
   `offset = hostNow − (t0 + rtt/2)` on `SystemClock.elapsedRealtimeNanos()`.
   Nine samples are kept and the **lowest-RTT** one wins, because the shortest round trip is the
   least distorted by Wi-Fi queueing. Pings run every 2.5 s, so drift is corrected continuously.
2. **Timestamped chunks.** The host decodes local files to 16-bit PCM, cuts them into 20 ms chunks,
   and schedules each one on its own monotonic clock:
   `playAt(n) = playAt(n−1) + chunkDuration`, first chunk at `now + 400 ms`.
   Every chunk is a frame: `[type][len][playAt:i64][seq:i32][bytes:i32][pcm]`.
3. **Paced sending.** Chunk *n* is sent exactly one lead time (400 ms) before `playAt(n)`, so every
   speaker holds ~400 ms of audio — enough to absorb Wi-Fi spikes, small enough to stay responsive
   to pause/skip.
4. **Play at the stamp.** The speaker converts `playAt` into its own clock, waits until the chunk is
   60 ms from its deadline, and writes it to a low-latency `AudioTrack`. A chunk that is already
   >60 ms late is dropped rather than played late (a click beats permanent echo). The queue is only
   trimmed if it runs away, and a `S_RESET` flushes it on pause/seek/track change.
5. **Per-device offset.** The delay slider shifts every deadline on that one phone, which is what
   Bluetooth headsets and soundbars need (typically 120–220 ms).

Clock quality is the whole trick: half an RTT of error on a clean hotspot is well under a
millisecond, and the lowest-RTT sample rejects the jittery ones.

## Source screen (SoundSeeder-style layout)

The first screen is a source picker, laid out like the player this project is measured against:

| Row | What it does here |
| --- | --- |
| **Last Playlist** | the persisted queue (`N songs`), tapping it starts hosting |
| **Internal Memory** | the phone's MediaStore library — tabs `SONGS`, `ALBUMS`, `ARTISTS`, `FOLD`, `PLAYLISTS` |
| **Network Devices** | not implemented (no DLNA/UPnP in this build) |
| **HTTP Stream** | not implemented (a live URL cannot be handed a host-clock stamp) |
| **Online Radio** | not implemented; playback is offline by design |
| **Speaker Mode → Connect to Player** | the join screen (NSD, QR, manual address) |
| player bar (bottom) | `Not connected` / `Hosting · N phones · title` / `Speaker · host · offset` |

The library is read straight from `MediaStore.Audio` with `READ_MEDIA_AUDIO`
(`READ_EXTERNAL_STORAGE` up to API 32), so no index service, no scan dialog, nothing uploaded. Tap any
song, album, artist or folder to queue it — the first tap starts hosting so playback is one more tap
away. `PLAYLISTS` holds **Last Playlist** (current queue), **Last added** (newest 100 files by
`DATE_ADDED`) and **Import an .m3u playlist**, which resolves entries against the library by absolute
path first and file name second, so a playlist copied from another phone still finds most of its songs.

## Protocol (v1)

| Type | Dir | Payload |
| --- | --- | --- |
| `C_HELLO` 1 | → | session token, device name, version |
| `C_PING` 2 | → | `t0` (speaker clock) |
| `C_CMD` 3 | → | command (`PLAY 1, PAUSE 2, NEXT 3, PREV 4, SEEK 5`), value |
| `S_WELCOME` 10 | ← | host name, rate, channels, chunk ms, host clock |
| `S_PONG` 11 | ← | `t0`, host clock |
| `S_FORMAT` 12 | ← | rate, channels, chunk ms |
| `S_TRACK` 13 | ← | title, artist, duration |
| `S_AUDIO` 14 | ← | play-at, sequence, length, PCM |
| `S_STATE` 15 | ← | playing, position, speakers, duration, rate, channels |
| `S_RESET` 16 | ← | flush the buffer |
| `S_REJECT` 17 | ← | reason |

Ports: **45454** TCP (session), **8080** HTTP (APK download while the QR is on screen).
Frames are `[type:u8][length:i32][payload]`, 2.4 MB/s worst case for raw stereo 48 kHz PCM.

## Using it

Host phone:

1. Turn on the hotspot (or join the home Wi-Fi everyone shares).
2. Open SyncBeat → **Host this phone** → pick songs (they persist in the queue).
3. **Join QR + share the app** shows the join QR at full brightness and starts the download page
   `http://<host-ip>:8080/app.apk`.

Speaker phone:

1. Install the APK (from the QR page, the share sheet, or the CI artifact).
2. Join the same Wi-Fi/hotspot → **Join a session** → pick the host that NSD found, scan the QR, or
   type `192.168.43.1:45454#SESSION`.
3. Set the delay for a Bluetooth speaker, done. Screens can go off: playback lives in a foreground
   service with wake and Wi-Fi locks.

QR contents: `syncbeat://join?ip=<ip>&port=45454&session=<token>&v=1` (error correction H, 720 px).
The session token is random per session and enforced by the host, so a phone on the same Wi-Fi
cannot quietly take over a session it was not invited to.

## Two-phone check (the only test that counts)

1. Install `syncbeat-live.apk` on both phones (release `live-latest`, the QR page, or the CI artifact).
2. Phone A: hotspot on → SyncBeat → **Host this phone** → pick 2–3 songs → play.
3. Phone B: join A's hotspot → SyncBeat → **Join a session** → tap the host that NSD found.
   If the list stays empty, use **Scan the host's QR** or type the address from the QR screen
   (`192.168.43.1:45454#SESSION`).
4. Put both phones on the floor a metre apart, same volume, and play something with sharp transients
   (drums, clicks). They should sound like one source, not an echo.
5. On B, watch `clock … ms / ping … ms` on the speaker screen: ping should read 1–10 ms on a hotspot,
   and the clock offset should stop jumping after a few seconds.
6. Pause, skip and seek from **either** phone; both should react within ~half a second.
7. Add a Bluetooth speaker on B and raise its delay slider until it lines up with A.

What to report back: the ping number B shows, whether the drift is a constant offset (fix with the
slider) or a slow wander (clock sync problem), and whether audio ever stutters with more than two
speakers — that last one is the raw-PCM bandwidth question.

## Building

CI builds it (`.github/workflows/live.yml` → `syncbeat-live-apk` artifact) on every push that
touches `live/`. Locally, with a JDK 17 and the Android SDK 34:

```
cd live
gradle assembleRelease        # debug keystore, installs over previous builds
```

There is no Gradle wrapper in the tree on purpose (the build machine has no Gradle to generate
one); use any Gradle 8.7+ with AGP 8.5.2 / Kotlin 1.9.24. Release builds are signed with the debug
key and CI caches that keystore, so successive APKs keep the same signature.

## Known limits

- **Raw PCM** is used first because it cannot drift. 20 phones on one hotspot is roughly 30 Mbit/s;
  if that ever chokes, the same framing can be switched to Opus via `MediaCodec` — the protocol and
  clock are unchanged.
- PCM is decoded at the file's own rate (44.1 or 48 kHz); mismatched devices resample inside their
  own `AudioTrack`.
- Drift inside `AudioTrack` itself is not corrected by sample insertion yet; the clock offset is.
- Not implemented yet: Wi-Fi Direct/Nearby transport, `AudioPlaybackCapture` of other apps,
  and a "follow the host's own music app" mode.
- Sync can only be judged on two real phones with speakers; emulators share the host clock and
  prove nothing.
