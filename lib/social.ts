import { ARTIST_BY_ID, FRIENDS } from "./data";
import type { Artist, Friend } from "./types";

export interface SyncResult {
  friend: Friend;
  common: Artist[];
  pct: number;
}

export function syncWith(savedIds: string[], friend: Friend): SyncResult {
  const set = new Set(savedIds);
  const commonIds = friend.savedIds.filter((id) => set.has(id));
  const denominator = Math.max(1, Math.min(savedIds.length || 1, friend.savedIds.length));
  const pct = savedIds.length === 0 ? 0 : Math.min(99, Math.round((commonIds.length / denominator) * 100));
  return {
    friend,
    common: commonIds.map((id) => ARTIST_BY_ID[id]).filter(Boolean),
    pct,
  };
}

export function allSync(savedIds: string[]): SyncResult[] {
  return FRIENDS.map((f) => syncWith(savedIds, f)).sort((a, b) => b.pct - a.pct);
}

export function bestSync(savedIds: string[]): SyncResult | null {
  if (savedIds.length === 0) return null;
  return allSync(savedIds)[0] ?? null;
}

/** The queue a room listens through: shared finds first, then the friend's own rotation. */
export function roomQueue(friend: Friend, savedIds: string[]): string[] {
  const mine = new Set(savedIds);
  const shared = friend.savedIds.filter((id) => mine.has(id));
  const rest = friend.savedIds.filter((id) => !mine.has(id));
  return [...shared, ...rest, "vela-sound", "tessellate", "pale-hour"].filter((id) => ARTIST_BY_ID[id]);
}
