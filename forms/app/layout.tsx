import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { DesktopScale } from "@/components/desktop-scale";
import { ConvexClientProvider } from "@/components/convex-client-provider";
import { PhotoRetries } from "@/components/ui/retry-image";
import "./globals.css";

// Both fonts (SIL OFL) are files in app/fonts, so a build never has to reach Google Fonts (2026-12-21).
const plex = localFont({
  variable: "--font-plex",
  src: [{ path: "./fonts/ibm-plex-sans-variable-latin.woff2", weight: "400 700", style: "normal" }],
});

const dmSans = localFont({
  variable: "--font-dm-sans",
  src: [{ path: "./fonts/dm-sans-variable-latin.woff2", weight: "100 1000", style: "normal" }],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

export const metadata: Metadata = {
  title: "Quality First Turf",
  description: "Tell us about your landscaping project.",
  icons: {
    icon: [{ url: "/brand/QFT-favicon.png", type: "image/png", sizes: "300x300" }],
    apple: [{ url: "/brand/QFT-favicon.png", type: "image/png" }],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${plex.variable} ${dmSans.variable}`}>
      <body>
        <Script id="no-scroll-restore" strategy="beforeInteractive">
          {`history.scrollRestoration="manual"`}
        </Script>
        <PhotoRetries />
        <DesktopScale>
          <ConvexClientProvider>{children}</ConvexClientProvider>
        </DesktopScale>
      </body>
    </html>
  );
}