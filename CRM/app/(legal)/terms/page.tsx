import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of Use · Launchpad" };

const CONTACT = "office@qualityfirstturf.com";

/** Launchpad's end-user licence agreement (D-266). A plain stand-in until the client gives us their own wording. */
export default function TermsPage() {
  return (
    <>
      <h1>Terms of Use</h1>
      <p className="legal-updated">Last updated: December 31, 2026</p>

      <p>
        Launchpad (&quot;the App&quot;) is the business management software of Quality First Turf (&quot;we&quot;, &quot;us&quot;), available at
        launchpad.qualityfirstturf.com. These terms apply to everyone who signs in to or uses the App. By using the App you agree to them.
      </p>

      <h2>1. Who may use the App</h2>
      <p>
        The App is for Quality First Turf&apos;s own staff and the people we invite. An account is personal: keep your sign-in details private and
        tell us at once if you think someone else has used your account. We may suspend or remove an account at any time.
      </p>
      <p>
        Customers who receive a link from us (for example to view a quote, an invoice or a site plan) may use that page only for the purpose it was
        sent for.
      </p>

      <h2>2. Licence</h2>
      <p>
        We give you a limited, personal, non-exclusive, non-transferable and revocable licence to use the App for Quality First Turf&apos;s business.
        You may not copy, modify, resell, reverse engineer or try to get around any security or access limit of the App.
      </p>

      <h2>3. Connected services</h2>
      <p>
        The App can connect to other services, such as QuickBooks Online (Intuit), Zoho and Clerk. When you connect one, you authorise the App to
        read and write the data that service lets it reach, only to run Quality First Turf&apos;s business (for example, to keep invoices and payments in
        step with QuickBooks). Your use of each service is also governed by that service&apos;s own terms. An Admin can disconnect a service at any time
        from the App&apos;s settings, or from the service itself.
      </p>

      <h2>4. Your data</h2>
      <p>
        Data entered in the App belongs to Quality First Turf. You are responsible for the accuracy of what you enter. How we handle personal
        information is described in our <a href="/privacy">Privacy Policy</a>.
      </p>

      <h2>5. Acceptable use</h2>
      <ul>
        <li>Do not use the App for anything unlawful, or to send unwanted messages.</li>
        <li>Do not upload malicious code or try to disrupt the App or the services it connects to.</li>
        <li>Do not reach data you have not been given access to.</li>
      </ul>

      <h2>6. No warranty</h2>
      <p>
        The App is provided &quot;as is&quot; and &quot;as available&quot;. To the fullest extent the law allows, we give no warranty of any kind, express or implied,
        including fitness for a particular purpose, and we do not promise that the App will be free of errors or interruptions.
      </p>

      <h2>7. Limitation of liability</h2>
      <p>
        To the fullest extent the law allows, Quality First Turf is not liable for any indirect, incidental, special or consequential loss, or for
        lost data or profits, arising from your use of the App or of any connected service.
      </p>

      <h2>8. Changes and ending</h2>
      <p>
        We may change the App or these terms at any time; the date at the top shows the latest version. We may end your access at any time. Sections
        4, 6 and 7 continue after your access ends.
      </p>

      <h2>9. Governing law</h2>
      <p>These terms are governed by the laws of the State of California, United States.</p>

      <h2>10. Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    </>
  );
}
