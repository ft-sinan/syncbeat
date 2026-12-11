# SyncBeat

A swipe-first music discovery app for the long tail — the SoundSeed concept (swipe left to pass, right to keep, watch your taste take shape) rebuilt as a fast, **fully offline-capable** web app.

Two sources of sound:

1. **The long tail.** 28 fictional emerging artists, each with a 15-second preview synthesized live in the browser from their "sound DNA". No audio files, no network.
2. **Your library.** Real audio files from your device, stored in IndexedDB and played with the network switched off.

```bash
npm install
npm run dev       # http://localhost:3000 (hot reload)
npm run offline   # build the static app and serve it at http://localhost:4173
npm start         # serve the last build at http://localhost:3000
npm run smoke     # server-render every view and assert on the output
npm run typecheck
```

`npm run build` produces a self-contained `out/` folder (~1 MB) through Next's static export. `scripts/serve.mjs` is a zero-dependency Node file server, so `out/` can be served with no internet and no framework runtime — or dropped on any static host.

---

## Features

**Discover** — Draggable deck (pointer + keyboard), live Keep/Pass stamps, undo, genre filters, match percentage, and a one-line reason each artist surfaced. A **source switch** toggles between the long tail and your own library.

**Live previews** — `lib/audio.ts` schedules pads, sub bass, arpeggios and percussion against the Web Audio clock from each artist's tempo/scale/chord walk/timbre. Same artist, same loop, every time.

**Local library** — `lib/localdb.ts` stores real files in **IndexedDB**. Drag files onto the drop zone or browse; ID3v2 title/artist/album/genre tags are read when present and filenames are parsed otherwise. Stored songs appear as deck cards with a "On device" chip, play through an `<audio>` element, and survive reloads. You can delete them individually.

Why IndexedDB rather than `localStorage`: localStorage is synchronous, string-only, and capped around 5 MB — a single song is often bigger. IndexedDB stores blobs with a much larger quota; SyncBeat also asks for `navigator.storage.persist()` so the browser is less likely to evict your music.

**Offline** — A production-only service worker (`public/sw.js`) caches the app shell and runtime assets: cache-first for assets, network-first for navigations with a cached fallback. There is also a web app manifest with real generated PNG icons, so it installs as a standalone app. Nothing in the app calls the network at runtime.

**Taste profile** — Every keep and pass nudges an 8D genre vector (`lib/taste.ts`); unseen artists are re-ranked by cosine similarity. Songs you import contribute too, using a genre guess from ID3 tags, filename and duration metadata.

**Finds / Drops / Room / Recap** — Saved collection with share and remove; four friend playlists you can pull into the deck; a room synced on a shared clock where listen-along follows the rotation; and a weekly recap with top genres and most-in-sync friend.

**Onboarding** — Pick up to three genres to seed the deck, or start cold. Confetti-free, but the deck genuinely reorders.

State persists in `localStorage` (`syncbeat.state.v1`: swipes, taste, room membership, preview preference); songs live in IndexedDB (`syncbeat` / `tracks`).

## Keyboard & touch

| Action | Input |
| --- | --- |
| Pass / Keep | `←` / `→`, drag, or the round buttons |
| Preview | `space` or the card's play button |
| Undo | `z` |
| Close overlay | `esc` |

## Structure

```
app/            layout, page, manifest metadata, global stylesheet (tokens + all component CSS)
components/     AppShell (state, persistence, playback routing), views, card, artwork, modals, icons
lib/
  data.ts         28 fictional artists, 3 friends, 4 drops
  audio.ts        Web Audio preview engine (long-tail artists)
  localdb.ts      IndexedDB storage, ID3v2 tag reader, duration probe
  localLibrary.ts stored files → deck entries, genre guessing, formatting
  localPlayer.ts  <audio> playback for local files
  demoAudio.ts    offline WAV renderer for demo songs
  taste.ts        genre vectors, scoring, archetypes
  feed.ts         deck ranking + top-up
  social.ts       friend overlap, room queue
  storage.ts      versioned localStorage
public/         sw.js, manifest.webmanifest, generated icons
scripts/        serve.mjs (static server), make-icons.mjs (PNG generation), smoke.cjs
```

## Good to know

- **Supported audio:** anything the browser can decode — MP3, M4A/AAC, WAV, OGG/Opus, FLAC (Safari varies on FLAC/Opus) — plus demo WAVs generated on device.
- **No "generate demo track" shortcut needed?** Import your own files with *Add songs*; the demo button just renders a 10-second sketch from an artist's sound DNA so the library is testable without hunting for MP3s.
- **Storage limits** come from the browser (usually a large share of free disk). If a write exceeds quota the UI says so instead of failing silently.
- **Service worker is production-only.** In `npm run dev` it is not registered, so hot reload never serves stale bundles. Use `npm run offline` to exercise the offline path.
- **Songs never leave the device.** There is no upload, no analytics, no backend.

## What is seeded vs. real

- Artists, friends, drops and copy are fictional; covers are deterministic generative gradients.
- Long-tail previews are synthesized sketches, not recordings.
- Everything in the Library is a file you supplied, stored in your browser's IndexedDB.
- No accounts or server. To make it a product: swap `lib/data.ts` for a catalog API, add auth, and move rooms onto a WebSocket with a shared clock. The local library path would stay as-is.
