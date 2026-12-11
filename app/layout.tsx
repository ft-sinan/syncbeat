import type { Metadata, Viewport } from "next";
import "./globals.css";
import { OfflineBoot } from "@/components/OfflineBoot";

export const metadata: Metadata = {
  title: "SyncBeat — one soundsystem, every device",
  description:
    "Play the music stored on your own computer in perfect sync on every phone, tablet and laptop on your Wi-Fi. Sleep timer, per-speaker volume, no accounts, no internet.",
  applicationName: "SyncBeat",
  manifest: "/manifest.webmanifest",
  keywords: ["multi-room audio", "synced playback", "local music", "offline", "speakers", "SyncBeat"],
  openGraph: {
    title: "SyncBeat — one soundsystem, every device",
    description:
      "Your own music library, streamed to every browser on the LAN at the same millisecond. No accounts, no cloud.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#060708",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <OfflineBoot />
      </body>
    </html>
  );
}
