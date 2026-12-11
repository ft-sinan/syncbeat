# SyncBeat

A swipe-first music discovery app for the long tail — the SoundSeed concept (swipe left to pass, right to keep, watch your taste take shape) rebuilt as a fast web app.

Every artist in the deck has a **real, audible 15-second preview**, synthesized live in your browser from that artist's "sound DNA". No audio files, no API keys, no network requests for playback.

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
npm run smoke    # server-render every view and assert on the output
npm run typecheck
```

---

## What is in it

**Discover** — A draggable card deck. Drag the card, use the round buttons, or hit `←` / `→`. Each card carries genre, city, followers, a blurb, vibe tags, a match percentage, and a one-line explanation of why it surfaced. A live equalizer runs while the preview plays.

**Live previews** — `lib/audio.ts` is a small Web Audio engine. Each artist ships a `SoundSpec` (tempo, root note, scale, chord walk, arpeggio pattern, timbre, drum style), and the engine schedules pads, sub bass, arpeggios and percussion in bars against the audio clock. Same artist always renders the same loop. Volume-faded session buses mean swiping never clicks.

**Taste profile** — Every keep and pass nudges an 8-dimensional genre vector (`lib/taste.ts`). The feed re-ranks unseen artists by cosine similarity to that profile, so the deck shifts as you swipe. The profile is displayed as bars, and paraphrased as an archetype ("3AM Romantic", "Noise Romantic", …).

**Finds** — Everything you kept, as a collection with inline playback, removal, share-to-clipboard, and a per-friend "in sync with" breakdown.

**Drops** — Four seeded playlists from friends and editorial. Pulling one injects its artists to the front of the deck and re-seeds discovery around someone else's taste. Drops you have already partly saved show that too.

**Room** — "Late Night Rotation": a shared listening room on a single clock. Everyone sees the same track at the same second; press *Listen along* and the room follows its own rotation, fetching the next track when it advances. The overlap panel shows what you and each friend have both kept.

**Weekly recap** — Finds, artists heard, passes, top genres, your archetype, most-in-sync friend, and a copyable share line. Includes a two-step reset.

**Onboarding** — Pick up to three genres to seed the deck (or start cold). Answers are folded into the initial taste vector.

State persists to `localStorage` (`syncbeat.state.v1`) and is versioned, so swipes, taste and room membership survive a reload.

## Keyboard & touch

| Action | Input |
| --- | --- |
| Pass | `←` or drag left |
| Keep | `→` or drag right |
| Preview | `space` or the card's play button |
| Undo | `z` or the rewind button |
| Close overlay | `esc` |

Drag works with mouse, pen and touch (pointer events, with a 104px threshold).

## Structure

```
app/            layout, page, global stylesheet (design tokens + all component styles)
components/     AppShell (state/persistence), views, card, artwork, modals, icon set
lib/
  data.ts       28 fictional artists, 3 friends, 4 drops — all content lives here
  audio.ts      Web Audio preview engine
  taste.ts      genre vectors, scoring, archetypes, undo math
  feed.ts       deck ranking + top-up
  social.ts     friend overlap, room queue
  storage.ts    versioned localStorage
scripts/        render smoke test
```

## What is seeded vs. real

This is a complete, self-contained product demo, not a licensed catalog:

- **Artists, friends, drops and all copy are fictional.** Nothing here references real people.
- **Covers are generative** — deterministic mesh-gradient compositions derived from each artist's id and colourway, so they never fail to load.
- **Previews are synthesized**, not recordings. They are the artist's "sound DNA" rather than their actual music.
- **No accounts, no backend.** Swipes and taste live in this browser only. The room is synced against the local clock, not a server.

To make it a real product you would swap `lib/data.ts` for a catalog API, replace the synth with 30-second licensed clips (or keep it as an "AI sketch" feature), add auth, and move rooms onto a WebSocket with a shared playback clock.

## Notes

- Built with Next.js (App Router), React 19, TypeScript, and a hand-written CSS design system — no UI framework, no animation library, no icon packages.
- Reduced-motion is respected; every control is a real button with an accessible label; drag has keyboard equivalents for everything it does.
- `npm run smoke` is the guardrail in this environment: there is no browser available here, so every view (including empty states) is server-rendered and asserted on instead.
