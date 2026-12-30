'use client';

import { useEffect, useState } from 'react';
import { fmtWeight, type WeightUnit } from '@/lib/format';

export function LiveSetCount({ initial }: { initial: number }) {
  const [done, setDone] = useState(initial);

  useEffect(() => {
    function onLogged() {
      setDone((d) => d + 1);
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
  }, []);

  return (
    <strong className="tnum">
      {done} {done === 1 ? 'set' : 'sets'}
    </strong>
  );
}

export function LiveVolume({ initial, unit }: { initial: number; unit: WeightUnit }) {
  const [volume, setVolume] = useState(initial);

  useEffect(() => {
    function onChange(event: Event) {
      const detail = (event as CustomEvent<{ weightKg?: number; reps?: number }>).detail;
      const delta = (detail?.weightKg ?? 0) * (detail?.reps ?? 0);
      if (delta <= 0) return;
      if (event.type === 'mitora:set-logged') setVolume((v) => v + delta);
      else setVolume((v) => Math.max(0, v - delta));
    }
    window.addEventListener('mitora:set-logged', onChange);
    window.addEventListener('mitora:set-unlogged', onChange);
    return () => {
      window.removeEventListener('mitora:set-logged', onChange);
      window.removeEventListener('mitora:set-unlogged', onChange);
    };
  }, []);

  return <strong className="tnum">{fmtWeight(volume, unit)}</strong>;
}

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
