'use client';

import { useEffect, useState } from 'react';

export function LiveCount({ initial, total, suffix }: { initial: number; total: number; suffix?: string }) {
  const [done, setDone] = useState(initial);

  useEffect(() => {
    function onLogged() {
      setDone((d) => Math.min(total, d + 1));
    }
    function onUnlogged() {
      setDone((d) => Math.max(0, d - 1));
    }
    window.addEventListener('mitora:set-logged', onLogged);
    window.addEventListener('mitora:set-unlogged', onUnlogged);
    return () => {
      window.removeEventListener('mitora:set-logged', onLogged);
      window.removeEventListener('mitora:set-unlogged', onUnlogged);
    };
  }, [total]);

  return (
    <strong className="tnum">
      {done}/{total}{suffix ? ` ${suffix}` : ''}
    </strong>
  );
}
