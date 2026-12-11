import type { Swipe } from "./types";
import type { Taste } from "./taste";

const KEY = "syncbeat.state.v1";

export interface PersistedState {
  onboarded: boolean;
  swipes: Swipe[];
  taste: Taste;
  joinedRoom: boolean;
  autoplay: boolean;
  seenCoach: boolean;
}

export const DEFAULT_STATE: PersistedState = {
  onboarded: false,
  swipes: [],
  taste: {},
  joinedRoom: false,
  autoplay: true,
  seenCoach: false,
};

export function loadState(): PersistedState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      swipes: Array.isArray(parsed.swipes) ? parsed.swipes : [],
      taste: parsed.taste && typeof parsed.taste === "object" ? parsed.taste : {},
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveState(state: PersistedState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked — the app still works for this session */
  }
}

export function clearState() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
