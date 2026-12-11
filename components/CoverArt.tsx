import type { CSSProperties } from "react";
import { coverFor } from "@/lib/covers";
import { initials } from "@/lib/format";

/** Generative cover art, deterministic per track id. */
export function CoverArt({
  seed,
  title,
  variant = "full",
  className = "",
}: {
  seed: string;
  title?: string;
  variant?: "full" | "thumb";
  className?: string;
}) {
  const cover = coverFor(seed);
  const [c1, c2, c3] = cover.colors;

  const style = {
    background: `linear-gradient(${cover.angle}deg, ${c3} 0%, ${c2} 64%, ${c1} 132%)`,
  } as CSSProperties;

  return (
    <div className={`cover cover--${variant} ${className}`} style={style} aria-hidden="true">
      <div className="cover-field">
        {cover.blobs.map((blob, index) => (
          <span
            key={index}
            className="cover-blob"
            style={{
              left: `${blob.x}%`,
              top: `${blob.y}%`,
              width: `${blob.size}%`,
              height: `${blob.size}%`,
              opacity: blob.opacity,
              background: `radial-gradient(circle at 50% 50%, ${blob.color} 0%, transparent 68%)`,
            }}
          />
        ))}
      </div>
      <div
        className="cover-ring"
        style={{
          width: `${cover.ring.size}%`,
          height: `${cover.ring.size}%`,
          left: `${cover.ring.left}%`,
          top: `${cover.ring.top}%`,
          borderColor: `${c1}55`,
        }}
      />
      <div className="cover-sheen" />
      <div className="cover-grain" />
      {variant === "full" && title && (
        <span className="cover-mono" style={{ color: `${c1}26` }}>
          {initials(title)}
        </span>
      )}
    </div>
  );
}
