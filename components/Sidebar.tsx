import { TastePanel } from "./TastePanel";
import { IconChart, IconDisc, IconFolder, IconHeart, IconLayers, IconUsers } from "./Icons";
import type { Taste } from "@/lib/taste";

export type Tab = "discover" | "finds" | "library" | "drops" | "room";

const NAV: { id: Tab; label: string; icon: typeof IconDisc }[] = [
  { id: "discover", label: "Discover", icon: IconDisc },
  { id: "finds", label: "Finds", icon: IconHeart },
  { id: "library", label: "Library", icon: IconFolder },
  { id: "drops", label: "Drops", icon: IconLayers },
  { id: "room", label: "Room", icon: IconUsers },
];

export function Sidebar({
  tab,
  onTab,
  finds,
  taste,
  onRecap,
  inRoom,
  library,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  finds: number;
  taste: Taste;
  onRecap: () => void;
  inRoom: boolean;
  library: number;
}) {
  return (
    <aside className="rail rail--left">
      <div className="brand">
        <span className="brand-mark">
          <span />
          <span />
          <span />
        </span>
        <span className="brand-word">
          sync<span>beat</span>
        </span>
      </div>

      <nav className="nav" aria-label="Primary">
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${tab === item.id ? "is-active" : ""}`}
              onClick={() => onTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
              {item.id === "finds" && finds > 0 && <em className="nav-badge">{finds}</em>}
              {item.id === "library" && library > 0 && <em className="nav-badge">{library}</em>}
              {item.id === "room" && inRoom && <em className="nav-live" aria-label="in a room" />}
            </button>
          );
        })}
      </nav>

      <div className="rail-taste">
        <TastePanel taste={taste} finds={finds} dense />
      </div>

      <div className="rail-foot">
        <button type="button" className="recap-btn" onClick={onRecap}>
          <IconChart size={16} />
          <span>
            Weekly recap
            <em>See what you found</em>
          </span>
        </button>
        <div className="me-card">
          <span className="avatar avatar--me">Y</span>
          <span className="me-card-text">
            <strong>You</strong>
            <em>Listening since today</em>
          </span>
        </div>
      </div>
    </aside>
  );
}

export function BottomNav({
  tab,
  onTab,
  finds,
  inRoom,
  library,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  finds: number;
  inRoom: boolean;
  library: number;
}) {
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {NAV.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-item ${tab === item.id ? "is-active" : ""}`}
            onClick={() => onTab(item.id)}
            aria-current={tab === item.id ? "page" : undefined}
          >
            <span className="bottom-nav-icon">
              <Icon size={20} />
              {item.id === "finds" && finds > 0 && <em className="nav-badge">{finds}</em>}
              {item.id === "library" && library > 0 && <em className="nav-badge">{library}</em>}
              {item.id === "room" && inRoom && <em className="nav-live" />}
            </span>
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
