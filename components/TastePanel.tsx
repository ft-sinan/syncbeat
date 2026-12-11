import { archetypeFor, tasteSlices, tasteMagnitude, type Taste } from "@/lib/taste";
import { IconSparkle } from "./Icons";

export function TastePanel({
  taste,
  finds,
  dense = false,
}: {
  taste: Taste;
  finds: number;
  dense?: boolean;
}) {
  const slices = tasteSlices(taste).filter((s) => s.value > 0.05);
  const max = slices[0]?.value ?? 1;
  const archetype = archetypeFor(taste);
  const signal = tasteMagnitude(taste);

  return (
    <section className={`panel taste-panel ${dense ? "taste-panel--dense" : ""}`}>
      <div className="panel-head">
        <span className="panel-label">
          <IconSparkle size={13} /> Taste profile
        </span>
        {!dense && <span className="panel-count">{finds} finds</span>}
      </div>

      <div className="taste-archetype">
        <strong>{archetype.name}</strong>
        <p>{archetype.line}</p>
        {archetype.secondary && <span className="taste-secondary">with a {archetype.secondary} streak</span>}
      </div>

      {slices.length > 0 ? (
        <div className="taste-bars">
          {slices.slice(0, dense ? 4 : 6).map((s) => (
            <div className="taste-bar" key={s.id}>
              <span className="taste-bar-label">{s.label}</span>
              <span className="taste-bar-track">
                <i style={{ width: `${Math.max(6, (s.value / max) * 100)}%`, background: s.color }} />
              </span>
              <span className="taste-bar-pct">{Math.round(s.share * 100)}%</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="taste-empty">Swipe a few artists and this map starts drawing itself.</p>
      )}

      {!dense && signal > 0 && (
        <p className="taste-foot">
          Built from {finds} keeps · {Math.round(signal)} points of signal
        </p>
      )}
    </section>
  );
}
