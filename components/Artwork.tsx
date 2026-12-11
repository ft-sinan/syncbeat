import type { CSSProperties } from "react";
import type { Artist } from "@/lib/types";
import { initials } from "@/lib/format";

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rand(seed: number) {
  let t = seed + 0x6d2b79f5;
  return () => {
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generative cover art. Each artist gets a stable, distinct composition derived
 * from their id — no image assets, so covers never fail to load.
 */
export function Artwork({
  artist,
  variant = "card",
  className = "",
}: {
  artist: Artist;
  variant?: "card" | "thumb" | "wide";
  className?: string;
}) {
  const r = rand(hash(artist.id));
  const [c1, c2, c3] = artist.colorway;
  const blobs = [
    {
      x: 12 + r() * 46,
      y: 8 + r() * 44,
      size: 62 + r() * 34,
      color: c1,
      op: 0.85,
    },
    {
      x: 34 + r() * 46,
      y: 34 + r() * 40,
      size: 56 + r() * 40,
      color: c2,
      op: 0.75,
    },
    {
      x: 8 + r() * 60,
      y: 52 + r() * 34,
      size: 40 + r() * 38,
      color: c3,
      op: 0.6,
    },
  ];
  const angle = Math.round(120 + r() * 90);
  const ringSize = 38 + r() * 34;
  const ringX = 40 + r() * 30;
  const ringY = 16 + r() * 34;

  const style = {
    "--c1": c1,
    "--c2": c2,
    "--c3": c3,
    background: `linear-gradient(${angle}deg, ${c3} 0%, ${c2} 62%, ${c1} 130%)`,
  } as CSSProperties;

  return (
    <div className={`artwork artwork--${variant} ${className}`} style={style} aria-hidden="true">
      <div className="artwork-field">
        {blobs.map((b, i) => (
          <span
            key={i}
            className="artwork-blob"
            style={{
              left: `${b.x}%`,
              top: `${b.y}%`,
              width: `${b.size}%`,
              height: `${b.size}%`,
              opacity: b.op,
              background: `radial-gradient(circle at 50% 50%, ${b.color} 0%, transparent 68%)`,
            }}
          />
        ))}
      </div>
      <div
        className="artwork-ring"
        style={{
          width: `${ringSize}%`,
          height: `${ringSize}%`,
          left: `${ringX}%`,
          top: `${ringY}%`,
          borderColor: `${c1}55`,
        }}
      />
      <div className="artwork-sheen" />
      <div className="artwork-grain" />
      {variant !== "thumb" && (
        <div className="artwork-mono" style={{ color: `${c1}22` }}>
          {initials(artist.name)}
        </div>
      )}
    </div>
  );
}
