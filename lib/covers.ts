const PALETTES: [string, string, string][] = [
  ["#ff7ac6", "#7c3aed", "#140a24"],
  ["#c8ff5e", "#0f9e6e", "#06231a"],
  ["#ffb36b", "#e2487a", "#2b1030"],
  ["#6ee7f2", "#3b5bff", "#0a1430"],
  ["#ffd166", "#b45309", "#1a1206"],
  ["#b79bff", "#4c5fd5", "#0d0b24"],
  ["#7bf1a8", "#0e7490", "#06202a"],
  ["#ff8a8a", "#7f1d1d", "#1a0709"],
  ["#f0abfc", "#9d174d", "#160a14"],
  ["#a7f3d0", "#0ea5e9", "#061a22"],
  ["#fbcfe8", "#6d28d9", "#0d0a18"],
  ["#e8d5a3", "#7d6b4f", "#1a1712"],
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface CoverBlob {
  x: number;
  y: number;
  size: number;
  color: string;
  opacity: number;
}

export interface Cover {
  colors: [string, string, string];
  angle: number;
  blobs: CoverBlob[];
  ring: { size: number; left: number; top: number };
}

function rand(seed: number) {
  let t = seed;
  return () => {
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic generative cover so a track looks the same everywhere. */
export function coverFor(seed: string): Cover {
  const h = hash(seed || "syncbeat");
  const r = rand(h);
  const colors = PALETTES[h % PALETTES.length];
  const blobs: CoverBlob[] = [
    { x: 10 + r() * 50, y: 6 + r() * 46, size: 64 + r() * 34, color: colors[0], opacity: 0.85 },
    { x: 32 + r() * 48, y: 30 + r() * 44, size: 56 + r() * 42, color: colors[1], opacity: 0.72 },
    { x: 6 + r() * 62, y: 52 + r() * 36, size: 42 + r() * 38, color: colors[2], opacity: 0.6 },
  ];
  return {
    colors,
    angle: Math.round(120 + r() * 90),
    blobs,
    ring: { size: 36 + r() * 36, left: 38 + r() * 32, top: 14 + r() * 36 },
  };
}
