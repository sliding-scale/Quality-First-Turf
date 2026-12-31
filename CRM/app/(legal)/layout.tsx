import Link from "next/link";
import "../legal.css";

/** The public terms and privacy pages (D-266): no sign-in, no app shell. Intuit's app review asks for both as public addresses. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="legal-page">
      <article className="legal-doc">{children}</article>
      <footer className="legal-footer">
        <Link href="/terms">Terms of Use</Link>
        <span aria-hidden="true">·</span>
        <Link href="/privacy">Privacy Policy</Link>
      </footer>
    </div>
  );
}
