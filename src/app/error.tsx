'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { reportClientError } from '@/lib/client-monitoring';

export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
    reportClientError(error, { source: 'error-boundary' });
  }, [error]);

  return (
    <main id="main" className="err-page">
      <p className="eyebrow">Error · 500 · Rep failed</p>
      <h1 className="err-title">
        The rep <span className="accent">didn&apos;t count.</span>
      </h1>
      <p className="err-sub">
        Something broke on our side while loading this page. Your logged sets
        are safe in the ledger. Try again, or head back to Today.
      </p>
      <div className="lp-cta">
        <button type="button" onClick={() => retry()} className="btn btn-primary btn-lg">
          Try again
        </button>
        <Link href="/today" className="btn btn-lg">Back to Today</Link>
      </div>
    </main>
  );
}
