/**
 * Render smoke test.
 *
 * There is no browser in CI/sandbox, so instead of guessing we server-render
 * every view (including empty states) with real props and assert on the output.
 * Catches the class of bug the type checker misses: undefined access in render,
 * broken empty states, missing copy.
 *
 * Run with: npm run smoke
 */
const path = require("path");
const Module = require("module");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, ".smoke");

const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.startsWith("@/")) return original.call(this, path.join(OUT, request.slice(2)), ...rest);
  return original.call(this, request, ...rest);
};

const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const { ARTISTS, ARTIST_BY_ID } = require(path.join(OUT, "lib/data"));
const { bumpTaste } = require(path.join(OUT, "lib/taste"));
const { localTrackToArtist, guessGenre, formatBytes, formatDuration } = require(path.join(OUT, "lib/localLibrary"));
const { topUp } = require(path.join(OUT, "lib/feed"));
const { DEFAULT_STATE } = require(path.join(OUT, "lib/storage"));

const load = (file, name) => require(path.join(OUT, "components", file))[name];
const ArtistCard = load("ArtistCard", "ArtistCard");
const TastePanel = load("TastePanel", "TastePanel");
const { Sidebar, BottomNav } = require(path.join(OUT, "components/Sidebar"));
const RightRail = load("RightRail", "RightRail");
const DiscoverView = load("DiscoverView", "DiscoverView");
const FindsView = load("FindsView", "FindsView");
const DropsView = load("DropsView", "DropsView");
const RoomView = load("RoomView", "RoomView");
const RecapModal = load("RecapModal", "RecapModal");
const Onboarding = load("Onboarding", "Onboarding");
const AppShell = load("AppShell", "AppShell");
const LibraryView = load("LibraryView", "LibraryView");
const { renderDemoTrack } = require(path.join(OUT, "lib/demoAudio"));

let failures = 0;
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
    failures += 1;
    console.log(`  FAIL ${name} — ${error.message}`);
    return "";
  }
};

const noop = () => {};
const artist = ARTIST_BY_ID["mira-sol"];
const saved = ["mira-sol", "kite-season", "puck-owusu", "glass-hour"].map((id) => ARTIST_BY_ID[id]);
const savedIds = saved.map((a) => a.id);
let taste = {};
for (const id of savedIds) taste = bumpTaste(taste, ARTIST_BY_ID[id], "save");

const state = {
  ...DEFAULT_STATE,
  onboarded: true,
  swipes: saved.map((a) => ({ artistId: a.id, verdict: "save", at: 1 })),
  taste,
};

const queue = topUp([], { exclude: new Set(), filter: "all", taste, min: 5 });
const discoverProps = {
  queue,
  artists: ARTIST_BY_ID,
  taste,
  savedArtists: saved,
  filter: "all",
  onFilterChange: noop,
  onVerdict: noop,
  onUndo: noop,
  canUndo: true,
  seenCount: 9,
  total: ARTISTS.length,
  playingId: null,
  onPlayToggle: noop,
  autoplay: true,
  onToggleAutoplay: noop,
  source: "catalog",
  onSourceChange: noop,
  libraryCount: 0,
  onOpenLibrary: noop,
  banner: null,
  onClearBanner: noop,
  onResetDeck: noop,
  coachVisible: false,
  onDismissCoach: noop,
  onOpenRecap: noop,
};

console.log("rendering views…");
check("ArtistCard", React.createElement(ArtistCard, { artist, reason: "Because you saved Kite Season", match: 0.72, playing: true, onPlayToggle: noop }), [artist.name, "match"]);
check("TastePanel", React.createElement(TastePanel, { taste, finds: saved.length }), ["Taste profile"]);
check("TastePanel (cold start)", React.createElement(TastePanel, { taste: {}, finds: 0 }), ["Blank Slate"]);
check("Sidebar", React.createElement(Sidebar, { tab: "discover", onTab: noop, finds: 4, library: 2, taste, onRecap: noop, inRoom: true }), ["Discover", "Finds", "Library", "Drops", "Room"]);
check("BottomNav", React.createElement(BottomNav, { tab: "finds", onTab: noop, finds: 4, library: 2, inRoom: false }), ["Finds", "Library"]);
check("RightRail", React.createElement(RightRail, { taste, finds: 4, passes: 3, savedIds, inRoom: false, onOpenRoom: noop, onOpenDrops: noop }), ["Live now", "in sync"]);
check("DiscoverView", React.createElement(DiscoverView, discoverProps), ["Today’s seed", ARTIST_BY_ID[queue[0]].name]);
check("DiscoverView (empty deck)", React.createElement(DiscoverView, { ...discoverProps, queue: [], seenCount: ARTISTS.length }), ["whole catalog", "Reset deck"]);
check("DiscoverView (empty genre)", React.createElement(DiscoverView, { ...discoverProps, queue: [], filter: "ambient" }), ["Show every genre"]);

// Local files presented as deck cards
const blob = new Blob([new Uint8Array(32)], { type: "audio/mpeg" });
const fakeTrack = {
  id: "t_smoke",
  title: "Midnight Drive",
  artist: "A Friend's Band",
  album: "Basement Tapes",
  genre: "r&b",
  mime: "audio/mpeg",
  size: 5 * 1024 * 1024,
  duration: 214,
  addedAt: Date.now(),
  blob,
};
const localArtist = localTrackToArtist(fakeTrack);
const localMap = { ...ARTIST_BY_ID, [localArtist.id]: localArtist };

check("ArtistCard (local file)", React.createElement(ArtistCard, { artist: localArtist, reason: "From your device", match: 0.5, playing: true, onPlayToggle: noop }), ["On device", "Plays offline", "5.0 MB"]);
check("DiscoverView (local deck)", React.createElement(DiscoverView, { ...discoverProps, queue: [localArtist.id], artists: localMap, source: "local", libraryCount: 1 }), ["Your own rotation", "Midnight Drive", "On device"]);
check("DiscoverView (local empty)", React.createElement(DiscoverView, { ...discoverProps, queue: [], artists: localMap, source: "local", libraryCount: 0 }), ["Nothing on this device yet", "Add songs"]);
check("LibraryView (empty)", React.createElement(LibraryView, {
  tracks: [], importing: false, progress: null, storage: { usage: 0, quota: 2e9, persisted: true }, playingId: null,
  deckIsLocal: false, onImport: noop, onDelete: noop, onPlay: noop, onUseInDeck: noop, onDiscover: noop, onAddDemo: noop,
}), ["No songs on this device yet", "Drop audio files here", "Generate a demo track"]);
check("LibraryView (with songs)", React.createElement(LibraryView, {
  tracks: [fakeTrack], importing: false, progress: null, storage: { usage: 5 * 1024 * 1024, quota: 2e9, persisted: true },
  playingId: `local:${fakeTrack.id}`, deckIsLocal: false, onImport: noop, onDelete: noop, onPlay: noop, onUseInDeck: noop, onDiscover: noop, onAddDemo: noop,
}), ["Midnight Drive", "3:34", "Include in the deck"]);

if (guessGenre("neo soul") !== "neosoul") { failures += 1; console.log("  FAIL genre guessing"); }
if (formatBytes(5 * 1024 * 1024) !== "5.0 MB") { failures += 1; console.log("  FAIL byte formatting", formatBytes(5 * 1024 * 1024)); }
if (formatDuration(214) !== "3:34") { failures += 1; console.log("  FAIL duration formatting", formatDuration(214)); }
check("FindsView (empty)", React.createElement(FindsView, { savedArtists: [], taste: {}, playingId: null, onPlayToggle: noop, onRemove: noop, onDiscover: noop, onDrops: noop, onShare: noop }), ["collection is empty"]);
check("FindsView", React.createElement(FindsView, { savedArtists: saved, taste, playingId: "mira-sol", onPlayToggle: noop, onRemove: noop, onDiscover: noop, onDrops: noop, onShare: noop }), ["Planted", "In sync with"]);
check("DropsView", React.createElement(DropsView, { playingId: null, onPlayToggle: noop, onPull: noop, savedIds }), ["The Nightshift", "Pull into deck"]);
check("RoomView (lobby)", React.createElement(RoomView, { joined: false, onJoin: noop, onLeave: noop, savedIds, savedArtists: saved, playingId: null, onPlayToggle: noop, onDiscover: noop }), ["Late Night Rotation", "Join the room"]);
check("RoomView (joined)", React.createElement(RoomView, { joined: true, onJoin: noop, onLeave: noop, savedIds, savedArtists: saved, playingId: null, onPlayToggle: noop, onDiscover: noop }), ["Up next in the room", "Your overlap with the room"]);
check("RecapModal", React.createElement(RecapModal, { state, savedArtists: saved, savedIds, onClose: noop, onDiscover: noop, onClearAll: noop }), ["artists this week", "Share recap"]);
check("RecapModal (empty)", React.createElement(RecapModal, { state: { ...DEFAULT_STATE, onboarded: true }, savedArtists: [], savedIds: [], onClose: noop, onDiscover: noop, onClearAll: noop }), ["Nothing to recap"]);
check("Onboarding", React.createElement(Onboarding, { taste: { altpop: 2.4 }, onComplete: noop, onSkip: noop }), ["Build my seed", "Alt-pop"]);
check("AppShell (boot)", React.createElement(AppShell), ["Waking up"]);

// Match percentages should never read as a demoralising 0%.
const html = renderToStaticMarkup(React.createElement(ArtistCard, { artist: ARTIST_BY_ID["ruby-static"], reason: "Picked for you", match: 0.34, playing: false, onPlayToggle: noop }));
if (!html.includes("34")) {
  failures += 1;
  console.log("  FAIL match percentage missing from card");
}

(async () => {
  try {
    const wav = renderDemoTrack(ARTIST_BY_ID["vela-sound"], 2);
    const bytes = Buffer.from(await wav.arrayBuffer());
    const riff = bytes.toString("ascii", 0, 4);
    const wave = bytes.toString("ascii", 8, 12);
    if (riff !== "RIFF" || wave !== "WAVE" || wav.type !== "audio/wav") {
      throw new Error(`bad wav header (${riff}/${wave}/${wav.type})`);
    }
    console.log(`  ok  demo track renders a valid WAV (${Math.round(bytes.length / 1024)} KB)`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL demo track — ${error.message}`);
  }

  console.log(failures === 0 ? "\nall render checks passed" : `\n${failures} render check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
})();
