import type { Artist, GenreId, SoundSpec } from "./types";
import type { LocalTrack } from "./localdb";

export const LOCAL_PREFIX = "local:";

const PALETTES: [string, string, string][] = [
  ["#ff7ac6", "#7c3aed", "#140a24"],
  ["#c8ff5e", "#0f9e6e", "#06231a"],
  ["#ffb36b", "#e2487a", "#2b1030"],
  ["#6ee7f2", "#3b5bff", "#0a1430"],
  ["#ffd166", "#b45309", "#1a1206"],
  ["#b79bff", "#4c5fd5", "#0d0b24"],
  ["#7bf1a8", "#0e7490", "#06202a"],
  ["#ff8a8a", "#7f1d1d", "#1a0709"],
];

const FALLBACK_SOUND: SoundSpec = {
  bpm: 96,
  rootHz: 196,
  scale: [0, 2, 3, 5, 7, 9, 10],
  progression: [0, 5, 3, 4],
  arp: [0, 2, 4],
  timbre: "pluck",
  drums: "soft",
  density: 0.4,
  swing: 0.12,
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function artistIdForTrack(trackId: string) {
  return `${LOCAL_PREFIX}${trackId}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 KB";
  const mb = bytes / 1024 / 1024;
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds)) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const GENRE_HINTS: [RegExp, GenreId][] = [
  [/r&b|rnb|r n b|slow jam|quiet storm/i, "bedroom-rnb"],
  [/neo[- ]?soul|motown/i, "neosoul"],
  [/soul|funk|gospel/i, "neosoul"],
  [/lo[- ]?fi|boom ?bap|jazz|bossa|swing/i, "lofi-jazz"],
  [/hip ?hop|rap|trap/i, "lofi-jazz"],
  [/afro|amapiano|highlife|soukous|kizomba/i, "afro-fusion"],
  [/ambient|drone|chill|sleep|piano|classical/i, "ambient"],
  [/house|techno|electro|edm|synth|dance|club|garage|dnb|drum and bass/i, "indie-electronic"],
  [/rock|punk|grunge|guitar|metal|shoegaze|alt/i, "artrock"],
  [/pop|k-pop|j-pop|hyperpop|disco/i, "altpop"],
];

export function guessGenre(text: string): GenreId {
  for (const [pattern, genre] of GENRE_HINTS) if (pattern.test(text)) return genre;
  return "altpop";
}

function fileKind(mime: string, title: string): string {
  const fromName = title.match(/\.([a-z0-9]{2,5})$/i)?.[1];
  if (fromName) return fromName.toUpperCase();
  if (mime.includes("mpeg")) return "MP3";
  if (mime.includes("mp4") || mime.includes("m4a")) return "M4A";
  if (mime.includes("ogg")) return "OGG";
  if (mime.includes("wav")) return "WAV";
  if (mime.includes("flac")) return "FLAC";
  return "AUDIO";
}

/**
 * Presents a stored file as a deck entry so the same card, swipe, taste and
 * finds machinery works for local songs with no special casing in the views.
 */
export function localTrackToArtist(track: LocalTrack): Artist {
  const seed = hash(track.id + track.title);
  const palette = PALETTES[seed % PALETTES.length];
  const genre = guessGenre(`${track.genre} ${track.title} ${track.artist}`);
  return {
    id: artistIdForTrack(track.id),
    localId: track.id,
    isLocal: true,
    name: track.title || "Untitled",
    city: "Your device",
    country: "",
    since: new Date(track.addedAt).getFullYear(),
    followers: 0,
    tagline: track.artist ? track.artist : "From your library",
    bio: "A file from your own library. Stored in this browser and playable with no internet.",
    vibes: [fileKind(track.mime, track.title), formatBytes(track.size), formatDuration(track.duration)],
    genres: [{ id: genre, weight: 1 }],
    colorway: palette,
    sound: FALLBACK_SOUND,
  };
}

export function localArtists(tracks: LocalTrack[]): Artist[] {
  return tracks.map(localTrackToArtist);
}

/** Local files in the order they were added, minus anything already swiped. */
export function buildLocalQueue(
  artists: Artist[],
  seen: Set<string>,
  filter: GenreId | "all",
): string[] {
  return artists
    .filter((a) => !seen.has(a.id))
    .filter((a) => filter === "all" || a.genres.some((g) => g.id === filter))
    .map((a) => a.id);
}
