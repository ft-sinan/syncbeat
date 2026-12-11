export type GenreId =
  | "altpop"
  | "bedroom-rnb"
  | "neosoul"
  | "indie-electronic"
  | "lofi-jazz"
  | "artrock"
  | "afro-fusion"
  | "ambient";

export type Timbre = "pluck" | "bell" | "glass" | "reed" | "marimba";

export interface SoundSpec {
  bpm: number;
  /** Root frequency in Hz (bass note). */
  rootHz: number;
  scale: number[];
  /** Chord roots as scale degrees, one per bar. */
  progression: number[];
  arp: number[];
  timbre: Timbre;
  drums: "none" | "soft" | "dusty" | "club";
  density: number;
  swing: number;
}

export interface GenreWeight {
  id: GenreId;
  weight: number;
}

export interface Artist {
  id: string;
  /** Set when this deck entry is a song from the user's device. */
  isLocal?: boolean;
  /** Key into the IndexedDB track store for local entries. */
  localId?: string;
  name: string;
  city: string;
  country: string;
  since: number;
  followers: number;
  tagline: string;
  bio: string;
  vibes: string[];
  genres: GenreWeight[];
  colorway: [string, string, string];
  sound: SoundSpec;
}

export interface Drop {
  id: string;
  title: string;
  curator: string;
  curatorHandle: string;
  note: string;
  artistIds: string[];
  tint: [string, string];
  saves: number;
}

export interface Friend {
  id: string;
  name: string;
  handle: string;
  color: string;
  savedIds: string[];
  listeningNowId: string;
}

export type SwipeVerdict = "save" | "skip";

export interface Swipe {
  artistId: string;
  verdict: SwipeVerdict;
  at: number;
}

export interface RoomState {
  joined: boolean;
  withFriendId: string | null;
  muted: boolean;
}
