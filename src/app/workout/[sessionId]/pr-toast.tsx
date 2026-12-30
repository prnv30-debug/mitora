'use client';

import { useEffect, useRef, useState } from 'react';
import { fmtWeight, type WeightUnit } from '@/lib/format';

type PrDetail = { exercise: string; e1rm: number };

export function PrToast({ unit }: { unit: WeightUnit }) {
  const [pr, setPr] = useState<PrDetail | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onPr(e: Event) {
      const detail = (e as CustomEvent<PrDetail>).detail;
      if (!detail?.exercise) return;
      setPr(detail);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setPr(null), 5000);
    }
    window.addEventListener('mitora:pr', onPr);
    return () => {
      window.removeEventListener('mitora:pr', onPr);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!pr) return null;

  return (
    <div className="pr-toast" role="status">
      <span className="pr-toast-tag">New PR</span>
      <span className="pr-toast-name">{pr.exercise}</span>
      <span className="pr-toast-val">{fmtWeight(pr.e1rm, unit)} e1RM</span>
      <button
        type="button"
        className="icon-btn"
        style={{ width: 24, height: 24 }}
        aria-label="Dismiss"
        onClick={() => setPr(null)}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
