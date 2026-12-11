"use client";

import { useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { IconCheck, IconCopy, IconWifi } from "./Icons";

export interface NetworkAddress {
  name: string;
  address: string;
  url: string;
  private: boolean;
  hotspot: boolean;
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i;

/** Renders a QR code as inline SVG — no images, no network, works offline. */
function QrCode({ value }: { value: string }) {
  const modules = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      const cells: [number, number][] = [];
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) cells.push([col, row]);
        }
      }
      return { count, cells };
    } catch {
      return null;
    }
  }, [value]);

  if (!modules) return null;

  return (
    <svg
      className="join-qr"
      viewBox={`0 0 ${modules.count} ${modules.count}`}
      role="img"
      aria-label={`QR code that opens ${value}`}
      shapeRendering="crispEdges"
    >
      {modules.cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />
      ))}
    </svg>
  );
}

/**
 * How another device joins the group: scan, or type one of the server's own
 * addresses. Listing every interface matters on a mobile hotspot, where the
 * laptop's Wi-Fi address is useless to the phone tethering to it.
 */
export function JoinPanel({ joinUrl }: { joinUrl: string }) {
  const [addresses, setAddresses] = useState<NetworkAddress[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/network", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { interfaces?: NetworkAddress[] } | null) => {
        if (live && data && Array.isArray(data.interfaces)) setAddresses(data.interfaces);
      })
      .catch(() => {
        /* the current address still works */
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const onLoopback =
    typeof window !== "undefined" ? LOOPBACK.test(window.location.hostname) : false;

  // What another device should open. `localhost` is useless to them, so prefer
  // a real interface address in that case.
  const target = onLoopback ? (addresses[0]?.url ?? joinUrl) : joinUrl || addresses[0]?.url || "";

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      window.prompt("Open this address on your other devices:", url);
    }
  };

  return (
    <div className="join-panel">
      <div className="join-scan">
        <div className="join-qr-wrap">{target ? <QrCode value={target} /> : null}</div>
        <div className="join-scan-copy">
          <p className="join-scan-title">
            <IconWifi size={15} /> Scan to join
          </p>
          <p className="muted">
            Point a phone camera at this code — it opens the player in the browser and the device
            becomes another speaker.
          </p>
          <p className="join-hint">Same Wi-Fi or the same mobile hotspot. No internet needed.</p>
        </div>
      </div>

      <div className="join-addresses">
        {!onLoopback && joinUrl && (
          <div className="join-addr is-current">
            <span className="join-addr-label">This page</span>
            <code>{joinUrl}</code>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => copy(joinUrl)}>
              {copied === joinUrl ? <IconCheck size={14} /> : <IconCopy size={14} />}
              {copied === joinUrl ? "Copied" : "Copy"}
            </button>
          </div>
        )}

        {addresses.map((entry) => (
          <div key={`${entry.name}-${entry.address}`} className="join-addr">
            <span className="join-addr-label">
              {entry.hotspot ? "Hotspot" : entry.private ? "Wi-Fi" : "Network"}
              <em>{entry.name}</em>
            </span>
            <code>{entry.url}</code>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => copy(entry.url)}>
              {copied === entry.url ? <IconCheck size={14} /> : <IconCopy size={14} />}
              {copied === entry.url ? "Copied" : "Copy"}
            </button>
          </div>
        ))}

        {addresses.length === 0 && onLoopback && (
          <p className="muted join-empty">
            Open this app from another device with the address this computer printed at startup.
          </p>
        )}
      </div>
    </div>
  );
}
