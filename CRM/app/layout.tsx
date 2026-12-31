import { ClerkProvider } from "@clerk/nextjs";
import { ui } from "@clerk/ui";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./client-page.css";
import "./pipeline.css";
import "./site-plan.css";
import "./site-plan-sheet.css";
import "./site-plan-grid.css";
import "./schedule.css";
import "./quote-builder.css";
import "./client-quote.css";
import "./construction.css";
import "./stock.css";
import "./invoices.css";
import "./ai-pictures.css";
import "./email.css";
import "./drive.css";

// Headings: Figtree (open source, SIL OFL), the closest match to Jobber's heading font. Kept in app/fonts (Google's variable file, Latin)
// so a build never has to reach Google Fonts (user, 2026-12-21: the download kept failing and fell back to another font).
const figtree = localFont({ variable: "--font-figtree", display: "swap", src: [{ path: "./fonts/figtree-variable-latin.woff2", weight: "700 800", style: "normal" }] });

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
const DESCRIPTION = "Launchpad, Quality First Turf's CRM: clients, requests, quotes and jobs in one place.";

// The preview image is a plain file in public/, not a generated route: the proxy sends signed-out visitors (and link-preview bots) to the
// sign-in page for any route, but lets static image files through.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Launchpad", template: "%s · Launchpad" },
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
    title: "Launchpad · Quality First Turf",
    description: DESCRIPTION,
    // A new file name, so apps that cached the old preview fetch this one (user, 2026-12-14: the preview says Launchpad).
    images: [{ url: "/brand/preview-launchpad.png", width: 1200, height: 630, alt: "Launchpad, Quality First Turf" }],
  },
  twitter: { card: "summary_large_image", title: "Launchpad · Quality First Turf", description: DESCRIPTION, images: ["/brand/preview-launchpad.png"] },
};

// The phone's status bar and the installed app's title bar match the page.
export const viewport: Viewport = { themeColor: "#ffffff" };

// Sets the collapsed-sidebar class before first paint so the page does not jump.
const railScript = `try{if(localStorage.getItem("qft-mock-rail")==="1")document.documentElement.classList.add("rail")}catch(e){}`;

// Sets the dark theme before first paint (D-265, lib/theme.ts), only on staff pages: customer links, sign-in and the hand-off stay light.
const themeScript = `try{var t=localStorage.getItem("qft-theme"),p=location.pathname;if(!/^\\/(q|i|plan|signoff|w|sign-in|accept-invite|sales-access|terms|privacy)(\\/|$)/.test(p)&&(t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))){document.documentElement.classList.add("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","#101417")}}catch(e){}`;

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
  // Plain wording for the errors Clerk's own forms (the invitation's Create your password page) can show. The log-in page is our own
  // form, with its messages in components/sign-in-form.tsx.
  unstable__errors: {
    // Clerk's stock message says "8 or more characters" whatever the instance's real minimum is. Ours is 8 (Clerk dashboard, Password settings), so say 8.
    form_password_length_too_short: "The password is too short. Use at least 8 characters.",
    form_password_size_in_bytes_exceeded: "The password is too long. Use a shorter one.",
    form_password_not_strong_enough: "That password is too easy to guess. Make it longer, or mix in numbers and symbols.",
    form_password_validation_failed: "That password is too easy to guess. Make it longer, or mix in numbers and symbols.",
    form_password_pwned: "This password was found in a data breach on another website, so it is not safe. Choose a different one.",
    form_password_pwned__sign_in: "This password was found in a data breach on another website, so it is no longer safe. Reset it to log in.",
    form_password_matches_identifier: "The password cannot be your email address. Choose something else.",
    form_new_password_matches_current: "The new password must be different from your current one.",
    form_password_incorrect: "That password is not right. Check it (capital letters count) and try again.",
    form_password_or_identifier_incorrect: "That email address and password do not match. Check both and try again.",
    form_identifier_not_found: "No account uses this email address. Check it for typos, or ask an Admin to invite you.",
    form_identifier_exists__email_address: "An account already uses this email address. Log in instead.",
    form_param_format_invalid__email_address: "That is not a valid email address. Enter the full address, like name@example.com.",
    form_param_type_invalid__email_address: "That is not a valid email address. Enter the full address, like name@example.com.",
    form_param_format_invalid: "This is not in the right format. Check it and try again.",
    form_param_nil: "This field is required.",
    form_email_address_blocked: "This email address is blocked. Use a different one, or ask an Admin for help.",
    form_code_incorrect: "That code is not right. Check the 6 digits in the latest email and try again.",
    not_allowed_access: "This email address is not allowed into the CRM. Ask an Admin to invite you.",
    session_exists: "You are already logged in. Reload the page to go to the CRM.",
    ticket_expired_code: "This invitation link has expired (links work for 7 days). Ask an Admin to send a new one.",
    ticket_invalid_code: "This invitation link is not valid, or has already been used. Ask an Admin to send a new one.",
    captcha_invalid: "The security check did not pass. Reload the page and try again.",
    captcha_unavailable: "The security check could not load. Reload the page, or try another browser.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: railScript }} />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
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
