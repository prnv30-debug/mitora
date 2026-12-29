import Link from "next/link";
import { WHATSAPP_URL } from "@/lib/contact";

export function LegalLayout({
  kicker,
  title,
  accent,
  lede,
  children,
}: {
  kicker: string;
  title: string;
  accent: string;
  lede: string;
  children: React.ReactNode;
}) {
  return (
    <div className="landing">
      <header className="lp-top">
        <Link href="/" className="lp-brand" aria-label="Mitora home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>
            <span className="brand-name">Mitora</span>
            <span className="brand-sub">Training Ledger · Est. 2026</span>
          </span>
        </Link>
        <div className="lp-top-actions">
          <Link href="/login" className="btn btn-ghost">Sign in</Link>
          <Link href="/register" className="btn btn-primary">Start free</Link>
        </div>
      </header>

      <main id="main" className="legal">
        <p className="eyebrow">{kicker}</p>
        <h1 className="legal-title">
          {title} <span className="accent">{accent}</span>
        </h1>
        <p className="legal-lede">{lede}</p>
        <div className="legal-body">{children}</div>
      </main>

      <footer className="lp-foot">
        <span>Mitora · Training Ledger · 2026</span>
        <nav className="lp-foot-links" aria-label="Footer">
          <Link href="/">Home</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/account-deletion">Delete account</Link>
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">Contact Pranav ↗</a>
        </nav>
        <span>Built for people who log their sets.</span>
      </footer>
    </div>
  );
}
