import { GENRES, GENRE_BY_ID } from "./data";
import type { Artist, GenreId } from "./types";

export type Taste = Partial<Record<GenreId, number>>;

const ZERO: Record<GenreId, number> = Object.fromEntries(
  GENRES.map((g) => [g.id, 0]),
) as Record<GenreId, number>;

export function artistVector(artist: Artist): Record<GenreId, number> {
  const v = { ...ZERO };
  for (const g of artist.genres) v[g.id] = g.weight;
  return v;
}

export function bumpTaste(taste: Taste, artist: Artist, verdict: "save" | "skip"): Taste {
  const next: Taste = { ...taste };
  const sign = verdict === "save" ? 1 : -0.38;
  for (const g of artist.genres) {
    next[g.id] = (next[g.id] ?? 0) + g.weight * sign;
  }
  // Keep values in a sane band so one enthusiastic night does not dominate forever.
  for (const g of GENRES) {
    if (next[g.id] === undefined) continue;
    next[g.id] = Math.max(-3, Math.min(14, next[g.id] as number));
  }
  return next;
}

/** Exact inverse of bumpTaste, used by the undo action. */
export function unbumpTaste(taste: Taste, artist: Artist, verdict: "save" | "skip"): Taste {
  const next: Taste = { ...taste };
  const sign = verdict === "save" ? 1 : -0.38;
  for (const g of artist.genres) {
    next[g.id] = Math.max(-3, Math.min(14, (next[g.id] ?? 0) - g.weight * sign));
  }
  return next;
}

export function tasteMagnitude(taste: Taste): number {
  return GENRES.reduce((sum, g) => sum + Math.abs(taste[g.id] ?? 0), 0);
}

export interface TasteSlice {
  id: GenreId;
  label: string;
  color: string;
  value: number;
  /** 0..1 share of the positive part of the profile. */
  share: number;
}

export function tasteSlices(taste: Taste): TasteSlice[] {
  const positive = GENRES.reduce((sum, g) => sum + Math.max(0, taste[g.id] ?? 0), 0);
  return GENRES.map((g) => {
    const value = Math.max(0, taste[g.id] ?? 0);
    return {
      id: g.id,
      label: g.label,
      color: g.color,
      value,
      share: positive > 0 ? value / positive : 0,
    };
  }).sort((a, b) => b.value - a.value);
}

export function dominantGenre(taste: Taste): GenreId | null {
  const top = tasteSlices(taste)[0];
  return top && top.value > 0.05 ? top.id : null;
}

/** Cosine similarity between the taste profile and an artist's genre blend. 0..1 */
export function scoreArtist(artist: Artist, taste: Taste): number {
  if (tasteMagnitude(taste) < 0.2) return 0.5;
  const av = artistVector(artist);
  let dot = 0;
  let an = 0;
  let tn = 0;
  for (const g of GENRES) {
    const t = Math.max(0, taste[g.id] ?? 0);
    dot += t * av[g.id];
    an += av[g.id] * av[g.id];
    tn += t * t;
  }
  if (an === 0 || tn === 0) return 0.4;
  return dot / (Math.sqrt(an) * Math.sqrt(tn));
}

/**
 * Cosine similarity is honest but ugly as a UI number (unrelated artists score 0).
 * Affinity compresses it into a friendlier 34–97% band for display only.
 */
export function affinity(artist: Artist, taste: Taste): number {
  if (tasteMagnitude(taste) < 0.2) return 0.5;
  return 0.34 + 0.63 * scoreArtist(artist, taste);
}

const ARCHETYPES: Record<GenreId, { name: string; line: string }> = {
  altpop: {
    name: "Chorus Chaser",
    line: "You will forgive a lot for a hook that lands.",
  },
  "bedroom-rnb": {
    name: "3AM Romantic",
    line: "You like your vocals close enough to hear the room.",
  },
  neosoul: {
    name: "Warm Groove Head",
    line: "You follow the bassline before the melody.",
  },
  "indie-electronic": {
    name: "Bedroom Producer",
    line: "You hear the machinery and you like it that way.",
  },
  "lofi-jazz": {
    name: "Tape Deck Dreamer",
    line: "You trust anything with a little dust on it.",
  },
  artrock: {
    name: "Noise Romantic",
    line: "You want the guitar to mean something.",
  },
  "afro-fusion": {
    name: "Dancefloor Native",
    line: "If it does not move, it does not matter.",
  },
  ambient: {
    name: "Weather Listener",
    line: "You use music as a room, not a song.",
  },
};

export function archetypeFor(taste: Taste): { name: string; line: string; secondary: string | null } {
  const slices = tasteSlices(taste).filter((s) => s.value > 0.05);
  if (slices.length === 0) {
    return { name: "Blank Slate", line: "Nothing locked in yet. Swipe and this fills up.", secondary: null };
  }
  const top = ARCHETYPES[slices[0].id];
  const secondary =
    slices.length > 1 && slices[1].value > slices[0].value * 0.55 ? GENRE_BY_ID[slices[1].id].label : null;
  return { name: top.name, line: top.line, secondary };
}

/** Human-readable reason this artist showed up in the deck. */
export function matchReason(artist: Artist, taste: Taste, savedArtists: Artist[]): string {
  const genres = new Set(artist.genres.map((g) => g.id));
  const neighbours = savedArtists.filter((s) =>
    s.genres.some((g) => genres.has(g.id) && (taste[g.id] ?? 0) > 0.15),
  );
  if (neighbours.length > 0) {
    const pick = neighbours[neighbours.length - 1];
    return `Because you saved ${pick.name}`;
  }
  const dom = dominantGenre(taste);
  if (dom) {
    const label = GENRE_BY_ID[dom].label;
    if (artist.genres.some((g) => g.id === dom)) return `Because you keep leaning ${label}`;
  }
  if (artist.since >= 2023) return "New this season · no one has called it yet";
  return "Picked for you from the long tail";
}

/** Relative heat used to break ties in the feed. */
export function heat(artist: Artist): number {
  return Math.min(1, artist.followers / 60000);
}
