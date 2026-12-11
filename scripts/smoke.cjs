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
  audioReady: true,
  paused: false,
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
check("Sidebar", React.createElement(Sidebar, { tab: "discover", onTab: noop, finds: 4, taste, onRecap: noop, inRoom: true }), ["Discover", "Finds", "Drops", "Room"]);
check("BottomNav", React.createElement(BottomNav, { tab: "finds", onTab: noop, finds: 4, inRoom: false }), ["Finds"]);
check("RightRail", React.createElement(RightRail, { taste, finds: 4, passes: 3, savedIds, inRoom: false, onOpenRoom: noop, onOpenDrops: noop }), ["Live now", "in sync"]);
check("DiscoverView", React.createElement(DiscoverView, discoverProps), ["Today’s seed", ARTIST_BY_ID[queue[0]].name]);
check("DiscoverView (empty deck)", React.createElement(DiscoverView, { ...discoverProps, queue: [], seenCount: ARTISTS.length }), ["whole catalog", "Reset deck"]);
check("DiscoverView (empty genre)", React.createElement(DiscoverView, { ...discoverProps, queue: [], filter: "ambient" }), ["Show every genre"]);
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

console.log(failures === 0 ? "\nall render checks passed" : `\n${failures} render check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
