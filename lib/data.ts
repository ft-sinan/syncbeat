const dorian = [0, 2, 3, 5, 7, 9, 10];
const aeolian = [0, 2, 3, 5, 7, 8, 10];
const major = [0, 2, 4, 5, 7, 9, 11];

export interface DemoTrackSeed {
  title: string;
  artist: string;
  bpm: number;
  rootHz: number;
  scale: number[];
  chords: number[];
  arp: number[];
}

/**
 * Demo songs rendered on the device as real WAV files, so a fresh install can
 * test multi-room sync on two tabs before importing any music.
 */
export const DEMO_TRACKS: DemoTrackSeed[] = [
  {
    title: "Ember",
    artist: "SyncBeat demo",
    bpm: 96,
    rootHz: 196,
    scale: dorian,
    chords: [0, 5, 3, 4],
    arp: [0, 2, 4],
  },
  {
    title: "Tide",
    artist: "SyncBeat demo",
    bpm: 80,
    rootHz: 155,
    scale: aeolian,
    chords: [0, 3, 5, 6],
    arp: [0, 2, 4],
  },
  {
    title: "Neon",
    artist: "SyncBeat demo",
    bpm: 118,
    rootHz: 220,
    scale: major,
    chords: [0, 4, 5, 3],
    arp: [0, 4, 7],
  },
];
