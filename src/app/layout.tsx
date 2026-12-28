import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hisably — Your Money. Your Control.",
  description: "An offline-first personal money manager with secure login and Turso sync.",
  manifest: "/manifest.webmanifest",
  applicationName: "Hisably",
  appleWebApp: { capable: true, title: "Hisably", statusBarStyle: "default" },
  icons: { icon: "/icon-512.png", apple: "/icon-192.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f7f8" },
    { media: "(prefers-color-scheme: dark)", color: "#101c22" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
