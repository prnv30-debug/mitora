'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/client-monitoring';

const pageStyle = {
  minHeight: '100dvh',
  margin: 0,
  padding: '48px 24px',
  display: 'grid',
  placeItems: 'center',
  background: '#0b0c0a',
  color: '#edeede',
  fontFamily: 'system-ui, sans-serif',
} as const;

const contentStyle = { width: '100%', maxWidth: 620 } as const;

const buttonStyle = {
  minHeight: 44,
  padding: '0 20px',
  border: '1px solid #d8ff3e',
  background: '#d8ff3e',
  color: '#0c0e00',
  fontSize: 14,
  cursor: 'pointer',
} as const;

const linkStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 44,
  padding: '0 20px',
  border: '1px solid #32372c',
  color: '#edeede',
  fontSize: 14,
  textDecoration: 'none',
} as const;

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    reportClientError(error, { source: 'global-error-boundary' });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#0b0c0a', colorScheme: 'dark' }}>
        <title>Error · Mitora</title>
        <main id="main" style={pageStyle}>
          <div style={contentStyle}>
            <p style={{ margin: 0, color: '#d8ff3e', fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
              Error · 500 · Rep failed
            </p>
            <h1 style={{ margin: '12px 0 0', fontSize: 'clamp(38px, 8vw, 68px)', lineHeight: 1 }}>
              The rep didn&apos;t count.
            </h1>
            <p style={{ margin: '18px 0 0', color: '#a2a897', fontSize: 16, lineHeight: 1.6 }}>
              Something broke on our side while loading this page. Your logged sets
              are safe in the ledger. Try again, or head back to Today.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 28 }}>
              <button type="button" onClick={() => retry()} style={buttonStyle}>
                Try again
              </button>
              <a href="/today" style={linkStyle}>
                Back to Today
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
