import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { getWorkspacesForUser } from '@/lib/queries';
import { ensureBuiltinExercises } from '@/lib/seed';
import { logoutAction } from '@/lib/actions';
import { isEmailConfigured } from '@/lib/email';
import { initials } from '@/lib/format';
import { WHATSAPP_URL } from '@/lib/contact';

const nav = [
  { href: '/today', label: 'Today' },
  { href: '/progress', label: 'Progress' },
  { href: '/plan', label: 'Plan' },
  { href: '/coach', label: 'Coach' },
  { href: '/settings', label: 'Settings' },
] as const;

const icons: Record<string, React.ReactNode> = {
  '/today': (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="4" width="18" height="17" />
      <path d="M3 9h18M8 2v4M16 2v4M8 14h3" />
    </svg>
  ),
  '/plan': (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  ),
  '/progress': (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="m3 17 5-6 4 3 6-8 3 3" />
      <path d="M3 21h18" />
    </svg>
  ),
  '/coach': (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <path d="M17 4.5a3 3 0 0 1 0 7M19 14.5c1.8 1 3 2.9 3 5.5" />
    </svg>
  ),
  '/settings': (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  ),
};

export async function AppShell({
  children,
  active,
}: {
  children: React.ReactNode;
  active: '/today' | '/plan' | '/progress' | '/coach' | '/settings';
}) {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const [, workspaces] = await Promise.all([ensureBuiltinExercises(), getWorkspacesForUser(user.id)]);
  const ws = workspaces[0] ?? null;
  const edition = new Date().toISOString().slice(0, 7).replace('-', '.');
  const needsVerification =
    user.emailVerificationRequired && !user.emailVerified && isEmailConfigured();

  return (
    <div className="shell">
      <aside className="rail">
        <Link href="/today" className="brand" aria-label="Mitora home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>
            <span className="brand-name">Mitora</span>
            <span className="brand-sub">Training Ledger</span>
          </span>
        </Link>

        <nav className="rail-nav" aria-label="Primary">
          {nav.map((item, i) => (
            <Link
              key={item.href}
              href={item.href}
              className="rail-link"
              data-active={active === item.href}
              aria-current={active === item.href ? 'page' : undefined}
            >
              <span className="rail-num" aria-hidden="true">0{i + 1}</span>
              <span className="rail-label">{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="rail-foot">
          {ws && (
            <span className="rail-ws" title={ws.name}>
              {ws.name}
            </span>
          )}
          <div className="rail-user">
            <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
            <div className="rail-user-meta">
              <div className="rail-user-name">{user.name}</div>
              <div className="rail-user-email">{user.email}</div>
            </div>
          </div>
          <div className="row-between">
            <span className="eyebrow" style={{ fontSize: 8 }}>{edition}</span>
            <form action={logoutAction}>
              <button type="submit" className="signout">
                Sign out
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="m16 17 5-5-5-5" />
                  <path d="M21 12H9" />
                </svg>
              </button>
            </form>
          </div>
          <a className="rail-dev" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Developed by Pranav · WhatsApp ↗
          </a>
        </div>
      </aside>

      <div className="main">
        <div className="mobile-top mobile-only">
          <Link href="/today" className="mobile-brand" aria-label="Mitora home">
            <span className="brand-mark" aria-hidden="true">M</span>
            <span className="brand-name">Mitora</span>
          </Link>
          <div className="mobile-top-right">
            <span className="eyebrow" style={{ fontSize: 8 }}>{edition}</span>
            <a className="dev-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              WhatsApp Pranav ↗
            </a>
          </div>
        </div>

        <main id="main" className="page">
          {needsVerification && (
            <div className="verify-banner" role="status">
              <span>
                Verify your email to finish setting up your account. We sent a
                link to <strong>{user.email}</strong>.
              </span>
              <Link href="/settings">Resend link</Link>
            </div>
          )}
          {children}
        </main>

        <nav className="mobile-nav mobile-only" aria-label="Primary">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="mobile-link"
              data-active={active === item.href}
              aria-current={active === item.href ? 'page' : undefined}
            >
              {icons[item.href]}
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
