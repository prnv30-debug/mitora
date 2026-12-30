'use client';

import { useEffect } from 'react';
import { flushPendingLogs } from '@/lib/offline-queue';

export function PwaRegister() {
  useEffect(() => {
    const flush = () => {
      flushPendingLogs().catch(() => {});
    };
    flush();
    window.addEventListener('online', flush);
    const onVisible = () => {
      if (document.visibilityState === 'visible') flush();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(flush, 15000);

    let removeSw = () => {};
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      const register = () => {
        navigator.serviceWorker
          .register('/sw.js', { scope: '/', updateViaCache: 'none' })
          .then((registration) => {
            registration.update().catch(() => {});
          })
          .catch(() => {});
      };

      register();

      const refresh = () => {
        if (document.visibilityState !== 'visible') return;
        navigator.serviceWorker
          .getRegistration()
          .then((registration) => registration?.update())
          .catch(() => {});
      };

      document.addEventListener('visibilitychange', refresh);
      removeSw = () => document.removeEventListener('visibilitychange', refresh);
    }

    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
      removeSw();
    };
  }, []);

  return null;
}
