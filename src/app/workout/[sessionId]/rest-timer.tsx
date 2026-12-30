'use client';

import { useEffect, useRef, useState } from 'react';
import {
  currentAlertPermission,
  requestRestAlertPermission,
  restAlertsEnabled,
  REST_NOTIFICATION_ID,
  type AlertPermission,
} from '@/lib/rest-alerts';

function fmt(total: number) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function beep() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.18;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Audio can be blocked; the notification still fires.
  }
}

function vibrate() {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.([200, 100, 200]);
    }
  } catch {
    // Ignore.
  }
}

async function showWebNotification() {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const options = {
    body: 'Rest is over. Time for your next set.',
    tag: 'mitora-rest',
    icon: '/icons/icon-192.png',
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification('Rest complete', options);
        return;
      }
    }
  } catch {
    // Fall back to the page notification.
  }
  try {
    new Notification('Rest complete', options);
  } catch {
    // Ignore.
  }
}

async function nativeNotifications() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    return LocalNotifications;
  } catch {
    return null;
  }
}

async function scheduleNative(seconds: number) {
  if (!restAlertsEnabled()) return;
  const ln = await nativeNotifications();
  if (!ln) return;
  try {
    const perm = await ln.checkPermissions();
    if (perm.display !== 'granted') return;
    await ln.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
    await ln.schedule({
      notifications: [
        {
          id: REST_NOTIFICATION_ID,
          title: 'Rest complete',
          body: 'Time for your next set.',
          schedule: { at: new Date(Date.now() + seconds * 1000), allowWhileIdle: true },
        },
      ],
    });
  } catch {
    // Ignore scheduling errors.
  }
}

async function cancelNative() {
  const ln = await nativeNotifications();
  if (!ln) return;
  try {
    await ln.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] });
  } catch {
    // Ignore.
  }
}

export function RestTimer() {
  const [remaining, setRemaining] = useState(0);
  const [total, setTotal] = useState(0);
  const [permission, setPermission] = useState<AlertPermission>('default');
  const endAt = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const alerted = useRef(false);

  function clear() {
    if (tick.current) {
      clearInterval(tick.current);
      tick.current = null;
    }
  }

  function fireAlert() {
    if (!restAlertsEnabled()) return;
    beep();
    vibrate();
    showWebNotification().catch(() => {});
  }

  function finish() {
    clear();
    endAt.current = 0;
    setRemaining(0);
    if (!alerted.current) {
      alerted.current = true;
      fireAlert();
    }
  }

  function ensureTick() {
    if (tick.current) return;
    tick.current = setInterval(() => {
      if (!endAt.current) return;
      const r = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setRemaining(r);
      if (r <= 0) finish();
    }, 250);
  }

  function startTimer(seconds: number) {
    clear();
    endAt.current = Date.now() + seconds * 1000;
    alerted.current = false;
    setTotal(seconds);
    setRemaining(seconds);
    ensureTick();
    scheduleNative(seconds).catch(() => {});
  }

  function adjust(deltaSeconds: number) {
    if (!endAt.current) return;
    const next = endAt.current + deltaSeconds * 1000;
    if (next <= Date.now()) {
      cancelNative().catch(() => {});
      finish();
      return;
    }
    endAt.current = next;
    const r = Math.max(1, Math.ceil((next - Date.now()) / 1000));
    setRemaining(r);
    if (deltaSeconds > 0) {
      setTotal((t) => t + deltaSeconds);
      scheduleNative(r).catch(() => {});
    } else {
      cancelNative().catch(() => {});
      scheduleNative(r).catch(() => {});
    }
  }

  function skip() {
    alerted.current = true;
    endAt.current = 0;
    setRemaining(0);
    clear();
    cancelNative().catch(() => {});
  }

  useEffect(() => {
    currentAlertPermission().then(setPermission).catch(() => {});

    function onRest(e: Event) {
      const detail = (e as CustomEvent<{ seconds: number }>).detail;
      const seconds = Math.max(0, Math.round(detail?.seconds ?? 0));
      if (!seconds) return;
      startTimer(seconds);
    }
    function onVisibility() {
      if (document.visibilityState !== 'visible' || !endAt.current) return;
      const r = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setRemaining(r);
      if (r <= 0) finish();
    }
    window.addEventListener('mitora:rest', onRest);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('mitora:rest', onRest);
      document.removeEventListener('visibilitychange', onVisibility);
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
        {permission === 'default' && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Enable rest alerts"
            onClick={async () => {
              const next = await requestRestAlertPermission();
              setPermission(next);
              if (next === 'granted' && endAt.current) {
                const r = Math.max(1, Math.ceil((endAt.current - Date.now()) / 1000));
                scheduleNative(r).catch(() => {});
              }
            }}
          >
            Alerts
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label="Subtract fifteen seconds"
          onClick={() => adjust(-15)}
        >
          −15
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Add fifteen seconds"
          onClick={() => adjust(15)}
        >
          +15
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Skip rest"
          onClick={skip}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
