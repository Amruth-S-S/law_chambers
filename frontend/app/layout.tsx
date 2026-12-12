import type { Metadata, Viewport } from "next";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource-variable/source-serif-4";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Case Diary", template: "%s – Case Diary" },
  description: "Practice management for advocates: cases, hearings, clients, documents, drafting and billing.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#121b3a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
