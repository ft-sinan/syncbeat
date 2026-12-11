import { ARTISTS } from "./data";
import { heat, scoreArtist, type Taste } from "./taste";
import type { GenreId } from "./types";

export interface TopUpOptions {
  exclude: Set<string>;
  filter: GenreId | "all";
  taste: Taste;
  min?: number;
  /** When a genre filter is active, never fall back to other genres. */
  strict?: boolean;
  /** Artists to serve first (drop pulls, undo, etc). */
  priority?: string[];
}

/**
 * Keeps the swipe deck stocked. Artists are ordered by how well they fit the
 * current taste profile, with a little heat and randomness so two people with
 * the same taste do not get an identical feed.
 */
export function topUp(queue: string[], opts: TopUpOptions): string[] {
  const min = opts.min ?? 4;
  const next = [...queue];
  const used = new Set<string>([...opts.exclude, ...next]);

  const push = (ids: string[]) => {
    for (const id of ids) {
      if (next.length >= min) return;
      if (used.has(id)) continue;
      if (opts.exclude.has(id)) continue;
      next.push(id);
      used.add(id);
    }
  };

  if (opts.priority?.length) push(opts.priority);

  const rank = (allowFilter: boolean) =>
    ARTISTS.filter((a) => !used.has(a.id))
      .filter((a) => !allowFilter || opts.filter === "all" || a.genres.some((g) => g.id === opts.filter))
      .map((a) => ({
        id: a.id,
        score: scoreArtist(a, opts.taste) + heat(a) * 0.07 + Math.random() * 0.09,
      }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.id);

  push(rank(true));
  if (next.length < min && !(opts.strict && opts.filter !== "all")) push(rank(false));

  return next;
}

export function unseenCount(exclude: Set<string>, filter: GenreId | "all" = "all") {
  return ARTISTS.filter(
    (a) => !exclude.has(a.id) && (filter === "all" || a.genres.some((g) => g.id === filter)),
  ).length;
}
