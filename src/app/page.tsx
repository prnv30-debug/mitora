import Link from 'next/link';
import LedgerSections from '@/components/ledger-sections';
import ScrollStage from '@/components/scroll-stage';
import { getAuthUser } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/contact';

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const [user, { deleted }] = await Promise.all([getAuthUser(), searchParams]);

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
        <nav className="lp-nav" aria-label="Landing">
          <a href="#protocol">Protocol</a>
          <a href="#receipts">Receipts</a>
          <a href="#ledger">Ledger</a>
        </nav>
        <div className="lp-top-actions">
          {user ? (
            <Link href="/today" className="btn btn-primary">Open app</Link>
          ) : (
            <>
              <Link href="/login" className="btn btn-ghost">Sign in</Link>
              <Link href="/register" className="btn btn-primary">Start free</Link>
            </>
          )}
        </div>
      </header>

      <main id="main">
        {deleted === '1' && (
          <div className="lp-notice" role="status">
            Your account and training data were deleted. Thanks for training with Mitora.
          </div>
        )}
        <ScrollStage />
        <LedgerSections />
      </main>

      <footer className="lp-foot">
        <span>Mitora® · Training Ledger · 2026</span>
        <nav className="lp-foot-links" aria-label="Footer">
          <a href="#protocol">Protocol</a>
          <a href="#receipts">Receipts</a>
          <a href="#ledger">Ledger</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          {user ? <Link href="/today">Open app</Link> : <Link href="/login">Sign in</Link>}
        </nav>
        <span>
          Built for people who log their sets. ·{' '}
          <a className="lp-foot-dev" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Developed by Pranav · WhatsApp ↗
          </a>
        </span>
      </footer>
    </div>
  );
}
