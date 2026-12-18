'use client';

import { useEffect, useRef, useState } from 'react';

function fmt(total: number) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function RestTimer() {
  const [remaining, setRemaining] = useState(0);
  const [total, setTotal] = useState(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  function clear() {
    if (tick.current) {
      clearInterval(tick.current);
      tick.current = null;
    }
  }

  function startTimer(seconds: number) {
    clear();
    setTotal(seconds);
    setRemaining(seconds);
    tick.current = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clear();
          return 0;
        }
        return r - 1;
      });
    }, 1000);
  }

  useEffect(() => {
    function onRest(e: Event) {
      const detail = (e as CustomEvent<{ seconds: number }>).detail;
      const seconds = Math.max(0, Math.round(detail?.seconds ?? 0));
      if (!seconds) return;
      startTimer(seconds);
    }
    window.addEventListener('mitora:rest', onRest);
    return () => {
      window.removeEventListener('mitora:rest', onRest);
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (remaining <= 0) return null;
  const pct = total > 0 ? Math.round(((total - remaining) / total) * 100) : 0;

  return (
    <div className="rest-bar" role="timer" aria-label={`Rest ${fmt(remaining)} remaining`}>
      <span className="rest-label">Rest</span>
      <span className="rest-time">{fmt(remaining)}</span>
      <div className="rest-track" aria-hidden="true">
        <div className="rest-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="rest-actions">
        <button
          type="button"
          className="icon-btn"
          aria-label="Subtract fifteen seconds"
          onClick={() => setRemaining((r) => Math.max(1, r - 15))}
        >
          −15
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Add fifteen seconds"
          onClick={() => { setRemaining((r) => r + 15); setTotal((t) => t + 15); }}
        >
          +15
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Skip rest"
          onClick={() => { setRemaining(0); clear(); }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
