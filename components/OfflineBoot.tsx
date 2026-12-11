"use client";

import { useEffect } from "react";

/**
 * Registers the service worker that makes SyncBeat reloadable with no network.
 * Production only — in dev it would cache HMR bundles and cause stale pages.
 */
export function OfflineBoot() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        /* offline support is a bonus, never a blocker */
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
