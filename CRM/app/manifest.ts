import type { MetadataRoute } from "next";

// The home screen app (D-179): served at /manifest.webmanifest, which the proxy lets through without sign-in, so a phone can read it
// before anyone has signed in. No service worker: pages always come live from the network, so nothing stale sits beside Convex's live data.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Launchpad · Quality First Turf",
    short_name: "Launchpad",
    description: "Quality First Turf's CRM: clients, requests and quotes in one place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/brand/app/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/app/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
