import type { Metadata, Viewport } from "next";
import "./globals.css";
import { OfflineBoot } from "@/components/OfflineBoot";

export const metadata: Metadata = {
  title: "SyncBeat — swipe to find your next favourite artist",
  description:
    "A swipe-first music discovery app for the long tail: emerging artists, live in-browser previews, a taste profile that learns, shared rooms, drops and a weekly recap.",
  applicationName: "SyncBeat",
  manifest: "/manifest.webmanifest",
  keywords: ["music discovery", "emerging artists", "swipe", "playlists", "SyncBeat"],
  openGraph: {
    title: "SyncBeat — swipe to find your next favourite artist",
    description:
      "Swipe through emerging artists, hear a live preview of every one, and watch your taste profile draw itself.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#07060b",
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
