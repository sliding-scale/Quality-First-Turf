import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy · Launchpad" };

const CONTACT = "office@qualityfirstturf.com";

/** Launchpad's privacy policy (D-266). Covers the App itself; the marketing site has its own policy on qualityfirstturf.com. */
export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="legal-updated">Last updated: December 31, 2026</p>

      <p>
        This policy explains how Quality First Turf (&quot;we&quot;, &quot;us&quot;) handles information in Launchpad (&quot;the App&quot;), our business management
        software at launchpad.qualityfirstturf.com.
      </p>

      <h2>1. Information we collect</h2>
      <ul>
        <li>
          <strong>Staff accounts:</strong> name, email address, role, and sign-in records. Sign-in is handled by Clerk.
        </li>
        <li>
          <strong>Customer information:</strong> names, phone numbers, email addresses, property addresses, project details, photos, quotes,
          invoices, payments and messages, entered by our staff or by customers through links we send.
        </li>
        <li>
          <strong>Connected services:</strong> when an Admin connects QuickBooks Online, we receive the QuickBooks company&apos;s id and name and
          the authorisation tokens Intuit issues, and we read and write the accounting data needed to keep customers, invoices and payments in step.
          When a staff member connects Zoho, we access their calendar, mail and files as they authorise.
        </li>
        <li>
          <strong>Technical data:</strong> standard logs (such as IP address, browser and times of requests) kept by our hosting providers for
          security and troubleshooting.
        </li>
      </ul>

      <h2>2. How we use it</h2>
      <p>
        Only to run Quality First Turf&apos;s business: to manage customers, quotes, scheduling, jobs, invoices and payments, to keep our accounting
        records in QuickBooks accurate, to communicate with customers, and to keep the App secure. We do not sell personal information and we do
        not use it for advertising.
      </p>

      <h2>3. Who we share it with</h2>
      <p>We share information only with the service providers that run the App, each for its own part:</p>
      <ul>
        <li>Convex (database and backend) and Vercel (web hosting), in the United States;</li>
        <li>Clerk (sign-in);</li>
        <li>Intuit QuickBooks Online (accounting), when connected;</li>
        <li>Zoho (calendar, email and files), when connected.</li>
      </ul>
      <p>We may also disclose information when the law requires it.</p>

      <h2>4. Security</h2>
      <p>
        Access to the App requires a signed-in account, and each person sees only what their role allows. Data is sent over encrypted connections
        (HTTPS). Authorisation tokens for connected services, such as QuickBooks, are stored encrypted and are never shown on screen.
      </p>

      <h2>5. Keeping and deleting information</h2>
      <p>
        We keep business records for as long as we need them to run the business and meet legal and tax obligations. When an Admin disconnects
        QuickBooks, we revoke the App&apos;s access at Intuit and delete the stored tokens.
      </p>

      <h2>6. Your choices</h2>
      <p>
        You may ask to see, correct or delete personal information we hold about you by contacting us below. California residents have the rights
        given by the California Consumer Privacy Act, and we will not treat you differently for using them.
      </p>

      <h2>7. Changes</h2>
      <p>We may update this policy; the date at the top shows the latest version.</p>

      <h2>8. Contact</h2>
      <p>
        Questions about privacy: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    </>
  );
}
