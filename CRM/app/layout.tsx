import { ClerkProvider } from "@clerk/nextjs";
import { ui } from "@clerk/ui";
import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "./client-page.css";
import "./pipeline.css";
import "./site-plan.css";
import "./schedule.css";
import "./quote-builder.css";
import "./client-quote.css";
import "./construction.css";
import "./stock.css";
import "./invoices.css";

// Headings: Figtree (open source), the closest match to Jobber's heading font.
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], weight: ["700", "800"], display: "swap" });

// Text: Inter v3 (open source), the same files the approved mockups used.
const inter = localFont({
  variable: "--font-inter",
  display: "swap",
  src: [
    { path: "./fonts/inter-v3-regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/inter-v3-italic.woff2", weight: "400", style: "italic" },
    { path: "./fonts/inter-v3-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/inter-v3-700italic.woff2", weight: "700", style: "italic" },
  ],
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://launchpad.qualityfirstturf.com";
const DESCRIPTION = "Quality First Turf's CRM: clients, requests and quotes in one place.";

// The preview image is a plain file in public/, not a generated route: the proxy sends signed-out visitors (and link-preview bots) to the
// sign-in page for any route, but lets static image files through.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Quality First Turf CRM", template: "%s · Quality First Turf CRM" },
  description: DESCRIPTION,
  icons: {
    icon: [{ url: "/brand/favicon.png", type: "image/png", sizes: "300x300" }],
    apple: [{ url: "/brand/app/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  // Opened from the iPhone home screen it runs full screen, named "Launchpad" under its icon (D-179). The manifest is app/manifest.ts.
  appleWebApp: { capable: true, title: "Launchpad", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    siteName: "Quality First Turf",
    title: "Quality First Turf CRM",
    description: DESCRIPTION,
    images: [{ url: "/brand/preview.png", width: 1200, height: 630, alt: "Quality First Turf" }],
  },
  twitter: { card: "summary_large_image", title: "Quality First Turf CRM", description: DESCRIPTION, images: ["/brand/preview.png"] },
};

// The phone's status bar and the installed app's title bar match the page.
export const viewport: Viewport = { themeColor: "#ffffff" };

// Sets the collapsed-sidebar class before first paint so the page does not jump.
const railScript = `try{if(localStorage.getItem("qft-mock-rail")==="1")document.documentElement.classList.add("rail")}catch(e){}`;

// Wording for Clerk's forms, matching Jobber's login: floating labels with no placeholder text, "OR", and "Log In With Google".
const localization = {
  socialButtonsBlockButton: "Log In With {{provider|titleize}}",
  dividerText: "OR",
  formFieldLabel__emailAddress: "Email address*",
  formFieldLabel__emailAddress_username: "Email address*",
  formFieldLabel__password: "Password*",
  formFieldAction__forgotPassword: "Forgot password?",
  formFieldInputPlaceholder__emailAddress: "",
  formFieldInputPlaceholder__emailAddress_username: "",
  formFieldInputPlaceholder__password: "",
  // Clerk's stock message says "8 or more characters" whatever the instance's real minimum is. Ours is 8 (Clerk dashboard, Password settings), so say 8.
  unstable__errors: {
    form_password_length_too_short: "Your password must contain at least 8 characters.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: railScript }} />
      </head>
      <body>
        {/* ui pins the version of Clerk's forms, so the CSS in app/globals.css that targets their class names only changes when we upgrade @clerk/ui. */}
        {/* signUpUrl: an invitation link that ran out arrives at the sign-up page, which here explains that instead of showing a form. */}
        <ClerkProvider ui={ui} localization={localization} afterSignOutUrl="/sign-in" signUpUrl="/accept-invite">
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
